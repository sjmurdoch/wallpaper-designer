// Offline use and updates. The service worker downloads a new version in the
// background, then waits. This shows a button, and switches only when asked.

export type UpdateStatus =
  /** Not supported, or it could not be set up. */
  | 'off'
  /** Saving the app for offline use for the first time. */
  | 'installing'
  /** Saved, and as far as is known up to date. */
  | 'ready'
  /** Saved, and the server cannot be reached. */
  | 'offline'
  /** A new version is saved and waiting. */
  | 'update';

export interface Updates {
  check(): Promise<void>;
  apply(): void;
}

export function setUpUpdates(onChange: (status: UpdateStatus) => void): Updates {
  let registration: ServiceWorkerRegistration | undefined;
  let status: UpdateStatus | undefined;
  const set = (next: UpdateStatus) => {
    // Once an update is waiting, nothing else is worth saying.
    if (next === status || status === 'update') return;
    status = next;
    onChange(next);
  };

  // The version in use, or on a first visit the one being installed, which
  // needs nothing from anyone. Any other is an update. Whether the page has a
  // controller does not tell them apart: on a first visit, Safari can set it
  // before reporting that the worker is installed.
  let current: ServiceWorker | null = null;

  const watch = (worker: ServiceWorker) =>
    worker.addEventListener('statechange', () => {
      if (worker.state === 'installed' && worker !== current) set('update');
      if (worker.state === 'activated') set('ready');
    });

  const updates: Updates = {
    async check() {
      if (!registration?.active) return;
      try {
        await registration.update();
        set('ready');
      } catch {
        set('offline');
      }
    },
    apply() {
      if (!registration?.waiting) {
        // Another tab has already accepted it.
        location.reload();
        return;
      }
      navigator.serviceWorker.addEventListener('controllerchange', () => location.reload(), { once: true });
      registration.waiting.postMessage('SKIP_WAITING');
    },
  };

  if (!('serviceWorker' in navigator)) {
    set('off');
    return updates;
  }
  set('installing');
  navigator.serviceWorker
    .register('./sw.js', { scope: './' })
    .then((reg) => {
      registration = reg;
      current = reg.active ?? reg.waiting ?? reg.installing;
      if (reg.waiting && reg.waiting !== current) set('update');
      else if (reg.active) void updates.check();
      if (reg.installing) watch(reg.installing);
      reg.addEventListener('updatefound', () => reg.installing && watch(reg.installing));
    })
    .catch(() => set('off'));

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void updates.check();
  });
  window.addEventListener('online', () => void updates.check());
  window.addEventListener('offline', () => set('offline'));
  return updates;
}

const TEXT: Record<UpdateStatus, string> = {
  off: '',
  installing: 'Saving for offline use…',
  ready: 'Up to date. Works offline.',
  offline: 'Offline. This copy may not be the latest.',
  update: 'A new version is ready.',
};

/**
 * Shows the status in `element`, which must have role="status" so that screen
 * readers announce changes, and adds the update button beside it.
 */
export function showUpdates(element: HTMLElement): Updates {
  const updates = setUpUpdates((status) => {
    element.textContent = TEXT[status];
    if (status !== 'update') return;
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = 'Reload to update';
    button.addEventListener('click', () => updates.apply());
    element.after(' ', button);
  });
  return updates;
}
