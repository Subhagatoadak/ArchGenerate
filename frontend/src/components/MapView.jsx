import { useEffect, useMemo, useRef, useState } from 'react'
import { Circle, LayersControl, MapContainer, Marker, Polygon, Polyline, Popup, TileLayer, Tooltip, useMap, useMapEvents } from 'react-leaflet'
import L from 'leaflet'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { ExternalLink, Home, Link2, List, LocateFixed, Map as MapIcon, MapPin, MousePointerClick, Satellite, Search, Trash2, Upload, X } from 'lucide-react'
import { AMENITY } from './icons'
import 'leaflet/dist/leaflet.css'
import { drawingBounds, num } from '../lib/drawing'
import { api } from '../lib/api'
import { googleDirections, googleEmbedUrl, googleMapsAt, looksLikeLocation, parseMapsUrl, parsePinsFile, urlIn } from '../lib/geo'

const PIN_ICON = L.divIcon({
  className: 'gpin',
  html: '<svg viewBox="0 0 24 34" width="26" height="36"><path d="M12 0C5.4 0 0 5.3 0 11.9 0 20.8 12 34 12 34s12-13.2 12-22.1C24 5.3 18.6 0 12 0z" fill="#ea4335" stroke="#a52714" stroke-width="1"/><circle cx="12" cy="12" r="4.4" fill="#7a1d10"/></svg>',
  iconSize: [26, 36], iconAnchor: [13, 36], popupAnchor: [0, -32],
})
const looksLikeLink = looksLikeLocation
const MODE_KEY = 'archgenerate:mapmode'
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

