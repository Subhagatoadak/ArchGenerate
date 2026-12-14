// CAD geometry: turns a drawing into layered drafting primitives (lines, arcs, circles,
// text, solids) the way AutoCAD would hold them. The same primitives feed the on-screen
// CAD view, the vector construction sheets in the PDF and the DXF export.
//
// Coordinates are plan metres (x → right, y → down). Arcs sweep from a0 to a1 (degrees,
// increasing in plan coordinates). Text rotation is in plan degrees (clockwise on screen).
import {
  drawingBounds, levelOf, num, openingEnds, openingsOnSegment, wallSegments,
} from './drawing'
import { fmtArea, fmtLen } from './units'

// AutoCAD Color Index, lineweight (mm), linetype, description
export const LAYERS = {
  'A-WALL': { aci: 7, lw: 0.5, lt: 'CONTINUOUS', desc: 'Walls' },
  'A-WALL-PATT': { aci: 8, lw: 0.09, lt: 'CONTINUOUS', desc: 'Wall fill (poché)' },
  'A-DOOR': { aci: 2, lw: 0.25, lt: 'CONTINUOUS', desc: 'Doors and swings' },
  'A-GLAZ': { aci: 4, lw: 0.25, lt: 'CONTINUOUS', desc: 'Windows / glazing' },
  'A-FLOR-STRS': { aci: 6, lw: 0.25, lt: 'CONTINUOUS', desc: 'Stairs' },
  'A-FURN': { aci: 8, lw: 0.13, lt: 'CONTINUOUS', desc: 'Furniture and fixtures' },
  'A-AREA-IDEN': { aci: 7, lw: 0.18, lt: 'CONTINUOUS', desc: 'Room names and areas' },
  'A-ANNO-TEXT': { aci: 7, lw: 0.18, lt: 'CONTINUOUS', desc: 'Notes and labels' },
  'A-ANNO-DIMS': { aci: 3, lw: 0.13, lt: 'CONTINUOUS', desc: 'Dimensions' },
  'A-SITE': { aci: 1, lw: 0.35, lt: 'PHANTOM', desc: 'Site boundary' },
  'L-PLNT': { aci: 3, lw: 0.18, lt: 'CONTINUOUS', desc: 'Trees, shrubs and hedges' },
  'L-SITE': { aci: 8, lw: 0.13, lt: 'CONTINUOUS', desc: 'Lawns, paths, pools, fences' },
  'S-GRID': { aci: 8, lw: 0.13, lt: 'CENTER', desc: 'Structural grid' },
  'S-COLS': { aci: 1, lw: 0.35, lt: 'CONTINUOUS', desc: 'Columns' },
  'S-BEAM': { aci: 6, lw: 0.25, lt: 'HIDDEN', desc: 'Beams (above)' },
  'S-FNDN': { aci: 5, lw: 0.25, lt: 'HIDDEN', desc: 'Footings (below)' },
  'A-ELEV': { aci: 7, lw: 0.25, lt: 'CONTINUOUS', desc: 'Elevation lines' },
  'A-ELEV-OTLN': { aci: 7, lw: 0.5, lt: 'CONTINUOUS', desc: 'Elevation outline' },
  'A-ELEV-GRND': { aci: 7, lw: 0.7, lt: 'CONTINUOUS', desc: 'Ground line' },
  'A-ELEV-GRND-PATT': { aci: 8, lw: 0.09, lt: 'CONTINUOUS', desc: 'Ground hatch' },
  'A-ROOF': { aci: 30, lw: 0.35, lt: 'CONTINUOUS', desc: 'Roof' },
  'A-SECT': { aci: 8, lw: 0.09, lt: 'CONTINUOUS', desc: 'Section poche' },
  'A-SECT-OTLN': { aci: 7, lw: 0.7, lt: 'CONTINUOUS', desc: 'Cut lines (section)' },
}

export const ACI_RGB = {
  1: '#ff3b30', 2: '#ffd60a', 3: '#30d158', 4: '#40c8e0', 5: '#4c7dff', 6: '#e35bff', 7: '#ffffff', 8: '#8e8e93', 9: '#c0c0c0', 30: '#ff7f00',
}

const STRUCT = ['column', 'beam', 'footing']
const LANDSCAPE = ['tree', 'shrub', 'lawn', 'garden_bed', 'hedge', 'pool', 'path', 'fence']
const R2D = 180 / Math.PI
const r2 = (v) => Math.round(v * 1e4) / 1e4

