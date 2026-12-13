import { forwardRef, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  CIRCLE_TYPES, FLOOR_COLORS, FURNITURE_KINDS, LINE_TYPES, PATH_COLORS, RECT_TYPES,
  area, bounds, drawingBounds, levelOf, makeElement, num, openingEnds, openingsOnSegment,
  round, snapOpening, translate, wallSegments,
} from '../lib/drawing'
import { cadPrimitives, roomChainPrims, selectionPrims, wallLengthPrims } from '../lib/cad'
import { fmtArea, fmtLen, niceStep, snapStep } from '../lib/units'
import { CadPrims } from './CadDrawing'

const RECT_TOOLS = ['room', 'site', 'lawn', 'garden_bed', 'pool', 'path', 'stair']
const LINE_TOOLS = ['wall', 'hedge', 'fence', 'dimension', 'beam']

const Plan2D = forwardRef(function Plan2D(
  { drawing, selected, setSelected, tool, setTool, onBegin, onReplace, onCommit, highlight = [], level, onContext, onEdit, readOnly, cad = false, measure = true },
  ref,
) {
  const svgRef = useRef(null)
  const [size, setSize] = useState({ w: 800, h: 600 })
  const [view, setView] = useState({ scale: 30, ox: 60, oy: 60 })
  const [draft, setDraft] = useState(null)
  const [marquee, setMarquee] = useState(null)
  const drag = useRef(null)
  const fitted = useRef(false)
  const space = useRef(false)
  const settings = drawing.settings || {}
  const unit = settings.units || drawing.units || 'm'
  const SNAPU = snapStep(unit)
  const hudRef = useRef(null)

  // hold Space to pan (like design tools)
  useEffect(() => {
    const typing = () => ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)
    const down = (e) => { if (e.code === 'Space' && !typing()) { space.current = true; if (svgRef.current) svgRef.current.style.cursor = 'grab'; e.preventDefault() } }
    const up = (e) => { if (e.code === 'Space') { space.current = false; if (svgRef.current) svgRef.current.style.cursor = '' } }
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    return () => { window.removeEventListener('keydown', down); window.removeEventListener('keyup', up) }
  }, [])

  const visible = useMemo(() => drawing.elements.filter((e) => levelOf(e) === level && !e.hidden), [drawing.elements, level])
  const below = useMemo(
    () => (level > 0 ? drawing.elements.filter((e) => levelOf(e) === level - 1 && !['tree', 'shrub', 'lawn', 'path', 'pool', 'garden_bed', 'hedge', 'fence'].includes(e.type)) : []),
    [drawing.elements, level],
  )

  useLayoutEffect(() => {
    const el = svgRef.current
    const ro = new ResizeObserver(([entry]) => setSize({ w: entry.contentRect.width, h: entry.contentRect.height }))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const fit = useCallback(() => {
    const els = drawing.elements.length ? drawing.elements : []
    const b = drawingBounds(els)
    const pad = 60
    const scale = Math.min((size.w - pad * 2) / b.w, (size.h - pad * 2) / b.h, 120)
    setView({ scale: Math.max(scale, 4), ox: pad - b.x * scale + (size.w - pad * 2 - b.w * scale) / 2, oy: pad - b.y * scale + (size.h - pad * 2 - b.h * scale) / 2 })
  }, [drawing.elements, size])

  const zoomTo = useCallback((ids) => {
    const els = drawing.elements.filter((e) => ids.includes(e.id))
    if (!els.length) return
    const b = drawingBounds(els)
    const pad = 120
    const scale = Math.min((size.w - pad * 2) / Math.max(b.w, 2), (size.h - pad * 2) / Math.max(b.h, 2), 90)
    setView({ scale, ox: size.w / 2 - (b.x + b.w / 2) * scale, oy: size.h / 2 - (b.y + b.h / 2) * scale })
  }, [drawing.elements, size])

  useImperativeHandle(ref, () => ({ fit, zoomTo, svg: () => svgRef.current }), [fit, zoomTo])

  // Fit once when content first appears, and whenever the element count jumps (AI generated a plan).
  const lastCount = useRef(0)
  useEffect(() => {
    const n = drawing.elements.length
    if ((!fitted.current && n > 0) || n - lastCount.current > 5) {
      fit()
      fitted.current = true
    }
    lastCount.current = n
  }, [drawing.elements.length, fit])

  const toWorld = (evt) => {
    const r = svgRef.current.getBoundingClientRect()
    return { x: (evt.clientX - r.left - view.ox) / view.scale, y: (evt.clientY - r.top - view.oy) / view.scale }
  }
  const snap = (v) => round(v, SNAPU)
  const hud = (p, extra = '') => {
    if (!hudRef.current) return
    hudRef.current.textContent = `X ${fmtLen(p.x, unit)}   Y ${fmtLen(p.y, unit)}${extra ? `   ·   ${extra}` : ''}`
  }

  // --------------------------------------------------------------- pointer
  const onWheel = (e) => {
    // trackpad two-finger scroll pans; pinch (ctrlKey) and mouse wheel zoom
    if (!e.ctrlKey && !e.metaKey && Math.abs(e.deltaX) > 0.5) {
      setView((v) => ({ ...v, ox: v.ox - e.deltaX, oy: v.oy - e.deltaY }))
      return
    }
    const r = svgRef.current.getBoundingClientRect()
    const mx = e.clientX - r.left, my = e.clientY - r.top
    const k = Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015))
    setView((v) => {
      const scale = Math.min(Math.max(v.scale * k, 3), 400)
      const f = scale / v.scale
      return { scale, ox: mx - (mx - v.ox) * f, oy: my - (my - v.oy) * f }
    })
  }

  useEffect(() => {
    const el = svgRef.current
    const h = (e) => e.preventDefault()
    el.addEventListener('wheel', h, { passive: false })
    return () => el.removeEventListener('wheel', h)
  }, [])

  const onPointerDown = (e) => {
    if (e.button === 2) return // context menu
    svgRef.current.setPointerCapture(e.pointerId)
    const p = toWorld(e)
    const target = e.target.closest('[data-id]')
    const handle = e.target.closest('[data-handle]')

    if (e.button === 1 || tool === 'pan' || space.current) {
      drag.current = { mode: 'pan', sx: e.clientX, sy: e.clientY, view }
      return
    }
    if (readOnly) return
    if (tool === 'select') {
      if (handle) {
        const id = handle.getAttribute('data-for')
        const el = drawing.elements.find((x) => x.id === id)
        drag.current = { mode: 'handle', handle: handle.getAttribute('data-handle'), id, orig: el, start: p, begun: false }
        return
      }
      if (target) {
        const id = target.getAttribute('data-id')
        let next = selected
        if (e.shiftKey || e.metaKey || e.ctrlKey) next = selected.includes(id) ? selected.filter((s) => s !== id) : [...selected, id]
        else if (!selected.includes(id)) next = [id]
        setSelected(next)
        const origs = drawing.elements.filter((x) => next.includes(x.id) && !x.locked)
        drag.current = { mode: 'move', start: p, origs, begun: false }
        return
      }
      // empty space: rubber-band selection
      drag.current = { mode: 'marquee', start: p, add: e.shiftKey || e.metaKey || e.ctrlKey, base: selected }
      setMarquee({ a: p, b: p })
      return
    }
    const sp = { x: snap(p.x), y: snap(p.y) }
    if (RECT_TOOLS.includes(tool) || LINE_TOOLS.includes(tool)) {
      drag.current = { mode: 'draw', start: sp }
      setDraft({ type: tool, a: sp, b: sp })
      return
    }
    // click-to-place tools
    let el = null
    if (tool === 'door' || tool === 'window') {
      const s = snapOpening(p.x, p.y, drawing.elements, settings, level)
      const width = tool === 'door' ? 0.9 : 1.5
      if (s) {
        const t = Math.max(0, Math.min(s.len - width, s.t - width / 2))
        const rot = Math.round((Math.atan2(s.uy, s.ux) * 180) / Math.PI)
        el = makeElement(tool, { x: round(s.ax + s.ux * t, 0.05), y: round(s.ay + s.uy * t, 0.05), rotation: rot, width }, drawing)
      } else {
        el = makeElement(tool, { x: sp.x, y: sp.y, width }, drawing)
      }
    } else if (tool === 'tree' || tool === 'shrub') {
      el = makeElement(tool, { x: sp.x, y: sp.y }, drawing)
    } else if (tool === 'column' || tool === 'footing') {
      const sz = tool === 'column' ? [0.23, 0.3] : [1.5, 1.5]
      // snap columns onto the nearest wall corner/line when close
      const s = snapOpening(p.x, p.y, drawing.elements, settings, level)
      let cx = sp.x, cy = sp.y
      if (s && s.d < 0.5) {
        const nearA = s.t < 0.4, nearB = s.len - s.t < 0.4
        const t = nearA ? 0 : nearB ? s.len : s.t
        cx = round(s.ax + s.ux * t, 0.05); cy = round(s.ay + s.uy * t, 0.05)
      }
      el = makeElement(tool, { x: round(cx - sz[0] / 2, 0.005), y: round(cy - sz[1] / 2, 0.005), w: sz[0], h: sz[1] }, drawing)
    } else if (tool === 'text') {
      const text = window.prompt('Label text', 'Label')
      if (text) el = makeElement('text', { x: sp.x, y: sp.y, text }, drawing)
    } else if (tool.startsWith('furniture:')) {
      const kind = tool.split(':')[1]
      const k = FURNITURE_KINDS[kind]
      el = makeElement('furniture', { kind, x: snap(sp.x - k.w / 2), y: snap(sp.y - k.h / 2) }, drawing)
    }
    if (el) {
      const structural = ['column', 'footing'].includes(el.type)
      onCommit({ ...drawing, settings: structural ? { ...drawing.settings, show_structure: true } : drawing.settings, elements: [...drawing.elements, el] })
      setSelected([el.id])
    }
  }

  const onPointerMove = (e) => {
    const d = drag.current
    if (!d) { if (svgRef.current) hud(toWorld(e)); return }
    if (d.mode === 'pan') {
      setView({ ...d.view, ox: d.view.ox + e.clientX - d.sx, oy: d.view.oy + e.clientY - d.sy })
      return
    }
    const p = toWorld(e)
    hud(p, d.mode === 'move' ? `moved ${fmtLen(snap(p.x - d.start.x), unit)}, ${fmtLen(snap(p.y - d.start.y), unit)}` : '')
    if (d.mode === 'marquee') {
      setMarquee({ a: d.start, b: p })
      return
    }
    if (d.mode === 'draw') {
      let b = { x: snap(p.x), y: snap(p.y) }
      if (LINE_TOOLS.includes(tool) && !e.altKey) {
        // keep lines orthogonal unless Alt is held
        if (Math.abs(b.x - d.start.x) > Math.abs(b.y - d.start.y)) b.y = d.start.y
        else b.x = d.start.x
      }
      setDraft({ type: tool, a: d.start, b })
      hud(b, RECT_TOOLS.includes(tool)
        ? `${fmtLen(Math.abs(b.x - d.start.x), unit)} × ${fmtLen(Math.abs(b.y - d.start.y), unit)}`
        : `length ${fmtLen(Math.hypot(b.x - d.start.x, b.y - d.start.y), unit)}`)
      return
    }
    const dx = snap(p.x - d.start.x), dy = snap(p.y - d.start.y)
    if (!d.begun) {
      if (Math.abs(p.x - d.start.x) < 0.05 && Math.abs(p.y - d.start.y) < 0.05) return
      onBegin()
      d.begun = true
    }
    if (d.mode === 'move') {
      const moved = new Map(d.origs.map((o) => [o.id, translate(o, dx, dy)]))
      onReplace({ ...drawing, elements: drawing.elements.map((x) => moved.get(x.id) || x) })
    } else if (d.mode === 'handle') {
      const o = d.orig
      let n = { ...o }
      if (RECT_TYPES.includes(o.type)) {
        const x1 = num(o.x), y1 = num(o.y), x2 = x1 + num(o.w), y2 = y1 + num(o.h)
        let [nx1, ny1, nx2, ny2] = [x1, y1, x2, y2]
        if (d.handle.includes('w')) nx1 = x1 + dx
        if (d.handle.includes('e')) nx2 = x2 + dx
        if (d.handle.includes('n')) ny1 = y1 + dy
        if (d.handle.includes('s')) ny2 = y2 + dy
        n = { ...o, x: Math.min(nx1, nx2), y: Math.min(ny1, ny2), w: Math.max(Math.abs(nx2 - nx1), 0.2), h: Math.max(Math.abs(ny2 - ny1), 0.2) }
      } else if (LINE_TYPES.includes(o.type)) {
        if (d.handle === 'p1') n = { ...o, x1: num(o.x1) + dx, y1: num(o.y1) + dy }
        else n = { ...o, x2: num(o.x2) + dx, y2: num(o.y2) + dy }
      } else if (CIRCLE_TYPES.includes(o.type)) {
        n = { ...o, radius: Math.max(0.2, round(Math.hypot(p.x - num(o.x), p.y - num(o.y)), 0.05)) }
      } else if (o.type === 'door' || o.type === 'window') {
        n = { ...o, width: Math.max(0.4, round(num(o.width, 0.9) + dx * Math.cos((num(o.rotation) * Math.PI) / 180) + dy * Math.sin((num(o.rotation) * Math.PI) / 180), 0.05)) }
      }
      onReplace({ ...drawing, elements: drawing.elements.map((x) => (x.id === o.id ? n : x)) })
    }
  }

  const onPointerUp = () => {
    const d = drag.current
    drag.current = null
    if (d?.mode === 'marquee') {
      const m = marquee
      setMarquee(null)
      if (!m || (Math.abs(m.b.x - m.a.x) * view.scale < 4 && Math.abs(m.b.y - m.a.y) * view.scale < 4)) {
        if (!d.add) setSelected([])
        return
      }
      const x1 = Math.min(m.a.x, m.b.x), x2 = Math.max(m.a.x, m.b.x), y1 = Math.min(m.a.y, m.b.y), y2 = Math.max(m.a.y, m.b.y)
      const showStruct = !!settings.show_structure
      const hits = visible
        .filter((el) => !el.locked && el.type !== 'site' && (showStruct || !['column', 'beam', 'footing'].includes(el.type)))
        .filter((el) => { const b = bounds(el); return b.x <= x2 && b.x + b.w >= x1 && b.y <= y2 && b.y + b.h >= y1 })
        .map((el) => el.id)
      setSelected(d.add ? [...new Set([...d.base, ...hits])] : hits)
      return
    }
    if (d?.mode === 'draw' && draft) {
      const { a, b } = draft
      let el = null
      if (RECT_TOOLS.includes(tool)) {
        const w = Math.abs(b.x - a.x), h = Math.abs(b.y - a.y)
        if (w >= 0.3 && h >= 0.3) el = makeElement(tool, { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: round(w, SNAPU), h: round(h, SNAPU) }, drawing)
      } else if (Math.hypot(b.x - a.x, b.y - a.y) >= 0.3) {
        el = makeElement(tool, { x1: a.x, y1: a.y, x2: b.x, y2: b.y }, drawing)
      }
      setDraft(null)
      if (el) {
        onCommit({ ...drawing, elements: [...drawing.elements, el] })
        setSelected([el.id])
        if (tool === 'site') setTool('select')
      }
    }
  }

  // --------------------------------------------------------------- render
  const px = 1 / view.scale // one screen pixel in meters
  const segs = useMemo(() => wallSegments(visible, settings), [visible, settings])
  const belowSegs = useMemo(() => wallSegments(below, settings), [below, settings])
  const visWorld = { x: -view.ox / view.scale, y: -view.oy / view.scale, w: size.w / view.scale, h: size.h / view.scale }
  const selSet = new Set(selected)
  const hiSet = new Set(highlight)
  const single = selected.length === 1 ? drawing.elements.find((e) => e.id === selected[0]) : null
  const order = ['site', 'lawn', 'path', 'pool', 'garden_bed', 'room', 'footing', 'stair', 'furniture', 'hedge', 'fence', 'shrub', 'tree', 'beam', 'column', 'dimension', 'text']
  const showStruct = !!settings.show_structure
  const sorted = visible.filter((e) => e.type !== 'door' && e.type !== 'window' && (showStruct || !['column', 'beam', 'footing'].includes(e.type))).sort((p, q) => order.indexOf(p.type) - order.indexOf(q.type))
  const cursor = tool === 'pan' ? 'grab' : tool === 'select' ? 'default' : 'crosshair'
  const cadPrims = useMemo(() => (cad ? cadPrimitives({ ...drawing, settings }, level, { unit, structure: showStruct }) : null), [cad, drawing, settings, level, unit, showStruct])
  const rooms = useMemo(() => visible.filter((e) => e.type === 'room'), [visible])
  const chainPrims = useMemo(() => (!cad && measure ? roomChainPrims(rooms, unit) : null), [cad, measure, rooms, unit])
  const lengthPrims = useMemo(() => (!cad && measure && view.scale >= 45 ? wallLengthPrims(visible, settings, unit) : null), [cad, measure, visible, settings, unit, view.scale >= 45])
  const selPrims = useMemo(() => (single && measure && !draft ? selectionPrims(single, drawing.elements.filter((e) => !e.hidden), settings, unit) : null), [single, measure, draft, drawing.elements, settings, unit])
  const imperial = unit === 'ft' || unit === 'in'
  const g1 = imperial ? 0.3048 : 1, g5 = imperial ? 3.048 : 5

  return (
    <svg
      ref={svgRef}
      className={`plan2d${cad ? ' cad' : ''}`}
      style={{ cursor, background: cad ? '#0d0f12' : undefined }}
      onPointerLeave={() => { if (hudRef.current) hudRef.current.textContent = '' }}
      onWheel={onWheel}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onContextMenu={(e) => {
        e.preventDefault()
        const id = e.target.closest('[data-id]')?.getAttribute('data-id') || null
        if (id && !selected.includes(id)) setSelected([id])
        onContext?.({ x: e.clientX, y: e.clientY, id, world: toWorld(e) })
      }}
      onDoubleClick={(e) => {
        const id = e.target.closest('[data-id]')?.getAttribute('data-id')
        if (id) onEdit?.(id)
      }}
    >
      <defs>
        <pattern id="grid-minor" width={g1} height={g1} patternUnits="userSpaceOnUse">
          <path d={`M ${g1} 0 L 0 0 0 ${g1}`} fill="none" stroke={cad ? '#1a1d22' : '#e7ebf0'} strokeWidth={px} />
        </pattern>
        <pattern id="grid-major" width={g5} height={g5} patternUnits="userSpaceOnUse">
          <rect width={g5} height={g5} fill="url(#grid-minor)" />
          <path d={`M ${g5} 0 L 0 0 0 ${g5}`} fill="none" stroke={cad ? '#262a31' : '#d3dae3'} strokeWidth={px * 1.2} />
        </pattern>
        <pattern id="hatch-lawn" width="0.4" height="0.4" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <rect width="0.4" height="0.4" fill="#cfe8b8" />
          <line x1="0" y1="0" x2="0" y2="0.4" stroke="#b6d99a" strokeWidth="0.08" />
        </pattern>
        <pattern id="water" width="0.6" height="0.3" patternUnits="userSpaceOnUse">
          <rect width="0.6" height="0.3" fill="#9fd3ef" />
          <path d="M0 0.15 Q0.15 0.05 0.3 0.15 T0.6 0.15" stroke="#7fc0e6" strokeWidth="0.03" fill="none" />
        </pattern>
      </defs>
      <g transform={`translate(${view.ox} ${view.oy}) scale(${view.scale})`}>
        <rect x={visWorld.x} y={visWorld.y} width={visWorld.w} height={visWorld.h} fill="url(#grid-major)" />

        {/* level below, ghosted */}
        <g opacity="0.18" pointerEvents="none">
          {below.filter((e) => e.type === 'room').map((r) => (
            <rect key={r.id} x={num(r.x)} y={num(r.y)} width={num(r.w)} height={num(r.h)} fill="#888" />
          ))}
          {belowSegs.map((s, i) => (
            <line key={i} x1={s.a[0]} y1={s.a[1]} x2={s.b[0]} y2={s.b[1]} stroke="#333" strokeWidth={s.thickness} />
          ))}
        </g>

        <g opacity={cad ? 0 : 1}>
          {sorted.map((el) => (
            <Element key={el.id} el={el} px={px} settings={settings} selected={selSet.has(el.id)} />
          ))}
          {!cad && <Walls segs={segs} elements={visible} />}
          {visible.filter((e) => e.type === 'door' || e.type === 'window').map((el) => (
            <Opening key={el.id} el={el} px={px} settings={settings} selected={selSet.has(el.id)} />
          ))}
          {!cad && rooms.map((r) => <RoomLabel key={r.id} r={r} px={px} unit={unit} />)}
        </g>
        {cadPrims && <CadPrims prims={cadPrims} mode="dark" px={px} minTextPx={11} />}
        {chainPrims && <CadPrims prims={chainPrims} mode="measure" px={px} minTextPx={12} color="#64748b" textColor="#1e293b" halo="#ffffffd9" />}
        {lengthPrims && <CadPrims prims={lengthPrims} mode="measure" px={px} minTextPx={10.5} color="#64748b" textColor="#475569" halo="#ffffffcc" />}
        {selPrims && <CadPrims prims={selPrims} mode="measure" px={px} minTextPx={12.5} color={cad ? '#40c8e0' : '#2f6fed'} textColor={cad ? '#7ee3f5' : '#1d4ed8'} halo={cad ? '#0d0f12dd' : '#ffffffdd'} />}

        {/* selection + highlight outlines */}
        {drawing.elements.filter((e) => selSet.has(e.id) || hiSet.has(e.id)).map((e) => {
          const b = bounds(e)
          const pad = 4 * px
          return (
            <rect key={`sel-${e.id}`} x={b.x - pad} y={b.y - pad} width={b.w + 2 * pad} height={b.h + 2 * pad}
              fill="none" stroke={hiSet.has(e.id) && !selSet.has(e.id) ? '#e5484d' : '#2f6fed'} strokeWidth={2 * px}
              strokeDasharray={`${6 * px} ${4 * px}`} pointerEvents="none" />
          )
        })}
        {single && !single.locked && !readOnly && tool === 'select' && <Handles el={single} px={px} />}

        {draft && <Draft draft={draft} px={px} unit={unit} />}
        {marquee && (
          <rect x={Math.min(marquee.a.x, marquee.b.x)} y={Math.min(marquee.a.y, marquee.b.y)} width={Math.abs(marquee.b.x - marquee.a.x)} height={Math.abs(marquee.b.y - marquee.a.y)}
            fill="rgba(79,70,229,0.08)" stroke="#4f46e5" strokeWidth={px} strokeDasharray={`${4 * px} ${3 * px}`} pointerEvents="none" />
        )}
      </g>
      <ScaleBar scale={view.scale} height={size.h} unit={unit} dark={cad} />
      <NorthArrow angle={num(settings.north_angle)} x={size.w - 44} y={size.h - 54} />
      <g pointerEvents="none" transform={`translate(${size.w / 2} ${size.h - 14})`}>
        <text ref={hudRef} textAnchor="middle" fontSize="11.5" fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
          fill={cad ? '#9be7f7' : '#334155'} stroke={cad ? '#0d0f12' : '#ffffff'} strokeWidth="3" paintOrder="stroke" data-testid="cursor-readout" />
      </g>
    </svg>
  )
})

