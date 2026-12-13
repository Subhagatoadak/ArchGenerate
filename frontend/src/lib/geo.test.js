import { describe, expect, it } from 'vitest'
import { isShortMapsLink, parseCsv, parseMapsUrl, parsePinsFile } from './geo'

describe('Google Maps links and pin imports', () => {
  it('reads pins out of Google Maps links', () => {
    expect(parseMapsUrl('https://www.google.com/maps/place/Lalbagh/@12.95,77.58,17z/data=!3m1!4b1!3d12.9507432!4d77.5847773')).toMatchObject({ name: 'Lalbagh', lat: 12.9507432, lng: 77.5847773, zoom: 17 })
    expect(parseMapsUrl('https://maps.google.com/?q=12.97,77.59')).toMatchObject({ lat: 12.97, lng: 77.59 })
    expect(parseMapsUrl('12.97, 77.59')).toEqual({ lat: 12.97, lng: 77.59 })
    expect(parseMapsUrl('https://www.google.com/maps/search/?api=1&query=Eiffel+Tower')).toMatchObject({ query: 'Eiffel Tower' })
    expect(parseMapsUrl('https://evil.example.com/maps/@1,2,3z')).toBeNull()
    expect(isShortMapsLink('https://maps.app.goo.gl/AbC123')).toBe(true)
  })
  it('imports Google Takeout GeoJSON, My Maps KML and CSV', () => {
    const takeout = JSON.stringify({ type: 'FeatureCollection', features: [
      { type: 'Feature', geometry: { type: 'Point', coordinates: [77.59, 12.97] }, properties: { Title: 'Cafe', google_maps_url: 'http://maps.google.com/?cid=1', location: { address: 'MG Road' } } },
      { type: 'Feature', geometry: { type: 'Point', coordinates: [0, 0] }, properties: { location: { name: 'Office', address: 'Somewhere 1' } } },
    ] })
    const g = parsePinsFile(takeout, 'Saved Places.json')
    expect(g[0]).toMatchObject({ name: 'Cafe', lat: 12.97, lng: 77.59, address: 'MG Road' })
    expect(g[1]).toMatchObject({ name: 'Office', query: 'Somewhere 1' })
    expect(g[1].lat).toBeUndefined()

    const kml = `<?xml version="1.0"?><kml xmlns="http://www.opengis.net/kml/2.2"><Document><Placemark><name>Plot A</name><description><![CDATA[<b>corner</b> plot]]></description><Point><coordinates>77.6,12.9,0</coordinates></Point></Placemark></Document></kml>`
    expect(parsePinsFile(kml, 'my-map.kml')[0]).toMatchObject({ name: 'Plot A', lat: 12.9, lng: 77.6, note: 'corner plot' })

    const csv = 'Title,Note,URL\n"School, North",,https://www.google.com/maps/place/School/@12.5,77.5,15z\nNo coords,,https://www.google.com/maps/place/Something/data=!4m2\n'
    const c = parsePinsFile(csv, 'Want to go.csv')
    expect(c[0]).toMatchObject({ name: 'School, North', lat: 12.5, lng: 77.5 })
    expect(c[1].lat).toBeUndefined()
    expect(parseCsv('a,"b ""q""",c\n1,2,3')).toEqual([['a', 'b "q"', 'c'], ['1', '2', '3']])
    expect(() => parsePinsFile('x', 'a.kmz')).toThrow(/KML/)
  })
})
