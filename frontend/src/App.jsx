import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react'
import Plan2D from './components/Plan2D'
import Scene3D from './components/Scene3D'
import ChatPanel from './components/ChatPanel'
import Toolbox from './components/Toolbox'
import Properties from './components/Properties'
import Regulations from './components/Regulations'
import { api } from './lib/api'
import { DEFAULT_SETTINGS, applyOperations, describe, emptyDrawing, levelOf, translate, uniqueId } from './lib/drawing'
import { historyReducer, initHistory } from './lib/history'
import { download, slug, svgString, svgToPng, viewerHtml } from './lib/exporters'

const STORE = 'archgenerate:v1'
const WELCOME = {
  role: 'assistant',
  content:
    "Hi! I'm your AI architect 👋\n\nTell me what you'd like to build, in your own words. For example: *“a cosy 2-bedroom house with a big kitchen and a vegetable garden on a 10 × 18 m plot”*.\n\nYou can also **upload a hand sketch**, tell me **where you'll build** so I can look up the local rules, or click anything on the plan and ask me to change it.",
}
const EMPTY_LOCATION = { country: '', state: '', city: '', building_type: 'Residential - single family house', plot_area: '', floors: '', notes: '' }
const STARTERS = [
  ['🏡', 'Family home', 'Design a 3-bedroom family home with an open kitchen-living area, 2 bathrooms, a car porch and a garden with trees on a 12 × 20 m plot'],
  ['🌴', 'Villa with pool', 'Design a modern 2-storey villa with 4 bedrooms, a swimming pool, a lawn, palm trees and a paved driveway on a 20 × 30 m plot. Show the roof.'],
  ['☕', 'Small café', 'Design a small café with a counter, kitchen, restroom, 8 tables inside and an outdoor seating patio with planters on a 10 × 15 m plot'],
  ['🌱', 'Garden makeover', 'Design a backyard garden on a 15 × 12 m plot: lawn, vegetable beds, fruit trees, a hedge along the boundary and a stone path'],
]

