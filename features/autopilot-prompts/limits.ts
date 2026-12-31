/** What the editor in the browser needs, apart from GROS's own prompts. */
export const promptLimits = {
  name: 48,
  when: 200,
  text: 3000,
  word: 40,
  words: 20
} as const
/** The prompt of every store whose industry has none of its own that is on. */
export const generalKey = 'industry-other'