// ---------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------
function rectPts(x, y, w, h, rotDeg = 0) {
  const pts = [[x, y], [x + w, y], [x + w, y + h], [x, y + h]]
  return rotDeg ? rotatePts(pts, rotDeg, x + w / 2, y + h / 2) : pts
}
function rotatePts(pts, deg, cx, cy) {
  const a = deg / R2D, c = Math.cos(a), s = Math.sin(a)
  return pts.map(([px, py]) => [cx + (px - cx) * c - (py - cy) * s, cy + (px - cx) * s + (py - cy) * c])
}
function circlePts(cx, cy, rx, ry, n = 24) {
  return Array.from({ length: n }, (_, i) => [cx + Math.cos((i / n) * 2 * Math.PI) * rx, cy + Math.sin((i / n) * 2 * Math.PI) * ry])
}

export function makeOut() {
  const out = []
  const P = {
    out,
    line: (l, a, b, lt) => { if (Math.hypot(b[0] - a[0], b[1] - a[1]) > 1e-4) out.push({ k: 'line', l, a, b, ...(lt ? { lt } : {}) }) },
    poly: (l, pts, closed = true, lt) => out.push({ k: 'poly', l, pts, closed, ...(lt ? { lt } : {}) }),
    circle: (l, c, r) => out.push({ k: 'circle', l, c, r }),
    arc: (l, c, r, a0, a1) => out.push({ k: 'arc', l, c, r, a0, a1 }),
    text: (l, p, h, t, align = 'center', rot = 0) => { if (t !== undefined && t !== null && `${t}`.trim()) out.push({ k: 'text', l, p, h, t: `${t}`, align, rot }) },
    solid: (l, pts) => out.push({ k: 'solid', l, pts }),
  }
  return P
}

// ---------------------------------------------------------------------------
// walls: pieces between openings → rectangles → union outline (clean corners)
// ---------------------------------------------------------------------------
export function wallPieces(els, settings) {
  const segs = wallSegments(els, settings)
  const rects = [], quads = []
  for (const s of segs) {
    const len = Math.hypot(s.b[0] - s.a[0], s.b[1] - s.a[1])
    if (len < 1e-3) continue
    const ux = (s.b[0] - s.a[0]) / len, uy = (s.b[1] - s.a[1]) / len
    const t = s.thickness, half = t / 2
    const ops = openingsOnSegment(s, els)
    const pieces = []
    let cur = 0, openStart = false
    for (const o of ops) {
      if (o.t0 > cur + 1e-3) pieces.push({ t0: cur, t1: o.t0, extA: !openStart, extB: false })
      cur = Math.max(cur, o.t1)
      openStart = true
    }
    if (cur < len - 1e-3) pieces.push({ t0: cur, t1: len, extA: !openStart, extB: true })
    else if (pieces.length) pieces[pieces.length - 1].extB = pieces[pieces.length - 1].t1 >= len - 1e-3
    for (const p of pieces) {
      const t0 = p.t0 - (p.extA ? half : 0), t1 = p.t1 + (p.extB ? half : 0)
      const A = [s.a[0] + ux * t0, s.a[1] + uy * t0], B = [s.a[0] + ux * t1, s.a[1] + uy * t1]
      const ortho = Math.abs(ux) < 1e-6 || Math.abs(uy) < 1e-6
      if (ortho) {
        rects.push({
          x0: Math.min(A[0], B[0]) - (Math.abs(uy) > 0.5 ? half : 0),
          x1: Math.max(A[0], B[0]) + (Math.abs(uy) > 0.5 ? half : 0),
          y0: Math.min(A[1], B[1]) - (Math.abs(ux) > 0.5 ? half : 0),
          y1: Math.max(A[1], B[1]) + (Math.abs(ux) > 0.5 ? half : 0),
        })
      } else {
        const nx = -uy * half, ny = ux * half
        quads.push([[A[0] + nx, A[1] + ny], [B[0] + nx, B[1] + ny], [B[0] - nx, B[1] - ny], [A[0] - nx, A[1] - ny]])
      }
    }
  }
  return { rects, quads, segs }
}

