// Structure helpers: keep columns/beams/footings aligned with walls, generate a frame
// instantly from the walls, and check the frame for common problems.
import { STRUCTURE_TYPES, levelOf, num, wallSegments } from './drawing'

const GEO = ['x', 'y', 'w', 'h', 'x1', 'y1', 'x2', 'y2', 'level']
const sameGeo = (a, b) => GEO.every((k) => a[k] === b[k])
const r3 = (v) => Math.round(v * 1000) / 1000

function outline(el) {
  if (el.type === 'room') {
    const x = num(el.x), y = num(el.y), w = num(el.w), h = num(el.h)
    return { pts: [[x, y], [x + w, y], [x + w, y + h], [x, y + h]], edges: [[0, 1], [1, 2], [3, 2], [0, 3]] }
  }
  return { pts: [[num(el.x1), num(el.y1)], [num(el.x2), num(el.y2)]], edges: [[0, 1]] }
}

/**
 * After an edit, move structural members that sat on a moved/resized room or wall so they
 * stay on it. Members the edit touched directly are left alone, and members that are also
 * on a room/wall that did NOT move stay where they are (that room still needs them).
 * Corners win over edges; points on an edge keep their relative position along it; a beam
 * follows the moved edge it lies along as a whole.
 */
export function alignStructure(prev, next, tol = 0.35) {
  if (!prev || prev === next || prev.elements === next.elements) return next
  const before = new Map(prev.elements.map((e) => [e.id, e]))
  const moved = []
  const statics = []
  for (const el of next.elements) {
    if (el.type !== 'room' && el.type !== 'wall') continue
    const o = before.get(el.id)
    if (!o) continue
    if (sameGeo(o, el)) { statics.push({ level: levelOf(el), ...outline(el) }); continue }
    if (levelOf(o) !== levelOf(el)) continue
    const a = outline(o), b = outline(el)
    moved.push({ level: levelOf(el), old: a.pts, neu: b.pts, edges: a.edges })
  }
  if (!moved.length) return next

  const onStatic = (px, py, level, d = 0.25) => statics.some((s) => s.level === level && s.edges.some(([i, j]) => distToSeg([px, py], s.pts[i], s.pts[j]) < d))
  // position of (px,py) relative to an old edge, or null if it is not on it
  const along = (m, i, j, px, py) => {
    const [ax, ay] = m.old[i], [bx, by] = m.old[j]
    const len = Math.hypot(bx - ax, by - ay)
    if (len < 1e-6) return null
    const ux = (bx - ax) / len, uy = (by - ay) / len
    const t = ((px - ax) * ux + (py - ay) * uy) / len
    const off = (px - ax) * -uy + (py - ay) * ux
    if (t < -0.02 || t > 1.02 || Math.abs(off) >= tol) return null
    return { t, off }
  }
  const remap = (m, i, j, { t, off }) => {
    const [nax, nay] = m.neu[i], [nbx, nby] = m.neu[j]
    const nlen = Math.hypot(nbx - nax, nby - nay) || 1
    const nux = (nbx - nax) / nlen, nuy = (nby - nay) / nlen
    return { x: nax + (nbx - nax) * t - nuy * off, y: nay + (nby - nay) * t + nux * off }
  }
  const mapPoint = (px, py, level) => {
    let best = null
    for (const m of moved) {
      if (m.level !== level) continue
      m.old.forEach(([cx, cy], i) => {
        const d = Math.hypot(px - cx, py - cy)
        if (d < tol && (!best || d < best.d)) best = { d, x: m.neu[i][0] + (px - cx), y: m.neu[i][1] + (py - cy) }
      })
    }
    if (best) return best
    for (const m of moved) {
      if (m.level !== level) continue
      for (const [i, j] of m.edges) {
        const a = along(m, i, j, px, py)
        if (!a || (best && Math.abs(a.off) >= best.d)) continue
        best = { d: Math.abs(a.off), ...remap(m, i, j, a) }
      }
    }
    return best
  }

  let changed = false
  const elements = next.elements.map((el) => {
    if (!STRUCTURE_TYPES.includes(el.type)) return el
    const o = before.get(el.id)
    if (!o || !sameGeo(o, el)) return el // new, or edited directly
    const level = levelOf(el)
    if (el.type === 'beam') {
      const x1 = num(el.x1), y1 = num(el.y1), x2 = num(el.x2), y2 = num(el.y2)
      const mx = (x1 + x2) / 2, my = (y1 + y2) / 2
      if (onStatic(mx, my, level) && onStatic(x1, y1, level) && onStatic(x2, y2, level)) return el
      // lies along a moved edge: carry it with that edge
      for (const m of moved) {
        if (m.level !== level) continue
        for (const [i, j] of m.edges) {
          const a = along(m, i, j, x1, y1), b = along(m, i, j, x2, y2)
          if (!a || !b) continue
          const p = remap(m, i, j, a), q = remap(m, i, j, b)
          changed = true
          return { ...el, x1: r3(p.x), y1: r3(p.y), x2: r3(q.x), y2: r3(q.y) }
        }
      }
      // otherwise (e.g. a beam across a room): move free ends only
      const p = onStatic(x1, y1, level) ? null : mapPoint(x1, y1, level)
      const q = onStatic(x2, y2, level) ? null : mapPoint(x2, y2, level)
      if (!p && !q) return el
      changed = true
      return { ...el, ...(p && { x1: r3(p.x), y1: r3(p.y) }), ...(q && { x2: r3(q.x), y2: r3(q.y) }) }
    }
    const w = num(el.w, 0.23), h = num(el.h, 0.3)
    const cx = num(el.x) + w / 2, cy = num(el.y) + h / 2
    if (onStatic(cx, cy, level)) return el
    const p = mapPoint(cx, cy, level)
    if (!p) return el
    changed = true
    return { ...el, x: r3(p.x - w / 2), y: r3(p.y - h / 2) }
  })
  return changed ? { ...next, elements } : next
}

