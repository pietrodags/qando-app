/**
 * Keeps an open modal `dialog` open, however many times the browser is asked to close it (Escape,
 * back on an Android phone), until what it returns is called. Cancelling its `cancel` events is
 * not enough: of several in a row, a browser lets a page cancel only the first. So a second back
 * still closes it in Chrome 126 to 133, which know no `closedby`.
 */
export function keepOpen(dialog: HTMLDialogElement): () => void {
  if (!('closedBy' in dialog)) return refuseRequests(dialog);
  dialog.setAttribute('closedby', 'none');
  const stop = takeCloseRequests();
  return () => {
    stop();
    dialog.removeAttribute('closedby');
  };
}

/** Untaken, as the dialog no longer takes it, back on an Android phone would leave the page. */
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

/** Where `closedby` is not known: Escape is stopped before it asks the dialog anything. */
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