/** Outline of a union of axis-aligned rectangles as merged line segments. */
export function unionOutline(rects, eps = 1e-4) {
  const covered = (x, y) => rects.some((r) => x > r.x0 + eps * 0.1 && x < r.x1 - eps * 0.1 && y > r.y0 + eps * 0.1 && y < r.y1 - eps * 0.1)
  const H = new Map(), V = new Map() // key line -> intervals
  const push = (map, line, a, b) => {
    const k = r2(line)
    if (!map.has(k)) map.set(k, [])
    map.get(k).push([a, b])
  }
  for (const r of rects) {
    const xs = [...new Set([r.x0, r.x1, ...rects.flatMap((o) => [o.x0, o.x1]).filter((v) => v > r.x0 && v < r.x1)])].sort((a, b) => a - b)
    const ys = [...new Set([r.y0, r.y1, ...rects.flatMap((o) => [o.y0, o.y1]).filter((v) => v > r.y0 && v < r.y1)])].sort((a, b) => a - b)
    for (let i = 0; i < xs.length - 1; i++) {
      const m = (xs[i] + xs[i + 1]) / 2
      if (!covered(m, r.y0 - eps * 10)) push(H, r.y0, xs[i], xs[i + 1])
      if (!covered(m, r.y1 + eps * 10)) push(H, r.y1, xs[i], xs[i + 1])
    }
    for (let i = 0; i < ys.length - 1; i++) {
      const m = (ys[i] + ys[i + 1]) / 2
      if (!covered(r.x0 - eps * 10, m)) push(V, r.x0, ys[i], ys[i + 1])
      if (!covered(r.x1 + eps * 10, m)) push(V, r.x1, ys[i], ys[i + 1])
    }
  }
  const merge = (iv) => {
    iv.sort((p, q) => p[0] - q[0])
    const res = []
    for (const [a, b] of iv) {
      const last = res[res.length - 1]
      if (last && a <= last[1] + eps) last[1] = Math.max(last[1], b)
      else res.push([a, b])
    }
    return res
  }
  const lines = []
  for (const [y, iv] of H) for (const [a, b] of merge(iv)) lines.push([[a, y], [b, y]])
  for (const [x, iv] of V) for (const [a, b] of merge(iv)) lines.push([[x, a], [x, b]])
  return lines
}

// ---------------------------------------------------------------------------
// dimensions
// ---------------------------------------------------------------------------
export function dimLine(P, a, b, off, unit, { h = 0.18, ext = true, label, suffix } = {}) {
  // a, b: measured points. off: signed perpendicular offset of the dimension line.
  const len = Math.hypot(b[0] - a[0], b[1] - a[1])
  if (len < 0.05) return
  const ux = (b[0] - a[0]) / len, uy = (b[1] - a[1]) / len
  const nx = -uy, ny = ux
  const A = [a[0] + nx * off, a[1] + ny * off], B = [b[0] + nx * off, b[1] + ny * off]
  const L = 'A-ANNO-DIMS'
  P.line(L, A, B)
  const tk = h * 0.7
  for (const Q of [A, B]) {
    P.line(L, [Q[0] - (ux + nx) * tk * 0.5, Q[1] - (uy + ny) * tk * 0.5], [Q[0] + (ux + nx) * tk * 0.5, Q[1] + (uy + ny) * tk * 0.5])
    // dimension line runs a touch past the ticks
  }
  if (ext) {
    const sgn = Math.sign(off) || 1, gap = 0.08
    for (const [o, Q] of [[a, A], [b, B]]) P.line(L, [o[0] + nx * gap * sgn, o[1] + ny * gap * sgn], [Q[0] + nx * 0.12 * sgn, Q[1] + ny * 0.12 * sgn])
  }
  let deg = Math.atan2(uy, ux) * R2D
  if (deg > 90.01 || deg < -89.99) deg += 180
  if (deg > 180) deg -= 360
  const side = Math.sign(off) || -1
  const tOff = h * 0.75 * side
  const M = [(A[0] + B[0]) / 2 + nx * tOff, (A[1] + B[1]) / 2 + ny * tOff]
  P.text(L, M, h, label ?? fmtLen(len, unit, { suffix: suffix ?? (unit === 'ft' || unit === 'in') }), 'center', deg)
}

function chainDims(P, rooms, unit, structureBox) {
  if (!rooms.length) return
  const b = drawingBounds(rooms)
  const sides = [
    { horiz: true, line: b.y, dir: -1 },
    { horiz: false, line: b.x, dir: -1 },
    { horiz: true, line: b.y + b.h, dir: 1 },
    { horiz: false, line: b.x + b.w, dir: 1 },
  ]
  const off1 = 1.0, off2 = 1.6
  for (const s of sides.slice(0, structureBox ? 4 : 2)) {
    const cuts = [...new Set(rooms.flatMap((r) => (s.horiz ? [num(r.x), num(r.x) + num(r.w)] : [num(r.y), num(r.y) + num(r.h)])).map((v) => Math.round(v * 1000) / 1000))].sort((p, q) => p - q)
    if (cuts.length < 2) continue
    const pt = (v) => (s.horiz ? [v, s.line] : [s.line, v])
    // dimension lines point "outwards": for horizontal top side, normal of (+x) is (0,1) → use negative offset
    const sign = s.horiz ? (s.dir < 0 ? -1 : 1) : (s.dir < 0 ? 1 : -1)
    for (let i = 0; i < cuts.length - 1; i++) {
      if (cuts[i + 1] - cuts[i] > 0.12) dimLine(P, pt(cuts[i]), pt(cuts[i + 1]), sign * off1, unit)
    }
    if (cuts.length > 2) dimLine(P, pt(cuts[0]), pt(cuts[cuts.length - 1]), sign * off2, unit)
  }
}

