// Offline design checks: good-practice rules a designer would check by eye (room sizes,
// daylight, ventilation, doors, stairs, overlaps). Thresholds follow common residential
// guidance (e.g. NBC India / IRC / UK NDSS ballpark values); local codes may differ.
import { DEFAULT_SETTINGS, levelOf, num, openingEnds, openingsOnSegment, wallSegments } from './drawing'
import { fmtArea, fmtLen } from './units'

// name pattern → [label, min area m², min width m, habitable]
const ROOM_RULES = [
  [/master/i, 'Master bedroom', 12, 3.0, true],
  [/bed/i, 'Bedroom', 9.5, 2.4, true],
  [/living|lounge|family|drawing/i, 'Living room', 12, 3.0, true],
  [/dining/i, 'Dining room', 7.5, 2.4, true],
  [/kitchen/i, 'Kitchen', 5, 1.8, true],
  [/study|office|den/i, 'Study', 6, 2.1, true],
  [/bath|shower|ensuite|en-suite/i, 'Bathroom', 2.8, 1.2, false],
  [/toilet|\bwc\b|powder/i, 'Toilet', 1.1, 0.9, false],
  [/corridor|hall|passage|lobby/i, 'Corridor', 0, 0.9, false],
  [/garage|car port|porch/i, 'Garage', 15, 2.8, false],
]
const NON_HABITABLE = /bath|toilet|wc|store|storage|closet|pantry|utility|laundry|corridor|passage|garage|porch|shaft|lobby|stair/i

const ruleFor = (r) => ROOM_RULES.find(([re]) => re.test(r.name || ''))
const inside = (px, py, r, pad = 0) => px >= num(r.x) - pad && px <= num(r.x) + num(r.w) + pad && py >= num(r.y) - pad && py <= num(r.y) + num(r.h) + pad

/** Openings lying on a room's boundary. */
function openingsOf(room, els, tol = 0.2) {
  const x0 = num(room.x), y0 = num(room.y), x1 = x0 + num(room.w), y1 = y0 + num(room.h)
  return els.filter((o) => {
    if ((o.type !== 'door' && o.type !== 'window') || levelOf(o) !== levelOf(room)) return false
    const [a, b] = openingEnds(o)
    const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2
    const onV = (Math.abs(mx - x0) < tol || Math.abs(mx - x1) < tol) && my > y0 - tol && my < y1 + tol
    const onH = (Math.abs(my - y0) < tol || Math.abs(my - y1) < tol) && mx > x0 - tol && mx < x1 + tol
    return onV || onH
  })
}

/**
 * Run every check. Returns { items: [{id, severity, category, title, detail, ids, fix?}], score, counts }.
 * fix: { label, operations } that the UI can apply directly.
 */
