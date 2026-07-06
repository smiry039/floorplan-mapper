// Core domain model for the floor plan editor.
//
// All geometry is stored in world units of METERS, with the origin at (0, 0).
// The world coordinate system is +x = east (right) and +y = north (up).
// Rendering flips the y-axis so that north points up on screen.

export type UnitSystem = 'metric' | 'imperial'

export type Tool =
  | 'select'
  | 'rect'
  | 'walls'
  | 'door'
  | 'window'
  | 'hollow'
  | 'measure'
  | 'trace'

/** A 'hollow' opening is a plain gap in the wall (no door/window symbol). */
export type OpeningType = 'door' | 'window' | 'hollow'

export interface Point {
  x: number
  y: number
}

/**
 * A door or window placed on a single wall (edge) of a room.
 * `wallIndex` refers to the edge from vertex[i] -> vertex[i + 1].
 * `offset` is the distance (m) along that edge from its start vertex to the
 * near jamb of the opening, and `width` is the opening width (m).
 */
export interface Opening {
  id: string
  type: OpeningType
  wallIndex: number
  offset: number
  width: number
  // Door-only properties (ignored for windows).
  hinge: 'start' | 'end'
  swing: 'in' | 'out'
}

export interface Room {
  id: string
  name: string
  /** Polygon vertices in world meters. The polygon is implicitly closed. */
  vertices: Point[]
  closed: boolean
  openings: Opening[]
  color: string
}

/**
 * A door/window noted while still walking the walls, before the room exists.
 * `wallIndex` refers to the draft segment vertices[i] -> vertices[i + 1].
 * These are converted into real Openings when the room is closed.
 */
export interface DraftOpening {
  id: string
  type: OpeningType
  wallIndex: number
  offset: number
  width: number
}

/**
 * A construction guideline ("squared-off" line), like a pencil line on graph
 * paper. Guides are infinite lines used while measuring on site: you drop
 * marks at measured distances and each mark spawns a perpendicular guide.
 * Rooms are then traced over the guide intersections.
 *
 * - 'h' : horizontal line  y = c
 * - 'v' : vertical line    x = c
 * - 'a' : angled line through `origin` at `angleDeg` (compass, CW from north)
 */
export interface Guide {
  id: string
  axis: 'h' | 'v' | 'a'
  /** For 'h' the y value; for 'v' the x value; unused for 'a'. */
  c: number
  /** For 'a' only: a point on the line. */
  origin?: Point
  /** For 'a' only: direction of the line in compass degrees. */
  angleDeg?: number
}

/**
 * A measurement mark dropped while measuring: a labelled point at a measured
 * distance from an anchor. Purely visual bookkeeping (the geometry lives in
 * the guides), but lets the plan show what was measured where.
 */
export interface Mark {
  id: string
  at: Point
  /** Distance (m) from the anchor it was measured from. */
  dist: number
}

export interface FloorPlan {
  id: string
  name: string
  unit: UnitSystem
  rooms: Room[]
  guides: Guide[]
  marks: Mark[]
  createdAt: number
  updatedAt: number
}

/** Schema version + payload used for JSON import/export. */
export interface FloorPlanFile {
  app: 'floorplan-mapper'
  version: 1
  plan: FloorPlan
}
