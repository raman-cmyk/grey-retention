import { z } from 'zod'
import { cloneBoxSchema, type CloneBox } from './clone-quality'
const hex = z.string().regex(/^#[a-fA-F0-9]{6}$/),
  id = z.string().min(1).max(150),
  https = z.url().refine((s) => {
    const u = new URL(s)
    return u.protocol === 'https:' && !u.username && !u.password
  })
export const hybridTextSchema = z.strictObject({
  id,
  box: cloneBoxSchema,
  background: hex,
  link: https.nullable(),
  runs: z
    .array(
      z.strictObject({
        text: z.string().min(1).max(5000),
        family: z.string().min(1).max(100),
        size: z.number().positive().max(200),
        weight: z.int().min(100).max(900),
        italic: z.boolean(),
        decoration: z.enum(['none', 'line-through']).optional(),
        colour: hex,
        lineHeight: z.number().positive().max(400),
        letterSpacing: z.number().min(-10).max(50)
      })
    )
    .min(1)
    .max(100),
  align: z.enum(['left', 'center', 'right', 'justify'])
})
export type HybridText = z.infer<typeof hybridTextSchema>
export type HybridCell = {
  box: CloneBox
  row: number
  column: number
  rowSpan: number
  colSpan: number
  text: HybridText | null
  link: string | null
  alt: string
  sliceKey: string | null
  background?: string | null
}
const rounded = (n: number) => Math.round(n * 100) / 100
const axis = (
  size: number,
  items: CloneBox[],
  position: 'x' | 'y',
  length: 'width' | 'height'
) =>
  [
    ...new Set([
      0,
      size,
      ...items.flatMap((b) => [
        rounded(b[position]),
        rounded(b[position] + b[length])
      ])
    ])
  ].sort((a, b) => a - b)
/** Rectangular table cells cover the native canvas once. Live text occupies spans; remaining cells are real native slices. */
export function hybridCloneGrid(
  width: number,
  height: number,
  texts: HybridText[],
  links: { id: string; box: CloneBox; url: string; alt: string }[]
) {
  z.int().positive().max(2000).parse(width)
  z.number().positive().max(4000).parse(height)
  const live = z.array(hybridTextSchema).max(200).parse(texts),
    rects = [...live, ...links].map((x) => x.box)
  for (const link of links) https.parse(link.url)
  for (const b of rects)
    if (
      b.x < 0 ||
      b.y < 0 ||
      b.x + b.width > width + 0.01 ||
      b.y + b.height > height + 0.01
    )
      throw Error('clone_hybrid_item_outside_section')
  const xs = axis(width, rects, 'x', 'width'),
    ys = axis(height, rects, 'y', 'height'),
    rows = ys.length - 1,
    cols = xs.length - 1
  if (rows * cols > 40000) throw Error('clone_hybrid_grid_limit')
  const occupied = Array.from({ length: rows }, () =>
      Array<boolean>(cols).fill(false)
    ),
    cells: HybridCell[] = []
  const add = (
    row: number,
    column: number,
    rowSpan: number,
    colSpan: number,
    text: HybridText | null,
    link: string | null,
    alt: string
  ) => {
    const box = {
      x: xs[column],
      y: ys[row],
      width: rounded(xs[column + colSpan] - xs[column]),
      height: rounded(ys[row + rowSpan] - ys[row])
    }
    for (let y = row; y < row + rowSpan; y++)
      for (let x = column; x < column + colSpan; x++) {
        if (occupied[y][x]) throw Error('clone_hybrid_live_text_overlap')
        occupied[y][x] = true
      }
    cells.push({
      box,
      row,
      column,
      rowSpan,
      colSpan,
      text,
      link,
      alt,
      sliceKey: text ? null : 'slice-' + row + '-' + column
    })
  }
  for (const text of live) {
    const row = ys.indexOf(rounded(text.box.y)),
      column = xs.indexOf(rounded(text.box.x)),
      bottom = ys.indexOf(rounded(text.box.y + text.box.height)),
      right = xs.indexOf(rounded(text.box.x + text.box.width))
    add(
      row,
      column,
      bottom - row,
      right - column,
      text,
      text.link,
      text.runs.map((r) => r.text).join('')
    )
  }
  const owners = Array.from({ length: rows }, (_, y) =>
    Array.from({ length: cols }, (_, x) => {
      const cx = (xs[x] + xs[x + 1]) / 2,
        cy = (ys[y] + ys[y + 1]) / 2
      return (
        links.findLast(
          (l) =>
            cx >= l.box.x &&
            cx <= l.box.x + l.box.width &&
            cy >= l.box.y &&
            cy <= l.box.y + l.box.height
        ) ?? null
      )
    })
  )
  for (let y = 0; y < rows; y++)
    for (let x = 0; x < cols; x++)
      if (!occupied[y][x]) {
        const owner = owners[y][x]
        let right = x + 1,
          bottom = y + 1
        while (
          right < cols &&
          !occupied[y][right] &&
          owners[y][right]?.id === owner?.id
        )
          right++
        while (
          bottom < rows &&
          Array.from({ length: right - x }, (_, i) => x + i).every(
            (c) => !occupied[bottom][c] && owners[bottom][c]?.id === owner?.id
          )
        )
          bottom++
        add(
          y,
          x,
          bottom - y,
          right - x,
          null,
          owner?.url ?? null,
          owner?.alt ?? ''
        )
      }
  if (cells.length > 500) throw Error('clone_hybrid_slice_limit')
  return {
    width,
    height,
    xs,
    ys,
    cells: cells.sort((a, b) => a.row - b.row || a.column - b.column)
  }
}
const escape = (s: string) =>
  s.replace(
    /[&<>"']/g,
    (c) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[
        c
      ]!
  )
export function hybridGridHtml(
  grid: ReturnType<typeof hybridCloneGrid>,
  slices: Record<string, string>
) {
  const css = (r: HybridText['runs'][number]) =>
    `font-family:${escape("'" + r.family.replaceAll('\\', '\\\\').replaceAll("'", "\\'") + "'")},Arial,sans-serif;font-size:${r.size}px;font-weight:${r.weight};font-style:${r.italic ? 'italic' : 'normal'};text-decoration:${r.decoration ?? 'none'};color:${r.colour};line-height:${r.lineHeight}px;letter-spacing:${r.letterSpacing}px`
  const rowHtml = grid.ys
    .slice(0, -1)
    .map((y, row) => {
      const cells = grid.cells
        .filter((c) => c.row === row)
        .map((c) => {
          let content: string
          if (c.text) {
            const text = c.text
            content = `<div data-gros-live="${escape(text.id)}" style="margin:0;width:${c.box.width}px;height:${c.box.height}px;text-align:${text.align};white-space:pre-wrap;${css(text.runs[0])}">${text.runs.map((r) => `<span style="${css(r)}">${escape(r.text).replaceAll('\n', '<br>')}</span>`).join('')}</div>`
          } else if (c.background) {
            content = ''
          } else {
            const url = slices[c.sliceKey!]
            if (!url) throw Error('clone_hybrid_native_slice_missing')
            https.parse(url)
            content = `<img src="${escape(url)}" width="${c.box.width}" height="${c.box.height}" alt="${escape(c.alt)}" style="display:block;border:0;width:${c.box.width}px;height:${c.box.height}px">`
          }
          if (c.link)
            content = `<a href="${escape(c.link)}" aria-label="${escape(c.alt)}" style="text-decoration:none;color:inherit;display:block;width:${c.box.width}px;height:${c.box.height}px">${content}</a>`
          return `<td${c.rowSpan > 1 ? ` rowspan="${c.rowSpan}"` : ''}${c.colSpan > 1 ? ` colspan="${c.colSpan}"` : ''} width="${c.box.width}" height="${c.box.height}"${c.text || c.background ? ` bgcolor="${c.text?.background ?? c.background}"` : ''} valign="top" style="padding:0;border:0;font-size:0;line-height:0">${content}</td>`
        })
        .join('')
      return `<tr style="height:${rounded(grid.ys[row + 1] - y)}px">${cells}</tr>`
    })
    .join('')
  return `<table role="presentation" width="${grid.width}" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;table-layout:fixed;width:${grid.width}px"><colgroup>${grid.xs
    .slice(0, -1)
    .map((x, i) => `<col style="width:${rounded(grid.xs[i + 1] - x)}px">`)
    .join('')}</colgroup>${rowHtml}</table>`
}
