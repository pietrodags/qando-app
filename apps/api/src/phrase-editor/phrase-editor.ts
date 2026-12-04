import { keepsWhen } from '@qando/date-reader';

/**
 * Port to the language model. Rejects when the model cannot be reached, refuses or answers nothing
 * that can be read, with an error that may quote the phrase; `signal` aborts when the answer is no
 * longer waited for.
 */
export type CopyEdit = (phrase: string, signal: AbortSignal) => Promise<string>;

export class CopyEditRefused extends Error {
  constructor(readonly status: number) {
    super(`The model's service answered ${String(status)}`);
  }
}

/** Always resolves: with the edited phrase, or with the same one. */
export type EditPhrase = (phrase: string) => Promise<string>;

/** Never the phrase, the edit or the error, which may quote them. */
export interface PhraseEditLogEntry {
  readonly level: 'warn';
  readonly message: 'Phrase not edited';
  readonly reason: 'timedOut' | 'failed' | 'discarded';
  /** The HTTP status of a refusal. */
  readonly status?: number;
}

/** The model usually answers in under a second. */
const limitMs = 3_000;

/**
 * The model is never trusted: its edit is answered only when it comes within the time limit and
 * still says when as the phrase does (`keepsWhen`); otherwise the phrase is read as written, as
 * with no model (`undefined`: no key is set).
 */
export function phraseEditor(
  copyEdit: CopyEdit | undefined,
  log: (entry: PhraseEditLogEntry) => void,
): EditPhrase {
  const notEdited = (entry: Pick<PhraseEditLogEntry, 'reason' | 'status'>) => {
    log({ level: 'warn', message: 'Phrase not edited', ...entry });
  };
  return async (phrase) => {
    if (!copyEdit) return phrase;
    const limit = new AbortController();
    const timer = setTimeout(() => {
      limit.abort();
    }, limitMs);
    const timedOut = new Promise<never>((_, reject) => {
      limit.signal.addEventListener('abort', reject);
    });
    try {
      const edited = await Promise.race([copyEdit(phrase, limit.signal), timedOut]);
      if (keepsWhen(phrase, edited)) return edited;
      notEdited({ reason: 'discarded' });
    } catch (error) {
      if (limit.signal.aborted) notEdited({ reason: 'timedOut' });
      else if (error instanceof CopyEditRefused)
        notEdited({ reason: 'failed', status: error.status });
      else notEdited({ reason: 'failed' });
    } finally {
      clearTimeout(timer);
    }
    return phrase;
  };
}
