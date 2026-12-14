// DXF export (AutoCAD R12 / AC1009 ASCII): opens in AutoCAD, BricsCAD, DraftSight, LibreCAD,
// QCAD, Rhino, SketchUp, Revit (link CAD) and Illustrator. Real layers with colours and
// linetypes, one plan per floor laid out side by side, drawn at 1:1 in millimetres (metric)
// or inches (imperial).
import { LAYERS, arcPoints, cadPrimitives, levelName, levelsOf, primBounds } from './cad'
import { allViews } from './elevations'
import { unitsOf } from './units'

const LTYPES = {
  CONTINUOUS: { desc: 'Solid line', pattern: [] },
  HIDDEN: { desc: '__ __ __ __', pattern: [0.3, -0.15] },
  CENTER: { desc: '____ _ ____ _', pattern: [1.2, -0.25, 0.25, -0.25] },
  PHANTOM: { desc: '_____ _ _ _____', pattern: [1.2, -0.25, 0.25, -0.25, 0.25, -0.25] },
}

const ascii = (s) => String(s)
  .replace(/m²/g, 'sq.m').replace(/²/g, '2').replace(/×/g, 'x').replace(/[–—]/g, '-').replace(/[“”″]/g, '"').replace(/[‘’′]/g, "'")
  .replace(/°/g, '%%d').replace(/±/g, '%%p').replace(/Ø|ø/g, '%%c')
  .replace(/[^\x20-\x7e]/g, '')

class Writer {
  constructor() { this.parts = [] }
  g(code, value) {
    const int = (code >= 60 && code <= 99) || (code >= 170 && code <= 179) || (code >= 270 && code <= 289)
    this.parts.push(String(code).padStart(3, ' '), typeof value !== 'number' ? String(value) : int ? String(Math.round(value)) : fmtNum(value))
    return this
  }
  text() { return this.parts.join('\r\n') + '\r\n' }
}
const fmtNum = (v) => {
  if (!Number.isFinite(v)) return '0.0'
  const s = (Math.round(v * 1e6) / 1e6).toString()
  return s.includes('.') || s.includes('e') ? s : `${s}.0`
}

/**
 * @param {object} drawing
 * @param {object} opts { unit: display unit (labels), dxfUnit: 'mm'|'in'|'m', levels: [..], structure: bool }
 * @returns {string} DXF file contents
 */
