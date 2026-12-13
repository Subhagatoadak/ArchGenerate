import { forwardRef, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  CIRCLE_TYPES, FLOOR_COLORS, FURNITURE_KINDS, LINE_TYPES, PATH_COLORS, RECT_TYPES,
  area, bounds, drawingBounds, fmt, levelOf, makeElement, num, openingEnds, openingsOnSegment,
  round, snapOpening, translate, wallSegments,
} from '../lib/drawing'

const RECT_TOOLS = ['room', 'site', 'lawn', 'garden_bed', 'pool', 'path', 'stair']
const LINE_TOOLS = ['wall', 'hedge', 'fence', 'dimension']
const SNAP = 0.1

const Plan2D = forwardRef(function Plan2D(
  { drawing, selected, setSelected, tool, setTool, onBegin, onReplace, onCommit, highlight = [], level },
  ref,
) {
  const svgRef = useRef(null)
  const [size, setSize] = useState({ w: 800, h: 600 })
  const [view, setView] = useState({ scale: 30, ox: 60, oy: 60 })
  const [draft, setDraft] = useState(null)
  const drag = useRef(null)
  const fitted = useRef(false)
  const settings = drawing.settings || {}

  const visible = useMemo(() => drawing.elements.filter((e) => levelOf(e) === level), [drawing.elements, level])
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

  useImperativeHandle(ref, () => ({ fit, svg: () => svgRef.current }), [fit])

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
  const snap = (v) => round(v, SNAP)

  // --------------------------------------------------------------- pointer
  const onWheel = (e) => {
    const r = svgRef.current.getBoundingClientRect()
    const mx = e.clientX - r.left, my = e.clientY - r.top
    const k = Math.exp(-e.deltaY * 0.0015)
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
    svgRef.current.setPointerCapture(e.pointerId)
    const p = toWorld(e)
    const target = e.target.closest('[data-id]')
    const handle = e.target.closest('[data-handle]')

    if (e.button === 1 || tool === 'pan') {
      drag.current = { mode: 'pan', sx: e.clientX, sy: e.clientY, view }
      return
    }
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
        if (e.shiftKey) next = selected.includes(id) ? selected.filter((s) => s !== id) : [...selected, id]
        else if (!selected.includes(id)) next = [id]
        setSelected(next)
        const origs = drawing.elements.filter((x) => next.includes(x.id))
        drag.current = { mode: 'move', start: p, origs, begun: false }
        return
      }
      setSelected([])
      drag.current = { mode: 'pan', sx: e.clientX, sy: e.clientY, view }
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
    } else if (tool === 'text') {
      const text = window.prompt('Label text', 'Label')
      if (text) el = makeElement('text', { x: sp.x, y: sp.y, text }, drawing)
    } else if (tool.startsWith('furniture:')) {
      const kind = tool.split(':')[1]
      const k = FURNITURE_KINDS[kind]
      el = makeElement('furniture', { kind, x: snap(sp.x - k.w / 2), y: snap(sp.y - k.h / 2) }, drawing)
    }
    if (el) {
      onCommit({ ...drawing, elements: [...drawing.elements, el] })
      setSelected([el.id])
    }
  }

  const onPointerMove = (e) => {
    const d = drag.current
    if (!d) return
    if (d.mode === 'pan') {
      setView({ ...d.view, ox: d.view.ox + e.clientX - d.sx, oy: d.view.oy + e.clientY - d.sy })
      return
    }
    const p = toWorld(e)
    if (d.mode === 'draw') {
      let b = { x: snap(p.x), y: snap(p.y) }
      if (LINE_TOOLS.includes(tool) && !e.altKey) {
        // keep lines orthogonal unless Alt is held
        if (Math.abs(b.x - d.start.x) > Math.abs(b.y - d.start.y)) b.y = d.start.y
        else b.x = d.start.x
      }
      setDraft({ type: tool, a: d.start, b })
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
    if (d?.mode === 'draw' && draft) {
      const { a, b } = draft
      let el = null
      if (RECT_TOOLS.includes(tool)) {
        const w = Math.abs(b.x - a.x), h = Math.abs(b.y - a.y)
        if (w >= 0.3 && h >= 0.3) el = makeElement(tool, { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: round(w, SNAP), h: round(h, SNAP) }, drawing)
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

  return (
    <svg
      ref={svgRef}
      className="plan2d"
      style={{ cursor }}
      onWheel={onWheel}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
    >
      <defs>
        <pattern id="grid-minor" width="1" height="1" patternUnits="userSpaceOnUse">
          <path d="M 1 0 L 0 0 0 1" fill="none" stroke="#e7ebf0" strokeWidth={px} />
        </pattern>
        <pattern id="grid-major" width="5" height="5" patternUnits="userSpaceOnUse">
          <rect width="5" height="5" fill="url(#grid-minor)" />
          <path d="M 5 0 L 0 0 0 5" fill="none" stroke="#d3dae3" strokeWidth={px * 1.2} />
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

        {sorted.map((el) => (
          <Element key={el.id} el={el} px={px} settings={settings} selected={selSet.has(el.id)} />
        ))}

        <Walls segs={segs} elements={visible} />
        {visible.filter((e) => e.type === 'door' || e.type === 'window').map((el) => (
          <Opening key={el.id} el={el} px={px} settings={settings} selected={selSet.has(el.id)} />
        ))}
        {visible.filter((e) => e.type === 'room').map((r) => <RoomLabel key={r.id} r={r} px={px} />)}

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
        {single && tool === 'select' && <Handles el={single} px={px} />}

        {draft && <Draft draft={draft} px={px} />}
      </g>
      <ScaleBar scale={view.scale} height={size.h} />
      <NorthArrow angle={num(settings.north_angle)} x={size.w - 44} y={size.h - 54} />
    </svg>
  )
})

export default Plan2D

// ---------------------------------------------------------------------------
function Element({ el, px, settings, selected }) {
  const common = { 'data-id': el.id, style: { cursor: 'move' } }
  const x = num(el.x), y = num(el.y), w = num(el.w, 1), h = num(el.h, 1)
  switch (el.type) {
    case 'site':
      return (
        <g {...common}>
          <rect x={x} y={y} width={w} height={h} fill="rgba(255,255,255,0.35)" stroke="#a15c2a" strokeWidth={2 * px} strokeDasharray={`${12 * px} ${6 * px} ${2 * px} ${6 * px}`} />
          <text x={x + 0.3} y={y - 0.25} fontSize={Math.max(12 * px, 0.3)} fill="#a15c2a">{el.label || 'Site boundary'} · {fmt(w)}×{fmt(h)} m</text>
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
            transform={`rotate(${deg + flip} ${(x1 + x2) / 2 - nx * 1.6} ${(y1 + y2) / 2 - ny * 1.6})`} fill="#222">{fmt(len)} m</text>
          <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="transparent" strokeWidth={10 * px} />
        </g>
      )
    }
    case 'column':
      return (
        <g {...common}>
          <rect x={x} y={y} width={num(el.w, 0.23)} height={num(el.h, 0.3)} fill="#4b5563" stroke="#111" strokeWidth={px} />
          <line x1={x} y1={y} x2={x + num(el.w, 0.23)} y2={y + num(el.h, 0.3)} stroke="#d1d5db" strokeWidth={px} />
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

function Walls({ segs, elements }) {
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

function Opening({ el, px, settings }) {
  const [[x1, y1], [x2, y2]] = openingEnds(el)
  const w = num(el.width, 0.9)
  const a = (num(el.rotation) * Math.PI) / 180
  const t = num(settings.wall_thickness, 0.2)
  const hit = <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="transparent" strokeWidth={Math.max(t, 12 * px)} />
  if (el.type === 'window') {
    return (
      <g data-id={el.id} style={{ cursor: 'move' }}>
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
    <g data-id={el.id} style={{ cursor: 'move' }}>
      <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="#fff" strokeWidth={t * 0.9} />
      <line x1={x1} y1={y1} x2={lx} y2={ly} stroke="#8a5a2b" strokeWidth={Math.max(2 * px, 0.05)} />
      <path d={`M ${lx} ${ly} A ${w} ${w} 0 0 ${left ? 1 : 0} ${x2} ${y2}`} fill="none" stroke="#8a5a2b" strokeWidth={px} strokeDasharray={`${4 * px} ${3 * px}`} />
      {hit}
    </g>
  )
}

function RoomLabel({ r, px }) {
  const w = num(r.w), h = num(r.h)
  const fs = Math.min(Math.max(Math.min(w, h) * 0.12, 11 * px), 0.6)
  return (
    <g pointerEvents="none">
      <text x={num(r.x) + w / 2} y={num(r.y) + h / 2} fontSize={fs} textAnchor="middle" fill="#30343b" fontWeight="600">{r.name}</text>
      <text x={num(r.x) + w / 2} y={num(r.y) + h / 2 + fs * 1.2} fontSize={fs * 0.75} textAnchor="middle" fill="#6b717c">{fmt(area(r))} m² · {fmt(w)}×{fmt(h)}</text>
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

function Draft({ draft, px }) {
  const { a, b, type } = draft
  if (RECT_TOOLS.includes(type)) {
    const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y), w = Math.abs(b.x - a.x), h = Math.abs(b.y - a.y)
    return (
      <g pointerEvents="none">
        <rect x={x} y={y} width={w} height={h} fill="rgba(47,111,237,0.12)" stroke="#2f6fed" strokeWidth={1.5 * px} />
        <text x={x + w / 2} y={y - 6 * px} fontSize={12 * px} textAnchor="middle" fill="#2f6fed">{fmt(w)} × {fmt(h)} m ({fmt(w * h)} m²)</text>
      </g>
    )
  }
  return (
    <g pointerEvents="none">
      <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="#2f6fed" strokeWidth={Math.max(0.2, 2 * px)} opacity="0.6" />
      <text x={(a.x + b.x) / 2} y={(a.y + b.y) / 2 - 6 * px} fontSize={12 * px} textAnchor="middle" fill="#2f6fed">{fmt(Math.hypot(b.x - a.x, b.y - a.y))} m</text>
    </g>
  )
}

function ScaleBar({ scale, height }) {
  const nice = [0.5, 1, 2, 5, 10, 20, 50]
  const m = nice.find((n) => n * scale >= 80) || 50
  return (
    <g transform={`translate(16 ${height - 20})`} pointerEvents="none">
      <line x1={0} x2={m * scale} y1={0} y2={0} stroke="#333" strokeWidth="2" />
      <line x1={0} x2={0} y1={-5} y2={5} stroke="#333" strokeWidth="2" />
      <line x1={m * scale} x2={m * scale} y1={-5} y2={5} stroke="#333" strokeWidth="2" />
      <text x={m * scale + 6} y={4} fontSize="11" fill="#333">{m} m</text>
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
