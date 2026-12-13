// Element validation driven by schema.json, which is generated from the backend's Pydantic
// models (backend/app/schema.py): the editor and the AI are held to identical rules.
import SCHEMA from './schema.json'
import { fmtLen } from './units'

const ELEMENTS = SCHEMA.elements
const SETTINGS = SCHEMA.settings

const nonNull = (prop) => (prop?.anyOf ? prop.anyOf.find((p) => p.type !== 'null') : prop)

/** Schema for one field of an element type (null-variant stripped), or undefined. */
export const fieldSchema = (type, key) => nonNull(ELEMENTS[type]?.properties?.[key])
export const settingSchema = (key) => nonNull(SETTINGS.properties?.[key])
export const knownTypes = () => Object.keys(ELEMENTS)

/** Allowed numeric range for a field: {min, max, exclusive} in metres for lengths. */
export function fieldRange(type, key) {
  const p = fieldSchema(type, key)
  if (!p || (p.type !== 'number' && p.type !== 'integer')) return null
  return {
    min: p.exclusiveMinimum ?? p.minimum,
    max: p.maximum,
    exclusive: p.exclusiveMinimum !== undefined,
    length: p.unit === 'length',
    integer: p.type === 'integer',
  }
}

const NAMES = {
  w: 'Width', h: 'Depth', x: 'X', y: 'Y', x1: 'Start X', y1: 'Start Y', x2: 'End X', y2: 'End Y', id: 'Id',
  wall_height: 'Wall height', wall_thickness: 'Wall thickness', sill: 'Sill height',
}
const label = (k) => NAMES[k] || k.charAt(0).toUpperCase() + k.slice(1).replace(/_/g, ' ')

/** Check one value against a (non-null) property schema. Returns an error string or null. */
export function checkValue(prop, value, key = 'value', unit = 'm') {
  if (!prop) return null
  if (value === undefined || value === null) return null
  const show = (v) => (prop.unit === 'length' ? fmtLen(v, unit) : String(v))
  if (prop.const !== undefined && value !== prop.const) return `${label(key)} must be ${prop.const}`
  if (prop.enum && !prop.enum.includes(value)) return `${label(key)} must be one of: ${prop.enum.filter(Boolean).join(', ')}`
  if (prop.type === 'number' || prop.type === 'integer') {
    if (typeof value !== 'number' || !Number.isFinite(value)) return `${label(key)} must be a number`
    if (prop.type === 'integer' && !Number.isInteger(value)) return `${label(key)} must be a whole number`
    if (prop.exclusiveMinimum !== undefined && value <= prop.exclusiveMinimum) return `${label(key)} must be more than ${show(prop.exclusiveMinimum)}`
    if (prop.minimum !== undefined && value < prop.minimum) return `${label(key)} must be at least ${show(prop.minimum)}`
    if (prop.maximum !== undefined && value > prop.maximum) return `${label(key)} must be at most ${show(prop.maximum)}`
  }
  if (prop.type === 'string') {
    if (typeof value !== 'string') return `${label(key)} must be text`
    if (prop.minLength && value.length < prop.minLength) return `${label(key)} can't be empty`
    if (prop.maxLength && value.length > prop.maxLength) return `${label(key)} is too long (max ${prop.maxLength})`
    if (prop.pattern && !new RegExp(prop.pattern).test(value)) {
      return key.includes('color') ? `${label(key)} must be a colour like #a1b2c3` : `${label(key)} has invalid characters`
    }
  }
  if (prop.type === 'boolean' && typeof value !== 'boolean') return `${label(key)} must be true or false`
  return null
}

/** Validate a whole element. Returns a list of {field, message}. */
export function validateElement(el, unit = 'm') {
  if (!el || typeof el !== 'object') return [{ field: null, message: 'not an element' }]
  const schema = ELEMENTS[el.type]
  if (!schema) return [{ field: 'type', message: `unknown element type "${el.type}"` }]
  const errs = []
  for (const k of schema.required || []) {
    if (el[k] === undefined || el[k] === null || el[k] === '') errs.push({ field: k, message: `${label(k)} is required` })
  }
  for (const [k, raw] of Object.entries(schema.properties)) {
    if (el[k] === undefined || el[k] === null) continue
    const msg = checkValue(nonNull(raw), el[k], k, unit)
    if (msg) errs.push({ field: k, message: msg })
  }
  if ('x1' in schema.properties && Math.abs((el.x2 ?? 0) - (el.x1 ?? 0)) < 0.01 && Math.abs((el.y2 ?? 0) - (el.y1 ?? 0)) < 0.01) {
    errs.push({ field: 'x2', message: 'start and end points must be different (length is zero)' })
  }
  return errs
}

/** Validate a single field change before applying it. Returns an error string or null. */
export function validateChange(el, key, value, unit = 'm') {
  const errs = validateElement({ ...el, [key]: value }, unit)
  const own = errs.find((e) => e.field === key) || (key.match(/^[xy][12]$/) && errs.find((e) => e.field === 'x2'))
  return own ? own.message : null
}

export function validateSettings(settings, unit = 'm') {
  const errs = []
  for (const [k, raw] of Object.entries(SETTINGS.properties)) {
    if (settings?.[k] === undefined || settings?.[k] === null) continue
    const msg = checkValue(nonNull(raw), settings[k], k, unit)
    if (msg) errs.push({ field: k, message: msg })
  }
  return errs
}

/** Every problem in a drawing: [{id, type, name, field, message}]. */
export function validateDrawing(drawing, unit = 'm') {
  const out = []
  const seen = new Set()
  for (const el of drawing?.elements || []) {
    if (seen.has(el.id)) out.push({ id: el.id, type: el.type, field: 'id', message: 'duplicate id' })
    seen.add(el.id)
    for (const e of validateElement(el, unit)) out.push({ id: el.id, type: el.type, name: el.name || el.tag || el.kind, ...e })
  }
  for (const e of validateSettings(drawing?.settings, unit)) out.push({ id: null, type: 'settings', ...e })
  return out
}
