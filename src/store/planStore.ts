import { create } from 'zustand'
import type {
  DraftOpening,
  FloorPlan,
  Opening,
  OpeningType,
  Point,
  Tool,
  UnitSystem,
} from '../types'
import { uid } from '../lib/id'
import { add, bearingToVector, distance } from '../lib/geometry'
import { guideExists, guidesForMark } from '../lib/guides'

export const DEFAULT_OPENING_WIDTH: Record<OpeningType, number> = {
  door: 0.8,
  window: 1.0,
  hollow: 0.9,
}

const STORAGE_KEY = 'floorplan-mapper:plan:v1'

const ROOM_COLORS = [
  '#dbeafe',
  '#dcfce7',
  '#fef9c3',
  '#fae8ff',
  '#ffe4e6',
  '#e0e7ff',
  '#ccfbf1',
  '#fee2e2',
  '#ecfccb',
]

export interface Selection {
  roomId: string | null
  openingId: string | null
  vertexIndex: number | null
}

/** A segment the user is previewing in the wall-walking tool. */
export interface PendingSegment {
  length: number
  bearingDeg: number
}

/** The in-progress polygon while walking walls. */
export interface WallDraft {
  vertices: Point[]
  openings: DraftOpening[]
}

function emptyPlan(name = 'Untitled Plan'): FloorPlan {
  const now = Date.now()
  return {
    id: uid('plan_'),
    name,
    unit: 'metric',
    rooms: [],
    guides: [],
    marks: [],
    createdAt: now,
    updatedAt: now,
  }
}

/** Fill in fields that older saved plans (pre-guides) don't have. */
export function normalizePlan(plan: FloorPlan): FloorPlan {
  return {
    ...plan,
    guides: Array.isArray(plan.guides) ? plan.guides : [],
    marks: Array.isArray(plan.marks) ? plan.marks : [],
  }
}

function loadInitialPlan(): FloorPlan {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (raw) {
      const plan = JSON.parse(raw) as FloorPlan
      if (plan && Array.isArray(plan.rooms)) return normalizePlan(plan)
    }
  } catch {
    /* ignore corrupt storage */
  }
  return emptyPlan()
}

function persist(plan: FloorPlan) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(plan))
  } catch {
    /* storage may be unavailable; non-fatal */
  }
}

const clone = <T,>(value: T): T => JSON.parse(JSON.stringify(value))

const emptySelection: Selection = { roomId: null, openingId: null, vertexIndex: null }

/** Convert draft openings into real openings, clamped to their wall length. */
function bakeOpenings(vertices: Point[], draftOps: DraftOpening[]): Opening[] {
  return draftOps
    .filter((o) => o.wallIndex < vertices.length)
    .map((o) => {
      const a = vertices[o.wallIndex]
      const b = vertices[(o.wallIndex + 1) % vertices.length]
      const wl = distance(a, b)
      const width = Math.min(o.width, wl)
      const offset = Math.max(0, Math.min(wl - width, o.offset))
      return {
        id: uid('op_'),
        type: o.type,
        wallIndex: o.wallIndex,
        offset,
        width,
        hinge: 'start' as const,
        swing: 'in' as const,
      }
    })
}

/** Ephemeral state for the on-site measuring (guides) workflow. */
export interface MeasureSession {
  /** Where the tape is hooked. Null until the user picks a start point. */
  anchor: Point | null
  /** Compass direction being measured along. */
  dirDeg: number
}

export interface PlanState {
  plan: FloorPlan
  tool: Tool
  selection: Selection
  draft: WallDraft | null
  pending: PendingSegment | null
  rectSize: { width: number; height: number }
  measure: MeasureSession
  past: FloorPlan[]
  future: FloorPlan[]

  // Document-level
  newPlan: (name?: string) => void
  renamePlan: (name: string) => void
  setUnit: (unit: UnitSystem) => void
  loadPlan: (plan: FloorPlan) => void

  // Tools / selection
  setTool: (tool: Tool) => void
  setRectSize: (width: number, height: number) => void
  select: (sel: Partial<Selection>) => void
  clearSelection: () => void

