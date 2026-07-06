import type { FloorPlan, FloorPlanFile } from '../types'

// --- JSON import / export --------------------------------------------------

export function downloadJson(plan: FloorPlan) {
  const file: FloorPlanFile = { app: 'floorplan-mapper', version: 1, plan }
  const blob = new Blob([JSON.stringify(file, null, 2)], { type: 'application/json' })
  triggerDownload(blob, `${safeName(plan.name)}.floorplan.json`)
}

export function parsePlanFile(text: string): FloorPlan {
  const data = JSON.parse(text)
  // Accept either a wrapped file or a bare plan object.
  const plan: FloorPlan = data?.app === 'floorplan-mapper' ? data.plan : data
  if (!plan || !Array.isArray(plan.rooms)) {
    throw new Error('This file does not look like a floor plan.')
  }
  return plan
}

// --- Raster (PNG) export ---------------------------------------------------
//
// We clone the live <svg>, strip interactive-only bits, inline a stylesheet so
// the export is self-contained, then rasterize it onto a canvas.

const EXPORT_CSS = `
  .grid-line, .grid-major, .axis, .origin { display: none; }
  .vertex-handle, .draft, .preview, .hover { display: none; }
  .opening-dim-tick, .opening-dim-line, .opening-dim-text { display: none; }
  .guides, .measure-anchor, .snap { display: none; }
  .room-fill { stroke: none; fill-opacity: 0.55; }
  /* Wall width comes from each segment's own stroke-width attribute. */
  .wall { stroke: #141414; stroke-linecap: square; stroke-linejoin: miter; fill: none; }
  .wall.selected { stroke: #141414; }
  /* Door/window line weights come from each element's own stroke-width attribute. */
  .door-arc { stroke: #141414; fill: none; }
  .door-leaf { stroke: #141414; fill: none; }
  .window-center, .window-glass { stroke: #141414; }
  .opening.selected .door-arc, .opening.selected .door-leaf,
  .opening.selected .window-center, .opening.selected .window-glass { stroke: #141414; }
  text { font-family: ui-sans-serif, system-ui, sans-serif; paint-order: stroke; stroke: #ffffff; stroke-width: 3px; }
  .dim-label { fill: #0f172a; font-size: 11px; font-weight: 600; }
  .shared-label { fill: #475569; font-size: 11px; font-weight: 600; }
  .room-name { fill: #0f172a; font-size: 13px; font-weight: 700; }
  .room-area { fill: #475569; font-size: 11px; font-weight: 500; }
`

export async function exportPng(svg: SVGSVGElement, name: string, scale = 2) {
  const width = svg.clientWidth || Number(svg.getAttribute('width')) || 1200
  const height = svg.clientHeight || Number(svg.getAttribute('height')) || 800

  const clone = svg.cloneNode(true) as SVGSVGElement
  clone.setAttribute('width', String(width))
  clone.setAttribute('height', String(height))
  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg')

  const style = document.createElementNS('http://www.w3.org/2000/svg', 'style')
  style.textContent = EXPORT_CSS
  clone.insertBefore(style, clone.firstChild)

  const bg = document.createElementNS('http://www.w3.org/2000/svg', 'rect')
  bg.setAttribute('x', '0')
  bg.setAttribute('y', '0')
  bg.setAttribute('width', String(width))
  bg.setAttribute('height', String(height))
  bg.setAttribute('fill', '#ffffff')
  clone.insertBefore(bg, style.nextSibling)

  const svgText = new XMLSerializer().serializeToString(clone)
  const svgUrl = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svgText)

  const img = new Image()
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve()
    img.onerror = () => reject(new Error('Failed to rasterize floor plan.'))
    img.src = svgUrl
  })

  const canvas = document.createElement('canvas')
  canvas.width = width * scale
  canvas.height = height * scale
  const ctx = canvas.getContext('2d')!
  ctx.scale(scale, scale)
  ctx.drawImage(img, 0, 0)

  await new Promise<void>((resolve) => {
    canvas.toBlob((blob) => {
      if (blob) triggerDownload(blob, `${safeName(name)}.png`)
      resolve()
    }, 'image/png')
  })
}

// --- helpers ---------------------------------------------------------------

function safeName(name: string): string {
  return (name || 'floorplan').replace(/[^a-z0-9-_]+/gi, '_').slice(0, 60)
}

function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
