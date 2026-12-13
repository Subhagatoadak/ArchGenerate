import { useMemo } from 'react'
import { drawingBounds, levelOf, num, wallSegments } from '../lib/drawing'

/** Tiny ground-floor thumbnail used on option cards. */
export default function MiniPlan({ drawing, height = 120 }) {
  const { els, segs, b } = useMemo(() => {
    const els = drawing.elements.filter((e) => levelOf(e) === 0 && !e.hidden && !['column', 'beam', 'footing', 'dimension', 'text'].includes(e.type))
    return { els, segs: wallSegments(els, drawing.settings), b: drawingBounds(els) }
  }, [drawing])
  if (!els.length) return <div className="mini-empty" style={{ height }}>No plan</div>
  const pad = Math.max(b.w, b.h) * 0.06
  return (
    <svg className="mini-plan" viewBox={`${b.x - pad} ${b.y - pad} ${b.w + pad * 2} ${b.h + pad * 2}`} style={{ height }} preserveAspectRatio="xMidYMid meet">
      {els.map((e) => {
        const x = num(e.x), y = num(e.y), w = num(e.w, 1), h = num(e.h, 1)
        switch (e.type) {
          case 'site': return <rect key={e.id} x={x} y={y} width={w} height={h} fill="none" stroke="#c2410c" strokeWidth={b.w / 250} strokeDasharray={`${b.w / 60} ${b.w / 120}`} />
          case 'lawn': return <rect key={e.id} x={x} y={y} width={w} height={h} fill="#d9efc6" />
          case 'path': return <rect key={e.id} x={x} y={y} width={w} height={h} fill="#e5e0d6" />
          case 'pool': return <rect key={e.id} x={x} y={y} width={w} height={h} fill="#9fd3ef" rx={0.2} />
          case 'garden_bed': return <rect key={e.id} x={x} y={y} width={w} height={h} fill="#b08a63" />
          case 'room': return <rect key={e.id} x={x} y={y} width={w} height={h} fill={e.color || '#f3efe6'} />
          case 'furniture': return <rect key={e.id} x={x} y={y} width={w} height={h} fill="#cbd5e1" />
          case 'tree': case 'shrub': return <circle key={e.id} cx={x} cy={y} r={num(e.radius, 1)} fill={e.type === 'tree' ? '#6aa84f' : '#93c47d'} opacity="0.9" />
          case 'hedge': return <line key={e.id} x1={num(e.x1)} y1={num(e.y1)} x2={num(e.x2)} y2={num(e.y2)} stroke="#4f8a3c" strokeWidth={num(e.thickness, 0.6)} />
          default: return null
        }
      })}
      {segs.map((s, i) => <line key={i} x1={s.a[0]} y1={s.a[1]} x2={s.b[0]} y2={s.b[1]} stroke="#1e293b" strokeWidth={Math.max(s.thickness, b.w / 180)} strokeLinecap="square" />)}
    </svg>
  )
}
