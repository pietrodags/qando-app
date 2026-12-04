import { z } from 'zod';
import { instructions } from './instructions.js';
import { CopyEditRefused, type CopyEdit } from './phrase-editor.js';

export interface GeminiSettings {
  /** A key of the paid tier, whose requests Google does not use to improve its products. */
  readonly apiKey: string;
  /** Only a test names another place. */
  readonly baseUrl?: string;
}

const model = 'gemini-3.5-flash-lite';

/** Only the first candidate is read; the others are not checked. */
const answerOf = z.object({
  candidates: z.tuple(
    [z.object({ content: z.object({ parts: z.array(z.object({ text: z.string() })) }) })],
    z.unknown(),
  ),
});
const editOf = z.object({ phrase: z.string().trim().min(1) });

/**
 * One request per phrase, never tried again. The phrase is the organizer's text, so it travels as
 * data, apart from the instructions; `store: false` asks Google not to keep the request.
 */
export function geminiEditor({
  apiKey,
  baseUrl = 'https://generativelanguage.googleapis.com',
}: GeminiSettings): CopyEdit {
  return async (phrase, signal) => {
    const response = await fetch(`${baseUrl}/v1beta/models/${model}:generateContent`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: instructions }] },
        contents: [{ role: 'user', parts: [{ text: JSON.stringify({ phrase }) }] }],
        generationConfig: {
          temperature: 0,
          responseMimeType: 'application/json',
          responseSchema: {
            type: 'OBJECT',
            properties: { phrase: { type: 'STRING' } },
            required: ['phrase'],
          },
        },
        store: false,
      }),
      signal,
    });
    if (!response.ok) throw new CopyEditRefused(response.status);
    const [candidate] = answerOf.parse(await response.json()).candidates;
    const written = candidate.content.parts.map((part) => part.text).join('');
    return editOf.parse(JSON.parse(written)).phrase;
  };
}
