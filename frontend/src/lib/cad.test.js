import { describe, expect, it } from 'vitest'
import { cadPrimitives, fitScale, selectionPrims, unionOutline } from './cad'
import { drawingToDxf } from './dxf'
import { generateStructure } from './structure'
import { applyOperations } from './drawing'

const house = () => ({
  name: 'Test', settings: { wall_thickness: 0.2 }, elements: [
    { id: 'a', type: 'room', name: 'Living', x: 0, y: 0, w: 6, h: 5 },
    { id: 'b', type: 'room', name: 'Kitchen', x: 6, y: 0, w: 4, h: 5 },
    { id: 'd', type: 'door', x: 2, y: 5, width: 0.9, rotation: 0 },
    { id: 'f', type: 'furniture', kind: 'bed', x: 1, y: 1, w: 1.6, h: 2 },
  ],
})

describe('CAD geometry', () => {
  it('unions wall rectangles into a clean outline (no lines inside walls)', () => {
    // an L-corner: two overlapping rectangles → 6 outline edges
    const lines = unionOutline([{ x0: 0, y0: 0, x1: 4, y1: 0.2 }, { x0: 0, y0: 0, x1: 0.2, y1: 3 }])
    expect(lines).toHaveLength(6)
  })
  it('puts everything on proper layers with dimensions in the chosen unit', () => {
    const prims = cadPrimitives(house(), 0, { unit: 'mm' })
    const layers = new Set(prims.map((p) => p.l))
    for (const l of ['A-WALL', 'A-WALL-PATT', 'A-DOOR', 'A-FURN', 'A-AREA-IDEN', 'A-ANNO-DIMS']) expect(layers).toContain(l)
    const texts = prims.filter((p) => p.k === 'text').map((p) => p.t)
    expect(texts).toEqual(expect.arrayContaining(['LIVING', '6000', '4000', '10000']))
    expect(prims.some((p) => p.k === 'arc' && p.l === 'A-DOOR')).toBe(true)
  })
  it('shows clear distances to walls for a selection', () => {
    const d = house()
    const sel = selectionPrims(d.elements[3], d.elements, d.settings, 'm').filter((p) => p.k === 'text').map((p) => p.t)
    expect(sel).toEqual(expect.arrayContaining(['1.6 m', '2 m', '0.9 m'])) // width, depth, gap to left wall face
  })
  it('picks a standard drawing scale', () => {
    expect(fitScale({ w: 12, h: 9 }, 380, 220)).toBe(50)
    expect(fitScale({ w: 30, h: 20 }, 380, 220)).toBe(100)
  })
  it('writes a valid-looking DXF R12 with layers and structure', () => {
    let d = house()
    d = applyOperations(d, generateStructure(d).operations).drawing
    const dxf = drawingToDxf(d)
    expect(dxf).toMatch(/\$ACADVER\r\n {2}1\r\nAC1009/)
    for (const l of ['A-WALL', 'S-COLS', 'S-GRID', 'A-DOOR']) expect(dxf).toContain(`\r\n  2\r\n${l}\r\n`)
    expect(dxf.trim().endsWith('EOF')).toBe(true)
    expect(dxf).not.toMatch(/ 70\r\n-?\d+\.\d/) // integer group codes stay integers
  })
})
