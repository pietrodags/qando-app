import { codeEmailSchema } from '@qando/contracts/auth';
import type { IdentifiedVote, ParticipantDeletion } from './participant-deletion.js';

export type ScriptRequest = { readonly publicId: string } & (
  { readonly token: string } | { readonly name: string } | { readonly email: string }
);

export type ScriptArguments =
  { readonly request: ScriptRequest; readonly confirmed: boolean } | { readonly problem: string };

export const usage = [
  'Usage: npm run db:delete-participant --workspace @qando/api -- <link> [name] [--email=<address>] [--yes]',
  "  <link>   the voter's edit link (…/vote/<id>/my-vote#t=<token>),",
  "           or the event's link (…/vote/<id>), with the voter's name after it or --email",
  "  --email  the voter's, in an event that asks for it, or its organizer's, for their own vote",
  '           in any event',
  "  --yes    deletes the vote, and the voter's name on the event's list of who votes and on the",
  '           saved list it came from; without it, only says what would be deleted',
  'An edit link and an email need the BETTER_AUTH_SECRET the API runs with.',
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
    return { problem: "Give the voter's edit link, or the event's link and the voter's name." };
  }
  const read = readLink(link);
  if (read === null) {
    return {
      problem:
        `"${link}" is not an event's link to vote (…/vote/<id>) ` +
        "nor a voter's edit link (…/vote/<id>/my-vote#t=<token>).",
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
    return read.token === ''
      ? {
          problem:
            'The edit link has no token, which follows "#t=" at its end: check it was copied whole.',
        }
      : { request: { publicId: read.publicId, token: read.token }, confirmed };
  }
  const name = words.join(' ').trim();
  if (name === '') {
    return { problem: "Without the voter's edit link, give their name after the event's link." };
  }
  return { request: { publicId: read.publicId, name }, confirmed };
}

const emailOption = '--email=';

function readLink(link: string): { publicId: string; token?: string } | null {
  const url = URL.parse(link) ?? URL.parse(`https://${link}`);
  if (url === null) return null;
  const path = /^\/vote\/([^/]+)(\/my-vote)?\/?$/.exec(url.pathname);
  if (!path?.[1]) return null;
  const publicId = path[1];
  if (path[2] === undefined) return { publicId };
  return { publicId, token: new URLSearchParams(url.hash.slice(1)).get('t') ?? '' };
}

export function describeDeletion(request: ScriptRequest, deletion: ParticipantDeletion): string {
  switch (deletion.outcome) {
    case 'no event':
      return (
        'No event has this link: it was deleted (6 months after its date, or with its ' +
        "organizer's account) or never existed, and nothing of it is kept. Nothing to delete."
      );
    case 'cancelled':
      return `"${deletion.title}" was cancelled: its votes were deleted with it. Nothing to delete.`;
    case 'anonymous':
      return (
        `"${deletion.title}" is anonymous: its votes have no name. Ask the voter for their edit ` +
        'link, or the organizer for the email of their account. Nothing deleted.'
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
    case 'no vote': {
      const { title, hasVoterList } = deletion;
      if ('email' in request) {
        return (
          `No vote of "${title}" was cast with this email, if BETTER_AUTH_SECRET is the one the ` +
          'API runs with. Nothing deleted.'
        );
      }
      if ('name' in request) {
        const norOnItsLists = hasVoterList
          ? `, nor is anybody on its list of who votes or on ${theSavedList}`
          : '';
        return `No vote of "${title}" is named "${request.name}"${norOnItsLists}. Nothing deleted.`;
      }
      return hasVoterList
        ? `The edit link holds no vote of "${title}" and is of nobody on its list of who votes: ` +
            'it was deleted already, the organizer has changed who votes since, the link is not ' +
            'complete, or BETTER_AUTH_SECRET is not the one the API runs with. Nothing deleted. ' +
            "The name may still be on a list: look for it with the event's link and the name."
        : `The edit link holds no vote of "${title}": it was deleted already, the organizer has ` +
            'changed who votes since, or the link is not complete. Nothing deleted.';
    }
    case 'several':
      return (
        `${deletion.count} people of "${deletion.title}" have that name, counting its organizer ` +
        'and its lists: nothing deleted. Ask the voter for their edit link, or their email if the ' +
        'event asks for it or is theirs.'
      );
    case 'found': {
      const { title, vote, listed, saved } = deletion;
      const again = (what: string) =>
        `Nothing deleted yet: run again with --yes to delete ${what}.`;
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
      return saved === undefined
        ? `The email is confirmed in "${title}" and has not voted. ${again('its confirmation')}`
        : `"${saved}" is not in "${title}", only on the saved list its people came from. ` +
            again('the name');
    }
    case 'deleted': {
      const { title, vote, listed, saved } = deletion;
      if (vote !== null) {
        return (
          `Deleted the vote of ${voterOf(request, vote)} in "${title}", with its ` +
          `answers${andTheName(deletion)}.`
        );
      }
      if (listed !== undefined) {
        const fromBoth = saved === undefined ? '' : `, and from ${theSavedList}`;
        return (
          `Deleted "${listed}" from the list of who votes in "${title}", where they had not ` +
          `voted${fromBoth}.`
        );
      }
      return saved === undefined
        ? `Deleted the confirmation of the email in "${title}", where it had not voted.`
        : `Deleted "${saved}" from the saved list the people of "${title}" came from. They were ` +
            'not in the event.';
    }
  }
}

const theSavedList = 'the saved list it came from';

function andTheName({ listed, saved }: { listed?: string; saved?: string }): string {
  if (listed === undefined) return '';
  const onBoth = saved === undefined ? '' : ` and on ${theSavedList}`;
  return `, and their name on its list of who votes${onBoth}`;
}

function voterOf(request: ScriptRequest, vote: IdentifiedVote): string {
  if (vote.name !== null) return `"${vote.name}"`;
  // An event that asks for the email asks for the name too: no other email finds such a vote.
  return 'email' in request ? 'its organizer' : 'an anonymous voter';
}

function moment(instant: Date): string {
  const iso = instant.toISOString();
  return `${iso.slice(0, 10)} at ${iso.slice(11, 16)} UTC`;
}
