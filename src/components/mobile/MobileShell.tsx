import { useRef, useState, type RefObject } from 'react'
import { usePlan } from '../../store/planStore'
import type { Tool } from '../../types'
import { downloadJson, exportPng, parsePlanFile } from '../../lib/io'
import { Canvas } from '../Canvas'
import { MobileDock } from './MobileDock'

// Mobile-first shell: the canvas is the app. Chrome floats over it in small
// translucent pills; the contextual dock + tab bar sit below and stay slim.

interface Tab {
  label: string
  icon: string
  tool: Tool
  isActive: (t: Tool) => boolean
}

const TABS: Tab[] = [
  { label: 'Measure', icon: '⌖', tool: 'measure', isActive: (t) => t === 'measure' },
  {
    label: 'Trace',
    icon: '✏️',
    tool: 'trace',
    isActive: (t) => t === 'trace' || t === 'walls' || t === 'rect',
  },
  {
    label: 'Openings',
    icon: '🚪',
    tool: 'door',
    isActive: (t) => t === 'door' || t === 'window' || t === 'hollow',
  },
  { label: 'Edit', icon: '⬚', tool: 'select', isActive: (t) => t === 'select' },
]

export function MobileShell({ svgRef }: { svgRef: RefObject<SVGSVGElement> }) {
  const plan = usePlan((s) => s.plan)
  const tool = usePlan((s) => s.tool)
  const setTool = usePlan((s) => s.setTool)
  const renamePlan = usePlan((s) => s.renamePlan)
  const undo = usePlan((s) => s.undo)
  const redo = usePlan((s) => s.redo)
  const canUndo = usePlan((s) => s.past.length > 0)
  const canRedo = usePlan((s) => s.future.length > 0)
  const newPlan = usePlan((s) => s.newPlan)
  const setUnit = usePlan((s) => s.setUnit)
  const loadPlan = usePlan((s) => s.loadPlan)

  const [menuOpen, setMenuOpen] = useState(false)
  const fileInput = useRef<HTMLInputElement>(null)

  const onImport = async (file: File) => {
    try {
      loadPlan(parsePlanFile(await file.text()))
    } catch (err) {
      alert(`Could not open that file.\n${(err as Error).message}`)
    }
  }
  const onExportPng = async () => {
    if (!svgRef.current) return
    try {
      await exportPng(svgRef.current, plan.name)
    } catch (err) {
      alert((err as Error).message)
    }
  }

  return (
    <div className="m-shell">
      <div className="m-canvas-area">
        <Canvas svgRef={svgRef} variant="mobile" />

        {/* Floating chrome over the canvas */}
        <div className="m-float-top">
          <input
            className="m-title"
            value={plan.name}
            onChange={(e) => renamePlan(e.target.value)}
            aria-label="Plan name"
          />
          <div className="m-float-pill">
            <button disabled={!canUndo} onClick={undo} aria-label="Undo">
              ↶
            </button>
            <button disabled={!canRedo} onClick={redo} aria-label="Redo">
              ↷
            </button>
            <button onClick={() => setMenuOpen((o) => !o)} aria-label="Menu">
              ⋯
            </button>
          </div>
        </div>

        {menuOpen && (
          <>
            <div className="m-menu-backdrop" onClick={() => setMenuOpen(false)} />
            <div className="m-menu">
              <div className="m-menu-units">
                <button
                  className={plan.unit === 'metric' ? 'active' : ''}
                  onClick={() => setUnit('metric')}
                >
                  Metres
                </button>
                <button
                  className={plan.unit === 'imperial' ? 'active' : ''}
                  onClick={() => setUnit('imperial')}
                >
                  Feet
                </button>
              </div>
              <button
                onClick={() => {
                  if (plan.rooms.length === 0 || confirm('Start a new floor plan? This clears the current one.')) {
                    newPlan()
                  }
                  setMenuOpen(false)
                }}
              >
                New plan
              </button>
              <button onClick={() => fileInput.current?.click()}>Open file…</button>
              <button
                onClick={() => {
                  downloadJson(plan)
                  setMenuOpen(false)
                }}
              >
                Save JSON
              </button>
              <button
                onClick={() => {
                  onExportPng()
                  setMenuOpen(false)
                }}
              >
                Export PNG
              </button>
            </div>
          </>
        )}

        <input
          ref={fileInput}
          type="file"
          accept="application/json,.json"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0]
            if (f) onImport(f)
            e.target.value = ''
            setMenuOpen(false)
          }}
        />
      </div>

      <MobileDock />

      <nav className="m-tabbar">
        {TABS.map((tab) => (
          <button
            key={tab.label}
            className={`m-tab ${tab.isActive(tool) ? 'active' : ''}`}
            onClick={() => setTool(tab.tool)}
          >
            <span className="m-tab-icon">{tab.icon}</span>
            <span className="m-tab-label">{tab.label}</span>
          </button>
        ))}
      </nav>
    </div>
  )
}
