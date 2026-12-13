// Core drawing model: element catalogue, operations, geometry helpers.
// Units are meters; plan x → right, plan y → down.

export const DEFAULT_SETTINGS = {
  wall_height: 3,
  wall_thickness: 0.2,
  wall_color: '#f4f1ea',
  ground_color: '#9cc27a',
  show_roof: false,
  roof_color: '#9a5b3f',
  roof_style: 'flat',
  time_of_day: 14,
  sky: 'day',
  active_level: 0,
  style: '',
  exterior_material: 'plaster',
  roof_material: 'tiles',
  north_angle: 0,
  show_structure: false,
  month: new Date().getMonth() + 1,
  weather: 'clear',
  season: 'auto',
}

export const emptyDrawing = () => ({
  name: 'My first design',
  units: 'm',
  settings: { ...DEFAULT_SETTINGS },
  elements: [],
})

export const RECT_TYPES = ['site', 'room', 'stair', 'furniture', 'lawn', 'garden_bed', 'pool', 'path', 'column', 'footing']
export const LINE_TYPES = ['wall', 'hedge', 'fence', 'dimension', 'beam']
export const STRUCTURE_TYPES = ['column', 'beam', 'footing']
export const OPENING_TYPES = ['door', 'window']
export const CIRCLE_TYPES = ['tree', 'shrub']
export const LANDSCAPE_TYPES = ['tree', 'shrub', 'lawn', 'garden_bed', 'hedge', 'pool', 'path', 'fence']

export const FLOOR_COLORS = {
  wood: '#c89f6e',
  tile: '#e6e2da',
  marble: '#f2f0ec',
  carpet: '#b9a89a',
  concrete: '#b7b5b0',
  stone: '#a8a39a',
  terrazzo: '#d9d3c7',
  herringbone: '#b98a5a',
}

export const PATH_COLORS = {
  paving: '#c9c3b8',
  gravel: '#d2c7ad',
  wood: '#a87b4f',
  concrete: '#bdbab4',
  brick: '#b5643f',
}

export const FURNITURE_KINDS = {
  bed: { w: 1.6, h: 2.0, z: 0.55, color: '#e8dccb' },
  sofa: { w: 2.2, h: 0.9, z: 0.85, color: '#7d8fa6' },
  table: { w: 1.6, h: 0.9, z: 0.75, color: '#a0754d' },
  chair: { w: 0.5, h: 0.5, z: 0.9, color: '#8a6a4a' },
  desk: { w: 1.4, h: 0.7, z: 0.75, color: '#a0754d' },
  wardrobe: { w: 1.8, h: 0.6, z: 2.1, color: '#b89772' },
  toilet: { w: 0.4, h: 0.7, z: 0.4, color: '#ffffff' },
  sink: { w: 0.6, h: 0.45, z: 0.85, color: '#ffffff' },
  shower: { w: 0.9, h: 0.9, z: 0.05, color: '#d7e7ef' },
  bathtub: { w: 1.7, h: 0.75, z: 0.55, color: '#ffffff' },
  kitchen_counter: { w: 2.4, h: 0.6, z: 0.9, color: '#d9d4cc' },
  stove: { w: 0.6, h: 0.6, z: 0.9, color: '#3a3a3a' },
  fridge: { w: 0.7, h: 0.7, z: 1.8, color: '#e3e6e8' },
  tv: { w: 1.4, h: 0.4, z: 0.6, color: '#2b2b2b' },
  bookshelf: { w: 1.2, h: 0.35, z: 2.0, color: '#8a6a4a' },
  plant_pot: { w: 0.5, h: 0.5, z: 0.9, color: '#4f8a3c' },
  car: { w: 1.9, h: 4.6, z: 1.45, color: '#5470a8' },
  armchair: { w: 0.85, h: 0.85, z: 0.85, color: '#c48a5a' },
  coffee_table: { w: 1.1, h: 0.6, z: 0.42, color: '#7a5a3d' },
  nightstand: { w: 0.5, h: 0.4, z: 0.55, color: '#a0754d' },
  dresser: { w: 1.2, h: 0.5, z: 0.85, color: '#a0754d' },
  rug: { w: 2.0, h: 1.4, z: 0.01, color: '#b8a48a' },
  floor_lamp: { w: 0.4, h: 0.4, z: 1.6, color: '#e9d9b5' },
  kitchen_island: { w: 1.8, h: 0.9, z: 0.9, color: '#e7e2da' },
  washing_machine: { w: 0.6, h: 0.6, z: 0.85, color: '#eef0f2' },
}

export const ROOM_PALETTE = ['#f6e7c1', '#dbe9f6', '#e4f2dc', '#f6dede', '#ece0f5', '#fdf0d5', '#e0f0ee']

