// Quantity take-off and cost estimate (bill of quantities) computed from the drawing.
// Quantities are metric internally (m, m², m³, kg, nos); display converts for imperial units.
import { DEFAULT_SETTINGS, levelOf, num, openingsOnSegment, wallSegments } from './drawing'

export const CURRENCIES = {
  INR: { symbol: '₹', locale: 'en-IN', name: 'Indian rupee' },
  USD: { symbol: '$', locale: 'en-US', name: 'US dollar' },
  GBP: { symbol: '£', locale: 'en-GB', name: 'British pound' },
  EUR: { symbol: '€', locale: 'de-DE', name: 'Euro' },
  AED: { symbol: 'AED ', locale: 'en-AE', name: 'UAE dirham' },
  AUD: { symbol: 'A$', locale: 'en-AU', name: 'Australian dollar' },
  CAD: { symbol: 'C$', locale: 'en-CA', name: 'Canadian dollar' },
  SGD: { symbol: 'S$', locale: 'en-SG', name: 'Singapore dollar' },
}

// Rate catalogue: key → [category, label, metric unit, USD rate, INR rate]
export const RATE_ITEMS = {
  excavation: ['Substructure', 'Excavation and backfill', 'm3', 35, 450],
  foundation: ['Substructure', 'Foundation concrete (footings / strip)', 'm3', 450, 7000],
  plinth: ['Substructure', 'Ground slab on grade with base', 'm2', 75, 1400],
  rcc: ['Frame', 'Reinforced concrete (columns, beams, slabs)', 'm3', 650, 9500],
  steel: ['Frame', 'Reinforcement steel', 'kg', 2.2, 85],
  masonry: ['Walls', 'Masonry walls (brick / block)', 'm3', 380, 6500],
  plaster: ['Finishes', 'Plaster, both faces', 'm2', 30, 400],
  paint: ['Finishes', 'Painting walls and ceilings', 'm2', 15, 180],
  floor_tile: ['Flooring', 'Tile flooring', 'm2', 90, 1200],
  floor_wood: ['Flooring', 'Wood flooring', 'm2', 110, 3500],
  floor_marble: ['Flooring', 'Marble flooring', 'm2', 200, 3000],
  floor_carpet: ['Flooring', 'Carpet', 'm2', 50, 1500],
  floor_concrete: ['Flooring', 'Polished concrete', 'm2', 40, 600],
  floor_stone: ['Flooring', 'Stone flooring', 'm2', 150, 2200],
  floor_terrazzo: ['Flooring', 'Terrazzo', 'm2', 120, 1400],
  floor_herringbone: ['Flooring', 'Herringbone parquet', 'm2', 140, 4000],
  door: ['Openings', 'Doors with frame and hardware', 'nos', 900, 18000],
  window: ['Openings', 'Windows with glazing', 'm2', 650, 9000],
  roof_flat: ['Roof', 'Flat roof: waterproofing and finish', 'm2', 120, 1800],
  roof_pitched: ['Roof', 'Pitched roof: structure and tiles', 'm2', 140, 2200],
  waterproof: ['Roof', 'Wet-area waterproofing', 'm2', 45, 650],
  stair: ['Frame', 'Staircase (per flight)', 'nos', 6500, 120000],
  electrical: ['Services', 'Electrical wiring, points, fittings', 'm2', 110, 900],
  plumbing: ['Services', 'Plumbing and sanitary per wet room', 'nos', 9000, 45000],
  lawn: ['Landscape', 'Lawn', 'm2', 12, 250],
  tree: ['Landscape', 'Trees (planted)', 'nos', 350, 1500],
  shrub: ['Landscape', 'Shrubs', 'nos', 40, 300],
  paving: ['Landscape', 'Paths and driveways', 'm2', 110, 1500],
  pool: ['Landscape', 'Swimming pool (water area)', 'm2', 1800, 35000],
  fence: ['Landscape', 'Fencing', 'm', 120, 2500],
  hedge: ['Landscape', 'Hedge planting', 'm', 60, 800],
  garden_bed: ['Landscape', 'Planting beds', 'm2', 45, 600],
}
// Rough purchasing-power factors against the USD column (INR has its own column).
const FX = { USD: 1, GBP: 0.85, EUR: 0.9, AED: 2.6, AUD: 1.55, CAD: 1.35, SGD: 1.3 }
export const QUALITY = { basic: 0.8, standard: 1, premium: 1.45 }

export function defaultRates(currency = 'USD') {
  const out = {}
  for (const [k, row] of Object.entries(RATE_ITEMS)) out[k] = currency === 'INR' ? row[4] : Math.round(row[3] * (FX[currency] || 1) * 100) / 100
  return out
}

