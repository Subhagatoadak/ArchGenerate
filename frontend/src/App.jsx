import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import {
  ArrowDownToLine, ArrowUpToLine, Bone, Box, Building2, Camera, ChevronDown, Clapperboard, ClipboardPaste, Coffee, Command, Copy, Download, Eye, EyeOff,
  FileDown, FileImage, FilePlus2, FileText, FileUp, FolderOpen, Globe, Home, Image as ImageIcon, Layers as LayersIcon, LayoutGrid, Lock, LockOpen,
  Map as MapIcon, Maximize2, MousePointerClick, Palmtree, PanelLeftClose, PanelLeftOpen, PanelRightClose, PanelRightOpen, PenTool, Play, Plus, Redo2,
  RotateCw, Ruler, Save, Scissors, Building, Calculator, ShieldCheck, History, DraftingCompass, FileCode2, Share2, SlidersHorizontal, Sparkles, Sprout, SquareDashedMousePointer, Sun, Trash2, Undo2, Zap,
} from 'lucide-react'
import { TAB_ICONS, TOOL_ICONS } from './components/icons'
import Plan2D, { StaticPlan } from './components/Plan2D'
import Scene3D from './components/Scene3D'
import MapView from './components/MapView'
import ChatPanel from './components/ChatPanel'
import Toolbox from './components/Toolbox'
import Properties from './components/Properties'
import Regulations from './components/Regulations'
import SimBar from './components/SimBar'
import Layers from './components/Layers'
import Elevations from './components/Elevations'
import CostPanel from './components/CostPanel'
import ReviewPanel from './components/ReviewPanel'
import RenderStudio from './components/RenderStudio'
import { CommandPalette, ContextMenu } from './components/Overlays'
import { BuildPanel, InteriorPanel, SitePanel, StructurePanel, guideMarkdown } from './components/Studios'
import { api } from './lib/api'
import { DEFAULT_SETTINGS, STRUCTURE_TYPES, applyOperations, describe, drawingBounds, emptyDrawing, levelOf, translate, uniqueId } from './lib/drawing'
import { alignOps, distributeOps, pasteOps, rotateOps } from './lib/editing'
import { alignStructure, generateStructure, structureCheck } from './lib/structure'
import { historyReducer, initHistory } from './lib/history'
import { download, markupToPng, slug, svgString, svgToPng, toJpeg, viewerHtml } from './lib/exporters'
import { projectMarkdown, reportHtml } from './lib/report'
import { buildPdf } from './lib/pdf'
import { drawingToDxf } from './lib/dxf'
import { UNITS, UNIT_KEYS, unitsOf } from './lib/units'
import { RATE_ITEMS, boqCsv, defaultCostConfig, estimate as estimateCost, money } from './lib/estimate'
import { designChecks } from './lib/checks'
import { allViews, elevationPrims, VIEWS } from './lib/elevations'
import { RENDER_VIEWS, deleteRender, loadRenders, saveRender, toRef, viewLabel } from './lib/renders'
import { CadPrims } from './components/CadDrawing'
import { primBounds } from './lib/cad'
import { loadVersions, makeVersion, storeVersions } from './lib/versions'

const STORE = 'archgenerate:v2'
const LAYOUT_STORE = 'archgenerate:layout'
const WELCOME = {
  role: 'assistant',
  content:
    "Hi! I'm your AI architect.\n\nDescribe what you'd like to build in your own words, or **upload a plan, sketch or PDF** and I'll recreate it. Turn on **Options** and I'll research and draw 2-3 alternatives for you to choose from.\n\nI can also:\n- find your plot on the **map** and show hospitals, schools, malls and petrol pumps nearby\n- look up **local building laws and permits**\n- design the **structure** and explain **how to build it** strong\n- do the **interiors** with local shops\n- show it in realistic **3D**: sun path, construction animation, walkthroughs\n\nClick anything on the plan and tell me what to change.",
}
const EMPTY_LOCATION = { country: '', state: '', city: '', building_type: 'Residential - single family house', plot_area: '', floors: '', notes: '' }
const STARTERS = [
  [Home, '#6366f1', 'Family home', 'Give me 3 design options for a 3-bedroom family home with an open kitchen-living area, 2 bathrooms, a car porch and a garden with trees on a 12 × 20 m plot. Furnish every room.', true],
  [Palmtree, '#0ea5e9', 'Villa with pool', 'Design a modern 2-storey villa with 4 bedrooms, a swimming pool, a lawn, palm trees and a paved driveway on a 20 × 30 m plot. Show the roof.'],
  [Coffee, '#f59e0b', 'Small café', 'Design a small café with a counter, kitchen, restroom, 8 tables inside and an outdoor seating patio with planters on a 10 × 15 m plot'],
  [Sprout, '#22c55e', 'Garden makeover', 'Give me 3 options for a backyard garden on a 15 × 12 m plot: lawn, vegetable beds, fruit trees, a hedge along the boundary and a stone path', true],
]
const TABS = [
  ['tools', 'Draw'],
  ['layers', 'Layers'],
  ['props', 'Edit'],
  ['site', 'Site'],
  ['rules', 'Rules'],
  ['structure', 'Structure'],
  ['build', 'Build'],
  ['interior', 'Interior'],
  ['cost', 'Cost'],
  ['review', 'Review'],
]
const CAMERAS = [['iso', 'Perspective'], ['top', 'Top'], ['front', 'Front'], ['back', 'Back'], ['left', 'Left side'], ['right', 'Right side']]
const levelName = (l) => (l === 0 ? 'Ground floor' : `Floor ${l}`)
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const clamp = (v, a, b) => Math.max(a, Math.min(b, v))

function load() {
  try {
    const raw = JSON.parse(localStorage.getItem(STORE) || localStorage.getItem('archgenerate:v1'))
    if (raw?.drawing?.elements) return raw
  } catch { /* ignore */ }
  return null
}
function loadLayout() {
  try { return { left: true, right: true, leftW: 304, rightW: 384, ...JSON.parse(localStorage.getItem(LAYOUT_STORE)) } } catch { return { left: true, right: true, leftW: 304, rightW: 384 } }
}

const compactNearby = (nearby) => nearby?.map((c) => ({ ...c, items: c.items.slice(0, 3).map(({ name, distance_m, direction, lat, lon }) => ({ name, distance_m, direction, lat, lon })) }))
const fileToB64 = (file) => new Promise((resolve, reject) => {
  const r = new FileReader()
  r.onload = () => resolve({ mime_type: file.type, data: r.result.split(',')[1], preview: r.result, name: file.name })
  r.onerror = reject
  r.readAsDataURL(file)
})
const aligned = (prev, next) => (next.settings?.keep_structure_aligned === false ? next : alignStructure(prev, next))

