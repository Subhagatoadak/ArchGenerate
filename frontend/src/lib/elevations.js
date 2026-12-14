// Elevations and sections generated from the plan. Output uses the same CAD primitives as
// lib/cad.js (so the SVG view, PDF sheets and DXF share it), in "drawing" coordinates:
// u → right along the facade, v = -height (so up is up on a y-down screen).
import { makeOut, dimLine, unionOutline } from './cad'
import { DEFAULT_SETTINGS, drawingBounds, levelOf, num, openingsOnSegment, wallSegments } from './drawing'
import { fmtLen } from './units'

// u: position along the facade as seen by the viewer; d: closeness to the viewer.
export const VIEWS = {
  front: { label: 'Front elevation', hint: 'seen from the south (bottom of the plan)', uAxis: 'x', u: (x) => x, d: (x, y) => y },
  back: { label: 'Back elevation', hint: 'seen from the north (top of the plan)', uAxis: 'x', u: (x) => -x, d: (x, y) => -y },
  left: { label: 'Left elevation', hint: 'seen from the west (left of the plan)', uAxis: 'y', u: (x, y) => y, d: (x) => -x },
  right: { label: 'Right elevation', hint: 'seen from the east (right of the plan)', uAxis: 'y', u: (x, y) => -y, d: (x) => x },
}
export const SIDES = ['front', 'back', 'left', 'right']

const DOOR_H = 2.1
const SLAB = 0.15
const EPS = 1e-3

function context(drawing) {
  const s = { ...DEFAULT_SETTINGS, ...drawing.settings }
  const els = drawing.elements.filter((e) => !e.hidden)
  return { s, els, H: num(s.wall_height, 3), unit: s.units || drawing.units || 'm', segs: wallSegments(els, s) }
}

const rectPoly = (u0, u1, z0, z1) => [[u0, -z0], [u1, -z0], [u1, -z1], [u0, -z1]]

/** Wall segment in view space: u-range, depth, whether it faces the viewer. */
function project(seg, V, H) {
  const ua = V.u(...seg.a), ub = V.u(...seg.b), da = V.d(...seg.a), db = V.d(...seg.b)
  const z0 = seg.level * H
  return { seg, ua, ub, da, db, u0: Math.min(ua, ub), u1: Math.max(ua, ub), z0, z1: z0 + seg.height, facing: Math.abs(da - db) < EPS }
}

/** u-range of an opening lying on a projected segment. */
function openingU(p, o) {
  const len = Math.hypot(p.seg.b[0] - p.seg.a[0], p.seg.b[1] - p.seg.a[1])
  const at = (t) => p.ua + ((p.ub - p.ua) * t) / len
  const a = at(o.t0), b = at(o.t1)
  return [Math.min(a, b), Math.max(a, b)]
}

function drawOpening(P, el, u0, u1, base, wallH) {
  if (el.type === 'door') {
    const top = base + Math.min(num(el.height, DOOR_H), wallH - 0.05)
    P.poly('A-DOOR', rectPoly(u0, u1, base, top))
    const f = 0.05
    P.poly('A-DOOR', rectPoly(u0 + f, u1 - f, base, top - f))
    const double = u1 - u0 > 1.3
    if (double) P.line('A-DOOR', [(u0 + u1) / 2, -base], [(u0 + u1) / 2, -(top - f)])
    const hx = double ? (u0 + u1) / 2 - 0.12 : u1 - 0.14
    P.line('A-DOOR', [hx, -(base + 1.0)], [hx + (double ? 0 : 0.0), -(base + 1.12)])
    if (double) P.line('A-DOOR', [hx + 0.24, -(base + 1.0)], [hx + 0.24, -(base + 1.12)])
  } else {
    const sill = num(el.sill, 0.9)
    const top = Math.min(sill + num(el.height, 1.3), wallH - 0.1)
    if (top - sill < 0.1) return
    const z0 = base + sill, z1 = base + top
    P.poly('A-GLAZ', rectPoly(u0, u1, z0, z1))
    P.poly('A-GLAZ', rectPoly(u0 + 0.05, u1 - 0.05, z0 + 0.05, z1 - 0.05))
    const panes = Math.max(1, Math.round((u1 - u0) / 0.9))
    for (let i = 1; i < panes; i++) { const x = u0 + ((u1 - u0) * i) / panes; P.line('A-GLAZ', [x, -(z0 + 0.05)], [x, -(z1 - 0.05)]) }
    P.line('A-GLAZ', [u0 - 0.06, -(z0 - 0.04)], [u1 + 0.06, -(z0 - 0.04)]) // sill
  }
}

