// Vite plugin: adds a Content Security Policy to the built page. GitHub Pages
// cannot send headers, so it has to be a <meta> element, which cannot stop
// other sites framing the page (frame-ancestors is ignored there).
//
// Only builds get it: the development server needs inline scripts.

import type { Plugin } from 'vite';

const DEFAULTS: Record<string, string[]> = {
  'default-src': ["'none'"],
  'script-src': ["'self'"],
  'style-src': ["'self'"],
  'img-src': ["'self'", 'data:', 'blob:'],
  'font-src': ["'self'"],
  'connect-src': ["'self'"],
  'manifest-src': ["'self'"],
  'worker-src': ["'self'"],
  'base-uri': ["'none'"],
  'form-action': ["'none'"],
};

/** The policy, with each of `extra`'s sources added to the defaults. */
export function policy(extra: Record<string, string[]> = {}): string {
  const all: Record<string, string[]> = { ...DEFAULTS };
  for (const [directive, sources] of Object.entries(extra)) {
    // 'none' is only valid alone.
    all[directive] = [...(all[directive] ?? []).filter((s) => s !== "'none'"), ...sources];
  }
  return Object.entries(all)
    .map(([directive, sources]) => `${directive} ${sources.join(' ')}`)
    .join('; ');
}

export function csp(extra?: Record<string, string[]>): Plugin {
  return {
    name: 'kit:csp',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler: (html) => {
        // First in <head>, after the charset: it only governs what follows it.
        const meta = `<meta http-equiv="Content-Security-Policy" content="${policy(extra)}">`;
        const out = html.replace(/<meta charset=[^>]*>/i, (charset) => `${charset}\n${meta}`);
        if (out === html) throw new Error('index.html has no <meta charset> to put the policy after');
        return out;
      },
    },
  };
}
