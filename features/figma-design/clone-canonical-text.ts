import type { DetectedCloneElement } from './clone-detection'
import type { MeasuredReferenceAnalysis } from './clone-reference-analysis-schema'
const rgb = (hex: string) =>
  [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
type Semantic = MeasuredReferenceAnalysis['elements'][number]
/** Merge repeated OCR observations of the same physical word, while retaining genuine mixed-style runs. */
export function canonicalCloneText(
  semantic: Semantic[],
  members: DetectedCloneElement[],
  rotation: number | null
) {
  const entries = semantic.flatMap(
      (e) =>
        e.text?.runs.flatMap((run) =>
          run.word_ids.map((id) => ({
            word: members
              .find((m) => m.id === e.id)!
              .words.find((w) => w.id === id)!,
            run,
            role: e.role
          }))
        ) ?? []
    ),
    picked: typeof entries = []
  for (const entry of entries.sort(
    (a, b) =>
      b.word.box.width * b.word.box.height -
        a.word.box.width * a.word.box.height ||
      b.word.confidence - a.word.confidence
  )) {
    const b = entry.word.box,
      token = entry.word.text.toLocaleLowerCase().replace(/\s/g, '')
    const duplicate = picked.some((p) => {
      const a = p.word.box,
        intersection =
          Math.max(
            0,
            Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)
          ) *
          Math.max(
            0,
            Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y)
          ),
        text = p.word.text.toLocaleLowerCase().replace(/\s/g, '')
      return (
        intersection / (b.width * b.height) > 0.85 &&
        (text === token || text.includes(token)) &&
        Math.hypot(
          ...rgb(p.run.colour).map((n, i) => n - rgb(entry.run.colour)[i])
        ) < 20 &&
        (entry.role === 'other' ||
          (p.run.font_category === entry.run.font_category &&
            p.run.weight === entry.run.weight &&
            p.run.italic === entry.run.italic))
      )
    })
    if (!duplicate) picked.push(entry)
  }
  const a = (-(rotation ?? 0) * Math.PI) / 180,
    c = Math.cos(a),
    s = Math.sin(a),
    position = (b: DetectedCloneElement['bbox']) => ({
      x: (b.x + b.width / 2) * c - (b.y + b.height / 2) * s,
      y: (b.x + b.width / 2) * s + (b.y + b.height / 2) * c
    })
  picked.sort((a, b) => {
    const x = position(a.word.box),
      y = position(b.word.box)
    return Math.abs(x.y - y.y) <=
      Math.max(a.word.box.height, b.word.box.height) * 0.55
      ? x.x - y.x
      : x.y - y.y
  })
  const runs: NonNullable<Semantic['text']>['runs'] = []
  for (const { word, run } of picked) {
    const previous = runs.at(-1)
    if (
      previous &&
      previous.font_category === run.font_category &&
      previous.weight === run.weight &&
      previous.italic === run.italic &&
      Math.hypot(
        ...rgb(previous.colour).map((n, i) => n - rgb(run.colour)[i])
      ) < 8
    ) {
      previous.text += ' ' + word.text
      previous.word_ids.push(word.id)
    } else runs.push({ ...run, text: word.text, word_ids: [word.id] })
  }
  return { runs, words: picked.map((e) => e.word) }
}
