import { useEffect, useRef } from 'react'
import { usePlan } from './store/planStore'
import { Toolbar } from './components/Toolbar'
import { Sidebar } from './components/Sidebar'
import { Canvas } from './components/Canvas'
import { MobileShell } from './components/mobile/MobileShell'
import { useIsMobile } from './hooks/useIsMobile'
import type { Tool } from './types'

const TOOL_KEYS: Record<string, Tool> = {
  v: 'select',
  m: 'measure',
  t: 'trace',
  r: 'rect',
  w: 'walls',
  d: 'door',
  n: 'window',
  h: 'hollow',
}

export default function App() {
  const svgRef = useRef<SVGSVGElement>(null)
  const isMobile = useIsMobile()

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = document.activeElement
      const typing = el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT')
      const st = usePlan.getState()

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault()
        if (e.shiftKey) st.redo()
        else st.undo()
        return
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault()
        st.redo()
        return
      }

      if (typing) return

      if (e.key === 'Escape') {
        st.cancelDraft()
        st.clearSelection()
        return
      }

      if (e.key === 'Delete' || e.key === 'Backspace') {
        if (st.selection.openingId && st.selection.roomId) {
          st.deleteOpening(st.selection.roomId, st.selection.openingId)
        } else if (st.selection.roomId) {
          st.deleteRoom(st.selection.roomId)
        }
        return
      }

      const tool = TOOL_KEYS[e.key.toLowerCase()]
      if (tool) st.setTool(tool)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  if (isMobile) {
    return <MobileShell svgRef={svgRef} />
  }

  return (
    <div className="app">
      <Toolbar svgRef={svgRef} />
      <main className="workspace">
        <Canvas svgRef={svgRef} />
        <Sidebar />
      </main>
    </div>
  )
}