// ---------------------------------------------------------------------------
// element symbols
// ---------------------------------------------------------------------------
function furniture(P, el) {
  const x = num(el.x), y = num(el.y), w = num(el.w, 1), h = num(el.h, 1)
  const rot = num(el.rotation)
  const T = (pts) => (rot ? rotatePts(pts, rot, x + w / 2, y + h / 2) : pts)
  const L = 'A-FURN'
  const box = (bx, by, bw, bh) => P.poly(L, T(rectPts(bx, by, bw, bh)))
  const kind = el.kind || 'table'
  if (kind === 'plant_pot') { P.circle('L-PLNT', [x + w / 2, y + h / 2], Math.min(w, h) / 2); return }
  if (kind === 'floor_lamp') { P.circle(L, [x + w / 2, y + h / 2], Math.min(w, h) / 2); P.circle(L, [x + w / 2, y + h / 2], 0.04); return }
  if (kind === 'rug') { P.poly(L, T(rectPts(x, y, w, h)), true, 'HIDDEN'); return }
  box(x, y, w, h)
  if (kind === 'bed') {
    box(x + 0.1, y + 0.1, w / 2 - 0.15, 0.35); box(x + w / 2 + 0.05, y + 0.1, w / 2 - 0.15, 0.35)
    const s = T([[x, y + 0.6], [x + w, y + 0.6]]); P.line(L, s[0], s[1])
  } else if (kind === 'sofa' || kind === 'armchair') {
    const arm = kind === 'sofa' ? 0.2 : 0.15
    box(x, y, w, h * 0.28); box(x, y, arm, h); box(x + w - arm, y, arm, h)
  } else if (kind === 'toilet') {
    box(x + w * 0.1, y, w * 0.8, h * 0.25)
    P.poly(L, T(circlePts(x + w / 2, y + h * 0.62, w * 0.38, h * 0.32)))
  } else if (kind === 'sink' || kind === 'bathtub' || kind === 'washing_machine') {
    P.poly(L, T(circlePts(x + w / 2, y + h / 2, w / 2 - 0.07, h / 2 - 0.07, 28)))
  } else if (kind === 'stove') {
    for (const fx of [0.27, 0.73]) for (const fy of [0.27, 0.73]) P.circle(L, T([[x + w * fx, y + h * fy]])[0], Math.min(w, h) * 0.15)
  } else if (kind === 'shower') {
    const d = T([[x, y], [x + w, y + h], [x + w, y], [x, y + h]]); P.line(L, d[0], d[1]); P.line(L, d[2], d[3])
  } else if (kind === 'table' || kind === 'kitchen_island') {
    if (kind === 'table') for (const [cx, cy] of [[0.25, -0.28], [0.75, -0.28], [0.25, 1], [0.75, 1]]) {
      const c = T([[x + w * cx, cy < 0 ? y + cy : y + h + 0.28]])[0]
      P.circle(L, c, 0.2)
    }
  } else if (kind === 'car') {
    box(x + 0.25, y + h * 0.3, w - 0.5, h * 0.4)
  } else if (kind === 'wardrobe' || kind === 'bookshelf' || kind === 'kitchen_counter' || kind === 'dresser') {
    const d = T([[x, y], [x + w, y + h]]); P.line(L, d[0], d[1])
  }
}

function stair(P, el) {
  const x = num(el.x), y = num(el.y), w = num(el.w, 1), h = num(el.h, 1)
  const rot = num(el.rotation)
  const T = (pts) => (rot ? rotatePts(pts, rot, x + w / 2, y + h / 2) : pts)
  const L = 'A-FLOR-STRS'
  const steps = Math.max(2, num(el.steps, 16))
  P.poly(L, T(rectPts(x, y, w, h)))
  const vertical = h >= w
  for (let i = 1; i < steps; i++) {
    const t = i / steps
    const s = vertical ? T([[x, y + h * t], [x + w, y + h * t]]) : T([[x + w * t, y], [x + w * t, y + h]])
    P.line(L, s[0], s[1])
  }
  const a = vertical ? T([[x + w / 2, y + h - 0.2], [x + w / 2, y + 0.3]]) : T([[x + 0.2, y + h / 2], [x + w - 0.3, y + h / 2]])
  P.line(L, a[0], a[1])
  const head = vertical
    ? T([[x + w / 2 - 0.15, y + 0.5], [x + w / 2, y + 0.3], [x + w / 2 + 0.15, y + 0.5]])
    : T([[x + w - 0.5, y + h / 2 - 0.15], [x + w - 0.3, y + h / 2], [x + w - 0.5, y + h / 2 + 0.15]])
  P.poly(L, head, false)
  P.text(L, T([[x + w / 2 + (vertical ? 0.18 : 0), y + h / 2 + (vertical ? 0 : -0.18)]])[0], 0.15, 'UP', 'center', vertical ? -90 : 0)
}

