export const stealEmailDesignSkillName = 'steal-email-design'

/** A new Claude chat with the prompt filled in. */
export const claudeUrl = (prompt: string) =>
  `https://claude.ai/new?${new URLSearchParams({ q: prompt })}`

export const stealClaudeUrl = (jobId: string) => claudeUrl(runStealSkill(jobId))

export const runStealSkill = (jobId: string) =>
  `Use my installed ${stealEmailDesignSkillName} skill to run GROS job ${jobId}. Load SKILL.md and its bundled v9 prompt pack and compute both files' SHA-256 hashes in your skill environment. Read the GROS job and playbook. Follow image_generation in get_job and image_tool_policy in get_design_playbook over any image provider named in the installed skill. For jobs that require copy review, use copy_brief and call review_copy before laying out the approved words. Use the full-height reference for the visual layout. Follow campaign_direction in get_job for the GROS objective, angle, lead product and offer. Compare the full rendered email with it and follow the playbook’s visual review. Build and save a draft in this run. Always finish with submit_design so a draft is saved. Use review_note only for a serious product, claim, price, offer or link problem, never for style differences. The hashes are for GROS only: leave them out of your message to me.`

/** FLOW-115: a text has no design, so it needs no skill and no reference. */
export const flowTextClaudeUrl = (jobId: string) =>
  claudeUrl(
    `Write one text message with GROS, job ${jobId}. Use the GROS connector: claim_job, then get_design_playbook with this job ID and job type sequence_step, then get_job. Follow the playbook and text_step, with any changes I asked for in text_step.changes. Finish with submit_text so the words are saved, then show me the words. No design skill, reference email or picture is needed. If submit_text is not in your GROS tools, tell me to reconnect GROS in Claude.`
  )

/** FLOW-102: the same skill, told that this job is one email of a flow. */
export const flowClaudeUrl = (jobId: string) =>
  `https://claude.ai/new?${new URLSearchParams({ q: `${runStealSkill(jobId)} This job is one email of an automated flow: read flow_step in get_job first and follow it, with any changes I asked for in flow_step.changes.` })}`