  // Rooms
  addRectRoom: (origin: Point, width: number, height: number) => void
  addRoom: (vertices: Point[], name?: string, openings?: DraftOpening[]) => string
  renameRoom: (id: string, name: string) => void
  setRoomColor: (id: string, color: string) => void
  deleteRoom: (id: string) => void

  // Live drag helpers (single history entry per gesture)
  beginHistory: () => void
  moveRoomLive: (id: string, delta: Point) => void
  moveVertexLive: (roomId: string, index: number, point: Point) => void

  // Openings (doors / windows)
  addOpening: (
    roomId: string,
    wallIndex: number,
    offset: number,
    width: number,
    type: OpeningType,
  ) => void
  updateOpening: (roomId: string, openingId: string, patch: Partial<Opening>) => void
  deleteOpening: (roomId: string, openingId: string) => void

  // Wall-walking draft
  startDraft: (start: Point) => void
  addDraftVertex: (point: Point) => void
  setPending: (pending: PendingSegment | null) => void
  commitSegment: (length: number, bearingDeg: number) => void
  undoSegment: () => void
  closeDraft: () => void
  completeRectangle: () => void
  cancelDraft: () => void
  addDraftOpening: (wallIndex: number, type: OpeningType) => void
  updateDraftOpening: (id: string, patch: { width?: number; offset?: number }) => void
  removeDraftOpening: (id: string) => void

  // Measuring (construction guides)
  setMeasureAnchor: (anchor: Point | null) => void
  setMeasureDir: (dirDeg: number) => void
  /** Drop a mark `dist` meters from the anchor and square off its guides. */
  addMeasurement: (dist: number) => void
  deleteGuide: (id: string) => void
  clearGuides: () => void

  // History
  undo: () => void
  redo: () => void
}

