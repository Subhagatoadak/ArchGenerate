// Solar position (NOAA-style approximation, good to ~1°).
const rad = Math.PI / 180

export function dayOfYearFromMonth(month) {
  return Math.round((Math.min(Math.max(month, 1), 12) - 0.5) * 30.42)
}

// Returns { elevation, azimuth } in degrees; azimuth clockwise from true north.
export function sunPosition(latDeg, dayOfYear, hour) {
  const decl = 23.44 * Math.sin(rad * (360 / 365) * (dayOfYear - 81))
  const H = 15 * (hour - 12)
  const phi = latDeg * rad, d = decl * rad, h = H * rad
  const sinEl = Math.sin(phi) * Math.sin(d) + Math.cos(phi) * Math.cos(d) * Math.cos(h)
  const el = Math.asin(sinEl)
  const az = Math.atan2(-Math.sin(h), Math.tan(d) * Math.cos(phi) - Math.sin(phi) * Math.cos(h))
  return { elevation: el / rad, azimuth: ((az / rad) + 360) % 360 }
}

// World-space direction to the sun. Plan "up" (-z) is rotated northAngle° clockwise from true north.
export function sunDirection(latDeg, month, hour, northAngle = 0) {
  const { elevation, azimuth } = sunPosition(latDeg, dayOfYearFromMonth(month), hour)
  const a = (azimuth - northAngle) * rad
  const e = elevation * rad
  return { x: Math.sin(a) * Math.cos(e), y: Math.sin(e), z: -Math.cos(a) * Math.cos(e), elevation, azimuth }
}

export function daylightHours(latDeg, month) {
  let rise = null, set = null
  for (let h = 0; h <= 24; h += 0.1) {
    const { elevation } = sunPosition(latDeg, dayOfYearFromMonth(month), h)
    if (elevation > 0 && rise === null) rise = h
    if (elevation > 0) set = h
  }
  return { sunrise: rise ?? 6, sunset: set ?? 18 }
}

export const fmtHour = (h) => {
  const hh = Math.floor(h) % 24, mm = Math.round((h - Math.floor(h)) * 60) % 60
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`
}
