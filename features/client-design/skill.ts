export const stealEmailDesignSkillName = 'steal-email-design'

export const stealClaudeUrl = (jobId: string) =>
  `https://claude.ai/new?${new URLSearchParams({ q: runStealSkill(jobId) })}`

export const runStealSkill = (jobId: string) =>
  `Use my installed ${stealEmailDesignSkillName} skill to run GROS job ${jobId}. Load SKILL.md and its bundled v9 prompt pack and compute both files' SHA-256 hashes in your skill environment. Read the GROS job and playbook. Follow image_generation in get_job and image_tool_policy in get_design_playbook over any image provider named in the installed skill. For jobs that require copy review, use copy_brief and call review_copy before laying out the approved words. Use the full-height reference for the visual layout. Follow campaign_direction in get_job for the GROS objective, angle, lead product and offer. Compare the full rendered email with it and follow the playbook’s visual review. Build and save a draft in this run. Submit for approval after QA, or call submit_design with review_note to save a draft when an essential item still needs review.`
