import { describe, expect, it } from 'vitest'
import { fieldRange, validateChange, validateDrawing, validateElement } from './validate'

describe('schema validation (shared with the backend)', () => {
  it('accepts valid elements and keeps extras', () => {
    expect(validateElement({ id: 'r1', type: 'room', x: 0, y: 0, w: 4, h: 3, floor: 'wood', color: '#aabbcc', custom: 1 })).toEqual([])
  })
  it('reports bad values with readable messages in the chosen unit', () => {
    const errs = validateElement({ id: 'r1', type: 'room', x: 0, y: 0, w: 0.2, h: 3, color: 'blue', floor: 'lava' }, 'cm')
    const msg = errs.map((e) => e.message).join(' | ')
    expect(msg).toMatch(/Width must be at least 50 cm/)
    expect(msg).toMatch(/colour like #/)
    expect(msg).toMatch(/Floor must be one of/)
  })
  it('validates single changes, zero-length lines and duplicates', () => {
    const wall = { id: 'w', type: 'wall', x1: 0, y1: 0, x2: 4, y2: 0 }
    expect(validateChange(wall, 'thickness', 5)).toMatch(/at most/)
    expect(validateChange(wall, 'x2', 0)).toMatch(/length is zero/)
    expect(validateChange(wall, 'thickness', 0.25)).toBeNull()
    const issues = validateDrawing({ elements: [wall, { ...wall }], settings: { units: 'yards' } })
    expect(issues.map((i) => i.message)).toEqual(expect.arrayContaining(['duplicate id', expect.stringMatching(/Units must be one of/)]))
    expect(fieldRange('door', 'width')).toMatchObject({ min: 0.5, max: 6, length: true })
  })
})