export function drawingToDxf(drawing, opts = {}) {
  const unit = opts.unit || unitsOf(drawing)
  const dxfUnit = opts.dxfUnit || (unit === 'ft' || unit === 'in' ? 'in' : 'mm')
  const k = { mm: 1000, m: 1, in: 1 / 0.0254 }[dxfUnit] // metres → drawing units
  const levels = opts.levels || levelsOf(drawing)
  if (!levels.length) levels.push(0)

  // lay floors out left → right with a gap
  const sheets = []
  let cursor = 0
  for (const lvl of levels) {
    const prims = cadPrimitives(drawing, lvl, { unit, structure: opts.structure ?? true, allSides: false })
    const b = primBounds(prims)
    const dx = cursor - b.x, dy = -b.y
    sheets.push({ lvl, prims, dx, dy, b })
    cursor += b.w + 8
  }
  // elevations and sections in a row below the plans (each carries its own title)
  if (opts.elevations !== false) {
    const rowY = Math.max(...sheets.map((s) => s.b.h)) + 10
    let cx = 0
    for (const v of allViews(drawing, opts.cuts)) {
      const b = primBounds(v.prims)
      sheets.push({ view: v.key, prims: v.prims, dx: cx - b.x, dy: rowY - b.y, b })
      cx += b.w + 8
    }
  }
  const tf = (s) => ([x, y]) => [(x + s.dx) * k, -(y + s.dy) * k]

  const W = new Writer()
  let ext = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity }
  const grow = ([x, y]) => { ext = { x0: Math.min(ext.x0, x), y0: Math.min(ext.y0, y), x1: Math.max(ext.x1, x), y1: Math.max(ext.y1, y) } }

  // entities first (into a separate writer) so extents are known for the header
  const E = new Writer()
  const ltOf = (p) => (p.lt && p.lt !== LAYERS[p.l]?.lt ? p.lt : null)
  const head = (type, p) => { E.g(0, type).g(8, p.l); const lt = ltOf(p); if (lt) E.g(6, lt) }
  for (const s of sheets) {
    const T = tf(s)
    for (const p of s.prims) {
      if (p.k === 'line') {
        const a = T(p.a), b = T(p.b); grow(a); grow(b)
        head('LINE', p); E.g(10, a[0]).g(20, a[1]).g(30, 0).g(11, b[0]).g(21, b[1]).g(31, 0)
      } else if (p.k === 'poly') {
        head('POLYLINE', p); E.g(66, 1).g(10, 0).g(20, 0).g(30, 0).g(70, p.closed ? 1 : 0)
        for (const q of p.pts) { const v = T(q); grow(v); E.g(0, 'VERTEX').g(8, p.l).g(10, v[0]).g(20, v[1]).g(30, 0) }
        E.g(0, 'SEQEND').g(8, p.l)
      } else if (p.k === 'solid') {
        const [a, b, c, d = c] = p.pts.map(T); [a, b, c, d].forEach(grow)
        head('SOLID', p); E.g(10, a[0]).g(20, a[1]).g(30, 0).g(11, b[0]).g(21, b[1]).g(31, 0).g(12, d[0]).g(22, d[1]).g(32, 0).g(13, c[0]).g(23, c[1]).g(33, 0)
      } else if (p.k === 'circle') {
        const c = T(p.c); grow([c[0] - p.r * k, c[1] - p.r * k]); grow([c[0] + p.r * k, c[1] + p.r * k])
        head('CIRCLE', p); E.g(10, c[0]).g(20, c[1]).g(30, 0).g(40, p.r * k)
      } else if (p.k === 'arc') {
        const c = T(p.c); arcPoints(p, 4).map(T).forEach(grow)
        const norm = (a) => ((a % 360) + 360) % 360
        head('ARC', p); E.g(10, c[0]).g(20, c[1]).g(30, 0).g(40, p.r * k).g(50, norm(-p.a1)).g(51, norm(-p.a0))
      } else if (p.k === 'text') {
        const at = T(p.p); grow(at)
        const hj = p.align === 'left' ? 0 : p.align === 'right' ? 2 : 1
        head('TEXT', p); E.g(10, at[0]).g(20, at[1]).g(30, 0).g(40, p.h * k).g(1, ascii(p.t))
        if (p.rot) E.g(50, ((-p.rot % 360) + 360) % 360)
        E.g(7, 'STANDARD').g(72, hj).g(11, at[0]).g(21, at[1]).g(31, 0).g(73, 2)
      }
    }
    // sheet title under each floor
    if (s.view) continue
    const tb = T([s.b.x, s.b.y + s.b.h + 1.2])
    const scaleTxt = ascii(`${levelName(s.lvl).toUpperCase()} PLAN`)
    E.g(0, 'TEXT').g(8, 'A-ANNO-TTLB').g(10, tb[0]).g(20, tb[1]).g(30, 0).g(40, 0.45 * k).g(1, scaleTxt).g(7, 'STANDARD')
    grow(tb)
    const sub = T([s.b.x, s.b.y + s.b.h + 1.9])
    E.g(0, 'TEXT').g(8, 'A-ANNO-TTLB').g(10, sub[0]).g(20, sub[1]).g(30, 0).g(40, 0.25 * k)
      .g(1, ascii(`${drawing.name || 'Design'} - units: ${dxfUnit === 'in' ? 'inches' : dxfUnit === 'm' ? 'metres' : 'millimetres'} - drawn 1:1`)).g(7, 'STANDARD')
  }
  if (!Number.isFinite(ext.x0)) ext = { x0: 0, y0: 0, x1: 1, y1: 1 }

  // header
  W.g(0, 'SECTION').g(2, 'HEADER')
  W.g(9, '$ACADVER').g(1, 'AC1009')
  W.g(9, '$INSBASE').g(10, 0).g(20, 0).g(30, 0)
  W.g(9, '$EXTMIN').g(10, ext.x0).g(20, ext.y0).g(30, 0)
  W.g(9, '$EXTMAX').g(10, ext.x1).g(20, ext.y1).g(30, 0)
  W.g(9, '$LIMMIN').g(10, ext.x0).g(20, ext.y0)
  W.g(9, '$LIMMAX').g(10, ext.x1).g(20, ext.y1)
  W.g(9, '$LUNITS').g(70, dxfUnit === 'in' ? 4 : 2)
  W.g(9, '$LUPREC').g(70, dxfUnit === 'm' ? 3 : 0)
  W.g(9, '$LTSCALE').g(40, 1)
  W.g(9, '$TEXTSTYLE').g(7, 'STANDARD')
  W.g(9, '$CLAYER').g(8, '0')
  W.g(0, 'ENDSEC')

  // tables
  W.g(0, 'SECTION').g(2, 'TABLES')
  W.g(0, 'TABLE').g(2, 'LTYPE').g(70, Object.keys(LTYPES).length)
  for (const [name, lt] of Object.entries(LTYPES)) {
    const pat = lt.pattern.map((v) => v * k)
    W.g(0, 'LTYPE').g(2, name).g(70, 0).g(3, lt.desc).g(72, 65).g(73, pat.length).g(40, pat.reduce((a, b) => a + Math.abs(b), 0))
    for (const v of pat) W.g(49, v)
  }
  W.g(0, 'ENDTAB')
  const layers = { 0: { aci: 7, lt: 'CONTINUOUS' }, ...LAYERS, 'A-ANNO-TTLB': { aci: 7, lt: 'CONTINUOUS' } }
  W.g(0, 'TABLE').g(2, 'LAYER').g(70, Object.keys(layers).length)
  for (const [name, l] of Object.entries(layers)) W.g(0, 'LAYER').g(2, name).g(70, 0).g(62, l.aci).g(6, l.lt)
  W.g(0, 'ENDTAB')
  W.g(0, 'TABLE').g(2, 'STYLE').g(70, 1)
  W.g(0, 'STYLE').g(2, 'STANDARD').g(70, 0).g(40, 0).g(41, 1).g(50, 0).g(71, 0).g(42, 2.5).g(3, 'txt').g(4, '')
  W.g(0, 'ENDTAB')
  W.g(0, 'ENDSEC')
  W.g(0, 'SECTION').g(2, 'BLOCKS').g(0, 'ENDSEC')
  W.g(0, 'SECTION').g(2, 'ENTITIES')
  W.parts.push(...E.parts)
  W.g(0, 'ENDSEC')
  W.g(0, 'EOF')
  return W.text()
}
