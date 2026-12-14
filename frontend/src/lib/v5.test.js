import { describe, expect, it } from 'vitest'
import { applyOperations } from './drawing'
import { designChecks } from './checks'
import { elevationPrims, sectionPrims, defaultCut, SIDES } from './elevations'
import { boqCsv, currencyFor, defaultRates, estimate, fmtQty, quantities } from './estimate'
import { diffDrawings, makeVersion } from './versions'
import { primBounds } from './cad'

const house = () => ({
  name: 'Test',
  settings: { wall_thickness: 0.2, wall_height: 3, show_roof: true, roof_style: 'flat' },
  elements: [
    { id: 'liv', type: 'room', name: 'Living', x: 0, y: 0, w: 6, h: 5, floor: 'wood' },
    { id: 'bed', type: 'room', name: 'Bedroom', x: 6, y: 0, w: 4, h: 5, floor: 'tile' },
    { id: 'bath', type: 'room', name: 'Bathroom', x: 10, y: 0, w: 2, h: 2.5, floor: 'tile' },
    { id: 'up', type: 'room', name: 'Bedroom 2', x: 0, y: 0, w: 6, h: 5, level: 1 },
    { id: 'd1', type: 'door', x: 2, y: 5, width: 0.8, rotation: 0 },
    { id: 'd2', type: 'door', x: 6, y: 2, width: 0.9, rotation: 90 },
    { id: 'w1', type: 'window', x: 1.5, y: 0, width: 2, rotation: 0, sill: 0.9, height: 1.3 },
    { id: 'w2', type: 'window', x: 0, y: 6, width: 1, rotation: 0, level: 1 },
    { id: 'st', type: 'stair', x: 4, y: 1, w: 1, h: 3, steps: 12 },
    { id: 't1', type: 'tree', x: 3, y: 9, radius: 2 },
    { id: 'lawn', type: 'lawn', x: 0, y: 6, w: 10, h: 4 },
  ],
})

describe('elevations and sections', () => {
  it('draws all four elevations with outline, ground, openings, roof and datums', () => {
    for (const side of SIDES) {
      const prims = elevationPrims(house(), side)
      const layers = new Set(prims.map((p) => p.l))
      for (const l of ['A-ELEV-OTLN', 'A-ELEV-GRND', 'A-ANNO-DIMS', 'A-ANNO-TEXT', 'A-ROOF']) expect(layers, side).toContain(l)
      // two storeys + parapet: the outline rises above 6 m
      const b = primBounds(prims.filter((p) => p.l === 'A-ELEV-OTLN'))
      expect(b.y).toBeCloseTo(-6, 1)
    }
  })
  it('shows a window only on the facade that faces it', () => {
    const back = elevationPrims(house(), 'back').filter((p) => p.l === 'A-GLAZ')
    const front = elevationPrims(house(), 'front').filter((p) => p.l === 'A-GLAZ')
    expect(back.length).toBeGreaterThan(0) // w1 is on the top (north) wall → back elevation
    expect(front.length).toBe(0)
  })
  it('the front elevation shows the door on the south wall', () => {
    expect(elevationPrims(house(), 'front').some((p) => p.l === 'A-DOOR')).toBe(true)
  })
  it('cuts sections with poché walls, slabs and room names', () => {
    const d = house()
    expect(defaultCut(d, 'h')).toBeCloseTo(2.5)
    const prims = sectionPrims(d, { axis: 'h' })
    expect(prims.filter((p) => p.k === 'solid' && p.l === 'A-SECT').length).toBeGreaterThan(4)
    expect(prims.some((p) => p.k === 'text' && p.t === 'BEDROOM 2')).toBe(true)
    expect(prims.some((p) => p.k === 'text' && /SECTION A-A/.test(p.t))).toBe(true)
    const v = sectionPrims(d, { axis: 'v', at: 3 })
    expect(v.some((p) => p.k === 'text' && /SECTION B-B/.test(p.t))).toBe(true)
  })
  it('returns nothing for an empty drawing', () => {
    expect(elevationPrims({ elements: [], settings: {} }, 'front')).toEqual([])
    expect(sectionPrims({ elements: [], settings: {} })).toEqual([])
  })
})

