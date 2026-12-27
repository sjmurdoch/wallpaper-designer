// The "Sync" section: turning it on, adding and removing devices, and leaving.

import { ask, make } from '../dom.ts';
import { fromCode, inviteFrom } from './crypto.ts';
import { linkIn, type Link } from './link.ts';
import type { Plain } from './merge.ts';
import { SyncError, type Status, type Sync } from './sync.ts';

export interface SyncUiOptions {
  sync: Sync;
  /** What the app holds now, whether or not sync is on. */
  current(): Plain;
  /** Differs whenever what the app holds does. */
  stamp(): string;
  isEmpty(data: Plain): boolean;
  /** What data contains, in words: "3 people, 41 doses". */
  describe(data: Plain): string;
  /** Puts this device's data together with what is shared; undefined if the person changed their mind. */
  combine?(mine: Plain, shared: Plain): Promise<Plain | undefined>;
  /** Sync is on: `sync.data` is now the app's data. It must call `sync.start`. */
  started(): void | Promise<void>;
  /** Sync is about to stop: the app stores `data` as its own, and throws if it cannot. */
  stopped(data: Plain): void | Promise<void>;
  /** Saves a copy to a file, before something that cannot be undone. */
  exportCopy(): void;
}

const MESSAGES: Record<string, string> = {
  code: 'That code is not right. Check it, or copy the link again.',
  paste: 'There is no link or code to paste. Copy it first, or put it in the box yourself.',
  used: 'This link was already used by another device. On the other device, tap “Don’t add”, then make a new link.',
  missing: 'This link or code no longer works. Make a new one.',
  moved: 'This code has been replaced by a newer one.',
  deleted: 'What was shared has been deleted.',
  update: 'This is from a newer version of the app. Close the app, open it again, and retry.',
  'no-invite': 'That invite is not right, or has been used, or has expired. Check it, or ask for another.',
  full: 'There is no room left. Nothing was changed.',
  added: 'That device had already been added. If you did not mean to add it, remove it from the list.',
  refused: 'That device had already been refused. To add it, make a new link.',
  unsafe: 'That device cannot be added with this link. Make a new one.',
};
const explain = (error: unknown) =>
  error instanceof SyncError ? (MESSAGES[error.code] ?? 'That did not work. Try again.') : 'That did not work. Check that this device is online and has free space, then try again.';

const ago = (at: number | undefined, now: number): string => {
  if (at === undefined) return 'not yet heard from';
  const minutes = Math.round((now - at) / 60_000);
  if (minutes < 6) return 'in the last few minutes';
  const format = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });
  if (minutes < 60) return format.format(-minutes, 'minute');
  if (minutes < 60 * 36) return format.format(-Math.round(minutes / 60), 'hour');
  return format.format(-Math.round(minutes / 1440), 'day');
};
const clock = (at: number) => new Date(at).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });

/** One sentence on where things stand. */
export function describeStatus(status: Status, now = Date.now()): string {
  const unsent = status.unsent ? ` ${status.unsent === 1 ? '1 change is' : `${status.unsent} changes are`} waiting to be sent.` : '';
  if (status.saving) return 'Saving…';
  switch (status.state) {
    case 'off':
      return 'Sync is off. Everything is on this device only.';
    case 'current':
      return `Up to date.${unsent}`;
    case 'behind':
      return `${status.at ? `Not up to date since ${clock(status.at)}.` : now ? 'Not checked yet.' : ''}${unsent}`;
    case 'blocked':
      if (status.why === 'update') return 'There are changes from a newer version of the app. Close the app and open it again to update it.';
      if (status.why === 'full') return `The shared space is full, so changes are not being sent.${unsent}`;
      return 'Some shared data could not be read. Nothing on this device has been lost.';
    case 'moved':
      return status.moved?.removed ? `${status.moved.by} removed ${status.moved.removed}.` : `${status.moved?.by ?? 'Another device'} changed the key.`;
    case 'ended':
      if (status.why === 'deleted') return 'The shared copy was deleted from another device. This device still has everything.';
      if (status.why === 'removed') return 'This device was removed, so it no longer syncs. It still has what it had.';
      return 'The shared copy can no longer be found. This device still has everything, and will carry on if the shared copy comes back.';
  }
}

/** A link that was pasted, or a code that was typed. Their lengths tell the two kinds of code apart. */
export function readLink(text: string): Link {
  const invite = inviteFrom(text);
  return linkIn(text) ?? (invite ? { invite } : fromCode(text, 10) ? { join: text } : {});
}
const guessName = () => {
  const agent = navigator.userAgent;
  const kind = /iPhone/.test(agent) ? 'iPhone' : /iPad/.test(agent) ? 'iPad' : /Android/.test(agent) ? 'Android phone' : /Mac/.test(agent) ? 'Mac' : /CrOS/.test(agent) ? 'Chromebook' : 'computer';
  return `My ${kind}`;
};

