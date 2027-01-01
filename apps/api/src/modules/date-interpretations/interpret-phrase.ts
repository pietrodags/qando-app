import type { DateInterpretation } from '@qando/contracts/date-interpretations';
import { readDates } from '@qando/date-reader';
import type { EditPhrase } from '../../phrase-editor/phrase-editor.js';
import { heldReading } from './held-reading.js';

export interface PhraseToInterpret {
  readonly text: string;
  /** A name `Intl` knows: today and the time now are taken in it. */
  readonly timeZone: string;
  /** The region of the writer's language ("ES", "US"…), which orders a date in figures. */
  readonly region?: string | undefined;
  /**
   * The wizard asks for it: people type and dictate as they speak. With a phrase already well
   * written (an assistant's) the language model is not asked.
   */
  readonly copyEdit: boolean;
}

/** Every phrase gets an answer; what is not understood is said in it. */
export type InterpretPhrase = (phrase: PhraseToInterpret) => Promise<DateInterpretation>;

export function phraseInterpreter(editPhrase: EditPhrase, now: () => Date): InterpretPhrase {
  return async ({ text, timeZone, region, copyEdit }) => {
    const phrase = copyEdit ? await editPhrase(text) : text;
    return heldReading(
      readDates(phrase, {
        ...wallClock(now(), timeZone),
        ...(region !== undefined && { region }),
      }),
    );
  };
}

/** `YYYY-MM-DD` and `HH:MM`, midnight being 00:00. */
function wallClock(instant: Date, timeZone: string): { today: string; now: string } {
  return {
    // Canada writes its dates as ISO 8601 does.
    today: new Intl.DateTimeFormat('en-CA', { timeZone }).format(instant),
    now: new Intl.DateTimeFormat('en-GB', {
      timeZone,
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).format(instant),
  };
}