function coveredAbove(room, els) {
  const lvl = levelOf(room), cx = num(room.x) + num(room.w) / 2, cy = num(room.y) + num(room.h) / 2
  return els.some((o) => o.type === 'room' && levelOf(o) === lvl + 1 && cx > num(o.x) && cx < num(o.x) + num(o.w) && cy > num(o.y) && cy < num(o.y) + num(o.h))
}

function roomBox(r, V) {
  const x = num(r.x), y = num(r.y), w = num(r.w), h = num(r.h)
  const pts = [[x, y], [x + w, y], [x + w, y + h], [x, y + h]]
  const us = pts.map((p) => V.u(...p)), ds = pts.map((p) => V.d(...p))
  return { u0: Math.min(...us), u1: Math.max(...us), d0: Math.min(...ds), d1: Math.max(...ds) }
}

/** Roof outlines seen in elevation. Returns the highest point. */
function roofs(P, rooms, ctx, V, { section } = {}) {
  const { s, els, H } = ctx
  let top = 0
  const flat = []
  for (const r of rooms) {
    if (coveredAbove(r, els)) continue
    const style = r.roof || s.roof_style
    const base = levelOf(r) * H, t = base + num(r.height, H)
    top = Math.max(top, t)
    if (!s.show_roof || style === 'none') continue
    const b = roomBox(r, V)
    if (style === 'gable') {
      const w = num(r.w), h = num(r.h), along = w >= h
      const span = along ? h : w, rise = Math.max(span * 0.35, 1)
      const ridgeAlongU = (along && V.uAxis === 'x') || (!along && V.uAxis === 'y')
      if (ridgeAlongU) {
        P.poly('A-ROOF', rectPoly(b.u0 - 0.3, b.u1 + 0.3, t, t + rise))
        for (let i = 1; i < 4; i++) P.line('A-ROOF', [b.u0 - 0.3, -(t + (rise * i) / 4)], [b.u1 + 0.3, -(t + (rise * i) / 4)])
      } else {
        const c = (b.u0 + b.u1) / 2, half = span / 2 + 0.35
        P.poly('A-ROOF', [[c - half, -t], [c + half, -t], [c, -(t + rise)]])
        if (section) {
          const k = 0.14
          P.solid('A-SECT', [[c - half, -t], [c, -(t + rise)], [c, -(t + rise + k)], [c - half, -(t + k)]])
          P.solid('A-SECT', [[c + half, -t], [c, -(t + rise)], [c, -(t + rise + k)], [c + half, -(t + k)]])
        }
      }
      top = Math.max(top, t + rise)
    } else {
      flat.push({ x0: b.u0 - 0.25, x1: b.u1 + 0.25, y0: -(t + 0.7), y1: -t })
      if (section) P.solid('A-SECT', rectPoly(b.u0 - 0.25, b.u1 + 0.25, t, t + 0.18))
      top = Math.max(top, t + 0.7)
    }
  }
  for (const [a, b] of unionOutline(flat)) P.line('A-ROOF', a, b)
  return top
}

