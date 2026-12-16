import { spawn } from 'node:child_process'
import sharp from 'sharp'
import { cloneObjectMasksSchema } from '../../features/figma-design/clone-object-segmenter.ts'
import { measureCloneObjectMasks } from '../../features/figma-design/clone-object-masks.ts'
export async function refineCloneObjects({
  section,
  analysis,
  proposal,
  python = process.env.FIGMA_CV_PYTHON ?? '/opt/gros-cv/bin/python'
}) {
  proposal = cloneObjectMasksSchema.parse(proposal)
  const ids = new Set(
      analysis.elements
        .filter((e) =>
          [
            'ribbon_banner',
            'price_pill',
            'badge',
            'award_seal',
            'cta_button',
            'curve_divider',
            'connector_arrow'
          ].includes(e.role)
        )
        .flatMap((e) => [e.shape.path, e.shape.gradient].filter(Boolean))
    ),
    paths = section.measurement.shapes
      .filter((s) => ids.has(s.id) && s.path)
      .map((s) => s.path)
  const exclude = await sharp(
    Buffer.from(
      '<svg width="' +
        section.measurement.width +
        '" height="' +
        section.measurement.height +
        '"><rect width="100%" height="100%" fill="black"/>' +
        paths.map((p) => '<path d="' + p + '" fill="white"/>').join('') +
        '</svg>'
    )
  )
    .png()
    .toBuffer()
  const candidate = async (cvMode, partitioned = null) => {
    const output = await new Promise((resolve, reject) => {
      const child = spawn(python, ['workers/figma-proof/clone-object-cv.py'], {
          stdio: ['pipe', 'pipe', 'pipe']
        }),
        timer = setTimeout(() => {
          child.kill('SIGKILL')
          reject(Error('clone_cv_timeout'))
        }, 90000)
      let stdout = '',
        stderr = ''
      child.stdout.on('data', (chunk) => {
        stdout += chunk
        if (stdout.length > 4000000) {
          child.kill('SIGKILL')
          reject(Error('clone_cv_output_limit'))
        }
      })
      child.stderr.on('data', (chunk) => {
        stderr = (stderr + chunk).slice(-2000)
      })
      child.on('error', () => {
        clearTimeout(timer)
        reject(Error('clone_cv_unavailable'))
      })
      child.on('close', (code) => {
        clearTimeout(timer)
        if (code !== 0) {
          void stderr
          reject(
            Error(
              stderr.match(/ValueError: (clone_cv_[a-z_]+)/)?.[1] ??
                'clone_cv_failed'
            )
          )
          return
        }
        try {
          resolve(JSON.parse(stdout))
        } catch {
          reject(Error('clone_cv_invalid_output'))
        }
      })
      child.stdin.on('error', () => {})
      child.stdin.end(
        JSON.stringify({
          source: section.png.toString('base64'),
          exclude: exclude.toString('base64'),
          proposal: partitioned ?? proposal,
          partition: partitioned !== null,
          cvMode
        })
      )
    })
    const refined = cloneObjectMasksSchema.parse(output),
      measurement = await measureCloneObjectMasks(section.png, refined)
    return {
      output: refined,
      measurement: {
        ...measurement,
        objects: measurement.objects.map(({ mask, ...object }) => {
          void mask
          return object
        })
      }
    }
  }
  let selected = proposal.objects.map(() => null),
    last
  const complete = (object, index) => {
    const [y, x, b, r] = proposal.objects[index].box_2d,
      box = object.box,
      w = section.measurement.width,
      h = section.measurement.height
    return (
      box.x - (x * w) / 1000 <= Math.max(8, ((r - x) * w) / 10000) &&
      box.y - (y * h) / 1000 <= Math.max(8, ((b - y) * h) / 10000) &&
      (r * w) / 1000 - box.x - box.width <=
        Math.max(8, ((r - x) * w) / 10000) &&
      (b * h) / 1000 - box.y - box.height <= Math.max(8, ((b - y) * h) / 10000)
    )
  }
  for (const mode of [0, 1, 2, 3]) {
    const result = await candidate(mode)
    last = result
    for (const object of result.measurement.objects) {
      const i = Number(object.id.slice(7))
      if (!selected[i] && complete(object, i))
        selected[i] = result.output.objects[i]
    }
    if (selected.every(Boolean)) break
  }
  if (!selected.every(Boolean))
    return {
      ...last,
      measurement: {
        ...last.measurement,
        problems: [
          ...last.measurement.problems,
          ...selected.flatMap((v, i) =>
            v
              ? []
              : [
                  'Object ' +
                    (i + 1) +
                    ': the measured mask does not cover the proposed complete package'
                ]
          )
        ]
      }
    }
  const output = { objects: selected, unresolved: proposal.unresolved }
  const partitioned = await candidate(0, output)
  return partitioned
}
