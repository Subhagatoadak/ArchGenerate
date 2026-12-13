import { describe, expect, it } from 'vitest'
import { feetInches, fmtArea, fmtInput, fmtLen, parseLen } from './units'

describe('units', () => {
  it('formats lengths in every unit', () => {
    expect(fmtLen(4.5, 'm')).toBe('4.5 m')
    expect(fmtLen(4.5, 'cm')).toBe('450 cm')
    expect(fmtLen(4.5, 'mm')).toBe('4500 mm')
    expect(fmtLen(3.81, 'ft')).toBe(`12'-6"`)
    expect(fmtLen(0.0254 * 3.5, 'in')).toBe('3.5"')
    expect(feetInches(0.3048 * 3 + 0.0254 * 0.5)).toBe(`3'-0 1/2"`)
    expect(fmtArea(10, 'ft')).toBe('108 sq ft')
    expect(fmtArea(12.34, 'm')).toBe('12.3 m²')
  })
  it('parses any unit regardless of the display unit', () => {
    const close = (a, b) => expect(Math.abs(a - b)).toBeLessThan(1e-6)
    close(parseLen('4.5', 'm'), 4.5)
    close(parseLen('450', 'cm'), 4.5)
    close(parseLen('350cm', 'm'), 3.5)
    close(parseLen('3500 mm', 'ft'), 3.5)
    close(parseLen(`12'6"`, 'm'), 3.81)
    close(parseLen(`12' - 6 1/2"`, 'm'), 3.6576 + 6.5 * 0.0254)
    close(parseLen('12ft 6in', 'm'), 3.81)
    close(parseLen('14 feet', 'm'), 4.2672)
    close(parseLen('12', 'ft'), 3.6576)
    close(parseLen('9"', 'm'), 0.2286)
    close(parseLen('1.2m + 30cm', 'm'), 1.5)
    close(parseLen('4,5', 'm'), 4.5)
    expect(parseLen('abc', 'm')).toBeNaN()
    expect(parseLen('3 parsecs', 'm')).toBeNaN()
  })
  it('round-trips through the input format', () => {
    for (const u of ['m', 'cm', 'mm', 'ft', 'in']) {
      for (const v of [0.9, 3.81, 12.345]) expect(Math.abs(parseLen(fmtInput(v, u), u) - v)).toBeLessThan(0.002)
    }
  })
})