function landscape(P, els, V) {
  for (const el of els) {
    if (levelOf(el) !== 0) continue
    if (el.type === 'tree') {
      const u = V.u(num(el.x), num(el.y)), r = num(el.radius, 1.8), Ht = num(el.height, r * 2.6)
      if (el.kind === 'conifer') {
        P.poly('L-PLNT', [[u - r * 0.8, -(Ht * 0.25)], [u + r * 0.8, -(Ht * 0.25)], [u, -Ht]])
        P.line('L-PLNT', [u, 0], [u, -(Ht * 0.25)])
      } else if (el.kind === 'palm') {
        P.line('L-PLNT', [u, 0], [u + 0.2, -Ht])
        for (const a of [200, 230, 260, 280, 310, 340]) {
          const rad = (a * Math.PI) / 180
          P.arc('L-PLNT', [u + 0.2 + Math.cos(rad) * r * 0.6, -Ht + Math.sin(rad) * r * 0.2 + r * 0.3], r * 0.6, a - 60, a)
        }
      } else {
        const cz = Ht - r
        P.line('L-PLNT', [u - 0.1, 0], [u - 0.1, -(cz - r * 0.7)]); P.line('L-PLNT', [u + 0.1, 0], [u + 0.1, -(cz - r * 0.7)])
        P.circle('L-PLNT', [u, -cz], r)
      }
    } else if (el.type === 'shrub') {
      const u = V.u(num(el.x), num(el.y)), r = num(el.radius, 0.6)
      P.arc('L-PLNT', [u, 0], r, 180, 360)
    } else if (el.type === 'hedge' || el.type === 'fence') {
      const a = V.u(num(el.x1), num(el.y1)), b = V.u(num(el.x2), num(el.y2))
      const h = num(el.height, el.type === 'hedge' ? 1.2 : 1.6)
      if (Math.abs(a - b) < 0.05) continue
      P.poly(el.type === 'hedge' ? 'L-PLNT' : 'L-SITE', rectPoly(Math.min(a, b), Math.max(a, b), 0, h))
      if (el.type === 'fence') for (let x = Math.min(a, b); x <= Math.max(a, b) + EPS; x += 2.4) P.line('L-SITE', [x, 0], [x, -h])
    }
  }
}

/** Level datums (right) and height dimension chain (left). */
function annotate(P, ctx, levels, u0, u1, top, title, subtitle) {
  const { H, unit } = ctx
  const datums = [...levels.map((l) => [l * H, l === 0 ? 'GROUND FLOOR' : `LEVEL ${l}`]), [(Math.max(...levels) + 1) * H, 'ROOF']]
  if (top > datums[datums.length - 1][0] + 0.05) datums.push([top, 'TOP'])
  const mx = u1 + 1.4
  for (const [z, name] of datums) {
    P.line('A-ANNO-TEXT', [u1 + 0.3, -z], [mx + 2.4, -z], 'HIDDEN')
    P.poly('A-ANNO-TEXT', [[mx - 0.14, -(z + 0.22)], [mx + 0.14, -(z + 0.22)], [mx, -z]])
    P.text('A-ANNO-TEXT', [mx + 0.3, -(z + 0.36)], 0.18, `${name}  ${z === 0 ? '±' : '+'}${fmtLen(z, unit, { suffix: unit === 'ft' || unit === 'in' })}`, 'left')
  }
  // height chain
  const zs = datums.map(([z]) => z)
  for (let i = 0; i < zs.length - 1; i++) dimLine(P, [u0, -zs[i]], [u0, -zs[i + 1]], -1.0, unit)
  if (zs.length > 2) dimLine(P, [u0, 0], [u0, -zs[zs.length - 1]], -1.7, unit)
  dimLine(P, [u0, 0], [u1, 0], 1.2, unit)
  P.text('A-ANNO-TEXT', [(u0 + u1) / 2, 2.3], 0.38, title.toUpperCase())
  if (subtitle) P.text('A-ANNO-TEXT', [(u0 + u1) / 2, 2.85], 0.2, subtitle)
}

function ground(P, u0, u1) {
  P.line('A-ELEV-GRND', [u0 - 2, 0], [u1 + 2, 0])
  for (let x = u0 - 1.8; x < u1 + 1.8; x += 0.5) P.line('A-ELEV-GRND-PATT', [x, 0.02], [x - 0.25, 0.3])
}

/**
 * Elevation of one side. Returns primitives; empty array when nothing is built.
 */
