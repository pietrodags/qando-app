import {
  Component,
  DestroyRef,
  computed,
  inject,
  input,
  model,
  output,
  signal,
} from '@angular/core';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';

/** What is used of the browser's speech recognizer (the Web Speech API). */
interface Recognizer extends EventTarget {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  start(): void;
  abort(): void;
}

type RecognizerMaker = new () => Recognizer;

const HEARD_MS = 600;
const UNANSWERED_MS = 10_000;

function recognizerOfBrowser(): RecognizerMaker | undefined {
  return (Reflect.get(window, 'SpeechRecognition') ??
    Reflect.get(window, 'webkitSpeechRecognition')) as RecognizerMaker | undefined;
}

/** Everything heard so far of the utterance, which the browser gives in pieces. */
function wordsOf(heard: Event): string {
  const pieces = (heard as SpeechRecognitionEvent).results;
  return Array.from(pieces, (piece) => piece[0]?.transcript ?? '')
    .join('')
    .trim();
}

@Component({
  selector: 'app-dictation',
  imports: [TranslocoPipe],
  styleUrl: './dictation.scss',
  templateUrl: './dictation.html',
})
export class Dictation {
  /** The text the words heard are written in. */
  readonly text = model.required<string>();
  /** The most characters the text takes. */
  readonly max = input.required<number>();
  /** The browser refused the microphone. */
  readonly denied = output();

  private readonly transloco = inject(TranslocoService);

  protected readonly recognizer = recognizerOfBrowser();
  protected readonly listening = signal(false);
  protected readonly hearing = signal(false);
  protected readonly name = computed<string>(() =>
    this.listening() ? 'create.phrase.stopDictation' : 'create.phrase.dictate',
  );

  private letGo: () => void = () => undefined;

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      this.stop();
    });
  }

  /** Stops listening; what was heard stays written. Nothing to do at rest. */
  stop(): void {
    this.letGo();
  }

  protected pressed(make: RecognizerMaker): void {
    if (this.listening()) this.stop();
    else this.listen(new make());
  }

  private listen(recognizer: Recognizer): void {
    recognizer.lang = this.transloco.translate('create.phrase.spoken');
    recognizer.interimResults = true;
    recognizer.continuous = false;

    const before = this.text().trimEnd();
    // Whatever the recognizer says once it is let go is not heard.
    const session = new AbortController();
    const heard = { signal: session.signal };
    let quiet: ReturnType<typeof setTimeout> | undefined;
    const unanswered = setTimeout(() => {
      this.stop();
    }, UNANSWERED_MS);
    this.letGo = (): void => {
      session.abort();
      clearTimeout(unanswered);
      clearTimeout(quiet);
      recognizer.abort();
      this.listening.set(false);
      this.hearing.set(false);
    };

    recognizer.addEventListener(
      'start',
      () => {
        clearTimeout(unanswered);
      },
      heard,
    );
    recognizer.addEventListener(
      'result',
      (result) => {
        clearTimeout(unanswered);
        const written = [before, wordsOf(result)].filter((part) => part !== '').join(' ');
        this.text.set(written.slice(0, this.max()));
        this.hearing.set(true);
        clearTimeout(quiet);
        quiet = setTimeout(() => {
          this.hearing.set(false);
        }, HEARD_MS);
      },
      heard,
    );
    recognizer.addEventListener(
      'error',
      (failure) => {
        const why = (failure as SpeechRecognitionErrorEvent).error;
        this.stop();
        if (why === 'not-allowed' || why === 'service-not-allowed') this.denied.emit();
      },
      heard,
    );
    recognizer.addEventListener(
      'end',
      () => {
        this.stop();
      },
      heard,
    );

    this.listening.set(true);
    recognizer.start();
  }
}