export const levelOf = (el) => el.level ?? 0
export const num = (v, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : Number.isFinite(+v) && v !== '' && v !== null ? +v : d)
export const round = (v, step = 0.05) => Math.round(v / step) * step
export const fmt = (v) => (Math.round(v * 100) / 100).toString()

let counter = 0
export function uid(prefix = 'el', existing = new Set()) {
  let id
  do {
    counter += 1
    id = `${prefix}-${Date.now().toString(36).slice(-4)}${counter}`
  } while (existing.has(id))
  return id
}

export function uniqueId(base, existing) {
  if (!existing.has(base)) return base
  let i = 2
  while (existing.has(`${base}-${i}`)) i += 1
  return `${base}-${i}`
}

// ---------------------------------------------------------------------------
// Element defaults (used by the drawing tools)
// ---------------------------------------------------------------------------
export function makeElement(type, props, drawing) {
  const existing = new Set(drawing.elements.map((e) => e.id))
  const level = drawing.settings?.active_level ?? 0
  const base = { id: uid(type, existing), type, level }
  const roomCount = drawing.elements.filter((e) => e.type === 'room').length
  switch (type) {
    case 'room':
      return { ...base, name: `Room ${roomCount + 1}`, color: ROOM_PALETTE[roomCount % ROOM_PALETTE.length], floor: 'wood', ...props }
    case 'wall':
      return { ...base, thickness: drawing.settings?.wall_thickness ?? 0.2, ...props }
    case 'door':
      return { ...base, width: 0.9, rotation: 0, swing: 'left', ...props }
    case 'window':
      return { ...base, width: 1.5, rotation: 0, ...props }
    case 'tree':
      return { ...base, level: 0, radius: 1.8, kind: 'deciduous', ...props }
    case 'shrub':
      return { ...base, level: 0, radius: 0.6, ...props }
    case 'hedge':
      return { ...base, level: 0, height: 1.2, thickness: 0.6, ...props }
    case 'fence':
      return { ...base, level: 0, height: 1.6, ...props }
    case 'path':
      return { ...base, level: 0, material: 'paving', ...props }
    case 'lawn':
    case 'garden_bed':
    case 'pool':
    case 'site':
      return { ...base, level: 0, ...props }
    case 'furniture': {
      const kind = props.kind || 'bed'
      const k = FURNITURE_KINDS[kind] || FURNITURE_KINDS.bed
      return { ...base, kind, w: k.w, h: k.h, rotation: 0, ...props }
    }
    case 'stair':
      return { ...base, steps: 16, rotation: 0, ...props }
    case 'text':
      return { ...base, text: 'Label', size: 0.4, ...props }
    case 'column':
      return { ...base, w: 0.23, h: 0.3, ...props }
    case 'beam':
      return { ...base, width: 0.23, depth: 0.45, ...props }
    case 'footing':
      return { ...base, level: 0, depth: 1.5, ...props }
    default:
      return { ...base, ...props }
  }
}

// ---------------------------------------------------------------------------
// Geometry
// ---------------------------------------------------------------------------
export function bounds(el) {
  const t = el.type
  if (RECT_TYPES.includes(t)) return { x: num(el.x), y: num(el.y), w: num(el.w, 1), h: num(el.h, 1) }
  if (LINE_TYPES.includes(t)) {
    const x = Math.min(num(el.x1), num(el.x2))
    const y = Math.min(num(el.y1), num(el.y2))
    return { x, y, w: Math.abs(num(el.x2) - num(el.x1)), h: Math.abs(num(el.y2) - num(el.y1)) }
  }
  if (CIRCLE_TYPES.includes(t)) {
    const r = num(el.radius, 1)
    return { x: num(el.x) - r, y: num(el.y) - r, w: 2 * r, h: 2 * r }
  }
  if (OPENING_TYPES.includes(t)) {
    const [a, b] = openingEnds(el)
    return { x: Math.min(a[0], b[0]), y: Math.min(a[1], b[1]), w: Math.abs(b[0] - a[0]), h: Math.abs(b[1] - a[1]) }
  }
  return { x: num(el.x), y: num(el.y), w: 1, h: 0.4 }
}

export function drawingBounds(elements) {
  if (!elements.length) return { x: 0, y: 0, w: 20, h: 15 }
  let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity
  for (const el of elements) {
    const b = bounds(el)
    x1 = Math.min(x1, b.x); y1 = Math.min(y1, b.y)
    x2 = Math.max(x2, b.x + b.w); y2 = Math.max(y2, b.y + b.h)
  }
  return { x: x1, y: y1, w: Math.max(x2 - x1, 1), h: Math.max(y2 - y1, 1) }
}

export function openingEnds(el) {
  const a = (num(el.rotation) * Math.PI) / 180
  const w = num(el.width, 0.9)
  const x = num(el.x), y = num(el.y)
  return [[x, y], [x + Math.cos(a) * w, y + Math.sin(a) * w]]
}