export default Plan2D

// ---------------------------------------------------------------------------
export function Element({ el, px, settings, selected }) {
  const common = el.locked ? { style: { pointerEvents: 'none' } } : { 'data-id': el.id, style: { cursor: 'move' } }
  const x = num(el.x), y = num(el.y), w = num(el.w, 1), h = num(el.h, 1)
  switch (el.type) {
    case 'site':
      return (
        <g {...common}>
          <rect x={x} y={y} width={w} height={h} fill="rgba(255,255,255,0.35)" stroke="#a15c2a" strokeWidth={2 * px} strokeDasharray={`${12 * px} ${6 * px} ${2 * px} ${6 * px}`} />
          <text x={x + 0.3} y={y - 0.25} fontSize={Math.max(12 * px, 0.3)} fill="#a15c2a">{el.label || 'Site boundary'} · {fmtLen(w, settings?.units)} × {fmtLen(h, settings?.units)}</text>
        </g>
      )
    case 'room':
      return <rect {...common} x={x} y={y} width={w} height={h} fill={el.color || FLOOR_COLORS[el.floor] || '#f3efe6'} />
    case 'lawn':
      return <rect {...common} x={x} y={y} width={w} height={h} fill="url(#hatch-lawn)" rx={0.2} />
    case 'garden_bed':
      return (
        <g {...common}>
          <rect x={x} y={y} width={w} height={h} fill="#9c7b55" stroke="#7a5a3a" strokeWidth={px} rx={0.1} />
          {Array.from({ length: Math.min(60, Math.floor(w * h * 3)) }, (_, i) => {
            const fx = x + 0.15 + ((i * 0.6180339) % 1) * (w - 0.3)
            const fy = y + 0.15 + ((i * 0.3819660 + 0.37 * (i % 3)) % 1) * (h - 0.3)
            return <circle key={i} cx={fx} cy={fy} r={0.09} fill={['#e86a92', '#f5c542', '#ffffff', '#b07ee8', '#5fa84c'][i % 5]} />
          })}
        </g>
      )
    case 'pool':
      return <rect {...common} x={x} y={y} width={w} height={h} fill="url(#water)" stroke="#e8e2d6" strokeWidth={0.3} rx={0.15} />
    case 'path':
      return <rect {...common} x={x} y={y} width={w} height={h} fill={PATH_COLORS[el.material] || PATH_COLORS.paving} stroke="#00000022" strokeWidth={px} />
    case 'stair': {
      const steps = Math.max(2, num(el.steps, 16))
      const vertical = h >= w
      return (
        <g {...common} transform={rot(el, x + w / 2, y + h / 2)}>
          <rect x={x} y={y} width={w} height={h} fill="#fff" stroke="#555" strokeWidth={px} />
          {Array.from({ length: steps - 1 }, (_, i) => {
            const t = (i + 1) / steps
            return vertical
              ? <line key={i} x1={x} x2={x + w} y1={y + h * t} y2={y + h * t} stroke="#999" strokeWidth={px} />
              : <line key={i} y1={y} y2={y + h} x1={x + w * t} x2={x + w * t} stroke="#999" strokeWidth={px} />
          })}
          {vertical
            ? <path d={`M${x + w / 2} ${y + h - 0.2} L${x + w / 2} ${y + 0.3} M${x + w / 2 - 0.15} ${y + 0.5} L${x + w / 2} ${y + 0.3} L${x + w / 2 + 0.15} ${y + 0.5}`} stroke="#333" strokeWidth={1.5 * px} fill="none" />
            : <path d={`M${x + 0.2} ${y + h / 2} L${x + w - 0.3} ${y + h / 2} M${x + w - 0.5} ${y + h / 2 - 0.15} L${x + w - 0.3} ${y + h / 2} L${x + w - 0.5} ${y + h / 2 + 0.15}`} stroke="#333" strokeWidth={1.5 * px} fill="none" />}
        </g>
      )
    }
    case 'furniture':
      return <Furniture el={el} px={px} common={common} />
    case 'tree': {
      const r = num(el.radius, 1.8)
      const fill = { conifer: '#3f7a4a', palm: '#6fae4f', fruit: '#5c9a3c', flowering: '#e7a3c0' }[el.kind] || '#5f9e4a'
      const n = el.kind === 'palm' ? 7 : 10
      return (
        <g {...common} opacity="0.92">
          {el.kind === 'conifer' || el.kind === 'palm' ? (
            <polygon fill={fill} stroke="#2e5a31" strokeWidth={px}
              points={Array.from({ length: n * 2 }, (_, i) => {
                const a = (i / (n * 2)) * Math.PI * 2
                const rr = i % 2 ? r * (el.kind === 'palm' ? 0.35 : 0.7) : r
                return `${num(el.x) + Math.cos(a) * rr},${num(el.y) + Math.sin(a) * rr}`
              }).join(' ')} />
          ) : (
            <>
              <circle cx={num(el.x)} cy={num(el.y)} r={r} fill={fill} stroke="#2e5a31" strokeWidth={px} />
              <circle cx={num(el.x) - r * 0.25} cy={num(el.y) - r * 0.25} r={r * 0.45} fill="#ffffff22" />
            </>
          )}
          <circle cx={num(el.x)} cy={num(el.y)} r={Math.min(0.15, r * 0.15)} fill="#6b4a2b" />
        </g>
      )
    }
    case 'shrub':
      return <circle {...common} cx={x} cy={y} r={num(el.radius, 0.6)} fill={el.color || '#7cb45c'} stroke="#4f7d39" strokeWidth={px} />
    case 'hedge':
      return <line {...common} x1={num(el.x1)} y1={num(el.y1)} x2={num(el.x2)} y2={num(el.y2)} stroke="#4f8a3c" strokeWidth={num(el.thickness, 0.6)} strokeLinecap="round" />
    case 'fence':
      return (
        <g {...common}>
          <line x1={num(el.x1)} y1={num(el.y1)} x2={num(el.x2)} y2={num(el.y2)} stroke="#8a6a4a" strokeWidth={Math.max(0.1, 3 * px)} />
          <line x1={num(el.x1)} y1={num(el.y1)} x2={num(el.x2)} y2={num(el.y2)} stroke="#5a4330" strokeWidth={Math.max(0.12, 4 * px)} strokeDasharray={`0.08 0.6`} />
        </g>
      )
    case 'wall':
      // drawn by <Walls/>; invisible fat hit target here
      return <line {...common} x1={num(el.x1)} y1={num(el.y1)} x2={num(el.x2)} y2={num(el.y2)} stroke="transparent" strokeWidth={Math.max(num(el.thickness, 0.2), 10 * px)} />
    case 'dimension': {
      const x1 = num(el.x1), y1 = num(el.y1), x2 = num(el.x2), y2 = num(el.y2)
      const len = Math.hypot(x2 - x1, y2 - y1)
      const a = Math.atan2(y2 - y1, x2 - x1)
      const nx = -Math.sin(a) * 0.15, ny = Math.cos(a) * 0.15
      const deg = (a * 180) / Math.PI
      const flip = deg > 90 || deg < -90 ? 180 : 0
      return (
        <g {...common}>
          <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="#444" strokeWidth={px} />
          <line x1={x1 - nx} y1={y1 - ny} x2={x1 + nx} y2={y1 + ny} stroke="#444" strokeWidth={px} />
          <line x1={x2 - nx} y1={y2 - ny} x2={x2 + nx} y2={y2 + ny} stroke="#444" strokeWidth={px} />
          <text x={(x1 + x2) / 2 - nx * 1.6} y={(y1 + y2) / 2 - ny * 1.6} fontSize={Math.max(11 * px, 0.25)} textAnchor="middle"
            transform={`rotate(${deg + flip} ${(x1 + x2) / 2 - nx * 1.6} ${(y1 + y2) / 2 - ny * 1.6})`} fill="#222">{fmtLen(len, settings?.units)}</text>
          <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="transparent" strokeWidth={10 * px} />
        </g>
      )
    }
    case 'column':
      return (
        <g {...common}>
          <rect x={x} y={y} width={num(el.w, 0.23)} height={num(el.h, 0.3)} fill="#4b5563" stroke="#111" strokeWidth={px} />
          <line x1={x} y1={y} x2={x + num(el.w, 0.23)} y2={y + num(el.h, 0.3)} stroke="#d1d5db" strokeWidth={px} />
          {el.tag && <text x={x + num(el.w, 0.23) + 3 * px} y={y - 2 * px} fontSize={Math.max(11 * px, 0.18)} fill="#374151" fontWeight="600">{el.tag}</text>}
        </g>
      )
    case 'beam':
      return (
        <g {...common}>
          <line x1={num(el.x1)} y1={num(el.y1)} x2={num(el.x2)} y2={num(el.y2)} stroke="#9333ea" strokeWidth={num(el.width, 0.23)} opacity="0.35" />
          <line x1={num(el.x1)} y1={num(el.y1)} x2={num(el.x2)} y2={num(el.y2)} stroke="#7e22ce" strokeWidth={1.5 * px} strokeDasharray={`${8 * px} ${4 * px}`} />
        </g>
      )
    case 'footing':
      return <rect {...common} x={x} y={y} width={w} height={h} fill="rgba(234,88,12,0.08)" stroke="#ea580c" strokeWidth={1.5 * px} strokeDasharray={`${5 * px} ${3 * px}`} />
    case 'text':
      return <text {...common} x={x} y={y} fontSize={num(el.size, 0.4)} fill={el.color || '#222'} fontWeight="600">{el.text}</text>
    default:
      return <rect {...common} x={x} y={y} width={w} height={h} fill="#ddd" stroke="#999" strokeWidth={px} />
  }
}

