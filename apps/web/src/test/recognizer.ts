export class TestRecognizer extends EventTarget {
  lang = '';
  interimResults = false;
  continuous = true;
  state: 'made' | 'started' | 'aborted' = 'made';

  start(): void {
    this.state = 'started';
  }

  abort(): void {
    this.state = 'aborted';
  }

  listens(): void {
    this.dispatchEvent(new Event('start'));
  }

  /** `pieces`: everything said so far, as the browser gives it with each result. */
  hears(...pieces: string[]): void {
    const results = pieces.map((transcript) => [{ transcript }]);
    this.dispatchEvent(Object.assign(new Event('result'), { results }));
  }

  /** `error`: the browser's reason (`not-allowed`, `no-speech`, `network`…). */
  fails(error: string): void {
    this.dispatchEvent(Object.assign(new Event('error'), { error }));
  }

  ends(): void {
    this.dispatchEvent(new Event('end'));
  }
}

export type TestRecognizers = readonly TestRecognizer[];

/**
 * `name`: Chrome and Safari have the prefixed one. Returns the recognizers the page makes from now
 * on, the first one first.
 */
export function installTestRecognizer(
  name: 'SpeechRecognition' | 'webkitSpeechRecognition' = 'SpeechRecognition',
): TestRecognizers {
  const made: TestRecognizer[] = [];
  Reflect.set(
    window,
    name,
    class extends TestRecognizer {
      constructor() {
        super();
        made.push(this);
      }
    },
  );
  return made;
}

export function removeTestRecognizer(): void {
  Reflect.deleteProperty(window, 'SpeechRecognition');
  Reflect.deleteProperty(window, 'webkitSpeechRecognition');
}
