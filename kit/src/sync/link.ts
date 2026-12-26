// The part of sync that every page loads: noticing that it is wanted. The rest
// is loaded only then.

export interface Link {
  join?: string;
  invite?: string;
}

export function linkIn(text: string): Link | undefined {
  const [, kind, code] = /[#&](join|invite)=([\w-]+)/.exec(text) ?? [];
  return kind ? { [kind]: code! } : undefined;
}

const flag = (app: string) => `${app}:sync`;

/** Takes a link out of the address bar and the history, so that its code does not stay there. */
function take(): Link | undefined {
  const link = linkIn(location.hash);
  if (link) history.replaceState(history.state, '', location.pathname + location.search);
  return link;
}

/**
 * Returns the link this page was opened with, if any, and calls `follow` for
 * one opened later. Call it before anything else that uses the address's hash.
 * Also starts again if another tab turns sync on or off, as each tab must agree
 * on who holds the data.
 */
export function watchLinks(app: string, follow: (link: Link) => void): Link | undefined {
  window.addEventListener('storage', (event) => {
    if (event.key === flag(app)) location.reload();
  });
  window.addEventListener('hashchange', (event) => {
    const link = take();
    if (!link) return;
    event.stopImmediatePropagation();
    follow(link);
  });
  return take();
}

/** Whether sync was on when the app was last used, so that it can wait for it rather than show nothing. */
export function wasOn(app: string): boolean {
  try {
    return localStorage.getItem(flag(app)) === 'on';
  } catch {
    return false;
  }
}
export function rememberOn(app: string, on: boolean): void {
  if (on) localStorage.setItem(flag(app), 'on');
  else localStorage.removeItem(flag(app));
}