const rot = (el, cx, cy) => (num(el.rotation) ? `rotate(${num(el.rotation)} ${cx} ${cy})` : undefined)

function Furniture({ el, px, common }) {
  const x = num(el.x), y = num(el.y), w = num(el.w, 1), h = num(el.h, 1)
  const kind = el.kind || 'table'
  const color = el.color || FURNITURE_KINDS[kind]?.color || '#ccc'
  const s = { stroke: '#555', strokeWidth: px, fill: 'none' }
  let extra = null
  if (kind === 'bed') extra = <><rect x={x + 0.1} y={y + 0.1} width={w / 2 - 0.15} height={0.35} rx={0.05} {...s} /><rect x={x + w / 2 + 0.05} y={y + 0.1} width={w / 2 - 0.15} height={0.35} rx={0.05} {...s} /><line x1={x} x2={x + w} y1={y + 0.6} y2={y + 0.6} {...s} /></>
  else if (kind === 'sofa') extra = <><rect x={x} y={y} width={w} height={h * 0.3} {...s} /><rect x={x} y={y} width={0.2} height={h} {...s} /><rect x={x + w - 0.2} y={y} width={0.2} height={h} {...s} /></>
  else if (kind === 'toilet') extra = <ellipse cx={x + w / 2} cy={y + h * 0.62} rx={w * 0.4} ry={h * 0.32} {...s} />
  else if (kind === 'sink' || kind === 'bathtub') extra = <rect x={x + 0.06} y={y + 0.06} width={w - 0.12} height={h - 0.12} rx={Math.min(w, h) * 0.3} {...s} />
  else if (kind === 'stove') extra = [0.25, 0.75].flatMap((fx) => [0.25, 0.75].map((fy) => <circle key={`${fx}${fy}`} cx={x + w * fx} cy={y + h * fy} r={Math.min(w, h) * 0.15} {...s} />))
  else if (kind === 'table') extra = <><circle cx={x + w * 0.2} cy={y - 0.25} r={0.2} {...s} /><circle cx={x + w * 0.8} cy={y - 0.25} r={0.2} {...s} /><circle cx={x + w * 0.2} cy={y + h + 0.25} r={0.2} {...s} /><circle cx={x + w * 0.8} cy={y + h + 0.25} r={0.2} {...s} /></>
  else if (kind === 'plant_pot') return <g {...common}><circle cx={x + w / 2} cy={y + h / 2} r={Math.min(w, h) / 2} fill="#5c9a3c" stroke="#2e5a31" strokeWidth={px} /></g>
  else if (kind === 'rug') return <g {...common} transform={rot(el, x + w / 2, y + h / 2)}><rect x={x} y={y} width={w} height={h} fill={color} opacity="0.6" stroke="#8a7a66" strokeWidth={px} strokeDasharray={`${3 * px} ${2 * px}`} rx={0.05} /></g>
  else if (kind === 'armchair') extra = <><rect x={x} y={y} width={w} height={h * 0.25} {...s} /><rect x={x} y={y} width={0.15} height={h} {...s} /><rect x={x + w - 0.15} y={y} width={0.15} height={h} {...s} /></>
  else if (kind === 'floor_lamp') return <g {...common}><circle cx={x + w / 2} cy={y + h / 2} r={Math.min(w, h) / 2} fill="#fff6d8" stroke="#a08a50" strokeWidth={px} /><circle cx={x + w / 2} cy={y + h / 2} r={0.05} fill="#a08a50" /></g>
  else if (kind === 'shower') extra = <><line x1={x} y1={y} x2={x + w} y2={y + h} {...s} /><line x1={x + w} y1={y} x2={x} y2={y + h} {...s} /></>
  return (
    <g {...common} transform={rot(el, x + w / 2, y + h / 2)}>
      <rect x={x} y={y} width={w} height={h} fill={color} stroke="#555" strokeWidth={px} rx={kind === 'car' ? 0.4 : 0.03} />
      {extra}
    </g>
  )
}