export function translate(el, dx, dy) {
  const out = { ...el }
  if (LINE_TYPES.includes(el.type)) {
    out.x1 = num(el.x1) + dx; out.x2 = num(el.x2) + dx
    out.y1 = num(el.y1) + dy; out.y2 = num(el.y2) + dy
  } else {
    out.x = num(el.x) + dx; out.y = num(el.y) + dy
  }
  return out
}

export const area = (el) => num(el.w) * num(el.h)

// Wall segments for 3D/2D: room edges (deduplicated) + free walls.
// Returns [{ a:[x,y], b:[x,y], thickness, height, color, level, ids:[...] }]
export function wallSegments(elements, settings) {
  const s = { ...DEFAULT_SETTINGS, ...settings }
  const segs = []
  const horizontal = new Map()
  const vertical = new Map()
  const key = (lvl, v) => `${lvl}|${Math.round(v * 100)}`
  const add = (map, lvl, line, from, to, room) => {
    const k = key(lvl, line)
    if (!map.has(k)) map.set(k, { lvl, line, spans: [] })
    map.get(k).spans.push({ from: Math.min(from, to), to: Math.max(from, to), room })
  }
  for (const r of elements) {
    if (r.type !== 'room') continue
    const x = num(r.x), y = num(r.y), w = num(r.w), h = num(r.h)
    const lvl = levelOf(r)
    add(horizontal, lvl, y, x, x + w, r)
    add(horizontal, lvl, y + h, x, x + w, r)
    add(vertical, lvl, x, y, y + h, r)
    add(vertical, lvl, x + w, y, y + h, r)
  }
  const merge = (map, isH) => {
    for (const { lvl, line, spans } of map.values()) {
      spans.sort((p, q) => p.from - q.from)
      let cur = null
      for (const sp of spans) {
        if (cur && sp.from <= cur.to + 1e-3) {
          cur.to = Math.max(cur.to, sp.to)
          cur.rooms.push(sp.room)
        } else {
          if (cur) segs.push(cur)
          cur = { from: sp.from, to: sp.to, rooms: [sp.room], lvl, line, isH }
        }
      }
      if (cur) segs.push(cur)
    }
  }
  merge(horizontal, true)
  merge(vertical, false)
  const out = segs.map((sg) => {
    const room = sg.rooms.find((r) => r.wall_color) || sg.rooms[0]
    return {
      a: sg.isH ? [sg.from, sg.line] : [sg.line, sg.from],
      b: sg.isH ? [sg.to, sg.line] : [sg.line, sg.to],
      thickness: s.wall_thickness,
      height: Math.max(...sg.rooms.map((r) => num(r.height, s.wall_height))),
      color: room.wall_color || s.wall_color,
      level: sg.lvl,
      ids: sg.rooms.map((r) => r.id),
    }
  })
  for (const w of elements) {
    if (w.type !== 'wall') continue
    out.push({
      a: [num(w.x1), num(w.y1)],
      b: [num(w.x2), num(w.y2)],
      thickness: num(w.thickness, s.wall_thickness),
      height: num(w.height, s.wall_height),
      color: w.color || s.wall_color,
      level: levelOf(w),
      ids: [w.id],
    })
  }
  return out
}

// Openings (doors/windows) lying on a segment, as [t0,t1] distances along it.
export function openingsOnSegment(seg, elements) {
  const [ax, ay] = seg.a
  const [bx, by] = seg.b
  const len = Math.hypot(bx - ax, by - ay)
  if (len < 1e-6) return []
  const ux = (bx - ax) / len, uy = (by - ay) / len
  const tol = Math.max(seg.thickness, 0.15)
  const res = []
  for (const el of elements) {
    if (!OPENING_TYPES.includes(el.type) || levelOf(el) !== seg.level) continue
    const [p, q] = openingEnds(el)
    const dist = (pt) => Math.abs((pt[0] - ax) * uy - (pt[1] - ay) * ux)
    if (dist(p) > tol || dist(q) > tol) continue
    let t0 = (p[0] - ax) * ux + (p[1] - ay) * uy
    let t1 = (q[0] - ax) * ux + (q[1] - ay) * uy
    if (t0 > t1) [t0, t1] = [t1, t0]
    if (t1 < 0.01 || t0 > len - 0.01) continue
    res.push({ el, t0: Math.max(0, t0), t1: Math.min(len, t1) })
  }
  return res.sort((p, q) => p.t0 - q.t0)
}

