/**
 * Words (ONB-NEW-001): three lines the owner picks from by ear, and what
 * each tells the writers. The picked one is saved as the brand's voice
 * (`brand_profiles.voice`); his own words are kept as they are.
 */
export const voiceLines = [
  {
    key: 'funny',
    name: 'Funny',
    line: 'Your inbox called. It asked for one good email today.',
    voice:
      'Playful and light. Short jokes about everyday life, never about the customer. The product facts stay serious and exact.'
  },
  {
    key: 'plain',
    name: 'Plain',
    line: 'Here is what it does, what is in it and what it costs.',
    voice:
      'Plain and direct. Short sentences, everyday words and exact facts. No hype, no jokes and no filler.'
  },
  {
    key: 'warm',
    name: 'Warm',
    line: 'We made this for our own home first. Now it’s yours too.',
    voice:
      'Warm and personal, like a note from a friend. Kind, calm and honest, with small details from daily life. Never pushy.'
  }
] as const
export type VoicePick = (typeof voiceLines)[number]['key'] | 'own'

/** Which line a saved voice is; his own words when it is none of them. */
export const pickedVoice = (voice: string): VoicePick | null =>
  voice.trim()
    ? (voiceLines.find((v) => v.voice === voice.trim())?.key ?? 'own')
    : null
