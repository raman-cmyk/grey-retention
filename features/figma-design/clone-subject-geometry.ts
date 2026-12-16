import { z } from 'zod'
const box = z.object({
  x: z.number(),
  y: z.number(),
  width: z.number().positive(),
  height: z.number().positive()
})
/** Match actual inspected alpha pixels after Figma FIT/FILL, including transparent padding and clipped subjects. */
export function cloneSubjectGeometry(input: {
  slot: { width: number; height: number }
  fit: 'FIT' | 'FILL'
  asset: unknown
}) {
  const asset = z
    .object({
      width: z.number().positive(),
      height: z.number().positive(),
      subjectCoverage: z.number().min(0).max(1),
      subjectCentre: z.object({ x: z.number(), y: z.number() }),
      subjectBox: box
    })
    .parse(input.asset)
  const scale = (input.fit === 'FIT' ? Math.min : Math.max)(
      input.slot.width / asset.width,
      input.slot.height / asset.height
    ),
    width = asset.width * scale,
    height = asset.height * scale,
    left = (input.slot.width - width) / 2,
    top = (input.slot.height - height) / 2
  const subject = {
    x: left + asset.subjectBox.x * width,
    y: top + asset.subjectBox.y * height,
    width: asset.subjectBox.width * width,
    height: asset.subjectBox.height * height
  }
  const edgeClipped =
    subject.x < 0 ||
    subject.y < 0 ||
    subject.x + subject.width > input.slot.width ||
    subject.y + subject.height > input.slot.height
  return {
    coverage: edgeClipped
      ? null
      : (asset.subjectCoverage * width * height) /
        (input.slot.width * input.slot.height),
    centre: edgeClipped
      ? null
      : {
          x: (left + asset.subjectCentre.x * width) / input.slot.width,
          y: (top + asset.subjectCentre.y * height) / input.slot.height
        },
    edgeClipped
  }
}
export function cloneSubjectProblems(
  reference: {
    coverage: number | null
    centre: { x: number; y: number } | null
    edgeClipped: boolean
  },
  rendered: ReturnType<typeof cloneSubjectGeometry>
) {
  const problems: string[] = []
  if (
    reference.coverage === null ||
    rendered.coverage === null ||
    Math.abs(reference.coverage - rendered.coverage) > 0.1
  )
    problems.push(
      'Subject coverage differs by more than ten percentage points or is unmeasured'
    )
  if (
    !reference.centre ||
    !rendered.centre ||
    Math.abs(reference.centre.x - rendered.centre.x) > 0.08 ||
    Math.abs(reference.centre.y - rendered.centre.y) > 0.08
  )
    problems.push(
      'Subject centre differs by more than eight percent or is unmeasured'
    )
  if (rendered.edgeClipped && !reference.edgeClipped)
    problems.push('Subject is clipped where the reference is contained')
  return problems
}
