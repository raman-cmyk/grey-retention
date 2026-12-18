export const stealEmailDesignSkillName = 'steal-email-design'

export const runStealSkill = (jobId: string) =>
  `Use my installed ${stealEmailDesignSkillName} skill to run GROS job ${jobId}. Load SKILL.md and its bundled v9 prompt pack and compute both files' SHA-256 hashes in your skill environment. Read the GROS job and playbook. For jobs that require copy review, use copy_brief and call review_copy before laying out the approved words. Follow the map, artwork, build and visual review steps using the GROS reference images. Submit the reviewed mobile preview. Report a problem if you cannot load the skill or see the visual reference.`