// ---------------------------------------------------------------------------
// Instant structural frame from the walls (no AI): columns at corners, junctions and
// every <= maxSpan metres, beams between them along walls, footings under columns.
// ---------------------------------------------------------------------------
function segIntersection([a, b], [c, d]) {
  const r = [b[0] - a[0], b[1] - a[1]], s = [d[0] - c[0], d[1] - c[1]]
  const den = r[0] * s[1] - r[1] * s[0]
  if (Math.abs(den) < 1e-9) return null
  const t = ((c[0] - a[0]) * s[1] - (c[1] - a[1]) * s[0]) / den
  const u = ((c[0] - a[0]) * r[1] - (c[1] - a[1]) * r[0]) / den
  if (t < -1e-6 || t > 1 + 1e-6 || u < -1e-6 || u > 1 + 1e-6) return null
  return [a[0] + r[0] * t, a[1] + r[1] * t]
}

const mode = (vals, d) => {
  if (!vals.length) return d
  const c = new Map()
  vals.forEach((v) => c.set(v, (c.get(v) || 0) + 1))
  return [...c.entries()].sort((p, q) => q[1] - p[1])[0][0]
}

export function generateStructure(drawing, opts = {}) {
  const els = drawing.elements.filter((e) => !e.hidden)
  const existing = els.filter((e) => STRUCTURE_TYPES.includes(e.type))
  const levels = [...new Set(els.filter((e) => e.type === 'room' || e.type === 'wall').map(levelOf))].sort()
  const floors = levels.length || 1
  const maxSpan = opts.maxSpan ?? 4.5
  const cols = existing.filter((e) => e.type === 'column')
  const colW = opts.colW ?? mode(cols.map((c) => num(c.w)), floors > 2 ? 0.3 : 0.23)
  const colH = opts.colH ?? mode(cols.map((c) => num(c.h)), floors > 2 ? 0.45 : 0.3)
  const beams = existing.filter((e) => e.type === 'beam')
  const beamW = mode(beams.map((b) => num(b.width, 0.23)), 0.23)
  const beamD = mode(beams.map((b) => num(b.depth, 0.45)), maxSpan > 4 ? 0.45 : 0.38)
  const ftg = existing.filter((e) => e.type === 'footing')
  const ftgSize = opts.footing ?? mode(ftg.map((f) => num(f.w)), Math.min(2.4, 1.2 + 0.3 * (floors - 1)))
  const ftgDepth = mode(ftg.map((f) => num(f.depth, 1.5)), 1.5)

  const ops = existing.map((e) => ({ op: 'delete', id: e.id }))
  const footNodes = new Map()
  const key = ([x, y]) => `${Math.round(x * 20)}|${Math.round(y * 20)}`
  let ci = 0, bi = 0

  for (const level of levels) {
    const segs = wallSegments(els.filter((e) => levelOf(e) === level && (e.type === 'room' || e.type === 'wall')), drawing.settings)
      .map((s) => [s.a, s.b])
      .filter(([a, b]) => Math.hypot(b[0] - a[0], b[1] - a[1]) > 0.3)
    const nodes = new Map()
    const addNode = (p) => { const k = key(p); if (!nodes.has(k)) nodes.set(k, [r3(p[0]), r3(p[1])]); return k }
    segs.forEach(([a, b]) => { addNode(a); addNode(b) })
    for (let i = 0; i < segs.length; i++) for (let j = i + 1; j < segs.length; j++) {
      const p = segIntersection(segs[i], segs[j])
      if (p) addNode(p)
    }
    const beamKeys = new Set()
    for (const [a, b] of segs) {
      const len = Math.hypot(b[0] - a[0], b[1] - a[1])
      const ux = (b[0] - a[0]) / len, uy = (b[1] - a[1]) / len
      let on = [...nodes.values()]
        .map((p) => ({ p, t: (p[0] - a[0]) * ux + (p[1] - a[1]) * uy, d: Math.abs((p[0] - a[0]) * uy - (p[1] - a[1]) * ux) }))
        .filter((n) => n.d < 0.05 && n.t > -0.05 && n.t < len + 0.05)
        .sort((p, q) => p.t - q.t)
      // split long spans
      const extra = []
      for (let i = 0; i < on.length - 1; i++) {
        const gap = on[i + 1].t - on[i].t
        const parts = Math.ceil(gap / maxSpan - 1e-6)
        for (let k = 1; k < parts; k++) {
          const t = on[i].t + (gap * k) / parts
          const p = [a[0] + ux * t, a[1] + uy * t]
          addNode(p)
          extra.push({ p: nodes.get(key(p)), t })
        }
      }
      on = [...on, ...extra].sort((p, q) => p.t - q.t)
      for (let i = 0; i < on.length - 1; i++) {
        const p = on[i].p, q = on[i + 1].p
        if (Math.hypot(q[0] - p[0], q[1] - p[1]) < 0.3) continue
        const bk = [key(p), key(q)].sort().join('/')
        if (beamKeys.has(bk)) continue
        beamKeys.add(bk)
        bi += 1
        ops.push({ op: 'add', element: { id: `beam-${bi}`, type: 'beam', level, x1: p[0], y1: p[1], x2: q[0], y2: q[1], width: beamW, depth: beamD } })
      }
    }
    for (const [k, [x, y]] of nodes) {
      ci += 1
      ops.push({ op: 'add', element: { id: `col-${ci}`, type: 'column', tag: `C${ci}`, level, x: r3(x - colW / 2), y: r3(y - colH / 2), w: colW, h: colH } })
      if (!footNodes.has(k)) footNodes.set(k, [x, y])
    }
  }
  let fi = 0
  for (const [x, y] of footNodes.values()) {
    fi += 1
    ops.push({ op: 'add', element: { id: `ftg-${fi}`, type: 'footing', tag: `F${fi}`, level: 0, x: r3(x - ftgSize / 2), y: r3(y - ftgSize / 2), w: ftgSize, h: ftgSize, depth: ftgDepth } })
  }
  ops.push({ op: 'settings', settings: { show_structure: true } })
  return { operations: ops, columns: ci, beams: bi, footings: fi }
}

