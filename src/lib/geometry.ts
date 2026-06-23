import type { Point } from '../types'

// --- Basic vector math -----------------------------------------------------

export const add = (a: Point, b: Point): Point => ({ x: a.x + b.x, y: a.y + b.y })
export const sub = (a: Point, b: Point): Point => ({ x: a.x - b.x, y: a.y - b.y })
export const scale = (a: Point, s: number): Point => ({ x: a.x * s, y: a.y * s })
export const dot = (a: Point, b: Point): number => a.x * b.x + a.y * b.y
export const len = (a: Point): number => Math.hypot(a.x, a.y)
export const distance = (a: Point, b: Point): number => Math.hypot(a.x - b.x, a.y - b.y)
export const lerp = (a: Point, b: Point, t: number): Point => add(a, scale(sub(b, a), t))

export function normalize(a: Point): Point {
  const l = len(a)
  return l === 0 ? { x: 0, y: 0 } : { x: a.x / l, y: a.y / l }
}

/** 90 degree CCW rotation (left normal) in a y-up coordinate system. */
export const perp = (a: Point): Point => ({ x: -a.y, y: a.x })

// --- Compass bearings ------------------------------------------------------
//
// Bearing is measured clockwise from North: 0 = North (+y), 90 = East (+x),
// 180 = South (-y), 270 = West (-x). This matches how people read a compass.

export function bearingToVector(bearingDeg: number, length: number): Point {
  const r = (bearingDeg * Math.PI) / 180
  return { x: length * Math.sin(r), y: length * Math.cos(r) }
}

export function vectorToBearing(v: Point): number {
  let deg = (Math.atan2(v.x, v.y) * 180) / Math.PI
  if (deg < 0) deg += 360
  return deg
}

// --- Polygon helpers -------------------------------------------------------

/** Signed area via the shoelace formula (positive when CCW in y-up coords). */
export function signedArea(pts: Point[]): number {
  let a = 0
  for (let i = 0; i < pts.length; i++) {
    const j = (i + 1) % pts.length
    a += pts[i].x * pts[j].y - pts[j].x * pts[i].y
  }
  return a / 2
}

export const polygonArea = (pts: Point[]): number => Math.abs(signedArea(pts))

export const polygonIsClockwise = (pts: Point[]): boolean => signedArea(pts) < 0

export function polygonPerimeter(pts: Point[]): number {
  let p = 0
  for (let i = 0; i < pts.length; i++) {
    p += distance(pts[i], pts[(i + 1) % pts.length])
  }
  return p
}

export function polygonCentroid(pts: Point[]): Point {
  const a = signedArea(pts)
  if (Math.abs(a) < 1e-9) {
    // Degenerate polygon: fall back to the average of the vertices.
    const sum = pts.reduce((s, p) => add(s, p), { x: 0, y: 0 })
    return scale(sum, 1 / Math.max(1, pts.length))
  }
  let cx = 0
  let cy = 0
  for (let i = 0; i < pts.length; i++) {
    const j = (i + 1) % pts.length
    const cross = pts[i].x * pts[j].y - pts[j].x * pts[i].y
    cx += (pts[i].x + pts[j].x) * cross
    cy += (pts[i].y + pts[j].y) * cross
  }
  return { x: cx / (6 * a), y: cy / (6 * a) }
}

/** Closest point on segment a->b to p, plus the parametric t and distance. */
export function closestPointOnSegment(
  p: Point,
  a: Point,
  b: Point,
): { point: Point; t: number; dist: number } {
  const ab = sub(b, a)
  const len2 = dot(ab, ab)
  let t = len2 === 0 ? 0 : dot(sub(p, a), ab) / len2
  t = Math.max(0, Math.min(1, t))
  const point = add(a, scale(ab, t))
  return { point, t, dist: distance(p, point) }
}

/** Ray-casting point-in-polygon test. */
export function pointInPolygon(p: Point, pts: Point[]): boolean {
  let inside = false
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const xi = pts[i].x
    const yi = pts[i].y
    const xj = pts[j].x
    const yj = pts[j].y
    const intersect =
      yi > p.y !== yj > p.y &&
      p.x < ((xj - xi) * (p.y - yi)) / (yj - yi) + xi
    if (intersect) inside = !inside
  }
  return inside
}

// --- Snapping --------------------------------------------------------------

export const snap = (v: number, step: number): number =>
  step <= 0 ? v : Math.round(v / step) * step

export const snapPoint = (p: Point, step: number): Point => ({
  x: snap(p.x, step),
  y: snap(p.y, step),
})