export function designChecks(drawing) {
  const s = { ...DEFAULT_SETTINGS, ...drawing.settings }
  const unit = s.units || drawing.units || 'm'
  const H = num(s.wall_height, 3)
  const els = drawing.elements.filter((e) => !e.hidden)
  const rooms = els.filter((e) => e.type === 'room')
  const items = []
  const push = (severity, category, title, detail, ids = [], fix) => items.push({ id: `${category}-${items.length}`, severity, category, title, detail, ids, ...(fix ? { fix } : {}) })
  const L = (v) => fmtLen(v, unit)
  const A = (v) => fmtArea(v, unit)

  // room sizes
  for (const r of rooms) {
    const rule = ruleFor(r)
    const w = Math.min(num(r.w), num(r.h)), a = num(r.w) * num(r.h)
    if (!rule) { if (a < 4 && !NON_HABITABLE.test(r.name || '')) push('warn', 'Room sizes', `${r.name || 'Room'} is very small`, `${A(a)}: most habitable rooms need at least ${A(7)}.`, [r.id]); continue }
    const [, label, minA, minW] = rule
    if (minA && a < minA - 0.05) push(a < minA * 0.8 ? 'error' : 'warn', 'Room sizes', `${r.name} is smaller than a typical ${label.toLowerCase()}`, `${A(a)}; aim for at least ${A(minA)}.`, [r.id])
    if (w < minW - 0.02) push('warn', 'Room sizes', `${r.name} is narrow`, `${L(w)} wide; a ${label.toLowerCase()} usually needs ${L(minW)} or more.`, [r.id])
  }

  // daylight & ventilation
  for (const r of rooms) {
    if (NON_HABITABLE.test(r.name || '')) {
      if (/bath|toilet|wc|shower/i.test(r.name || '') && !openingsOf(r, els).some((o) => o.type === 'window')) {
        push('info', 'Daylight & air', `${r.name} has no window`, 'Provide a small window or a mechanical exhaust fan for ventilation.', [r.id])
      }
      continue
    }
    const a = num(r.w) * num(r.h)
    const glaz = openingsOf(r, els).filter((o) => o.type === 'window').reduce((t, o) => t + num(o.width, 1.5) * num(o.height, 1.3), 0)
    const ratio = a ? glaz / a : 0
    if (ratio === 0) push('error', 'Daylight & air', `${r.name || 'Room'} has no windows`, `Habitable rooms need natural light: about ${A(a * 0.1)} of glazing (10% of the floor).`, [r.id], windowFix(r, els, s, a))
    else if (ratio < 0.1) push('warn', 'Daylight & air', `${r.name || 'Room'} may be dark`, `Windows are ${Math.floor(ratio * 100)}% of the floor area; aim for 10% or more (${A(a * 0.1)}).`, [r.id])
  }

  // access
  for (const r of rooms) {
    const doors = openingsOf(r, els).filter((o) => o.type === 'door')
    if (!doors.length && !/corridor|hall|passage|living|lounge|lobby|dining|kitchen|open|porch|balcony|terrace|deck/i.test(r.name || '')) {
      push('warn', 'Access', `${r.name || 'Room'} has no door`, 'Add a door unless it is deliberately open-plan.', [r.id])
    }
  }
  for (const d of els.filter((e) => e.type === 'door')) {
    const w = num(d.width, 0.9)
    const segs = wallSegments(els.filter((e) => levelOf(e) === levelOf(d)), s)
    const onWall = segs.find((sg) => openingsOnSegment(sg, [d]).length)
    if (!onWall) { push('error', 'Access', 'Door is not in a wall', 'Move it onto a wall so it cuts an opening.', [d.id]); continue }
    const [p, q] = openingEnds(d)
    const len = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1
    const mx = (p[0] + q[0]) / 2, my = (p[1] + q[1]) / 2, nx = (-(q[1] - p[1]) / len) * 0.3, ny = ((q[0] - p[0]) / len) * 0.3
    const inRoom = (x, y) => rooms.some((r) => levelOf(r) === levelOf(d) && inside(x, y, r))
    const external = !inRoom(mx + nx, my + ny) || !inRoom(mx - nx, my - ny)
    if (external && w < 0.9 - 1e-3) push('warn', 'Access', 'Entrance door is narrow', `${L(w)}; main entrances should be at least ${L(0.9)} (wheelchair access ${L(0.85)} clear).`, [d.id], { label: `Widen to ${L(1.0)}`, operations: [{ op: 'update', id: d.id, changes: { width: 1.0 } }] })
    else if (w < 0.75 - 1e-3) push('warn', 'Access', 'Door is narrow', `${L(w)}; internal doors are usually ${L(0.75)}-${L(0.9)}.`, [d.id], { label: `Widen to ${L(0.8)}`, operations: [{ op: 'update', id: d.id, changes: { width: 0.8 } }] })
  }
  for (const wdw of els.filter((e) => e.type === 'window')) {
    const segs = wallSegments(els.filter((e) => levelOf(e) === levelOf(wdw)), s)
    if (!segs.some((sg) => openingsOnSegment(sg, [wdw]).length)) push('error', 'Access', 'Window is not in a wall', 'Move it onto a wall.', [wdw.id])
  }

  // stairs & levels
  const levels = [...new Set(rooms.map(levelOf))].sort((a, b) => a - b)
  const stairs = els.filter((e) => e.type === 'stair')
  if (levels.some((l) => l > 0) && !stairs.length) push('error', 'Stairs', 'Upper floor without a staircase', 'Add a stair on the ground floor to reach the upper floor(s).', [])
  for (const st of stairs) {
    const width = Math.min(num(st.w, 1), num(st.h, 3)), run = Math.max(num(st.w, 1), num(st.h, 3))
    const steps = Math.max(1, num(st.steps, 16))
    const riser = H / steps, going = run / steps
    if (width < 0.9 - 1e-3) push('warn', 'Stairs', 'Stair is narrow', `${L(width)} wide; residential stairs need about ${L(0.9)}-${L(1.0)}.`, [st.id])
    if (riser > 0.19 + 1e-3) push('warn', 'Stairs', 'Steps are steep', `${steps} risers of ${L(riser)} for a ${L(H)} floor; keep risers at or under ${L(0.19)} (${Math.ceil(H / 0.19)} steps).`, [st.id], { label: `Use ${Math.ceil(H / 0.19)} steps`, operations: [{ op: 'update', id: st.id, changes: { steps: Math.ceil(H / 0.19) } }] })
    if (going < 0.25 - 1e-3) push('warn', 'Stairs', 'Treads are short', `${L(going)} per tread; aim for ${L(0.25)} or more. Lengthen the stair to ${L(steps * 0.25)}.`, [st.id])
  }

  // overlaps & placement
  for (let i = 0; i < rooms.length; i++) {
    for (let j = i + 1; j < rooms.length; j++) {
      const a = rooms[i], b = rooms[j]
      if (levelOf(a) !== levelOf(b)) continue
      const ox = Math.min(num(a.x) + num(a.w), num(b.x) + num(b.w)) - Math.max(num(a.x), num(b.x))
      const oy = Math.min(num(a.y) + num(a.h), num(b.y) + num(b.h)) - Math.max(num(a.y), num(b.y))
      if (ox > 0.05 && oy > 0.05) push('error', 'Layout', `${a.name || 'Room'} overlaps ${b.name || 'room'}`, `They share ${A(ox * oy)} of floor. Move or resize one of them.`, [a.id, b.id])
    }
  }
  const site = els.find((e) => e.type === 'site')
  if (site) for (const r of rooms) {
    if (!inside(num(r.x), num(r.y), site, 0.01) || !inside(num(r.x) + num(r.w), num(r.y) + num(r.h), site, 0.01)) push('error', 'Layout', `${r.name || 'Room'} is outside the plot`, 'Keep the building within the site boundary (and its setbacks).', [r.id])
  }
  for (const f of els.filter((e) => e.type === 'furniture' && !['car', 'plant_pot'].includes(e.kind))) {
    const cx = num(f.x) + num(f.w) / 2, cy = num(f.y) + num(f.h) / 2
    if (!rooms.some((r) => levelOf(r) === levelOf(f) && inside(cx, cy, r))) push('info', 'Layout', `${(f.kind || 'Furniture').replace(/_/g, ' ')} is outside every room`, 'It may have been left behind after moving a room.', [f.id])
  }

  const weights = { error: 12, warn: 5, info: 1 }
  const penalty = items.reduce((a, it) => a + weights[it.severity], 0)
  const counts = { error: 0, warn: 0, info: 0 }
  items.forEach((it) => { counts[it.severity] += 1 })
  const order = { error: 0, warn: 1, info: 2 }
  items.sort((a, b) => order[a.severity] - order[b.severity])
  return { items, counts, score: rooms.length ? Math.max(0, Math.round(100 - penalty)) : null }
}

