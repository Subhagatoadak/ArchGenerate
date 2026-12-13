import { describe, expect, it } from 'vitest'
import { buildPdf, pdfText } from './pdf'
import { applyOperations, emptyDrawing } from './drawing'
import { generateStructure, structureCheck } from './structure'

// 2x2 white PNG
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAADklEQVR4nGP4DwYMEAoAU7oL9ZisIGcAAAAASUVORK5CYII='

describe('pdfText', () => {
  it('maps characters the PDF fonts cannot show', () => {
    expect(pdfText('₹25 L → about ≥ 3')).toBe('Rs 25 L -> about >= 3')
    expect(pdfText('**Bold** 4-16# bars')).toBe('Bold 4-16# bars')
    expect(pdfText('héllo 🏠 m²')).toBe('héllo  m²')
    expect(pdfText({ a: 'x', b: 2 })).toBe('x - 2')
  })
})

describe('buildPdf', () => {
  it('builds a multi-page report with every section', () => {
    let d = { ...emptyDrawing(), name: 'Test house', elements: [
      { id: 'r1', type: 'room', name: 'Living', x: 0, y: 0, w: 6, h: 4, floor: 'wood' },
      { id: 'r2', type: 'room', name: 'Bed', x: 0, y: 0, w: 4, h: 4, level: 1 },
      { id: 'd1', type: 'door', x: 1, y: 4, width: 0.9 },
      { id: 't1', type: 'tree', x: 9, y: 2, radius: 2 },
    ] }
    d = applyOperations(d, generateStructure(d).operations).drawing
    const pdf = buildPdf({
      drawing: d,
      images: { cover: PNG, plans: [{ level: 0, png: PNG }, { level: 1, png: PNG }], structure: [{ level: 0, png: PNG }], views: [{ label: 'Iso', src: PNG }, { label: 'Front', src: PNG }, { label: 'Back', src: PNG }] },
      site: { address: 'Somewhere', lat: 12.9, lon: 77.6 },
      nearby: [{ label: 'Hospital', items: [{ name: 'City Hospital', distance_m: 1200, direction: 'N' }] }],
      siteAnalysis: { report: { summary: 'Warm', risks: [{ name: 'Flood', level: 'low', details: 'x', mitigation: 'y' }], climate: { summer_max_c: 35 } } },
      regulations: { summary: 'Rules', categories: [{ name: 'Zoning', items: [{ title: 'Setback', authority: 'City', description: '3 m', key_requirements: ['front 3 m'] }] }], permits: [{ name: 'Building permit', authority: 'City', when: 'Before work' }] },
      compliance: { score: 80, overall: 'Mostly fine', issues: [{ severity: 'warning', rule: 'Setback', finding: 'Close', recommendation: 'Move' }] },
      structural: { report: { system: 'RCC frame', members: [{ member: 'Column', size: '230x300', reinforcement: '4-16#' }], strength_tips: ['Cure 14 days'] } },
      guide: { report: { overview: 'Build it', cost_estimate: { low: 2500000, high: 3500000, currency: 'INR' }, timeline_weeks: 30, phases: [{ name: 'Foundation', duration_weeks: 4, steps: ['Dig'] }], materials_estimate: [{ item: 'Cement', quantity: 900, unit: 'bags', est_cost: '₹3.6 L' }] } },
      interior: { report: { concept: 'Warm', palette: [{ name: 'Sand', hex: '#e8dccb', use: 'walls' }], rooms: [{ name: 'Living', ideas: ['Rug'] }], shopping_list: [{ item: 'Sofa', store: 'Shop', price_range: '₹40k' }] } },
      check: structureCheck(d),
      compress: false,
    })
    const out = pdf.output()
    expect(out.startsWith('%PDF')).toBe(true)
    expect(pdf.getNumberOfPages()).toBeGreaterThanOrEqual(10)
    for (const t of ['Project summary', 'Floor plans', 'Structural design', 'Member schedule', '3D views', 'Site & neighbourhood', 'Regulations & permits', 'How to build it', 'Interior design', 'Rs 3.6 L']) {
      expect(out).toContain(t.replace('&', '&'))
    }
  })
})