function TrackView({ viewRef }) {
  const map = useMapEvents({ moveend: () => { const c = map.getCenter(); viewRef.current = { lat: c.lat, lng: c.lng, zoom: map.getZoom() } } })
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
  const [mode, setModeState] = useState(() => localStorage.getItem(MODE_KEY) || 'google')
  const [satellite, setSatellite] = useState(false)
  const [gfocus, setGFocus] = useState(() => (site ? { lat: site.lat, lng: site.lon, zoom: 18 } : null))
  const [note, setNote] = useState('')
  const viewRef = useRef(site ? { lat: site.lat, lng: site.lon, zoom: 16 } : { lat: 20.59, lng: 78.96, zoom: 5 })
  const setMode = (m) => {
    setModeState(m)
    try { localStorage.setItem(MODE_KEY, m) } catch { /* ignore */ }
    if (m === 'google' && !gfocus) setGFocus({ ...viewRef.current, zoom: Math.max(viewRef.current.zoom, 5), view: true })
  }
  useEffect(() => { if (site) setGFocus({ lat: site.lat, lng: site.lon, zoom: 19 }) }, [site?.lat, site?.lon]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (note) { const id = setTimeout(() => setNote(''), 7000); return () => clearTimeout(id) } return undefined }, [note])
  useEffect(() => { if (target?.lat !== undefined) setGFocus({ lat: target.lat, lng: target.lng, zoom: target.zoom || 17 }) }, [target])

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

  // Google Maps link (also inside share text) / plus code / coordinates → pin (and plot, if none yet)
  const resolveLink = async (text) => {
    setSearching(true); setErr(''); setNote(''); setResults([])
    try {
      const url = urlIn(text)
      const alone = url && url === text.trim()
      let r = alone ? parseMapsUrl(url) : !url && /^-?\d/.test(text.trim()) ? parseMapsUrl(text) : null
      if (!r || r.lat === undefined) r = await api.resolveMapLink(text.trim())
      if (r.lat === undefined) {
        throw new Error(`That Google Maps link only has a name${r.query ? ` (“${r.query}”)` : ''} and it couldn't be found on the free map. Search for the street or area instead, or switch to Plot editor and click the spot.`)
      }
      const name = r.name || r.query || (url ? 'Google Maps pin' : text.trim().slice(0, 60))
      const pinObj = { id: `pin-${Date.now().toString(36)}`, name, lat: r.lat, lng: r.lng, url: url || undefined, address: r.address, source: r.source || 'google_maps', zoom: r.zoom }
      addPins([pinObj])
      setQ('')
      setShowPins(true)
      if (!site) pick(r.lat, r.lng)
      if (r.approximate) setNote(`Placed approximately (the link only had a name, matched by its area). Check the spot${mode === 'google' ? ' in Plot editor' : ''} and drag your plot marker if needed.`)
      else setNote(site ? `Pinned “${name}”. Click the pin to use it as your plot.` : `Your plot is set to “${name}”.`)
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
    if (mode === 'google') setGFocus({ q: q.trim(), zoom: 16 })
    setSearching(true)
    setErr(''); setNote('')
    try {
      const r = await api.geocode(q)
      setResults(r)
      if (!r.length) setErr(mode === 'google' ? 'Google shows it on the map, but it has no exact address to set your plot. Paste its Google Maps link (Share → Copy link) to pin it.' : 'No places found')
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
      {mode === 'google' && (
        <iframe className="gmaps-frame" title="Google Maps" data-testid="google-map" loading="lazy" referrerPolicy="no-referrer-when-downgrade" allowFullScreen
          src={googleEmbedUrl({ ...(gfocus || viewRef.current), zoom: gfocus?.zoom ?? viewRef.current.zoom, satellite, marker: !!gfocus && !gfocus.view })} />
      )}
      <div className={`leaflet-wrap${mode === 'google' ? ' behind' : ''}`}>
      <MapContainer center={center} zoom={site ? 16 : 5} className="leaflet-root" zoomControl={false}>
        <LayersControl position="bottomright">
          <LayersControl.BaseLayer checked={!googleTiles} name="Street map">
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
            <LayersControl.BaseLayer checked name="Google map">
              <TileLayer attribution="Map data &copy; Google" url="/api/geo/google-tile/roadmap/{z}/{x}/{y}" maxZoom={21} />
            </LayersControl.BaseLayer>
          )}
        </LayersControl>
        <FitTo target={target} />
        <TrackView viewRef={viewRef} />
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
      </div>

      <form className="map-search" onSubmit={search}>
        <Search size={17} className="muted" />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search, or paste a Google Maps link / share text / plus code…" aria-label="Search or paste a Google Maps link"
          onPaste={(e) => { const t = e.clipboardData.getData('text'); if (looksLikeLink(t)) { e.preventDefault(); setQ(t); resolveLink(t) } }} />
        <button className="btn primary" disabled={searching}>{searching ? '…' : looksLikeLink(q) ? <><Link2 size={15} /> Pin</> : 'Search'}</button>
        <button type="button" className="icon-btn" title="Import pins (Google My Maps KML, Takeout Saved Places JSON, CSV)" onClick={() => fileRef.current?.click()}><Upload size={17} /></button>
        <input ref={fileRef} type="file" hidden accept=".kml,.json,.geojson,.csv,.kmz" data-testid="pin-file" onChange={(e) => importFile(e.target.files?.[0])} />
        {pins.length > 0 && <button type="button" className={`icon-btn${showPins ? ' on' : ''}`} title="Pins" onClick={() => setShowPins((v) => !v)}><List size={17} /><span className="pin-count">{pins.length}</span></button>}
        <button type="button" className="icon-btn" title="Use my current location" onClick={() => navigator.geolocation?.getCurrentPosition((p) => pick(p.coords.latitude, p.coords.longitude), () => setErr('Location permission denied'))}><LocateFixed size={17} /></button>
        {(results.length > 0 || err || note) && (
          <div className="map-results">
            {err && <div className="map-msg error">{err}</div>}
            {note && !err && <div className="map-msg">{note}<button type="button" className="link tiny" onClick={() => setNote('')}>OK</button></div>}
            {results.length > 0 && <div className="muted tiny map-results-head">Pick one to set your plot</div>}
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
      <div className="map-mode">
        <div className="seg">
          <button className={mode === 'google' ? 'on' : ''} onClick={() => setMode('google')} title="The real Google Maps (search places, satellite, Street View)"><MapIcon size={14} /> Google Maps</button>
          <button className={mode === 'editor' ? 'on' : ''} onClick={() => setMode('editor')} title="Click to place your plot, see your building outline, nearby places and pins"><MousePointerClick size={14} /> Plot editor</button>
        </div>
        {mode === 'google' && <button className={`gm-sat${satellite ? ' on' : ''}`} onClick={() => setSatellite((v) => !v)}><Satellite size={14} /> Satellite</button>}
        {site && (
          <a className="gm-sat" href={googleMapsAt(site.lat, site.lon)} target="_blank" rel="noreferrer" title="Open your plot in the Google Maps app or website">
            <ExternalLink size={13} /> Open in Google Maps
          </a>
        )}
      </div>
      {!site && (
        <div className="map-hint" data-testid="map-hint">
          <MapPin size={16} />
          <span>{mode === 'google'
            ? <>Find your plot: <b>search</b> it, or <b>paste a Google Maps link</b> (Share → Copy link). To click the exact spot, switch to <b>Plot editor</b>.</>
            : <><b>Click the map</b> where your plot is, search, or paste a Google Maps link.</>}</span>
        </div>
      )}
    </div>
  )
}
