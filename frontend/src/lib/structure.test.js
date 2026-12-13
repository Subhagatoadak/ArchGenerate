import { describe, expect, it } from 'vitest'
import { applyOperations, emptyDrawing } from './drawing'
import { alignOps, distributeOps, pasteOps, rotateOps } from './editing'
import { alignStructure, generateStructure, structureCheck } from './structure'

const house = () => ({
  ...emptyDrawing(),
  elements: [
    { id: 'living', type: 'room', x: 0, y: 0, w: 6, h: 4 },
    { id: 'kitchen', type: 'room', x: 6, y: 0, w: 4, h: 4 },
  ],
})

describe('generateStructure', () => {
  it('puts columns at corners/junctions, splits long spans and adds footings', () => {
    const d = house()
    const r = generateStructure(d)
    const next = applyOperations(d, r.operations).drawing
    const cols = next.elements.filter((e) => e.type === 'column')
    const centers = cols.map((c) => [+(c.x + c.w / 2).toFixed(2), +(c.y + c.h / 2).toFixed(2)])
    // corners + the shared wall junctions
    for (const p of [[0, 0], [6, 0], [10, 0], [0, 4], [6, 4], [10, 4]]) expect(centers).toContainEqual(p)
    // the 6 m living-room wall is split at 3 m (max span 4.5 m)
    expect(centers).toContainEqual([3, 0])
    expect(next.elements.filter((e) => e.type === 'footing')).toHaveLength(cols.length)
    const beams = next.elements.filter((e) => e.type === 'beam')
    expect(Math.max(...beams.map((b) => Math.hypot(b.x2 - b.x1, b.y2 - b.y1)))).toBeLessThanOrEqual(4.5 + 1e-6)
    expect(next.settings.show_structure).toBe(true)
    expect(structureCheck(next).issues.filter((i) => i.level !== 'info')).toEqual([])
  })

  it('replaces the previous structure instead of duplicating it', () => {
    let d = house()
    d = applyOperations(d, generateStructure(d).operations).drawing
    const n1 = d.elements.length
    d = applyOperations(d, generateStructure(d).operations).drawing
    expect(d.elements.length).toBe(n1)
  })
})

describe('alignStructure', () => {
  const framed = () => { const d = house(); return applyOperations(d, generateStructure(d).operations).drawing }
  const colAt = (d, x, y) => d.elements.find((e) => e.type === 'column' && Math.abs(e.x + e.w / 2 - x) < 0.01 && Math.abs(e.y + e.h / 2 - y) < 0.01)

  it('moves corner columns, beams and footings with a resized room', () => {
    const d = framed()
    const corner = colAt(d, 10, 4)
    const next = applyOperations(d, [{ op: 'update', id: 'kitchen', changes: { w: 5, h: 5 } }]).drawing
    const out = alignStructure(d, next)
    const moved = out.elements.find((e) => e.id === corner.id)
    expect(moved.x + moved.w / 2).toBeCloseTo(11)
    expect(moved.y + moved.h / 2).toBeCloseTo(5)
    const ftg = out.elements.find((e) => e.type === 'footing' && Math.abs(e.x + e.w / 2 - 11) < 0.01 && Math.abs(e.y + e.h / 2 - 5) < 0.01)
    expect(ftg).toBeTruthy()
    // a beam that ended at (10,4) now ends at (11,5)
    expect(out.elements.some((e) => e.type === 'beam' && [[e.x1, e.y1], [e.x2, e.y2]].some(([x, y]) => Math.abs(x - 11) < 0.01 && Math.abs(y - 5) < 0.01))).toBe(true)
  })

  it('keeps members a neighbouring room still needs, and never bends beams', () => {
    const d = {
      ...emptyDrawing(),
      elements: [
        { id: 'kitchen', type: 'room', x: 8, y: 6, w: 4, h: 5 },
        { id: 'bed2', type: 'room', x: 7, y: 11, w: 5, h: 4 },
      ],
    }
    const framed = applyOperations(d, generateStructure(d).operations).drawing
    const shared = colAt(framed, 12, 11)
    const out = alignStructure(framed, applyOperations(framed, [{ op: 'update', id: 'kitchen', changes: { w: 5 } }]).drawing)
    expect(out.elements.find((e) => e.id === shared.id).x).toBe(shared.x) // bed2 still needs it
    expect(colAt(out, 13, 6)).toBeTruthy() // unshared corner followed
    for (const b of out.elements.filter((e) => e.type === 'beam')) {
      expect(Math.abs(b.x2 - b.x1) < 1e-6 || Math.abs(b.y2 - b.y1) < 1e-6).toBe(true) // still orthogonal
    }
    // the kitchen's north beam stretched with the wall
    expect(out.elements.some((e) => e.type === 'beam' && Math.abs(e.y1 - 6) < 1e-6 && Math.max(e.x1, e.x2) > 12.9)).toBe(true)
  })

  it('slides mid-span columns proportionally and follows whole-room moves', () => {
    const d = framed()
    const mid = colAt(d, 3, 0)
    const next = applyOperations(d, [{ op: 'move', id: 'living', dx: 0, dy: -1 }]).drawing
    const out = alignStructure(d, next)
    const m = out.elements.find((e) => e.id === mid.id)
    expect(m.y + m.h / 2).toBeCloseTo(-1)
    expect(m.x + m.w / 2).toBeCloseTo(3)
  })

  it('leaves members the user edited directly, and returns the same object when nothing applies', () => {
    const d = framed()
    const c = colAt(d, 0, 0)
    const next = applyOperations(d, [{ op: 'move', id: 'living', dx: 1, dy: 0 }, { op: 'move', id: c.id, dx: 5, dy: 5 }]).drawing
    const out = alignStructure(d, next)
    expect(out.elements.find((e) => e.id === c.id).x).toBeCloseTo(c.x + 5)
    const plain = applyOperations(d, [{ op: 'settings', settings: { wall_height: 3.2 } }]).drawing
    expect(alignStructure(d, plain)).toBe(plain)
  })
})