function opening(P, el, thickness) {
  const [[x1, y1], [x2, y2]] = openingEnds(el)
  const w = num(el.width, 0.9)
  const a = num(el.rotation) / R2D
  const ux = Math.cos(a), uy = Math.sin(a)
  const nx = -uy, ny = ux
  const t = thickness / 2
  if (el.type === 'window') {
    const L = 'A-GLAZ'
    for (const o of [-t, t, -0.03, 0.03]) P.line(L, [x1 + nx * o, y1 + ny * o], [x2 + nx * o, y2 + ny * o])
    return
  }
  const L = 'A-DOOR'
  const left = el.swing !== 'right'
  const sx = left ? Math.sin(a) : -Math.sin(a), sy = left ? -Math.cos(a) : Math.cos(a)
  const leaf = [x1 + sx * w, y1 + sy * w]
  P.poly(L, [[x1, y1], leaf, [leaf[0] + ux * 0.04, leaf[1] + uy * 0.04], [x1 + ux * 0.04, y1 + uy * 0.04]])
  const aLeaf = Math.atan2(sy, sx) * R2D, aEnd = Math.atan2(y2 - y1, x2 - x1) * R2D
  const d = (aEnd - aLeaf + 360) % 360
  if (Math.abs(d - 90) < 1) P.arc(L, [x1, y1], w, aLeaf, aLeaf + 90)
  else P.arc(L, [x1, y1], w, aEnd, aEnd + 90)
}

function grid(P, columns, bbox) {
  if (columns.length < 2) return null
  const cx = (c) => num(c.x) + num(c.w, 0.23) / 2, cy = (c) => num(c.y) + num(c.h, 0.3) / 2
  const uniq = (vals) => {
    const s = [...vals].sort((a, b) => a - b), out = []
    for (const v of s) if (!out.length || v - out[out.length - 1] > 0.15) out.push(v)
    return out
  }
  const xs = uniq(columns.map(cx)), ys = uniq(columns.map(cy))
  const ext = 2.6, r = 0.32, L = 'S-GRID'
  const top = bbox.y - ext, bottom = bbox.y + bbox.h + 1.2, left = bbox.x - ext, right = bbox.x + bbox.w + 1.2
  // stagger bubbles of grid lines that are too close to sit side by side
  const stagger = (vals) => {
    const out = []
    vals.forEach((v, i) => out.push(i && v - vals[i - 1] < 2.2 * r && !out[i - 1] ? 1 : 0))
    return out
  }
  const sx = stagger(xs), sy = stagger(ys)
  xs.forEach((x, i) => {
    const by = top - sx[i] * 2.4 * r
    P.line(L, [x, by + r], [x, bottom], 'CENTER')
    P.circle(L, [x, by], r)
    P.text(L, [x, by], 0.26, String(i + 1))
  })
  ys.forEach((y, i) => {
    const bx = left - sy[i] * 2.4 * r
    P.line(L, [bx + r, y], [right, y], 'CENTER')
    P.circle(L, [bx, y], r)
    P.text(L, [bx, y], 0.26, String.fromCharCode(65 + (i % 26)) + (i >= 26 ? Math.floor(i / 26) : ''))
  })
  return { xs, ys }
}

// ---------------------------------------------------------------------------
// main
// ---------------------------------------------------------------------------
/**
 * Primitives for one floor.
 * opts: { unit, structure (bool), dims (bool), furniture (bool), landscape (bool), grid (bool) }
 */
