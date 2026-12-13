import { useEffect, useMemo, useState } from 'react'
import { Circle, LayersControl, MapContainer, Marker, Polygon, Polyline, TileLayer, Tooltip, useMap, useMapEvents } from 'react-leaflet'
import L from 'leaflet'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { Home, LocateFixed, MapPin, Search } from 'lucide-react'
import { AMENITY } from './icons'
import 'leaflet/dist/leaflet.css'
import { drawingBounds, num } from '../lib/drawing'
import { api } from '../lib/api'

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

export default function MapView({ site, onSite, nearby, drawing, activeCategory }) {
  const [q, setQ] = useState('')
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

  const search = async (e) => {
    e.preventDefault()
    if (q.trim().length < 2) return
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
        </LayersControl>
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
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search an address, area or landmark…" />
        <button className="btn primary" disabled={searching}>{searching ? '…' : 'Search'}</button>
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
      {!site && <div className="map-hint"><MapPin size={14} /> Click the map or search to place your plot</div>}
    </div>
  )
}
