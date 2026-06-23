import type { UnitSystem } from '../types'

// Everything in the model is stored in meters. These helpers convert to/from
// what the user sees and types. Metric is the default today; imperial is fully
// wired up so a single unit toggle changes formatting and parsing everywhere.

const M_PER_FOOT = 0.3048
const M_PER_INCH = 0.0254

/** Format a length (in meters) for display. */
export function formatLength(meters: number, unit: UnitSystem): string {
  if (unit === 'imperial') {
    const totalInches = meters / M_PER_INCH
    let feet = Math.floor(totalInches / 12)
    let inches = Math.round(totalInches - feet * 12)
    if (inches === 12) {
      feet += 1
      inches = 0
    }
    if (feet === 0) return `${inches}"`
    return inches === 0 ? `${feet}'` : `${feet}' ${inches}"`
  }
  // Metric: show centimeters under a meter, otherwise meters with 2 decimals.
  if (Math.abs(meters) < 1) return `${Math.round(meters * 100)} cm`
  return `${meters.toFixed(2)} m`
}

/** Format an area (in square meters) for display. */
export function formatArea(squareMeters: number, unit: UnitSystem): string {
  if (unit === 'imperial') {
    const ft2 = squareMeters / (M_PER_FOOT * M_PER_FOOT)
    return `${ft2.toFixed(1)} ft²`
  }
  return `${squareMeters.toFixed(2)} m²`
}

/** The label for the default entry unit (what a bare number means). */
export function entryUnitLabel(unit: UnitSystem): string {
  return unit === 'imperial' ? 'ft' : 'm'
}

/**
 * Parse a user-entered length into meters. Accepts a bare number (interpreted
 * in the active system's entry unit) or explicit units:
 *   "3.4", "3.4m", "340cm", "3400mm", "11'", "11' 6\"", "11ft", "6in"
 * Returns null if it can't be parsed.
 */
export function parseLength(input: string, unit: UnitSystem): number | null {
  const s = input.trim().toLowerCase()
  if (!s) return null

  // Feet + inches, e.g. 11' 6"  /  11'6  /  11 ft 6 in
  const ftIn = s.match(/^(-?\d+(?:\.\d+)?)\s*(?:'|ft|feet)\s*(\d+(?:\.\d+)?)?\s*(?:"|in|inch|inches)?$/)
  if (ftIn) {
    const feet = parseFloat(ftIn[1])
    const inches = ftIn[2] ? parseFloat(ftIn[2]) : 0
    return feet * M_PER_FOOT + inches * M_PER_INCH
  }

  const single = s.match(/^(-?\d+(?:\.\d+)?)\s*(mm|cm|m|ft|feet|in|inch|inches|'|")?$/)
  if (!single) return null
  const value = parseFloat(single[1])
  if (Number.isNaN(value)) return null

  switch (single[2]) {
    case 'mm':
      return value / 1000
    case 'cm':
      return value / 100
    case 'm':
      return value
    case 'ft':
    case 'feet':
    case "'":
      return value * M_PER_FOOT
    case 'in':
    case 'inch':
    case 'inches':
    case '"':
      return value * M_PER_INCH
    default:
      // No explicit unit -> use the active system's entry unit.
      return unit === 'imperial' ? value * M_PER_FOOT : value
  }
}
