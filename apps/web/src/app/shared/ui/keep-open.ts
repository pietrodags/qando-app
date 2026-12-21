/**
 * Keeps an open modal `dialog` open, whatever the browser is asked (Escape, back on an Android
 * phone), until what it returns is called. Cancelling its `cancel` event is not enough: of several
 * requests in a row, a browser lets a page refuse only the first.
 */
export function keepOpen(dialog: HTMLDialogElement): () => void {
  if (!('closedBy' in dialog)) return stopEscape();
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

/** For the browsers with that limit and no `closedby`: Chrome before 134. */
function stopEscape(): () => void {
  const stop = (event: KeyboardEvent): void => {
    if (event.key === 'Escape') event.preventDefault();
  };
  // As it goes down, before anything in the page can keep it to itself.
  document.addEventListener('keydown', stop, { capture: true });
  return () => {
    document.removeEventListener('keydown', stop, { capture: true });
  };
}

// TypeScript's DOM types do not have it.
interface CloseWatcher {
  onclose: (() => void) | null;
  destroy(): void;
}

type WindowWithCloseWatcher = Window & { readonly CloseWatcher?: new () => CloseWatcher };