/** Suggest a window on the room's longest external-looking edge. */
function windowFix(room, els, s, area) {
  const x = num(room.x), y = num(room.y), w = num(room.w), h = num(room.h)
  const lvl = levelOf(room)
  const others = els.filter((e) => e.type === 'room' && e.id !== room.id && levelOf(e) === lvl)
  const edges = [
    { len: w, pt: (t) => [x + t, y], rot: 0, out: [0, -0.3] },
    { len: w, pt: (t) => [x + t, y + h], rot: 0, out: [0, 0.3] },
    { len: h, pt: (t) => [x, y + t], rot: 90, out: [-0.3, 0] },
    { len: h, pt: (t) => [x + w, y + t], rot: 90, out: [0.3, 0] },
  ].filter((e) => { const [mx, my] = e.pt(e.len / 2); return !others.some((o) => inside(mx + e.out[0], my + e.out[1], o)) })
  if (!edges.length) return undefined
  const e = edges.sort((a, b) => b.len - a.len)[0]
  const width = Math.min(e.len - 0.6, Math.max(1.2, Math.ceil((area * 0.1) / 1.3 * 10) / 10))
  if (width < 0.6) return undefined
  const [px, py] = e.pt((e.len - width) / 2)
  return { label: 'Add a window', operations: [{ op: 'add', element: { type: 'window', x: Math.round(px * 100) / 100, y: Math.round(py * 100) / 100, width, rotation: e.rot, level: lvl } }] }
}
