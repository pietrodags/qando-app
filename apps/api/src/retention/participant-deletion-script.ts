import { codeEmailSchema } from '@qando/contracts/auth';
import type { IdentifiedVote, ParticipantDeletion, VoterRequest } from './participant-deletion.js';

export type ScriptArguments =
  { readonly request: VoterRequest; readonly confirmed: boolean } | { readonly problem: string };

export const usage = [
  'Usage: npm run db:delete-participant --workspace @qando/api -- <link> [name] [--email=<address>] [--yes]',
  "  <link>   the voter's edit link (…/vote/<id>/my-vote#t=<token>),",
  "           or the event's link (…/vote/<id>), with the voter's name after it or --email",
  "  --email  the voter's, in an event that asks for it, where no name is looked for, or its",
  "           organizer's, for their own vote in any event",
  "  --yes    deletes the vote, and the voter's name on the event's list of who votes and on the",
  '           saved list it came from; without it, only says what would be deleted',
  'It needs the BETTER_AUTH_SECRET the API runs with.',
].join('\n');

/**
 * The name's words come in as many arguments as the shell split them into. A link is read as a
 * participant pastes it into an email: on any host, with or without its scheme.
 */
export function readScriptArguments(args: readonly string[]): ScriptArguments {
  const options = args.filter((arg) => arg.startsWith('--'));
  const unknown = options.find((option) => option !== '--yes' && !option.startsWith(emailOption));
  if (unknown !== undefined)
    return { problem: `Unknown option "${unknown}": there are --email=<address> and --yes.` };
  const [link, ...words] = args.filter((arg) => !arg.startsWith('--'));
  if (link === undefined) {
    return {
      problem:
        "Give the voter's edit link, or the event's link with the voter's name after it or --email.",
    };
  }
  const read = readLink(link);
  if (read === null) {
    return {
      problem:
        `"${link}" is not an event's link to vote (…/vote/<id>) ` +
        "nor a voter's edit link (…/vote/<id>/my-vote#t=<token>): check it was copied whole, with " +
        'nothing after it.',
    };
  }
  const confirmed = options.includes('--yes');
  const given = options.find((option) => option.startsWith(emailOption));
  if (given !== undefined) {
    const { data: email } = codeEmailSchema.safeParse(given.slice(emailOption.length));
    if (email === undefined) {
      return { problem: 'Give the email after "--email=", e.g. --email=eva@example.com.' };
    }
    return read.token === undefined && words.length === 0
      ? { request: { publicId: read.publicId, email }, confirmed }
      : { problem: "Give one of the voter's edit link, their name or their email." };
  }
  if (read.token !== undefined) {
    return read.token === null
      ? {
          problem:
            'The edit link has no token after "#t=", or not a whole one: check it was copied ' +
            'whole, with nothing after it.',
        }
      : { request: { publicId: read.publicId, token: read.token }, confirmed };
  }
  const name = words.join(' ').trim();
  if (name === '') {
    return {
      problem: "Without the voter's edit link, give their name after the event's link, or --email.",
    };
  }
  return { request: { publicId: read.publicId, name }, confirmed };
}

const emailOption = '--email=';