export function currencyFor(country = '') {
  const c = country.toLowerCase()
  if (/india|bharat/.test(c)) return 'INR'
  if (/united kingdom|\buk\b|england|scotland|wales|britain/.test(c)) return 'GBP'
  if (/emirates|uae|dubai|abu dhabi/.test(c)) return 'AED'
  if (/australia/.test(c)) return 'AUD'
  if (/canada/.test(c)) return 'CAD'
  if (/singapore/.test(c)) return 'SGD'
  if (/germany|france|spain|italy|netherlands|ireland|portugal|austria|belgium|finland|greece/.test(c)) return 'EUR'
  return 'USD'
}

export const defaultCostConfig = (country) => {
  const currency = currencyFor(country)
  return { currency, quality: 'standard', rates: defaultRates(currency), contingency: 7.5, fees: 8, tax: 0 }
}

const WET = /bath|toilet|wc|powder|laundry|utility|kitchen|ensuite|en-suite|wash/i
const isWet = (r) => WET.test(r.name || '')

/** Measured quantities (metric). */
export function quantities(drawing) {
  const s = { ...DEFAULT_SETTINGS, ...drawing.settings }
  const H = num(s.wall_height, 3)
  const els = drawing.elements.filter((e) => !e.hidden)
  const rooms = els.filter((e) => e.type === 'room')
  const q = Object.fromEntries(Object.keys(RATE_ITEMS).map((k) => [k, 0]))
  const segs = wallSegments(els, s)
  let wallLen = 0, extLen = 0, netWall = 0, openingArea = 0
  for (const sg of segs) {
    const len = Math.hypot(sg.b[0] - sg.a[0], sg.b[1] - sg.a[1])
    let open = 0
    for (const o of openingsOnSegment(sg, els)) {
      const w = o.t1 - o.t0
      open += o.el.type === 'door' ? w * Math.min(num(o.el.height, 2.1), sg.height) : w * num(o.el.height, 1.3)
    }
    const net = Math.max(0, len * sg.height - open)
    wallLen += len
    if (sg.ids.length <= 1 && sg.level === 0) extLen += len
    netWall += net
    openingArea += open
    q.masonry += net * sg.thickness
  }
  q.plaster = netWall * 2
  const floorArea = rooms.reduce((a, r) => a + num(r.w) * num(r.h), 0)
  const groundArea = rooms.filter((r) => levelOf(r) === 0).reduce((a, r) => a + num(r.w) * num(r.h), 0)
  q.paint = netWall * 2 + floorArea
  for (const r of rooms) {
    const k = `floor_${r.floor || 'tile'}`
    q[k in q ? k : 'floor_tile'] += num(r.w) * num(r.h)
  }
  // roof: rooms with nothing above
  for (const r of rooms) {
    const lvl = levelOf(r), cx = num(r.x) + num(r.w) / 2, cy = num(r.y) + num(r.h) / 2
    const covered = rooms.some((o) => levelOf(o) === lvl + 1 && cx > num(o.x) && cx < num(o.x) + num(o.w) && cy > num(o.y) && cy < num(o.y) + num(o.h))
    if (covered) continue
    const a = num(r.w) * num(r.h)
    if ((r.roof || s.roof_style) === 'gable') q.roof_pitched += a * 1.18
    else q.roof_flat += a
  }
  q.waterproof = rooms.filter(isWet).reduce((a, r) => a + num(r.w) * num(r.h), 0)
  q.plumbing = rooms.filter(isWet).length
  q.electrical = floorArea
  q.plinth = groundArea
  // structure: drawn members, else a typical allowance from areas and wall lengths
  const cols = els.filter((e) => e.type === 'column'), beams = els.filter((e) => e.type === 'beam'), foots = els.filter((e) => e.type === 'footing')
  const suspended = floorArea - groundArea
  let rcc = suspended * 0.15 + q.roof_flat * 0.15
  if (cols.length || beams.length) {
    rcc += cols.reduce((a, c) => a + num(c.w, 0.23) * num(c.h, 0.3) * num(c.height, H), 0)
    rcc += beams.reduce((a, b) => a + Math.hypot(num(b.x2) - num(b.x1), num(b.y2) - num(b.y1)) * num(b.width, 0.23) * num(b.depth, 0.45), 0)
  } else rcc += floorArea * 0.035 // allowance for a frame not yet designed
  q.rcc = rcc
  q.steel = rcc * 100
  if (foots.length) q.foundation = foots.reduce((a, f) => a + num(f.w, 1.5) * num(f.h, 1.5) * 0.45, 0)
  else q.foundation = extLen * 0.6 * 0.3 + groundArea * 0.02
  q.excavation = foots.length ? foots.reduce((a, f) => a + (num(f.w, 1.5) + 0.6) * (num(f.h, 1.5) + 0.6) * num(f.depth, 1.5), 0) : extLen * 0.9 * 1.0
  q.door = els.filter((e) => e.type === 'door').length
  q.window = els.filter((e) => e.type === 'window').reduce((a, w) => a + num(w.width, 1.5) * num(w.height, 1.3), 0)
  q.stair = els.filter((e) => e.type === 'stair').length
  for (const el of els) {
    const a = num(el.w) * num(el.h)
    if (el.type === 'lawn') q.lawn += a
    else if (el.type === 'path') q.paving += a
    else if (el.type === 'pool') q.pool += a
    else if (el.type === 'garden_bed') q.garden_bed += a
    else if (el.type === 'tree') q.tree += 1
    else if (el.type === 'shrub') q.shrub += 1
    else if (el.type === 'fence' || el.type === 'hedge') q[el.type] += Math.hypot(num(el.x2) - num(el.x1), num(el.y2) - num(el.y1))
  }
  return { q, floorArea, groundArea, wallLen, netWall, openingArea, levels: new Set(rooms.map(levelOf)).size || 0 }
}

