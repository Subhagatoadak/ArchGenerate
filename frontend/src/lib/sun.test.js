import { describe, expect, it } from 'vitest'
import { daylightHours, sunDirection, sunPosition } from './sun'
import { applyOperations, buildStage, emptyDrawing } from './drawing'

describe('sun', () => {
  it('is overhead at the equator at equinox noon and rises in the east', () => {
    expect(sunPosition(0, 81, 12).elevation).toBeGreaterThan(88)
    const morning = sunPosition(0, 81, 8)
    expect(morning.azimuth).toBeGreaterThan(80)
    expect(morning.azimuth).toBeLessThan(100)
  })
  it('is in the south at noon in northern winter, north in the southern hemisphere', () => {
    expect(Math.abs(sunPosition(51.5, 355, 12).azimuth - 180)).toBeLessThan(5)
    expect(sunPosition(51.5, 355, 12).elevation).toBeLessThan(20)
    const south = sunPosition(-33.9, 355, 12)
    expect(south.azimuth < 10 || south.azimuth > 350).toBe(true)
  })
  it('has longer days in summer and rotates with north_angle', () => {
    const june = daylightHours(51.5, 6), dec = daylightHours(51.5, 12)
    expect(june.sunset - june.sunrise).toBeGreaterThan(dec.sunset - dec.sunrise + 6)
    const a = sunDirection(20, 6, 9, 0), b = sunDirection(20, 6, 9, 90)
    expect(a.x).toBeGreaterThan(0) // morning sun to the east (+x)
    expect(b.z).toBeLessThan(-0.5) // plan 'up' now points east, so the morning sun is towards -z
  })
})

describe('actions & build stages', () => {
  it('collects action operations for the UI', () => {
    const { ui, drawing } = applyOperations(emptyDrawing(), [
      { op: 'action', action: 'structural_design' },
      { op: 'action', action: 'locate', args: { query: 'Kochi' } },
    ])
    expect(drawing.elements).toEqual([])
    expect(ui.actions).toEqual([{ action: 'structural_design', args: {} }, { action: 'locate', args: { query: 'Kochi' } }])
  })
  it('orders construction from footings to landscaping', () => {
    expect(buildStage('footing')).toBeLessThan(buildStage('column'))
    expect(buildStage('wall')).toBeLessThan(buildStage('window'))
    expect(buildStage('furniture')).toBeLessThan(buildStage('tree'))
  })
})
