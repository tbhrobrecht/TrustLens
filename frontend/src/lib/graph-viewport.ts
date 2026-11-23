export type GraphCamera = { x: number; y: number; scale: number }
export type GraphRect = { x: number; y: number; width: number; height: number }
export type ViewSize = { width: number; height: number }
export const clampZoom = (value: number) => Math.max(.001, Math.min(2, value))

export function zoomAt(camera: GraphCamera, scale: number, anchor: { x: number; y: number }): GraphCamera {
  const next = clampZoom(scale), ratio = next / camera.scale
  return { scale: next, x: anchor.x - (anchor.x - camera.x) * ratio, y: anchor.y - (anchor.y - camera.y) * ratio }
}

export function fitGraph(rect: GraphRect, size: ViewSize, maximum = 1.3): GraphCamera {
  const scale = clampZoom(Math.min(maximum, Math.max(1, size.width - 48) / Math.max(1, rect.width), Math.max(1, size.height - 48) / Math.max(1, rect.height)))
  return { scale, x: (size.width - rect.width * scale) / 2 - rect.x * scale, y: (size.height - rect.height * scale) / 2 - rect.y * scale }
}

export function revealGraphRect(camera: GraphCamera, rect: GraphRect, size: ViewSize): GraphCamera {
  if (rect.width * camera.scale > size.width - 48 || rect.height * camera.scale > size.height - 48) return fitGraph(rect, size, camera.scale)
  const left = rect.x * camera.scale + camera.x, top = rect.y * camera.scale + camera.y
  const dx = left < 24 ? 24 - left : left + rect.width * camera.scale > size.width - 24 ? size.width - 24 - left - rect.width * camera.scale : 0
  const dy = top < 24 ? 24 - top : top + rect.height * camera.scale > size.height - 24 ? size.height - 24 - top - rect.height * camera.scale : 0
  return dx || dy ? { ...camera, x: camera.x + dx, y: camera.y + dy } : camera
}