export function elevationPrims(drawing, side = 'front', { landscape: withLandscape = true } = {}) {
  const V = VIEWS[side]
  const ctx = context(drawing)
  const { els, H, segs } = ctx
  if (!segs.length) return []
  const P = makeOut()
  const proj = segs.map((sg) => project(sg, V, H))
  const rects = proj.map((p) => {
    const half = p.seg.thickness / 2
    return { x0: p.u0 - half, x1: p.u1 + half, y0: -p.z1, y1: -p.z0 }
  })
  const u0 = Math.min(...rects.map((r) => r.x0)), u1 = Math.max(...rects.map((r) => r.x1))

  if (withLandscape) landscape(P, els, V)
  // silhouette and floor bands
  for (const [a, b] of unionOutline(rects)) P.line('A-ELEV-OTLN', a, b)
  const levels = [...new Set(segs.map((sg) => sg.level))].sort((a, b) => a - b)
  for (const l of levels) {
    if (l === 0) continue
    const lr = rects.filter((r, i) => proj[i].seg.level === l)
    const a = Math.min(...lr.map((r) => r.x0)), b = Math.max(...lr.map((r) => r.x1))
    P.line('A-ELEV', [a, -l * H], [b, -l * H]); P.line('A-ELEV', [a, -(l * H - SLAB)], [b, -(l * H - SLAB)])
  }
  // openings on the outermost facing wall at their position
  for (const p of proj) {
    if (!p.facing) continue
    const d = p.da
    for (const o of openingsOnSegment(p.seg, els)) {
      const [a, b] = openingU(p, o)
      const c = (a + b) / 2
      const hidden = proj.some((q) => q !== p && q.facing && q.seg.level === p.seg.level && q.da > d + 0.05 && c > q.u0 - EPS && c < q.u1 + EPS)
      if (!hidden) drawOpening(P, o.el, a, b, p.z0, p.seg.height)
    }
  }
  const rooms = els.filter((e) => e.type === 'room')
  const top = Math.max(roofs(P, rooms, ctx, V), ...proj.map((p) => p.z1))
  ground(P, u0, u1)
  annotate(P, ctx, levels, u0, u1, top, V.label, V.hint)
  return P.out
}

/** Default cut position: the middle of the rooms (or walls). */
export function defaultCut(drawing, axis = 'h') {
  const els = drawing.elements.filter((e) => !e.hidden && (e.type === 'room' || e.type === 'wall'))
  if (!els.length) return 0
  const b = drawingBounds(els)
  return Math.round((axis === 'h' ? b.y + b.h / 2 : b.x + b.w / 2) * 100) / 100
}

/**
 * Section through the building. axis 'h': cut along y = at, looking north (A-A).
 * axis 'v': cut along x = at, looking east (B-B).
 */
