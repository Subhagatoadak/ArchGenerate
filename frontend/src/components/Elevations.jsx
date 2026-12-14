// Elevations & sections view: four facades and two sections generated live from the plan.
import { useEffect, useMemo, useRef, useState } from 'react'
import { Download, Maximize2, Scissors } from 'lucide-react'
import { primBounds } from '../lib/cad'
import { SIDES, VIEWS, defaultCut, elevationPrims, sectionPrims } from '../lib/elevations'
import { drawingBounds, levelOf, num } from '../lib/drawing'
import { fmtLen } from '../lib/units'
import { CadPrims } from './CadDrawing'

export const ELEV_TABS = [['all', 'All'], ...SIDES.map((s) => [s, VIEWS[s].label.replace(' elevation', '')]), ['A', 'Section A-A'], ['B', 'Section B-B']]

export function viewPrims(drawing, key, cuts = {}) {
  if (key === 'A') return sectionPrims(drawing, { axis: 'h', at: cuts.h })
  if (key === 'B') return sectionPrims(drawing, { axis: 'v', at: cuts.v })
  return elevationPrims(drawing, key)
}

function useWidth(ref) {
  const [w, setW] = useState(800)
  useEffect(() => {
    if (!ref.current) return undefined
    const ro = new ResizeObserver(([e]) => setW(e.contentRect.width || 800))
    ro.observe(ref.current)
    return () => ro.disconnect()
  }, [ref])
  return w
}

function Sheet({ prims, dark, zoomable, onOpen, title }) {
  const ref = useRef()
  const width = useWidth(ref)
  const b = useMemo(() => primBounds(prims), [prims])
  const pad = Math.max(b.w, b.h) * 0.05 + 0.5
  const base = { x: b.x - pad, y: b.y - pad, w: b.w + pad * 2, h: b.h + pad * 2 }
  const [vb, setVb] = useState(null)
  useEffect(() => setVb(null), [prims])
  const v = vb || base
  const px = v.w / Math.max(200, width)
  const drag = useRef(null)
  const onWheel = (e) => {
    if (!zoomable) return
    const r = ref.current.getBoundingClientRect()
    const fx = (e.clientX - r.left) / r.width, fy = (e.clientY - r.top) / r.height
    const k = Math.exp(e.deltaY * 0.0015)
    const w = Math.min(base.w * 4, Math.max(2, v.w * k)), h = (w * v.h) / v.w
    setVb({ x: v.x + (v.w - w) * fx, y: v.y + (v.h - h) * fy, w, h })
  }
  return (
    <div className={`elev-sheet ${dark ? 'dark' : ''} ${zoomable ? 'zoomable' : ''}`} ref={ref} onClick={onOpen} title={onOpen ? `Open ${title}` : undefined}>
      {prims.length ? (
        <svg viewBox={`${v.x} ${v.y} ${v.w} ${v.h}`} preserveAspectRatio="xMidYMid meet" onWheel={onWheel}
          onPointerDown={(e) => { if (zoomable) { drag.current = { x: e.clientX, y: e.clientY, v }; e.currentTarget.setPointerCapture(e.pointerId) } }}
          onPointerMove={(e) => {
            if (!drag.current) return
            const r = ref.current.getBoundingClientRect(), d = drag.current
            const s = Math.max(d.v.w / r.width, d.v.h / r.height)
            setVb({ ...d.v, x: d.v.x - (e.clientX - d.x) * s, y: d.v.y - (e.clientY - d.y) * s })
          }}
          onPointerUp={() => { drag.current = null }} onDoubleClick={() => setVb(null)}>
          <CadPrims prims={prims} mode={dark ? 'dark' : 'print'} px={px} lwScale={px * 3.2} minTextPx={zoomable ? 10 : 7} />
        </svg>
      ) : <div className="elev-empty">Draw some rooms or walls to see this view.</div>}
      {title && <span className="elev-title">{title}</span>}
    </div>
  )
}

