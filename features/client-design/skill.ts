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

/**
 * FLOW-DESIGN-001: a flow email copies no reference, so it needs no skill.
 * GROS gives Claude the whole way of working in the playbook.
 */
export const flowClaudeUrl = (jobId: string) =>
  claudeUrl(
    `Write and design one email of my automated flow with GROS, job ${jobId}. Use the GROS connector: claim_job, then get_design_playbook with this job ID and job type sequence_step, then get_job. Follow the playbook: first write the copy for this moment in the flow, then design the email in my own colours and photos, with my font for the text and headline fonts that fit my design pack, to the standard of that pack (flow_step.design_pack, a reference that can be of another brand), with any changes I asked for in flow_step.changes. The playbook is complete, so do not load a design skill. Check the full preview and finish with submit_design so a draft is saved. Then tell me in plain words what the email says and what I should check.`
  )