export function sectionPrims(drawing, { axis = 'h', at } = {}) {
  const V = axis === 'h' ? VIEWS.front : VIEWS.left
  const ctx = context(drawing)
  const { els, H, segs, unit } = ctx
  if (!segs.length) return []
  const cutAt = at ?? defaultCut(drawing, axis)
  const dc = axis === 'h' ? cutAt : -cutAt
  const P = makeOut()
  const proj = segs.map((sg) => project(sg, V, H))
  const beyondRects = [], cutRects = []
  for (const p of proj) {
    const half = p.seg.thickness / 2
    if (p.facing) {
      if (p.da < dc - EPS) beyondRects.push({ x0: p.u0 - half, x1: p.u1 + half, y0: -p.z1, y1: -p.z0, p })
      continue
    }
    const dmin = Math.min(p.da, p.db), dmax = Math.max(p.da, p.db)
    if (dc < dmin - half || dc > dmax + half) continue
    // crossing: where along the wall is the cut?
    const t = (dc - p.da) / (p.db - p.da)
    const u = p.ua + (p.ub - p.ua) * Math.max(0, Math.min(1, t))
    const len = Math.hypot(p.seg.b[0] - p.seg.a[0], p.seg.b[1] - p.seg.a[1])
    const tl = Math.max(0, Math.min(1, t)) * len
    let spans = [[p.z0, p.z1]]
    for (const o of openingsOnSegment(p.seg, els)) {
      if (tl < o.t0 || tl > o.t1) continue
      if (o.el.type === 'door') spans = [[p.z0 + num(o.el.height, DOOR_H), p.z1]]
      else {
        const sill = num(o.el.sill, 0.9), top = Math.min(sill + num(o.el.height, 1.3), p.seg.height - 0.1)
        spans = [[p.z0, p.z0 + sill], [p.z0 + top, p.z1]]
      }
    }
    for (const [z0, z1] of spans) if (z1 - z0 > 0.01) cutRects.push({ x0: u - half, x1: u + half, y0: -z1, y1: -z0 })
  }
  if (!cutRects.length && !beyondRects.length) return []

  // beyond: the nearest wall behind the cut at each position, drawn thin with its openings
  const nearest = beyondRects.filter((r) => !beyondRects.some((q) => q !== r && q.p.seg.level === r.p.seg.level && q.p.da > r.p.da + 0.05 && q.p.da < dc && (r.x0 + r.x1) / 2 > q.x0 && (r.x0 + r.x1) / 2 < q.x1))
  for (const [a, b] of unionOutline(nearest)) P.line('A-ELEV', a, b)
  for (const r of nearest) for (const o of openingsOnSegment(r.p.seg, els)) { const [a, b] = openingU(r.p, o); drawOpening(P, o.el, a, b, r.p.z0, r.p.seg.height) }

  // cut walls: poché + heavy outline
  for (const r of cutRects) P.solid('A-SECT', [[r.x0, r.y0], [r.x1, r.y0], [r.x1, r.y1], [r.x0, r.y1]])
  for (const [a, b] of unionOutline(cutRects)) P.line('A-SECT-OTLN', a, b)

  // slabs and room labels for rooms the cut passes through
  const rooms = els.filter((e) => e.type === 'room').filter((r) => { const b = roomBox(r, V); return dc >= b.d0 - EPS && dc <= b.d1 + EPS })
  for (const r of rooms) {
    const b = roomBox(r, V), base = levelOf(r) * H
    if (levelOf(r) === 0) P.solid('A-SECT', rectPoly(b.u0, b.u1, -0.12, 0))
    else P.solid('A-SECT', rectPoly(b.u0, b.u1, base - SLAB, base))
    const ch = num(r.height, H) - (levelOf(r) > 0 || coveredAbove(r, els) ? SLAB : 0)
    const hgt = Math.min(0.26, Math.max(0.14, (b.u1 - b.u0) * 0.06))
    P.text('A-AREA-IDEN', [(b.u0 + b.u1) / 2, -(base + 1.35)], hgt, (r.name || 'Room').toUpperCase())
    P.text('A-AREA-IDEN', [(b.u0 + b.u1) / 2, -(base + 1.35) + hgt * 1.5], hgt * 0.7, `CLEAR HT ${fmtLen(ch, unit, { suffix: unit === 'ft' || unit === 'in' })}`)
    if (coveredAbove(r, els)) {
      const lvl = levelOf(r) + 1
      if (!els.some((o) => o.type === 'room' && levelOf(o) === lvl && roomBox(o, V).u0 <= b.u0 + EPS && roomBox(o, V).u1 >= b.u1 - EPS)) {
        P.solid('A-SECT', rectPoly(b.u0, b.u1, lvl * H - SLAB, lvl * H))
      }
    }
  }
  const top = roofs(P, rooms, ctx, V, { section: true })

  // footings on the cut
  for (const f of els.filter((e) => e.type === 'footing')) {
    const b = roomBox({ x: f.x, y: f.y, w: num(f.w, 1.5), h: num(f.h, 1.5) }, V)
    if (dc < b.d0 || dc > b.d1) continue
    const dep = num(f.depth, 1.5), c = (b.u0 + b.u1) / 2
    P.poly('S-FNDN', rectPoly(b.u0, b.u1, -dep, -dep + 0.45))
    P.poly('S-FNDN', rectPoly(c - 0.15, c + 0.15, -dep + 0.45, 0))
  }

  const all = [...cutRects, ...nearest]
  const u0 = Math.min(...all.map((r) => r.x0)), u1 = Math.max(...all.map((r) => r.x1))
  const levels = [...new Set(segs.map((sg) => sg.level))].sort((a, b) => a - b)
  ground(P, u0, u1)
  const name = axis === 'h' ? 'Section A-A' : 'Section B-B'
  annotate(P, ctx, levels, u0, u1, Math.max(top, ...cutRects.map((r) => -r.y0)), name,
    `cut at ${axis === 'h' ? 'y' : 'x'} = ${fmtLen(cutAt, unit)} · looking ${axis === 'h' ? 'north' : 'east'}`)
  return P.out
}