export const usePlan = create<PlanState>((set, get) => {
  /** Apply a mutation, recording an undo entry and persisting. */
  const commit = (mutator: (plan: FloorPlan) => void) => {
    const prev = get().plan
    const next = clone(prev)
    mutator(next)
    next.updatedAt = Date.now()
    persist(next)
    set((s) => ({ plan: next, past: [...s.past, prev].slice(-100), future: [] }))
  }

  /** Apply a mutation WITHOUT touching history (used during live drags). */
  const mutateSilent = (mutator: (plan: FloorPlan) => void) => {
    const next = clone(get().plan)
    mutator(next)
    next.updatedAt = Date.now()
    persist(next)
    set({ plan: next })
  }

  const nextColor = (plan: FloorPlan) => ROOM_COLORS[plan.rooms.length % ROOM_COLORS.length]

  return {
    plan: loadInitialPlan(),
    tool: 'select',
    selection: emptySelection,
    draft: null,
    pending: null,
    rectSize: { width: 4, height: 3 },
    measure: { anchor: null, dirDeg: 90 },
    past: [],
    future: [],

    newPlan: (name) => {
      const plan = emptyPlan(name || 'Untitled Plan')
      persist(plan)
      set({
        plan,
        tool: 'select',
        selection: emptySelection,
        draft: null,
        pending: null,
        measure: { anchor: null, dirDeg: 90 },
        past: [],
        future: [],
      })
    },

    renamePlan: (name) => commit((p) => { p.name = name }),
    setUnit: (unit) => commit((p) => { p.unit = unit }),

    loadPlan: (plan) => {
      const normalized = normalizePlan(plan)
      persist(normalized)
      set({
        plan: normalized,
        tool: 'select',
        selection: emptySelection,
        draft: null,
        pending: null,
        measure: { anchor: null, dirDeg: 90 },
        past: [],
        future: [],
      })
    },

    setTool: (tool) =>
      set((s) => ({
        tool,
        // Leaving a drafting tool abandons any in-progress polygon draft.
        draft: tool === 'walls' || tool === 'trace' ? s.draft : null,
        pending: null,
      })),

    setRectSize: (width, height) => set({ rectSize: { width, height } }),

    select: (sel) => set((s) => ({ selection: { ...s.selection, ...sel } })),
    clearSelection: () => set({ selection: emptySelection }),

    addRectRoom: (origin, width, height) => {
      let id = ''
      commit((p) => {
        id = uid('room_')
        const v: Point[] = [
          { x: origin.x, y: origin.y },
          { x: origin.x + width, y: origin.y },
          { x: origin.x + width, y: origin.y + height },
          { x: origin.x, y: origin.y + height },
        ]
        p.rooms.push({
          id,
          name: `Room ${p.rooms.length + 1}`,
          vertices: v,
          closed: true,
          openings: [],
          color: nextColor(p),
        })
      })
      set({ selection: { roomId: id, openingId: null, vertexIndex: null }, tool: 'select' })
    },

    addRoom: (vertices, name, openings) => {
      let id = ''
      commit((p) => {
        id = uid('room_')
        p.rooms.push({
          id,
          name: name || `Room ${p.rooms.length + 1}`,
          vertices: vertices.map((v) => ({ ...v })),
          closed: true,
          openings: openings ? bakeOpenings(vertices, openings) : [],
          color: nextColor(p),
        })
      })
      return id
    },

    renameRoom: (id, name) =>
      commit((p) => {
        const r = p.rooms.find((r) => r.id === id)
        if (r) r.name = name
      }),

    setRoomColor: (id, color) =>
      commit((p) => {
        const r = p.rooms.find((r) => r.id === id)
        if (r) r.color = color
      }),

    deleteRoom: (id) => {
      commit((p) => {
        p.rooms = p.rooms.filter((r) => r.id !== id)
      })
      set({ selection: emptySelection })
    },

    beginHistory: () =>
      set((s) => ({ past: [...s.past, clone(s.plan)].slice(-100), future: [] })),

    moveRoomLive: (id, delta) =>
      mutateSilent((p) => {
        const r = p.rooms.find((r) => r.id === id)
        if (r) r.vertices = r.vertices.map((v) => ({ x: v.x + delta.x, y: v.y + delta.y }))
      }),

    moveVertexLive: (roomId, index, point) =>
      mutateSilent((p) => {
        const r = p.rooms.find((r) => r.id === roomId)
        if (r && r.vertices[index]) r.vertices[index] = { ...point }
      }),

    addOpening: (roomId, wallIndex, offset, width, type) => {
      let openingId = ''
      commit((p) => {
        const r = p.rooms.find((r) => r.id === roomId)
        if (!r) return
        openingId = uid('op_')
        r.openings.push({
          id: openingId,
          type,
          wallIndex,
          offset,
          width,
          hinge: 'start',
          swing: 'in',
        })
      })
      set({ selection: { roomId, openingId, vertexIndex: null }, tool: 'select' })
    },

    updateOpening: (roomId, openingId, patch) =>
      commit((p) => {
        const r = p.rooms.find((r) => r.id === roomId)
        const o = r?.openings.find((o) => o.id === openingId)
        if (o) Object.assign(o, patch)
      }),

    deleteOpening: (roomId, openingId) => {
      commit((p) => {
        const r = p.rooms.find((r) => r.id === roomId)
        if (r) r.openings = r.openings.filter((o) => o.id !== openingId)
      })
      set((s) => ({ selection: { ...s.selection, openingId: null } }))
    },

    startDraft: (start) =>
      set({ draft: { vertices: [{ ...start }], openings: [] }, pending: null }),

    addDraftVertex: (point) =>
      set((s) =>
        s.draft
          ? { draft: { ...s.draft, vertices: [...s.draft.vertices, { ...point }] } }
          : {},
      ),

    setPending: (pending) => set({ pending }),

    commitSegment: (length, bearingDeg) =>
      set((s) => {
        if (!s.draft || s.draft.vertices.length === 0) return {}
        const last = s.draft.vertices[s.draft.vertices.length - 1]
        const next = add(last, bearingToVector(bearingDeg, length))
        return { draft: { ...s.draft, vertices: [...s.draft.vertices, next] }, pending: null }
      }),

    undoSegment: () =>
      set((s) => {
        if (!s.draft || s.draft.vertices.length <= 1) return {}
        const vertices = s.draft.vertices.slice(0, -1)
        // Drop any openings that lived on the removed wall.
        const openings = s.draft.openings.filter((o) => o.wallIndex < vertices.length - 1)
        return { draft: { vertices, openings } }
      }),

    closeDraft: () => {
      const s = get()
      if (s.draft && s.draft.vertices.length >= 3) {
        const id = s.addRoom(s.draft.vertices, undefined, s.draft.openings)
        set({
          draft: null,
          pending: null,
          tool: 'select',
          selection: { roomId: id, openingId: null, vertexIndex: null },
        })
      } else {
        set({ draft: null, pending: null })
      }
    },

    // Close a 2-wall (L-shaped) draft into a rectangle by inferring the 4th
    // corner: D = A + (C - B), where A is the start, B the elbow, C the end.
    completeRectangle: () => {
      const s = get()
      if (!s.draft || s.draft.vertices.length !== 3) return
      const [a, b, c] = s.draft.vertices
      const d = { x: a.x + c.x - b.x, y: a.y + c.y - b.y }
      const id = s.addRoom([a, b, c, d], undefined, s.draft.openings)
      set({
        draft: null,
        pending: null,
        tool: 'select',
        selection: { roomId: id, openingId: null, vertexIndex: null },
      })
    },

    cancelDraft: () => set({ draft: null, pending: null }),

    addDraftOpening: (wallIndex, type) =>
      set((s) => {
        if (!s.draft || wallIndex >= s.draft.vertices.length - 1) return {}
        const a = s.draft.vertices[wallIndex]
        const b = s.draft.vertices[wallIndex + 1]
        const wl = distance(a, b)
        const width = Math.min(DEFAULT_OPENING_WIDTH[type], wl)
        const offset = Math.max(0, (wl - width) / 2)
        return {
          draft: {
            ...s.draft,
            openings: [...s.draft.openings, { id: uid('dop_'), type, wallIndex, offset, width }],
          },
        }
      }),

    updateDraftOpening: (id, patch) =>
      set((s) => {
        if (!s.draft) return {}
        const verts = s.draft.vertices
        return {
          draft: {
            ...s.draft,
            openings: s.draft.openings.map((o) => {
              if (o.id !== id) return o
              const a = verts[o.wallIndex]
              const b = verts[o.wallIndex + 1]
              const wl = a && b ? distance(a, b) : o.width
              const width = Math.max(0.05, Math.min(patch.width ?? o.width, wl))
              const offset = Math.max(0, Math.min(wl - width, patch.offset ?? o.offset))
              return { ...o, width, offset }
            }),
          },
        }
      }),

    removeDraftOpening: (id) =>
      set((s) =>
        s.draft
          ? { draft: { ...s.draft, openings: s.draft.openings.filter((o) => o.id !== id) } }
          : {},
      ),

    setMeasureAnchor: (anchor) =>
      set((s) => ({ measure: { ...s.measure, anchor: anchor ? { ...anchor } : null } })),

    setMeasureDir: (dirDeg) =>
      set((s) => ({ measure: { ...s.measure, dirDeg: ((dirDeg % 360) + 360) % 360 } })),

    addMeasurement: (dist) => {
      const { measure } = get()
      if (!measure.anchor || !(dist > 0)) return
      const at = add(measure.anchor, bearingToVector(measure.dirDeg, dist))
      commit((p) => {
        p.marks.push({ id: uid('mk_'), at, dist })
        // Square off guides through the mark AND through the anchor itself
        // (the anchor's cross line marks where the run of measurements began).
        for (const g of [
          ...guidesForMark(at, measure.dirDeg, () => uid('gd_')),
          ...guidesForMark(measure.anchor!, measure.dirDeg, () => uid('gd_')),
        ]) {
          if (!guideExists(p.guides, g)) p.guides.push(g)
        }
      })
    },

    deleteGuide: (id) =>
      commit((p) => {
        p.guides = p.guides.filter((g) => g.id !== id)
      }),

    clearGuides: () => {
      commit((p) => {
        p.guides = []
        p.marks = []
      })
      set((s) => ({ measure: { ...s.measure, anchor: null } }))
    },

    undo: () =>
      set((s) => {
        if (!s.past.length) return {}
        const prev = s.past[s.past.length - 1]
        persist(prev)
        return {
          plan: prev,
          past: s.past.slice(0, -1),
          future: [s.plan, ...s.future].slice(0, 100),
        }
      }),

    redo: () =>
      set((s) => {
        if (!s.future.length) return {}
        const next = s.future[0]
        persist(next)
        return {
          plan: next,
          future: s.future.slice(1),
          past: [...s.past, s.plan].slice(-100),
        }
      }),
  }
})
