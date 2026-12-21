import 'server-only'
import { z } from 'zod'
import { readBounded } from '@/lib/providers/bounded-read'
import { cleanText } from '@/features/competitors/email-import/parse'
import { figmaFrameSchema, type FigmaTarget } from './contracts'

export type FigmaFrame = z.infer<typeof figmaFrameSchema>
export type FigmaReader = {
  discover(
    target: FigmaTarget
  ): Promise<{ title: string; frames: FigmaFrame[] }>
  render(file: string, nodes: string[]): Promise<Record<string, string | null>>
}

export class FigmaImportError extends Error {
  constructor(
    readonly code: string,
    readonly seconds?: number
  ) {
    super(code)
  }
}

type Node = {
  id: string
  type: string
  name: string
  visible?: boolean
  absoluteBoundingBox?: {
    width: number
    height: number
    x?: number
    y?: number
  } | null
  children?: Node[]
}
const nodeSchema: z.ZodType<Node> = z.lazy(() =>
  z.object({
    id: z.string(),
    type: z.string(),
    name: z.string(),
    visible: z.boolean().optional(),
    absoluteBoundingBox: z
      .object({
        width: z.number(),
        height: z.number(),
        x: z.number().optional(),
        y: z.number().optional()
      })
      .nullish(),
    children: z.array(nodeSchema).optional()
  })
)

const visualTypes = new Set(['FRAME', 'COMPONENT', 'INSTANCE', 'GROUP'])
function isEmailSized(node: Node) {
  const size = node.absoluteBoundingBox
  return (
    node.visible !== false &&
    visualTypes.has(node.type) &&
    size &&
    size.width >= 240 &&
    size.width <= 2500 &&
    size.height >= 240 &&
    size.height >= size.width * 0.85
  )
}

function isDesignGroup(node: Node) {
  const candidates = (node.children ?? []).filter(isEmailSized)
  if (candidates.length < 2) return false
  if (node.type === 'GROUP') return true
  // Many libraries wrap a row of independent layouts in one large frame.
  // Within a single email most content frames stack at the same horizontal position.
  const edges = candidates
    .flatMap(({ absoluteBoundingBox: box }) =>
      box?.x === undefined ? [] : [{ left: box.x, right: box.x + box.width }]
    )
    .sort((left, right) => left.left - right.left)
  return edges.some(
    (edge, index) => index > 0 && edges[index - 1]!.right <= edge.left + 12
  )
}

export function emailFrames(root: Node, exact: boolean): FigmaFrame[] {
  const frames: FigmaFrame[] = []
  function walk(node: Node, depth: number, first: boolean) {
    if (node.visible === false || depth > 7) return
    const visual = visualTypes.has(node.type)
    if (
      visual &&
      ((first && exact) || (isEmailSized(node) && !isDesignGroup(node)))
    ) {
      const frame = figmaFrameSchema.safeParse({
        id: node.id,
        title: cleanText(node.name, 200).value || 'Figma email'
      })
      if (frame.success) frames.push(frame.data)
      return
    }
    for (const child of node.children ?? []) walk(child, depth + 1, false)
  }
  walk(root, 0, true)
  return frames
}

export const figmaConfigured = () =>
  Boolean(process.env.FIGMA_EMAIL_LIBRARY_TOKEN?.trim())

export function liveFigmaReader(fetcher: typeof fetch = fetch): FigmaReader {
  async function get(path: string, params: Record<string, string>) {
    const token = process.env.FIGMA_EMAIL_LIBRARY_TOKEN?.trim()
    if (!token) throw new FigmaImportError('figma_setup_required')
    const url = new URL(path, 'https://api.figma.com')
    url.search = new URLSearchParams(params).toString()
    const response = await fetcher(url, {
      headers: { 'X-Figma-Token': token },
      redirect: 'error',
      signal: AbortSignal.timeout(15_000)
    })
    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined)
      if (response.status === 429) {
        const delay = Number(response.headers.get('retry-after'))
        throw new FigmaImportError(
          'figma_rate_limited',
          Number.isFinite(delay) && delay > 0 ? Math.ceil(delay) : 60
        )
      }
      if ([401, 403, 404].includes(response.status))
        throw new FigmaImportError('figma_file_access')
      throw new FigmaImportError('figma_unavailable')
    }
    return JSON.parse(await readBounded(response, 32_000_000)) as unknown
  }

  return {
    async discover({ file, node }) {
      const path = `/v1/files/${file}`
      if (node) {
        const result = z
          .object({
            name: z.string(),
            nodes: z.record(
              z.string(),
              z.object({ document: nodeSchema }).nullable()
            )
          })
          .parse(await get(path + '/nodes', { ids: node, depth: '3' }))
        const root = result.nodes[node]?.document
        if (!root) throw new FigmaImportError('figma_frame_missing')
        return { title: result.name, frames: emailFrames(root, true) }
      }
      const result = z
        .object({ name: z.string(), document: nodeSchema })
        .parse(await get(path, { depth: '4' }))
      return { title: result.name, frames: emailFrames(result.document, false) }
    },
    async render(file, ids) {
      const result = z
        .object({
          images: z.record(z.string(), z.string().url().max(4000).nullable())
        })
        .parse(
          await get(`/v1/images/${file}`, {
            ids: ids.join(','),
            format: 'png',
            scale: '1',
            use_absolute_bounds: 'true'
          })
        )
      return result.images
    }
  }
}
