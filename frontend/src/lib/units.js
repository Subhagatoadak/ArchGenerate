// Display units. The drawing is always stored in metres; this module only formats and parses.

export const UNITS = {
  m: { label: 'Metres', short: 'm', factor: 1, decimals: 2, area: 'm²', snap: 0.05 },
  cm: { label: 'Centimetres', short: 'cm', factor: 100, decimals: 0, area: 'm²', snap: 0.05 },
  mm: { label: 'Millimetres', short: 'mm', factor: 1000, decimals: 0, area: 'm²', snap: 0.01 },
  ft: { label: 'Feet & inches', short: 'ft', factor: 1 / 0.3048, decimals: 0, area: 'sq ft', snap: 0.0254 * 3 },
  in: { label: 'Inches', short: 'in', factor: 1 / 0.0254, decimals: 1, area: 'sq ft', snap: 0.0254 },
}
export const UNIT_KEYS = Object.keys(UNITS)

export const unitsOf = (drawing) => {
  const u = drawing?.settings?.units || drawing?.units
  return UNITS[u] ? u : 'm'
}

const trim = (s) => s.replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '')

/** Feet-inches: 12'-6", 3'-0 1/2", 0'-9". `precision` in inches (default 1/2"). */
export function feetInches(m, precision = 0.5) {
  const sign = m < 0 ? '-' : ''
  let inches = Math.round(Math.abs(m) / 0.0254 / precision) * precision
  let feet = Math.floor(inches / 12 + 1e-9)
  inches = inches - feet * 12
  if (inches >= 12 - 1e-9) { feet += 1; inches = 0 }
  const whole = Math.floor(inches + 1e-9)
  const frac = inches - whole
  const fracTxt = frac > 1e-6 ? ` ${fracStr(frac)}` : ''
  return `${sign}${feet}'-${whole}${fracTxt}"`
}

function fracStr(f) {
  for (const d of [2, 4, 8, 16]) {
    const n = Math.round(f * d)
    if (Math.abs(n / d - f) < 1e-6) {
      const g = gcd(n, d)
      return `${n / g}/${d / g}`
    }
  }
  return f.toFixed(2)
}
const gcd = (a, b) => (b ? gcd(b, a % b) : a)

/** Format a length in metres for display. */
export function fmtLen(m, unit = 'm', { suffix = true, decimals } = {}) {
  if (!Number.isFinite(m)) return '—'
  if (unit === 'ft') return feetInches(m)
  const u = UNITS[unit] || UNITS.m
  const d = decimals ?? u.decimals
  const v = trim((m * u.factor).toFixed(d))
  return suffix ? `${v === '-0' ? '0' : v}${unit === 'in' ? '"' : ` ${u.short}`}` : v
}

/** Format a value for an input box (no thousands separators, re-parseable). */
export function fmtInput(m, unit = 'm') {
  if (!Number.isFinite(m)) return ''
  if (unit === 'ft') return feetInches(m, 1 / 16)
  const u = UNITS[unit] || UNITS.m
  return trim((m * u.factor).toFixed(unit === 'm' ? 3 : u.decimals + 1))
}

/** Area in m² → display string in the unit system's area unit. */
export function fmtArea(m2, unit = 'm') {
  if (!Number.isFinite(m2)) return '—'
  if (unit === 'ft' || unit === 'in') return `${Math.round(m2 * 10.7639).toLocaleString()} sq ft`
  return `${(Math.round(m2 * 10) / 10).toLocaleString()} m²`
}

const TO_M = {
  mm: 0.001, millimeter: 0.001, millimetre: 0.001, millimeters: 0.001, millimetres: 0.001,
  cm: 0.01, centimeter: 0.01, centimetre: 0.01, centimeters: 0.01, centimetres: 0.01,
  m: 1, meter: 1, metre: 1, meters: 1, metres: 1,
  km: 1000,
  in: 0.0254, inch: 0.0254, inches: 0.0254, '"': 0.0254, '″': 0.0254, "''": 0.0254,
  ft: 0.3048, foot: 0.3048, feet: 0.3048, "'": 0.3048, '′': 0.3048,
  yd: 0.9144, yard: 0.9144, yards: 0.9144,
}

const NUM = String.raw`[-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:\s+\d+\/\d+|\/\d+)?`
const numVal = (s) => {
  s = s.trim()
  const mixed = s.match(/^([-+]?\d+)\s+(\d+)\/(\d+)$/)
  if (mixed) return Math.sign(+mixed[1] || 1) * (Math.abs(+mixed[1]) + +mixed[2] / +mixed[3])
  const frac = s.match(/^([-+]?\d+)\/(\d+)$/)
  if (frac) return +frac[1] / +frac[2]
  return parseFloat(s)
}

/**
 * Parse a user-typed length into metres. Accepts any unit regardless of the display unit:
 *   "4.5" (display unit), "350cm", "3500 mm", "12'6\"", "12' 6 1/2\"", "12ft 6in", "14 feet",
 *   "6'" , "9\"", "1.2m + 30cm". Returns NaN when it can't be read.
 */
export function parseLen(input, unit = 'm') {
  if (typeof input === 'number') return input / (UNITS[unit]?.factor ?? 1)
  let s = String(input ?? '').trim().toLowerCase().replace(/,/g, '.').replace(/[’‘]/g, "'").replace(/[“”]/g, '"')
  if (!s) return NaN
  // simple sums: "1.2m + 30cm"
  if (/[^eE]\s*[+]\s*\S/.test(s.slice(1))) {
    const parts = s.split(/\s*\+\s*/).filter(Boolean)
    if (parts.length > 1) {
      const vals = parts.map((p) => parseLen(p, unit))
      return vals.every(Number.isFinite) ? vals.reduce((a, b) => a + b, 0) : NaN
    }
  }
  // feet-inches: 12'6", 12'-6 1/2", 12 ft 6 in
  const fi = s.match(new RegExp(String.raw`^(${NUM})\s*(?:'|′|ft|feet|foot)\s*-?\s*(?:(${NUM})\s*(?:"|″|''|in|inch|inches)?)?$`))
  if (fi) return numVal(fi[1]) * 0.3048 + (fi[2] ? Math.sign(numVal(fi[1]) || 1) * numVal(fi[2]) * 0.0254 : 0)
  const one = s.match(new RegExp(String.raw`^(${NUM})\s*([a-z"″'′]+)?$`))
  if (!one) return NaN
  const v = numVal(one[1])
  if (!Number.isFinite(v)) return NaN
  if (!one[2]) return unit === 'ft' ? v * 0.3048 : v / (UNITS[unit]?.factor ?? 1)
  const f = TO_M[one[2]]
  return f ? v * f : NaN
}

/** A sensible snapping grid in metres for the unit system. */
export const snapStep = (unit) => (UNITS[unit] || UNITS.m).snap

/** Nice round ticks for dimension/scale bars: returns metres. */
export function niceStep(metres, unit = 'm') {
  const imperial = unit === 'ft' || unit === 'in'
  const base = imperial ? 0.3048 : 1
  const v = metres / base
  const pow = 10 ** Math.floor(Math.log10(v))
  const n = [1, 2, 5, 10].find((k) => k * pow >= v) * pow
  return n * base
}