/** Bill of quantities with costs. */
export function estimate(drawing, config) {
  const cfg = { ...defaultCostConfig(), ...config }
  const rates = { ...defaultRates(cfg.currency), ...(config?.rates || {}) }
  const qf = QUALITY[cfg.quality] ?? 1
  const m = quantities(drawing)
  const lines = []
  for (const [key, [category, label, unit]] of Object.entries(RATE_ITEMS)) {
    const qty = m.q[key]
    if (!(qty > 1e-6)) continue
    const rate = num(rates[key]) * qf
    lines.push({ key, category, label, unit, qty, rate, amount: qty * rate })
  }
  const subtotal = lines.reduce((a, l) => a + l.amount, 0)
  const contingency = subtotal * num(cfg.contingency) / 100
  const fees = subtotal * num(cfg.fees) / 100
  const tax = (subtotal + contingency + fees) * num(cfg.tax) / 100
  const total = subtotal + contingency + fees + tax
  const categories = {}
  for (const l of lines) categories[l.category] = (categories[l.category] || 0) + l.amount
  return {
    ...m, lines, categories, subtotal, contingency, fees, tax, total, currency: cfg.currency,
    perArea: m.floorArea ? total / m.floorArea : 0,
  }
}

// ----------------------------------------------------------------------------- display
const IMPERIAL = { m: ['ft', 3.28084], m2: ['sq ft', 10.7639], m3: ['cu yd', 1.30795], kg: ['lb', 2.20462] }
export const isImperial = (unit) => unit === 'ft' || unit === 'in'
/** [display unit label, factor from metric qty] */
export function qtyUnit(metricUnit, unit) {
  if (isImperial(unit) && IMPERIAL[metricUnit]) return IMPERIAL[metricUnit]
  return [{ m2: 'm²', m3: 'm³' }[metricUnit] || metricUnit, 1]
}
export function money(n, currency = 'USD', { compact = false } = {}) {
  const c = CURRENCIES[currency] || CURRENCIES.USD
  try {
    return new Intl.NumberFormat(c.locale, { style: 'currency', currency, maximumFractionDigits: compact || Math.abs(n) >= 100 ? 0 : 2, notation: compact ? 'compact' : 'standard' }).format(n)
  } catch { return `${c.symbol}${Math.round(n).toLocaleString()}` }
}
export function fmtQty(qty, metricUnit, unit) {
  const [label, f] = qtyUnit(metricUnit, unit)
  const v = qty * f
  return `${v >= 1000 ? Math.round(v).toLocaleString() : (Math.round(v * 100) / 100).toLocaleString()} ${label}`
}

/** CSV of the bill of quantities. */
export function boqCsv(est, unit) {
  const esc = (v) => (/[",\n]/.test(`${v}`) ? `"${`${v}`.replace(/"/g, '""')}"` : `${v}`)
  const rows = [['Category', 'Item', 'Quantity', 'Unit', `Rate (${est.currency})`, `Amount (${est.currency})`]]
  for (const l of est.lines) {
    const [label, f] = qtyUnit(l.unit, unit)
    rows.push([l.category, l.label, (l.qty * f).toFixed(2), label, (l.rate / f).toFixed(2), l.amount.toFixed(0)])
  }
  rows.push([], ['', 'Subtotal', '', '', '', est.subtotal.toFixed(0)], ['', 'Contingency', '', '', '', est.contingency.toFixed(0)],
    ['', 'Professional fees', '', '', '', est.fees.toFixed(0)], ['', 'Tax', '', '', '', est.tax.toFixed(0)], ['', 'TOTAL', '', '', '', est.total.toFixed(0)])
  return rows.map((r) => r.map(esc).join(',')).join('\n')
}
