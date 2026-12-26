// Small helpers for the kit's own sections.

export const make = <K extends keyof HTMLElementTagNameMap>(
  tag: K,
  properties: Partial<HTMLElementTagNameMap[K]> = {},
  ...children: (Node | string)[]
): HTMLElementTagNameMap[K] => {
  const element = document.createElement(tag);
  Object.assign(element, properties);
  element.append(...children);
  return element;
};

/** Asks in a modal dialog. The first button, which is safe, gets the focus. */
export function ask(title: string, body: string[], action: string, other = 'Cancel'): Promise<boolean> {
  return new Promise((resolve) => {
    const heading = make('h2', { id: 'data-dialog-title', textContent: title });
    const cancel = make('button', { type: 'button', textContent: other, autofocus: true });
    const go = make('button', { type: 'button', textContent: action, className: 'danger' });
    const dialog = make('dialog', {}, heading, ...body.map((text) => make('p', { textContent: text })), cancel, ' ', go);
    dialog.setAttribute('aria-labelledby', heading.id);
    let agreed = false;
    cancel.addEventListener('click', () => dialog.close());
    go.addEventListener('click', () => {
      agreed = true;
      dialog.close();
    });
    dialog.addEventListener('close', () => {
      dialog.remove();
      resolve(agreed);
    });
    document.body.append(dialog);
    dialog.showModal();
  });
}
