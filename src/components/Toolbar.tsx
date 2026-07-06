import { useRef, useState, type RefObject } from 'react'
import { usePlan } from '../store/planStore'
import type { Tool } from '../types'
import { downloadJson, exportPng, parsePlanFile } from '../lib/io'

const TOOLS: Array<{ id: Tool; label: string; icon: string; hint: string }> = [
  { id: 'select', label: 'Select', icon: '⬚', hint: 'Select & edit (V)' },
  { id: 'measure', label: 'Measure', icon: '⌖', hint: 'Drop measurement guides (M)' },
  { id: 'trace', label: 'Trace', icon: '✏️', hint: 'Trace a room over the guides (T)' },
  { id: 'rect', label: 'Rectangle', icon: '▭', hint: 'Add a rectangular room (R)' },
  { id: 'walls', label: 'Walls', icon: '📐', hint: 'Walk the walls (W)' },
  { id: 'door', label: 'Door', icon: '🚪', hint: 'Add a door (D)' },
  { id: 'window', label: 'Window', icon: '🪟', hint: 'Add a window (N)' },
  { id: 'hollow', label: 'Hollow', icon: '⬚', hint: 'Add a hollow opening / gap (H)' },
]

export function Toolbar({ svgRef }: { svgRef: RefObject<SVGSVGElement> }) {
  const plan = usePlan((s) => s.plan)
  const tool = usePlan((s) => s.tool)
  const setTool = usePlan((s) => s.setTool)
  const renamePlan = usePlan((s) => s.renamePlan)
  const newPlan = usePlan((s) => s.newPlan)
  const setUnit = usePlan((s) => s.setUnit)
  const loadPlan = usePlan((s) => s.loadPlan)
  const undo = usePlan((s) => s.undo)
  const redo = usePlan((s) => s.redo)
  const canUndo = usePlan((s) => s.past.length > 0)
  const canRedo = usePlan((s) => s.future.length > 0)

  const fileInput = useRef<HTMLInputElement>(null)
  const [menuOpen, setMenuOpen] = useState(false)

  const onImport = async (file: File) => {
    try {
      const text = await file.text()
      loadPlan(parsePlanFile(text))
    } catch (err) {
      alert(`Could not open that file.\n${(err as Error).message}`)
    }
  }

  const onExportPng = async () => {
    if (svgRef.current) {
      try {
        await exportPng(svgRef.current, plan.name)
      } catch (err) {
        alert((err as Error).message)
      }
    }
  }

  return (
    <header className="toolbar">
      <div className="toolbar-left">
        <div className="brand">
          <span className="brand-mark">▤</span>
          <span className="brand-name">Floorplan&nbsp;Mapper</span>
        </div>
        <input
          className="plan-name"
          value={plan.name}
          onChange={(e) => renamePlan(e.target.value)}
          aria-label="Plan name"
        />
      </div>

      <div className="toolbar-tools">
        {TOOLS.map((t) => (
          <button
            key={t.id}
            className={`tool-btn ${tool === t.id ? 'active' : ''}`}
            onClick={() => setTool(t.id)}
            title={t.hint}
          >
            <span className="tool-icon">{t.icon}</span>
            <span className="tool-label">{t.label}</span>
          </button>
        ))}
      </div>

      <button
        className="menu-btn"
        aria-label="Menu"
        aria-expanded={menuOpen}
        onClick={() => setMenuOpen((o) => !o)}
      >
        ☰
      </button>
      {menuOpen && <div className="menu-backdrop" onClick={() => setMenuOpen(false)} />}

      <div className={`toolbar-actions ${menuOpen ? 'open' : ''}`} onClick={() => setMenuOpen(false)}>
        <div className="btn-group">
          <button className="icon-btn" onClick={undo} disabled={!canUndo} title="Undo (Ctrl+Z)">
            ↶ Undo
          </button>
          <button className="icon-btn" onClick={redo} disabled={!canRedo} title="Redo (Ctrl+Shift+Z)">
            Redo ↷
          </button>
        </div>

        <div className="unit-toggle" role="group" aria-label="Units">
          <button
            className={plan.unit === 'metric' ? 'active' : ''}
            onClick={() => setUnit('metric')}
          >
            m
          </button>
          <button
            className={plan.unit === 'imperial' ? 'active' : ''}
            onClick={() => setUnit('imperial')}
          >
            ft
          </button>
        </div>

        <div className="btn-group">
          <button
            className="icon-btn"
            onClick={() => {
              if (plan.rooms.length === 0 || confirm('Start a new floor plan? This clears the current one.')) {
                newPlan()
              }
            }}
          >
            New
          </button>
          <button className="icon-btn" onClick={() => fileInput.current?.click()}>
            Open
          </button>
          <button className="icon-btn" onClick={() => downloadJson(plan)}>
            Save JSON
          </button>
          <button className="icon-btn" onClick={onExportPng}>
            Export PNG
          </button>
        </div>

        <input
          ref={fileInput}
          type="file"
          accept="application/json,.json"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0]
            if (f) onImport(f)
            e.target.value = ''
          }}
        />
      </div>
    </header>
  )
}