describe('cost estimate', () => {
  it('measures floor, wall and landscape quantities', () => {
    const m = quantities(house())
    expect(m.floorArea).toBeCloseTo(30 + 20 + 5 + 30)
    expect(m.q.floor_wood).toBeCloseTo(30)
    expect(m.q.door).toBe(2)
    expect(m.q.window).toBeCloseTo(2 * 1.3 + 1 * 1.3)
    expect(m.q.lawn).toBeCloseTo(40)
    expect(m.q.tree).toBe(1)
    expect(m.q.plumbing).toBe(1)
    expect(m.q.masonry).toBeGreaterThan(5)
    expect(m.q.roof_flat).toBeCloseTo(20 + 5 + 30) // the ground living room is covered by the upper floor
  })
  it('prices a bill of quantities in the right currency with markups', () => {
    const est = estimate(house(), { currency: 'INR', rates: defaultRates('INR'), contingency: 10, fees: 0, tax: 18 })
    expect(est.lines.length).toBeGreaterThan(10)
    expect(est.contingency).toBeCloseTo(est.subtotal * 0.1)
    expect(est.total).toBeCloseTo((est.subtotal * 1.1) * 1.18)
    expect(est.perArea).toBeGreaterThan(10000) // ₹/m²: realistic order of magnitude
    const premium = estimate(house(), { currency: 'INR', quality: 'premium', contingency: 10, fees: 0, tax: 18 })
    expect(premium.total).toBeGreaterThan(est.total)
    expect(boqCsv(est, 'm').split('\n')[0]).toContain('Rate (INR)')
  })
  it('picks a currency from the country and shows imperial quantities', () => {
    expect(currencyFor('India')).toBe('INR')
    expect(currencyFor('United Kingdom')).toBe('GBP')
    expect(currencyFor('Germany')).toBe('EUR')
    expect(currencyFor('Brazil')).toBe('USD')
    expect(fmtQty(10, 'm2', 'ft')).toBe('107.64 sq ft')
    expect(fmtQty(10, 'm2', 'm')).toBe('10 m²')
  })
})

describe('design checks', () => {
  it('flags real problems with fixes and leaves good rooms alone', () => {
    const r = designChecks(house())
    const titles = r.items.map((i) => i.title)
    expect(titles).toContain('Bedroom has no windows')
    expect(titles).toContain('Steps are steep') // 3 m / 12 = 0.25 m risers
    expect(titles).toContain('Entrance door is narrow')
    expect(titles.some((t) => /Living/.test(t) && /window/.test(t))).toBe(false)
    const win = r.items.find((i) => i.title === 'Bedroom has no windows')
    expect(win.fix.operations[0].element.type).toBe('window')
    // applying the fixes clears those issues
    const fixed = applyOperations(house(), r.items.filter((i) => i.fix).flatMap((i) => i.fix.operations)).drawing
    const after = designChecks(fixed).items.map((i) => i.title)
    expect(after).not.toContain('Bedroom has no windows')
    expect(after).not.toContain('Steps are steep')
    expect(designChecks(fixed).score).toBeGreaterThan(r.score)
  })
  it('catches overlaps, missing stairs and doors floating off walls', () => {
    const d = { settings: {}, elements: [
      { id: 'a', type: 'room', name: 'Kitchen', x: 0, y: 0, w: 4, h: 4 },
      { id: 'b', type: 'room', name: 'Study', x: 3, y: 1, w: 4, h: 4 },
      { id: 'c', type: 'room', name: 'Bedroom', x: 0, y: 0, w: 4, h: 4, level: 1 },
      { id: 'x', type: 'door', x: 1.5, y: 2, width: 0.9 },
    ] }
    const titles = designChecks(d).items.map((i) => i.title)
    expect(titles).toContain('Kitchen overlaps Study')
    expect(titles).toContain('Upper floor without a staircase')
    expect(titles).toContain('Door is not in a wall')
  })
})

describe('versions', () => {
  it('diffs added, removed and changed elements', () => {
    const a = house()
    const v = makeVersion(a, 'Before')
    expect(v.name).toBe('Before')
    const b = applyOperations(a, [
      { op: 'update', id: 'liv', changes: { w: 7 } },
      { op: 'delete', id: 't1' },
      { op: 'add', element: { type: 'tree', x: 1, y: 9 } },
      { op: 'settings', settings: { wall_height: 3.2, name: 'New' } },
    ]).drawing
    const d = diffDrawings(v.drawing, b)
    expect(d.added).toHaveLength(1)
    expect(d.removed.map((e) => e.id)).toEqual(['t1'])
    expect(d.changed).toHaveLength(1)
    expect(d.changed[0].fields).toEqual(['w'])
    expect(d.settings).toContain('wall_height')
    expect(d.renamed).toEqual(['Test', 'New'])
    expect(d.stats.area[1] - d.stats.area[0]).toBeCloseTo(5)
    expect(diffDrawings(a, a).empty).toBe(true)
  })
})
