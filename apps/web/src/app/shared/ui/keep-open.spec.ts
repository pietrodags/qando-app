import { keepOpen } from './keep-open';

class Watcher {
  static readonly active: Watcher[] = [];
  onclose: (() => void) | null = null;

  constructor() {
    Watcher.active.push(this);
  }

  destroy(): void {
    const at = Watcher.active.indexOf(this);
    if (at >= 0) Watcher.active.splice(at, 1);
  }

  asked(): void {
    this.destroy();
    this.onclose?.();
  }
}

function pressed(key: string): KeyboardEvent {
  const press = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
  document.body.dispatchEvent(press);
  return press;
}

describe('keepOpen', () => {
  let dialog: HTMLDialogElement;
  let letGo: (() => void) | undefined;

  function keep(): void {
    letGo = keepOpen(dialog);
  }

  beforeEach(() => {
    dialog = document.createElement('dialog');
    letGo = undefined;
  });

  afterEach(() => {
    letGo?.();
    vi.unstubAllGlobals();
    Watcher.active.length = 0;
  });

  describe('in a browser that can be told that nothing closes a dialog', () => {
    beforeEach(() => {
      Object.defineProperty(dialog, 'closedBy', { value: 'closerequest' });
    });

    it('says so until it lets go', () => {
      keep();
      expect(dialog.getAttribute('closedby')).toBe('none');

      letGo!();
      expect(dialog.hasAttribute('closedby')).toBe(false);
    });

    it('takes every request to close itself, so that back never leaves the page', () => {
      vi.stubGlobal('CloseWatcher', Watcher);
      keep();

      for (let request = 0; request < 3; request++) {
        expect(Watcher.active).toHaveLength(1);
        Watcher.active[0]!.asked();
      }
      expect(Watcher.active).toHaveLength(1);

      letGo!();
      expect(Watcher.active).toHaveLength(0);
    });

    it('leaves the keys alone', () => {
      keep();

      expect(pressed('Escape').defaultPrevented).toBe(false);
    });
  });

  describe('in an older browser', () => {
    it('stops Escape until it lets go', () => {
      keep();
      expect(pressed('Escape').defaultPrevented).toBe(true);
      expect(pressed('Escape').defaultPrevented).toBe(true);

      letGo!();
      expect(pressed('Escape').defaultPrevented).toBe(false);
    });

    it('takes the requests to close itself too, where the browser lets it', () => {
      vi.stubGlobal('CloseWatcher', Watcher);
      keep();
      Watcher.active[0]!.asked();
      expect(Watcher.active).toHaveLength(1);

      letGo!();
      expect(Watcher.active).toHaveLength(0);
    });

    it('refuses what the browser asks the dialog until it lets go', () => {
      const asked = (): boolean => !dialog.dispatchEvent(new Event('cancel', { cancelable: true }));
      keep();
      expect(asked()).toBe(true);

      letGo!();
      expect(asked()).toBe(false);
    });

    it('stops Escape though the content keeps the key to itself', () => {
      const field = document.createElement('input');
      field.addEventListener('keydown', (event) => {
        event.stopPropagation();
      });
      document.body.append(field);
      keep();

      const press = new KeyboardEvent('keydown', {
        key: 'Escape',
        bubbles: true,
        cancelable: true,
      });
      field.dispatchEvent(press);
      field.remove();

      expect(press.defaultPrevented).toBe(true);
    });

    it('stops no other key', () => {
      keep();

      expect(pressed('Tab').defaultPrevented).toBe(false);
    });
  });
});