export function Walls({ segs, elements }) {
  return (
    <g pointerEvents="none">
      {segs.map((s, i) => {
        const len = Math.hypot(s.b[0] - s.a[0], s.b[1] - s.a[1])
        const ux = (s.b[0] - s.a[0]) / len, uy = (s.b[1] - s.a[1]) / len
        const ops = openingsOnSegment(s, elements)
        const pieces = []
        let t = 0
        for (const o of ops) {
          if (o.t0 > t) pieces.push([t, o.t0])
          t = Math.max(t, o.t1)
        }
        if (t < len) pieces.push([t, len])
        return pieces.map(([t0, t1], j) => (
          <line key={`${i}-${j}`} x1={s.a[0] + ux * t0} y1={s.a[1] + uy * t0} x2={s.a[0] + ux * t1} y2={s.a[1] + uy * t1}
            stroke="#2b2f36" strokeWidth={s.thickness} strokeLinecap="square" />
        ))
      })}
    </g>
  )
}

export function Opening({ el, px, settings }) {
  const [[x1, y1], [x2, y2]] = openingEnds(el)
  const w = num(el.width, 0.9)
  const a = (num(el.rotation) * Math.PI) / 180
  const t = num(settings.wall_thickness, 0.2)
  const hit = <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="transparent" strokeWidth={Math.max(t, 12 * px)} />
  if (el.type === 'window') {
    return (
      <g data-id={el.locked ? undefined : el.id} style={{ cursor: 'move' }}>
        <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="#ffffff" strokeWidth={t} />
        <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="#3d8fd1" strokeWidth={Math.max(2 * px, t * 0.25)} />
        <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="#2b2f36" strokeWidth={t} strokeDasharray={`${px} ${w}`} />
        {hit}
      </g>
    )
  }
  const left = el.swing !== 'right'
  const nx = left ? Math.sin(a) : -Math.sin(a), ny = left ? -Math.cos(a) : Math.cos(a)
  const lx = x1 + nx * w, ly = y1 + ny * w
  return (
    <g data-id={el.locked ? undefined : el.id} style={{ cursor: 'move' }}>
      <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="#fff" strokeWidth={t * 0.9} />
      <line x1={x1} y1={y1} x2={lx} y2={ly} stroke="#8a5a2b" strokeWidth={Math.max(2 * px, 0.05)} />
      <path d={`M ${lx} ${ly} A ${w} ${w} 0 0 ${left ? 1 : 0} ${x2} ${y2}`} fill="none" stroke="#8a5a2b" strokeWidth={px} strokeDasharray={`${4 * px} ${3 * px}`} />
      {hit}
    </g>
  )
}

