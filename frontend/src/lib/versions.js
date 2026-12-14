// Named versions (snapshots) of the design, kept in the browser, and a diff between two drawings.
import { levelOf, num } from './drawing'

const KEY = 'archgenerate:versions'
const MAX = 40

export function loadVersions() {
  try { const v = JSON.parse(localStorage.getItem(KEY) || '[]'); return Array.isArray(v) ? v : [] } catch { return [] }
}
export function storeVersions(list) {
  let l = list.slice(0, MAX)
  // localStorage is small: drop the oldest until it fits
  while (l.length) {
    try { localStorage.setItem(KEY, JSON.stringify(l)); return l } catch { l = l.slice(0, -1) }
  }
  try { localStorage.removeItem(KEY) } catch { /* ignore */ }
  return l
}
export function makeVersion(drawing, name) {
  const at = new Date()
  return { id: `v${at.getTime().toString(36)}`, name: (name || '').trim() || `Version ${at.toLocaleString()}`, at: at.toISOString(), drawing: JSON.parse(JSON.stringify(drawing)) }
}

const IGNORE = new Set(['id'])
const same = (a, b) => (typeof a === 'number' && typeof b === 'number' ? Math.abs(a - b) < 1e-6 : JSON.stringify(a) === JSON.stringify(b))
const floorArea = (d) => d.elements.filter((e) => e.type === 'room' && !e.hidden).reduce((t, r) => t + num(r.w) * num(r.h), 0)
export const labelOf = (el) => el.name || el.label || el.text || (el.kind ? el.kind.replace(/_/g, ' ') : '') || el.type

/** Differences going from `a` (older) to `b` (newer). */
export function diffDrawings(a, b) {
  const A = new Map(a.elements.map((e) => [e.id, e])), B = new Map(b.elements.map((e) => [e.id, e]))
  const added = b.elements.filter((e) => !A.has(e.id))
  const removed = a.elements.filter((e) => !B.has(e.id))
  const changed = []
  for (const e of b.elements) {
    const old = A.get(e.id)
    if (!old) continue
    const fields = [...new Set([...Object.keys(old), ...Object.keys(e)])].filter((k) => !IGNORE.has(k) && !same(old[k], e[k]))
    if (fields.length) changed.push({ el: e, before: old, fields })
  }
  const sa = a.settings || {}, sb = b.settings || {}
  const settings = [...new Set([...Object.keys(sa), ...Object.keys(sb)])].filter((k) => k !== 'active_level' && !same(sa[k], sb[k]))
  const roomsA = a.elements.filter((e) => e.type === 'room').length, roomsB = b.elements.filter((e) => e.type === 'room').length
  const levels = (d) => new Set(d.elements.filter((e) => e.type === 'room').map(levelOf)).size
  return {
    added, removed, changed, settings,
    renamed: a.name !== b.name ? [a.name, b.name] : null,
    stats: { area: [floorArea(a), floorArea(b)], rooms: [roomsA, roomsB], elements: [a.elements.length, b.elements.length], floors: [levels(a), levels(b)] },
    empty: !added.length && !removed.length && !changed.length && !settings.length && a.name === b.name,
  }
}
