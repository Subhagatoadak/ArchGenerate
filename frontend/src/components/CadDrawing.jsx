// SVG renderer for CAD primitives (lib/cad.js).
//   mode "dark":  AutoCAD model-space look, layer colours on black
//   mode "print": monochrome plot style with real lineweights (for sheets)
//   mode "measure": blue/slate annotation over the normal plan
import { memo } from 'react'
import { ACI_RGB, LAYERS, arcPoints } from '../lib/cad'

const DASH = { HIDDEN: [0.3, 0.15], CENTER: [1.2, 0.25, 0.25, 0.25], PHANTOM: [1.2, 0.25, 0.25, 0.25, 0.25, 0.25], DASHED: [0.5, 0.25] }

function style(p, mode, px, lwScale, color) {
  const layer = LAYERS[p.l] || { aci: 7, lw: 0.18, lt: 'CONTINUOUS' }
  const lt = p.lt || layer.lt
  let stroke, width
  if (mode === 'print') {
    stroke = p.l === 'A-WALL-PATT' ? 'none' : p.l.startsWith('S-') && p.l !== 'S-COLS' ? '#3f3f46' : '#000'
    width = Math.max(layer.lw * lwScale, 0.6 * px)
  } else if (mode === 'measure') {
    stroke = color || '#3b5bdb'
    width = 1.1 * px
  } else {
    stroke = ACI_RGB[layer.aci] || '#fff'
    width = (layer.lw >= 0.35 ? 1.8 : layer.lw >= 0.25 ? 1.25 : 0.9) * px
  }
  const dash = DASH[lt]
  return { stroke, strokeWidth: width, strokeDasharray: dash ? dash.join(' ') : undefined, fill: 'none' }
}

function fillOf(p, mode, color) {
  if (mode === 'print') return p.l === 'S-COLS' ? '#111' : p.l === 'A-SECT' ? '#3f3f46' : '#cfcfd4'
  if (mode === 'measure') return color || '#3b5bdb'
  return p.l === 'S-COLS' ? '#ff3b30' : p.l === 'A-SECT' ? '#6b6b75' : '#3a3a40'
}

export const CadPrims = memo(function CadPrims({ prims, mode = 'dark', px = 0.02, lwScale = 0.1, minTextPx = 0, color, textColor, halo }) {
  return (
    <g pointerEvents="none" fontFamily="'Helvetica Neue', Helvetica, Arial, sans-serif">
      {prims.map((p, i) => {
        if (p.k === 'solid') return <polygon key={i} points={p.pts.map((q) => q.join(',')).join(' ')} fill={fillOf(p, mode, color)} />
        const s = style(p, mode, px, lwScale, color)
        if (p.k === 'line') return <line key={i} x1={p.a[0]} y1={p.a[1]} x2={p.b[0]} y2={p.b[1]} {...s} />
        if (p.k === 'poly') {
          const pts = p.pts.map((q) => q.join(',')).join(' ')
          return p.closed ? <polygon key={i} points={pts} {...s} /> : <polyline key={i} points={pts} {...s} />
        }
        if (p.k === 'circle') return <circle key={i} cx={p.c[0]} cy={p.c[1]} r={p.r} {...s} />
        if (p.k === 'arc') {
          const pts = arcPoints(p, 2)
          return <path key={i} d={`M${pts[0][0]} ${pts[0][1]} A${p.r} ${p.r} 0 ${p.a1 - p.a0 > 180 ? 1 : 0} 1 ${pts[2][0]} ${pts[2][1]}`} {...s} />
        }
        if (p.k === 'text') {
          const fs = Math.max(p.h / 0.72, minTextPx * px)
          const fill = mode === 'print' ? '#000' : mode === 'measure' ? textColor || color || '#1e3a8a' : (ACI_RGB[LAYERS[p.l]?.aci] || '#fff')
          return (
            <text key={i} x={p.p[0]} y={p.p[1]} fontSize={fs} fill={fill} dominantBaseline="central"
              textAnchor={p.align === 'left' ? 'start' : p.align === 'right' ? 'end' : 'middle'}
              transform={p.rot ? `rotate(${p.rot} ${p.p[0]} ${p.p[1]})` : undefined}
              {...(halo ? { stroke: halo, strokeWidth: fs * 0.25, paintOrder: 'stroke', strokeLinejoin: 'round' } : {})}>{p.t}</text>
          )
        }
        return null
      })}
    </g>
  )
})