export function RoomLabel({ r, px, unit = 'm' }) {
  const w = num(r.w), h = num(r.h)
  const fs = Math.min(Math.max(Math.min(w, h) * 0.12, 11 * px), 0.6)
  return (
    <g pointerEvents="none">
      <text x={num(r.x) + w / 2} y={num(r.y) + h / 2} fontSize={fs} textAnchor="middle" fill="#30343b" fontWeight="600">{r.name}</text>
      <text x={num(r.x) + w / 2} y={num(r.y) + h / 2 + fs * 1.2} fontSize={fs * 0.75} textAnchor="middle" fill="#6b717c">{fmtArea(area(r), unit)} · {fmtLen(w, unit, { suffix: unit === 'ft' })} × {fmtLen(h, unit)}</text>
    </g>
  )
}

function Handles({ el, px }) {
  const r = 5 * px
  const H = ({ name, x, y }) => (
    <rect data-handle={name} data-for={el.id} x={x - r} y={y - r} width={2 * r} height={2 * r} fill="#fff" stroke="#2f6fed" strokeWidth={1.5 * px} style={{ cursor: 'pointer' }} />
  )
  if (RECT_TYPES.includes(el.type)) {
    const x = num(el.x), y = num(el.y), w = num(el.w), h = num(el.h)
    return (
      <g>
        {[['nw', x, y], ['ne', x + w, y], ['sw', x, y + h], ['se', x + w, y + h], ['n', x + w / 2, y], ['s', x + w / 2, y + h], ['w', x, y + h / 2], ['e', x + w, y + h / 2]].map(([n, hx, hy]) => <H key={n} name={n} x={hx} y={hy} />)}
      </g>
    )
  }
  if (LINE_TYPES.includes(el.type)) return <g><H name="p1" x={num(el.x1)} y={num(el.y1)} /><H name="p2" x={num(el.x2)} y={num(el.y2)} /></g>
  if (CIRCLE_TYPES.includes(el.type)) return <H name="r" x={num(el.x) + num(el.radius, 1)} y={num(el.y)} />
  if (el.type === 'door' || el.type === 'window') {
    const [, [x2, y2]] = openingEnds(el)
    return <H name="end" x={x2} y={y2} />
  }
  return null
}

