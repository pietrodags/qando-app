import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideI18n } from '../../core/i18n/provide-i18n';
import { literalValues } from '../../../styles/token-usage';
import { installHeights } from '../../../test/heights';
import { installTestScreen } from '../../../test/media-queries';
import { type MotionClock, installMotionClock } from '../../../test/motion-clock';
import { type TestResizeObserver, installResizeObserver } from '../../../test/resize-observer';
import { restoreWindow, setWindow } from '../../../test/window-values';
import { AskFirstButton } from './ask-first-button';
import { Motion } from './motion';
import styles from './ask-first-button.scss' with { loader: 'text' };

describe('AskFirstButton', () => {
  let fixture: ComponentFixture<AskFirstButton>;
  let confirmed: number;

  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [AskFirstButton], providers: [provideI18n()] });
  });

  afterEach(() => {
    document.querySelector('.elsewhere')?.remove();
  });

  async function render(
    label = 'Limpiar selección',
    question = '¿Borrar todo?',
    words?: string,
  ): Promise<void> {
    fixture = TestBed.createComponent(AskFirstButton);
    fixture.componentRef.setInput('label', label);
    fixture.componentRef.setInput('question', question);
    if (words !== undefined) fixture.componentRef.setInput('words', words);
    confirmed = 0;
    fixture.componentInstance.confirmed.subscribe(() => confirmed++);
    await fixture.whenStable();
  }

  function host(): HTMLElement {
    return fixture.nativeElement as HTMLElement;
  }

  function trash(): HTMLButtonElement | null {
    return host().querySelector<HTMLButtonElement>('button.trash');
  }

  function buttons(): string[] {
    return [...host().querySelectorAll('button')].map(
      (each) => each.getAttribute('aria-label') ?? each.textContent.trim(),
    );
  }

  function answer(name: string): HTMLButtonElement {
    const found = [...host().querySelectorAll<HTMLButtonElement>('button.answer')].find(
      (each) => each.textContent.trim() === name,
    );
    if (!found) throw new Error(`No answer ${name}`);
    return found;
  }

  async function click(target: HTMLElement | null): Promise<void> {
    if (!target) throw new Error('Nothing to press');
    target.click();
    await fixture.whenStable();
  }

  async function escape(): Promise<void> {
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    await fixture.whenStable();
  }

  function elsewhere(): HTMLButtonElement {
    const other = document.createElement('button');
    other.className = 'elsewhere';
    document.body.append(other);
    return other;
  }

  it('is a trash named for screen readers and for the mouse resting on it', async () => {
    await render();

    expect(buttons()).toEqual(['Limpiar selección']);
    expect(trash()?.title).toBe('Limpiar selección');
    expect(trash()?.type).toBe('button');
    expect(trash()?.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
  });

  it('asks in the trash’s place before it clears, "No" taking the focus', async () => {
    await render();

    await click(trash());

    expect(confirmed).toBe(0);
    expect(buttons()).toEqual(['Sí', 'No']);
    expect(host().classList.contains('asking')).toBe(true);
    expect(document.activeElement).toBe(answer('No'));
    const group = host().querySelector('[role="group"]');
    expect(group?.getAttribute('aria-label')).toBe('¿Borrar todo?');
    expect(host().querySelector('.question')?.textContent.trim()).toBe('¿Borrar todo?');
    expect(host().querySelector('.question')?.getAttribute('aria-hidden')).toBe('true');
    expect(group?.contains(answer('Sí'))).toBe(true);
    expect(group?.contains(answer('No'))).toBe(true);
  });

  it('is named and asks as its page tells it', async () => {
    await render('Limpiar horarios', '¿Borrar?');

    expect(buttons()).toEqual(['Limpiar horarios']);
    expect(trash()?.title).toBe('Limpiar horarios');
    await click(trash());
    expect(host().querySelector('[role="group"]')?.getAttribute('aria-label')).toBe('¿Borrar?');
    expect(host().querySelector('.question')?.textContent.trim()).toBe('¿Borrar?');
  });

  it('keeps its two answers together, so that where there is no room they go under the question', async () => {
    await render();
    await click(trash());

    const answers = host().querySelector('.answers');
    expect(answers?.contains(answer('Sí'))).toBe(true);
    expect(answers?.contains(answer('No'))).toBe(true);
    expect(answers?.contains(host().querySelector('.question'))).toBe(false);
  });

  it('clears with "Sí", once, and the trash is back, with the focus', async () => {
    await render();
    await click(trash());

    await click(answer('Sí'));

    expect(confirmed).toBe(1);
    expect(buttons()).toEqual(['Limpiar selección']);
    expect(host().classList.contains('asking')).toBe(false);
    expect(document.activeElement).toBe(trash());
  });

  describe('with words', () => {
    function wordsButton(): HTMLButtonElement | null {
      return host().querySelector<HTMLButtonElement>('button.words');
    }

    it('shows them, and is named for screen readers by its label', async () => {
      await render('Desconectar Claude', '¿Desconectar?', 'Desconectar');

      expect(trash()).toBeNull();
      expect(wordsButton()?.textContent.trim()).toBe('Desconectar');
      expect(wordsButton()?.getAttribute('aria-label')).toBe('Desconectar Claude');
      expect(wordsButton()?.type).toBe('button');
      // Its words say what it does: nothing to show to the mouse resting on it.
      expect(wordsButton()?.hasAttribute('title')).toBe(false);
      expect(wordsButton()?.querySelector('svg')).toBeNull();
    });

    it('asks in its place, and gives the focus back to it with "Sí" and with "No"', async () => {
      await render('Desconectar Claude', '¿Desconectar?', 'Desconectar');

      await click(wordsButton());
      expect(buttons()).toEqual(['Sí', 'No']);
      expect(host().querySelector('[role="group"]')?.getAttribute('aria-label')).toBe(
        '¿Desconectar?',
      );
      await click(answer('No'));
      expect(confirmed).toBe(0);
      expect(document.activeElement).toBe(wordsButton());

      await click(wordsButton());
      await click(answer('Sí'));
      expect(confirmed).toBe(1);
      expect(document.activeElement).toBe(wordsButton());
    });
  });

  it('clears nothing with "No": the trash is back, with the focus', async () => {
    await render();
    await click(trash());

    await click(answer('No'));

    expect(confirmed).toBe(0);
    expect(buttons()).toEqual(['Limpiar selección']);
    expect(document.activeElement).toBe(trash());
  });

  it('takes the question away with Escape, as with "No"', async () => {
    await render();
    await click(trash());

    await escape();

    expect(confirmed).toBe(0);
    expect(buttons()).toEqual(['Limpiar selección']);
    expect(document.activeElement).toBe(trash());
  });

  it('leaves the focus where it is on an Escape with no question', async () => {
    await render();
    const other = elsewhere();
    other.focus();

    await escape();

    expect(document.activeElement).toBe(other);
    expect(buttons()).toEqual(['Limpiar selección']);
  });

  it('takes the question away on a press anywhere else, which keeps the focus it took', async () => {
    await render();
    await click(trash());
    const other = elsewhere();
    other.focus();

    await click(other);

    expect(confirmed).toBe(0);
    expect(buttons()).toEqual(['Limpiar selección']);
    expect(document.activeElement).toBe(other);
  });

  it('keeps the question on a press on its own text', async () => {
    await render();
    await click(trash());

    await click(host().querySelector<HTMLElement>('.question'));

    expect(buttons()).toEqual(['Sí', 'No']);
  });

  describe('with motion', () => {
    let clock: MotionClock;
    let resizes: TestResizeObserver;

    beforeEach(async () => {
      installTestScreen();
      installHeights();
      clock = installMotionClock();
      resizes = installResizeObserver();
      await TestBed.inject(Motion).load();
    });

    afterEach(() => {
      clock.uninstall();
      resizes.uninstall();
      vi.restoreAllMocks();
    });

    function ask(): HTMLElement {
      const found = host().querySelector<HTMLElement>('.ask');
      if (!found) throw new Error('No question');
      return found;
    }

    it('grows smoothly from the trash to its question, which fades in', async () => {
      await render();
      trash()?.setAttribute('data-height', '44');
      resizes.draw();

      await click(trash());
      ask().dataset['height'] = '84';
      expect(host().style.height).toBe('44px');
      expect(ask().style.opacity).toBe('0');

      clock.advance(200);
      expect(parseFloat(host().style.height)).toBeGreaterThan(54);
      expect(parseFloat(host().style.height)).toBeLessThan(84);
      // Its answers' shadows reach under the box's edge.
      expect(host().style.clipPath).toBe('');
      expect(ask().style.clipPath).toBe('');

      clock.advance(200);
      expect(host().style.height).toBe('');
      expect(ask().style.opacity).toBe('');
    });

    it('scrolls the page along for its question to end on the screen, the focus moving it no further', async () => {
      let scrolledTo = 0;
      setWindow('innerHeight', 768);
      setWindow('scrollY', () => scrolledTo);
      vi.spyOn(window, 'scrollTo').mockImplementation(((options: ScrollToOptions) => {
        scrolledTo = options.top ?? NaN;
      }) as typeof window.scrollTo);
      const focus = vi.spyOn(HTMLElement.prototype, 'focus');
      await render();
      host().dataset['top'] = '740';
      trash()?.setAttribute('data-height', '44');
      resizes.draw();
      // Measured as the question comes: what it shows is as tall as the question then.
      host().querySelector('.shown')?.setAttribute('data-height', '84');

      await click(trash());
      clock.advance(400);

      // 740 + 84 + 10 − 768.
      expect(scrolledTo).toBe(66);
      expect(focus).toHaveBeenCalledWith({ preventScroll: true });
      restoreWindow();
    });

    it('shrinks smoothly from the question back to the trash with "No"', async () => {
      await render();
      await click(trash());
      ask().dataset['height'] = '84';
      clock.advance(400);
      resizes.draw();

      await click(answer('No'));
      trash()?.setAttribute('data-height', '44');
      expect(host().style.height).toBe('84px');

      clock.advance(200);
      expect(parseFloat(host().style.height)).toBeLessThan(74);
      expect(parseFloat(host().style.height)).toBeGreaterThan(44);

      clock.advance(200);
      expect(host().style.height).toBe('');
    });

    it('grows from its words to its question as well', async () => {
      await render('Desconectar', '¿Desconectar?', 'Desconectar');
      host().querySelector('button.words')?.setAttribute('data-height', '40');
      resizes.draw();

      await click(host().querySelector('button.words'));
      ask().dataset['height'] = '84';

      expect(host().style.height).toBe('40px');
      expect(ask().style.opacity).toBe('0');
    });
  });

  it('is styled only with tokens', () => {
    expect(literalValues(styles)).toEqual([]);
  });
});
