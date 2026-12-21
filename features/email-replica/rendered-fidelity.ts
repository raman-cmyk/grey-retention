/** Browser geometry checks. This is not a semantic or pixel-similarity score. */
export type RenderedElement = {
  x: number
  y: number
  width: number
  height: number
}
export type RenderedSection = RenderedElement & {
  ordinal: number
  columns: number
  headings: RenderedElement[]
  images: RenderedElement[]
  buttons: RenderedElement[]
  textLength: number
}
export type RenderedLayout = {
  width: number
  height: number
  sections?: RenderedSection[]
  overflow?: boolean
  hiddenSections?: number[]
  leadArtwork?: boolean
}

/** Self-contained: Playwright serializes this function into its safe renderer. */
export async function measureRenderedLayout(
  input:
    | number
    | {
        canvasWidth: number
        inspectArtwork: boolean
        tolerateBrokenImages?: boolean
      }
): Promise<RenderedLayout> {
  const canvasWidth = typeof input === 'number' ? input : input.canvasWidth
  await Promise.all(
    Array.from(document.images, (image) =>
      image.decode().catch(() => undefined)
    )
  )
  await document.fonts.ready
  if (
    !(typeof input === 'object' && input.tolerateBrokenImages) &&
    Array.from(document.images).some(
      (image) => !image.complete || image.naturalWidth === 0
    )
  )
    throw new Error('A reference picture failed to decode.')
  const box = (el: Element): RenderedElement => {
    const r = el.getBoundingClientRect()
    return {
      x: Math.round(r.x + window.scrollX),
      y: Math.round(r.y + window.scrollY),
      width: Math.round(r.width),
      height: Math.round(r.height)
    }
  }
  const visible = (el: Element) => {
    const r = el.getBoundingClientRect(),
      css = getComputedStyle(el)
    return (
      r.width > 3 &&
      r.height > 3 &&
      css.display !== 'none' &&
      css.visibility !== 'hidden' &&
      css.opacity !== '0'
    )
  }
  const hiddenByCss = (el: Element) => {
    let current: Element | null = el
    while (current) {
      const css = getComputedStyle(current)
      if (
        css.display === 'none' ||
        css.visibility === 'hidden' ||
        css.opacity === '0'
      )
        return true
      current = current.parentElement
    }
    return false
  }
  const groups = new Map<number, Element[]>(),
    marked = new Map<number, Element[]>()
  for (const el of document.querySelectorAll(
    '[data-gr-section], [data-replica-section]'
  )) {
    const ordinal = Number(
      el.getAttribute('data-replica-section') ??
        el.getAttribute('data-gr-section')
    )
    if (!Number.isInteger(ordinal) || ordinal < 1 || ordinal > 40) continue
    marked.set(ordinal, [...(marked.get(ordinal) ?? []), el])
    if (!visible(el) || hiddenByCss(el)) continue
    groups.set(ordinal, [...(groups.get(ordinal) ?? []), el])
  }
  const utilityAnchor =
    /\b(?:unsubscribe|(?:update|manage|email) preferences|view (?:this email |it )?in (?:your )?browser|web version|privacy(?: policy)?|terms(?: of (?:use|service))?)\b|^(?:follow us(?: on \w+)?|instagram|facebook|tiktok|youtube|pinterest|twitter|linkedin|snapchat|x|ig|fb|tt|yt)[\s›→»]*$/i
  const socialIcon =
    /^(?:(?:visit(?: our)?|follow(?: us)?(?: on)?|connect(?: with us)?(?: on)?)\s+)?(?:instagram|facebook|tiktok|youtube|pinterest|twitter|linkedin|snapchat|x|ig|fb|tt|yt)(?:\s+(?:icon|logo|page|profile))?[\s›→»]*$/i
  const decorativeImage = (image: Element) => {
    const b = box(image)
    if (b.width > 120 || b.height > 120) return false
    const anchor = image.closest('a')
    const labels = [
      ...['alt', 'title', 'aria-label'].map((key) => image.getAttribute(key)),
      ...(anchor
        ? [
            anchor.textContent,
            anchor.getAttribute('title'),
            anchor.getAttribute('aria-label')
          ]
        : [])
    ].filter((label): label is string => !!label?.trim())
    return labels.some(
      (label) =>
        utilityAnchor.test(label.trim()) || socialIcon.test(label.trim())
    )
  }
  const sections: RenderedSection[] = []
  for (const [ordinal, roots] of groups) {
    const belongs = (el: Element) => {
      const owner = el.closest('[data-gr-section], [data-replica-section]')
      return (
        Number(
          owner?.getAttribute('data-replica-section') ??
            owner?.getAttribute('data-gr-section')
        ) === ordinal
      )
    }
    const nodes = (selector: string) =>
      [
        ...new Set(
          roots.flatMap((root) => [
            ...(root.matches(selector) ? [root] : []),
            ...root.querySelectorAll(selector)
          ])
        )
      ].filter((el) => belongs(el) && visible(el) && !hiddenByCss(el))
    const bounds = roots.map(box)
    const x = Math.min(...bounds.map((b) => b.x)),
      y = Math.min(...bounds.map((b) => b.y))
    const right = Math.max(...bounds.map((b) => b.x + b.width)),
      bottom = Math.max(...bounds.map((b) => b.y + b.height))
    const textNodes = new Set<Node>()
    let textLength = 0
    for (const root of roots) {
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
      let node: Node | null
      while ((node = walker.nextNode())) {
        if (textNodes.has(node)) continue
        textNodes.add(node)
        const parent = node.parentElement
        if (
          !parent ||
          !belongs(parent) ||
          hiddenByCss(parent) ||
          parent.closest('style,script,noscript') ||
          !visible(parent) ||
          Number.parseFloat(getComputedStyle(parent).fontSize) === 0
        )
          continue
        textLength += (node.textContent ?? '')
          .replace(/\s+/g, ' ')
          .trim().length
      }
    }
    let columns = 1
    for (const row of nodes('tr')) {
      const cells = Array.from(row.children).filter((cell) => {
        if (
          !/^(?:TD|TH)$/.test(cell.tagName) ||
          !visible(cell) ||
          cell.getBoundingClientRect().width < Math.max(32, (right - x) * 0.1)
        )
          return false
        const text = cell.textContent?.replace(/\s+/g, ' ').trim()
        const photos = Array.from(cell.querySelectorAll('img')).filter(visible)
        return (
          (!!text && !utilityAnchor.test(text) && !socialIcon.test(text)) ||
          photos.some((image) => !decorativeImage(image))
        )
      })
      const horizontal = cells.filter((cell) => {
        const r = cell.getBoundingClientRect()
        return cells.some((other) => {
          if (cell === other) return false
          const n = other.getBoundingClientRect()
          return (
            Math.abs(n.top - r.top) <= 6 &&
            Math.abs(n.left - r.left) >= Math.min(r.width, n.width) * 0.5
          )
        })
      })
      columns = Math.max(columns, horizontal.length)
    }
    sections.push({
      ordinal,
      x,
      y,
      width: right - x,
      height: bottom - y,
      columns,
      headings: nodes('h1,h2,h3,h4,h5,h6').map(box),
      images: nodes('img')
        .filter((image) => !decorativeImage(image))
        .map(box),
      buttons: nodes('a')
        .filter((anchor) => {
          const text = anchor.textContent?.replace(/\s+/g, ' ').trim()
          return !!text && !utilityAnchor.test(text) && !socialIcon.test(text)
        })
        .map(box),
      textLength
    })
  }
  const width = Math.max(canvasWidth, document.documentElement.scrollWidth)
  const leadArtwork =
    typeof input === 'object' && input.inspectArtwork
      ? Array.from(
          document.querySelectorAll('img, table, td, div, section, header')
        ).some((element) => {
          if (hiddenByCss(element)) return false
          const bounds = box(element)
          return (
            bounds.y < 500 &&
            bounds.width >= canvasWidth * 0.58 &&
            bounds.height >= 96 &&
            (element.tagName === 'IMG' ||
              /(?:url|gradient)\(/i.test(
                getComputedStyle(element).backgroundImage
              ))
          )
        })
      : undefined
  return {
    width,
    ...(leadArtwork !== undefined ? { leadArtwork } : {}),
    height: Math.max(
      1,
      document.documentElement.scrollHeight,
      document.body.scrollHeight
    ),
    sections,
    overflow: width > canvasWidth + 15,
    hiddenSections: [...marked]
      .filter(
        ([ordinal, roots]) => !groups.has(ordinal) && roots.every(hiddenByCss)
      )
      .map(([ordinal]) => ordinal)
  }
}

const finiteBox = (b: RenderedElement) =>
  [b.x, b.y, b.width, b.height].every(Number.isFinite) &&
  b.width > 0 &&
  b.height > 0
const validSection = (s: RenderedSection) =>
  finiteBox(s) &&
  Number.isInteger(s.ordinal) &&
  s.ordinal >= 1 &&
  s.ordinal <= 40 &&
  Number.isInteger(s.columns) &&
  s.columns >= 1 &&
  Number.isFinite(s.textLength) &&
  s.textLength >= 0 &&
  [s.headings, s.images, s.buttons].every(
    (elements) => Array.isArray(elements) && elements.every(finiteBox)
  )
const span = (sections: RenderedSection[]) =>
  Math.max(
    1,
    Math.max(...sections.map((s) => s.y + s.height)) -
      Math.min(...sections.map((s) => s.y))
  )

export function renderedFidelityIssues(
  source: RenderedLayout | null | undefined,
  desktop: RenderedLayout,
  mobile?: RenderedLayout
): string[] {
  const expected = source?.sections,
    actual = desktop.sections
  if (!expected?.length || !actual?.length)
    return [
      'Rendered section measurements are unavailable. Reopen the reference capture before verifying layout fidelity.'
    ]
  if (
    !source ||
    !Number.isFinite(source.width) ||
    source.width <= 0 ||
    !Number.isFinite(desktop.width) ||
    desktop.width <= 0 ||
    [...expected, ...actual].some((s) => !validSection(s))
  )
    return [
      'Rendered section measurements are invalid. Capture this design again.'
    ]
  const issues: string[] = []
  const measuredMobile =
    mobile?.sections?.length && mobile.sections.every(validSection)
  if (mobile && !measuredMobile)
    issues.push(
      'Phone section measurements are unavailable or invalid. Capture the phone design again before verifying its layout.'
    )
  const expectedOrder = [...expected]
    .sort((a, b) => a.y - b.y)
    .map((s) => s.ordinal)
  const actualOrder = [...actual]
    .sort((a, b) => a.y - b.y)
    .map((s) => s.ordinal)
  if (
    new Set(expectedOrder).size !== expectedOrder.length ||
    new Set(actualOrder).size !== actualOrder.length ||
    expectedOrder.join(',') !== actualOrder.join(',')
  )
    issues.push(
      'Preserve every measured reference section in its original visual order.'
    )
  const sourceSpan = span(expected),
    desktopSpan = span(actual)
  const depthRatio = desktopSpan / desktop.width / (sourceSpan / source.width)
  if (depthRatio < 0.5 || depthRatio > 2.2)
    issues.push(
      'Restore the overall reference proportions; the rendered email is substantially shorter or longer.'
    )
  for (const reference of expected) {
    const result = actual.find((s) => s.ordinal === reference.ordinal)
    if (!result) continue
    const prefix = `Section ${reference.ordinal}: `
    const fromShare = reference.height / sourceSpan,
      toShare = result.height / desktopSpan
    if (
      Math.abs(fromShare - toShare) > 0.12 &&
      (toShare < fromShare * 0.5 || toShare > fromShare * 2)
    )
      issues.push(
        prefix + 'restore its relative height and whitespace within the email.'
      )
    if (
      Math.abs(reference.width / source.width - result.width / desktop.width) >
      0.2
    )
      issues.push(
        prefix + 'restore its reference content width and side spacing.'
      )
    if (reference.columns >= 2 && result.columns < reference.columns)
      issues.push(
        prefix + `preserve the ${reference.columns}-column desktop arrangement.`
      )
    // Text embedded in source art is unknown; element-count parity is invalid.
    if (reference.textLength === 0) continue
    if (result.headings.length < reference.headings.length)
      issues.push(prefix + 'restore the visible heading hierarchy.')
    const shortWordmark =
      expectedOrder.slice(0, 2).includes(reference.ordinal) &&
      reference.height <= 250 &&
      reference.images.length === 1 &&
      reference.images[0]!.width <= 300 &&
      reference.images[0]!.height <= 120
    if (!shortWordmark && result.images.length < reference.images.length)
      issues.push(
        prefix +
          'restore the reference image placements using real brand photos.'
      )
    if (result.buttons.length < reference.buttons.length)
      issues.push(
        prefix + 'restore the visible navigation or call-to-action placements.'
      )
    for (const kind of ['images', 'buttons'] as const) {
      const from = reference[kind],
        to = result[kind]
      if (!from.length || from.length !== to.length || from.length > 12)
        continue
      if (
        from.some((el, i) => {
          const next = to[i]!
          const ax = (el.x + el.width / 2 - reference.x) / reference.width,
            bx = (next.x + next.width / 2 - result.x) / result.width
          const ay = (el.y + el.height / 2 - reference.y) / reference.height,
            by = (next.y + next.height / 2 - result.y) / result.height
          return Math.abs(ax - bx) > 0.28 || Math.abs(ay - by) > 0.28
        })
      )
        issues.push(
          prefix +
            `restore the relative ${kind === 'images' ? 'image' : 'button'} positions.`
        )
    }
  }
  if (desktop.overflow || (mobile && (mobile.overflow || mobile.width > 390)))
    issues.push(
      'Keep the rendered email within its desktop and phone canvas without horizontal overflow.'
    )
  if (
    measuredMobile &&
    mobile?.sections &&
    [...mobile.sections]
      .sort((a, b) => a.y - b.y)
      .map((s) => s.ordinal)
      .join(',') !== expectedOrder.join(',')
  )
    issues.push(
      'Preserve every reference section in order when the email stacks on phones.'
    )
  return [...new Set(issues)].slice(0, 20)
}
