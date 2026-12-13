import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import Markdown from 'react-markdown'
import { area, fmt } from './drawing'
import { guideMarkdown } from '../components/Studios'

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])
const bullets = (arr) => (arr || []).map((x) => `- ${typeof x === 'string' ? x : JSON.stringify(x)}`).join('\n')

export function projectMarkdown({ drawing, site, nearby, siteAnalysis, regulations, structural, guide, interior }) {
  const rooms = drawing.elements.filter((e) => e.type === 'room')
  const L = [`# ${drawing.name}`, '', `_Generated with ArchGenerate on ${new Date().toLocaleDateString()}_`, '']
  L.push('## Rooms', '', '| Room | Size (m) | Area (m²) | Floor |', '|---|---|---|---|')
  rooms.forEach((r) => L.push(`| ${r.name} | ${fmt(r.w)} × ${fmt(r.h)} | ${fmt(area(r))} | ${r.level ?? 0} |`))
  L.push(`| **Total** | | **${fmt(rooms.reduce((a, r) => a + area(r), 0))}** | |`, '')
  if (site) L.push('## Site', '', site.address || '', `Coordinates: ${site.lat.toFixed(5)}, ${site.lon.toFixed(5)}`, '')
  if (nearby?.length) {
    L.push('## Nearby', '', '| Category | Nearest | Distance |', '|---|---|---|')
    nearby.forEach((c) => L.push(`| ${c.icon} ${c.label} | ${c.items[0]?.name || '—'} | ${c.items[0] ? `${(c.items[0].distance_m / 1000).toFixed(1)} km ${c.items[0].direction}` : '—'} |`))
    L.push('')
  }
  const a = siteAnalysis?.report
  if (a) {
    L.push('## Site analysis', '', a.summary || '', '')
    if (a.risks?.length) L.push('**Risks**', ...a.risks.map((r) => `- **${r.name}** (${r.level}): ${r.details || ''} → ${r.mitigation || ''}`), '')
    if (a.design_recommendations?.length) L.push('**Design recommendations**', bullets(a.design_recommendations), '')
  }
  if (regulations) {
    L.push('## Regulations & permits', '', regulations.summary || '', '')
    regulations.categories.forEach((c) => {
      L.push(`### ${c.name}`)
      c.items.forEach((i) => L.push(`- **${i.title}** (${i.authority}): ${i.description}${i.key_requirements?.length ? ' — ' + i.key_requirements.join('; ') : ''}`))
      L.push('')
    })
    if (regulations.permits?.length) L.push('### Permits', ...regulations.permits.map((p) => `- **${p.name}** — ${p.authority} (${p.when})`), '')
  }
  const s = structural?.report
  if (s) {
    L.push('## Structural design (preliminary)', '', `**System:** ${s.system || ''}`, '', s.summary || '', '')
    if (s.foundation) L.push(`**Foundation:** ${s.foundation.type}, ${s.foundation.depth_m} m deep, ${s.foundation.typical_size}. ${s.foundation.reasoning || ''}`, '')
    if (s.members?.length) {
      L.push('| Member | Size | Reinforcement |', '|---|---|---|')
      s.members.forEach((m) => L.push(`| ${m.member} | ${m.size} | ${m.reinforcement} |`))
      L.push('')
    }
    if (s.strength_tips?.length) L.push('**How to make it strong**', bullets(s.strength_tips), '')
  }
  if (guide?.report) L.push(guideMarkdown(guide.report, drawing.name).replace(/^# /, '## '), '')
  const i = interior?.report
  if (i) {
    L.push('## Interior design', '', i.concept || '', '')
    i.rooms?.forEach((r) => L.push(`### ${r.name}`, bullets(r.ideas), ''))
    if (i.shopping_list?.length) {
      L.push('| Item | Where | Price |', '|---|---|---|')
      i.shopping_list.forEach((x) => L.push(`| ${x.item} | ${x.store} | ${x.price_range} |`))
      L.push('')
    }
  }
  L.push('---', '_AI-generated. Verify regulations with your local authority and have a licensed engineer approve the structure._')
  return L.join('\n')
}

export function reportHtml(md, { title, planPng, view3d }) {
  const body = renderToStaticMarkup(createElement(Markdown, null, md))
  const img = (src, alt) => (src ? `<figure><img src="${src}" alt="${esc(alt)}"/><figcaption>${esc(alt)}</figcaption></figure>` : '')
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/>
<title>${esc(title)} – project report</title>
<style>
body{font-family:Inter,system-ui,sans-serif;max-width:900px;margin:40px auto;padding:0 20px;color:#1d2330;line-height:1.55}
h1{font-size:30px}h2{margin-top:36px;border-bottom:2px solid #e3e7ee;padding-bottom:6px}
table{border-collapse:collapse;width:100%;font-size:14px;margin:8px 0}td,th{border:1px solid #e3e7ee;padding:6px 8px;text-align:left}th{background:#f4f6f9}
figure{margin:16px 0}img{max-width:100%;border-radius:10px;border:1px solid #e3e7ee}figcaption{color:#6b7382;font-size:13px}
.imgs{display:grid;grid-template-columns:1fr 1fr;gap:12px}@media print{.imgs{grid-template-columns:1fr}}
</style></head><body><div class="imgs">${img(planPng, 'Floor plan')}${img(view3d, '3D view')}</div>${body}</body></html>`
}