export function cadPrimitives(drawing, level = 0, opts = {}) {
  const settings = drawing.settings || {}
  const unit = opts.unit || settings.units || 'm'
  const structure = opts.structure ?? !!settings.show_structure
  const P = makeOut()
  const els = drawing.elements.filter((e) => levelOf(e) === level && !e.hidden)
  const rooms = els.filter((e) => e.type === 'room')

  // landscape & site under everything
  for (const el of els) {
    const x = num(el.x), y = num(el.y), w = num(el.w, 1), h = num(el.h, 1)
    if (el.type === 'site') {
      P.poly('A-SITE', rectPts(x, y, w, h), true, 'PHANTOM')
      P.text('A-SITE', [x + 0.3, y - 0.3], 0.22, `${(el.label || 'SITE BOUNDARY').toUpperCase()}  ${fmtLen(w, unit)} x ${fmtLen(h, unit)}`, 'left')
    }
    if (opts.landscape === false || !LANDSCAPE.includes(el.type)) continue
    if (el.type === 'lawn' || el.type === 'path' || el.type === 'garden_bed') {
      P.poly(el.type === 'garden_bed' ? 'L-PLNT' : 'L-SITE', rectPts(x, y, w, h))
      if (el.type !== 'path' && w * h > 4) P.text('L-SITE', [x + w / 2, y + h / 2], 0.18, el.type === 'lawn' ? 'LAWN' : 'PLANTING')
    } else if (el.type === 'pool') {
      P.poly('L-SITE', rectPts(x, y, w, h)); P.poly('L-SITE', rectPts(x + 0.3, y + 0.3, w - 0.6, h - 0.6))
      P.text('L-SITE', [x + w / 2, y + h / 2], 0.2, 'POOL')
    } else if (el.type === 'tree') {
      const rr = num(el.radius, 1.8)
      P.poly('L-PLNT', circlePts(x, y, rr, rr, el.kind === 'conifer' || el.kind === 'palm' ? 14 : 32))
      P.line('L-PLNT', [x - 0.2, y], [x + 0.2, y]); P.line('L-PLNT', [x, y - 0.2], [x, y + 0.2])
    } else if (el.type === 'shrub') {
      P.circle('L-PLNT', [x, y], num(el.radius, 0.6))
    } else if (el.type === 'hedge' || el.type === 'fence') {
      const a = [num(el.x1), num(el.y1)], b = [num(el.x2), num(el.y2)]
      if (el.type === 'fence') { P.line('L-SITE', a, b); continue }
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
      const t = num(el.thickness, 0.6) / 2, nx = (-(b[1] - a[1]) / len) * t, ny = ((b[0] - a[0]) / len) * t
      P.poly('L-PLNT', [[a[0] + nx, a[1] + ny], [b[0] + nx, b[1] + ny], [b[0] - nx, b[1] - ny], [a[0] - nx, a[1] - ny]])
    }
  }

  if (opts.furniture !== false) for (const el of els) if (el.type === 'furniture') furniture(P, el)
  for (const el of els) if (el.type === 'stair') stair(P, el)

  // walls
  const { rects, quads } = wallPieces(els, settings)
  for (const r of rects) P.solid('A-WALL-PATT', [[r.x0, r.y0], [r.x1, r.y0], [r.x1, r.y1], [r.x0, r.y1]])
  for (const [a, b] of unionOutline(rects)) P.line('A-WALL', a, b)
  for (const q of quads) { P.solid('A-WALL-PATT', q); P.poly('A-WALL', q) }
  const thickness = num(settings.wall_thickness, 0.2)
  for (const el of els) if (el.type === 'door' || el.type === 'window') opening(P, el, thickness)

  // structure
  const bbox = drawingBounds(rooms.length ? rooms : els.length ? els : [{ type: 'site', x: 0, y: 0, w: 10, h: 10 }])
  if (structure) {
    const cols = els.filter((e) => e.type === 'column')
    if (opts.grid !== false) grid(P, cols, bbox)
    for (const el of els) {
      if (el.type === 'footing') {
        P.poly('S-FNDN', rectPts(num(el.x), num(el.y), num(el.w, 1.5), num(el.h, 1.5)), true, 'HIDDEN')
        if (el.tag && opts.footingTags !== false) P.text('S-FNDN', [num(el.x) + num(el.w, 1.5) - 0.05, num(el.y) + num(el.h, 1.5) - 0.1], 0.11, el.tag, 'right')
      } else if (el.type === 'beam') {
        const a = [num(el.x1), num(el.y1)], b = [num(el.x2), num(el.y2)]
        const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
        const t = num(el.width, 0.23) / 2, nx = (-(b[1] - a[1]) / len) * t, ny = ((b[0] - a[0]) / len) * t
        P.line('S-BEAM', [a[0] + nx, a[1] + ny], [b[0] + nx, b[1] + ny], 'HIDDEN')
        P.line('S-BEAM', [a[0] - nx, a[1] - ny], [b[0] - nx, b[1] - ny], 'HIDDEN')
        if (el.tag && len > 1.5) P.text('S-BEAM', [(a[0] + b[0]) / 2 + nx * 3, (a[1] + b[1]) / 2 + ny * 3], 0.13, el.tag)
      } else if (el.type === 'column') {
        const pts = rectPts(num(el.x), num(el.y), num(el.w, 0.23), num(el.h, 0.3), num(el.rotation))
        P.solid('S-COLS', pts); P.poly('S-COLS', pts)
        if (el.tag) P.text('S-COLS', [num(el.x) + num(el.w, 0.23) + 0.08, num(el.y) - 0.08], 0.15, el.tag, 'left')
      }
    }
  }

  // annotation
  for (const r of rooms) {
    const cx = num(r.x) + num(r.w) / 2, cy = num(r.y) + num(r.h) / 2
    const hgt = Math.min(0.28, Math.max(0.14, Math.min(num(r.w), num(r.h)) * 0.08))
    P.text('A-AREA-IDEN', [cx, cy - hgt * 0.4], hgt, (r.name || 'Room').toUpperCase())
    P.text('A-AREA-IDEN', [cx, cy + hgt * 0.95], hgt * 0.7, `${fmtArea(num(r.w) * num(r.h), unit)}  ${fmtLen(num(r.w), unit, { suffix: false })} x ${fmtLen(num(r.h), unit, { suffix: unit === 'ft' })}`)
  }
  for (const el of els) {
    if (el.type === 'text') P.text('A-ANNO-TEXT', [num(el.x), num(el.y)], num(el.size, 0.35) * 0.8, el.text, 'left')
    if (el.type === 'dimension') {
      const a = [num(el.x1), num(el.y1)], b = [num(el.x2), num(el.y2)]
      dimLine(P, a, b, 0, unit, { ext: false })
    }
  }
  if (opts.dims !== false) chainDims(P, rooms, unit, opts.allSides)
  return P.out
}

