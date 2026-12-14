// Google Maps links and pin imports (no API key needed).
//
// Pins can come from:
//  * a pasted Google Maps link (place, @lat,lng, ?q=, /dir/) or plain "lat, lng"
//    (short maps.app.goo.gl links are expanded by the backend)
//  * Google My Maps → Export to KML/KMZ (export as KML)
//  * Google Takeout → Maps (your places) → "Saved Places.json" / "Labeled places.json" (GeoJSON)
//  * Google Takeout → Saved → "<list>.csv" (Title, Note, URL)
//  * any GeoJSON / KML / CSV with latitude & longitude columns

const NUM = String.raw`(-?\d{1,3}(?:\.\d+)?)`
const PAIR = new RegExp(`${NUM}\\s*,\\s*\\+?${NUM}`)
const valid = (lat, lng) => Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && !(lat === 0 && lng === 0)

export function isShortMapsLink(url) {
  return /^(https?:\/\/)?(maps\.app\.goo\.gl|goo\.gl\/maps|g\.co\/kgs)\//i.test(url.trim())
}

/** Pin from a Google Maps URL or "lat, lng" text; null if none (or a short link). */
export function parseMapsUrl(input) {
  const text = (input || '').trim()
  if (!text) return null
  const bare = text.match(new RegExp(`^${PAIR.source}$`))
  if (bare && valid(+bare[1], +bare[2])) return { lat: +bare[1], lng: +bare[2] }
  let u
  try { u = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`) } catch { return null }
  if (!/(^|\.)google\.[a-z.]+$/i.test(u.hostname)) return null
  const path = decodeURIComponent(u.pathname)
  const out = {}
  const name = path.match(/\/place\/([^/@]+)/)
  if (name) out.name = name[1].replace(/\+/g, ' ').trim()
  const pin = (path + decodeURIComponent(u.search)).match(new RegExp(`!3d${NUM}!4d${NUM}`))
  if (pin && valid(+pin[1], +pin[2])) Object.assign(out, { lat: +pin[1], lng: +pin[2] })
  if (out.lat === undefined) {
    for (const key of ['q', 'query', 'll', 'destination', 'center', 'daddr']) {
      const v = u.searchParams.get(key)
      if (!v) continue
      const m = v.trim().match(new RegExp(`^${PAIR.source}`))
      if (m && valid(+m[1], +m[2])) { Object.assign(out, { lat: +m[1], lng: +m[2] }); break }
      if (['q', 'query', 'destination', 'daddr'].includes(key) && !out.query) out.query = v.trim()
    }
  }
  if (out.lat === undefined) {
    const m = path.match(new RegExp(`/(?:search|dir|place)/(?:[^@]*?/)?${PAIR.source}`))
    if (m && valid(+m[1], +m[2])) Object.assign(out, { lat: +m[1], lng: +m[2] })
  }
  const at = path.match(new RegExp(`@${NUM},${NUM}(?:,(\\d+(?:\\.\\d+)?)z)?`))
  if (at) {
    if (at[3]) out.zoom = Math.min(21, Math.round(+at[3]))
    if (out.lat === undefined && valid(+at[1], +at[2])) Object.assign(out, { lat: +at[1], lng: +at[2] })
  }
  if (out.lat === undefined && !out.query) {
    const s = path.match(/\/search\/([^/@]+)/)
    if (s) out.query = s[1].replace(/\+/g, ' ').trim()
    else if (out.name) out.query = out.name
  }
  if (!out.name && out.query && out.lat === undefined) out.name = out.query
  return Object.keys(out).length ? out : null
}

export const googleMapsAt = (lat, lng) => `https://www.google.com/maps/search/?api=1&query=${lat.toFixed(6)},${lng.toFixed(6)}`
export const googleDirections = (from, to) =>
  `https://www.google.com/maps/dir/?api=1&origin=${from.lat},${from.lng ?? from.lon}&destination=${to.lat},${to.lng ?? to.lon}`

// ---------------------------------------------------------------------------
// file imports
// ---------------------------------------------------------------------------
let seq = 0
const pinId = () => `pin-${Date.now().toString(36)}-${(seq++).toString(36)}`

function pin(props) {
  const p = { id: pinId(), name: (props.name || '').toString().trim() || 'Pin', source: props.source || 'import' }
  if (valid(+props.lat, +props.lng)) Object.assign(p, { lat: +props.lat, lng: +props.lng })
  for (const k of ['note', 'address', 'url', 'query']) if (props[k]) p[k] = String(props[k]).trim()
  if (p.lat === undefined) p.query = p.query || p.address || p.name
  return p
}

function fromGeoJson(data) {
  const feats = data?.type === 'FeatureCollection' ? data.features : data?.type === 'Feature' ? [data] : Array.isArray(data) ? data : []
  const out = []
  for (const f of feats || []) {
    const pr = f?.properties || {}
    const loc = pr.location || pr.Location || {}
    const url = pr.google_maps_url || pr['Google Maps URL'] || pr.url
    let lat, lng
    if (f?.geometry?.type === 'Point' && Array.isArray(f.geometry.coordinates)) [lng, lat] = f.geometry.coordinates
    if (!valid(lat, lng) && loc['Geo Coordinates']) ({ Latitude: lat, Longitude: lng } = loc['Geo Coordinates'])
    if (!valid(+lat, +lng) && url) ({ lat, lng } = parseMapsUrl(url) || {})
    out.push(pin({
      name: pr.Title || pr.title || pr.name || pr.Name || loc.name || loc.Name || loc['Business Name'],
      address: loc.address || loc.Address || pr.address,
      note: pr.description || pr.Comment || pr.comment || pr.note,
      url, lat, lng, source: 'geojson',
    }))
  }
  return out
}

const xmlText = (v) => (v || '')
  .replace(/^<!\[CDATA\[([\s\S]*)\]\]>$/, '$1')
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&amp;/g, '&')
  .trim()

function fromKml(text) {
  if (!/<kml[\s>]/i.test(text) && !/<Placemark[\s>]/i.test(text)) throw new Error('That KML file could not be read.')
  const out = []
  for (const [, body] of text.matchAll(/<Placemark\b[^>]*>([\s\S]*?)<\/Placemark>/gi)) {
    const get = (tag) => xmlText(body.match(new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)</${tag}>`, 'i'))?.[1])
    const first = get('coordinates').split(/\s+/)[0]?.split(',')
    const desc = get('description').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
    out.push(pin({ name: get('name'), note: desc, address: get('address'), lng: first?.[0], lat: first?.[1], source: 'kml' }))
  }
  return out
}

export function parseCsv(text) {
  const rows = []
  let row = [], cell = '', q = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (q) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++ } else if (c === '"') q = false
      else cell += c
    } else if (c === '"') q = true
    else if (c === ',') { row.push(cell); cell = '' } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++
      row.push(cell); rows.push(row); row = []; cell = ''
    } else cell += c
  }
  if (cell || row.length) { row.push(cell); rows.push(row) }
  return rows.filter((r) => r.some((c) => c.trim()))
}

function fromCsv(text) {
  const rows = parseCsv(text.replace(/^﻿/, ''))
  if (rows.length < 2) return []
  const head = rows[0].map((h) => h.trim().toLowerCase())
  const col = (...names) => head.findIndex((h) => names.includes(h))
  const iName = col('title', 'name', 'place', 'label'), iLat = col('lat', 'latitude', 'y'), iLng = col('lng', 'lon', 'long', 'longitude', 'x')
  const iUrl = col('url', 'google maps url', 'link'), iNote = col('note', 'comment', 'description', 'notes'), iAddr = col('address')
  return rows.slice(1).map((r) => {
    // unquoted URLs with commas (",15z") spill into extra cells: glue them back
    if (iUrl === head.length - 1 && r.length > head.length) r = [...r.slice(0, iUrl), r.slice(iUrl).join(',')]
    const url = iUrl >= 0 ? r[iUrl] : ''
    const fromUrl = url ? parseMapsUrl(url) || {} : {}
    return pin({
      name: (iName >= 0 && r[iName]) || fromUrl.name,
      lat: iLat >= 0 ? r[iLat] : fromUrl.lat,
      lng: iLng >= 0 ? r[iLng] : fromUrl.lng,
      url, note: iNote >= 0 ? r[iNote] : '', address: iAddr >= 0 ? r[iAddr] : '', query: fromUrl.query, source: 'csv',
    })
  })
}

/** Parse pins from an exported file's text. Throws with a friendly message on failure. */
export function parsePinsFile(text, filename = '') {
  const name = filename.toLowerCase()
  const t = text.trim()
  if (name.endsWith('.kmz')) throw new Error('KMZ is zipped: in Google My Maps choose "Export to KML/KMZ" and tick "Export as KML instead of KMZ".')
  let pins
  if (name.endsWith('.kml') || t.startsWith('<')) pins = fromKml(t)
  else if (name.endsWith('.json') || name.endsWith('.geojson') || t.startsWith('{') || t.startsWith('[')) {
    let data
    try { data = JSON.parse(t) } catch { throw new Error('That JSON file could not be read.') }
    pins = fromGeoJson(data)
  } else pins = fromCsv(t)
  if (!pins.length) throw new Error('No pins found in that file.')
  return pins.slice(0, 2000)
}

// ---------------------------------------------------------------------------
// pasted text → is it a location? (links anywhere in share text, plus codes, coordinates)
// ---------------------------------------------------------------------------
const PLUS_CODE = /(^|[\s,])[23456789CFGHJMPQRVWX]{2,8}\+[23456789CFGHJMPQRVWX]{0,7}(?=$|[\s,])/i
export function looksLikeLocation(text) {
  const t = (text || '').trim()
  if (!t) return false
  return /(https?:\/\/|www\.google\.|maps\.google\.|google\.[a-z.]+\/maps|maps\.app\.goo\.gl|goo\.gl\/maps)/i.test(t)
    || PLUS_CODE.test(t)
    || /^-?\d{1,3}(\.\d+)?\s*,\s*-?\d{1,3}(\.\d+)?$/.test(t)
}
/** The URL inside pasted share text ("Place\nAddress\nhttps://maps.app.goo.gl/…"), or null. */
export function urlIn(text) {
  const m = (text || '').match(/https?:\/\/[^\s<>"']+/i)
  return m ? m[0].replace(/[.,;)\]]+$/, '') : null
}

/** Keyless Google Maps embed (the same one Google's "Embed a map" gives). */
export function googleEmbedUrl({ q, lat, lng, zoom = 17, satellite = false, marker = true }) {
  const at = `${(+lat).toFixed(6)},${(+lng).toFixed(6)}`
  const where = q ? `q=${encodeURIComponent(q)}` : marker ? `q=${encodeURIComponent(at)}` : `ll=${at}`
  return `https://maps.google.com/maps?${where}&z=${Math.round(zoom)}&t=${satellite ? 'k' : 'm'}&hl=en&output=embed`
}
