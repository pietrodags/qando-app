import { describe, expect, it } from 'vitest';
import type { ParticipantDeletion } from './participant-deletion.js';
import { describeDeletion, readScriptArguments, usage } from './participant-deletion-script.js';

const editLink = 'https://qando.app/vote/k3JdQ9vZ2xT9bLm4Np0Rs8/my-vote#t=Hy4mQ7vZ2xT9bLm4Np0RsA';
const eventLink = 'https://qando.app/vote/k3JdQ9vZ2xT9bLm4Np0Rs8';

describe('readScriptArguments', () => {
  it('reads an edit link as the vote it holds, only said unless --yes', () => {
    expect(readScriptArguments([editLink])).toEqual({
      request: { publicId: 'k3JdQ9vZ2xT9bLm4Np0Rs8', token: 'Hy4mQ7vZ2xT9bLm4Np0RsA' },
      confirmed: false,
    });
  });

  it('confirms the deletion with --yes, wherever it is', () => {
    expect(readScriptArguments(['--yes', editLink])).toEqual({
      request: { publicId: 'k3JdQ9vZ2xT9bLm4Np0Rs8', token: 'Hy4mQ7vZ2xT9bLm4Np0RsA' },
      confirmed: true,
    });
    expect(readScriptArguments([eventLink, 'Marta', '--yes'])).toEqual({
      request: { publicId: 'k3JdQ9vZ2xT9bLm4Np0Rs8', name: 'Marta' },
      confirmed: true,
    });
  });

  it('reads an event link and the words after it as the voter of that name', () => {
    expect(readScriptArguments([eventLink, 'Marta', 'López'])).toEqual({
      request: { publicId: 'k3JdQ9vZ2xT9bLm4Np0Rs8', name: 'Marta López' },
      confirmed: false,
    });
    expect(readScriptArguments([eventLink, ' Marta López '])).toEqual({
      request: { publicId: 'k3JdQ9vZ2xT9bLm4Np0Rs8', name: 'Marta López' },
      confirmed: false,
    });
  });

  it('takes an edit link alone, as a name given with it adds nothing', () => {
    expect(readScriptArguments([editLink, 'Marta'])).toEqual({
      request: { publicId: 'k3JdQ9vZ2xT9bLm4Np0Rs8', token: 'Hy4mQ7vZ2xT9bLm4Np0RsA' },
      confirmed: false,
    });
  });

  it('reads links on any host, without their scheme, and with a slash at the end', () => {
    expect(
      readScriptArguments(['http://localhost:4200/vote/k3JdQ9vZ2xT9bLm4Np0Rs8/', 'Marta']),
    ).toEqual({
      request: { publicId: 'k3JdQ9vZ2xT9bLm4Np0Rs8', name: 'Marta' },
      confirmed: false,
    });
    expect(
      readScriptArguments([
        'qando.app/vote/k3JdQ9vZ2xT9bLm4Np0Rs8/my-vote#t=Hy4mQ7vZ2xT9bLm4Np0RsA',
      ]),
    ).toEqual({
      request: { publicId: 'k3JdQ9vZ2xT9bLm4Np0Rs8', token: 'Hy4mQ7vZ2xT9bLm4Np0RsA' },
      confirmed: false,
    });
    for (const link of [
      'localhost:4200/vote/k3JdQ9vZ2xT9bLm4Np0Rs8',
      'Https://qando.app/vote/k3JdQ9vZ2xT9bLm4Np0Rs8',
      'qando.app/vote/k3JdQ9vZ2xT9bLm4Np0Rs8?from=https://example.com',
      ' https://qando.app/vote/k3JdQ9vZ2xT9bLm4Np0Rs8',
      '\nqando.app/vote/k3JdQ9vZ2xT9bLm4Np0Rs8\n',
    ]) {
      expect(readScriptArguments([link, 'Marta'])).toEqual({
        request: { publicId: 'k3JdQ9vZ2xT9bLm4Np0Rs8', name: 'Marta' },
        confirmed: false,
      });
    }
  });

  it('asks for a link when none is given', () => {
    const problem =
      "Give the voter's edit link, or the event's link with the voter's name after it or --email.";

    expect(readScriptArguments([])).toEqual({ problem });
    expect(readScriptArguments(['--yes'])).toEqual({ problem });
  });

  it('refuses what is not a link to vote nor an edit link', () => {
    const problem = (link: string) =>
      `"${link}" is not an event's link to vote (…/vote/<id>) nor a voter's edit link (…/vote/<id>/my-vote#t=<token>): check it was copied whole, with nothing after it.`;

    for (const link of [
      'https://qando.app/results/k3JdQ9vZ2xT9bLm4Np0Rs8',
      'https://qando.app/vote/',
      'https://qando.app/vote/k3JdQ9vZ2xT9bLm4Np0Rs8/other',
      'https://qando.app/en/vote/k3JdQ9vZ2xT9bLm4Np0Rs8',
      'https://qando.app/vote/k3JdQ9vZ2x',
      'https://qando.app/vote/k3JdQ9vZ2xT9bLm4Np0Rs8.',
      'https://qando.app/vote/k3JdQ9vZ2xT9bLm4Np0Rs8Marta',
      'Marta',
      'not a link',
    ]) {
      expect(readScriptArguments([link, 'Marta'])).toEqual({ problem: problem(link) });
    }
  });

  it('refuses an edit link without its token, or with what is not a whole one', () => {
    for (const end of [
      '',
      '#t=',
      '#t=Hy4mQ7vZ2x',
      '#t=Hy4mQ7vZ2xT9bLm4Np0RsA.',
      '#t=Hy4mQ7vZ2xT9bLm4Np0RsAMarta',
      '#Hy4mQ7vZ2xT9bLm4Np0RsA',
      '#t=Hy4mQ7vZ2xT9bLm4Np0RsA\nhttps://qando.app/vote/k3JdQ9vZ2xT9bLm4Np0Rs8/my-vote#t=Jw6pS9xB4zV1dNo6Qr2TuC',
    ]) {
      expect(
        readScriptArguments([`https://qando.app/vote/k3JdQ9vZ2xT9bLm4Np0Rs8/my-vote${end}`]),
      ).toEqual({
        problem:
          'The edit link has no token after "#t=", or not a whole one: check it was copied whole, ' +
          'with nothing after it.',
      });
    }
  });

  it("asks for the voter's name or email with an event link", () => {
    const problem = {
      problem: "Without the voter's edit link, give their name after the event's link, or --email.",
    };

    expect(readScriptArguments([eventLink])).toEqual(problem);
    expect(readScriptArguments([eventLink, ' ', '--yes'])).toEqual(problem);
  });

  it('reads an event link and an email as the voter of that email, as it is stored', () => {
    expect(readScriptArguments([eventLink, '--email= Eva@Example.com ', '--yes'])).toEqual({
      request: { publicId: 'k3JdQ9vZ2xT9bLm4Np0Rs8', email: 'eva@example.com' },
      confirmed: true,
    });
    expect(readScriptArguments(['--email=eva@example.com', eventLink])).toEqual({
      request: { publicId: 'k3JdQ9vZ2xT9bLm4Np0Rs8', email: 'eva@example.com' },
      confirmed: false,
    });
  });

  it('refuses an email that is none', () => {
    for (const option of ['--email=', '--email=eva', '--email=eva@']) {
      expect(readScriptArguments([eventLink, option])).toEqual({
        problem: 'Give the email after "--email=", e.g. --email=eva@example.com.',
      });
    }
  });

  it('refuses an email given with what names the vote already', () => {
    for (const args of [[editLink], [eventLink, 'Marta']]) {
      expect(readScriptArguments([...args, '--email=eva@example.com'])).toEqual({
        problem: "Give one of the voter's edit link, their name or their email.",
      });
    }
  });

  it('refuses any other option', () => {
    for (const option of ['--force', '--email', '--yes=1']) {
      expect(readScriptArguments([editLink, option])).toEqual({
        problem: `Unknown option "${option}": there are --email=<address> and --yes.`,
      });
    }
  });
});

