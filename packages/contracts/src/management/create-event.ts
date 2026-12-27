import * as z from 'zod';
import { crossSiteSessionSchema } from '../auth/sign-out.js';
import { calendarDate, timeZoneName } from '../calendar-values.js';
import { defineEndpoint } from '../endpoint.js';
import {
  errorBodySchema,
  fieldProblemSchema,
  internalErrorSchema,
  unauthenticatedSchema,
} from '../error.js';
import { optionSchema, voterIdentitySchema } from '../public-events/public-event.js';
import { managementTokenSchema } from './managed-event.js';

export const proposedOptionSchema = z
  .strictObject({ dates: optionSchema.shape.dates, time: optionSchema.shape.time })
  .meta({
    id: 'ProposedOption',
    description:
      'One date the organizer proposes: a day, a range of days, or a day with a time or time range.',
  });

export const createEventBodySchema = z
  .strictObject({
    title: z.string().meta({ description: '1–50 characters as people see them, once trimmed.' }),
    organizerName: z.string().optional().meta({
      description:
        '2–30 characters as people see them, once trimmed. It counts only for an account without a name, which takes it, in all its events; one that has a name keeps it, and this is ignored. Without either, the event is refused (`NAME_MISSING`).',
    }),
    timeZone: timeZoneName.meta({
      description:
        'IANA name of the organizer’s time zone, e.g. `Europe/Madrid`: today, the options and the deadline are read in it.',
    }),
    deadline: calendarDate.meta({
      description:
        'Last day of voting, from today to twelve months ahead in `timeZone`, as the options; voting closes at its end.',
    }),
    note: z.string().optional().meta({
      description:
        'At most 150 characters as people see them, once trimmed; empty or only spaces is no note.',
    }),
    anonymous: z.boolean().optional().meta({
      deprecated: true,
      description:
        'The older way to say `voterIdentity`: alone, true asks for `anonymous` voters and false for `named` ones; beside it, it must be true exactly when that is `anonymous`.',
    }),
    voterIdentity: voterIdentitySchema.optional().meta({
      description:
        'What the event asks of its voters. Left out, it is what `anonymous` says; one of the two has to be sent.',
    }),
    options: z.array(proposedOptionSchema).meta({
      description:
        '1 to 60, from today to the same day twelve months later in `timeZone`, in any order: the API stores them in chronological order.',
    }),
  })
  .refine(
    ({ anonymous, voterIdentity }) =>
      voterIdentity === undefined
        ? anonymous !== undefined
        : anonymous === undefined || (voterIdentity === 'anonymous') === anonymous,
    { path: ['voterIdentity'] },
  )
  .meta({
    id: 'CreateEvent',
    description:
      'A new event, owned by the account of the session; the email of its summary is the account’s.',
  });

export type CreateEventBody = z.infer<typeof createEventBodySchema>;

/**
 * The page makes both before the first send, so that a send repeated after a lost answer never
 * leaves a second event behind.
 */
export const createEventHeadersSchema = z.object({
  'x-management-token': managementTokenSchema.meta({
    description:
      'The token of the new event’s management link; only its hash is stored. Sending it again stores no second event and gets the same answer.',
  }),
  'idempotency-key': z
    .string()
    .regex(/^[A-Za-z0-9_-]{22,64}$/)
    .optional()
    .meta({
      description:
        'What the event is known by when the same account sends it again: it is answered as stored the first time, whatever the token and the body are now. It opens nothing. Without it, only the same token says that a send is repeated.',
    }),
});

export const eventCreatedSchema = z
  .object({
    participationId: z.string().meta({ description: 'The ID of the participation link.' }),
    resultsId: z.string().meta({ description: 'The ID of the results link.' }),
    earlier: z
      .object({
        deadline: calendarDate.meta({
          description: 'The event’s deadline as it is now, which may not be the one just sent.',
        }),
        votingOpen: z.boolean().meta({
          description: 'Whether it can still be voted: its deadline may have gone past since.',
        }),
        opensWithToken: z.boolean().meta({
          description: 'Whether the management token just sent opens the event.',
        }),
      })
      .optional()
      .meta({
        description: 'Only when an earlier send with the same idempotency key stored the event.',
      }),
  })
  .meta({
    id: 'EventCreated',
    description:
      'The new event’s links, with the management token the page sent; the same links for a repeated send.',
  });

export type EventCreated = z.infer<typeof eventCreatedSchema>;

export const optionProblemSchemas = [
  z.object({ code: z.enum(['NO_OPTIONS', 'TOO_MANY_OPTIONS']) }),
  z.object({
    code: z.enum([
      'DATE_PAST',
      'DATE_TOO_FAR',
      'DATE_RANGE_DEGENERATE',
      'TIME_ON_DATE_RANGE',
      'TIME_OFF_QUARTER',
      'TIME_RANGE_DEGENERATE',
      'TIME_RANGE_WITHIN_ONE_HOUR',
      'WHOLE_DAY_WITH_TIMES',
      'DUPLICATE',
    ]),
    index: z.int().min(0).meta({
      description: 'The option’s place in the list as sent, from 0: the field `options[index]`.',
    }),
  }),
] as const;

const eventProblemSchema = z
  .union([
    fieldProblemSchema,
    z.object({
      code: z.enum([
        'NAME_MISSING',
        'NAME_TOO_SHORT',
        'NAME_TOO_LONG',
        'TITLE_MISSING',
        'TITLE_TOO_LONG',
        'DEADLINE_PAST',
        'DEADLINE_TOO_FAR',
        'NOTE_TOO_LONG',
        'MANAGEMENT_TOKEN_TAKEN',
      ]),
    }),
    ...optionProblemSchemas,
  ])
  .meta({ id: 'EventProblem' });

export type EventProblem = z.infer<typeof eventProblemSchema>;

export const eventRejectedSchema = errorBodySchema('VALIDATION_FAILED', {
  details: z.array(eventProblemSchema),
}).meta({
  id: 'EventRejected',
  description:
    'Nothing was created: every rule the event breaks (the name’s and the title’s first, then the options’, the deadline’s and the note’s), the parts of the request that break the contract, or alone `MANAGEMENT_TOKEN_TAKEN`: the token already holds an event of another account.',
});

export type EventRejectedBody = z.infer<typeof eventRejectedSchema>;

export const createEventEndpoint = defineEndpoint({
  method: 'post',
  path: '/api/events',
  summary: 'Creates an event owned by the account of the session, with its links',
  tags: ['management'],
  headers: createEventHeadersSchema,
  body: createEventBodySchema,
  responses: {
    201: {
      description:
        'The event is created (or was, by a send of the account with this token or this idempotency key)',
      schema: eventCreatedSchema,
    },
    400: { description: 'Nothing was created', schema: eventRejectedSchema },
    401: { description: 'The request carries no session', schema: unauthenticatedSchema },
    403: {
      description: 'The session was sent from a page of another site, or without `Origin`',
      schema: crossSiteSessionSchema,
    },
    500: { description: 'The request failed unexpectedly', schema: internalErrorSchema },
  },
});
