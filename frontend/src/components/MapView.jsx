import { useEffect, useMemo, useRef, useState } from 'react'
import { Circle, LayersControl, MapContainer, Marker, Polygon, Polyline, Popup, TileLayer, Tooltip, useMap, useMapEvents } from 'react-leaflet'
import L from 'leaflet'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { ExternalLink, Home, Link2, List, LocateFixed, MapPin, Search, Trash2, Upload, X } from 'lucide-react'
import { AMENITY } from './icons'
import 'leaflet/dist/leaflet.css'
import { drawingBounds, num } from '../lib/drawing'
import { api } from '../lib/api'
import { googleDirections, googleMapsAt, isShortMapsLink, parseMapsUrl, parsePinsFile } from '../lib/geo'

const PIN_ICON = L.divIcon({
  className: 'gpin',
  html: '<svg viewBox="0 0 24 34" width="26" height="36"><path d="M12 0C5.4 0 0 5.3 0 11.9 0 20.8 12 34 12 34s12-13.2 12-22.1C24 5.3 18.6 0 12 0z" fill="#ea4335" stroke="#a52714" stroke-width="1"/><circle cx="12" cy="12" r="4.4" fill="#7a1d10"/></svg>',
  iconSize: [26, 36], iconAnchor: [13, 36], popupAnchor: [0, -32],
})
const looksLikeLink = (t) => /^(https?:\/\/|www\.|maps\.|goo\.gl|maps\.app\.goo\.gl)/i.test(t.trim()) || /^-?\d{1,3}(\.\d+)?\s*,\s*-?\d{1,3}(\.\d+)?$/.test(t.trim())
const haversine = (a, b) => {
  const R = 6371000, r = Math.PI / 180
  const dLat = (b.lat - a.lat) * r, dLon = ((b.lng ?? b.lon) - (a.lng ?? a.lon)) * r
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLon / 2) ** 2
  return 2 * R * Math.asin(Math.sqrt(h))
}

function FitTo({ target }) {
  const map = useMap()
  useEffect(() => {
    if (!target) return
    if (target.bounds) map.flyToBounds(target.bounds, { padding: [60, 60], duration: 1, maxZoom: 16 })
    else map.flyTo([target.lat, target.lng], target.zoom || Math.max(map.getZoom(), 16), { duration: 1 })
  }, [target]) // eslint-disable-line react-hooks/exhaustive-deps
  return null
}

const iconCache = new Map()
const amenityMarker = (key, nearest) => {
  const k = `${key}|${nearest}`
  if (!iconCache.has(k)) {
    const [Icon, color] = AMENITY[key] || [MapPin, '#64748b']
    const svg = renderToStaticMarkup(createElement(Icon, { size: 15, color: '#fff', strokeWidth: 2.2 }))
    iconCache.set(k, L.divIcon({ className: `map-pin ${nearest ? 'nearest' : ''}`, html: `<span style="background:${color}">${svg}</span>`, iconSize: [30, 30], iconAnchor: [15, 15] }))
  }
  return iconCache.get(k)
}
const SITE_ICON = L.divIcon({
  className: 'map-site',
  html: `<span>${renderToStaticMarkup(createElement(Home, { size: 18, color: '#fff', strokeWidth: 2.4 }))}</span>`,
  iconSize: [40, 40], iconAnchor: [20, 40],
})

