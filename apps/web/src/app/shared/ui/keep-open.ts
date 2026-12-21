/**
 * Keeps an open modal `dialog` open, however many times the browser is asked to close it (Escape,
 * back on an Android phone), until what it returns is called. Cancelling its `cancel` events is
 * not enough: of several in a row, a browser lets a page cancel only the first. In Chrome 126 to
 * 133, which know no `closedby`, a few backs in a row still close it (`takeCloseRequests`).
 */
export function keepOpen(dialog: HTMLDialogElement): () => void {
  const releases = [
    takeCloseRequests(),
    'closedBy' in dialog ? closeByNothing(dialog) : refuseRequests(dialog),
  ];
  return () => {
    for (const release of releases) release();
  };
}

/**
 * With `closedby`, back on an Android phone would leave the page if nothing took it. Without it,
 * only the first few in a row are taken here in the dialog's place; then one closes both.
 */
function takeCloseRequests(): () => void {
  const { CloseWatcher } = window as WindowWithCloseWatcher;
  if (!CloseWatcher) return () => undefined;
  let watcher: CloseWatcher;
  const watch = (): void => {
    watcher = new CloseWatcher();
    // It takes one request.
    watcher.onclose = watch;
  };
  watch();
  return () => {
    watcher.destroy();
  };
}

function closeByNothing(dialog: HTMLDialogElement): () => void {
  dialog.setAttribute('closedby', 'none');
  return () => {
    dialog.removeAttribute('closedby');
  };
}

function refuseRequests(dialog: HTMLDialogElement): () => void {
  const refuse = (event: Event): void => {
    event.preventDefault();
  };
  const stopEscape = (event: KeyboardEvent): void => {
    if (event.key === 'Escape') event.preventDefault();
  };
  dialog.addEventListener('cancel', refuse);
  // As it goes down, before anything in the page can keep it to itself.
  document.addEventListener('keydown', stopEscape, { capture: true });
  return () => {
    dialog.removeEventListener('cancel', refuse);
    document.removeEventListener('keydown', stopEscape, { capture: true });
  };
}

// TypeScript's DOM types do not have it.
interface CloseWatcher {
  onclose: (() => void) | null;
  destroy(): void;
}

type WindowWithCloseWatcher = Window & { readonly CloseWatcher?: new () => CloseWatcher };
