import type { Guide, Point } from '../types'
import { add, bearingToVector, scale } from './geometry'

// Math for construction guidelines. Guides are infinite lines; the interesting
// operations are: where do they intersect (trace targets), what's the nearest
// point on a guide (measuring along a guide), and which guides should exist
// after dropping a measurement mark ("square off" = perpendicular through it).

const EPS = 1e-9
/** Two parallel guides closer than this are considered the same line. */
const DUP_TOL = 0.015

export interface GuideGeom {
  /** A point on the line. */
  p: Point
  /** Unit direction of the line. */
  u: Point
}

export function guideGeom(g: Guide): GuideGeom {
  if (g.axis === 'h') return { p: { x: 0, y: g.c }, u: { x: 1, y: 0 } }
  if (g.axis === 'v') return { p: { x: g.c, y: 0 }, u: { x: 0, y: 1 } }
  const u = bearingToVector(g.angleDeg ?? 0, 1)
  return { p: g.origin ?? { x: 0, y: 0 }, u }
}

/** Intersection point of two guides (null when parallel). */
export function guideIntersection(a: Guide, b: Guide): Point | null {
  const A = guideGeom(a)
  const B = guideGeom(b)
  const denom = A.u.x * B.u.y - A.u.y * B.u.x
  if (Math.abs(denom) < EPS) return null
  const dx = B.p.x - A.p.x
  const dy = B.p.y - A.p.y
  const t = (dx * B.u.y - dy * B.u.x) / denom
  return add(A.p, scale(A.u, t))
}

/** All pairwise guide intersections (trace snap targets). */
export function allIntersections(guides: Guide[]): Point[] {
  const pts: Point[] = []
  for (let i = 0; i < guides.length; i++) {
    for (let j = i + 1; j < guides.length; j++) {
      const p = guideIntersection(guides[i], guides[j])
      if (p) pts.push(p)
    }
  }
  return pts
}

/** Closest point on a guide to `p`, plus the distance to it. */
export function closestOnGuide(g: Guide, p: Point): { point: Point; dist: number } {
  const G = guideGeom(g)
  const t = (p.x - G.p.x) * G.u.x + (p.y - G.p.y) * G.u.y
  const point = add(G.p, scale(G.u, t))
  return { point, dist: Math.hypot(p.x - point.x, p.y - point.y) }
}

/** True when an equivalent guide already exists (avoid stacking duplicates). */
export function guideExists(guides: Guide[], cand: Guide): boolean {
  return guides.some((g) => {
    if (g.axis !== cand.axis) return false
    if (g.axis === 'h' || g.axis === 'v') return Math.abs(g.c - cand.c) < DUP_TOL
    // Angled: same direction (mod 180) and the candidate origin lies on it.
    const da = (((g.angleDeg ?? 0) - (cand.angleDeg ?? 0)) % 180 + 180) % 180
    if (Math.min(da, 180 - da) > 0.5) return false
    return closestOnGuide(g, cand.origin ?? { x: 0, y: 0 }).dist < DUP_TOL
  })
}

/**
 * The guides spawned by dropping a mark at `at` while measuring along
 * `dirDeg` (compass): the line ALONG the measuring direction through the
 * anchor, and the PERPENDICULAR ("squared off") line through the mark.
 * Orthogonal directions produce h/v guides; anything else produces 'a' lines.
 */
export function guidesForMark(at: Point, dirDeg: number, mkId: () => string): Guide[] {
  const norm = ((dirDeg % 360) + 360) % 360
  const isOrtho = Math.abs(norm % 90) < 0.01
  if (isOrtho) {
    const alongVertical = Math.abs(norm % 180) < 0.01 // measuring N/S -> along is a 'v' line
    return [
      { id: mkId(), axis: alongVertical ? 'v' : 'h', c: alongVertical ? at.x : at.y },
      { id: mkId(), axis: alongVertical ? 'h' : 'v', c: alongVertical ? at.y : at.x },
    ]
  }
  return [
    { id: mkId(), axis: 'a', c: 0, origin: { ...at }, angleDeg: norm % 180 },
    { id: mkId(), axis: 'a', c: 0, origin: { ...at }, angleDeg: (norm + 90) % 180 },
  ]
}
