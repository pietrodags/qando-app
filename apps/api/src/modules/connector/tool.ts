import {
  McpServer,
  type CallToolResult,
  type StandardSchemaWithJSON,
} from '@modelcontextprotocol/server';
import { z } from 'zod';
import type { Quota } from '../../http/quota.js';
import { icon } from './icon.js';
import { texts } from './texts.js';

/** Its words, which the assistant reads, and the same as data, which a view can draw. */
export interface Said<Data> {
  readonly text: string;
  readonly data: Data;
}

/** The one link an answer gives of an event: never the results link nor the management link. */
export const votingLinkOf = (website: string, participationId: string): string =>
  new URL(`/vote/${participationId}`, website).href;

export interface Refused {
  readonly refused: string;
}

export interface Caller {
  readonly accountId: string;
  /** As its access token names it. */
  readonly applicationId: string;
}

/**
 * `adds` changes nothing already there; `changes` changes what was there, for good. An assistant
 * may call a tool that only reads without asking the organizer.
 */
export type Effect = 'reads' | 'adds' | 'changes';

/**
 * `input` and `data` are published to applications, each shape written out whole
 * (`z.object(contract.shape)`): under a contract's name the published shape would point to a
 * definition an application has to follow.
 */
export interface Tool<
  Input extends Record<string, unknown> = Record<string, unknown>,
  Data extends Record<string, unknown> = Record<string, unknown>,
> {
  readonly name: string;
  /** What the organizer sees in the chat. */
  readonly title: string;
  /** What the assistant reads to know when to call it. */
  readonly description: string;
  readonly effect: Effect;
  /** Each part with the description the assistant reads; an empty object when it takes nothing. */
  readonly input: z.ZodType<Input>;
  readonly data: z.ZodType<Data> & { readonly shape: z.ZodRawShape };
  answer(caller: Caller, input: Input): Promise<Said<Data> | Refused>;
}

export interface Serving {
  readonly tools: readonly Tool[];
  readonly calls: Quota;
  readonly failed: (error: unknown) => void;
  readonly website: string;
}

/**
 * ChatGPT's directory asks every tool for the three hints, also where the protocol would not need
 * one. None reaches past qando (`openWorldHint`) while emails go to the organizer alone: a tool
 * that wrote to the voters would.
 */
const hints = {
  reads: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
  adds: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
  changes: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
} as const;

/**
 * The same shape, announced open to other parts, which Zod's own announcement forbids: an
 * application may check the answers of a new deployment against the list it read from an earlier
 * one, and would refuse any with a part added since.
 */
function announcedOpen(shape: z.ZodObject): StandardSchemaWithJSON {
  const standard = shape['~standard'];
  const libraryOptions = {
    override: ({ jsonSchema }: { jsonSchema: z.core.JSONSchema.BaseSchema }) => {
      if (jsonSchema.additionalProperties === false) delete jsonSchema.additionalProperties;
    },
  };
  return {
    '~standard': {
      ...standard,
      jsonSchema: {
        ...standard.jsonSchema,
        output: ({ target }) => standard.jsonSchema.output({ target, libraryOptions }),
      },
    },
  };
}

const notDone = (text: string): CallToolResult => ({
  content: [{ type: 'text', text }],
  isError: true,
});

/**
 * The one place a tool's answer becomes the protocol's. A call that does not fit the tool's
 * `input` is answered by the protocol's library before it is counted or run, in words that say
 * what does not fit.
 *
 * The list of tools is the same until the next deployment and says so (`listChanged`): the
 * protocol's handler answers a request to listen at once that there is nothing to listen for,
 * and holds no stream open. Announcing changes would keep every such stream open for as long as
 * the application keeps it, its access notwithstanding.
 */
export function serverFor(caller: Caller, { tools, calls, failed, website }: Serving): McpServer {
  const server = new McpServer(
    { name: 'qando', title: 'qando', version: '1.0.0', websiteUrl: website, icons: [icon] },
    { instructions: texts.server.instructions, capabilities: { tools: { listChanged: false } } },
  );
  for (const tool of tools) {
    // Some applications (Claude Code) hand their model the data alone, so it holds the words too.
    const outputSchema = z.object({ words: z.string(), ...tool.data.shape });
    server.registerTool(
      tool.name,
      {
        title: tool.title,
        description: tool.description,
        inputSchema: tool.input,
        outputSchema: announcedOpen(outputSchema),
        // The title again: Claude's directory reads it only here.
        annotations: { title: tool.title, ...hints[tool.effect] },
      },
      async (input) => {
        const turn = calls.take(caller.accountId);
        // In words, not a status: an assistant reads a tool's answer.
        if (!turn.granted) return notDone(texts.limits.calls(turn.retryAfterSeconds));
        try {
          const answer = await tool.answer(caller, input);
          if ('refused' in answer) return notDone(answer.refused);
          const { text, data } = answer;
          return {
            content: [{ type: 'text', text }],
            structuredContent: outputSchema.parse({ words: text, ...data }),
          };
        } catch (error) {
          // The protocol's library would answer the failure's own message, which may name what is
          // stored.
          failed(error);
          return notDone(texts.answers.failed);
        }
      },
    );
  }
  return server;
}