function load() {
  try {
    const raw = JSON.parse(localStorage.getItem(STORE))
    if (raw?.drawing?.elements) return raw
  } catch { /* ignore */ }
  return null
}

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
  const [camera, setCamera] = useState('iso')
  const [cameraNonce, setCameraNonce] = useState(0)
  const [showLabels, setShowLabels] = useState(true)
  const [cutaway, setCutaway] = useState(false)
  const [leftTab, setLeftTab] = useState('tools')
  const [messages, setMessages] = useState(saved?.messages?.length ? saved.messages : [WELCOME])
  const [busy, setBusy] = useState(false)
  const [location, setLocation] = useState(saved?.location || EMPTY_LOCATION)
  const [regulations, setRegulations] = useState(saved?.regulations || null)
  const [regLoading, setRegLoading] = useState(false)
  const [regError, setRegError] = useState('')
  const [compliance, setCompliance] = useState(null)
  const [checking, setChecking] = useState(false)
  const [health, setHealth] = useState(null)
  const [menu, setMenu] = useState(false)
  const [toast, setToast] = useState('')
  const planRef = useRef()
  const sceneRef = useRef()
  const fileRef = useRef()

  useEffect(() => { api.health().then(setHealth).catch(() => setHealth({ gemini_configured: false })) }, [])
  useEffect(() => {
    const id = setTimeout(() => {
      localStorage.setItem(STORE, JSON.stringify({ drawing, messages: messages.slice(-60), location, regulations }))
    }, 400)
    return () => clearTimeout(id)
  }, [drawing, messages, location, regulations])
  useEffect(() => { if (toast) { const id = setTimeout(() => setToast(''), 2500); return () => clearTimeout(id) } }, [toast])

  const commit = useCallback((d) => dispatch({ type: 'commit', drawing: d }), [])
  const run = useCallback((ops) => commit(applyOperations(drawingRef.current, ops).drawing), [commit])
  const setLevel = (l) => dispatch({ type: 'replace', drawing: { ...drawing, settings: { ...drawing.settings, active_level: l } } })
  const maxLevel = Math.max(0, ...drawing.elements.map(levelOf))

  // ------------------------------------------------------------------ regulations
  const fetchRegulations = useCallback(async (loc) => {
    setRegLoading(true)
    setRegError('')
    setLeftTab('rules')
    try {
      const res = await api.regulations(loc)
      setRegulations(res)
      setCompliance(null)
      return res
    } catch (e) {
      setRegError(e.message)
      return null
    } finally {
      setRegLoading(false)
    }
  }, [])

  const runCompliance = async () => {
    if (!regulations) return
    setChecking(true)
    try {
      setCompliance(await api.compliance(drawingRef.current, regulations))
    } catch (e) {
      setRegError(e.message)
    } finally {
      setChecking(false)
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
        drawing: drawingRef.current,
        selected_ids: selected,
        regulations,
      })
      const before = drawingRef.current
      const { drawing: next, ui, notes } = applyOperations(before, res.operations)
      const edits = res.operations.filter((op) => !['view', 'set_location'].includes(op.op))
      if (edits.length) commit(next)
      if (ui.view) setView(ui.view)
      if (ui.camera) { setCamera(ui.camera); setCameraNonce((n) => n + 1) }
      const added = res.operations.filter((op) => op.op === 'add').map((op) => next.elements.find((e) => e.id === op.element?.id)?.id).filter(Boolean)
      const remaining = new Set(next.elements.map((e) => e.id))
      setSelected((sel) => (added.length && added.length <= 3 ? added : sel.filter((id) => remaining.has(id))))
      setMessages((m) => [...m, { role: 'assistant', content: res.message, suggestions: res.suggestions, changes: edits.length, notes }])
      if (ui.location) {
        const loc = { ...EMPTY_LOCATION, ...ui.location }
        setLocation(loc)
        if (loc.country) {
          fetchRegulations(loc).then((r) => r && setMessages((m) => [...m, {
            role: 'assistant',
            content: `📜 I found **${r.categories.reduce((a, c) => a + c.items.length, 0)} regulations** and **${r.permits.length} permits** for ${[loc.city, loc.state, loc.country].filter(Boolean).join(', ')}. They're in the **Rules** tab, and I'll follow them from now on.`,
            suggestions: ['Make my design follow the local rules', 'Which permits do I need first?', 'Check my plan for compliance'],
          }]))
        }
      }
    } catch (e) {
      setMessages((m) => [...m, { role: 'assistant', content: `⚠️ ${e.message}`, error: true }])
    } finally {
      setBusy(false)
    }
  }, [messages, selected, regulations, commit, fetchRegulations])

  // ------------------------------------------------------------------ element actions
  const updateEl = (id, changes) => run([{ op: 'update', id, changes }])
  const deleteEls = (ids) => { run(ids.map((id) => ({ op: 'delete', id }))); setSelected([]) }
  const duplicateEl = (id) => {
    const d = drawingRef.current
    const newId = uniqueId(`${id}-copy`, new Set(d.elements.map((e) => e.id)))
    run([{ op: 'duplicate', id, new_id: newId, dx: 1, dy: 1 }])
    setSelected([newId])
  }
  const onSelect3D = (id, add) => {
    if (!id) return setSelected([])
    setSelected((s) => (add ? (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]) : [id]))
  }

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
      else if (e.key.startsWith('Arrow') && selected.length) {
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
    if (view !== '3d') { setView('3d'); await new Promise((r) => setTimeout(r, 900)) }
  }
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
        setToast('Saved! Send the .html file to anyone — it opens in any browser.')
      }
    } catch (e) {
      setToast(`Export failed: ${e.message}`)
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
    setMessages([WELCOME])
    setSelected([])
    setCompliance(null)
  }

  const selectedEls = drawing.elements.filter((e) => selected.includes(e.id))
  const selectedLabel = selectedEls.length === 1 ? describe(selectedEls[0]) : selectedEls.length > 1 ? `${selectedEls.length} items` : ''
  const isEmpty = drawing.elements.length === 0

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">🏛️ <b>ArchGenerate</b></div>
        <input className="project-name" value={drawing.name} onChange={(e) => dispatch({ type: 'replace', drawing: { ...drawing, name: e.target.value } })} />
        <div className="seg">
          <button className={view === '2d' ? 'on' : ''} onClick={() => setView('2d')}>2D plan</button>
          <button className={view === '3d' ? 'on' : ''} onClick={() => setView('3d')}>3D view</button>
        </div>
        <div className="seg levels" title="Floors">
          {Array.from({ length: maxLevel + 1 }, (_, l) => (
            <button key={l} className={level === l ? 'on' : ''} onClick={() => setLevel(l)}>{l === 0 ? 'Ground' : `Floor ${l}`}</button>
          ))}
          <button title="Add a floor above" onClick={() => setLevel(maxLevel + 1)}>＋</button>
        </div>
        <div className="spacer" />
        <button className="icon" title="Undo (⌘Z)" disabled={!hist.past.length} onClick={() => dispatch({ type: 'undo' })}>↶</button>
        <button className="icon" title="Redo (⇧⌘Z)" disabled={!hist.future.length} onClick={() => dispatch({ type: 'redo' })}>↷</button>
        <button onClick={newProject}>New</button>
        <button onClick={() => fileRef.current.click()}>Open</button>
        <input ref={fileRef} type="file" accept=".json" hidden onChange={(e) => { e.target.files[0] && openFile(e.target.files[0]); e.target.value = '' }} />
        <div className="menu-wrap">
          <button className="primary" onClick={() => setMenu((m) => !m)}>Share / Export ▾</button>
          {menu && (
            <div className="menu" onMouseLeave={() => setMenu(false)}>
              <button onClick={() => exportAs('html')}>🌐 3D viewer (.html) — easiest to send</button>
              <button onClick={() => exportAs('glb')}>🧊 3D model (.glb)</button>
              <button onClick={() => exportAs('png3d')}>📸 3D picture (.png)</button>
              <button onClick={() => exportAs('png2d')}>🗺️ 2D plan (.png)</button>
              <button onClick={() => exportAs('svg')}>✒️ 2D plan (.svg)</button>
              <button onClick={() => exportAs('json')}>💾 Project file (.json)</button>
            </div>
          )}
        </div>
      </header>

      <div className="main">
        <aside className="left">
          <div className="tabs">
            <button className={leftTab === 'tools' ? 'on' : ''} onClick={() => setLeftTab('tools')}>Draw</button>
            <button className={leftTab === 'props' ? 'on' : ''} onClick={() => setLeftTab('props')}>Properties{selected.length ? ` (${selected.length})` : ''}</button>
            <button className={leftTab === 'rules' ? 'on' : ''} onClick={() => setLeftTab('rules')}>Rules{regulations ? ' ✓' : ''}</button>
          </div>
          <div className="left-body">
            {leftTab === 'tools' && <Toolbox tool={tool} setTool={(t) => { setTool(t); if (view !== '2d') setView('2d') }} />}
            {leftTab === 'props' && (
              <Properties
                drawing={drawing}
                selected={selected}
                onUpdate={updateEl}
                onDelete={deleteEls}
                onDuplicate={duplicateEl}
                onSettings={(s) => run([{ op: 'settings', settings: s }])}
                onAsk={(q) => sendChat(q)}
              />
            )}
            {leftTab === 'rules' && (
              <Regulations
                location={location}
                setLocation={setLocation}
                regulations={regulations}
                loading={regLoading}
                error={regError}
                onFetch={fetchRegulations}
                compliance={compliance}
                checking={checking}
                onCheck={runCompliance}
                onShowIssue={(ids) => { setHighlight(ids); setSelected(ids); setView('2d') }}
                onAsk={(q) => sendChat(q)}
              />
            )}
          </div>
        </aside>

        <section className="canvas-wrap">
          <div className={`pane ${view === '2d' ? '' : 'hidden'}`}>
            <Plan2D
              ref={planRef}
              drawing={drawing}
              selected={selected}
              setSelected={(s) => { setSelected(s); setHighlight([]); if (s.length && leftTab === 'tools') setLeftTab('props') }}
              tool={tool}
              setTool={setTool}
              onBegin={() => dispatch({ type: 'begin' })}
              onReplace={(d) => dispatch({ type: 'replace', drawing: d })}
              onCommit={commit}
              highlight={highlight}
              level={level}
            />
            <div className="canvas-tools">
              <button onClick={() => planRef.current.fit()} title="Fit drawing to screen">⤢ Fit</button>
            </div>
          </div>
          {view === '3d' && (
            <div className="pane">
              <Scene3D
                ref={sceneRef}
                drawing={drawing}
                selected={selected}
                onSelect={onSelect3D}
                camera={camera}
                cameraNonce={cameraNonce}
                showLabels={showLabels}
                maxLevel={cutaway ? level : undefined}
              />
              <div className="canvas-tools">
                {['iso', 'top', 'front', 'back', 'left', 'right', 'walk'].map((c) => (
                  <button key={c} className={camera === c ? 'on' : ''} onClick={() => { setCamera(c); setCameraNonce((n) => n + 1) }}>{c === 'walk' ? '🚶 walk' : c}</button>
                ))}
                <span className="sep" />
                <button className={settings.show_roof ? 'on' : ''} onClick={() => run([{ op: 'settings', settings: { show_roof: !settings.show_roof } }])}>Roof</button>
                <button className={showLabels ? 'on' : ''} onClick={() => setShowLabels((v) => !v)}>Labels</button>
                {maxLevel > 0 && <button className={cutaway ? 'on' : ''} onClick={() => setCutaway((v) => !v)} title="Hide floors above the current one">Cutaway</button>}
              </div>
              <div className="hint-3d">Click anything to select it, then tell the chat what to change. Drag to orbit · right-drag to pan · scroll to zoom.</div>
            </div>
          )}

          {isEmpty && view === '2d' && !busy && (
            <div className="welcome">
              <h2>What would you like to build?</h2>
              <p>Pick a starting idea, describe your own in the chat →, or draw with the tools on the left.</p>
              <div className="starters">
                {STARTERS.map(([icon, title, prompt]) => (
                  <button key={title} className="starter" onClick={() => sendChat(prompt)}>
                    <span className="starter-icon">{icon}</span>
                    <b>{title}</b>
                    <span>{prompt}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
          {busy && isEmpty && <div className="welcome"><h2>✨ Designing your plan…</h2><p>This usually takes 10–30 seconds.</p></div>}
          {toast && <div className="toast">{toast}</div>}
        </section>

        <aside className="right">
          <ChatPanel
            messages={messages}
            busy={busy}
            onSend={sendChat}
            onUndo={() => dispatch({ type: 'undo' })}
            canUndo={hist.past.length > 0}
            selectedLabel={selectedLabel}
            onClearSelection={() => setSelected([])}
            onClearChat={() => setMessages([WELCOME])}
            geminiOk={health?.gemini_configured}
          />
        </aside>
      </div>
    </div>
  )
}
