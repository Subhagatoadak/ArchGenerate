// Multi-page project PDF: cover, summary & schedules, floor plans, structural plans and
// schedules, 3D views, site, regulations, build guide and interiors.
import { jsPDF } from 'jspdf'
import { autoTable } from 'jspdf-autotable'
import { FLOOR_COLORS, area, fmt, levelOf, num } from './drawing'
import { LAYERS, arcPoints, cadPrimitives, fitScale, hasStructure, primBounds } from './cad'
import { UNITS, fmtArea, fmtLen } from './units'
import { SIDES, allViews, arrangePrims } from './elevations'
import { fmtQty, money as fmtMoney, qtyUnit } from './estimate'

const ACCENT = [79, 70, 229]
const INK = [15, 23, 42]
const MUTED = [100, 116, 139]
const LINE = [226, 232, 240]
const SOFT = [248, 250, 252]
const M = 16

/** Standard PDF fonts only cover Latin-1 (+ a few symbols): map or drop the rest. */
export const pdfText = (v) => {
  if (v === null || v === undefined) return ''
  if (typeof v === 'object') v = Array.isArray(v) ? v.map(pdfText).join(', ') : Object.values(v).map(pdfText).filter(Boolean).join(' - ')
  return String(v)
    .replace(/₹/g, 'Rs ')
    .replace(/[→⇒➜]/g, '->').replace(/←/g, '<-')
    .replace(/[“”„]/g, '"').replace(/[‘’‚]/g, "'")
    .replace(/≈/g, '~').replace(/≤/g, '<=').replace(/≥/g, '>=').replace(/[✓✔]/g, 'v').replace(/[✗✘]/g, 'x')
    .replace(/\*\*(.+?)\*\*/g, '$1') // markdown bold
    .replace(/[^\x09\x0A\x0D\x20-\x7E\xA0-\xFF€–—•…]/g, '')
    .trim()
}
const money = (n, cur) => {
  if (typeof n !== 'number') return pdfText(n ?? '-')
  try { return pdfText(new Intl.NumberFormat('en', { style: 'currency', currency: cur || 'USD', maximumFractionDigits: 0 }).format(n)) } catch { return `${cur || ''} ${Math.round(n).toLocaleString('en')}` }
}
const hexRgb = (hex) => {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || '').trim())
  if (!m) return [200, 200, 200]
  const n = parseInt(m[1], 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

class Writer {
  constructor(title, compress = true) {
    this.pdf = new jsPDF({ unit: 'mm', format: 'a4', compress })
    this.title = title
    this.y = M
    this.toc = []
    this.noFooter = new Set()
  }
  get W() { return this.pdf.internal.pageSize.getWidth() }
  get H() { return this.pdf.internal.pageSize.getHeight() }
  get orientation() { return this.W > this.H ? 'l' : 'p' }
  page(orientation = this.orientation) { this.pdf.addPage('a4', orientation); this.y = M + 4 }
  ensure(h) { if (this.y + h > this.H - 16) this.page() }
  font(size, style = 'normal', color = INK) { this.pdf.setFont('helvetica', style); this.pdf.setFontSize(size); this.pdf.setTextColor(...color) }

  section(title, { orientation = 'p', fresh = true } = {}) {
    if (fresh) this.page(orientation)
    this.toc.push([title, this.pdf.getNumberOfPages()])
    this.font(19, 'bold')
    this.pdf.text(pdfText(title), M, this.y + 6)
    this.pdf.setFillColor(...ACCENT)
    this.pdf.rect(M, this.y + 9.5, 16, 1.1, 'F')
    this.y += 17
  }
  h2(text) {
    this.ensure(14)
    this.y += 2
    this.font(12.5, 'bold')
    this.pdf.text(pdfText(text), M, this.y)
    this.y += 6.5
  }
  para(text, { size = 10, color = INK, style = 'normal' } = {}) {
    const t = pdfText(text)
    if (!t) return
    this.font(size, style, color)
    const lh = size * 0.43
    for (const line of this.pdf.splitTextToSize(t, this.W - 2 * M)) {
      this.ensure(lh + 1)
      this.pdf.text(line, M, this.y)
      this.y += lh
    }
    this.y += 2.5
  }
  bullets(items, { size = 9.5 } = {}) {
    if (!items?.length) return
    this.font(size)
    const lh = size * 0.43
    for (const it of items) {
      const lines = this.pdf.splitTextToSize(pdfText(it), this.W - 2 * M - 6)
      this.ensure(lines.length * lh + 1.5)
      this.pdf.setFillColor(...ACCENT)
      this.pdf.circle(M + 1.3, this.y - 1.2, 0.7, 'F')
      lines.forEach((l) => { this.pdf.text(l, M + 5, this.y); this.y += lh })
      this.y += 1.2
    }
    this.y += 2
  }
  kv(rows) {
    const body = rows.filter(([, v]) => v !== undefined && v !== null && v !== '').map(([k, v]) => [pdfText(k), pdfText(v)])
    if (!body.length) return
    this.table(null, body, { columnStyles: { 0: { cellWidth: 52, textColor: MUTED }, 1: { fontStyle: 'bold' } }, theme: 'plain' })
  }
  table(head, body, opts = {}) {
    if (!body?.length) return
    this.ensure(18)
    autoTable(this.pdf, {
      startY: this.y,
      head: head ? [head.map(pdfText)] : undefined,
      body: body.map((r) => r.map((c) => pdfText(c))),
      margin: { left: M, right: M, top: M + 4, bottom: 18 },
      styles: { font: 'helvetica', fontSize: 8.6, cellPadding: 1.9, textColor: INK, lineColor: LINE, lineWidth: 0.1, overflow: 'linebreak' },
      headStyles: { fillColor: [241, 245, 249], textColor: INK, fontStyle: 'bold' },
      alternateRowStyles: { fillColor: [251, 251, 253] },
      ...opts,
    })
    this.y = this.pdf.lastAutoTable.finalY + 6
  }
  image(src, { maxH, caption, x, w } = {}) {
    if (!src) return
    const props = this.pdf.getImageProperties(src)
    const full = w ?? this.W - 2 * M
    let iw = full, ih = (full * props.height) / props.width
    const lim = Math.min(maxH ?? Infinity, this.H - this.y - 18 - (caption ? 9 : 3))
    if (ih > lim) { ih = lim; iw = (ih * props.width) / props.height }
    this.ensure(ih + (caption ? 8 : 3))
    const left = (x ?? M) + (full - iw) / 2
    this.pdf.setDrawColor(...LINE)
    this.pdf.setLineWidth(0.2)
    this.pdf.addImage(src, src.startsWith('data:image/jpeg') ? 'JPEG' : 'PNG', left, this.y, iw, ih, undefined, 'FAST')
    this.pdf.roundedRect(left, this.y, iw, ih, 1.5, 1.5, 'S')
    this.y += ih + 2
    if (caption) {
      this.font(8.5, 'normal', MUTED)
      this.pdf.text(pdfText(caption), left + iw / 2, this.y + 3, { align: 'center' })
      this.y += 7
    }
  }
  stats(items) {
    const n = items.length
    const gap = 4
    const bw = (this.W - 2 * M - gap * (n - 1)) / n
    this.ensure(24)
    items.forEach(([value, label], i) => {
      const x = M + i * (bw + gap)
      this.pdf.setFillColor(...SOFT)
      this.pdf.setDrawColor(...LINE)
      this.pdf.roundedRect(x, this.y, bw, 20, 2.5, 2.5, 'FD')
      this.font(14, 'bold')
      this.pdf.text(pdfText(value), x + bw / 2, this.y + 9.5, { align: 'center', maxWidth: bw - 4 })
      this.font(8, 'normal', MUTED)
      this.pdf.text(pdfText(label), x + bw / 2, this.y + 15.5, { align: 'center', maxWidth: bw - 4 })
    })
    this.y += 26
  }
  finish() {
    const n = this.pdf.getNumberOfPages()
    for (let i = 2; i <= n; i++) {
      if (this.noFooter.has(i)) continue
      this.pdf.setPage(i)
      const W = this.W, H = this.H
      this.pdf.setDrawColor(...LINE)
      this.pdf.setLineWidth(0.2)
      this.pdf.line(M, H - 11, W - M, H - 11)
      this.font(7.5, 'normal', MUTED)
      this.pdf.text(pdfText(this.title), M, H - 6.5)
      this.pdf.text(`ArchGenerate  ·  ${i} / ${n}`, W - M, H - 6.5, { align: 'right' })
    }
  }
}

const roomsOf = (d) => d.elements.filter((e) => e.type === 'room' && !e.hidden)

// ---------------------------------------------------------------------------
// Construction drawing sheet: A3 landscape, true scale, vector, monochrome plot
// style with real lineweights, border and title block.
// ---------------------------------------------------------------------------
const SHEET_DASH = { HIDDEN: [0.3, 0.15], CENTER: [1.2, 0.25, 0.25, 0.25], PHANTOM: [1.2, 0.25, 0.25, 0.25, 0.25, 0.25] }

export function drawCadSheet(w, drawing, level, { structure = false, title, number, unit = 'm', date = new Date(), prims: given, note } = {}) {
  const pdf = w.pdf
  pdf.addPage('a3', 'l')
  const page = pdf.getNumberOfPages()
  w.noFooter.add(page)
  const W = pdf.internal.pageSize.getWidth(), H = pdf.internal.pageSize.getHeight()
  const prims = given || cadPrimitives(drawing, level, { unit, structure, furniture: !structure, landscape: !structure, allSides: true, footingTags: false })
  const tbH = 34
  const area = { x: 20, y: 18, w: W - 40, h: H - 18 - 12 - tbH - 8 }
  const b = primBounds(prims)
  const scale = fitScale(b, area.w, area.h)
  const k = 1000 / scale // mm on paper per metre
  const ox = area.x + (area.w - b.w * k) / 2 - b.x * k
  const oy = area.y + (area.h - b.h * k) / 2 - b.y * k
  const X = (p) => ox + p[0] * k, Y = (p) => oy + p[1] * k

  // frame
  pdf.setDrawColor(0); pdf.setLineDashPattern([], 0)
  pdf.setLineWidth(0.25); pdf.rect(7, 7, W - 14, H - 14)
  pdf.setLineWidth(0.7); pdf.rect(12, 12, W - 24, H - 24)

  // drawing
  const pt = (hm) => (hm * k) / 0.3528 / 0.72
  for (const p of prims) {
    const layer = LAYERS[p.l] || { lw: 0.18, lt: 'CONTINUOUS' }
    const grey = p.l.startsWith('S-') && p.l !== 'S-COLS' ? 70 : p.l === 'A-ANNO-DIMS' || p.l === 'A-FURN' || p.l.startsWith('L-') ? 60 : 0
    pdf.setDrawColor(grey)
    pdf.setLineWidth(layer.lw)
    const dash = SHEET_DASH[p.lt || layer.lt]
    pdf.setLineDashPattern(dash ? dash.map((d) => d * k) : [], 0)
    if (p.k === 'line') pdf.line(X(p.a), Y(p.a), X(p.b), Y(p.b))
    else if (p.k === 'poly' || p.k === 'solid') {
      const pts = p.pts
      const segs = pts.slice(1).map((q, i) => [(q[0] - pts[i][0]) * k, (q[1] - pts[i][1]) * k])
      if (p.k === 'solid') {
        const f = p.l === 'S-COLS' ? 20 : p.l === 'A-SECT' ? 70 : 205
        pdf.setFillColor(f, f, f)
        pdf.lines(segs, X(pts[0]), Y(pts[0]), [1, 1], 'F', true)
      } else pdf.lines(segs, X(pts[0]), Y(pts[0]), [1, 1], 'S', p.closed)
    } else if (p.k === 'circle') pdf.circle(X(p.c), Y(p.c), p.r * k, 'S')
    else if (p.k === 'arc') {
      const pts = arcPoints(p, 24)
      for (let i = 1; i < pts.length; i++) pdf.line(X(pts[i - 1]), Y(pts[i - 1]), X(pts[i]), Y(pts[i]))
    } else if (p.k === 'text') {
      pdf.setFont('helvetica', p.l === 'A-AREA-IDEN' && /^[A-Z0-9 \-&']+$/.test(p.t) ? 'bold' : 'normal')
      pdf.setFontSize(Math.max(4, pt(p.h)))
      pdf.setTextColor(grey)
      pdf.text(pdfText(p.t), X(p.p), Y(p.p), { align: p.align === 'left' ? 'left' : p.align === 'right' ? 'right' : 'center', baseline: 'middle', angle: p.rot ? -p.rot : 0 })
    }
  }
  pdf.setLineDashPattern([], 0)

  // scale bar + north arrow (just above the title block, left)
  const sbY = H - 12 - tbH - 9, sbX = 20
  const step = unit === 'ft' || unit === 'in' ? 0.3048 * (scale >= 200 ? 10 : 5) : scale >= 200 ? 5 : 1
  pdf.setLineWidth(0.25); pdf.setDrawColor(0); pdf.setTextColor(0); pdf.setFont('helvetica', 'normal'); pdf.setFontSize(7)
  for (let i = 0; i < 5; i++) {
    pdf.setFillColor(i % 2 ? 255 : 0)
    pdf.rect(sbX + i * step * k, sbY, step * k, 1.6, 'FD')
  }
  pdf.text('0', sbX, sbY - 1.2, { align: 'center' })
  pdf.text(fmtLen(5 * step, unit), sbX + 5 * step * k, sbY - 1.2, { align: 'center' })
  pdf.text(`SCALE 1:${scale}`, sbX + 5 * step * k + 8, sbY + 1.4)
  const na = num(drawing.settings?.north_angle) * Math.PI / 180
  const nx = W - 26, ny = sbY - 4
  if (!given) {
  pdf.circle(nx, ny, 6, 'S')
  const tip = [nx + Math.sin(-na) * 5.5, ny - Math.cos(-na) * 5.5]
  const l = [nx + Math.sin(-na + 2.6) * 4, ny - Math.cos(-na + 2.6) * 4], r = [nx + Math.sin(-na - 2.6) * 4, ny - Math.cos(-na - 2.6) * 4]
  pdf.setFillColor(0); pdf.triangle(tip[0], tip[1], l[0], l[1], nx, ny, 'F'); pdf.triangle(tip[0], tip[1], r[0], r[1], nx, ny, 'S')
  pdf.setFontSize(8); pdf.setFont('helvetica', 'bold'); pdf.text('N', tip[0], tip[1] - 1.5, { align: 'center' })
  }

  // title block (bottom, full width)
  const tx = 12, ty = H - 12 - tbH, tw = W - 24
  pdf.setLineWidth(0.5); pdf.line(tx, ty, tx + tw, ty)
  pdf.setLineWidth(0.25)
  const cols = [0, 0.36, 0.58, 0.72, 0.86, 1].map((f) => tx + f * tw)
  cols.slice(1, -1).forEach((cx) => pdf.line(cx, ty, cx, ty + tbH))
  pdf.line(cols[2], ty + tbH / 2, tx + tw, ty + tbH / 2)
  const cell = (x, y, label, value, size = 10, bold = true) => {
    pdf.setFont('helvetica', 'normal'); pdf.setFontSize(6); pdf.setTextColor(90); pdf.text(label.toUpperCase(), x + 2.5, y + 4)
    pdf.setFont('helvetica', bold ? 'bold' : 'normal'); pdf.setFontSize(size); pdf.setTextColor(0)
    pdf.text(pdf.splitTextToSize(pdfText(value), (x === cols[0] ? cols[1] - cols[0] : 60) - 5).slice(0, 2), x + 2.5, y + 10)
  }
  cell(cols[0], ty, 'Project', drawing.name || 'Design', 14)
  pdf.setFont('helvetica', 'normal'); pdf.setFontSize(6.5); pdf.setTextColor(90)
  pdf.text(pdf.splitTextToSize('Generated by ArchGenerate. Indicative design drawing: verify all dimensions on site and have structure and compliance reviewed by a licensed professional before construction.', cols[1] - cols[0] - 5), cols[0] + 2.5, ty + 24)
  cell(cols[1], ty, 'Drawing', title, 12)
  pdf.setFont('helvetica', 'normal'); pdf.setFontSize(7.5); pdf.setTextColor(60)
  pdf.text(pdfText(`${UNITS[unit]?.label || 'Metres'}. ${note || (structure ? 'Columns solid, beams and footings hidden lines, grid on centre lines.' : 'Walls poched, dimensions to wall centre lines.')}`), cols[1] + 2.5, ty + 22, { maxWidth: cols[2] - cols[1] - 5 })
  cell(cols[2], ty, 'Scale (A3)', `1:${scale}`)
  cell(cols[3], ty, 'Date', date.toLocaleDateString('en-GB'))
  cell(cols[4], ty, 'Sheet', number, 16)
  cell(cols[2], ty + tbH / 2, 'Units', unit === 'ft' ? 'feet-inches' : UNITS[unit]?.label.toLowerCase() || 'metres', 9, false)
  cell(cols[3], ty + tbH / 2, 'Status', 'Preliminary', 9, false)
  cell(cols[4], ty + tbH / 2, 'Drawn', 'ArchGenerate', 9, false)
  pdf.setTextColor(0); pdf.setDrawColor(0); pdf.setLineWidth(0.2)
  return { page, scale }
}
const levelName = (l) => (l === 0 ? 'Ground floor' : `Floor ${l}`)

/**
 * images: { cover, plans:[{level, png}], structure:[{level, png}], views:[{label, src}] }
 * Returns a jsPDF instance (call .output('blob')).
 */
export function buildPdf({ drawing, images = {}, site, nearby, siteAnalysis, regulations, compliance, structural, guide, interior, check, location, compress = true, cadSheets = true, cost, checks, cuts, renders = [] }) {
  const w = new Writer(drawing.name, compress)
  const pdf = w.pdf
  const rooms = roomsOf(drawing)
  const levels = [...new Set(drawing.elements.filter((e) => !e.hidden).map(levelOf))].sort((a, b) => a - b)
  const built = rooms.reduce((a, r) => a + area(r), 0)
  const g = guide?.report
  const unit = UNITS[drawing.settings?.units] ? drawing.settings.units : 'm'
  const A = (m2) => pdfText(fmtArea(m2, unit))
  const Lm = (m) => pdfText(fmtLen(m, unit))
  const uShort = unit === 'ft' ? 'ft-in' : unit
  const where = site?.address || [location?.city, location?.state, location?.country].filter(Boolean).join(', ')

  // ------------------------------------------------------------- cover
  const coverH = 150
  if (images.cover) {
    const p = pdf.getImageProperties(images.cover)
    const h = Math.max(coverH, (w.W * p.height) / p.width)
    pdf.addImage(images.cover, images.cover.startsWith('data:image/jpeg') ? 'JPEG' : 'PNG', 0, coverH - h, w.W, h, undefined, 'FAST')
    pdf.setFillColor(255, 255, 255)
    pdf.rect(0, coverH, w.W, w.H - coverH, 'F')
  } else {
    pdf.setFillColor(...ACCENT)
    pdf.rect(0, 0, w.W, coverH, 'F')
  }
  pdf.setFillColor(...ACCENT)
  pdf.rect(0, coverH, w.W, 2, 'F')
  w.y = coverH + 18
  w.font(9, 'bold', ACCENT)
  pdf.text('ARCHITECTURAL PROJECT REPORT', M, w.y)
  w.y += 11
  w.font(28, 'bold')
  for (const l of pdf.splitTextToSize(pdfText(drawing.name), w.W - 2 * M).slice(0, 2)) { pdf.text(l, M, w.y); w.y += 11 }
  w.font(11, 'normal', MUTED)
  if (where) { for (const l of pdf.splitTextToSize(pdfText(where), w.W - 2 * M).slice(0, 2)) { pdf.text(l, M, w.y); w.y += 5.5 } }
  pdf.text(new Date().toLocaleDateString('en', { year: 'numeric', month: 'long', day: 'numeric' }), M, w.y)
  w.y += 10
  w.stats([
    [rooms.length, 'rooms'],
    [A(built), 'built-up area'],
    [levels.filter((l) => rooms.some((r) => levelOf(r) === l)).length || 1, rooms.length && levels.length > 1 ? 'floors' : 'floor'],
    [g?.cost_estimate ? money(g.cost_estimate.low, g.cost_estimate.currency) : g?.timeline_weeks ? `${g.timeline_weeks} wk` : `${drawing.elements.length}`, g?.cost_estimate ? 'estimated from' : g?.timeline_weeks ? 'to build' : 'elements'],
  ])
  const tocY = w.y

  // ------------------------------------------------------------- summary & schedules
  w.section('Project summary')
  w.para(`${pdfText(drawing.name)}: ${rooms.length} rooms, ${A(built)} of floor area on ${Math.max(1, new Set(rooms.map(levelOf)).size)} floor(s).${where ? ` Site: ${pdfText(where)}.` : ''}`)
  const byLevel = levels.map((l) => {
    const rs = rooms.filter((r) => levelOf(r) === l)
    return [levelName(l), rs.length, A(rs.reduce((a, r) => a + area(r), 0))]
  }).filter((r) => r[1] > 0)
  if (byLevel.length) { w.h2('Area by floor'); w.table(['Floor', 'Rooms', 'Area'], [...byLevel, ['Total', rooms.length, A(built)]]) }
  if (rooms.length) {
    w.h2('Room schedule')
    w.table(['Room', 'Floor', 'Size', 'Area', 'Floor finish', 'Height'],
      rooms.map((r) => [r.name || r.id, levelOf(r), `${Lm(num(r.w))} x ${Lm(num(r.h))}`, A(area(r)), r.floor || '-', Lm(r.height ? num(r.height) : num(drawing.settings?.wall_height, 3))]))
  }
  const openings = drawing.elements.filter((e) => (e.type === 'door' || e.type === 'window') && !e.hidden)
  if (openings.length) {
    w.h2('Door & window schedule')
    const groups = new Map()
    openings.forEach((o) => {
      const k = `${o.type}|${Lm(num(o.width, o.type === 'door' ? 0.9 : 1.5))}|${levelOf(o)}`
      groups.set(k, (groups.get(k) || 0) + 1)
    })
    w.table(['Type', 'Width', 'Floor', 'Count'], [...groups.entries()].map(([k, n]) => { const [t, wd, l] = k.split('|'); return [t, wd, l, n] }))
  }
  const green = drawing.elements.filter((e) => ['tree', 'shrub', 'lawn', 'garden_bed', 'hedge', 'pool', 'path', 'fence'].includes(e.type))
  if (green.length) {
    w.h2('Landscape')
    const t = (k) => green.filter((e) => e.type === k)
    w.kv([
      ['Trees', t('tree').length || undefined], ['Shrubs', t('shrub').length || undefined],
      ['Lawn', t('lawn').length ? A(t('lawn').reduce((a, e) => a + area(e), 0)) : undefined],
      ['Garden beds', t('garden_bed').length ? A(t('garden_bed').reduce((a, e) => a + area(e), 0)) : undefined],
      ['Pool', t('pool').length ? A(t('pool').reduce((a, e) => a + area(e), 0)) : undefined],
      ['Hedges / fences', t('hedge').length + t('fence').length || undefined],
    ])
  }
  const s = { ...drawing.settings }
  w.h2('Finishes & settings')
  w.kv([
    ['Units', UNITS[unit].label], ['Wall height', Lm(num(s.wall_height, 3))], ['Wall thickness', Lm(num(s.wall_thickness, 0.2))],
    ['Exterior', s.exterior_material], ['Roof', `${s.roof_style || 'flat'}${s.roof_material ? `, ${s.roof_material}` : ''}`],
    ['Floor finishes', [...new Set(rooms.map((r) => r.floor).filter((f) => FLOOR_COLORS[f]))].join(', ') || undefined],
  ])

  // ------------------------------------------------------------- floor plans
  for (const [i, p] of (images.plans || []).entries()) {
    w.section(i === 0 ? 'Floor plans' : `Floor plans (${levelName(p.level).toLowerCase()})`, { orientation: p.orientation || 'l' })
    w.image(p.png, { caption: `${levelName(p.level)} plan. Dimensions in ${UNITS[unit].label.toLowerCase()}.` })
  }

  // ------------------------------------------------------------- construction drawings (A3, to scale)
  if (cadSheets && levels.length && drawing.elements.length) {
    let sheetNo = 0
    const first = pdf.getNumberOfPages() + 1
    for (const l of levels) {
      if (!drawing.elements.some((e) => levelOf(e) === l && !e.hidden && ['room', 'wall'].includes(e.type))) continue
      sheetNo += 1
      drawCadSheet(w, drawing, l, { title: `${levelName(l)} plan`, number: `A-${100 + sheetNo}`, unit })
    }
    const views = allViews(drawing, cuts)
    const elev = views.filter((v) => SIDES.includes(v.key)), sect = views.filter((v) => !SIDES.includes(v.key))
    if (elev.length) drawCadSheet(w, drawing, 0, { prims: arrangePrims(elev.map((v) => v.prims), 2, 3), title: 'Elevations', number: 'A-201', unit, note: 'Elevations generated from the plan. Heights to finished floor levels.' })
    if (sect.length) drawCadSheet(w, drawing, 0, { prims: arrangePrims(sect.map((v) => v.prims), sect.length > 1 && sect[0].prims.length ? 2 : 1, 3), title: 'Sections', number: 'A-301', unit, note: 'Cut walls and slabs solid. Cut positions shown in the key plan of the app.' })
    let sNo = 0
    for (const l of levels) {
      if (!hasStructure(drawing, l)) continue
      sNo += 1
      drawCadSheet(w, drawing, l, { structure: true, title: `${levelName(l)} structural framing plan`, number: `S-${100 + sNo}`, unit })
    }
    if (pdf.getNumberOfPages() >= first) w.toc.push(['Construction drawings (A3, to scale)', first])
  }

  // ------------------------------------------------------------- structure
  const sr = structural?.report
  const members = drawing.elements.filter((e) => ['column', 'beam', 'footing'].includes(e.type) && !e.hidden)
  if (images.structure?.length || sr || members.length) {
    for (const [i, p] of (images.structure || []).entries()) {
      w.section(i === 0 ? 'Structural plans' : `Structural plan (${levelName(p.level).toLowerCase()})`, { orientation: p.orientation || 'l' })
      w.image(p.png, { caption: `${levelName(p.level)}: columns (grey), beams (purple), footings (orange, dashed).` })
    }
    w.section('Structural design', { orientation: 'p' })
    if (sr) {
      if (sr.system) w.para(`System: ${sr.system}`, { style: 'bold' })
      w.para(sr.summary)
      if (sr.foundation) {
        w.h2('Foundation')
        w.kv([['Type', sr.foundation.type], ['Depth', sr.foundation.depth_m != null ? `${sr.foundation.depth_m} m` : undefined], ['Typical size', sr.foundation.typical_size]])
        w.para(sr.foundation.reasoning, { size: 9, color: MUTED })
      }
      if (sr.members?.length) { w.h2('Members & reinforcement'); w.table(['Member', 'Count', 'Size', 'Reinforcement', 'Notes'], sr.members.map((m) => [m.member, m.count ?? '', m.size, m.reinforcement, m.notes || ''])) }
      if (sr.materials?.length) { w.h2('Materials'); w.kv(sr.materials.map((m) => [m.item, m.spec])) }
      if (sr.design_basis) {
        w.h2('Design basis')
        w.kv([['Codes', sr.design_basis.codes], ['Soil bearing', sr.design_basis.assumed_soil_bearing], ...Object.entries(sr.design_basis.loads || {})])
      }
      if (sr.strength_tips?.length) { w.h2('How to make it strong'); w.bullets(sr.strength_tips) }
      if (sr.earthquake_wind_measures?.length) { w.h2('Earthquake & wind'); w.bullets(sr.earthquake_wind_measures) }
    }
    if (members.length) {
      w.h2('Member schedule (from the drawing)')
      const groups = new Map()
      for (const m of members) {
        const size = m.type === 'beam' ? `${Math.round(num(m.width, 0.23) * 1000)} x ${Math.round(num(m.depth, 0.45) * 1000)} mm` : m.type === 'column' ? `${Math.round(num(m.w) * 1000)} x ${Math.round(num(m.h) * 1000)} mm` : `${fmt(num(m.w))} x ${fmt(num(m.h))} m, ${fmt(num(m.depth, 1.5))} m deep`
        const k = `${m.type}|${size}|${levelOf(m)}`
        const g2 = groups.get(k) || { n: 0, span: 0, tags: [] }
        g2.n += 1
        if (m.tag) g2.tags.push(m.tag)
        if (m.type === 'beam') g2.span = Math.max(g2.span, Math.hypot(num(m.x2) - num(m.x1), num(m.y2) - num(m.y1)))
        groups.set(k, g2)
      }
      w.table(['Member', 'Size', 'Floor', 'Count', 'Max span / marks'], [...groups.entries()].map(([k, v]) => {
        const [t, size, l] = k.split('|')
        return [t, size, l, v.n, t === 'beam' ? `${fmt(v.span)} m` : v.tags.slice(0, 12).join(' ') + (v.tags.length > 12 ? ' ...' : '')]
      }))
    }
    if (check?.issues?.length) {
      w.h2('Structure check')
      w.table(['Severity', 'Finding'], check.issues.map((i) => [i.level, i.text]), { columnStyles: { 0: { cellWidth: 24, fontStyle: 'bold' } } })
    } else if (check && members.length) {
      w.para('Structure check: no problems found (columns on walls, footings under columns, spans within limits).', { color: [22, 128, 61] })
    }
    if (sr?.warnings?.length) { w.h2('Verify with an engineer'); w.bullets(sr.warnings) }
  }

  // ------------------------------------------------------------- photorealistic views
  if (renders.length) {
    w.section('Photorealistic views', { orientation: 'p' })
    w.para('AI-generated photographs of the design, guided by the 3D model and the elevation drawings. Indicative of materials, light and atmosphere.', { size: 9, color: MUTED })
    renders.forEach((r) => w.image(r.src, { maxH: (w.H - 50) / 2, caption: r.label }))
  }

  // ------------------------------------------------------------- cost estimate
  if (cost?.lines?.length) {
    w.section('Cost estimate', { orientation: 'p' })
    const cur = cost.currency
    const $ = (n) => pdfText(fmtMoney(n, cur))
    w.stats([
      [$(cost.total), 'estimated total'],
      [$(cost.perArea / qtyUnit('m2', unit)[1]), `per ${pdfText(qtyUnit('m2', unit)[0])}`],
      [pdfText(fmtQty(cost.floorArea, 'm2', unit)), 'floor area'],
    ])
    w.table(['Category', 'Item', 'Quantity', 'Rate', 'Amount'], cost.lines.map((l) => {
      const [ul, f] = qtyUnit(l.unit, unit)
      return [l.category, l.label, pdfText(fmtQty(l.qty, l.unit, unit)), `${$(l.rate / f)} / ${pdfText(ul)}`, $(l.amount)]
    }), { columnStyles: { 2: { halign: 'right' }, 3: { halign: 'right' }, 4: { halign: 'right' } } })
    w.kv([
      ['Subtotal', $(cost.subtotal)], ['Contingency', $(cost.contingency)], ['Design & supervision fees', $(cost.fees)],
      ...(cost.tax ? [['Tax', $(cost.tax)]] : []), ['Total', $(cost.total)],
    ])
    w.para('Indicative estimate measured from the drawing with editable unit rates. Get contractor quotes before committing.', { size: 8.5, color: MUTED })
  }

  // ------------------------------------------------------------- design checks
  if (checks?.items && checks.score !== null) {
    w.section('Design review', { orientation: 'p' })
    w.stats([[`${checks.score}/100`, 'design score'], [checks.counts.error, 'must fix'], [checks.counts.warn, 'worth fixing'], [checks.counts.info, 'notes']])
    if (checks.items.length) {
      w.table(['', 'Issue', 'Details'], checks.items.map((i) => [i.severity === 'error' ? 'Must fix' : i.severity === 'warn' ? 'Improve' : 'Note', i.title, i.detail]))
    } else w.para('No issues found by the built-in design checks.')
  }

  // ------------------------------------------------------------- 3D views
  const views = images.views || []
  if (views.length) {
    w.section('3D views', { orientation: 'p' })
    const half = (w.H - w.y - 30) / 2
    views.forEach((v, i) => {
      if (i > 0 && i % 2 === 0) { w.page(); }
      w.image(v.src, { maxH: half, caption: v.label })
    })
  }

  // ------------------------------------------------------------- site
  const a = siteAnalysis?.report
  if (site || nearby?.length || a) {
    w.section('Site & neighbourhood', { orientation: 'p' })
    if (site) w.kv([['Address', site.address], ['Coordinates', `${site.lat.toFixed(5)}, ${site.lon.toFixed(5)}`]])
    if (nearby?.length) {
      w.h2('Nearest places')
      w.table(['Category', 'Nearest', 'Distance', 'Also nearby'], nearby.filter((c) => c.items?.length).map((c) => [
        c.label, c.items[0].name, `${(c.items[0].distance_m / 1000).toFixed(1)} km ${c.items[0].direction || ''}`, c.items.slice(1, 3).map((x) => `${x.name} (${(x.distance_m / 1000).toFixed(1)} km)`).join('; '),
      ]))
    }
    if (a) {
      w.h2('Site analysis')
      w.para(a.summary)
      if (a.climate) w.kv([['Summer max', a.climate.summer_max_c != null ? `${a.climate.summer_max_c} °C` : undefined], ['Winter min', a.climate.winter_min_c != null ? `${a.climate.winter_min_c} °C` : undefined], ['Annual rainfall', a.climate.annual_rainfall_mm != null ? `${a.climate.annual_rainfall_mm} mm` : undefined], ['Prevailing wind', a.climate.prevailing_wind]])
      if (a.soil) w.kv([['Likely soil', a.soil.likely_type], ['Bearing capacity', a.soil.bearing_capacity], ['Recommendation', a.soil.recommendation]])
      if (a.risks?.length) { w.h2('Risks'); w.table(['Risk', 'Level', 'Details', 'Mitigation'], a.risks.map((r) => [r.name, r.level, r.details, r.mitigation])) }
      if (a.sun_and_orientation?.length) { w.h2('Sun & orientation'); w.bullets(a.sun_and_orientation) }
      if (a.design_recommendations?.length) { w.h2('Design recommendations'); w.bullets(a.design_recommendations) }
      if (a.local_building_practices?.length) { w.h2('Local building practice'); w.bullets(a.local_building_practices) }
    }
  }

  // ------------------------------------------------------------- regulations
  if (regulations) {
    w.section('Regulations & permits', { orientation: 'p' })
    w.para(regulations.summary)
    if (regulations.design_constraints?.length) { w.h2('Design constraints'); w.bullets(regulations.design_constraints) }
    for (const c of regulations.categories || []) {
      if (!c.items?.length) continue
      w.h2(c.name)
      w.table(['Rule', 'Authority', 'Requirements'], c.items.map((i) => [i.title, i.authority || '', [i.description, ...(i.key_requirements || [])].filter(Boolean).join('\n- ')]), { columnStyles: { 0: { cellWidth: 42, fontStyle: 'bold' }, 1: { cellWidth: 32 } } })
    }
    if (regulations.permits?.length) { w.h2('Permits'); w.table(['Permit', 'Authority', 'When'], regulations.permits.map((p) => [p.name, p.authority, p.when])) }
    if (compliance) {
      w.h2(`Compliance check${compliance.score != null ? `: ${compliance.score}/100` : ''}`)
      w.para(compliance.overall)
      if (compliance.issues?.length) w.table(['Severity', 'Rule', 'Finding', 'Fix'], compliance.issues.map((i) => [i.severity, i.rule, i.finding, i.recommendation || '']))
    }
    if (regulations.disclaimer) w.para(regulations.disclaimer, { size: 8.5, color: MUTED })
  }

  // ------------------------------------------------------------- build guide
  if (g) {
    w.section('How to build it', { orientation: 'p' })
    w.para(g.overview)
    const ce = g.cost_estimate
    w.stats([
      [ce ? money(ce.low, ce.currency) : '-', 'cost from'],
      [ce ? money(ce.high, ce.currency) : '-', 'cost up to'],
      [g.timeline_weeks ? `${g.timeline_weeks} wk` : '-', 'timeline'],
    ])
    if (ce?.basis) w.para(ce.basis, { size: 8.5, color: MUTED })
    const phases = g.phases || []
    if (phases.length) {
      w.h2('Timeline')
      const total = phases.reduce((acc, p) => acc + (+p.duration_weeks || 0), 0) || 1
      const labelW = 52, barX = M + labelW, barW = w.W - 2 * M - labelW - 14
      let acc = 0
      for (const p of phases) {
        w.ensure(7)
        const d = +p.duration_weeks || 0
        w.font(8.5)
        pdf.text(pdfText(p.name).slice(0, 34), M, w.y + 3.2)
        pdf.setFillColor(241, 245, 249)
        pdf.roundedRect(barX, w.y, barW, 4.2, 2, 2, 'F')
        pdf.setFillColor(...ACCENT)
        pdf.roundedRect(barX + (acc / total) * barW, w.y, Math.max(2, (d / total) * barW), 4.2, 2, 2, 'F')
        w.font(8, 'normal', MUTED)
        pdf.text(`${d} wk`, w.W - M, w.y + 3.2, { align: 'right' })
        acc += d
        w.y += 6.5
      }
      w.y += 4
      for (const p of phases) {
        w.h2(`${p.name}${p.duration_weeks ? ` (${p.duration_weeks} weeks)` : ''}`)
        for (const [title, key] of [['Steps', 'steps'], ['Materials', 'materials'], ['Quality checks', 'quality_checks'], ['Tips', 'tips']]) {
          if (!p[key]?.length) continue
          w.para(title, { size: 9, style: 'bold', color: MUTED })
          w.bullets(p[key], { size: 9 })
        }
      }
    }
    if (g.materials_estimate?.length) { w.h2('Materials estimate'); w.table(['Item', 'Quantity', 'Unit', 'Est. cost'], g.materials_estimate.map((m) => [m.item, m.quantity, m.unit, m.est_cost])) }
    if (g.team?.length) { w.h2("Who you'll need"); w.table(['Role', 'When'], g.team.map((t) => [t.role, t.when])) }
    for (const [title, key] of [['Strength & durability', 'strength_and_durability'], ['Safety', 'safety'], ['Money-saving tips', 'money_saving_tips']]) {
      if (g[key]?.length) { w.h2(title); w.bullets(g[key]) }
    }
    if (g.local_suppliers?.length) { w.h2('Local suppliers'); w.table(['Type', 'Name', 'Link'], g.local_suppliers.map((x) => [x.type, x.name, x.url || ''])) }
  }

  // ------------------------------------------------------------- interiors
  const ir = interior?.report
  if (ir) {
    w.section('Interior design', { orientation: 'p' })
    w.para(ir.concept)
    if (ir.palette?.length) {
      w.h2('Colour palette')
      w.ensure(26)
      const sw = Math.min(26, (w.W - 2 * M) / ir.palette.length - 3)
      ir.palette.forEach((p, i) => {
        const x = M + i * (sw + 3)
        pdf.setFillColor(...hexRgb(p.hex))
        pdf.setDrawColor(...LINE)
        pdf.roundedRect(x, w.y, sw, sw * 0.7, 1.5, 1.5, 'FD')
        w.font(7, 'bold')
        pdf.text(pdfText(p.name).slice(0, 18), x, w.y + sw * 0.7 + 4)
        w.font(6.5, 'normal', MUTED)
        pdf.text(pdfText(p.hex), x, w.y + sw * 0.7 + 7.5)
      })
      w.y += sw * 0.7 + 13
    }
    for (const r of ir.rooms || []) {
      w.h2(`${r.name}${r.mood ? ` · ${r.mood}` : ''}`)
      w.bullets(r.ideas, { size: 9 })
      for (const [title, key] of [['Materials', 'materials'], ['Lighting', 'lighting'], ['Furniture', 'furniture']]) {
        if (r[key]?.length) { w.para(title, { size: 9, style: 'bold', color: MUTED }); w.bullets(r[key], { size: 9 }) }
      }
    }
    if (ir.shopping_list?.length) { w.h2('Shopping list'); w.table(['Item', 'Where', 'Price'], ir.shopping_list.map((x) => [x.item, x.store, x.price_range])) }
  }

  // ------------------------------------------------------------- closing note
  w.ensure(30)
  w.y += 4
  w.para('This report was generated with AI assistance. Regulations must be confirmed with the local authority, and the structural design must be checked and signed off by a licensed structural engineer before construction.', { size: 8.5, color: MUTED })

  // contents on the cover
  pdf.setPage(1)
  let y = tocY + 2
  w.font(9, 'bold', MUTED)
  pdf.text('CONTENTS', M, y)
  y += 6
  const seen = new Set()
  for (const [title, page] of w.toc) {
    const base = title.replace(/ \(.*\)$/, '')
    if (seen.has(base) || y > w.H - 14) continue
    seen.add(base)
    w.font(10, 'normal', INK)
    pdf.text(pdfText(base), M, y)
    pdf.setDrawColor(...LINE)
    pdf.setLineDashPattern([0.4, 1], 0)
    pdf.line(M + pdf.getTextWidth(pdfText(base)) + 2, y - 1, w.W - M - 8, y - 1)
    pdf.setLineDashPattern([], 0)
    pdf.text(String(page), w.W - M, y, { align: 'right' })
    y += 6
  }
  w.finish()
  return pdf
}