function Draft({ draft, px, unit = 'm' }) {
  const { a, b, type } = draft
  if (RECT_TOOLS.includes(type)) {
    const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y), w = Math.abs(b.x - a.x), h = Math.abs(b.y - a.y)
    return (
      <g pointerEvents="none">
        <rect x={x} y={y} width={w} height={h} fill="rgba(47,111,237,0.12)" stroke="#2f6fed" strokeWidth={1.5 * px} />
        <text x={x + w / 2} y={y - 6 * px} fontSize={12 * px} textAnchor="middle" fill="#2f6fed">{fmtLen(w, unit)} × {fmtLen(h, unit)} ({fmtArea(w * h, unit)})</text>
      </g>
    )
  }
  return (
    <g pointerEvents="none">
      <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="#2f6fed" strokeWidth={Math.max(0.2, 2 * px)} opacity="0.6" />
      <text x={(a.x + b.x) / 2} y={(a.y + b.y) / 2 - 6 * px} fontSize={12 * px} textAnchor="middle" fill="#2f6fed">{fmtLen(Math.hypot(b.x - a.x, b.y - a.y), unit)}</text>
    </g>
  )
}

function ScaleBar({ scale, height, unit = 'm', dark }) {
  const m = niceStep(80 / scale, unit)
  const c = dark ? '#c7cdd6' : '#333'
  return (
    <g transform={`translate(16 ${height - 20})`} pointerEvents="none">
      <line x1={0} x2={m * scale} y1={0} y2={0} stroke={c} strokeWidth="2" />
      <line x1={0} x2={0} y1={-5} y2={5} stroke={c} strokeWidth="2" />
      <line x1={m * scale} x2={m * scale} y1={-5} y2={5} stroke={c} strokeWidth="2" />
      <text x={m * scale + 6} y={4} fontSize="11" fill={c}>{fmtLen(m, unit)}</text>
    </g>
  )
}