/** Small key plan with a draggable cut line. */
function KeyPlan({ drawing, axis, at, onCut }) {
  const ref = useRef()
  const els = drawing.elements.filter((e) => !e.hidden && e.type === 'room' && levelOf(e) === 0)
  if (!els.length) return null
  const b = drawingBounds(els)
  const pad = 1.5
  const toPlan = (e) => {
    const svg = ref.current, pt = svg.createSVGPoint()
    pt.x = e.clientX; pt.y = e.clientY
    const p = pt.matrixTransform(svg.getScreenCTM().inverse())
    onCut(Math.round((axis === 'h' ? p.y : p.x) * 20) / 20)
  }
  const sw = Math.max(b.w, b.h) / 90
  return (
    <svg ref={ref} className="key-plan" viewBox={`${b.x - pad} ${b.y - pad} ${b.w + pad * 2} ${b.h + pad * 2}`}
      onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); toPlan(e) }} onPointerMove={(e) => e.buttons && toPlan(e)}>
      {els.map((r) => <rect key={r.id} x={num(r.x)} y={num(r.y)} width={num(r.w)} height={num(r.h)} fill="#eef1f6" stroke="#64748b" strokeWidth={sw} />)}
      {axis === 'h'
        ? <g stroke="#e11d48" strokeWidth={sw * 1.6}><line x1={b.x - pad * 0.8} x2={b.x + b.w + pad * 0.8} y1={at} y2={at} strokeDasharray={`${sw * 6} ${sw * 3}`} />
          <path d={`M${b.x - pad * 0.6} ${at} v${-pad * 0.5} M${b.x + b.w + pad * 0.6} ${at} v${-pad * 0.5}`} /></g>
        : <g stroke="#e11d48" strokeWidth={sw * 1.6}><line y1={b.y - pad * 0.8} y2={b.y + b.h + pad * 0.8} x1={at} x2={at} strokeDasharray={`${sw * 6} ${sw * 3}`} />
          <path d={`M${at} ${b.y - pad * 0.6} h${pad * 0.5} M${at} ${b.y + b.h + pad * 0.6} h${pad * 0.5}`} /></g>}
    </svg>
  )
}

export default function Elevations({ drawing, dark, tab, setTab, cuts, setCuts, onExportSvg }) {
  const unit = drawing.settings?.units || 'm'
  const h = cuts.h ?? defaultCut(drawing, 'h'), v = cuts.v ?? defaultCut(drawing, 'v')
  const all = useMemo(() => (tab === 'all' ? ELEV_TABS.slice(1).map(([k, label]) => [k, label, viewPrims(drawing, k, { h, v })]) : null), [drawing, tab, h, v])
  const one = useMemo(() => (tab !== 'all' ? viewPrims(drawing, tab, { h, v }) : null), [drawing, tab, h, v])
  const section = tab === 'A' || tab === 'B'
  const axis = tab === 'A' ? 'h' : 'v'
  return (
    <div className={`elev-view ${dark ? 'dark' : ''}`} data-testid="elevations">
      <div className="elev-bar">
        <div className="seg">
          {ELEV_TABS.map(([k, label]) => <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{label}</button>)}
        </div>
        <span className="grow" />
        {section && (
          <label className="cut-ctl"><Scissors size={14} /> Cut at {fmtLen(axis === 'h' ? h : v, unit)}
            <button className="link" onClick={() => setCuts({})}>reset</button></label>
        )}
        {tab !== 'all' && <button onClick={() => onExportSvg?.(tab)} title="Download this view as SVG"><Download size={14} /> SVG</button>}
      </div>
      {all ? (
        <div className="elev-grid">
          {all.map(([k, label, prims]) => <Sheet key={k} prims={prims} dark={dark} title={label} onOpen={() => setTab(k)} />)}
        </div>
      ) : (
        <div className="elev-one">
          <Sheet prims={one} dark={dark} zoomable />
          {section && (
            <div className="key-card">
              <b>Key plan</b><small>Click or drag to move the cut</small>
              <KeyPlan drawing={drawing} axis={axis} at={axis === 'h' ? h : v} onCut={(x) => setCuts({ ...cuts, [axis]: x })} />
            </div>
          )}
          <span className="elev-hint"><Maximize2 size={12} /> Scroll to zoom, drag to pan, double-click to reset</span>
        </div>
      )}
    </div>
  )
}