describe('structureCheck', () => {
  it('flags floating columns, missing footings and long beams', () => {
    const d = {
      ...house(),
      elements: [
        ...house().elements,
        { id: 'c1', type: 'column', tag: 'C1', level: 0, x: 2.9, y: 1.9, w: 0.2, h: 0.2 },
        { id: 'c2', type: 'column', tag: 'C2', level: 1, x: 0, y: 0, w: 0.2, h: 0.2 },
        { id: 'b1', type: 'beam', level: 0, x1: 0, y1: 0, x2: 10, y2: 0, depth: 0.45 },
        { id: 'f1', type: 'footing', level: 0, x: 20, y: 20, w: 1, h: 1 },
      ],
    }
    const text = structureCheck(d).issues.map((i) => i.text).join('\n')
    expect(text).toMatch(/C1 is not on a wall/)
    expect(text).toMatch(/C1 has no footing/)
    expect(text).toMatch(/C2.*floating column/)
    expect(text).toMatch(/spans 10.0 m/)
  })
})

describe('editing', () => {
  const els = [
    { id: 'a', type: 'room', x: 0, y: 0, w: 2, h: 2 },
    { id: 'b', type: 'room', x: 5, y: 3, w: 1, h: 1 },
    { id: 'c', type: 'room', x: 9, y: 1, w: 1, h: 1 },
  ]
  it('aligns and distributes', () => {
    const d = applyOperations({ ...emptyDrawing(), elements: els }, alignOps(els, 'top')).drawing
    expect(d.elements.map((e) => e.y)).toEqual([0, 0, 0])
    const ops = distributeOps(els, 'h')
    const e2 = applyOperations({ ...emptyDrawing(), elements: els }, ops).drawing.elements
    // gaps: total span 10, sizes 4 -> gap 3: a[0,2] b[5,6] c[9,10]
    expect(e2.find((e) => e.id === 'b').x).toBeCloseTo(5)
  })
  it('rotates rooms about their centre and furniture by angle', () => {
    const [op] = rotateOps([{ id: 'r', type: 'room', x: 0, y: 0, w: 4, h: 2 }])
    expect(op.changes).toEqual({ x: 1, y: -1, w: 2, h: 4 })
    expect(rotateOps([{ id: 'f', type: 'furniture', rotation: 270 }])[0].changes.rotation).toBe(0)
  })
  it('pastes with fresh ids onto the active floor', () => {
    const d = { ...emptyDrawing(), elements: els }
    const ops = pasteOps([els[0], { id: 't', type: 'tree', x: 1, y: 1, level: 0 }], d, { level: 1 })
    expect(ops[0].element.id).not.toBe('a')
    expect(ops[0].element.level).toBe(1)
    expect(ops[1].element.level).toBe(0) // landscape stays on the ground
    expect(ops[0].element.x).toBe(1)
  })
})
