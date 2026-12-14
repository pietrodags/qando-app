import { HttpErrorResponse } from '@angular/common/http';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideI18n } from '../../core/i18n/provide-i18n';
import { installHeights } from '../../../test/heights';
import { installTestScreen } from '../../../test/media-queries';
import { type MotionClock, installMotionClock } from '../../../test/motion-clock';
import { type TestResizeObserver, installResizeObserver } from '../../../test/resize-observer';
import { type CodeActions, CodeStep } from './code-step';
import { Motion } from './motion';

interface Pending<T> {
  readonly promise: Promise<T>;
  readonly resolve: (value: T) => void;
  readonly reject: (error: unknown) => void;
}

function pending<T>(): Pending<T> {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((resolved, rejected) => {
    resolve = resolved;
    reject = rejected;
  });
  return { promise, resolve, reject };
}

function refusal(code: string, extra: Record<string, unknown> = {}): HttpErrorResponse {
  return new HttpErrorResponse({
    status: 400,
    statusText: 'Error',
    error: { error: { code, message: 'x', details: [], ...extra } },
  });
}

function settle(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve));
}

describe('The motion of the code step', () => {
  let fixture: ComponentFixture<CodeStep>;
  let clock: MotionClock;
  let resizes: TestResizeObserver;
  let uses: Pending<undefined>[];

  const actions: CodeActions = {
    use: () => {
      const answer = pending<undefined>();
      uses.push(answer);
      return answer.promise;
    },
    send: () => pending<number>().promise,
  };

  beforeEach(async () => {
    TestBed.configureTestingModule({
      imports: [CodeStep],
      providers: [provideI18n()],
      // A part that leaves is held on the page by Angular's leave animations, off in tests by
      // default.
      animationsEnabled: true,
    });
    uses = [];
    installTestScreen();
    clock = installMotionClock();
    resizes = installResizeObserver();
    await TestBed.inject(Motion).load();
    TestBed.inject(Motion).curve.set('smooth');
    fixture = TestBed.createComponent(CodeStep);
    fixture.componentRef.setInput('email', 'ana@example.com');
    fixture.componentRef.setInput('resendAfterSeconds', 0);
    fixture.componentRef.setInput('actions', actions);
    fixture.componentRef.setInput('hintKey', 'signIn.code.hint');
    fixture.componentRef.setInput('checkingKey', 'signIn.code.checking');
    await pass();
  });

  afterEach(() => {
    clock.uninstall();
    resizes.uninstall();
    vi.restoreAllMocks();
  });

  function element(): HTMLElement {
    return fixture.nativeElement as HTMLElement;
  }

  function find(selector: string): HTMLElement | null {
    return element().querySelector<HTMLElement>(selector);
  }

  function partOf(selector: string): HTMLElement | null {
    return find(selector)?.parentElement ?? null;
  }

  function button(name: string): HTMLButtonElement | null {
    return (
      Array.from(element().querySelectorAll('button')).find(
        (candidate) => candidate.textContent.trim() === name,
      ) ?? null
    );
  }

  async function pass(): Promise<void> {
    await settle();
    await fixture.whenStable();
  }

  async function advance(ms: number): Promise<void> {
    clock.advance(ms);
    await pass();
  }

  async function type(value: string): Promise<void> {
    const field = element().querySelector('input');
    if (field === null) throw new Error('No field');
    field.value = value;
    field.dispatchEvent(new Event('input'));
    await pass();
  }

  async function refuse(error: unknown): Promise<void> {
    await type('482915');
    uses.at(-1)?.reject(error);
    await pass();
  }

  function expectGoing(part: HTMLElement | null): void {
    expect(part?.isConnected).toBe(true);
    expect(part?.inert).toBe(true);
    expect(part?.getAttribute('aria-hidden')).toBe('true');
  }

  it('changes the line under the field by cut where it keeps its height: the hint, the check, what it says', async () => {
    const hint = partOf('.hint');

    await type('482915');

    expect(hint?.isConnected).toBe(false);
    expect(find('.checking')).not.toBeNull();
    const checking = partOf('.checking');

    uses[0]?.reject(refusal('WRONG_CODE', { attemptsLeft: 4 }));
    await pass();

    expect(checking?.isConnected).toBe(false);
    expect(find('.error')?.textContent).toContain('Código incorrecto. Te quedan 4 intentos.');
  });

  it('crossfades the line under the field where its height changes', async () => {
    installHeights();
    find('.hint')?.setAttribute('data-height', '40');
    const hint = partOf('.hint');

    await type('482915');

    expectGoing(hint);
    expect(find('.checking')).not.toBeNull();
    await advance(400);
    expect(hint?.isConnected).toBe(false);
    uses[0]?.resolve(undefined);
  });

  it('unfolds "Enviar código nuevo" as the code turns void, and folds "Reenviar código"', async () => {
    const resend = button('Reenviar código');

    await refuse(refusal('CODE_EXPIRED'));

    expect(button('Enviar código nuevo')?.style.height).toBe('0px');
    expect(resend?.isConnected).toBe(true);
    expect(resend?.inert).toBe(true);
    await advance(400);
    expect(button('Enviar código nuevo')?.getAttribute('style') ?? '').toBe('');
    await vi.waitFor(() => {
      expect(resend?.isConnected).toBe(false);
    });
  });

  it('folds "Reintentar" as the code it would check again is no longer whole', async () => {
    await refuse(new Error('offline'));
    await advance(400);
    const retry = button('Reintentar');
    expect(retry?.getAttribute('style') ?? '').toBe('');

    await type('48291');

    expect(retry?.inert).toBe(true);
    await advance(400);
    await vi.waitFor(() => {
      expect(retry?.isConnected).toBe(false);
    });
  });
});
