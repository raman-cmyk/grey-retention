import type { PromptEdit } from '@/features/agents/memory'

import type { PromptReference } from '@/lib/providers/contracts'
export type { PromptReference } from '@/lib/providers/contracts'

export type PromptReader = (key: string) => Promise<PromptEdit | null>

export async function resolvePrompt(
  reference: PromptReference,
  defaults: string,
  read?: PromptReader
) {
  let edit: PromptEdit | null = null
  try {
    edit = read ? await read(reference.key) : null
  } catch {
    /* Keep the code default if configuration is unavailable. */
  }
  const current = edit?.codeVersion === reference.version ? edit : null
  return {
    instructions: [current?.instructions ?? defaults, reference.context]
      .filter(Boolean)
      .join('\n'),
    version: current ? `${reference.version}~e${current.n}` : reference.version,
    purpose: current?.purpose ?? null
  }
}

/** Recover the editable prefix from a request assembled by our own templates. */
export function promptBase(request: {
  system: string
  prompt?: PromptReference
}) {
  const context = request.prompt?.context
  return context && request.system.endsWith(`\n${context}`)
    ? request.system.slice(0, -(context.length + 1))
    : request.system
}