// Snap a door/window click to the closest wall line on the given level.
export function snapOpening(px, py, elements, settings, level) {
  let best = null
  for (const seg of wallSegments(elements.filter((e) => levelOf(e) === level), settings)) {
    const [ax, ay] = seg.a, [bx, by] = seg.b
    const len = Math.hypot(bx - ax, by - ay)
    if (len < 0.2) continue
    const ux = (bx - ax) / len, uy = (by - ay) / len
    const t = Math.max(0, Math.min(len, (px - ax) * ux + (py - ay) * uy))
    const cx = ax + ux * t, cy = ay + uy * t
    const d = Math.hypot(px - cx, py - cy)
    if (d < 0.8 && (!best || d < best.d)) best = { d, cx, cy, ux, uy, len, t, ax, ay }
  }
  return best
}

// ---------------------------------------------------------------------------
// Operations (shared by chat + UI)
// ---------------------------------------------------------------------------
export function applyOperations(drawing, operations) {
  let elements = [...drawing.elements]
  let settings = { ...DEFAULT_SETTINGS, ...drawing.settings }
  let name = drawing.name
  const ui = {}
  const notes = []
  const ids = () => new Set(elements.map((e) => e.id))
  const idx = (id) => elements.findIndex((e) => e.id === id)

  for (const op of operations || []) {
    switch (op.op) {
      case 'clear':
        elements = []
        break
      case 'add': {
        if (!op.element || !op.element.type) { notes.push('Skipped an add without an element'); break }
        const el = { ...op.element }
        el.id = uniqueId(String(el.id || uid(el.type, ids())), ids())
        elements.push(el)
        break
      }
      case 'update': {
        const i = idx(op.id)
        if (i < 0) { notes.push(`No element "${op.id}" to update`); break }
        const changes = { ...(op.changes || {}) }
        delete changes.id
        elements[i] = { ...elements[i], ...changes }
        break
      }
      case 'move': {
        const i = idx(op.id)
        if (i < 0) { notes.push(`No element "${op.id}" to move`); break }
        elements[i] = translate(elements[i], num(op.dx), num(op.dy))
        break
      }
      case 'duplicate': {
        const i = idx(op.id)
        if (i < 0) { notes.push(`No element "${op.id}" to duplicate`); break }
        const copy = translate(elements[i], num(op.dx, 1), num(op.dy, 1))
        copy.id = uniqueId(op.new_id || `${elements[i].id}-copy`, ids())
        elements.push(copy)
        break
      }
      case 'delete': {
        const i = idx(op.id)
        if (i < 0) { notes.push(`No element "${op.id}" to delete`); break }
        elements.splice(i, 1)
        break
      }
      case 'settings': {
        const next = { ...(op.settings || {}) }
        if (typeof next.name === 'string') { name = next.name; delete next.name }
        settings = { ...settings, ...next }
        if (next.active_level !== undefined) ui.level = num(next.active_level)
        break
      }
      case 'set_location':
        if (op.location) ui.location = op.location
        break
      case 'view':
        if (op.mode) ui.view = op.mode
        if (op.camera) { ui.camera = op.camera; ui.view = op.mode || '3d' }
        break
      case 'action':
        if (op.action) (ui.actions ||= []).push({ action: op.action, args: op.args || {} })
        break
      default:
        notes.push(`Unknown operation "${op.op}"`)
    }
  }
  return { drawing: { ...drawing, name, settings, elements }, ui, notes }
}

export function describe(el) {
  if (!el) return ''
  switch (el.type) {
    case 'room': return `${el.name || 'Room'} (${fmt(num(el.w))}×${fmt(num(el.h))} m, ${fmt(area(el))} m²)`
    case 'furniture': return `${(el.kind || 'furniture').replace('_', ' ')}`
    case 'tree': return `${el.kind || ''} tree`.trim()
    case 'text': return `label "${el.text}"`
    case 'column': return `column ${fmt(num(el.w) * 1000)}×${fmt(num(el.h) * 1000)} mm`
    case 'beam': return `beam ${fmt(num(el.width, 0.23) * 1000)}×${fmt(num(el.depth, 0.45) * 1000)} mm`
    case 'footing': return `footing ${fmt(num(el.w))}×${fmt(num(el.h))} m`
    default: return el.type.replace('_', ' ')
  }
}

// Construction order used by the "watch it being built" animation.
export const BUILD_STAGES = [
  ['footing', 'Foundations'],
  ['column', 'Columns'],
  ['floor', 'Plinth & floors'],
  ['wall', 'Walls'],
  ['beam', 'Beams & slabs'],
  ['opening', 'Doors & windows'],
  ['roof', 'Roof'],
  ['interior', 'Interiors'],
  ['landscape', 'Landscaping'],
]
export function buildStage(type) {
  switch (type) {
    case 'footing': return 0
    case 'column': return 1
    case 'room': case 'stair': return 2
    case 'wall': return 3
    case 'beam': return 4
    case 'door': case 'window': return 5
    case 'roof': return 6
    case 'furniture': return 7
    default: return LANDSCAPE_TYPES.includes(type) ? 8 : 8
  }
}
