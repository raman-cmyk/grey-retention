import type { V9ProvenMap } from './run'

export type CanvasBox = { x: number; y: number; w: number; h: number }
export type RenderedNode = { id: string; box: CanvasBox; visible: boolean }

export function positionIssues(proven: V9ProvenMap, actual: RenderedNode[]) {
  const rendered = new Map<string, RenderedNode[]>()
  for (const node of actual) {
    if (node.visible)
      rendered.set(node.id, [...(rendered.get(node.id) ?? []), node])
  }
  const issues: {
    section: number
    id: string
    expected: CanvasBox
    actual?: CanvasBox
    delta?: CanvasBox
    problem: 'missing' | 'duplicate' | 'offset'
  }[] = []
  for (const [index, section] of proven.sections.entries()) {
    const top = proven.map.sections[index]!.top_px
    const walk = (nodes: typeof section.nodes) => {
      for (const node of nodes) {
        const expected = { ...node.box_px, y: top + node.box_px.y }
        const spots = rendered.get(node.id) ?? []
        const base = { section: section.ordinal, id: node.id, expected }
        if (spots.length === 0) issues.push({ ...base, problem: 'missing' })
        else if (spots.length > 1)
          issues.push({ ...base, problem: 'duplicate' })
        else {
          const actual = spots[0]!.box
          const delta = {
            x: actual.x - expected.x,
            y: actual.y - expected.y,
            w: actual.w - expected.w,
            h: actual.h - expected.h
          }
          if (Object.values(delta).some((v) => Math.abs(v) > 2))
            issues.push({ ...base, problem: 'offset', actual, delta })
        }
        walk(node.children ?? [])
      }
    }
    walk(section.nodes)
  }
  return issues
}