export default function App() {
  const saved = useMemo(load, [])
  const [hist, dispatch] = useReducer(historyReducer, saved?.drawing || emptyDrawing(), initHistory)
  const drawing = hist.present
  const drawingRef = useRef(drawing)
  drawingRef.current = drawing
  const settings = { ...DEFAULT_SETTINGS, ...drawing.settings }
  const level = settings.active_level ?? 0

  const [selected, setSelected] = useState([])
  const [highlight, setHighlight] = useState([])
  const [tool, setTool] = useState('select')
  const [view, setView] = useState('2d')
  const [camera, setCameraState] = useState('iso')
  const [cameraNonce, setCameraNonce] = useState(0)
  const [showLabels, setShowLabels] = useState(true)
  const [leftTab, setLeftTab] = useState('tools')
  const [messages, setMessages] = useState(saved?.messages?.length ? saved.messages : [WELCOME])
  const [busy, setBusy] = useState(false)
  const [location, setLocation] = useState(saved?.location || EMPTY_LOCATION)
  const [regulations, setRegulations] = useState(saved?.regulations || null)
  const [compliance, setCompliance] = useState(null)
  const [site, setSite] = useState(saved?.site || null)
  const [pins, setPins] = useState(saved?.pins || [])
  const [cadMode, setCadMode] = useState(() => localStorage.getItem('archgenerate:cad') === '1')
  useEffect(() => { try { localStorage.setItem('archgenerate:cad', cadMode ? '1' : '0') } catch { /* ignore */ } }, [cadMode])
  const [nearby, setNearby] = useState(saved?.nearby || null)
  const [siteAnalysis, setSiteAnalysis] = useState(saved?.siteAnalysis || null)
  const [structural, setStructural] = useState(saved?.structural || null)
  const [guide, setGuide] = useState(saved?.guide || null)
  const [interior, setInterior] = useState(saved?.interior || null)
  const [loading, setLoading] = useState({})
  const [errors, setErrors] = useState({})
  const [activeCategory, setActiveCategory] = useState(null)
  const [sim, setSimState] = useState({ sunPlaying: false, buildPlaying: false, buildNonce: 0, explode: false, quality: 'high' })
  const [simHour, setSimHour] = useState(14)
  const [buildProgress, setBuildProgress] = useState(1)
  const [recording, setRecording] = useState(false)
  const [health, setHealth] = useState(null)
  const [menu, setMenu] = useState(false)
  const [toast, setToast] = useState('')
  const [layout, setLayout] = useState(loadLayout)
  const [preview, setPreview] = useState(null)
  const [palette, setPalette] = useState(false)
  const [ctx, setCtx] = useState(null)
  const [viewOverride, setViewOverride] = useState(null)
  const [pdfBusy, setPdfBusy] = useState('')
  const [elevTab, setElevTab] = useState('all')
  const [cuts, setCuts] = useState(saved?.cuts || {})
  const [costCfg, setCostCfg] = useState(() => ({ ...defaultCostConfig(saved?.location?.country), ...(saved?.cost || {}) }))
  const [costAi, setCostAi] = useState(saved?.costAi || null)
  const [renders, setRenders] = useState([])
  const [renderJobs, setRenderJobs] = useState([])
  const [capturing, setCapturing] = useState(false)
  useEffect(() => { loadRenders().then(setRenders) }, [])
  const [versions, setVersionsState] = useState(loadVersions)
  const setVersions = (fn) => setVersionsState((v) => storeVersions(typeof fn === 'function' ? fn(v) : fn))
  const planRef = useRef()
  const sceneRef = useRef()
  const fileRef = useRef()
  const importRef = useRef()
  const clipboard = useRef([])
  const optionBases = useRef({})
  const optionCache = useRef(new Map())
  const optionApplied = useRef({})

  const setSim = (patch) => setSimState((s) => ({ ...s, ...patch }))
  const setCamera = (c) => { setCameraState(c); setCameraNonce((n) => n + 1); if (view !== '3d') setView('3d') }

  useEffect(() => { api.health().then(setHealth).catch(() => setHealth({ gemini_configured: false })) }, [])
  useEffect(() => {
    const id = setTimeout(() => {
      try {
        localStorage.setItem(STORE, JSON.stringify({ drawing, messages: messages.slice(-60), location, regulations, site, nearby, siteAnalysis, structural, guide, interior, pins, cost: costCfg, costAi, cuts }))
      } catch { /* quota: ignore */ }
    }, 500)
    return () => clearTimeout(id)
  }, [drawing, messages, location, regulations, site, nearby, siteAnalysis, structural, guide, interior, pins, costCfg, costAi, cuts])
  useEffect(() => { try { localStorage.setItem(LAYOUT_STORE, JSON.stringify(layout)) } catch { /* ignore */ } }, [layout])
  useEffect(() => { if (toast) { const id = setTimeout(() => setToast(''), 3500); return () => clearTimeout(id) } }, [toast])

  // Every edit goes through here: structure follows moved/resized rooms and walls.
  const commit = useCallback((d) => dispatch({ type: 'commit', drawing: aligned(drawingRef.current, d) }), [])
  const replace = useCallback((d) => dispatch({ type: 'replace', drawing: aligned(drawingRef.current, d) }), [])
  const run = useCallback((ops) => commit(applyOperations(drawingRef.current, ops).drawing), [commit])
  const setLevel = (l) => dispatch({ type: 'replace', drawing: { ...drawing, settings: { ...drawing.settings, active_level: l } } })
  const maxLevel = Math.max(0, ...drawing.elements.map(levelOf))
  const say = (content, extra = {}) => setMessages((m) => [...m, { role: 'assistant', content, ...extra }])
  const withLoading = async (key, fn) => {
    setLoading((l) => ({ ...l, [key]: true }))
    setErrors((e) => ({ ...e, [key]: '' }))
    try { return await fn() } catch (e) { setErrors((x) => ({ ...x, [key]: e.message })); return null } finally { setLoading((l) => ({ ...l, [key]: false })) }
  }
  const project = () => ({
    drawing: drawingRef.current, site, nearby: compactNearby(nearby), site_analysis: siteAnalysis?.report || null,
    regulations, structural: structural?.report || null,
  })
  const openLeft = (tab) => { if (tab) setLeftTab(tab); setLayout((l) => ({ ...l, left: true })) }
  const openChat = () => { setLayout((l) => ({ ...l, right: true })); setTimeout(() => document.querySelector('.composer textarea')?.focus(), 60) }

  // ------------------------------------------------------------------ site & maps
  const updateSite = useCallback((s) => {
    setSite((prev) => {
      const moved = !prev || Math.abs(prev.lat - s.lat) > 1e-5 || Math.abs(prev.lon - s.lon) > 1e-5
      if (moved) { setNearby(null); setSiteAnalysis(null) }
      return { ...prev, ...s }
    })
    if (s.country) setLocation((l) => ({ ...l, country: s.country, state: s.state || '', city: s.city || '' }))
  }, [])
  const findNearby = (s = site) => s && withLoading('nearby', async () => {
    const r = await api.nearby(s.lat, s.lon)
    setNearby(r.categories)
    return r.categories
  })
  const analyseSite = (s = site) => s && withLoading('analysis', async () => {
    const r = await api.siteAnalysis({ site: s, nearby: compactNearby(nearby), building_type: location.building_type })
    setSiteAnalysis(r)
    return r
  })
  const locate = async (query) => {
    const res = await api.geocode(query)
    if (!res.length) { say(`I couldn't find “${query}” on the map. Try a more specific address.`); return null }
    const r = res[0]
    const s = { lat: r.lat, lon: r.lon, address: r.display_name, country: r.country, state: r.state, city: r.city }
    updateSite(s)
    return s
  }

  // ------------------------------------------------------------------ regulations
  const fetchRegulations = useCallback((loc) => withLoading('rules', async () => {
    openLeft('rules')
    const res = await api.regulations(loc)
    setRegulations(res)
    setCompliance(null)
    return res
  }), []) // eslint-disable-line react-hooks/exhaustive-deps
  const runCompliance = () => regulations && withLoading('compliance', async () => setCompliance(await api.compliance(drawingRef.current, regulations)))

  // ------------------------------------------------------------------ AI studios
  const applyAIOps = (ops, label) => {
    if (!ops?.length) return 0
    commit(applyOperations(drawingRef.current, ops).drawing)
    if (label) setToast(`${label}: ${ops.length} changes applied (Undo with ⌘Z)`)
    return ops.length
  }
  const runStructural = () => withLoading('structure', async () => {
    openLeft('structure')
    const existing = drawingRef.current.elements.filter((e) => STRUCTURE_TYPES.includes(e.type)).map((e) => ({ op: 'delete', id: e.id }))
    const r = await api.structural(project())
    setStructural(r)
    applyAIOps([...existing, ...r.operations, { op: 'settings', settings: { show_structure: true } }], 'Structure')
    return r
  })
  const autoStructure = () => {
    const r = generateStructure(drawingRef.current)
    if (!r.columns) { setToast('Draw some rooms or walls first.'); return }
    commit(applyOperations(drawingRef.current, r.operations).drawing)
    setToast(`Placed ${r.columns} columns, ${r.beams} beams and ${r.footings} footings. They stay aligned as you edit.`)
  }
  const runGuide = () => withLoading('guide', async () => {
    openLeft('build')
    const r = await api.buildGuide({ ...project(), structural: structural?.report || null })
    setGuide(r)
    return r
  })
  const runInterior = (opts) => withLoading('interior', async () => {
    openLeft('interior')
    const r = await api.interior({ ...project(), ...opts })
    setInterior(r)
    applyAIOps(r.operations, 'Interior design')
    return r
  })
  const importPlan = async (file) => {
    const att = await fileToB64(file)
    setMessages((m) => [...m, { role: 'user', content: `Import this plan: ${file.name}`, images: [att.preview] }])
    setBusy(true)
    try {
      const res = await api.importPlan({ attachments: [{ mime_type: att.mime_type, data: att.data }] })
      const n = applyAIOps(res.operations)
      say(res.message, { changes: n, suggestions: res.suggestions })
      setView('2d')
      setTimeout(() => planRef.current?.fit(), 100)
    } catch (e) {
      say(`⚠️ ${e.message}`, { error: true })
    } finally {
      setBusy(false)
    }
  }

  // ------------------------------------------------------------------ cost, review, versions
  const locationLabel = [location.city, location.state, location.country].filter(Boolean).join(', ') || site?.address || ''
  const fetchRates = () => withLoading('cost', async () => {
    openLeft('cost')
    if (!locationLabel) throw new Error('Tell me where you will build first (Rules tab, or pick your plot on the map).')
    const items = Object.entries(RATE_ITEMS).map(([key, [, label, unit]]) => ({ key, label, unit, current: costCfg.rates?.[key] }))
    const r = await api.costRates({ location: locationLabel, currency: costCfg.currency, quality: costCfg.quality, items })
    setCostCfg((c) => ({ ...c, rates: { ...c.rates, ...r.rates } }))
    setCostAi(r)
    return r
  })
  const saveVersion = (name) => {
    const v = makeVersion(drawingRef.current, name)
    setVersions((l) => [v, ...l])
    setToast(`Saved “${v.name}”. Compare or restore it in Review → Versions.`)
    return v
  }
  const restoreVersion = (v) => {
    saveVersion(`Before restoring “${v.name}”`)
    commit({ ...v.drawing, settings: { ...v.drawing.settings, active_level: 0 } })
    setSelected([])
    setToast(`Restored “${v.name}”. Your previous design was saved as a version, and ⌘Z undoes this.`)
  }
  const showIds = (ids) => { setHighlight(ids); setSelected(ids); setView('2d'); setTimeout(() => planRef.current?.zoomTo(ids), 60) }
  const exportElevSvg = (key) => {
    const v = allViews(drawingRef.current, cuts).find((x) => x.key === key)
    if (!v) return
    const b = primBounds(v.prims), pad = 1
    const px = (b.w + 2 * pad) / 1600
    const markup = renderToStaticMarkup(
      <svg xmlns="http://www.w3.org/2000/svg" viewBox={`${b.x - pad} ${b.y - pad} ${b.w + 2 * pad} ${b.h + 2 * pad}`} width={1600} height={Math.round((1600 * (b.h + 2 * pad)) / (b.w + 2 * pad))}>
        <rect x={b.x - pad} y={b.y - pad} width={b.w + 2 * pad} height={b.h + 2 * pad} fill="#fff" />
        <CadPrims prims={v.prims} mode="print" px={px} lwScale={px * 3.2} />
      </svg>,
    )
    download(new Blob([markup], { type: 'image/svg+xml' }), `${slug(drawing.name)}-${v.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.svg`)
  }

  // ------------------------------------------------------------------ photorealistic renders
  const setJob = (id, patch) => setRenderJobs((js) => js.map((j) => (j.id === id ? { ...j, ...patch } : j)))
  const elevationShot = async (side) => {
    const prims = elevationPrims(drawingRef.current, side)
    if (!prims.length) return null
    const b = primBounds(prims), pad = 1, W = 1400
    const H = Math.round((W * (b.h + 2 * pad)) / (b.w + 2 * pad)), px = (b.w + 2 * pad) / W
    const markup = renderToStaticMarkup(
      <svg xmlns="http://www.w3.org/2000/svg" width={W} height={H} viewBox={`${b.x - pad} ${b.y - pad} ${b.w + 2 * pad} ${b.h + 2 * pad}`}>
        <rect x={b.x - pad} y={b.y - pad} width={b.w + 2 * pad} height={b.h + 2 * pad} fill="#fff" />
        <CadPrims prims={prims} mode="print" px={px} lwScale={px * 3.2} minTextPx={9} />
      </svg>,
    )
    return toJpeg(await markupToPng(markup, W, H, 1), 0.85, 1400)
  }
  const planShot = async (lvl) => {
    const markup = renderToStaticMarkup(<StaticPlan drawing={drawingRef.current} level={lvl} width={1400} height={1000} title={drawingRef.current.name} subtitle="Floor plan" />)
    return toJpeg(await markupToPng(markup, 1400, 1000, 1), 0.85, 1400)
  }
  // 3D reference shots from each camera (labels and simulation UI hidden)
  const capture3D = async (cameras) => {
    const prev = { camera, layout }
    const shots = {}
    if (!cameras.length) return shots
    setCapturing(true)
    try {
      setSim({ sunPlaying: false, buildPlaying: false, explode: false })
      setViewOverride({ show_structure: false })
      setLayout((l) => ({ ...l, left: false, right: false })) // wide canvas → landscape reference shots
      setView('3d')
      await wait(1100)
      for (const cam of cameras) {
        setCameraState(cam); setCameraNonce((n) => n + 1)
        await wait(cam === 'iso' ? 1500 : 1100)
        const src = sceneRef.current?.snapshot()
        if (src) shots[cam] = await toJpeg(src, 0.85, 1600)
      }
    } finally {
      setViewOverride(null)
      setLayout(prev.layout)
      setCameraState(prev.camera); setCameraNonce((n) => n + 1)
      setCapturing(false)
      setView('render')
    }
    return shots
  }
  const generateRenders = async (opts) => {
    const d = drawingRef.current
    const stamp = Date.now().toString(36)
    const rooms = d.elements.filter((e) => e.type === 'room')
    const jobs = [
      ...(opts.views || []).filter((v) => RENDER_VIEWS.some((x) => x.key === v)).map((v, i) => ({ id: `${stamp}-${i}`, view: v, label: viewLabel({ view: v }) })),
      ...(opts.interiors || []).map((rid, i) => ({ id: `${stamp}-r${i}`, view: 'interior', room_id: rid, roomName: rooms.find((r) => r.id === rid)?.name, label: `${rooms.find((r) => r.id === rid)?.name || 'Room'} interior` })),
    ].map((j) => ({ ...j, ...opts, status: 'queued' }))
    if (!jobs.length) return []
    setRenderJobs(jobs)
    setView('render')
    // 1. reference images
    const cams = [...new Set(jobs.filter((j) => j.view !== 'interior').map((j) => RENDER_VIEWS.find((v) => v.key === j.view).camera))]
    jobs.forEach((j) => setJob(j.id, { status: 'running', stage: 'Taking reference shots' }))
    let shots = {}
    try { shots = await capture3D(cams) } catch { /* continue without 3D refs */ }
    const levelOfRoom = (rid) => levelOf(rooms.find((r) => r.id === rid) || {})
    const prepared = []
    for (const j of jobs) {
      const v = RENDER_VIEWS.find((x) => x.key === j.view)
      const refs = []
      if (v && shots[v.camera]) refs.push(toRef(shots[v.camera], '3d'))
      if (v?.elevation) { const e = await elevationShot(v.elevation); if (e) refs.push(toRef(e, 'elevation')) }
      let ref = v ? shots[v.camera] : null
      if (j.view === 'interior') { ref = await planShot(levelOfRoom(j.room_id)); refs.push(toRef(ref, 'plan')) }
      prepared.push({ ...j, refs, ref })
      setJob(j.id, { ref, stage: 'Waiting' , status: 'queued' })
    }
    // 2. generate, two at a time
    const done = []
    const runOne = async (j) => {
      setJob(j.id, { status: 'running', stage: 'Creating the photo' })
      try {
        const r = await api.render({
          drawing: d, view: j.view, room_id: j.room_id || null, references: j.refs, time_of_day: j.time_of_day, season: j.season,
          style: j.style || '', extra: j.extra || '', location: locationLabel, aspect_ratio: j.aspect_ratio || '16:9',
        })
        const rec = {
          id: `r-${j.id}`, view: j.view, room_id: j.room_id, roomName: j.roomName, time_of_day: j.time_of_day, season: j.season,
          style: j.style, extra: j.extra, aspect_ratio: j.aspect_ratio, created: Date.now(), design: d.name, model: r.model,
          src: `data:${r.mime_type};base64,${r.image}`, ref: j.ref,
        }
        await saveRender(rec)
        setRenders((l) => [rec, ...l])
        setRenderJobs((js) => js.filter((x) => x.id !== j.id))
        done.push(rec)
      } catch (e) {
        setJob(j.id, { status: 'error', error: e.message })
      }
    }
    const queue = [...prepared]
    await Promise.all([0, 1].map(async () => { while (queue.length) await runOne(queue.shift()) }))
    if (done.length) setToast(`${done.length} photo${done.length > 1 ? 's' : ''} ready`)
    return done
  }
  const regenerateRender = (r) => generateRenders({
    views: r.view === 'interior' ? [] : [r.view], interiors: r.view === 'interior' ? [r.room_id] : [],
    time_of_day: r.time_of_day, season: r.season, style: r.style, extra: r.extra, aspect_ratio: r.aspect_ratio,
  })
  const downloadRender = (r) => download(r.src, `${slug(r.design || drawing.name)}-${viewLabel(r).toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${r.time_of_day.replace(' ', '-')}.${r.src.startsWith('data:image/jpeg') ? 'jpg' : 'png'}`)

  const playBuild = () => { setCamera('iso'); setSim({ buildPlaying: true, buildNonce: sim.buildNonce + 1 }); setBuildProgress(0) }

  // Chat "action" operations → app features
  const runAction = async ({ action, args }) => {
    switch (action) {
      case 'structural_design': { const r = await runStructural(); if (r) say(`**Structure designed:** ${r.report.system || ''}. ${r.operations.length} members drawn. Details are in the **Structure** tab.`, { suggestions: ['Explain the foundation simply', 'Show the structure in 3D', 'How do I build it?'] }); break }
      case 'build_guide': { const r = await runGuide(); if (r) say(`Your build guide is ready: about **${r.report.timeline_weeks ?? '?'} weeks**. See the **Build** tab, or watch it being built in 3D.`, { suggestions: ['Watch it being built', 'What do I do first?', 'Export everything as a PDF'] }); break }
      case 'interior_design': { const r = await runInterior({ style: args.style || 'Modern warm', budget: args.budget || 'Mid-range', room_ids: args.room_ids || [] }); if (r) say(`Interiors done in **${args.style || 'Modern warm'}** style. The shopping list is in the **Interior** tab.`, { suggestions: ['Walk me through it in 3D', 'Make it cheaper'] }); break }
      case 'find_nearby': {
        if (!site) { say('Tell me where your plot is first, e.g. “my plot is in Koramangala, Bengaluru”, or pick it on the map.'); setView('map'); break }
        openLeft('site'); setView('map')
        const cats = await findNearby()
        if (cats) say(`**Nearest places:**\n${cats.filter((c) => c.items[0]).slice(0, 9).map((c) => `- **${c.label}**: ${c.items[0].name}, ${(c.items[0].distance_m / 1000).toFixed(1)} km ${c.items[0].direction}`).join('\n')}`)
        break
      }
      case 'site_analysis': { if (!site) { setView('map'); break } openLeft('site'); const r = await analyseSite(); if (r) say(r.report.summary || 'Site analysed.'); break }
      case 'find_regulations': { if (location.country) await fetchRegulations(location); else openLeft('rules'); break }
      case 'compliance_check': { openLeft('rules'); await runCompliance(); break }
      case 'locate': {
        if (!args.query) break
        const s = await locate(args.query)
        if (s) {
          setView('map'); openLeft('site')
          const cats = await findNearby(s)
          say(`Found **${s.address}**.${cats ? ` The nearest hospital is ${cats.find((c) => c.key === 'hospital')?.items[0]?.name || 'not nearby'}; see the full list in **Site**.` : ''}`, { suggestions: ['Analyse this site', 'Find local building rules', 'Give me 3 house designs for this plot'] })
        }
        break
      }
      case 'play_build_animation': playBuild(); break
      case 'play_sun_study': setView('3d'); setSim({ sunPlaying: true }); break
      case 'explode_floors': setView('3d'); setSim({ explode: true }); break
      case 'export_pdf': exportPdf(); break
      case 'export_dxf': exportAs('dxf'); break
      case 'cad_view': setView('2d'); setCadMode(args?.on ?? true); break
      case 'show_elevations': setView('elev'); setElevTab(VIEWS[args?.side] ? args.side : 'all'); break
      case 'show_section': {
        const axis = args?.axis === 'v' ? 'v' : 'h'
        if (typeof args?.at === 'number') setCuts((c) => ({ ...c, [axis]: args.at }))
        setView('elev'); setElevTab(axis === 'v' ? 'B' : 'A'); break
      }
      case 'cost_estimate': {
        openLeft('cost')
        if (args?.ai_rates) await fetchRates()
        const e = estimateCost(drawingRef.current, costCfg)
        if (e.lines.length) say(`Rough cost: **${money(e.total, e.currency)}** (${money(e.perArea, e.currency)} per m² of floor). The full bill of quantities is in the **Cost** tab. Edit any rate there.`, { suggestions: ['How can I cut the cost?', 'Get local rates from the web', 'Export everything as a PDF'] })
        break
      }
      case 'design_check': {
        openLeft('review')
        const r = designChecks(drawingRef.current)
        if (r.score !== null) say(r.items.length ? `Design score **${r.score}/100**: ${r.counts.error} must-fix and ${r.counts.warn} worth fixing. Top issues:\n${r.items.slice(0, 4).map((i) => `- **${i.title}**: ${i.detail}`).join('\n')}\n\nOpen **Review** for one-click fixes.` : `Design score **${r.score}/100**. Everything checks out.`, { suggestions: r.items.length ? ['Fix these issues', 'Why do rooms need 10% windows?'] : [] })
        break
      }
      case 'save_version': saveVersion(args?.name); break
      case 'render_photos': {
        const views = (Array.isArray(args?.views) && args.views.length ? args.views : ['corner', 'front', 'aerial']).slice(0, 7)
        const out = await generateRenders({ views, interiors: [], time_of_day: args?.time_of_day || 'golden hour', season: args?.season || 'summer', style: args?.style || settings.style || '', extra: args?.extra || '', aspect_ratio: '16:9' })
        if (out.length) say(`Here ${out.length > 1 ? 'are' : 'is'} **${out.length} photo${out.length > 1 ? 's' : ''}** of your house. They're in the **Photos** view, where you can compare each one with the 3D model.`, { suggestions: ['Show it at dusk', 'Make an aerial photo', 'Export everything as a PDF'] })
        break
      }
      default: break
    }
  }

  const applyUi = async (ui) => {
    if (ui.view) setView(ui.view)
    if (ui.camera) { setCameraState(ui.camera); setCameraNonce((n) => n + 1) }
    if (ui.location) {
      const loc = { ...EMPTY_LOCATION, ...ui.location }
      setLocation(loc)
      if (loc.country) {
        fetchRegulations(loc).then((r) => r && say(
          `I found **${r.categories.reduce((a, c) => a + c.items.length, 0)} regulations** and **${r.permits.length} permits** for ${[loc.city, loc.state, loc.country].filter(Boolean).join(', ')}. They're in the **Rules** tab, and I'll follow them from now on.`,
          { suggestions: ['Make my design follow the local rules', 'Which permits do I need first?', 'Check my plan for compliance'] },
        ))
      }
    }
    for (const a of ui.actions || []) await runAction(a)
  }

  // ------------------------------------------------------------------ chat
  const sendChat = useCallback(async (text, attachments = [], opts = {}, base = null) => {
    const userMsg = { role: 'user', content: text, images: attachments.map((a) => a.preview) }
    const history = [...(base || messages), userMsg]
    setMessages(history)
    setBusy(true)
    try {
      const res = await api.chat({
        messages: history.filter((m) => !m.error).map(({ role, content }) => ({ role, content })),
        attachments: attachments.map(({ mime_type, data }) => ({ mime_type, data })),
        selected_ids: selected,
        want_options: !!opts.wantOptions,
        ...project(),
      })
      if (res.options?.length) {
        const id = `m${Date.now().toString(36)}`
        optionBases.current[id] = drawingRef.current
        say(res.message, { id, options: res.options, chosen: null, suggestions: res.suggestions, sources: res.sources })
        if (!layout.right) setToast(`${res.options.length} options are ready in the chat`)
        return
      }
      const { drawing: next, ui, notes } = applyOperations(drawingRef.current, res.operations)
      const edits = res.operations.filter((op) => !['view', 'set_location', 'action'].includes(op.op))
      if (edits.length) commit(next)
      const added = res.operations.filter((op) => op.op === 'add').map((op) => next.elements.find((e) => e.id === op.element?.id)?.id).filter(Boolean)
      const remaining = new Set(next.elements.map((e) => e.id))
      setSelected((sel) => (added.length && added.length <= 3 ? added : sel.filter((id) => remaining.has(id))))
      say(res.message, { suggestions: res.suggestions, changes: edits.length, notes, sources: res.sources, warnings: res.warnings })
      await applyUi(ui)
    } catch (e) {
      say(`⚠️ ${e.message}`, { error: true })
    } finally {
      setBusy(false)
    }
  }, [messages, selected, regulations, site, nearby, siteAnalysis, structural, commit, fetchRegulations, layout.right]) // eslint-disable-line react-hooks/exhaustive-deps

  const retry = () => {
    const idx = messages.map((m) => m.role).lastIndexOf('user')
    if (idx < 0) return
    sendChat(messages[idx].content, [], {}, messages.slice(0, idx))
  }

  // ------------------------------------------------------------------ design options
  const resolveOption = (i, j) => {
    const m = messages[i]
    const key = `${m.id || i}:${j}`
    if (!optionCache.current.has(key)) {
      const base = optionBases.current[m.id] || drawingRef.current
      optionBases.current[m.id] ||= base
      optionCache.current.set(key, applyOperations(base, m.options[j].operations).drawing)
    }
    return optionCache.current.get(key)
  }
  const chooseOption = async (i, j) => {
    const m = messages[i]
    if (m.chosen === j) return
    if (m.chosen != null && optionApplied.current[m.id] !== hist.past.length &&
      !window.confirm('Switching options replaces the changes you made after picking the previous one. Continue?')) return
    const base = optionBases.current[m.id] || drawingRef.current
    const opt = m.options[j]
    const { drawing: next, ui } = applyOperations(base, opt.operations)
    setPreview(null)
    commit(next)
    optionApplied.current[m.id] = hist.past.length + 1
    setMessages((ms) => ms.map((x, k) => (k === i ? { ...x, chosen: j } : x)))
    setSelected([])
    say(`Using **${opt.title}**. Click anything on the plan to adjust it, drag to move, or tell me what to change.`, {
      changes: opt.operations.length, suggestions: ['Make the living room bigger', 'Show it in 3D', 'Design the structure', 'Export everything as a PDF'],
    })
    if (view === '2d') setTimeout(() => planRef.current?.fit(), 80)
    await applyUi(ui)
  }

  // ------------------------------------------------------------------ element actions
  const updateEl = (id, changes) => run([{ op: 'update', id, changes }])
  const updateMany = (ids, changes) => run(ids.map((id) => ({ op: 'update', id, changes })))
  const replaceEl = (id, value) => {
    const d = drawingRef.current
    const others = new Set(d.elements.filter((e) => e.id !== id).map((e) => e.id))
    const el = { ...value, id: uniqueId(String(value.id || id), others) }
    commit({ ...d, elements: d.elements.map((e) => (e.id === id ? el : e)) })
    setSelected([el.id])
  }
  const deleteEls = (ids) => { run(ids.map((id) => ({ op: 'delete', id }))); setSelected([]) }
  const duplicateEl = (id) => {
    const newId = uniqueId(`${id}-copy`, new Set(drawingRef.current.elements.map((e) => e.id)))
    run([{ op: 'duplicate', id, new_id: newId, dx: 1, dy: 1 }])
    setSelected([newId])
  }
  const selectedEls = drawing.elements.filter((e) => selected.includes(e.id))
  const copySel = () => { if (selectedEls.length) { clipboard.current = selectedEls.map((e) => ({ ...e })); setToast(`Copied ${selectedEls.length} item${selectedEls.length > 1 ? 's' : ''}`) } }
  const cutSel = () => { if (selectedEls.length) { copySel(); deleteEls(selected) } }
  const paste = () => {
    if (!clipboard.current.length) return
    const sameFloor = clipboard.current.every((e) => levelOf(e) === level)
    const ops = pasteOps(clipboard.current, drawingRef.current, { dx: sameFloor ? 1 : 0, dy: sameFloor ? 1 : 0, level })
    run(ops)
    setSelected(ops.map((o) => o.element.id))
    clipboard.current = clipboard.current.map((e) => translate(e, sameFloor ? 1 : 0, sameFloor ? 1 : 0))
  }
  const selectAll = () => setSelected(drawing.elements.filter((e) => levelOf(e) === level && !e.hidden && !e.locked && e.type !== 'site' && (settings.show_structure || !STRUCTURE_TYPES.includes(e.type))).map((e) => e.id))
  const selectType = (type, kind) => {
    const ids = drawing.elements.filter((e) => e.type === type && (!kind || e.kind === kind) && !e.hidden).map((e) => e.id)
    setSelected(ids)
    if (STRUCTURE_TYPES.includes(type) && !settings.show_structure) onSettings({ show_structure: true })
    openLeft('props')
  }
  const rotateSel = (els = selectedEls) => els.length && run(rotateOps(els))
  const moveFloor = (dl) => {
    const ops = selectedEls.filter((e) => levelOf(e) + dl >= 0).map((e) => ({ op: 'update', id: e.id, changes: { level: levelOf(e) + dl } }))
    if (!ops.length) return
    run(ops)
    setLevel(level + dl)
  }
  const editEl = (id) => {
    setSelected([id])
    openLeft('props')
    setTimeout(() => document.querySelector('.props input[type=text], .props input')?.focus(), 80)
  }
  const zoomTo = (id) => { setSelected([id]); setView('2d'); const el = drawing.elements.find((e) => e.id === id); if (el && levelOf(el) !== level) setLevel(levelOf(el)); setTimeout(() => planRef.current?.zoomTo([id]), 60) }
  const onSelect3D = (id, add) => {
    if (!id) return setSelected([])
    setSelected((s) => (add ? (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]) : [id]))
  }
  const onSettings = (patch) => run([{ op: 'settings', settings: patch }])
  const keepAligned = settings.keep_structure_aligned !== false
  const check = useMemo(() => structureCheck(drawing), [drawing])
  const toggleLeft = () => setLayout((l) => ({ ...l, left: !l.left }))
  const toggleRight = () => setLayout((l) => ({ ...l, right: !l.right }))
  const focusMode = () => setLayout((l) => { const both = l.left || l.right; return { ...l, left: !both, right: !both } })

  // ------------------------------------------------------------------ keyboard
  useEffect(() => {
    const onKey = (e) => {
      const mod = e.metaKey || e.ctrlKey
      const k = e.key.toLowerCase()
      if (mod && k === 'k') { e.preventDefault(); setPalette((p) => !p); return }
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName) || palette) return
      if (mod && k === 'z') { e.preventDefault(); dispatch({ type: e.shiftKey ? 'redo' : 'undo' }) }
      else if (mod && k === 'y') { e.preventDefault(); dispatch({ type: 'redo' }) }
      else if (mod && k === 'a') { e.preventDefault(); selectAll() }
      else if (mod && k === 'c') { e.preventDefault(); copySel() }
      else if (mod && k === 'x') { e.preventDefault(); cutSel() }
      else if (mod && k === 'v') { e.preventDefault(); paste() }
      else if (mod && k === 'd' && selected.length) { e.preventDefault(); selected.forEach(duplicateEl) }
      else if (mod && k === 'p') { e.preventDefault(); exportPdf() }
      else if (mod) return
      else if ((e.key === 'Delete' || e.key === 'Backspace') && selected.length) { e.preventDefault(); deleteEls(selected) }
      else if (e.key === 'Escape') { setSelected([]); setTool('select'); setPreview(null); setCtx(null) }
      else if (k === 'r' && selected.length) { e.preventDefault(); rotateSel() }
      else if (e.key === '[') toggleLeft()
      else if (e.key === ']') toggleRight()
      else if (e.key === '\\') focusMode()
      else if (k === 'v' && !e.shiftKey) setTool('select')
      else if (e.key.startsWith('Arrow') && selected.length && view === '2d') {
        e.preventDefault()
        const step = e.shiftKey ? 1 : 0.1
        const [dx, dy] = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key]
        const set = new Set(selected)
        commit({ ...drawing, elements: drawing.elements.map((el) => (set.has(el.id) && !el.locked ? translate(el, dx, dy) : el)) })
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  // ------------------------------------------------------------------ export
  const ensure3D = async () => {
    if (view !== '3d') { setView('3d'); await wait(1600) }
  }
  const blobToDataUrl = (blob) => new Promise((r) => { const f = new FileReader(); f.onload = () => r(f.result); f.readAsDataURL(blob) })
  const exportAs = async (kind) => {
    setMenu(false)
    const name = slug(drawing.name)
    try {
      if (kind === 'pdf') return exportPdf()
      if (kind === 'dxf') {
        download(new Blob([drawingToDxf(drawing)], { type: 'application/dxf' }), `${name}-plans.dxf`)
        const u = unitsOf(drawing)
        setToast(`DXF saved: every floor on CAD layers, drawn 1:1 in ${u === 'ft' || u === 'in' ? 'inches' : 'millimetres'}. Opens in AutoCAD, BricsCAD, LibreCAD.`)
      }
      if (kind === 'json') download(new Blob([JSON.stringify(drawing, null, 2)], { type: 'application/json' }), `${name}.archgen.json`)
      if (kind === 'svg' || kind === 'png2d') {
        if (view !== '2d') { setView('2d'); await wait(300) }
        const svg = planRef.current.svg()
        if (kind === 'svg') download(new Blob([svgString(svg)], { type: 'image/svg+xml' }), `${name}-plan.svg`)
        else download(await svgToPng(svg), `${name}-plan.png`)
      }
      if (kind === 'png3d') { await ensure3D(); download(sceneRef.current.snapshot(), `${name}-3d.png`) }
      if (kind === 'glb') { await ensure3D(); download(await sceneRef.current.exportGLB(), `${name}.glb`) }
      if (kind === 'html') {
        await ensure3D()
        const html = await viewerHtml(await sceneRef.current.exportGLB(), drawing.name)
        download(new Blob([html], { type: 'text/html' }), `${name}-3d-viewer.html`)
        setToast('Saved! Send the .html file to anyone. It opens in any browser.')
      }
      if (kind === 'video') await recordVideo()
      if (kind === 'report') {
        if (view !== '2d') { setView('2d'); await wait(300) }
        const planPng = await blobToDataUrl(await svgToPng(planRef.current.svg(), 1.5))
        let view3d = null
        try { await ensure3D(); view3d = sceneRef.current?.snapshot() } catch { /* optional */ }
        const md = projectMarkdown({ drawing, site, nearby, siteAnalysis, regulations, structural, guide, interior })
        download(new Blob([reportHtml(md, { title: drawing.name, planPng, view3d })], { type: 'text/html' }), `${name}-project-report.html`)
        setToast('Web report saved.')
      }
    } catch (e) {
      setToast(`Export failed: ${e.message}`)
    }
  }

  // Full PDF: every floor plan, structural plans, six 3D views + X-ray, and all studio reports.
  const exportPdf = async () => {
    if (pdfBusy) return
    setMenu(false)
    const d = drawingRef.current
    if (!d.elements.length) { setToast('Draw or generate a design first.'); return }
    const prev = { view, camera, sim, layout }
    try {
      setPdfBusy('Drawing floor plans…')
      // portrait sheets for tall plans, landscape for wide ones
      const bb = drawingBounds(d.elements.filter((e) => !e.hidden))
      const orientation = bb.h > bb.w * 1.1 ? 'p' : 'l'
      const [W, H] = orientation === 'p' ? [1100, 1500] : [1600, 1100]
      const levels = [...new Set(d.elements.filter((e) => !e.hidden && ['room', 'wall', 'door', 'window', 'stair', 'furniture'].includes(e.type)).map(levelOf))].sort((a, b) => a - b)
      const plans = []
      for (const l of levels.length ? levels : [0]) {
        const markup = renderToStaticMarkup(<StaticPlan drawing={d} level={l} width={W} height={H} title={`${d.name} · ${levelName(l)}`} subtitle="Floor plan · dimensions in metres" />)
        plans.push({ level: l, png: await markupToPng(markup, W, H, 1.4), orientation })
      }
      const structLevels = [...new Set(d.elements.filter((e) => STRUCTURE_TYPES.includes(e.type) && !e.hidden).map((e) => (e.type === 'footing' ? 0 : levelOf(e))))].sort((a, b) => a - b)
      const structure = []
      for (const l of structLevels) {
        setPdfBusy(`Drawing structural plan ${levelName(l).toLowerCase()}…`)
        const markup = renderToStaticMarkup(<StaticPlan drawing={d} level={l} structure width={W} height={H} title={`${d.name} · Structure · ${levelName(l)}`} subtitle="Columns, beams and footings · dimensions in metres" />)
        structure.push({ level: l, png: await markupToPng(markup, W, H, 1.4), orientation })
      }
      setPdfBusy('Rendering 3D views…')
      setSim({ sunPlaying: false, buildPlaying: false, explode: false })
      setViewOverride({ show_structure: false })
      setLayout((l) => ({ ...l, left: false, right: false })) // wide canvas → landscape renders
      if (view === '3d') await wait(900)
      await ensure3D()
      const views = []
      for (const [cam, label] of CAMERAS) {
        setPdfBusy(`Rendering 3D views: ${label.toLowerCase()}…`)
        setCameraState(cam); setCameraNonce((n) => n + 1)
        await wait(cam === 'iso' ? 1400 : 900)
        const src = sceneRef.current?.snapshot()
        if (src) views.push({ label: `${label} view`, src: await toJpeg(src) })
      }
      if (structLevels.length) {
        setViewOverride({ show_structure: true, show_roof: false })
        setCameraState('iso'); setCameraNonce((n) => n + 1)
        await wait(1300)
        const src = sceneRef.current?.snapshot()
        if (src) views.push({ label: 'Structure (X-ray): footings, columns and beams', src: await toJpeg(src) })
      }
      setViewOverride(null)
      setPdfBusy('Writing the PDF…')
      await wait(40)
      const pdf = buildPdf({
        drawing: d, images: { cover: views[0]?.src, plans, structure, views }, site, nearby, siteAnalysis, regulations, compliance,
        structural, guide, interior, check: structureCheck(d), location,
        cost: estimateCost(d, costCfg), checks: designChecks(d), cuts,
        renders: await Promise.all(renders.filter((r) => !r.design || r.design === d.name).slice(0, 8).map(async (r) => ({ label: `${viewLabel(r)} · ${r.time_of_day}, ${r.season}`, src: await toJpeg(r.src, 0.85, 1800) }))),
      })
      download(pdf.output('blob'), `${slug(d.name)}-project.pdf`)
      setToast(`PDF saved: ${pdf.getNumberOfPages()} pages`)
    } catch (e) {
      setToast(`PDF export failed: ${e.message}`)
    } finally {
      setViewOverride(null)
      setLayout(prev.layout)
      setView(prev.view)
      setCameraState(prev.camera); setCameraNonce((n) => n + 1)
      setPdfBusy('')
    }
  }
  const recordVideo = async () => {
    await ensure3D()
    setRecording(true)
    setCameraState('tour'); setCameraNonce((n) => n + 1)
    try {
      const blob = await sceneRef.current.record(12)
      download(blob, `${slug(drawing.name)}-tour.webm`)
      setToast('Video saved!')
    } catch (e) {
      setToast(e.message)
    } finally {
      setRecording(false)
    }
  }
  const openFile = async (file) => {
    try {
      const d = JSON.parse(await file.text())
      if (!Array.isArray(d.elements)) throw new Error('Not an ArchGenerate file')
      dispatch({ type: 'load', drawing: { ...emptyDrawing(), ...d } })
      setSelected([])
      setTimeout(() => planRef.current?.fit(), 50)
    } catch (e) {
      setToast(`Could not open: ${e.message}`)
    }
  }
  const newProject = () => {
    if (drawing.elements.length && !window.confirm('Start a new design? The current one will be cleared (export it first if you want to keep it).')) return
    dispatch({ type: 'load', drawing: emptyDrawing() })
    setMessages([WELCOME]); setSelected([]); setCompliance(null); setStructural(null); setGuide(null); setInterior(null)
  }

  // ------------------------------------------------------------------ menus
  const ctxItems = (c) => {
    if (!c.id || !selected.length) {
      return [
        { label: 'Paste', icon: ClipboardPaste, hint: '⌘V', run: paste, disabled: !clipboard.current.length },
        { label: 'Select all on this floor', icon: SquareDashedMousePointer, hint: '⌘A', run: selectAll },
        { label: 'Fit to screen', icon: Maximize2, run: () => planRef.current?.fit() },
        'sep',
        { label: 'Auto-place structure from walls', icon: Zap, run: autoStructure },
        { label: settings.show_structure ? 'Hide structure' : 'Show structure', icon: Bone, run: () => onSettings({ show_structure: !settings.show_structure }) },
        { label: 'Add a floor above', icon: Plus, run: () => setLevel(maxLevel + 1) },
        'sep',
        { label: 'Ask AI for 3 design options', icon: Sparkles, run: () => sendChat('Give me 3 different design options for this project', [], { wantOptions: true }) },
      ]
    }
    const many = selected.length > 1
    const first = selectedEls[0]
    return [
      { label: many ? `Edit ${selected.length} items` : `Edit ${describe(first)}`, icon: SlidersHorizontal, run: () => openLeft('props') },
      { label: 'Ask AI to change this…', icon: Sparkles, run: openChat },
      { label: 'Give me 3 alternatives', icon: LayersIcon, run: () => sendChat(`Give me 3 alternative options for the selected ${many ? 'items' : describe(first)}`, [], { wantOptions: true }) },
      'sep',
      { label: 'Duplicate', icon: Copy, hint: '⌘D', run: () => selected.forEach(duplicateEl) },
      { label: 'Copy', icon: Copy, hint: '⌘C', run: copySel },
      { label: 'Cut', icon: Scissors, hint: '⌘X', run: cutSel },
      { label: 'Paste', icon: ClipboardPaste, hint: '⌘V', run: paste, disabled: !clipboard.current.length },
      { label: 'Rotate 90°', icon: RotateCw, hint: 'R', run: () => rotateSel() },
      first && { label: `Select all ${first.type === 'furniture' ? `${first.kind || 'furniture'}s` : `${first.type.replace(/_/g, ' ')}s`}`, icon: MousePointerClick, run: () => selectType(first.type, first.type === 'furniture' ? first.kind : undefined) },
      'sep',
      { label: 'Move to floor above', icon: ArrowUpToLine, run: () => moveFloor(1) },
      { label: 'Move to floor below', icon: ArrowDownToLine, run: () => moveFloor(-1), disabled: selectedEls.every((e) => levelOf(e) === 0) },
      { label: selectedEls.every((e) => e.locked) ? 'Unlock' : 'Lock', icon: selectedEls.every((e) => e.locked) ? LockOpen : Lock, run: () => updateMany(selected, { locked: selectedEls.every((e) => e.locked) ? undefined : true }) },
      { label: 'Hide', icon: EyeOff, run: () => { updateMany(selected, { hidden: true }); setSelected([]) } },
      'sep',
      { label: 'Delete', icon: Trash2, hint: '⌫', danger: true, run: () => deleteEls(selected) },
    ].filter(Boolean)
  }

  const commands = () => {
    const c = []
    const add = (group, label, run, icon, hint, keywords) => c.push({ id: `${group}:${label}`, group, label, run, icon, hint, keywords })
    add('AI', 'Ask AI for 3 design options', () => sendChat('Give me 3 different design options for this project, researched for my site', [], { wantOptions: true }), Sparkles, null, 'alternatives ideas')
    add('AI', 'Design the structure with AI', runStructural, Building2)
    add('AI', 'Create the build guide', runGuide, TAB_ICONS.build)
    add('AI', 'Design the interiors', () => runInterior({ style: 'Modern warm', budget: 'Mid-range', room_ids: [] }), TAB_ICONS.interior)
    add('AI', 'Find nearby places', () => runAction({ action: 'find_nearby', args: {} }), MapIcon)
    add('AI', 'Analyse the site', () => runAction({ action: 'site_analysis', args: {} }), Sun)
    add('AI', 'Check the plan against local rules', () => runAction({ action: 'compliance_check', args: {} }), TAB_ICONS.rules)
    add('Export', 'Export PDF (all views, structure, guide)', exportPdf, FileDown, '⌘P', 'print report')
    add('Export', 'Export bill of quantities (.csv)', () => download(new Blob([boqCsv(estimateCost(drawing, costCfg), unitsOf(drawing))], { type: 'text/csv' }), `${slug(drawing.name)}-bill-of-quantities.csv`), Calculator, '', 'boq cost excel')
    add('View', 'Elevations', () => { setView('elev'); setElevTab('all') }, Building, '', 'facade front back side')
    add('View', 'Section A-A (horizontal cut)', () => { setView('elev'); setElevTab('A') }, Scissors, '', 'section cut')
    add('View', 'Section B-B (vertical cut)', () => { setView('elev'); setElevTab('B') }, Scissors, '', 'section cut')
    add('AI', 'Create realistic photos of the house', () => { setView('render') }, Camera, '', 'render photorealistic image picture')
    add('Review', 'Run design checks', () => openLeft('review'), ShieldCheck, '', 'validate daylight room size')
    add('Review', 'Save a version', () => saveVersion(), History, '', 'snapshot checkpoint')
    add('Review', 'Cost estimate', () => openLeft('cost'), Calculator, '', 'budget price boq')
    add('Review', 'Get local construction rates (AI)', fetchRates, Globe, '', 'cost price web')
    add('Export', 'Export AutoCAD DXF (layers, all floors)', () => exportAs('dxf'), DraftingCompass, '', 'cad autocad dwg dxf')
    add('View', cadMode ? 'Leave CAD view' : 'CAD view (AutoCAD style)', () => { setView('2d'); setCadMode((v) => !v) }, FileCode2, '', 'autocad drafting black')
    for (const u of UNIT_KEYS) add('Units', `Show measurements in ${UNITS[u].label.toLowerCase()}`, () => onSettings({ units: u }), Ruler, '', `units ${u}`)
    add('Export', 'Export 3D viewer (.html)', () => exportAs('html'), Globe)
    add('Export', 'Export video tour', () => exportAs('video'), Clapperboard)
    add('Export', 'Export web report (.html)', () => exportAs('report'), FileText)
    add('Export', 'Export 3D model (.glb)', () => exportAs('glb'), Box)
    add('Export', 'Export 3D image (.png)', () => exportAs('png3d'), ImageIcon)
    add('Export', 'Export floor plan (.png)', () => exportAs('png2d'), FileImage)
    add('Export', 'Export floor plan (.svg)', () => exportAs('svg'), LayoutGrid)
    add('Export', 'Save project file (.json)', () => exportAs('json'), Save)
    add('View', 'Plan view', () => setView('2d'), PenTool)
    add('View', '3D view', () => setView('3d'), Box)
    add('View', 'Map view', () => setView('map'), MapIcon)
    add('View', 'Fit drawing to screen', () => { setView('2d'); setTimeout(() => planRef.current?.fit(), 50) }, Maximize2)
    CAMERAS.forEach(([k, l]) => add('View', `3D camera: ${l}`, () => setCamera(k), Camera))
    add('View', 'Cinematic tour', () => setCamera('tour'), Play)
    add('View', 'Walkthrough at eye level', () => setCamera('walkthrough'), Play)
    for (let l = 0; l <= maxLevel; l++) add('View', `Go to ${levelName(l).toLowerCase()}`, () => setLevel(l), LayersIcon)
    add('View', 'Add a floor above', () => setLevel(maxLevel + 1), Plus)
    add('Panels', 'Toggle left panel', toggleLeft, PanelLeftClose, '[')
    add('Panels', 'Toggle chat', toggleRight, PanelRightClose, ']')
    add('Panels', 'Focus mode (hide both panels)', focusMode, Maximize2, '\\')
    TABS.forEach(([id, label]) => add('Panels', `Open ${label}`, () => openLeft(id), TAB_ICONS[id]))
    add('Edit', 'Undo', () => dispatch({ type: 'undo' }), Undo2, '⌘Z')
    add('Edit', 'Redo', () => dispatch({ type: 'redo' }), Redo2, '⇧⌘Z')
    add('Edit', 'Select all on this floor', selectAll, SquareDashedMousePointer, '⌘A')
    if (selected.length) {
      add('Edit', 'Delete selection', () => deleteEls(selected), Trash2, '⌫')
      add('Edit', 'Duplicate selection', () => selected.forEach(duplicateEl), Copy, '⌘D')
      add('Edit', 'Rotate selection 90°', () => rotateSel(), RotateCw, 'R')
      add('Edit', 'Copy selection', copySel, Copy, '⌘C')
      add('Edit', 'Hide selection', () => { updateMany(selected, { hidden: true }); setSelected([]) }, EyeOff)
      add('Edit', 'Lock selection', () => updateMany(selected, { locked: true }), Lock)
    }
    if (clipboard.current.length) add('Edit', 'Paste', paste, ClipboardPaste, '⌘V')
    const hidden = drawing.elements.filter((e) => e.hidden)
    if (hidden.length) add('Edit', `Show ${hidden.length} hidden item${hidden.length > 1 ? 's' : ''}`, () => updateMany(hidden.map((e) => e.id), { hidden: undefined }), Eye)
    const locked = drawing.elements.filter((e) => e.locked)
    if (locked.length) add('Edit', `Unlock ${locked.length} locked item${locked.length > 1 ? 's' : ''}`, () => updateMany(locked.map((e) => e.id), { locked: undefined }), LockOpen)
    add('Structure', 'Auto-place structure from walls', autoStructure, Zap)
    add('Structure', settings.show_structure ? 'Hide structure' : 'Show structure', () => onSettings({ show_structure: !settings.show_structure }), Bone)
    add('Structure', keepAligned ? 'Stop keeping structure aligned' : 'Keep structure aligned with walls', () => onSettings({ keep_structure_aligned: !keepAligned }), Zap)
    add('Simulate', 'Watch it being built', playBuild, Play)
    add('Simulate', 'Sun path over the day', () => { setView('3d'); setSim({ sunPlaying: true }) }, Sun)
    if (maxLevel > 0) add('Simulate', 'Explode floors', () => { setView('3d'); setSim({ explode: !sim.explode }) }, LayersIcon)
    add('Simulate', settings.show_roof ? 'Hide roof' : 'Show roof', () => onSettings({ show_roof: !settings.show_roof }), Home)
    const types = [...new Set(drawing.elements.map((e) => (e.type === 'furniture' ? `furniture:${e.kind}` : e.type)))]
    types.forEach((t) => {
      const [type, kind] = t.split(':')
      add('Select', `Select all ${(kind || type).replace(/_/g, ' ')}s`, () => selectType(type, kind), TOOL_ICONS[t] || MousePointerClick)
    })
    drawing.elements.filter((e) => e.name || e.tag).slice(0, 80).forEach((e) => add('Go to', `${e.name || e.tag}${levelOf(e) ? ` (floor ${levelOf(e)})` : ''}`, () => zoomTo(e.id), TOOL_ICONS[e.type] || MousePointerClick, null, e.type))
    add('Project', 'New design', newProject, FilePlus2)
    add('Project', 'Open project file', () => fileRef.current.click(), FolderOpen)
    add('Project', 'Import a plan, sketch or PDF', () => importRef.current.click(), FileUp)
    return c
  }

  // ------------------------------------------------------------------ layout
  const startResize = (side) => (e) => {
    e.preventDefault()
    const sx = e.clientX
    const start = side === 'left' ? layout.leftW : layout.rightW
    const move = (ev) => {
      const dx = ev.clientX - sx
      setLayout((l) => (side === 'left' ? { ...l, leftW: clamp(start + dx, 240, 560) } : { ...l, rightW: clamp(start - dx, 300, 680) }))
    }
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); document.body.classList.remove('resizing') }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    document.body.classList.add('resizing')
  }
  const gridCols = ['64px', layout.left && `${layout.leftW}px`, 'minmax(0, 1fr)', layout.right && `${layout.rightW}px`].filter(Boolean).join(' ')

  const display = preview || drawing
  const sceneDrawing = viewOverride ? { ...display, settings: { ...display.settings, ...viewOverride } } : display
  const selectedLabel = selectedEls.length === 1 ? describe(selectedEls[0]) : selectedEls.length > 1 ? `${selectedEls.length} items` : ''
  const isEmpty = drawing.elements.length === 0
  const rooms = drawing.elements.filter((e) => e.type === 'room')
  const dot = { site: !!nearby, rules: !!regulations, structure: !!structural || check.stats.columns > 0, build: !!guide, interior: !!interior }
  const busyTab = { site: loading.nearby || loading.analysis, rules: loading.rules, structure: loading.structure, build: loading.guide, interior: loading.interior, cost: loading.cost }
  const lastOptions = [...messages].reverse().find((m) => m.options?.length)

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <span className="logo"><Building2 size={17} strokeWidth={2.2} /></span>
          <span className="brand-name">ArchGenerate</span>
          <span className="slash">/</span>
          <input className="project-name" value={drawing.name} onChange={(e) => dispatch({ type: 'replace', drawing: { ...drawing, name: e.target.value } })} />
        </div>
        <div className="topbar-center">
          <div className="seg">
            <button className={view === '2d' ? 'on' : ''} onClick={() => setView('2d')}><PenTool size={15} /> Plan</button>
            <button className={view === '3d' ? 'on' : ''} onClick={() => setView('3d')}><Box size={15} /> 3D</button>
            <button className={view === 'elev' ? 'on' : ''} onClick={() => setView('elev')} title="Elevations and sections"><Building size={15} /> Elevations</button>
            <button className={view === 'render' ? 'on' : ''} onClick={() => setView('render')} title="Photorealistic photos of your house"><Camera size={15} /> Photos</button>
            <button className={view === 'map' ? 'on' : ''} onClick={() => setView('map')}><MapIcon size={15} /> Map</button>
          </div>
          {view !== 'map' && (
            <div className="seg levels" title="Floors">
              {Array.from({ length: maxLevel + 1 }, (_, l) => (
                <button key={l} className={level === l ? 'on' : ''} onClick={() => setLevel(l)}>{l === 0 ? 'Ground' : `L${l}`}</button>
              ))}
              <button title="Add a floor above" onClick={() => setLevel(maxLevel + 1)}><Plus size={14} /></button>
            </div>
          )}
        </div>
        <div className="topbar-right">
          <button className="cmd-btn" onClick={() => setPalette(true)} title="All commands (⌘K)"><Command size={13} /> <span>Commands</span> <kbd>⌘K</kbd></button>
          <button className="icon-btn" title="Undo (⌘Z)" disabled={!hist.past.length} onClick={() => dispatch({ type: 'undo' })}><Undo2 size={17} /></button>
          <button className="icon-btn" title="Redo (⇧⌘Z)" disabled={!hist.future.length} onClick={() => dispatch({ type: 'redo' })}><Redo2 size={17} /></button>
          <span className="divider" />
          <button className={`icon-btn ${layout.left ? '' : 'dim'}`} title="Left panel ( [ )" onClick={toggleLeft}>{layout.left ? <PanelLeftClose size={17} /> : <PanelLeftOpen size={17} />}</button>
          <button className={`icon-btn ${layout.right ? '' : 'dim'}`} title="Chat ( ] )" onClick={toggleRight}>{layout.right ? <PanelRightClose size={17} /> : <PanelRightOpen size={17} />}</button>
          <span className="divider" />
          <button className="icon-btn" title="New design" onClick={newProject}><FilePlus2 size={17} /></button>
          <button className="icon-btn" title="Open project" onClick={() => fileRef.current.click()}><FolderOpen size={17} /></button>
          <input ref={fileRef} type="file" accept=".json" hidden onChange={(e) => { e.target.files[0] && openFile(e.target.files[0]); e.target.value = '' }} />
          <input ref={importRef} type="file" accept="image/*,application/pdf" hidden onChange={(e) => { e.target.files[0] && importPlan(e.target.files[0]); e.target.value = '' }} />
          <div className="menu-wrap">
            <button className="btn primary" onClick={() => setMenu((m) => !m)}><Share2 size={15} /> Share <ChevronDown size={14} /></button>
            {menu && (
              <div className="menu" onMouseLeave={() => setMenu(false)}>
                <div className="menu-label">Share</div>
                <button onClick={() => exportAs('pdf')}><FileDown size={16} /><span><b>PDF document</b><small>Every plan, structure, 3D views, guide and costs</small></span></button>
                <button onClick={() => exportAs('html')}><Globe size={16} /><span><b>3D viewer</b><small>One .html file that opens in any browser</small></span></button>
                <button onClick={() => exportAs('video')}><Clapperboard size={16} /><span><b>Video tour</b><small>12-second cinematic .webm</small></span></button>
                <button onClick={() => exportAs('report')}><FileText size={16} /><span><b>Web report</b><small>Plan, site, rules, structure, costs (.html)</small></span></button>
                <div className="menu-label">Export</div>
                <button onClick={() => exportAs('dxf')}><DraftingCompass size={16} /><span><b>AutoCAD drawing</b><small>.dxf with layers, all floors, 1:1</small></span></button>
                <button onClick={() => exportAs('glb')}><Box size={16} /><span><b>3D model</b><small>.glb for Blender, SketchUp, AR</small></span></button>
                <button onClick={() => exportAs('png3d')}><ImageIcon size={16} /><span><b>3D image</b><small>.png snapshot</small></span></button>
                <button onClick={() => exportAs('png2d')}><FileImage size={16} /><span><b>Floor plan</b><small>.png</small></span></button>
                <button onClick={() => exportAs('svg')}><LayoutGrid size={16} /><span><b>Floor plan</b><small>.svg vector</small></span></button>
                <button onClick={() => exportAs('json')}><Save size={16} /><span><b>Project file</b><small>.json, reopen later</small></span></button>
              </div>
            )}
          </div>
        </div>
      </header>

      <div className="main" style={{ gridTemplateColumns: gridCols }}>
        <nav className="rail">
          {TABS.map(([id, label]) => {
            const Icon = TAB_ICONS[id]
            const on = layout.left && leftTab === id
            return (
              <button key={id} className={`rail-btn ${on ? 'on' : ''}`} onClick={() => (on ? toggleLeft() : openLeft(id))} title={label}>
                <span className="rail-icon"><Icon size={19} strokeWidth={1.8} /></span>
                <span className="rail-label">{label}</span>
                {busyTab[id] ? <span className="rail-spin" /> : dot[id] ? <span className="rail-dot" /> : null}
                {id === 'props' && selected.length > 0 && <span className="rail-badge">{selected.length}</span>}
              </button>
            )
          })}
          <span className="grow" />
          <button className="rail-btn" onClick={toggleLeft} title={layout.left ? 'Collapse panel ( [ )' : 'Expand panel ( [ )'}>
            <span className="rail-icon">{layout.left ? <PanelLeftClose size={18} strokeWidth={1.8} /> : <PanelLeftOpen size={18} strokeWidth={1.8} />}</span>
          </button>
        </nav>
        <aside className="left" style={{ display: layout.left ? undefined : 'none' }}>
          <div className="left-body" key={leftTab}>
            {leftTab === 'tools' && (
              <>
                <button className="import-btn" onClick={() => importRef.current.click()}>
                  <span className="import-icon"><FileUp size={18} /></span>
                  <span><b>Import an existing plan</b><small>Photo, scan, sketch or PDF → editable</small></span>
                </button>
                <Toolbox tool={tool} setTool={(t) => { setTool(t); if (view !== '2d') setView('2d') }} onAutoStructure={autoStructure} />
              </>
            )}
            {leftTab === 'layers' && (
              <Layers drawing={drawing} selected={selected} setSelected={setSelected} level={level} onUpdateMany={updateMany} onDelete={deleteEls} onZoom={zoomTo} />
            )}
            {leftTab === 'props' && (
              <Properties drawing={drawing} selected={selected} onUpdate={updateEl} onUpdateMany={updateMany} onReplaceEl={replaceEl} onDelete={deleteEls}
                onDuplicate={duplicateEl} onSettings={onSettings} onAsk={(q) => sendChat(q, [], { wantOptions: /options|alternatives|arrangements/i.test(q) })}
                onAlign={(how) => run(alignOps(selectedEls, how))} onDistribute={(axis) => run(distributeOps(selectedEls, axis))} onRotate={rotateSel}
                onShowIds={(ids) => { setHighlight(ids); setSelected(ids); setView('2d'); setTimeout(() => planRef.current?.zoomTo(ids), 60) }} />
            )}
            {leftTab === 'site' && (
              <SitePanel site={site} onOpenMap={() => setView('map')} nearby={nearby} nearbyLoading={loading.nearby} onFindNearby={() => findNearby()}
                analysis={siteAnalysis} analysisLoading={loading.analysis} onAnalyse={() => analyseSite()} activeCategory={activeCategory}
                setActiveCategory={setActiveCategory} onAsk={(q) => sendChat(q)} error={errors.nearby || errors.analysis} />
            )}
            {leftTab === 'rules' && (
              <Regulations location={location} setLocation={setLocation} regulations={regulations} loading={loading.rules} error={errors.rules || errors.compliance}
                onFetch={fetchRegulations} compliance={compliance} checking={loading.compliance} onCheck={runCompliance}
                onShowIssue={(ids) => { setHighlight(ids); setSelected(ids); setView('2d') }} onAsk={(q) => sendChat(q)} />
            )}
            {leftTab === 'structure' && (
              <StructurePanel result={structural} loading={loading.structure} error={errors.structure} onRun={runStructural} hasRooms={rooms.length > 0 || drawing.elements.some((e) => e.type === 'wall')}
                showStructure={settings.show_structure} onToggle={() => onSettings({ show_structure: !settings.show_structure })} onAsk={(q) => sendChat(q)}
                onAuto={autoStructure} check={check} keepAligned={keepAligned} onToggleAligned={() => onSettings({ keep_structure_aligned: !keepAligned })}
                onShowIds={(ids) => { setHighlight(ids); setSelected(ids); setView('2d'); if (!settings.show_structure) onSettings({ show_structure: true }); setTimeout(() => planRef.current?.zoomTo(ids), 60) }} />
            )}
            {leftTab === 'build' && (
              <BuildPanel result={guide} loading={loading.guide} error={errors.guide} onRun={runGuide} hasDesign={!isEmpty} onAnimate={playBuild}
                onDownload={() => download(new Blob([guideMarkdown(guide.report, drawing.name)], { type: 'text/markdown' }), `${slug(drawing.name)}-build-guide.md`)}
                onAsk={(q) => sendChat(q)} />
            )}
            {leftTab === 'cost' && (
              <CostPanel drawing={drawing} config={costCfg} setConfig={setCostCfg} locationLabel={locationLabel} onAiRates={fetchRates} ai={costAi}
                aiLoading={loading.cost} aiError={errors.cost} onAsk={(q) => sendChat(q)}
                onCsv={() => download(new Blob([boqCsv(estimateCost(drawing, costCfg), unitsOf(drawing))], { type: 'text/csv' }), `${slug(drawing.name)}-bill-of-quantities.csv`)} />
            )}
            {leftTab === 'review' && (
              <ReviewPanel drawing={drawing} onShowIds={showIds} onFix={(ops, label) => applyAIOps(ops, label)} onAsk={(q) => sendChat(q)}
                versions={versions} onSave={saveVersion} onRestore={restoreVersion} onDelete={(id) => setVersions((l) => l.filter((v) => v.id !== id))} />
            )}
            {leftTab === 'interior' && (
              <InteriorPanel rooms={rooms} selectedRoomIds={selectedEls.filter((e) => e.type === 'room').map((e) => e.id)} result={interior}
                loading={loading.interior} error={errors.interior} onRun={runInterior} onAsk={(q) => sendChat(q)} />
            )}
          </div>
          <div className="resizer right-edge" onPointerDown={startResize('left')} title="Drag to resize" />
        </aside>

        <section className="canvas-wrap">
          <div className={`pane ${view === '2d' ? '' : 'hidden'}`}>
            <Plan2D ref={planRef} drawing={display} selected={preview ? [] : selected} readOnly={!!preview}
              setSelected={(s) => { setSelected(s); setHighlight([]); if (s.length && leftTab === 'tools' && layout.left) setLeftTab('props') }}
              tool={tool} setTool={setTool} onBegin={() => dispatch({ type: 'begin' })} onReplace={replace}
              onCommit={commit} highlight={highlight} level={level} onContext={(c) => !preview && setCtx(c)} onEdit={editEl} cad={cadMode} />
            <div className="canvas-tools">
              <button onClick={() => planRef.current.fit()} title="Fit drawing to screen"><Maximize2 size={14} /> Fit</button>
              <button className={settings.show_structure ? 'on' : ''} onClick={() => onSettings({ show_structure: !settings.show_structure })}><Bone size={14} /> Structure</button>
              <button className={cadMode ? 'on' : ''} onClick={() => setCadMode((v) => !v)} title="AutoCAD-style drafting view"><DraftingCompass size={14} /> CAD</button>
              <label className="units-pick" title="Measurement units (type any unit in inputs: 4.5, 450cm, 14'9&quot;)">
                <Ruler size={14} />
                <select value={unitsOf(drawing)} onChange={(e) => onSettings({ units: e.target.value })} aria-label="Units">
                  {UNIT_KEYS.map((u) => <option key={u} value={u}>{u === 'ft' ? 'ft-in' : u}</option>)}
                </select>
              </label>
              {selected.length > 0 && <span className="sel-pill">{selected.length} selected</span>}
            </div>
          </div>
          {view === '3d' && (
            <div className="pane fade-in">
              <Scene3D ref={sceneRef} drawing={sceneDrawing} selected={selected} onSelect={onSelect3D} camera={camera} cameraNonce={cameraNonce}
                showLabels={showLabels && !pdfBusy && !capturing} maxLevel={undefined} sim={sim} lat={site?.lat ?? 20}
                onHour={setSimHour} onBuild={(p) => { setBuildProgress(p); if (p >= 1) setSim({ buildPlaying: false }) }}
                onTourEnd={() => setCameraState('free')} />
              {!pdfBusy && !capturing && (
                <SimBar settings={settings} sim={sim} setSim={setSim} hour={simHour} buildProgress={buildProgress} camera={camera} setCamera={setCamera}
                  onSettings={onSettings} showLabels={showLabels} setShowLabels={setShowLabels} multiLevel={maxLevel > 0} onRecord={recordVideo} recording={recording} />
              )}
            </div>
          )}
          {view === 'elev' && (
            <div className="pane fade-in">
              <Elevations drawing={drawing} dark={cadMode} tab={elevTab} setTab={setElevTab} cuts={cuts} setCuts={setCuts} onExportSvg={exportElevSvg} />
            </div>
          )}
          {view === 'render' && (
            <div className="pane fade-in">
              <RenderStudio drawing={drawing} renders={renders} jobs={renderJobs} onGenerate={generateRenders} onRegenerate={regenerateRender}
                onDelete={(id) => { deleteRender(id); setRenders((l) => l.filter((r) => r.id !== id)) }} onDownload={downloadRender}
                geminiOk={health?.gemini_configured} location={locationLabel} />
            </div>
          )}
          {view === 'map' && (
            <div className="pane fade-in">
              <MapView site={site} onSite={(s) => { updateSite(s); openLeft('site') }} nearby={nearby} drawing={drawing} activeCategory={activeCategory}
                pins={pins} onPins={setPins} googleTiles={!!health?.google_maps} />
            </div>
          )}

          {preview && <div className="preview-banner"><Eye size={14} /> Previewing an option · click <b>Use this</b> to apply it</div>}
          {isEmpty && view === '2d' && !busy && !preview && (
            <div className="welcome">
              <div className="mesh" />
              <div className="welcome-inner">
                <div className="welcome-badge"><span className="dot" /> AI architect · options · structure · interiors · maps</div>
                <h1>What would you like to build?</h1>
                <p>Describe it in your own words. Gemini researches it, draws options for you to pick from, then the structure, the build guide and the interiors, all in 2D and 3D.</p>
                <div className="starters">
                  {STARTERS.map(([Icon, color, title, prompt, options], i) => (
                    <button key={title} className="starter" style={{ animationDelay: `${i * 70}ms` }} onClick={() => sendChat(prompt, [], { wantOptions: !!options })}>
                      <span className="starter-icon" style={{ background: `${color}18`, color }}><Icon size={20} /></span>
                      <b>{title}{options && <span className="opt-badge">3 options</span>}</b><span>{prompt}</span>
                    </button>
                  ))}
                </div>
                <div className="welcome-actions">
                  <button className="btn" onClick={() => importRef.current.click()}><FileUp size={15} /> Import a plan or PDF</button>
                  <button className="btn" onClick={() => { setView('map'); openLeft('site') }}><MapIcon size={15} /> Start from my plot</button>
                  <button className="btn" onClick={() => openLeft('tools')}><Download size={15} style={{ transform: 'rotate(-90deg)' }} /> Draw it myself</button>
                </div>
              </div>
            </div>
          )}
          {busy && isEmpty && <div className="welcome"><div className="mesh" /><div className="welcome-inner"><div className="blueprint-loader" /><h1>Designing your plan…</h1><p>Researching and drawing. This usually takes 10-60 seconds.</p></div></div>}
          {!layout.right && (
            <button className={`chat-fab ${busy ? 'busy' : ''}`} onClick={openChat} title="Open the AI architect ( ] )">
              <Sparkles size={17} /> {busy ? 'Thinking…' : lastOptions && lastOptions.chosen == null ? 'Options ready' : 'Ask AI'}
            </button>
          )}
          {capturing && <div className="pdf-progress"><div className="blueprint-loader sm" /><div><b>Taking reference shots</b><span>Photographing the 3D model from each angle…</span></div></div>}
          {pdfBusy && <div className="pdf-progress"><div className="blueprint-loader sm" /><div><b>Creating your PDF</b><span>{pdfBusy}</span></div></div>}
          {toast && <div className="toast">{toast}</div>}
        </section>

        <aside className="right" style={{ display: layout.right ? undefined : 'none' }}>
          <div className="resizer left-edge" onPointerDown={startResize('right')} title="Drag to resize" />
          <ChatPanel messages={messages} busy={busy} onSend={sendChat} onUndo={() => dispatch({ type: 'undo' })} canUndo={hist.past.length > 0}
            selectedLabel={selectedLabel} onClearSelection={() => setSelected([])} onClearChat={() => setMessages([WELCOME])} geminiOk={health?.gemini_configured}
            resolveOption={resolveOption} onChooseOption={chooseOption} onPreviewOption={setPreview} onRetry={retry} onCollapse={toggleRight} />
        </aside>
      </div>
      {palette && <CommandPalette commands={commands()} onClose={() => setPalette(false)} />}
      {ctx && <ContextMenu x={ctx.x} y={ctx.y} items={ctxItems(ctx)} onClose={() => setCtx(null)} />}
    </div>
  )
}
