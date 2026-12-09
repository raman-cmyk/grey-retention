/** The question flow keeps one current-question label and one real progress bar. */
export function questionProgressMarkup(total: number) {
  if (!Number.isInteger(total) || total < 1 || total > 4) return ''
  return `<div class="gros-question-progress">
<p class="gros-progress" aria-live="polite" aria-atomic="true">Question 1 of ${total}</p>
<div class="gros-bar" role="progressbar" aria-label="Question progress" aria-valuemin="1" aria-valuemax="${total}" aria-valuenow="1" aria-valuetext="Question 1 of ${total}"><span class="gros-bar-fill" style="width: ${Math.round(100 / total)}%"></span></div>
</div>`
}

/** Fluid with the answer controls, with immediate, reduced-motion-safe updates. */
export const questionProgressStyles = `.gros-question-progress { width: 100%; max-width: 320px; margin: 16px auto 14px; text-align: left; }
.gros-progress { margin: 0; font-size: 13px; line-height: 1.4; font-weight: 600; color: var(--gp-muted); }
.gros-bar { width: 100%; height: 3px; margin: 8px 0 0; border-radius: 2px; background: color-mix(in srgb, var(--gp-primary) 18%, transparent); overflow: hidden; }
.gros-bar-fill { display: block; height: 100%; width: 0; border-radius: inherit; background: var(--gp-primary); }`

/**
 * Only the complete, compiled bundled Ask-first decoration is redundant with
 * question progress. Call for a branded question layout, never a source preview.
 * Matching the whole fragment preserves custom layouts, including any content,
 * attributes, wrappers or additional classes that happen to use these names.
 */
export function removeLegacyQuestionDecoration(html: string) {
  return /^\s*<div class="af-band" aria-hidden="true">\s*(?:<span class="af-dot">\s*<\/span>\s*){3}<\/div>\s*$/.test(
    html
  )
    ? ''
    : html
}