function NorthArrow({ angle, x, y }) {
  return (
    <g transform={`translate(${x} ${y}) rotate(${-angle})`} pointerEvents="none">
      <circle r="18" fill="#ffffffd9" stroke="#cbd2dc" />
      <path d="M0 -14 L6 6 L0 2 L-6 6 Z" fill="#e5484d" />
      <text y="-20" textAnchor="middle" fontSize="11" fontWeight="700" fill="#333" transform={`rotate(${angle} 0 -24)`}>N</text>
    </g>
  )
}

// ---------------------------------------------------------------------------
// Static, print-quality plan (for PDF / image export): one floor, fitted, with
// chain dimensions, title, scale bar and north arrow. Rendered to markup.
// ---------------------------------------------------------------------------
const ORDER = ['site', 'lawn', 'path', 'pool', 'garden_bed', 'room', 'footing', 'stair', 'furniture', 'hedge', 'fence', 'shrub', 'tree', 'beam', 'column', 'dimension', 'text']
const STRUCT = ['column', 'beam', 'footing']

function ChainDims({ rooms, b, px, side, unit = 'm' }) {
  const horiz = side === 'top'
  const cuts = [...new Set(rooms.flatMap((r) => (horiz ? [num(r.x), num(r.x) + num(r.w)] : [num(r.y), num(r.y) + num(r.h)])).map((v) => Math.round(v * 100) / 100))].sort((p, q) => p - q)
  if (cuts.length < 2) return null
  const off1 = 0.9, off2 = 1.6
  const at = horiz ? b.y - off1 : b.x - off1
  const at2 = horiz ? b.y - off2 : b.x - off2
  const fs = Math.max(10 * px, 0.22)
  const line = (from, to, pos, key, label) => {
    const mid = (from + to) / 2
    return (
      <g key={key}>
        {horiz
          ? <><line x1={from} x2={to} y1={pos} y2={pos} stroke="#334155" strokeWidth={px} />
              {[from, to].map((v, i) => <line key={i} x1={v - 0.1} x2={v + 0.1} y1={pos + 0.1} y2={pos - 0.1} stroke="#334155" strokeWidth={1.6 * px} />)}
              <text x={mid} y={pos - 4 * px} fontSize={fs} textAnchor="middle" fill="#0f172a">{label}</text></>
          : <><line y1={from} y2={to} x1={pos} x2={pos} stroke="#334155" strokeWidth={px} />
              {[from, to].map((v, i) => <line key={i} y1={v - 0.1} y2={v + 0.1} x1={pos - 0.1} x2={pos + 0.1} stroke="#334155" strokeWidth={1.6 * px} />)}
              <text x={pos - 4 * px} y={mid} fontSize={fs} textAnchor="middle" fill="#0f172a" transform={`rotate(-90 ${pos - 4 * px} ${mid})`}>{label}</text></>}
      </g>
    )
  }
  return (
    <g>
      {cuts.slice(0, -1).map((c, i) => (cuts[i + 1] - c > 0.15 ? line(c, cuts[i + 1], at, i, fmtLen(cuts[i + 1] - c, unit, { suffix: unit === 'ft' })) : null))}
      {line(cuts[0], cuts[cuts.length - 1], at2, 'all', fmtLen(cuts[cuts.length - 1] - cuts[0], unit))}
    </g>
  )
}

