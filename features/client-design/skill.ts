export const stealEmailDesignSkillName = 'steal-email-design'

export const runStealSkill = (jobId: string) =>
  `Use my installed ${stealEmailDesignSkillName} skill to run GROS job ${jobId}. Load SKILL.md and its bundled v9 prompt pack and compute both files' SHA-256 hashes in your skill environment. Read the GROS job and playbook. For jobs that require copy review, use copy_brief and call review_copy before laying out the approved words. Use the single full-height GROS reference to plan the whole email. Compare the full rendered email with it and follow the playbook’s visual review. Submit the reviewed mobile preview. Report a problem if you cannot load the skill or see the visual reference.`
