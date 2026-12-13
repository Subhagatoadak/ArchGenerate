// Multi-element editing: align, distribute, rotate, clipboard, bulk fields.
import { LINE_TYPES, OPENING_TYPES, RECT_TYPES, bounds, levelOf, num, translate, uid } from './drawing'

const r3 = (v) => Math.round(v * 1000) / 1000

/** Align elements' bounding boxes: left | hcenter | right | top | vcenter | bottom */
export function alignOps(els, how) {
  if (els.length < 2) return []
  const bs = els.map(bounds)
  const minX = Math.min(...bs.map((b) => b.x)), maxX = Math.max(...bs.map((b) => b.x + b.w))
  const minY = Math.min(...bs.map((b) => b.y)), maxY = Math.max(...bs.map((b) => b.y + b.h))
  return els.map((el, i) => {
    const b = bs[i]
    let dx = 0, dy = 0
    if (how === 'left') dx = minX - b.x
    if (how === 'right') dx = maxX - (b.x + b.w)
    if (how === 'hcenter') dx = (minX + maxX) / 2 - (b.x + b.w / 2)
    if (how === 'top') dy = minY - b.y
    if (how === 'bottom') dy = maxY - (b.y + b.h)
    if (how === 'vcenter') dy = (minY + maxY) / 2 - (b.y + b.h / 2)
    return { op: 'move', id: el.id, dx: r3(dx), dy: r3(dy) }
  }).filter((o) => o.dx || o.dy)
}

/** Equal gaps between elements along x ('h') or y ('v'). */
export function distributeOps(els, axis = 'h') {
  if (els.length < 3) return []
  const items = els.map((el) => ({ el, b: bounds(el) }))
  const pos = (b) => (axis === 'h' ? b.x : b.y)
  const size = (b) => (axis === 'h' ? b.w : b.h)
  items.sort((p, q) => pos(p.b) - pos(q.b))
  const start = pos(items[0].b)
  const end = Math.max(...items.map((i) => pos(i.b) + size(i.b)))
  const gap = (end - start - items.reduce((a, i) => a + size(i.b), 0)) / (items.length - 1)
  let cur = start
  const ops = []
  for (const { el, b } of items) {
    const d = r3(cur - pos(b))
    if (Math.abs(d) > 1e-4) ops.push({ op: 'move', id: el.id, dx: axis === 'h' ? d : 0, dy: axis === 'v' ? d : 0 })
    cur += size(b) + gap
  }
  return ops
}

/** Rotate each element 90° (clockwise) about its own centre. */
export function rotateOps(els, deg = 90) {
  return els.map((el) => {
    if (el.rotation !== undefined || el.type === 'furniture' || el.type === 'stair' || OPENING_TYPES.includes(el.type)) {
      return { op: 'update', id: el.id, changes: { rotation: (num(el.rotation) + deg) % 360 } }
    }
    if (LINE_TYPES.includes(el.type)) {
      const cx = (num(el.x1) + num(el.x2)) / 2, cy = (num(el.y1) + num(el.y2)) / 2
      const rot = (x, y) => [r3(cx - (y - cy)), r3(cy + (x - cx))]
      const [x1, y1] = rot(num(el.x1), num(el.y1)), [x2, y2] = rot(num(el.x2), num(el.y2))
      return { op: 'update', id: el.id, changes: { x1, y1, x2, y2 } }
    }
    if (RECT_TYPES.includes(el.type)) {
      const w = num(el.w, 1), h = num(el.h, 1)
      return { op: 'update', id: el.id, changes: { x: r3(num(el.x) + (w - h) / 2), y: r3(num(el.y) + (h - w) / 2), w: h, h: w } }
    }
    return null
  }).filter(Boolean)
}

/** Copies of elements with fresh ids, offset, optionally moved to another floor. */
export function pasteOps(clip, drawing, { dx = 1, dy = 1, level } = {}) {
  const ids = new Set(drawing.elements.map((e) => e.id))
  return clip.map((el) => {
    const copy = translate(el, dx, dy)
    copy.id = uid(el.type, ids)
    ids.add(copy.id)
    if (level !== undefined && !['tree', 'shrub', 'lawn', 'path', 'pool', 'garden_bed', 'hedge', 'fence', 'site', 'footing'].includes(el.type)) copy.level = level
    delete copy.locked
    return { op: 'add', element: copy }
  })
}

/** Fields that make sense to edit on several elements at once. */
const BULK = {
  color: 'color', wall_color: 'color', floor: 'select', material: 'select', height: 'number', level: 'number',
  thickness: 'number', radius: 'number', kind: 'select', roof: 'select', width: 'number', depth: 'number', w: 'number', h: 'number',
}
export function bulkFields(els, fieldsByType) {
  if (!els.length) return []
  const sets = els.map((e) => new Set((fieldsByType[e.type] || []).filter((k) => BULK[k])))
  const [first, ...rest] = sets
  const common = [...first].filter((k) => rest.every((s) => s.has(k)))
  // `kind` only shared when every element is the same type
  return common.filter((k) => k !== 'kind' || new Set(els.map((e) => e.type)).size === 1)
}
export const commonValue = (els, k) => {
  const vals = new Set(els.map((e) => e[k]))
  return vals.size === 1 ? els[0][k] : undefined
}

export const isLandscape = (el) => ['tree', 'shrub', 'lawn', 'garden_bed', 'hedge', 'pool', 'path', 'fence'].includes(el.type)
export const isPickable = (el, level) => !el.hidden && !el.locked && levelOf(el) === level