export function StaticPlan({ drawing, level = 0, structure = false, width = 1600, height = 1100, title = '', subtitle = '' }) {
  const settings = { ...drawing.settings, show_structure: structure }
  const unit = settings.units || 'm'
  const els = drawing.elements.filter((e) => levelOf(e) === level && !e.hidden)
  const shown = els.filter((e) => structure || !STRUCT.includes(e.type))
  const rooms = els.filter((e) => e.type === 'room')
  const bb = drawingBounds(shown.length ? shown : els)
  const margin = { l: 60, r: 60, t: 90, b: 70 }
  const padM = 2.2 // metres around the drawing for dimensions
  const scale = Math.min((width - margin.l - margin.r) / (bb.w + padM * 2), (height - margin.t - margin.b) / (bb.h + padM * 2))
  const ox = margin.l + (width - margin.l - margin.r - (bb.w + padM * 2) * scale) / 2 - (bb.x - padM) * scale
  const oy = margin.t + (height - margin.t - margin.b - (bb.h + padM * 2) * scale) / 2 - (bb.y - padM) * scale
  const px = 1 / scale
  const segs = wallSegments(els, settings)
  const sorted = shown.filter((e) => e.type !== 'door' && e.type !== 'window').sort((p, q) => ORDER.indexOf(p.type) - ORDER.indexOf(q.type))
  const rb = rooms.length ? drawingBounds(rooms) : null
  const base = sorted.filter((e) => !STRUCT.includes(e.type))
  const struct = sorted.filter((e) => STRUCT.includes(e.type))
  return (
    <svg xmlns="http://www.w3.org/2000/svg" width={width} height={height} viewBox={`0 0 ${width} ${height}`} fontFamily="Helvetica, Arial, sans-serif" textRendering="geometricPrecision">
      <rect width={width} height={height} fill="#ffffff" />
      <defs>
        <pattern id="hatch-lawn" width="0.4" height="0.4" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <rect width="0.4" height="0.4" fill="#dcefcb" />
          <line x1="0" y1="0" x2="0" y2="0.4" stroke="#c4e2aa" strokeWidth="0.08" />
        </pattern>
        <pattern id="water" width="0.6" height="0.3" patternUnits="userSpaceOnUse">
          <rect width="0.6" height="0.3" fill="#b4ddf3" />
          <path d="M0 0.15 Q0.15 0.05 0.3 0.15 T0.6 0.15" stroke="#8fc8ea" strokeWidth="0.03" fill="none" />
        </pattern>
      </defs>
      <g transform={`translate(${ox} ${oy}) scale(${scale})`}>
        <g opacity={structure ? 0.4 : 1}>
          {base.map((el) => <Element key={el.id} el={{ ...el, locked: true }} px={px} settings={settings} />)}
          <Walls segs={segs} elements={els} />
          {els.filter((e) => e.type === 'door' || e.type === 'window').map((el) => <Opening key={el.id} el={{ ...el, locked: true }} px={px} settings={settings} />)}
        </g>
        {struct.map((el) => <Element key={el.id} el={{ ...el, locked: true }} px={px} settings={settings} />)}
        {rooms.map((r) => <RoomLabel key={r.id} r={r} px={px} unit={unit} />)}
        {rb && <ChainDims rooms={rooms} b={rb} px={px} side="top" unit={unit} />}
        {rb && <ChainDims rooms={rooms} b={rb} px={px} side="left" unit={unit} />}
      </g>
      <text x={margin.l} y={44} fontSize="26" fontWeight="700" fill="#0f172a">{title}</text>
      {subtitle && <text x={margin.l} y={70} fontSize="15" fill="#64748b">{subtitle}</text>}
      <ScaleBar scale={scale} height={height - 10} unit={unit} />
      <NorthArrow angle={num(drawing.settings?.north_angle)} x={width - 50} y={60} />
    </svg>
  )
}
