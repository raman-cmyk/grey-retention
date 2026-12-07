/**
 * POP-001: the seeded "Ask first" style, a plain layout for first-party
 * data popups: GROS's own question steps carry the experience, the layout
 * only adds three brand-coloured dots above them. Byte-equal to the
 * migration's seed (features/popups/seed.test.ts).
 */
export const askFirstHtml = `<div class="af-band" aria-hidden="true">
  <span class="af-dot"></span><span class="af-dot"></span><span class="af-dot"></span>
</div>`

export const askFirstCss = `.af-band { display: flex; justify-content: center; gap: 8px; margin: 4px 0 14px; }
.af-dot { width: 10px; height: 10px; border-radius: 50%; background: #0b7a3b; opacity: .35; }
.af-dot:nth-child(2) { opacity: .65; }
.af-dot:nth-child(3) { opacity: 1; }`