/** Extents of a primitive list: {x, y, w, h}. */
export function primBounds(prims) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
  const add = ([x, y], r = 0) => { x0 = Math.min(x0, x - r); y0 = Math.min(y0, y - r); x1 = Math.max(x1, x + r); y1 = Math.max(y1, y + r) }
  for (const p of prims) {
    if (p.k === 'line') { add(p.a); add(p.b) } else if (p.k === 'poly' || p.k === 'solid') p.pts.forEach((q) => add(q))
    else if (p.k === 'circle' || p.k === 'arc') add(p.c, p.r)
    else if (p.k === 'text') add(p.p, p.h * Math.max(1, p.t.length * 0.35))
  }
  if (!Number.isFinite(x0)) return { x: 0, y: 0, w: 10, h: 10 }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }
}

/** Arc end points in plan coordinates. */
export function arcPoints(p, n = 16) {
  return Array.from({ length: n + 1 }, (_, i) => {
    const a = (p.a0 + ((p.a1 - p.a0) * i) / n) / R2D
    return [p.c[0] + Math.cos(a) * p.r, p.c[1] + Math.sin(a) * p.r]
  })
}

/** Standard architectural scale that fits `bbox` (metres) into a w×h mm area. */
export function fitScale(bbox, wMm, hMm) {
  const need = Math.max((bbox.w * 1000) / wMm, (bbox.h * 1000) / hMm)
  return [20, 50, 75, 100, 125, 150, 200, 250, 300, 400, 500, 750, 1000, 1250, 2000, 2500, 5000].find((s) => s >= need) || Math.ceil(need / 1000) * 1000
}

export const levelName = (lvl) => (lvl === 0 ? 'Ground floor' : lvl === 1 ? 'First floor' : lvl === 2 ? 'Second floor' : `Floor ${lvl}`)
export const levelsOf = (drawing) => [...new Set(drawing.elements.filter((e) => !e.hidden).map(levelOf))].sort((a, b) => a - b)
export const hasStructure = (drawing, level) => drawing.elements.some((e) => STRUCT.includes(e.type) && levelOf(e) === level && !e.hidden)
export { STRUCT as CAD_STRUCT_TYPES }

// ---------------------------------------------------------------------------
// live-measurement helpers (used by the editor in every view mode)
// ---------------------------------------------------------------------------
/** Chain dimensions around a set of rooms. */
export function roomChainPrims(rooms, unit, allSides = false) {
  const P = makeOut()
  chainDims(P, rooms, unit, allSides)
  return P.out
}

/**
 * Temporary dimensions for a selected element: its own size, plus clear distances to the
 * nearest wall faces (like Revit's temporary dimensions). Openings get their position along
 * the wall measured from both ends.
 */
