import { useEffect, useState } from 'react'
import { usePlan } from '../store/planStore'
import type { Opening, OpeningType, Room } from '../types'
import { distance, polygonArea, polygonPerimeter } from '../lib/geometry'
import { entryUnitLabel, formatArea, formatLength, parseLength } from '../lib/units'
import { LengthField } from './LengthField'
import { OpeningPositionEditor } from './OpeningPositionEditor'
import { WallWalker } from './WallWalker'

const PALETTE = [
  '#dbeafe', '#dcfce7', '#fef9c3', '#fae8ff', '#ffe4e6',
  '#e0e7ff', '#ccfbf1', '#fee2e2', '#ecfccb', '#e2e8f0',
]

export const OPENING_LABEL: Record<OpeningType, string> = {
  door: 'Door',
  window: 'Window',
  hollow: 'Opening',
}
const OPENING_ICON: Record<OpeningType, string> = {
  door: '🚪',
  window: '🪟',
  hollow: '⬚',
}

function wallLength(room: Room, wallIndex: number): number {
  const a = room.vertices[wallIndex]
  const b = room.vertices[(wallIndex + 1) % room.vertices.length]
  return a && b ? distance(a, b) : 0
}

function MeasurePanel() {
  const measure = usePlan((s) => s.measure)
  const plan = usePlan((s) => s.plan)
  const unit = usePlan((s) => s.plan.unit)
  const setMeasureAnchor = usePlan((s) => s.setMeasureAnchor)
  const setMeasureDir = usePlan((s) => s.setMeasureDir)
  const addMeasurement = usePlan((s) => s.addMeasurement)
  const clearGuides = usePlan((s) => s.clearGuides)
  const [distStr, setDistStr] = useState('')
  const meters = parseLength(distStr, unit)
  const valid = meters !== null && meters > 0

  const addMark = () => {
    if (!valid) return
    addMeasurement(meters as number)
    setDistStr('')
  }

  if (!measure.anchor) {
    return (
      <div className="panel">
        <p className="panel-help">
          Hook your tape at an anchor, measure along a wall, and every distance you enter squares
          off guidelines. Trace the room over the crossings afterwards.
        </p>
        <button className="btn btn-primary block" onClick={() => setMeasureAnchor({ x: 0, y: 0 })}>
          Anchor at the origin (0, 0)
        </button>
        <p className="panel-help muted">…or click the canvas to place the anchor anywhere.</p>
      </div>
    )
  }

  return (
    <div className="panel">
      <div className="field">
        <label>Measuring direction</label>
        <div className="row">
          {(
            [
              ['→ E', 90],
              ['↑ N', 0],
              ['← W', 270],
              ['↓ S', 180],
            ] as Array<[string, number]>
          ).map(([label, deg]) => (
            <button
              key={deg}
              className={`btn ${measure.dirDeg === deg ? 'btn-primary' : ''}`}
              style={{ flex: 1 }}
              onClick={() => setMeasureDir(deg)}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="bearing-row">
          <input
            type="number"
            value={Math.round(measure.dirDeg)}
            onChange={(e) => {
              const n = Number(e.target.value)
              if (!Number.isNaN(n)) setMeasureDir(n)
            }}
          />
          <span className="bearing-unit">° from North</span>
        </div>
      </div>
      <div className="field">
        <label>Distance from anchor</label>
        <input
          autoFocus
          value={distStr}
          placeholder={`e.g. 2.4 (${entryUnitLabel(unit)})`}
          onChange={(e) => setDistStr(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') addMark()
          }}
        />
      </div>
      <button className="btn btn-primary block" disabled={!valid} onClick={addMark}>
        Drop mark ↵
      </button>
      <p className="panel-help muted">
        {plan.guides.length} guide{plan.guides.length === 1 ? '' : 's'} so far. Click the canvas to
        move the anchor.
      </p>
      <button
        className="btn btn-danger block"
        onClick={() => {
          if (plan.guides.length === 0 || confirm('Clear all guides and marks?')) clearGuides()
        }}
      >
        Clear guides
      </button>
    </div>
  )
}

function RectPanel() {
  const rectSize = usePlan((s) => s.rectSize)
  const setRectSize = usePlan((s) => s.setRectSize)
  const unit = usePlan((s) => s.plan.unit)
  return (
    <div className="panel">
      <p className="panel-help">
        Enter the room’s outside dimensions, then click on the canvas to drop it. Reposition or
        resize it afterwards with the Select tool.
      </p>
      <div className="row">
        <LengthField
          label={`Width (${entryUnitLabel(unit)})`}
          meters={rectSize.width}
          onCommit={(m) => setRectSize(m, rectSize.height)}
        />
        <LengthField
          label={`Length (${entryUnitLabel(unit)})`}
          meters={rectSize.height}
          onCommit={(m) => setRectSize(rectSize.width, m)}
        />
      </div>
    </div>
  )
}

export function OpeningEditor({ room, opening }: { room: Room; opening: Opening }) {
  const update = usePlan((s) => s.updateOpening)
  const remove = usePlan((s) => s.deleteOpening)
  const unit = usePlan((s) => s.plan.unit)
  const wl = wallLength(room, opening.wallIndex)

  return (
    <div className="opening-editor">
      <div className="opening-editor-head">
        <strong>{OPENING_LABEL[opening.type]}</strong>
        <span className="muted">on wall #{opening.wallIndex + 1} ({formatLength(wl, unit)})</span>
      </div>

      <OpeningPositionEditor
        width={opening.width}
        offset={opening.offset}
        wallLength={wl}
        onChange={(patch) => update(room.id, opening.id, patch)}
      />

      {opening.type === 'door' && (
        <div className="row">
          <div className="field">
            <label>Hinge</label>
            <select
              value={opening.hinge}
              onChange={(e) => update(room.id, opening.id, { hinge: e.target.value as 'start' | 'end' })}
            >
              <option value="start">Start</option>
              <option value="end">End</option>
            </select>
          </div>
          <div className="field">
            <label>Swing</label>
            <select
              value={opening.swing}
              onChange={(e) => update(room.id, opening.id, { swing: e.target.value as 'in' | 'out' })}
            >
              <option value="in">Inward</option>
              <option value="out">Outward</option>
            </select>
          </div>
        </div>
      )}

      <button className="btn btn-danger block" onClick={() => remove(room.id, opening.id)}>
        Remove {OPENING_LABEL[opening.type].toLowerCase()}
      </button>
    </div>
  )
}

export function RoomPanel({ room }: { room: Room }) {
  const rename = usePlan((s) => s.renameRoom)
  const setColor = usePlan((s) => s.setRoomColor)
  const deleteRoom = usePlan((s) => s.deleteRoom)
  const select = usePlan((s) => s.select)
  const selection = usePlan((s) => s.selection)
  const unit = usePlan((s) => s.plan.unit)

  const area = polygonArea(room.vertices)
  const perimeter = polygonPerimeter(room.vertices)
  const selectedOpening = room.openings.find((o) => o.id === selection.openingId) || null

  return (
    <div className="panel">
      <div className="field">
        <label>Room name</label>
        <input value={room.name} onChange={(e) => rename(room.id, e.target.value)} />
      </div>

      <div className="stat-grid">
        <div>
          <span className="stat-label">Area</span>
          <span className="stat-value">{formatArea(area, unit)}</span>
        </div>
        <div>
          <span className="stat-label">Perimeter</span>
          <span className="stat-value">{formatLength(perimeter, unit)}</span>
        </div>
        <div>
          <span className="stat-label">Walls</span>
          <span className="stat-value">{room.vertices.length}</span>
        </div>
        <div>
          <span className="stat-label">Openings</span>
          <span className="stat-value">{room.openings.length}</span>
        </div>
      </div>

      <div className="field">
        <label>Colour</label>
        <div className="swatches">
          {PALETTE.map((c) => (
            <button
              key={c}
              className={`swatch ${room.color === c ? 'active' : ''}`}
              style={{ background: c }}
              onClick={() => setColor(room.id, c)}
            />
          ))}
        </div>
      </div>

      <div className="field">
        <label>Openings</label>
        {room.openings.length === 0 && (
          <p className="panel-help muted">
            None yet. Use the Door, Window or Hollow tool, then click a wall.
          </p>
        )}
        <ul className="opening-list">
          {room.openings.map((o) => (
            <li
              key={o.id}
              className={o.id === selection.openingId ? 'active' : ''}
              onClick={() => select({ openingId: o.id, vertexIndex: null })}
            >
              <span>{OPENING_ICON[o.type]} {OPENING_LABEL[o.type]}</span>
              <span className="muted">
                wall #{o.wallIndex + 1} · {formatLength(o.width, unit)}
              </span>
            </li>
          ))}
        </ul>
      </div>

      {selectedOpening && <OpeningEditor room={room} opening={selectedOpening} />}

      <button className="btn btn-danger block" onClick={() => deleteRoom(room.id)}>
        Delete room
      </button>
    </div>
  )
}

export function Sidebar() {
  const tool = usePlan((s) => s.tool)
  const plan = usePlan((s) => s.plan)
  const selection = usePlan((s) => s.selection)
  const select = usePlan((s) => s.select)
  const unit = usePlan((s) => s.plan.unit)

  const selectedRoom = plan.rooms.find((r) => r.id === selection.roomId) || null

  // Bottom-sheet state (mobile only; ignored by the desktop side-panel layout).
  // Re-open the sheet whenever the active tool or selection changes.
  const [sheetOpen, setSheetOpen] = useState(true)
  useEffect(() => {
    setSheetOpen(true)
  }, [tool, selection.roomId, selection.openingId])

  const sheetTitle =
    tool === 'rect'
      ? 'Rectangular room'
      : tool === 'walls'
        ? 'Walk the walls'
        : tool === 'measure'
          ? 'Measure'
          : tool === 'trace'
            ? 'Trace a room'
            : tool === 'door'
              ? 'Add doors'
              : tool === 'window'
                ? 'Add windows'
                : tool === 'hollow'
                  ? 'Add openings'
                  : selectedRoom
                    ? selectedRoom.name
                    : 'Properties'

  return (
    <aside className={`sidebar ${sheetOpen ? 'sheet-open' : 'sheet-collapsed'}`}>
      <button
        className="sheet-handle"
        onClick={() => setSheetOpen((o) => !o)}
        aria-expanded={sheetOpen}
      >
        <span className="sheet-grip" />
        <span className="sheet-title">{sheetTitle}</span>
        <span className="sheet-chevron">{sheetOpen ? '▾' : '▴'}</span>
      </button>
      <div className="sheet-body">
      {tool === 'rect' && (
        <section>
          <h2>Rectangular room</h2>
          <RectPanel />
        </section>
      )}

      {tool === 'walls' && (
        <section>
          <h2>Walk the walls</h2>
          <WallWalker />
        </section>
      )}

      {tool === 'measure' && (
        <section>
          <h2>Measure</h2>
          <MeasurePanel />
        </section>
      )}

      {tool === 'trace' && (
        <section>
          <h2>Trace a room</h2>
          <p className="panel-help">
            Click the guide crossings to trace the room corner by corner — points snap hard onto
            guides, marks and existing corners. Click the start point (or press the walls panel's
            close) to finish.
          </p>
        </section>
      )}

      {(tool === 'door' || tool === 'window' || tool === 'hollow') && (
        <section>
          <h2>{tool === 'door' ? 'Add doors' : tool === 'window' ? 'Add windows' : 'Add openings'}</h2>
          <p className="panel-help">
            {tool === 'hollow'
              ? 'Click on any wall to drop a hollow opening — a plain gap with no door or window. Select it afterwards to set its exact width and position.'
              : `Click on any wall to drop a ${tool}. It snaps onto the wall; select it afterwards to set the exact width${tool === 'door' ? ', hinge and swing' : ' and position'}.`}
          </p>
        </section>
      )}

      {tool === 'select' && (
        <section>
          <h2>{selectedRoom ? 'Room' : 'Properties'}</h2>
          {selectedRoom ? (
            <RoomPanel room={selectedRoom} />
          ) : (
            <p className="panel-help">
              Nothing selected. Click a room on the canvas to edit it, or pick a tool above to add
              rooms, doors and windows.
            </p>
          )}
        </section>
      )}

      <section className="rooms-section">
        <h2>Rooms ({plan.rooms.length})</h2>
        {plan.rooms.length === 0 && (
          <p className="panel-help muted">No rooms yet. Start with the Rectangle or Walls tool.</p>
        )}
        <ul className="room-list">
          {plan.rooms.map((r) => (
            <li
              key={r.id}
              className={r.id === selection.roomId ? 'active' : ''}
              onClick={() => {
                usePlan.getState().setTool('select')
                select({ roomId: r.id, openingId: null, vertexIndex: null })
              }}
            >
              <span className="room-dot" style={{ background: r.color }} />
              <span className="room-list-name">{r.name}</span>
              <span className="muted">{formatArea(polygonArea(r.vertices), unit)}</span>
            </li>
          ))}
        </ul>
      </section>
      </div>
    </aside>
  )
}
