import { describe, expect, it } from 'vitest'
import { applyOperations, emptyDrawing, openingsOnSegment, snapOpening, wallSegments } from './drawing'
import { historyReducer, initHistory } from './history'

const base = () => ({
  ...emptyDrawing(),
  elements: [
    { id: 'room-a', type: 'room', name: 'Living', x: 0, y: 0, w: 4, h: 3 },
    { id: 'room-b', type: 'room', name: 'Kitchen', x: 4, y: 0, w: 3, h: 3 },
  ],
})

describe('applyOperations', () => {
  it('adds, updates, moves, duplicates and deletes', () => {
    const { drawing, notes } = applyOperations(base(), [
      { op: 'add', element: { id: 'tree-1', type: 'tree', x: 10, y: 2, radius: 2 } },
      { op: 'update', id: 'room-a', changes: { color: '#abcdef', id: 'hijack' } },
      { op: 'move', id: 'tree-1', dx: 1, dy: -1 },
      { op: 'duplicate', id: 'tree-1', new_id: 'tree-2', dx: 3, dy: 0 },
      { op: 'delete', id: 'room-b' },
    ])
    expect(notes).toEqual([])
    const byId = Object.fromEntries(drawing.elements.map((e) => [e.id, e]))
    expect(byId['room-a'].color).toBe('#abcdef')
    expect(byId.hijack).toBeUndefined()
    expect(byId['tree-1']).toMatchObject({ x: 11, y: 1 })
    expect(byId['tree-2']).toMatchObject({ x: 14, y: 1 })
    expect(byId['room-b']).toBeUndefined()
  })

  it('keeps ids unique and reports missing targets', () => {
    const { drawing, notes } = applyOperations(base(), [
      { op: 'add', element: { id: 'room-a', type: 'room', x: 0, y: 5, w: 2, h: 2 } },
      { op: 'update', id: 'ghost', changes: { w: 1 } },
    ])
    expect(new Set(drawing.elements.map((e) => e.id)).size).toBe(3)
    expect(notes).toHaveLength(1)
  })

  it('handles settings, rename, view and location as UI side effects', () => {
    const { drawing, ui } = applyOperations(base(), [
      { op: 'settings', settings: { name: 'Villa', wall_height: 3.5, active_level: 1 } },
      { op: 'view', camera: 'front' },
      { op: 'set_location', location: { country: 'India', state: 'Kerala' } },
    ])
    expect(drawing.name).toBe('Villa')
    expect(drawing.settings.wall_height).toBe(3.5)
    expect(ui).toEqual({ level: 1, camera: 'front', view: '3d', location: { country: 'India', state: 'Kerala' } })
  })

  it('moves line elements by both endpoints', () => {
    const d = { ...emptyDrawing(), elements: [{ id: 'h', type: 'hedge', x1: 0, y1: 0, x2: 5, y2: 0 }] }
    const { drawing } = applyOperations(d, [{ op: 'move', id: 'h', dx: 1, dy: 2 }])
    expect(drawing.elements[0]).toMatchObject({ x1: 1, y1: 2, x2: 6, y2: 2 })
  })
})

describe('walls', () => {
  it('merges shared room edges into one segment', () => {
    const segs = wallSegments(base().elements, {})
    // top edge spans both rooms (0..7), shared edge at x=4 appears once
    const top = segs.filter((s) => s.a[1] === 0 && s.b[1] === 0)
    expect(top).toHaveLength(1)
    expect(top[0].b[0]).toBe(7)
    expect(segs.filter((s) => s.a[0] === 4 && s.b[0] === 4)).toHaveLength(1)
    expect(segs).toHaveLength(5)
  })

  it('finds openings on a wall and snaps new ones to walls', () => {
    const els = [...base().elements, { id: 'd', type: 'door', x: 1, y: 3, width: 0.9, rotation: 0 }]
    const bottom = wallSegments(els, {}).find((s) => s.a[1] === 3 && s.b[1] === 3)
    const ops = openingsOnSegment(bottom, els)
    expect(ops).toHaveLength(1)
    expect(ops[0].t0).toBeCloseTo(1)
    expect(ops[0].t1).toBeCloseTo(1.9)

    const snap = snapOpening(2, 3.3, els, {}, 0)
    expect(snap.cy).toBeCloseTo(3)
  })
})

describe('history', () => {
  it('undoes and redoes commits; drags make a single step', () => {
    let h = initHistory('a')
    h = historyReducer(h, { type: 'commit', drawing: 'b' })
    h = historyReducer(h, { type: 'begin' })
    h = historyReducer(h, { type: 'replace', drawing: 'c1' })
    h = historyReducer(h, { type: 'replace', drawing: 'c2' })
    expect(h.present).toBe('c2')
    h = historyReducer(h, { type: 'undo' })
    expect(h.present).toBe('b')
    h = historyReducer(h, { type: 'undo' })
    expect(h.present).toBe('a')
    h = historyReducer(h, { type: 'redo' })
    expect(h.present).toBe('b')
  })
})