export function selectionPrims(el, els, settings, unit) {
  const P = makeOut()
  if (!el) return P.out
  const segs = wallSegments(els.filter((e) => levelOf(e) === levelOf(el)), settings)
  const D = (a, b, off, opts) => dimLine(P, a, b, off, unit, { h: 0.16, suffix: true, ...opts })
  if (el.type === 'door' || el.type === 'window') {
    const [p, q] = openingEnds(el)
    D(p, q, -0.45, { ext: true })
    for (const s of segs) {
      const hit = openingsOnSegment(s, [el])[0]
      if (!hit) continue
      const len = Math.hypot(s.b[0] - s.a[0], s.b[1] - s.a[1])
      const ux = (s.b[0] - s.a[0]) / len, uy = (s.b[1] - s.a[1]) / len
      const at = (t) => [s.a[0] + ux * t, s.a[1] + uy * t]
      const half = s.thickness / 2
      if (hit.t0 > 0.05) D(at(0 + half), at(hit.t0), 0.45)
      if (len - hit.t1 > 0.05) D(at(hit.t1), at(len - half), 0.45)
      break
    }
    return P.out
  }
  if (LINE_TYPE_SET.has(el.type)) {
    D([num(el.x1), num(el.y1)], [num(el.x2), num(el.y2)], -0.5)
    return P.out
  }
  const b = el.type === 'tree' || el.type === 'shrub'
    ? { x: num(el.x) - num(el.radius, 1), y: num(el.y) - num(el.radius, 1), w: 2 * num(el.radius, 1), h: 2 * num(el.radius, 1) }
    : { x: num(el.x), y: num(el.y), w: num(el.w, 1), h: num(el.h, 1) }
  if (el.type === 'tree' || el.type === 'shrub') D([num(el.x), num(el.y)], [num(el.x) + num(el.radius, 1), num(el.y)], 0, { ext: false, label: `R ${fmtLen(num(el.radius, 1), unit)}` })
  else {
    D([b.x, b.y], [b.x + b.w, b.y], -0.45)
    D([b.x, b.y], [b.x, b.y + b.h], 0.45)
  }
  if (el.type === 'room' || el.type === 'site') return P.out
  // clear distances to the nearest wall faces in four directions
  const cx = b.x + b.w / 2, cy = b.y + b.h / 2
  const best = { l: null, r: null, u: null, d: null }
  for (const s of segs) {
    const half = s.thickness / 2
    const vertical = Math.abs(s.a[0] - s.b[0]) < 1e-6, horizontal = Math.abs(s.a[1] - s.b[1]) < 1e-6
    if (vertical) {
      const x = s.a[0], y0 = Math.min(s.a[1], s.b[1]), y1 = Math.max(s.a[1], s.b[1])
      if (cy < y0 || cy > y1) continue
      if (x + half <= b.x + 1e-6 && (!best.l || x + half > best.l)) best.l = x + half
      if (x - half >= b.x + b.w - 1e-6 && (!best.r || x - half < best.r)) best.r = x - half
    } else if (horizontal) {
      const y = s.a[1], x0 = Math.min(s.a[0], s.b[0]), x1 = Math.max(s.a[0], s.b[0])
      if (cx < x0 || cx > x1) continue
      if (y + half <= b.y + 1e-6 && (!best.u || y + half > best.u)) best.u = y + half
      if (y - half >= b.y + b.h - 1e-6 && (!best.d || y - half < best.d)) best.d = y - half
    }
  }
  const max = 15
  if (best.l !== null && b.x - best.l < max && b.x - best.l > 0.01) D([best.l, cy], [b.x, cy], 0, { ext: false })
  if (best.r !== null && best.r - (b.x + b.w) < max && best.r - (b.x + b.w) > 0.01) D([b.x + b.w, cy], [best.r, cy], 0, { ext: false })
  if (best.u !== null && b.y - best.u < max && b.y - best.u > 0.01) D([cx, best.u], [cx, b.y], 0, { ext: false })
  if (best.d !== null && best.d - (b.y + b.h) < max && best.d - (b.y + b.h) > 0.01) D([cx, b.y + b.h], [cx, best.d], 0, { ext: false })
  return P.out
}
const LINE_TYPE_SET = new Set(['wall', 'hedge', 'fence', 'dimension', 'beam'])

/** Wall length labels (centre-line length of each merged wall run). */
export function wallLengthPrims(els, settings, unit) {
  const P = makeOut()
  for (const s of wallSegments(els, settings)) {
    const len = Math.hypot(s.b[0] - s.a[0], s.b[1] - s.a[1])
    if (len < 0.8) continue
    const ux = (s.b[0] - s.a[0]) / len, uy = (s.b[1] - s.a[1]) / len
    let deg = Math.atan2(uy, ux) * R2D
    if (deg > 90.01 || deg < -89.99) deg += 180
    if (deg > 180) deg -= 360
    const off = s.thickness / 2 + 0.16
    P.text('A-ANNO-DIMS', [(s.a[0] + s.b[0]) / 2 - uy * off, (s.a[1] + s.b[1]) / 2 + ux * off], 0.13, fmtLen(len, unit), 'center', deg)
  }
  return P.out
}
