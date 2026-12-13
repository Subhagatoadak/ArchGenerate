import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react'
import {
  Box, Building2, ChevronDown, Clapperboard, Coffee, Download, FileImage, FilePlus2, FileText, FileUp, FolderOpen, Globe, Home,
  Image as ImageIcon, LayoutGrid, Map as MapIcon, Maximize2, Bone, PenTool, Plus, Redo2, Save, Share2, Sprout, Undo2, Palmtree,
} from 'lucide-react'
import { TAB_ICONS } from './components/icons'
import Plan2D from './components/Plan2D'
import Scene3D from './components/Scene3D'
import MapView from './components/MapView'
import ChatPanel from './components/ChatPanel'
import Toolbox from './components/Toolbox'
import Properties from './components/Properties'
import Regulations from './components/Regulations'
import SimBar from './components/SimBar'
import { BuildPanel, InteriorPanel, SitePanel, StructurePanel, guideMarkdown } from './components/Studios'
import { api } from './lib/api'
import { DEFAULT_SETTINGS, STRUCTURE_TYPES, applyOperations, describe, emptyDrawing, levelOf, translate, uniqueId } from './lib/drawing'
import { historyReducer, initHistory } from './lib/history'
import { download, slug, svgString, svgToPng, viewerHtml } from './lib/exporters'
import { projectMarkdown, reportHtml } from './lib/report'

const STORE = 'archgenerate:v2'
const WELCOME = {
  role: 'assistant',
  content:
    "Hi! I'm your AI architect 👋\n\nDescribe what you'd like to build in your own words, or **upload a plan / sketch / PDF** and I'll recreate it.\n\nI can also:\n- 🗺️ find your plot on the **map** and show hospitals, schools, malls and petrol pumps nearby\n- 📜 look up **local building laws & permits**\n- 🏗️ design the **structure** and explain **how to build it** strong\n- 🛋️ do the **interiors** with local shops\n- 🎬 show it in realistic **3D**: sun path, construction animation, walkthroughs\n\nClick anything on the plan and tell me what to change.",
}
const EMPTY_LOCATION = { country: '', state: '', city: '', building_type: 'Residential - single family house', plot_area: '', floors: '', notes: '' }
const STARTERS = [
  [Home, '#6366f1', 'Family home', 'Design a 3-bedroom family home with an open kitchen-living area, 2 bathrooms, a car porch and a garden with trees on a 12 × 20 m plot. Furnish every room.'],
  [Palmtree, '#0ea5e9', 'Villa with pool', 'Design a modern 2-storey villa with 4 bedrooms, a swimming pool, a lawn, palm trees and a paved driveway on a 20 × 30 m plot. Show the roof.'],
  [Coffee, '#f59e0b', 'Small café', 'Design a small café with a counter, kitchen, restroom, 8 tables inside and an outdoor seating patio with planters on a 10 × 15 m plot'],
  [Sprout, '#22c55e', 'Garden makeover', 'Design a backyard garden on a 15 × 12 m plot: lawn, vegetable beds, fruit trees, a hedge along the boundary and a stone path'],
]
const TABS = [
  ['tools', 'Draw'],
  ['props', 'Properties'],
  ['site', 'Site'],
  ['rules', 'Rules'],
  ['structure', 'Structure'],
  ['build', 'Build'],
  ['interior', 'Interior'],
]

function load() {
  try {
    const raw = JSON.parse(localStorage.getItem(STORE) || localStorage.getItem('archgenerate:v1'))
    if (raw?.drawing?.elements) return raw
  } catch { /* ignore */ }
  return null
}

