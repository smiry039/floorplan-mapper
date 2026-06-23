// Core domain model for the floor plan editor.
//
// All geometry is stored in world units of METERS, with the origin at (0, 0).
// The world coordinate system is +x = east (right) and +y = north (up).
// Rendering flips the y-axis so that north points up on screen.

export type UnitSystem = 'metric' | 'imperial'

export type Tool = 'select' | 'rect' | 'walls' | 'door' | 'window' | 'hollow'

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

export interface FloorPlan {
  id: string
  name: string
  unit: UnitSystem
  rooms: Room[]
  createdAt: number
  updatedAt: number
}

/** Schema version + payload used for JSON import/export. */
export interface FloorPlanFile {
  app: 'floorplan-mapper'
  version: 1
  plan: FloorPlan
}
