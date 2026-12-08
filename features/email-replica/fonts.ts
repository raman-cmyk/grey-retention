import type { SectionFont } from '@/features/brand/onboarding/brand-fonts'
import type { WebFont } from '@/features/email/build/ports'

/** At most this many font faces load in a replica. */
export const maxReplicaFonts = 4

const familyName = /^[A-Za-z0-9][A-Za-z0-9 -]{0,59}$/

const usableFace = (face: SectionFont, family: string) => {
  if (face.family !== family || !familyName.test(face.family)) return false
  if (
    face.weight !== undefined &&
    (!Number.isInteger(face.weight) || face.weight < 100 || face.weight > 900)
  )
    return false
  try {
    const u = new URL(face.url)
    return u.protocol === 'https:' && !u.username && !u.password && !u.port
  } catch {
    return false
  }
}

/**
 * The faces a replica may load, from the brand's web fonts: its heading
 * font and its body font (else the first two families), their faces taken
 * in turn, at most `maxReplicaFonts`. A face with a bad name, link or
 * weight is left out, so a bad font never stops the email. Pure.
 */
export function replicaFonts(
  fonts: readonly WebFont[] | undefined
): SectionFont[] {
  const list = fonts ?? []
  const heading = list.find((f) => f.roles.includes('heading'))
  const body = list.find((f) => f !== heading && f.roles.includes('body'))
  const families = [
    ...new Set(
      [heading, body, ...list].filter((f): f is WebFont => f !== undefined)
    )
  ].slice(0, 2)
  const usable = families.map((f) =>
    f.faces.filter((face) => usableFace(face, f.family))
  )
  const out: SectionFont[] = []
  for (let i = 0; out.length < maxReplicaFonts; i++) {
    const turn = usable.flatMap((faces) => (faces[i] ? [faces[i]!] : []))
    if (!turn.length) break
    for (const face of turn)
      if (out.length < maxReplicaFonts)
        out.push({
          family: face.family,
          url: face.url,
          ...(face.weight !== undefined ? { weight: face.weight } : {}),
          ...(face.italic !== undefined ? { italic: face.italic } : {})
        })
  }
  return out
}
