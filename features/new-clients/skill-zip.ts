import { createHash } from 'node:crypto'
import { inflateRawSync } from 'node:zlib'
import { stealEmailDesignSkillName } from '@/features/client-design/skill'
import { stealEmailDesignSkill } from '@/features/client-design/skill-review'

/** The largest skill zip GROS keeps, and the largest file it opens in it. */
export const maxSkillZip = 4_000_000
const maxFile = 2_000_000

/**
 * The files of a zip by name, read with Node's own zlib: the list at the end
 * of the file says where each one is. Null when it is not a plain zip.
 */
export function readZip(zip: Buffer, wanted: readonly string[]) {
  try {
    // The end record is 22 bytes, with a comment of 64 KB at most after it.
    let end = zip.length - 22
    while (end >= 0 && zip.readUInt32LE(end) !== 0x06054b50) {
      if (zip.length - end > 65_557) return null
      end -= 1
    }
    if (end < 0) return null
    const files = new Map<string, Buffer>()
    let at = zip.readUInt32LE(end + 16)
    for (let n = zip.readUInt16LE(end + 10); n > 0; n -= 1) {
      if (zip.readUInt32LE(at) !== 0x02014b50) return null
      const method = zip.readUInt16LE(at + 10)
      const size = zip.readUInt32LE(at + 20)
      const nameLength = zip.readUInt16LE(at + 28)
      const local = zip.readUInt32LE(at + 42)
      const name = zip.toString('utf8', at + 46, at + 46 + nameLength)
      if (wanted.includes(name)) {
        const start =
          local +
          30 +
          zip.readUInt16LE(local + 26) +
          zip.readUInt16LE(local + 28)
        const packed = zip.subarray(start, start + size)
        if (method !== 0 && method !== 8) return null
        files.set(
          name,
          method === 8
            ? inflateRawSync(packed, { maxOutputLength: maxFile })
            : packed
        )
      }
      at +=
        46 + nameLength + zip.readUInt16LE(at + 30) + zip.readUInt16LE(at + 32)
    }
    return files
  } catch {
    return null
  }
}

const sha256 = (bytes: Buffer) =>
  createHash('sha256').update(bytes).digest('hex')

/**
 * Why this zip cannot be the design skill, or null when it is the exact
 * version GROS checks every design against. Another version would have every
 * design a client's Claude makes refused.
 */
export function skillZipProblem(
  zip: Buffer,
  expected: {
    entry_sha256: string
    prompt_pack_sha256: string
  } = stealEmailDesignSkill
): string | null {
  const entry = `${stealEmailDesignSkillName}/SKILL.md`
  const pack = `${stealEmailDesignSkillName}/references/prompt-pack-v9.md`
  const files = readZip(zip, [entry, pack])
  if (!files) return 'This is not a zip file. Choose the zip of the skill.'
  const found = [files.get(entry), files.get(pack)]
  if (!found[0] || !found[1])
    return `The zip must hold one folder named ${stealEmailDesignSkillName}, with the whole skill in it.`
  if (
    sha256(found[0]) !== expected.entry_sha256 ||
    sha256(found[1]) !== expected.prompt_pack_sha256
  )
    return 'This is another version of the skill than GROS works with, so designs made with it would be refused.'
  return null
}