function readLink(pasted: string): { publicId: string; token?: string | null } | null {
  const link = pasted.trim();
  const url = URL.parse(/^https?:/i.test(link) ? link : `https://${link}`);
  if (url === null) return null;
  // The ID and the token whole, with nothing after them (`newCapabilityToken`): looked for as they
  // came, the answer would be that the event, or the vote, was deleted already.
  const path = /^\/vote\/([\w-]{22})(\/my-vote)?\/?$/.exec(url.pathname);
  if (!path?.[1]) return null;
  const publicId = path[1];
  if (path[2] === undefined) return { publicId };
  return { publicId, token: /^#t=([\w-]{22})$/.exec(url.hash)?.[1] ?? null };
}

export function describeDeletion(request: VoterRequest, deletion: ParticipantDeletion): string {
  const said = whatHappened(request, deletion);
  switch (deletion.outcome) {
    case 'no event':
    case 'found':
    case 'deleted':
      return said;
    default:
      return deletion.deletionsSince === undefined
        ? said
        : `${said} ${theirsMayBeOne(deletion.deletionsSince)}`;
  }
}

function whatHappened(request: VoterRequest, deletion: ParticipantDeletion): string {
  switch (deletion.outcome) {
    case 'no event':
      return (
        'No event has this link: it was deleted (6 months after its date, or with its ' +
        "organizer's account) or never existed, and nothing of it is kept. Nothing deleted. " +
        askTheOrganizer
      );
    case 'cancelled':
      return (
        `"${deletion.title}" was cancelled: its votes were deleted with it. Nothing deleted. ` +
        askTheOrganizer
      );
    case 'anonymous':
      return (
        `"${deletion.title}" is anonymous: its votes have no name. Ask the voter for their edit ` +
        'link, or the organizer for the email of their account. Nothing deleted.'
      );
    case 'asks for email':
      return (
        `"${deletion.title}" asks its voters for an email, and no vote is looked for there by a ` +
        'name: use --email with the one this request came from or, if it finds none, have the ' +
        'voter write from the one they voted with, or that of their account if the event is ' +
        'theirs. Nothing deleted.'
      );
    case 'no email':
      return (
        `"${deletion.title}" asks its voters for no email, and this one is not its organizer's: ` +
        'ask the voter for their edit link or, if the vote has one, their name. Nothing deleted.'
      );
    case 'organizer without vote':
      return (
        `This email organizes "${deletion.title}" and has no vote there as its organizer. One ` +
        "they sent signed out is any voter's: ask them for its edit link or, if the vote has " +
        'one, its name. Nothing deleted.'
      );
    case 'only its organizer':
      return (
        `Only the organizer of "${deletion.title}" ${votedUnderTheName} Nothing deleted. ` +
        askTheOrganizer
      );
    case 'no vote':
      if ('email' in request) {
        return (
          `No vote of "${deletion.title}" was cast with this email, if BETTER_AUTH_SECRET is the ` +
          'one the API runs with and was not changed since. Nothing deleted.'
        );
      }
      return 'name' in request
        ? `No vote of "${deletion.title}" is named "${request.name}", nor is anybody on a list ` +
            `of who votes there. Nothing deleted. ${askTheOrganizer}`
        : `The edit link holds no vote of "${deletion.title}" and is of nobody on a list there: ` +
            'it was deleted already, the organizer has changed who votes since, a letter of the ' +
            'link is wrong, or BETTER_AUTH_SECRET is not the one the API runs with or was changed ' +
            'since. Nothing deleted. ' +
            "If the organizer sent them that link, look for their name with the event's link: it " +
            'may still be on a list.';
    case 'several':
      return (
        `${deletion.count} voters of "${deletion.title}" have that name: ` +
        'nothing deleted. Ask the voter for their edit link, or the email of their account if the ' +
        'event is theirs.'
      );
    case 'found': {
      const { title, vote, listed, saved, organizerToo, deletionsSince } = deletion;
      const askFirst =
        deletionsSince === undefined
          ? ''
          : `${deletedBefore(deletionsSince)} if one was this voter's, this may be another ` +
            "person's, or one they keep. Ask them first. ";
      const again = (what: string, before = askFirst) =>
        `${before}Nothing deleted yet: run again with --yes to delete ${what}.`;
      if (vote !== null) {
        const what = listed === undefined ? 'it' : saved === undefined ? 'both' : 'all three';
        return (
          `The vote of ${voterOf(request, vote)} in "${title}", cast on ${moment(vote.castAt)}` +
          `${andTheName(deletion)}. ${again(what)}`
        );
      }
      if (listed !== undefined) {
        return saved === undefined
          ? `"${listed}" is on the list of who votes in "${title}" and has not voted. ` +
              again('the name')
          : `"${listed}" is on the list of who votes in "${title}" and on ${theSavedList}, and ` +
              `has not voted. ${again('the name from both')}`;
      }
      if (saved !== undefined) {
        return (
          `"${saved}" is not on the list of who votes in "${title}", only on ${theSavedList}. ` +
          `${organizerToo ? `The organizer ${votedUnderTheName} ` : ''}${again('the name')}`
        );
      }
      const theirVote = deletionsSince === undefined ? '' : `${theirsMayBeOne(deletionsSince)} `;
      return (
        `The email is confirmed in "${title}" and has not voted. ` +
        again('its confirmation', theirVote)
      );
    }
    case 'deleted': {
      const { title, vote, listed, saved } = deletion;
      const isNamed = (vote?.name ?? listed ?? saved) !== undefined;
      const keptElsewhere = isNamed && !('email' in request) ? ` ${askTheOrganizer}` : '';
      if (vote !== null) {
        return (
          `Deleted the vote of ${voterOf(request, vote)} in "${title}", with its ` +
          `answers${andTheName(deletion)}.${keptElsewhere}`
        );
      }
      if (listed !== undefined) {
        const fromBoth = saved === undefined ? '' : `, and from ${theSavedList}`;
        return (
          `Deleted "${listed}" from the list of who votes in "${title}", where they had not ` +
          `voted${fromBoth}.${keptElsewhere}`
        );
      }
      return saved === undefined
        ? `Deleted the confirmation of the email in "${title}", where it had not voted.`
        : `Deleted "${saved}" from the saved list that the people of "${title}" came from. They ` +
            `were not on the event's list.${keptElsewhere}`;
    }
  }
}

const theSavedList = 'the saved list it came from';

const askTheOrganizer =
  'If the voter was sent a link of their own, the organizer may still keep their name on some ' +
  'saved list, and can take it off.';

const votedUnderTheName =
  'has voted under that name, and a name never finds their vote: use --email if this request came ' +
  'from the email of their account.';

function theirsMayBeOne(since: Date): string {
  return `${deletedBefore(since)} theirs may be one of them.`;
}

function deletedBefore(since: Date): string {
  return `Votes or names have been deleted there on request since ${moment(since)}:`;
}

function andTheName({ listed, saved }: { listed?: string; saved?: string }): string {
  if (listed === undefined) return '';
  const onBoth = saved === undefined ? '' : ` and on ${theSavedList}`;
  return `, and their name on its list of who votes${onBoth}`;
}

function voterOf(request: VoterRequest, vote: IdentifiedVote): string {
  if (vote.name !== null) return `"${vote.name}"`;
  // An event that asks for the email asks for the name too: no other email finds such a vote.
  return 'email' in request ? 'its organizer' : 'an anonymous voter';
}

function moment(instant: Date): string {
  const iso = instant.toISOString();
  return `${iso.slice(0, 10)} at ${iso.slice(11, 16)} UTC`;
}
