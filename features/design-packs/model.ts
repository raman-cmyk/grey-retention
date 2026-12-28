import type { EmailPicture } from '@/features/admin-email-catalog/email-picture'

/** PACK-001: a design pack and its emails, ready to draw. Pure. */
export const packLimit = 15
/** What a pack can hold: files whose whole design can be shown and used. */
export const packFiles = '.png,.jpg,.jpeg,.webp,.html,.htm,.eml'

export type PackEmail = EmailPicture & {
  id: string
  /** Library labels, used to choose the email that suits a flow. */
  emailType: string
  role: string
  quality: number
  /** The setup of a campaign accepts it as a design (its niche is known). */
  forCampaign: boolean
}
export type DesignPack = {
  id: string
  name: string
  note: string
  published: boolean
  emails: PackEmail[]
}

export const emailCount = (n: number) => `${n} ${n === 1 ? 'email' : 'emails'}`