/** Fills `section`, which should already have its heading. `update` is for each new status. */
export function showSync(section: HTMLElement, options: SyncUiOptions, link: Link = {}): { update(): void; follow(link: Link): void } {
  const { sync } = options;
  const state = make('p');
  state.setAttribute('role', 'status');
  const message = make('p');
  message.setAttribute('role', 'alert');
  const content = make('div');
  section.append(state, message, content);
  let screen = '';
  let busy = false;
  /** What to say while sync has the data, and the app does not yet. It must not seem to be up to date. */
  let settling = '';
  const settle = async (text: string, work: () => Promise<unknown>) => {
    settling = text;
    try {
      await work();
    } finally {
      settling = '';
    }
  };

  const attempt = async (work: () => Promise<unknown>) => {
    if (busy) return;
    busy = true;
    message.textContent = '';
    section.setAttribute('aria-busy', 'true');
    try {
      await work();
    } catch (error) {
      if (!(error instanceof SyncError)) console.warn(error);
      message.textContent = explain(error);
    } finally {
      busy = false;
      section.removeAttribute('aria-busy');
      render(true);
    }
  };
  const button = (text: string, work: () => Promise<unknown>, className = '') => {
    const element = make('button', { type: 'button', textContent: text, className });
    element.addEventListener('click', () => void attempt(work));
    return element;
  };
  const field = (label: string, properties: Partial<HTMLInputElement>) => {
    const input = make('input', { type: 'text', autocomplete: 'off', spellcheck: false, ...properties });
    return { input, label: make('label', {}, `${label} `, input) };
  };
  const paragraph = (...children: (Node | string)[]) => make('p', {}, ...children);

  /** The app stores its own copy first: if that fails, nothing has been lost. */
  const stop = async () => {
    await options.stopped(sync.data);
    await sync.leave();
  };

  // ── Off ──────────────────────────────────────────────────────────────────

  let waiting: { digits: string; timer: ReturnType<typeof setTimeout> | undefined } | undefined;

  /** What joining would replace is offered as a file, or combined. */
  const beforeJoining = async (): Promise<'replace' | 'combine' | undefined> => {
    const mine = options.current();
    if (options.isEmpty(mine)) return 'replace';
    if (options.combine && (await ask('Combine with what is on this device?', [`This device has ${options.describe(mine)}.`], 'Combine', 'Do not combine'))) return 'combine';
    const agreed = await ask('Replace what is on this device?', [`${options.describe(mine)} will be replaced by the shared data. A copy will be saved to a file first.`], 'Save a copy and replace');
    if (!agreed) return undefined;
    options.exportCopy();
    return 'replace';
  };
  /** What was agreed, and what the app held then. */
  let plan: { how: 'replace' | 'combine'; stamp: string } | undefined;
  const makePlan = async () => {
    const stamp = options.stamp();
    const how = await beforeJoining();
    plan = how && { how, stamp };
    return plan;
  };
  const joined = async () => {
    // More can be entered at any time until sync has the data, and it was not agreed to replace that.
    for (let combined: string | undefined; plan!.stamp !== options.stamp() || (plan!.how === 'combine' && combined !== plan!.stamp); ) {
      if (plan!.stamp !== options.stamp()) {
        if (await makePlan()) continue;
        await sync.leave();
        message.textContent = 'Sync is off. What is on this device was not changed.';
        return;
      }
      combined = plan!.stamp;
      const both = await options.combine!(options.current(), sync.data);
      if (both) await sync.save(both);
      else options.exportCopy();
    }
    await options.started();
  };
  const poll = async () => {
    const mine = waiting;
    if (!mine) return;
    try {
      const result = await sync.finishJoining();
      if (waiting !== mine) {
        // Cancelled just too late to stop it.
        if (result === 'joined') await attempt(() => sync.leave());
        return;
      }
      if (result === 'joined') {
        // Still waiting until the app has the data, or it would seem to have joined.
        return void (await attempt(() => settle('Joining…', joined).finally(() => (waiting = undefined))));
      }
      if (result === 'refused') {
        waiting = undefined;
        message.textContent = 'The other device did not add this one.';
        render(true);
        return;
      }
    } catch (error) {
      if (waiting === mine) message.textContent = explain(error);
    }
    if (waiting === mine) mine.timer = setTimeout(poll, 3000);
  };
  const join = async (code: string, name: string) => {
    if (!(await makePlan())) return;
    waiting = { digits: await sync.join(code, name), timer: undefined };
    void poll();
  };

  const showOff = () => {
    if (waiting) {
      content.append(
        paragraph('On the other device, check that it shows:'),
        make('p', { className: 'sync-digits', textContent: waiting.digits.split('').join(' ') }),
        paragraph('Then tap “Add” there. You can leave this open; there is no hurry.'),
        button('Cancel', async () => {
          clearTimeout(waiting?.timer);
          waiting = undefined;
          await sync.stopJoining();
          if (sync.on) await sync.leave();
        }),
      );
      return;
    }
    const name = field('Name for this device', { value: guessName(), maxLength: 60, required: true });
    const named = () => name.input.value.trim() || guessName();
    if (link.invite) {
      const { invite } = link;
      content.append(
        paragraph('You have an invite to turn on sync. What is on this device will be encrypted before it is sent, so only your devices can read it.'),
        paragraph(name.label),
        button('Turn on sync', async () => {
          await settle('Turning on sync…', async () => {
            await sync.create(invite, named(), options.current());
            delete link.invite;
            // What was entered while it was being set up.
            for (let stamp: string | undefined; stamp !== options.stamp(); ) {
              stamp = options.stamp();
              await sync.save(options.current());
            }
            await options.started();
          });
        }),
        ' ',
        button('Cancel', async () => void delete link.invite),
      );
      return;
    }
    if (link.join) {
      const code = link.join;
      content.append(
        paragraph('You have followed a link to share data with another device.'),
        paragraph(name.label),
        button('Join', async () => {
          await join(code, named());
          delete link.join;
        }),
        ' ',
        button('Cancel', async () => void delete link.join),
      );
      return;
    }
    const pasted = field('Link or code', { inputMode: 'text', autocapitalize: 'characters' });
    const follow = (text: string, otherwise = 'code') => {
      const found = readLink(text.trim());
      if (!found.join && !found.invite) throw new SyncError(otherwise);
      Object.assign(link, found);
    };
    const enter = button('Continue', async () => follow(pasted.input.value));
    pasted.input.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter') return;
      event.preventDefault();
      enter.click();
    });
    const recovery = field('Recovery code', {});
    content.append(
      paragraph('To share with a device that already syncs, open Sync there and choose “Add a device”. To start, you need an invite. Open the link you get, or put the link or its code here.'),
      paragraph(pasted.label),
      paragraph(
        enter,
        // One tap, for an installed iPhone app, where a link opens in Safari instead.
        ...(navigator.clipboard && 'readText' in navigator.clipboard ? [' ', button('Paste', async () => follow(await navigator.clipboard.readText().catch(() => ''), 'paste'))] : []),
      ),
      make(
        'details',
        {},
        make('summary', { textContent: 'I have lost my other devices' }),
        paragraph(recovery.label),
        paragraph(name.label),
        button('Recover', async () => {
          if (!(await makePlan())) return;
          await settle('Joining…', async () => {
            await sync.recover(recovery.input.value, named());
            await joined();
          });
        }),
      ),
    );
  };

  // ── On ───────────────────────────────────────────────────────────────────

  let made: string | undefined;
  const showOn = (status: Status) => {
    for (const { code, name, digits } of status.requests) {
      content.append(
        make(
          'div',
          { className: 'sync-request' },
          paragraph(`Add ${name}? It should show:`),
          make('p', { className: 'sync-digits', textContent: digits.split('').join(' ') }),
          button('Don’t add', () => sync.answer(code, false)),
          ' ',
          button('Add', () => sync.answer(code, true)),
        ),
      );
    }
    if (!status.codeSaved) {
      content.append(
        paragraph(make('strong', { textContent: 'Save your recovery code. ' }), 'Without it, if you lose every device, nobody can get your data back.'),
        button('Show recovery code', showCode),
      );
    }
    const list = make('ul', { className: 'sync-devices' });
    for (const device of status.devices) {
      const item = make('li', {}, make('strong', { textContent: device.name }), device.me ? ' (this device)' : ` – last heard from: ${ago(device.heard, Date.now())}`);
      if (!device.me) {
        const remove = button('Remove', async () => {
          const agreed = await ask(`Remove ${device.name}?`, ['It keeps what it already has, but gets nothing new.', 'Your other devices will ask once whether to continue. The recovery code will change.'], 'Remove');
          if (agreed) await sync.changeKey(device.id);
        });
        remove.setAttribute('aria-label', `Remove ${device.name}`);
        item.append(' ', remove);
      }
      list.append(item);
    }
    content.append(make('h3', { textContent: 'Devices' }), list);
    if (made) {
      const url = `${location.origin}${location.pathname}#join=${made}`;
      const shown = field('Link', { value: url, readOnly: true });
      shown.input.addEventListener('focus', () => shown.input.select());
      content.append(
        paragraph('Send this link to the other device. It works once, for a day. Then come back here to let it in.'),
        paragraph(shown.label),
        ...('share' in navigator ? [button('Share link', () => navigator.share({ url }).catch(() => {})), ' '] : []),
        button('Copy link', async () => {
          await navigator.clipboard.writeText(url);
          state.textContent = 'Link copied.';
        }),
        paragraph(`Or type this code there: ${made.match(/.{4}/g)!.join(' ')}`),
      );
    } else {
      content.append(
        button('Add a device', async () => {
          made = await sync.invite();
          const mine = made;
          // Look more often while someone is waiting.
          const look = async () => {
            if (made !== mine || !section.isConnected) return;
            await sync.step();
            setTimeout(look, 4000);
          };
          setTimeout(look, 4000);
        }),
      );
    }
    content.append(
      make(
        'details',
        {},
        make('summary', { textContent: 'More' }),
        paragraph(button('Show recovery code', showCode)),
        paragraph(
          button('Make deleted data unreadable', async () => {
            const body = ['Deleted records stay on the sync service, encrypted, for about 30 days. This changes the key, so that they can no longer be read once every device has continued.', 'Your other devices will ask once whether to continue. The recovery code will change.'];
            if (await ask('Change the key?', body, 'Change the key')) await sync.changeKey();
          }),
        ),
        paragraph(button('Stop syncing on this device', leave)),
        paragraph(
          button(
            'Delete the shared copy',
            async () => {
              const body = ['All devices will stop syncing. Each keeps its own copy until deleted there.'];
              if (!(await ask('Delete the shared copy?', body, 'Delete'))) return;
              await sync.deleteEverywhere();
              await stop();
            },
            'danger',
          ),
        ),
      ),
    );
  };
  const leave = async () => {
    const { unsent } = sync.status;
    const body = ['Everything stays on this device, and other devices are not affected.'];
    if (unsent && !(await sync.step())) body.push('Some changes made here have not been sent, and the others will not get them.');
    if (await ask('Stop syncing on this device?', body, 'Stop syncing')) await stop();
  };
  const showCode = async () => {
    const code = await sync.recoveryCode();
    const body = [code, 'Print it, or keep it in a password manager. Anyone who has it can read everything.'];
    if (await ask('Recovery code', body, 'I have saved it', 'Not yet')) await sync.confirmCodeSaved();
  };

  // ── Drawing ──────────────────────────────────────────────────────────────

  function render(force = false) {
    const { status } = sync;
    const text = status.state === 'off' ? describeStatus(status) : settling || (waiting ? 'Joining…' : describeStatus(status));
    // Rewritten only when it differs, so that a screen reader does not repeat it.
    if (state.textContent !== text) state.textContent = text;
    const now = JSON.stringify([status.state, status.devices.map((d) => [d.id, d.name, ago(d.heard, Date.now())]), status.requests, status.codeSaved, made, waiting?.digits, link]);
    if (busy || (!force && now === screen)) return;
    if (made && status.devices.length && !status.requests.length && screen.includes('"digits"')) made = undefined;
    // Do not take a button away from under someone's finger or keyboard for nothing.
    const focused = content.contains(document.activeElement) ? (document.activeElement as HTMLElement).textContent : undefined;
    const opened = [...content.querySelectorAll('details')].map((d) => d.open);
    screen = now;
    content.replaceChildren();
    if (status.state === 'off' || waiting) showOff();
    else if (status.state === 'moved') {
      content.append(
        paragraph('Continue to keep syncing with the others. If you did not expect this, ask them first.'),
        button('Continue', () => sync.accept()),
        ' ',
        button('Stop syncing on this device', leave),
      );
    } else if (status.state === 'ended') {
      content.append(
        button('Keep what is on this device', async () => await stop()),
        paragraph('You can delete it afterwards, with “Delete everything”.'),
      );
    } else showOn(status);
    content.querySelectorAll('details').forEach((d, i) => (d.open = opened[i] ?? false));
    if (focused) [...content.querySelectorAll('button')].find((b) => b.textContent === focused)?.focus();
  }

  render(true);
  void sync.joining().then((code) => {
    // The app was closed while waiting to be let in.
    if (code && !sync.on && !link.join) {
      link.join = code;
      render(true);
    }
  });
  return {
    update: () => render(),
    /** A link opened while the app was already open. */
    follow(found) {
      if (sync.on) message.textContent = 'This device already syncs. To join something else, stop syncing here first.';
      else Object.assign(link, found);
      render(true);
    },
  };
}