const compactNearby = (nearby) => nearby?.map((c) => ({ ...c, items: c.items.slice(0, 3).map(({ name, distance_m, direction, lat, lon }) => ({ name, distance_m, direction, lat, lon })) }))
const fileToB64 = (file) => new Promise((resolve, reject) => {
  const r = new FileReader()
  r.onload = () => resolve({ mime_type: file.type, data: r.result.split(',')[1], preview: r.result, name: file.name })
  r.onerror = reject
  r.readAsDataURL(file)
})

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
  const planRef = useRef()
  const sceneRef = useRef()
  const fileRef = useRef()
  const importRef = useRef()

  const setSim = (patch) => setSimState((s) => ({ ...s, ...patch }))
  const setCamera = (c) => { setCameraState(c); setCameraNonce((n) => n + 1); if (view !== '3d') setView('3d') }

  useEffect(() => { api.health().then(setHealth).catch(() => setHealth({ gemini_configured: false })) }, [])
  useEffect(() => {
    const id = setTimeout(() => {
      try {
        localStorage.setItem(STORE, JSON.stringify({ drawing, messages: messages.slice(-60), location, regulations, site, nearby, siteAnalysis, structural, guide, interior }))
      } catch { /* quota: ignore */ }
    }, 500)
    return () => clearTimeout(id)
  }, [drawing, messages, location, regulations, site, nearby, siteAnalysis, structural, guide, interior])
  useEffect(() => { if (toast) { const id = setTimeout(() => setToast(''), 3000); return () => clearTimeout(id) } }, [toast])

  const commit = useCallback((d) => dispatch({ type: 'commit', drawing: d }), [])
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
    setLeftTab('rules')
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
    setLeftTab('structure')
    const existing = drawingRef.current.elements.filter((e) => STRUCTURE_TYPES.includes(e.type)).map((e) => ({ op: 'delete', id: e.id }))
    const r = await api.structural(project())
    setStructural(r)
    applyAIOps([...existing, ...r.operations, { op: 'settings', settings: { show_structure: true } }], 'Structure')
    return r
  })
  const runGuide = () => withLoading('guide', async () => {
    setLeftTab('build')
    const r = await api.buildGuide({ ...project(), structural: structural?.report || null })
    setGuide(r)
    return r
  })
  const runInterior = (opts) => withLoading('interior', async () => {
    setLeftTab('interior')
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

  const playBuild = () => { setCamera('iso'); setSim({ buildPlaying: true, buildNonce: sim.buildNonce + 1 }); setBuildProgress(0) }

  // Chat "action" operations → app features
  const runAction = async ({ action, args }) => {
    switch (action) {
      case 'structural_design': { const r = await runStructural(); if (r) say(`🏗️ **Structure designed:** ${r.report.system || ''}. ${r.operations.length} members drawn. Details are in the **Structure** tab.`, { suggestions: ['Explain the foundation simply', 'Show the structure in 3D', 'How do I build it?'] }); break }
      case 'build_guide': { const r = await runGuide(); if (r) say(`📋 Your build guide is ready: about **${r.report.timeline_weeks ?? '?'} weeks**. See the **How to build** tab, or watch it being built in 3D.`, { suggestions: ['Watch it being built', 'What do I do first?'] }); break }
      case 'interior_design': { const r = await runInterior({ style: args.style || 'Modern warm', budget: args.budget || 'Mid-range', room_ids: args.room_ids || [] }); if (r) say(`🛋️ Interiors done in **${args.style || 'Modern warm'}** style. The shopping list is in the **Interiors** tab.`, { suggestions: ['Walk me through it in 3D', 'Make it cheaper'] }); break }
      case 'find_nearby': {
        if (!site) { say('Tell me where your plot is first, e.g. “my plot is in Koramangala, Bengaluru”, or pick it on the map.'); setView('map'); break }
        setLeftTab('site'); setView('map')
        const cats = await findNearby()
        if (cats) say(`📍 Nearest places:\n${cats.filter((c) => c.items[0]).slice(0, 9).map((c) => `- ${c.icon} **${c.label}**: ${c.items[0].name}, ${(c.items[0].distance_m / 1000).toFixed(1)} km ${c.items[0].direction}`).join('\n')}`)
        break
      }
      case 'site_analysis': { if (!site) { setView('map'); break } setLeftTab('site'); const r = await analyseSite(); if (r) say(`🌦️ ${r.report.summary || 'Site analysed.'}`); break }
      case 'find_regulations': { if (location.country) await fetchRegulations(location); else setLeftTab('rules'); break }
      case 'compliance_check': { setLeftTab('rules'); await runCompliance(); break }
      case 'locate': {
        if (!args.query) break
        const s = await locate(args.query)
        if (s) {
          setView('map'); setLeftTab('site')
          const cats = await findNearby(s)
          say(`📍 Found **${s.address}**.${cats ? ` The nearest hospital is ${cats.find((c) => c.key === 'hospital')?.items[0]?.name || 'not nearby'}; see the full list in **Site & nearby**.` : ''}`, { suggestions: ['Analyse this site', 'Find local building rules', 'Design a house for this plot'] })
        }
        break
      }
      case 'play_build_animation': playBuild(); break
      case 'play_sun_study': setView('3d'); setSim({ sunPlaying: true }); break
      case 'explode_floors': setView('3d'); setSim({ explode: true }); break
      default: break
    }
  }

  // ------------------------------------------------------------------ chat
  const sendChat = useCallback(async (text, attachments = []) => {
    const userMsg = { role: 'user', content: text, images: attachments.map((a) => a.preview) }
    const history = [...messages, userMsg]
    setMessages(history)
    setBusy(true)
    try {
      const res = await api.chat({
        messages: history.filter((m) => !m.error).map(({ role, content }) => ({ role, content })),
        attachments: attachments.map(({ mime_type, data }) => ({ mime_type, data })),
        selected_ids: selected,
        ...project(),
      })
      const { drawing: next, ui, notes } = applyOperations(drawingRef.current, res.operations)
      const edits = res.operations.filter((op) => !['view', 'set_location', 'action'].includes(op.op))
      if (edits.length) commit(next)
      if (ui.view) setView(ui.view)
      if (ui.camera) { setCameraState(ui.camera); setCameraNonce((n) => n + 1) }
      const added = res.operations.filter((op) => op.op === 'add').map((op) => next.elements.find((e) => e.id === op.element?.id)?.id).filter(Boolean)
      const remaining = new Set(next.elements.map((e) => e.id))
      setSelected((sel) => (added.length && added.length <= 3 ? added : sel.filter((id) => remaining.has(id))))
      say(res.message, { suggestions: res.suggestions, changes: edits.length, notes, sources: res.sources })
      if (ui.location) {
        const loc = { ...EMPTY_LOCATION, ...ui.location }
        setLocation(loc)
        if (loc.country) {
          fetchRegulations(loc).then((r) => r && say(
            `📜 I found **${r.categories.reduce((a, c) => a + c.items.length, 0)} regulations** and **${r.permits.length} permits** for ${[loc.city, loc.state, loc.country].filter(Boolean).join(', ')}. They're in the **Rules** tab, and I'll follow them from now on.`,
            { suggestions: ['Make my design follow the local rules', 'Which permits do I need first?', 'Check my plan for compliance'] },
          ))
        }
      }
      for (const a of ui.actions || []) await runAction(a)
    } catch (e) {
      say(`⚠️ ${e.message}`, { error: true })
    } finally {
      setBusy(false)
    }
  }, [messages, selected, regulations, site, nearby, siteAnalysis, structural, commit, fetchRegulations]) // eslint-disable-line react-hooks/exhaustive-deps

  // ------------------------------------------------------------------ element actions
  const updateEl = (id, changes) => run([{ op: 'update', id, changes }])
  const deleteEls = (ids) => { run(ids.map((id) => ({ op: 'delete', id }))); setSelected([]) }
  const duplicateEl = (id) => {
    const newId = uniqueId(`${id}-copy`, new Set(drawingRef.current.elements.map((e) => e.id)))
    run([{ op: 'duplicate', id, new_id: newId, dx: 1, dy: 1 }])
    setSelected([newId])
  }
  const onSelect3D = (id, add) => {
    if (!id) return setSelected([])
    setSelected((s) => (add ? (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]) : [id]))
  }
  const onSettings = (patch) => run([{ op: 'settings', settings: patch }])

  // ------------------------------------------------------------------ keyboard
  useEffect(() => {
    const onKey = (e) => {
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) return
      const mod = e.metaKey || e.ctrlKey
      if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); dispatch({ type: e.shiftKey ? 'redo' : 'undo' }) }
      else if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); dispatch({ type: 'redo' }) }
      else if (mod && e.key.toLowerCase() === 'd' && selected.length) { e.preventDefault(); selected.forEach(duplicateEl) }
      else if ((e.key === 'Delete' || e.key === 'Backspace') && selected.length) { e.preventDefault(); deleteEls(selected) }
      else if (e.key === 'Escape') { setSelected([]); setTool('select') }
      else if (e.key.startsWith('Arrow') && selected.length && view === '2d') {
        e.preventDefault()
        const step = e.shiftKey ? 1 : 0.1
        const [dx, dy] = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key]
        const set = new Set(selected)
        commit({ ...drawing, elements: drawing.elements.map((el) => (set.has(el.id) ? translate(el, dx, dy) : el)) })
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  // ------------------------------------------------------------------ export
  const ensure3D = async () => {
    if (view !== '3d') { setView('3d'); await new Promise((r) => setTimeout(r, 1500)) }
  }
  const blobToDataUrl = (blob) => new Promise((r) => { const f = new FileReader(); f.onload = () => r(f.result); f.readAsDataURL(blob) })
  const exportAs = async (kind) => {
    setMenu(false)
    const name = slug(drawing.name)
    try {
      if (kind === 'json') download(new Blob([JSON.stringify(drawing, null, 2)], { type: 'application/json' }), `${name}.archgen.json`)
      if (kind === 'svg' || kind === 'png2d') {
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
        const planPng = await blobToDataUrl(await svgToPng(planRef.current.svg(), 1.5))
        let view3d = null
        try { await ensure3D(); view3d = sceneRef.current?.snapshot() } catch { /* optional */ }
        const md = projectMarkdown({ drawing, site, nearby, siteAnalysis, regulations, structural, guide, interior })
        download(new Blob([reportHtml(md, { title: drawing.name, planPng, view3d })], { type: 'text/html' }), `${name}-project-report.html`)
        setToast('Project report saved. Open it and print it to PDF if you need one.')
      }
    } catch (e) {
      setToast(`Export failed: ${e.message}`)
    }
  }
  const recordVideo = async () => {
    await ensure3D()
    setRecording(true)
    setCameraState('tour'); setCameraNonce((n) => n + 1)
    try {
      const blob = await sceneRef.current.record(12)
      download(blob, `${slug(drawing.name)}-tour.webm`)
      setToast('🎬 Video saved!')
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

  const selectedEls = drawing.elements.filter((e) => selected.includes(e.id))
  const selectedLabel = selectedEls.length === 1 ? describe(selectedEls[0]) : selectedEls.length > 1 ? `${selectedEls.length} items` : ''
  const isEmpty = drawing.elements.length === 0
  const rooms = drawing.elements.filter((e) => e.type === 'room')
  const dot = { site: !!nearby, rules: !!regulations, structure: !!structural, build: !!guide, interior: !!interior }
  const busyTab = { site: loading.nearby || loading.analysis, rules: loading.rules, structure: loading.structure, build: loading.guide, interior: loading.interior }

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
          <button className="icon-btn" title="Undo (⌘Z)" disabled={!hist.past.length} onClick={() => dispatch({ type: 'undo' })}><Undo2 size={17} /></button>
          <button className="icon-btn" title="Redo (⇧⌘Z)" disabled={!hist.future.length} onClick={() => dispatch({ type: 'redo' })}><Redo2 size={17} /></button>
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
                <button onClick={() => exportAs('html')}><Globe size={16} /><span><b>3D viewer</b><small>One .html file that opens in any browser</small></span></button>
                <button onClick={() => exportAs('video')}><Clapperboard size={16} /><span><b>Video tour</b><small>12-second cinematic .webm</small></span></button>
                <button onClick={() => exportAs('report')}><FileText size={16} /><span><b>Project report</b><small>Plan, site, rules, structure, costs</small></span></button>
                <div className="menu-label">Export</div>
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

      <div className="main">
        <nav className="rail">
          {TABS.map(([id, label]) => {
            const Icon = TAB_ICONS[id]
            return (
            <button key={id} className={`rail-btn ${leftTab === id ? 'on' : ''}`} onClick={() => setLeftTab(id)} title={label}>
              <span className="rail-icon"><Icon size={19} strokeWidth={1.8} /></span>
              <span className="rail-label">{label}</span>
              {busyTab[id] ? <span className="rail-spin" /> : dot[id] ? <span className="rail-dot" /> : null}
              {id === 'props' && selected.length > 0 && <span className="rail-badge">{selected.length}</span>}
            </button>
            )
          })}
        </nav>
        <aside className="left">
          <div className="left-body" key={leftTab}>
            {leftTab === 'tools' && (
              <>
                <button className="import-btn" onClick={() => importRef.current.click()}>
                  <span className="import-icon"><FileUp size={18} /></span>
                  <span><b>Import an existing plan</b><small>Photo, scan, sketch or PDF → editable</small></span>
                </button>
                <Toolbox tool={tool} setTool={(t) => { setTool(t); if (view !== '2d') setView('2d') }} />
              </>
            )}
            {leftTab === 'props' && (
              <Properties drawing={drawing} selected={selected} onUpdate={updateEl} onDelete={deleteEls} onDuplicate={duplicateEl} onSettings={onSettings} onAsk={(q) => sendChat(q)} />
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
              <StructurePanel result={structural} loading={loading.structure} error={errors.structure} onRun={runStructural} hasRooms={rooms.length > 0}
                showStructure={settings.show_structure} onToggle={() => onSettings({ show_structure: !settings.show_structure })} onAsk={(q) => sendChat(q)} />
            )}
            {leftTab === 'build' && (
              <BuildPanel result={guide} loading={loading.guide} error={errors.guide} onRun={runGuide} hasDesign={!isEmpty} onAnimate={playBuild}
                onDownload={() => download(new Blob([guideMarkdown(guide.report, drawing.name)], { type: 'text/markdown' }), `${slug(drawing.name)}-build-guide.md`)}
                onAsk={(q) => sendChat(q)} />
            )}
            {leftTab === 'interior' && (
              <InteriorPanel rooms={rooms} selectedRoomIds={selectedEls.filter((e) => e.type === 'room').map((e) => e.id)} result={interior}
                loading={loading.interior} error={errors.interior} onRun={runInterior} onAsk={(q) => sendChat(q)} />
            )}
          </div>
        </aside>

        <section className="canvas-wrap">
          <div className={`pane ${view === '2d' ? '' : 'hidden'}`}>
            <Plan2D ref={planRef} drawing={drawing} selected={selected}
              setSelected={(s) => { setSelected(s); setHighlight([]); if (s.length && leftTab === 'tools') setLeftTab('props') }}
              tool={tool} setTool={setTool} onBegin={() => dispatch({ type: 'begin' })} onReplace={(d) => dispatch({ type: 'replace', drawing: d })}
              onCommit={commit} highlight={highlight} level={level} />
            <div className="canvas-tools">
              <button onClick={() => planRef.current.fit()} title="Fit drawing to screen"><Maximize2 size={14} /> Fit</button>
              <button className={settings.show_structure ? 'on' : ''} onClick={() => onSettings({ show_structure: !settings.show_structure })}><Bone size={14} /> Structure</button>
            </div>
          </div>
          {view === '3d' && (
            <div className="pane fade-in">
              <Scene3D ref={sceneRef} drawing={drawing} selected={selected} onSelect={onSelect3D} camera={camera} cameraNonce={cameraNonce}
                showLabels={showLabels} maxLevel={undefined} sim={sim} lat={site?.lat ?? 20}
                onHour={setSimHour} onBuild={(p) => { setBuildProgress(p); if (p >= 1) setSim({ buildPlaying: false }) }}
                onTourEnd={() => setCameraState('free')} />
              <SimBar settings={settings} sim={sim} setSim={setSim} hour={simHour} buildProgress={buildProgress} camera={camera} setCamera={setCamera}
                onSettings={onSettings} showLabels={showLabels} setShowLabels={setShowLabels} multiLevel={maxLevel > 0} onRecord={recordVideo} recording={recording} />
            </div>
          )}
          {view === 'map' && (
            <div className="pane fade-in">
              <MapView site={site} onSite={(s) => { updateSite(s); setLeftTab('site') }} nearby={nearby} drawing={drawing} activeCategory={activeCategory} />
            </div>
          )}

          {isEmpty && view === '2d' && !busy && (
            <div className="welcome">
              <div className="mesh" />
              <div className="welcome-inner">
                <div className="welcome-badge"><span className="dot" /> AI architect · structure · interiors · maps</div>
                <h1>What would you like to build?</h1>
                <p>Describe it in your own words. Gemini drafts the plan, the structure, the build guide and the interiors, and shows it all in 3D.</p>
                <div className="starters">
                  {STARTERS.map(([Icon, color, title, prompt], i) => (
                    <button key={title} className="starter" style={{ animationDelay: `${i * 70}ms` }} onClick={() => sendChat(prompt)}>
                      <span className="starter-icon" style={{ background: `${color}18`, color }}><Icon size={20} /></span>
                      <b>{title}</b><span>{prompt}</span>
                    </button>
                  ))}
                </div>
                <div className="welcome-actions">
                  <button className="btn" onClick={() => importRef.current.click()}><FileUp size={15} /> Import a plan or PDF</button>
                  <button className="btn" onClick={() => { setView('map'); setLeftTab('site') }}><MapIcon size={15} /> Start from my plot</button>
                  <button className="btn" onClick={() => setLeftTab('tools')}><Download size={15} style={{ transform: 'rotate(-90deg)' }} /> Draw it myself</button>
                </div>
              </div>
            </div>
          )}
          {busy && isEmpty && <div className="welcome"><div className="mesh" /><div className="welcome-inner"><div className="blueprint-loader" /><h1>Designing your plan…</h1><p>This usually takes 10–40 seconds.</p></div></div>}
          {toast && <div className="toast">{toast}</div>}
        </section>

        <aside className="right">
          <ChatPanel messages={messages} busy={busy} onSend={sendChat} onUndo={() => dispatch({ type: 'undo' })} canUndo={hist.past.length > 0}
            selectedLabel={selectedLabel} onClearSelection={() => setSelected([])} onClearChat={() => setMessages([WELCOME])} geminiOk={health?.gemini_configured} />
        </aside>
      </div>
    </div>
  )
}