export const fmtDist = (m) => (m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(m < 10000 ? 1 : 0)} km`)
export const travel = (m) => {
  const walk = m / 80 // ~4.8 km/h
  const drive = m / 400 + 1 // ~24 km/h city + parking
  return walk <= 20 ? `${Math.max(1, Math.round(walk))} min walk` : `${Math.round(drive)} min drive`
}

function ClickToPlace({ onPick }) {
  useMapEvents({ click: (e) => onPick(e.latlng.lat, e.latlng.lng) })
  return null
}

function FlyTo({ site }) {
  const map = useMap()
  useEffect(() => {
    if (site) map.flyTo([site.lat, site.lon], Math.max(map.getZoom(), 15), { duration: 1.2 })
  }, [site?.lat, site?.lon]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const id = setTimeout(() => map.invalidateSize(), 200)
    return () => clearTimeout(id)
  })
  return null
}

// Plot/building outline in lat/lon, centred on the site and rotated by north_angle.
function footprint(site, drawing) {
  const siteEl = drawing.elements.find((e) => e.type === 'site')
  const b = siteEl ? { x: num(siteEl.x), y: num(siteEl.y), w: num(siteEl.w), h: num(siteEl.h) } : drawingBounds(drawing.elements)
  if (!drawing.elements.length) return null
  const a = (num(drawing.settings?.north_angle) * Math.PI) / 180
  const mLat = 1 / 111320, mLon = 1 / (111320 * Math.cos((site.lat * Math.PI) / 180))
  const corners = [[-b.w / 2, -b.h / 2], [b.w / 2, -b.h / 2], [b.w / 2, b.h / 2], [-b.w / 2, b.h / 2]]
  return corners.map(([x, y]) => {
    // plan x = east, plan y = south when north_angle = 0; rotate clockwise by a
    const e = x * Math.cos(a) - y * Math.sin(a)
    const s = x * Math.sin(a) + y * Math.cos(a)
    return [site.lat - s * mLat, site.lon + e * mLon]
  })
}

export default function MapView({ site, onSite, nearby, drawing, activeCategory, pins = [], onPins = () => {}, googleTiles = false }) {
  const [q, setQ] = useState('')
  const [target, setTarget] = useState(null)
  const [showPins, setShowPins] = useState(false)
  const [busy, setBusy] = useState('')
  const fileRef = useRef(null)
  const [results, setResults] = useState([])
  const [searching, setSearching] = useState(false)
  const [err, setErr] = useState('')
  const center = site ? [site.lat, site.lon] : [20.59, 78.96]

  const pick = async (lat, lon) => {
    setErr('')
    onSite({ lat, lon, address: 'Looking up address…' })
    try {
      const r = await api.reverse(lat, lon)
      onSite({ lat, lon, address: r.display_name, country: r.country, state: r.state, city: r.city })
    } catch {
      onSite({ lat, lon, address: `${lat.toFixed(5)}, ${lon.toFixed(5)}` })
    }
  }

  const addPins = (list, fly = true) => {
    const next = [...pins, ...list]
    onPins(next)
    const located = list.filter((p) => p.lat !== undefined)
    if (fly && located.length === 1) setTarget({ ...located[0], zoom: located[0].zoom || 17 })
    else if (fly && located.length > 1) setTarget({ bounds: located.map((p) => [p.lat, p.lng]) })
  }

  // Google Maps link / coordinates → pin
  const resolveLink = async (text) => {
    setSearching(true); setErr(''); setResults([])
    try {
      let r = isShortMapsLink(text) ? null : parseMapsUrl(text)
      if (!r) r = await api.resolveMapLink(text)
      if (r.lat === undefined && r.query) {
        const g = await api.geocode(r.query)
        if (!g.length) throw new Error(`Google Maps link is for "${r.query}", but that place could not be found on the map.`)
        r = { ...r, lat: g[0].lat, lng: g[0].lon, address: g[0].display_name }
      }
      if (r.lat === undefined) throw new Error('No location in that link.')
      const pinObj = { id: `pin-${Date.now().toString(36)}`, name: r.name || r.query || 'Google Maps pin', lat: r.lat, lng: r.lng, url: text.startsWith('http') ? text : undefined, address: r.address, source: 'google_maps', zoom: r.zoom }
      addPins([pinObj])
      setQ('')
      setShowPins(true)
    } catch (ex) {
      setErr(ex.message)
    } finally {
      setSearching(false)
    }
  }

  const importFile = async (file) => {
    if (!file) return
    setErr('')
    try {
      const list = parsePinsFile(await file.text(), file.name)
      addPins(list)
      setShowPins(true)
      const missing = list.filter((p) => p.lat === undefined).length
      if (missing) setErr(`${missing} pin${missing > 1 ? 's have' : ' has'} no coordinates. Use "Locate" in the pin list to find them by name.`)
    } catch (ex) {
      setErr(ex.message)
    } finally {
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  const locateMissing = async () => {
    let next = [...pins]
    const todo = next.filter((p) => p.lat === undefined).slice(0, 25)
    for (let i = 0; i < todo.length; i++) {
      setBusy(`Locating ${i + 1}/${todo.length}…`)
      try {
        const g = await api.geocode(todo[i].query || todo[i].name)
        if (g.length) next = next.map((p) => (p.id === todo[i].id ? { ...p, lat: g[0].lat, lng: g[0].lon, address: p.address || g[0].display_name } : p))
      } catch { /* keep going */ }
      onPins(next)
      await new Promise((r) => setTimeout(r, 1100)) // be polite to the free geocoder (1 req/s)
    }
    setBusy('')
  }

  const search = async (e) => {
    e.preventDefault()
    if (q.trim().length < 2) return
    if (looksLikeLink(q)) { resolveLink(q); return }
    setSearching(true)
    setErr('')
    try {
      const r = await api.geocode(q)
      setResults(r)
      if (!r.length) setErr('No places found')
    } catch (ex) {
      setErr(ex.message)
    } finally {
      setSearching(false)
    }
  }

  const fp = useMemo(() => (site ? footprint(site, drawing) : null), [site, drawing])
  const cats = (nearby || []).filter((c) => !activeCategory || c.key === activeCategory)

  return (
    <div className="mapview">
      <MapContainer center={center} zoom={site ? 16 : 5} className="leaflet-root" zoomControl={false}>
        <LayersControl position="bottomright">
          <LayersControl.BaseLayer checked name="Street map">
            <TileLayer attribution="&copy; OpenStreetMap contributors" url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" maxZoom={19} />
          </LayersControl.BaseLayer>
          <LayersControl.BaseLayer name="Satellite">
            <TileLayer attribution="Imagery &copy; Esri" url="https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}" maxZoom={19} />
          </LayersControl.BaseLayer>
          {googleTiles && (
            <LayersControl.BaseLayer name="Google satellite">
              <TileLayer attribution="Map data &copy; Google" url="/api/geo/google-tile/satellite/{z}/{x}/{y}" maxZoom={21} />
            </LayersControl.BaseLayer>
          )}
          {googleTiles && (
            <LayersControl.BaseLayer name="Google map">
              <TileLayer attribution="Map data &copy; Google" url="/api/geo/google-tile/roadmap/{z}/{x}/{y}" maxZoom={21} />
            </LayersControl.BaseLayer>
          )}
        </LayersControl>
        <FitTo target={target} />
        {pins.filter((p) => p.lat !== undefined).map((p) => (
          <Marker key={p.id} position={[p.lat, p.lng]} icon={PIN_ICON}>
            <Tooltip direction="top" offset={[0, -34]}>{p.name}</Tooltip>
            <Popup>
              <div className="pin-pop">
                <b>{p.name}</b>
                {p.address && <div className="muted tiny">{p.address}</div>}
                {p.note && <div className="tiny">{p.note}</div>}
                {site && <div className="tiny">{fmtDist(haversine(site, p))} from your plot · {travel(haversine(site, p))}</div>}
                <div className="pin-actions">
                  <button className="btn primary sm" onClick={() => pick(p.lat, p.lng)}><Home size={13} /> Use as my plot</button>
                  <a className="btn sm" href={p.url || googleMapsAt(p.lat, p.lng)} target="_blank" rel="noreferrer"><ExternalLink size={13} /> Google Maps</a>
                  {site && <a className="btn sm" href={googleDirections(site, p)} target="_blank" rel="noreferrer">Directions</a>}
                  <button className="icon-btn danger" title="Remove pin" onClick={() => onPins(pins.filter((x) => x.id !== p.id))}><Trash2 size={14} /></button>
                </div>
              </div>
            </Popup>
          </Marker>
        ))}
        <ClickToPlace onPick={pick} />
        <FlyTo site={site} />
        {site && (
          <>
            <Marker position={[site.lat, site.lon]} icon={SITE_ICON} draggable
              eventHandlers={{ dragend: (e) => { const p = e.target.getLatLng(); pick(p.lat, p.lng) } }}>
              <Tooltip direction="top" offset={[0, -30]}>Your plot</Tooltip>
            </Marker>
            {fp && <Polygon positions={fp} pathOptions={{ color: '#c0662d', weight: 2, dashArray: '6 4', fillOpacity: 0.15 }} />}
            <Circle center={[site.lat, site.lon]} radius={1000} pathOptions={{ color: '#2f6fed', weight: 1, fillOpacity: 0.03, dashArray: '4 6' }} />
            <Circle center={[site.lat, site.lon]} radius={3000} pathOptions={{ color: '#2f6fed', weight: 1, fillOpacity: 0.015, dashArray: '4 6' }} />
            {cats.map((c) => c.items.map((it, i) => (
              <Marker key={`${c.key}-${i}`} position={[it.lat, it.lon]} icon={amenityMarker(c.key, i === 0)}>
                <Tooltip direction="top" offset={[0, -12]}>
                  <b>{it.name}</b><br />{c.label} · {fmtDist(it.distance_m)} {it.direction} · {travel(it.distance_m)}
                </Tooltip>
              </Marker>
            )))}
            {cats.filter((c) => c.items[0]).map((c) => (
              <Polyline key={`line-${c.key}`} positions={[[site.lat, site.lon], [c.items[0].lat, c.items[0].lon]]}
                pathOptions={{ color: '#2f6fed', weight: 2, opacity: 0.55, dashArray: '6 8', className: 'ant-line' }} />
            ))}
          </>
        )}
      </MapContainer>

      <form className="map-search" onSubmit={search}>
        <Search size={17} className="muted" />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search a place, or paste a Google Maps link…" aria-label="Search or paste a Google Maps link"
          onPaste={(e) => { const t = e.clipboardData.getData('text'); if (looksLikeLink(t)) { e.preventDefault(); setQ(t); resolveLink(t) } }} />
        <button className="btn primary" disabled={searching}>{searching ? '…' : looksLikeLink(q) ? <><Link2 size={15} /> Pin</> : 'Search'}</button>
        <button type="button" className="icon-btn" title="Import pins (Google My Maps KML, Takeout Saved Places JSON, CSV)" onClick={() => fileRef.current?.click()}><Upload size={17} /></button>
        <input ref={fileRef} type="file" hidden accept=".kml,.json,.geojson,.csv,.kmz" data-testid="pin-file" onChange={(e) => importFile(e.target.files?.[0])} />
        {pins.length > 0 && <button type="button" className={`icon-btn${showPins ? ' on' : ''}`} title="Pins" onClick={() => setShowPins((v) => !v)}><List size={17} /><span className="pin-count">{pins.length}</span></button>}
        <button type="button" className="icon-btn" title="Use my current location" onClick={() => navigator.geolocation?.getCurrentPosition((p) => pick(p.coords.latitude, p.coords.longitude), () => setErr('Location permission denied'))}><LocateFixed size={17} /></button>
        {(results.length > 0 || err) && (
          <div className="map-results">
            {err && <div className="muted small">{err}</div>}
            {results.map((r, i) => (
              <button key={i} type="button" onClick={() => { setResults([]); onSite({ lat: r.lat, lon: r.lon, address: r.display_name, country: r.country, state: r.state, city: r.city }) }}>
                {r.display_name}
              </button>
            ))}
          </div>
        )}
      </form>
      {showPins && pins.length > 0 && (
        <div className="pin-list" data-testid="pin-list">
          <div className="pin-list-head">
            <b>Pins ({pins.length})</b>
            {pins.some((p) => p.lat === undefined) && <button className="btn sm" disabled={!!busy} onClick={locateMissing}>{busy || `Locate ${pins.filter((p) => p.lat === undefined).length}`}</button>}
            <button className="link tiny" onClick={() => { if (confirm('Remove all pins?')) onPins([]) }}>Clear</button>
            <button className="icon-btn" onClick={() => setShowPins(false)} title="Close"><X size={14} /></button>
          </div>
          <ul>
            {pins.map((p) => (
              <li key={p.id}>
                <button className="pin-name" disabled={p.lat === undefined} onClick={() => setTarget({ ...p, zoom: 17 })}>
                  <MapPin size={13} color={p.lat === undefined ? '#94a3b8' : '#ea4335'} /> {p.name}
                  {p.lat === undefined ? <i className="muted tiny"> needs locating</i> : site ? <i className="muted tiny"> {fmtDist(haversine(site, p))}</i> : null}
                </button>
                {p.lat !== undefined && <button className="link tiny" onClick={() => pick(p.lat, p.lng)}>Use as plot</button>}
              </li>
            ))}
          </ul>
        </div>
      )}
      {site && (
        <a className="map-gmaps btn sm" href={googleMapsAt(site.lat, site.lon)} target="_blank" rel="noreferrer" title="Open your plot in Google Maps">
          <ExternalLink size={13} /> Open in Google Maps
        </a>
      )}
      {!site && <div className="map-hint"><MapPin size={14} /> Click the map, search, or paste a Google Maps link to place your plot</div>}
    </div>
  )
}