/** Section-cut marker for the plan: a line with direction arrows and labels. */
export function sectionMarker(drawing, { axis = 'h', at } = {}) {
  const els = drawing.elements.filter((e) => !e.hidden && (e.type === 'room' || e.type === 'wall'))
  if (!els.length) return null
  const b = drawingBounds(els)
  const cut = at ?? defaultCut(drawing, axis)
  const pad = 1.2
  return axis === 'h'
    ? { a: [b.x - pad, cut], b: [b.x + b.w + pad, cut], look: [0, -1], label: 'A' }
    : { a: [cut, b.y - pad], b: [cut, b.y + b.h + pad], look: [1, 0], label: 'B' }
}

/** Move primitives by (dx, dy). */
export function shiftPrims(prims, dx, dy) {
  const m = ([x, y]) => [x + dx, y + dy]
  return prims.map((p) => {
    if (p.k === 'line') return { ...p, a: m(p.a), b: m(p.b) }
    if (p.k === 'poly' || p.k === 'solid') return { ...p, pts: p.pts.map(m) }
    if (p.k === 'circle' || p.k === 'arc') return { ...p, c: m(p.c) }
    if (p.k === 'text') return { ...p, p: m(p.p) }
    return p
  })
}

/** Lay several primitive groups out on a grid (row-major), `gap` metres apart. */
export function arrangePrims(groups, cols = 2, gap = 3) {
  const items = groups.filter((g) => g.length).map((g) => ({ g, b: primBoundsOf(g) }))
  if (!items.length) return []
  const cw = Math.max(...items.map((i) => i.b.w)), ch = Math.max(...items.map((i) => i.b.h))
  return items.flatMap(({ g, b }, i) => {
    const col = i % cols, row = Math.floor(i / cols)
    return shiftPrims(g, col * (cw + gap) - b.x + (cw - b.w) / 2, row * (ch + gap) - b.y + (ch - b.h))
  })
}

function primBoundsOf(prims) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
  const add = ([x, y], r = 0) => { x0 = Math.min(x0, x - r); y0 = Math.min(y0, y - r); x1 = Math.max(x1, x + r); y1 = Math.max(y1, y + r) }
  for (const p of prims) {
    if (p.k === 'line') { add(p.a); add(p.b) } else if (p.k === 'poly' || p.k === 'solid') p.pts.forEach((q) => add(q))
    else if (p.k === 'circle' || p.k === 'arc') add(p.c, p.r)
    else if (p.k === 'text') add(p.p, p.h * Math.max(1, p.t.length * 0.3))
  }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }
}

/** Every elevation and section, for sheets and DXF: [{key, title, prims}] */
export function allViews(drawing, cuts = {}) {
  return [
    ...SIDES.map((s) => ({ key: s, title: VIEWS[s].label, prims: elevationPrims(drawing, s) })),
    { key: 'A', title: 'Section A-A', prims: sectionPrims(drawing, { axis: 'h', at: cuts.h }) },
    { key: 'B', title: 'Section B-B', prims: sectionPrims(drawing, { axis: 'v', at: cuts.v }) },
  ].filter((v) => v.prims.length)
}
