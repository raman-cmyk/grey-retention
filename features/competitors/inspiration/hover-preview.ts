import { originalPreviewPolicy } from '@/features/competitors/inbox/original-preview-policy'

export const hoverPreviewMessage = 'gros:preview-hover'

// The only executable code allowed in a thumbnail. No email code, network,
// parent-document access or outgoing messages. Keep its CSP hash in sync.
export const hoverPreviewScript = `(() => {
  let animation;
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const stop = () => { if (animation) animation.cancel(); animation = undefined; };
  addEventListener('message', (event) => {
    if (event.source !== parent || event.data?.type !== 'gros:preview-hover' || typeof event.data.active !== 'boolean') return;
    if (!event.data.active || motion.matches || document.hidden) { stop(); return; }
    if (animation || !document.body) return;
    const distance = Math.max(0, document.documentElement.scrollHeight - innerHeight);
    if (!distance) return;
    animation = document.body.animate([{transform:'translateY(0)'},{transform:'translateY(-' + distance + 'px)'}], {duration:distance / 90 * 1000, easing:'linear', fill:'forwards'});
  });
  motion.addEventListener('change', stop);
  document.addEventListener('visibilitychange', stop);
})();`

const scriptHash = 'fWOR6Bk7TylQdELQwLv5OKubWUZ6bd1ZNI3qaywxCX8='

/**
 * Derive only from the canonical server-sanitized original. The full viewer
 * keeps its script-free document. The thumbnail retains an opaque origin;
 * CSP allows exactly the fixed scrolling helper, never arbitrary scripts.
 */
export function hoverPreview(html: string) {
  const policy = `<meta http-equiv="Content-Security-Policy" content="${originalPreviewPolicy}">`
  const bodyEnd = html.lastIndexOf('</body>')
  if (!html.includes(policy) || /<script[\s>]/i.test(html) || bodyEnd < 0)
    return { html, sandbox: '' }
  const withHelper = `${html.slice(0, bodyEnd)}<script>${hoverPreviewScript}</script>${html.slice(bodyEnd)}`
  return {
    html: withHelper.replace(
      policy,
      policy.replace("script-src 'none'", `script-src 'sha256-${scriptHash}'`)
    ),
    sandbox: 'allow-scripts'
  }
}