// ---------------------------------------------------------------------------
// Structure check: plain-language issues, each pointing at the members involved.
// ---------------------------------------------------------------------------
const center = (el) => [num(el.x) + num(el.w, 0.23) / 2, num(el.y) + num(el.h, 0.3) / 2]
function distToSeg([px, py], [ax, ay], [bx, by]) {
  const dx = bx - ax, dy = by - ay
  const L = dx * dx + dy * dy || 1
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / L))
  return Math.hypot(px - (ax + dx * t), py - (ay + dy * t))
}

export function structureCheck(drawing) {
  const els = drawing.elements.filter((e) => !e.hidden)
  const cols = els.filter((e) => e.type === 'column')
  const beams = els.filter((e) => e.type === 'beam')
  const foots = els.filter((e) => e.type === 'footing')
  const issues = []
  if (!cols.length && !beams.length) return { issues, stats: { columns: 0, beams: 0, footings: 0, maxSpan: 0 }, ok: false }
  const segsBy = new Map()
  const segsFor = (level) => {
    if (!segsBy.has(level)) segsBy.set(level, wallSegments(els.filter((e) => levelOf(e) === level && (e.type === 'room' || e.type === 'wall')), drawing.settings))
    return segsBy.get(level)
  }
  const name = (c) => c.tag || c.id
  for (const c of cols) {
    const p = center(c)
    const segs = segsFor(levelOf(c))
    if (segs.length && !segs.some((s) => distToSeg(p, s.a, s.b) < 0.3)) {
      issues.push({ level: 'warning', text: `Column ${name(c)} is not on a wall. It will stand inside a room.`, ids: [c.id] })
    }
    if (levelOf(c) === 0) {
      if (foots.length && !foots.some((f) => p[0] >= num(f.x) - 0.05 && p[0] <= num(f.x) + num(f.w) + 0.05 && p[1] >= num(f.y) - 0.05 && p[1] <= num(f.y) + num(f.h) + 0.05)) {
        issues.push({ level: 'error', text: `Column ${name(c)} has no footing under it.`, ids: [c.id] })
      }
    } else if (!cols.some((d) => levelOf(d) === levelOf(c) - 1 && Math.hypot(center(d)[0] - p[0], center(d)[1] - p[1]) < 0.3)) {
      issues.push({ level: 'error', text: `Column ${name(c)} on floor ${levelOf(c)} has no column below it (floating column).`, ids: [c.id] })
    }
  }
  let maxSpan = 0
  for (const b of beams) {
    const span = Math.hypot(num(b.x2) - num(b.x1), num(b.y2) - num(b.y1))
    maxSpan = Math.max(maxSpan, span)
    const depth = num(b.depth, 0.45)
    if (span > 5.5) issues.push({ level: 'error', text: `Beam ${b.tag || b.id} spans ${span.toFixed(1)} m. Add a column midway or use a much deeper beam.`, ids: [b.id] })
    else if (depth < span / 12) issues.push({ level: 'warning', text: `Beam ${b.tag || b.id} is ${Math.round(depth * 1000)} mm deep for a ${span.toFixed(1)} m span; about ${Math.ceil((span / 12) * 20) * 50} mm is safer.`, ids: [b.id] })
    const segs = segsFor(levelOf(b))
    const mid = [(num(b.x1) + num(b.x2)) / 2, (num(b.y1) + num(b.y2)) / 2]
    if (segs.length && !segs.some((s) => distToSeg(mid, s.a, s.b) < 0.3)) issues.push({ level: 'info', text: `Beam ${b.tag || b.id} is not under a wall (fine for open spans, but check it).`, ids: [b.id] })
  }
  // wall corners without a column
  for (const level of new Set(cols.map(levelOf))) {
    const lc = cols.filter((c) => levelOf(c) === level).map(center)
    const corners = new Map()
    for (const s of segsFor(level)) for (const p of [s.a, s.b]) corners.set(`${Math.round(p[0] * 10)}|${Math.round(p[1] * 10)}`, p)
    const bare = [...corners.values()].filter((p) => !lc.some((q) => Math.hypot(q[0] - p[0], q[1] - p[1]) < 0.4))
    if (bare.length) issues.push({ level: 'warning', text: `${bare.length} wall corner${bare.length > 1 ? 's' : ''} on floor ${level} ${bare.length > 1 ? 'have' : 'has'} no column.`, ids: [] })
  }
  for (const f of foots) {
    const inside = cols.some((c) => levelOf(c) === 0 && (() => { const [x, y] = center(c); return x >= num(f.x) && x <= num(f.x) + num(f.w) && y >= num(f.y) && y <= num(f.y) + num(f.h) })())
    if (!inside) issues.push({ level: 'info', text: `Footing ${f.tag || f.id} has no column on it.`, ids: [f.id] })
  }
  const order = { error: 0, warning: 1, info: 2 }
  issues.sort((a, b) => order[a.level] - order[b.level])
  return { issues, stats: { columns: cols.length, beams: beams.length, footings: foots.length, maxSpan }, ok: !issues.some((i) => i.level !== 'info') }
}