describe('usage', () => {
  it('names the command, its arguments and what --yes does', () => {
    expect(usage).toBe(
      [
        'Usage: npm run db:delete-participant --workspace @qando/api -- <link> [name] [--email=<address>] [--yes]',
        "  <link>   the voter's edit link (…/vote/<id>/my-vote#t=<token>),",
        "           or the event's link (…/vote/<id>), with the voter's name after it or --email",
        "  --email  the voter's, in an event that asks for it, where no name is looked for, or its",
        "           organizer's, for their own vote in any event",
        "  --yes    deletes the vote, and the voter's name on the event's list of who votes and on the",
        '           saved list it came from; without it, only says what would be deleted',
        'It needs the BETTER_AUTH_SECRET the API runs with.',
      ].join('\n'),
    );
  });
});

describe('describeDeletion', () => {
  const byLink = { publicId: 'k3JdQ9vZ2xT9bLm4Np0Rs8', token: 'Hy4mQ7vZ2xT9bLm4Np0RsA' };
  const byName = { publicId: 'k3JdQ9vZ2xT9bLm4Np0Rs8', name: 'Marta' };
  const marta = { name: 'Marta', castAt: new Date('2026-07-01T10:22:51.123Z') };
  const byEmail = { publicId: 'k3JdQ9vZ2xT9bLm4Np0Rs8', email: 'eva@example.com' };
  const said = (
    request: typeof byLink | typeof byName | typeof byEmail,
    deletion: ParticipantDeletion,
  ) => describeDeletion(request, deletion);
  const askTheOrganizer =
    'If the voter was sent a link of their own, the organizer may still keep their name on some ' +
    'saved list, and can take it off.';

  it('says the vote it found, cast when, and how to delete it', () => {
    expect(said(byName, { outcome: 'found', title: 'Cena de verano', vote: marta })).toBe(
      'The vote of "Marta" in "Cena de verano", cast on 2026-07-01 at 10:22 UTC. ' +
        'Nothing deleted yet: run again with --yes to delete it.',
    );
  });

  it('says the vote it deleted', () => {
    expect(said(byName, { outcome: 'deleted', title: 'Cena de verano', vote: marta })).toBe(
      `Deleted the vote of "Marta" in "Cena de verano", with its answers. ${askTheOrganizer}`,
    );
  });

  it('speaks of no list to who wrote from their email, as no event that asks for it has one', () => {
    expect(said(byEmail, { outcome: 'deleted', title: 'Cena de verano', vote: marta })).toBe(
      'Deleted the vote of "Marta" in "Cena de verano", with its answers.',
    );
  });

  it('says the vote of a person on a list, whose name on it goes too', () => {
    const deletion = { title: 'Cena de verano', vote: marta, listed: 'Marta' };

    expect(said(byLink, { outcome: 'found', ...deletion })).toBe(
      'The vote of "Marta" in "Cena de verano", cast on 2026-07-01 at 10:22 UTC, and their name ' +
        'on its list of who votes. Nothing deleted yet: run again with --yes to delete both.',
    );
    expect(said(byLink, { outcome: 'deleted', ...deletion })).toBe(
      'Deleted the vote of "Marta" in "Cena de verano", with its answers, and their name on its ' +
        `list of who votes. ${askTheOrganizer}`,
    );
  });

  it('says the name of a person on a list who has not voted', () => {
    const deletion = { title: 'Cena de verano', vote: null, listed: 'Marta' };

    expect(said(byName, { outcome: 'found', ...deletion })).toBe(
      '"Marta" is on the list of who votes in "Cena de verano" and has not voted. ' +
        'Nothing deleted yet: run again with --yes to delete the name.',
    );
    expect(said(byName, { outcome: 'deleted', ...deletion })).toBe(
      'Deleted "Marta" from the list of who votes in "Cena de verano", where they had not voted. ' +
        askTheOrganizer,
    );
  });

  describe('of a person who is on the saved list too', () => {
    const both = { title: 'Cena de verano', listed: 'Marta', saved: 'marta' };

    it('says it with their vote', () => {
      expect(said(byLink, { outcome: 'found', ...both, vote: marta })).toBe(
        'The vote of "Marta" in "Cena de verano", cast on 2026-07-01 at 10:22 UTC, and their name ' +
          'on its list of who votes and on the saved list it came from. Nothing deleted yet: run ' +
          'again with --yes to delete all three.',
      );
      expect(said(byLink, { outcome: 'deleted', ...both, vote: marta })).toBe(
        'Deleted the vote of "Marta" in "Cena de verano", with its answers, and their name on its ' +
          `list of who votes and on the saved list it came from. ${askTheOrganizer}`,
      );
    });

    it('says it when they have not voted', () => {
      expect(said(byName, { outcome: 'found', ...both, vote: null })).toBe(
        '"Marta" is on the list of who votes in "Cena de verano" and on the saved list it came ' +
          'from, and has not voted. Nothing deleted yet: run again with --yes to delete the name ' +
          'from both.',
      );
      expect(said(byName, { outcome: 'deleted', ...both, vote: null })).toBe(
        'Deleted "Marta" from the list of who votes in "Cena de verano", where they had not ' +
          `voted, and from the saved list it came from. ${askTheOrganizer}`,
      );
    });

    it('says it when they are not on the event’s', () => {
      const alone = { title: 'Cena de verano', vote: null, saved: 'marta' };

      expect(said(byName, { outcome: 'found', ...alone })).toBe(
        '"marta" is not on the list of who votes in "Cena de verano", only on the saved list it ' +
          'came from. Nothing deleted yet: run again with --yes to delete the name.',
      );
      expect(said(byName, { outcome: 'deleted', ...alone })).toBe(
        'Deleted "marta" from the saved list that the people of "Cena de verano" came from. They ' +
          `were not on the event's list. ${askTheOrganizer}`,
      );
    });

    it('says then that the organizer has voted under the name, before anything is deleted', () => {
      const alone = {
        title: 'Cena de verano',
        vote: null,
        saved: 'Ana',
        organizerToo: true,
      } as const;

      expect(said(byName, { outcome: 'found', ...alone })).toBe(
        '"Ana" is not on the list of who votes in "Cena de verano", only on the saved list it ' +
          'came from. The organizer has voted under that name, and a name never finds their vote: ' +
          'use --email if this request came from the email of their account. Nothing deleted yet: ' +
          'run again with --yes to delete the name.',
      );
    });
  });

  it('names a vote of an anonymous event as such', () => {
    const anonymous = { name: null, castAt: new Date('2026-07-02T08:05:00Z') };

    expect(said(byLink, { outcome: 'found', title: 'Café', vote: anonymous })).toBe(
      'The vote of an anonymous voter in "Café", cast on 2026-07-02 at 08:05 UTC. ' +
        'Nothing deleted yet: run again with --yes to delete it.',
    );
    expect(said(byLink, { outcome: 'deleted', title: 'Café', vote: anonymous })).toBe(
      'Deleted the vote of an anonymous voter in "Café", with its answers.',
    );
  });

  it("names a vote without a name, found by an email, as the organizer's", () => {
    const own = { name: null, castAt: new Date('2026-07-02T08:05:00Z') };

    expect(said(byEmail, { outcome: 'found', title: 'Café', vote: own })).toBe(
      'The vote of its organizer in "Café", cast on 2026-07-02 at 08:05 UTC. ' +
        'Nothing deleted yet: run again with --yes to delete it.',
    );
    expect(said(byEmail, { outcome: 'deleted', title: 'Café', vote: own })).toBe(
      'Deleted the vote of its organizer in "Café", with its answers.',
    );
  });

  it('says the organizer has no vote of their own, and what names one sent by the link', () => {
    expect(said(byEmail, { outcome: 'organizer without vote', title: 'Café' })).toBe(
      'This email organizes "Café" and has no vote there as its organizer. One they sent signed ' +
        "out is any voter's: ask them for its edit link or, if the vote has one, its name. " +
        'Nothing deleted.',
    );
  });

  it('says the email is confirmed where it has not voted', () => {
    expect(said(byEmail, { outcome: 'found', title: 'Cena de verano', vote: null })).toBe(
      'The email is confirmed in "Cena de verano" and has not voted. ' +
        'Nothing deleted yet: run again with --yes to delete its confirmation.',
    );
    expect(said(byEmail, { outcome: 'deleted', title: 'Cena de verano', vote: null })).toBe(
      'Deleted the confirmation of the email in "Cena de verano", where it had not voted.',
    );
  });

  it('says no vote has the email, as this secret reads it', () => {
    expect(said(byEmail, { outcome: 'no vote', title: 'Cena de verano' })).toBe(
      'No vote of "Cena de verano" was cast with this email, if BETTER_AUTH_SECRET is the one ' +
        'the API runs with and was not changed since. Nothing deleted.',
    );
  });

  it('says the event asks for an email, and what to do with a name then', () => {
    expect(said(byName, { outcome: 'asks for email', title: 'Cena de verano' })).toBe(
      '"Cena de verano" asks its voters for an email, and no vote is looked for there by a name: ' +
        'use --email with the one this request came from or, if it finds none, have the voter ' +
        'write from the one they voted with, or that of their account if the event is theirs. ' +
        'Nothing deleted.',
    );
  });

  describe('of an event where votes or names were deleted on request before', () => {
    const since = new Date('2026-07-03T09:12:40Z');

    const askFirst =
      'Votes or names have been deleted there on request since 2026-07-03 at 09:12 UTC: if one ' +
      "was this voter's, this may be another person's, or one they keep. Ask them first.";

    it('says to ask the voter about the vote it found, before anything is deleted', () => {
      const deletion = { title: 'Cena de verano', vote: marta, deletionsSince: since };

      expect(said(byLink, { outcome: 'found', ...deletion })).toBe(
        `The vote of "Marta" in "Cena de verano", cast on 2026-07-01 at 10:22 UTC. ${askFirst} ` +
          'Nothing deleted yet: run again with --yes to delete it.',
      );
      expect(said(byEmail, { outcome: 'deleted', ...deletion })).toBe(
        'Deleted the vote of "Marta" in "Cena de verano", with its answers.',
      );
    });

    it('says, when it finds no vote nor name, that theirs may be one of them', () => {
      const nothing = { title: 'Cena de verano', deletionsSince: since };
      const theirs =
        'Votes or names have been deleted there on request since 2026-07-03 at 09:12 UTC: theirs ' +
        'may be one of them.';

      expect(said(byEmail, { outcome: 'no email', ...nothing })).toBe(
        '"Cena de verano" asks its voters for no email, and this one is not its organizer\'s: ask ' +
          `the voter for their edit link or, if the vote has one, their name. Nothing deleted. ${theirs}`,
      );
      expect(said(byName, { outcome: 'several', ...nothing, count: 2 })).toBe(
        '2 voters of "Cena de verano" have that name: nothing deleted. Ask the voter for their ' +
          `edit link, or the email of their account if the event is theirs. ${theirs}`,
      );
      expect(said(byEmail, { outcome: 'found', ...nothing, vote: null })).toBe(
        `The email is confirmed in "Cena de verano" and has not voted. ${theirs} Nothing deleted ` +
          'yet: run again with --yes to delete its confirmation.',
      );
    });

    it('says so too of a name on a list, without a vote', () => {
      const nobodyVoted = { title: 'Cena de verano', vote: null, deletionsSince: since };

      expect(said(byName, { outcome: 'found', ...nobodyVoted, listed: 'Marta' })).toBe(
        `"Marta" is on the list of who votes in "Cena de verano" and has not voted. ${askFirst} ` +
          'Nothing deleted yet: run again with --yes to delete the name.',
      );
      expect(said(byName, { outcome: 'found', ...nobodyVoted, saved: 'Marta' })).toBe(
        '"Marta" is not on the list of who votes in "Cena de verano", only on the saved list it ' +
          `came from. ${askFirst} Nothing deleted yet: run again with --yes to delete the name.`,
      );
    });
  });

  it('says the event asks for no email', () => {
    expect(said(byEmail, { outcome: 'no email', title: 'Cena de verano' })).toBe(
      '"Cena de verano" asks its voters for no email, and this one is not its organizer\'s: ask ' +
        'the voter for their edit link or, if the vote has one, their name. Nothing deleted.',
    );
  });

  describe('when the organizer may still keep the name of somebody they sent a link to', () => {
    it('says why nothing is deleted when no event has the link', () => {
      expect(said(byName, { outcome: 'no event' })).toBe(
        'No event has this link: it was deleted (6 months after its date, or with its ' +
          "organizer's account) or never existed, and nothing of it is kept. Nothing deleted. " +
          askTheOrganizer,
      );
    });

    it('says a cancelled event kept no votes', () => {
      expect(said(byName, { outcome: 'cancelled', title: 'Partido de pádel' })).toBe(
        '"Partido de pádel" was cancelled: its votes were deleted with it. Nothing deleted. ' +
          askTheOrganizer,
      );
    });

    it('says nobody has the name', () => {
      expect(said(byName, { outcome: 'no vote', title: 'Cena de verano' })).toBe(
        'No vote of "Cena de verano" is named "Marta", nor is anybody on a list of who votes ' +
          `there. Nothing deleted. ${askTheOrganizer}`,
      );
    });

    it('says only the organizer has the name, and what finds their vote', () => {
      expect(said(byName, { outcome: 'only its organizer', title: 'Cena de verano' })).toBe(
        'Only the organizer of "Cena de verano" has voted under that name, and a name never finds ' +
          'their vote: use --email if this request came from the email of their account. Nothing ' +
          `deleted. ${askTheOrganizer}`,
      );
    });
  });

  it('says what identifies a vote of an anonymous event', () => {
    expect(said(byName, { outcome: 'anonymous', title: 'Café' })).toBe(
      '"Café" is anonymous: its votes have no name. Ask the voter for their edit link, or the ' +
        'organizer for the email of their account. Nothing deleted.',
    );
  });

  it('says why a link may find nobody, and how to look for them then', () => {
    expect(said(byLink, { outcome: 'no vote', title: 'Cena de verano' })).toBe(
      'The edit link holds no vote of "Cena de verano" and is of nobody on a list there: it was ' +
        'deleted already, the organizer has changed who votes since, a letter of the link is wrong, ' +
        'or BETTER_AUTH_SECRET is not the one the API runs with or was changed since. Nothing ' +
        "deleted. If the organizer sent them that link, look for their name with the event's link: " +
        'it may still be on a list.',
    );
  });

  it('says how many voters share the name, and asks for the edit link', () => {
    expect(said(byName, { outcome: 'several', title: 'Cena de verano', count: 2 })).toBe(
      '2 voters of "Cena de verano" have that name: nothing deleted. Ask the voter for their edit ' +
        'link, or the email of their account if the event is theirs.',
    );
  });
});
