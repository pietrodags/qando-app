import type { EmailContent } from '../../email/email.js';
import { renderEmail } from '../../email/render-email.js';

export interface SignInCodeEmailData {
  readonly code: string;
  /**
   * The account's stored name, never one a browser sent, which could put any text in an email
   * qando signs and sends to someone else. None for an email without an account yet.
   */
  readonly name: string | undefined;
  readonly siteUrl: string;
}

export function signInCodeEmail(data: SignInCodeEmailData): EmailContent {
  return codeEmail('entrar', data);
}

/**
 * Names neither the event nor its organizer: anybody can create an event and ask for a code to any
 * address, and qando would send their words to strangers in its own name.
 */
export function voterCodeEmail(data: SignInCodeEmailData): EmailContent {
  return codeEmail('votar', data);
}

/** The code goes in the subject, readable in a phone notification. */
function codeEmail(
  purpose: 'entrar' | 'votar',
  { code, name, siteUrl }: SignInCodeEmailData,
): EmailContent {
  return renderEmail({
    subject: `${code} es tu código de qando`,
    preview: 'Caduca en 10 minutos.',
    name,
    blocks: [
      { kind: 'lead', text: [`Tu código para ${purpose} en `, { strong: 'qando' }, ' es:'] },
      { kind: 'code', code },
      { kind: 'paragraph', text: ['Caduca en 10 minutos.'] },
    ],
    footer: ['Si no lo has pedido tú, ignora este mensaje.'],
    siteUrl,
  });
}

/**
 * The subject leaves the code out: it names what the email is for, so a notification is never
 * taken for a sign-in.
 */
export function deletionCodeEmail({ code, name, siteUrl }: SignInCodeEmailData): EmailContent {
  return renderEmail({
    subject: 'Tu código para eliminar tu cuenta de qando',
    preview: 'Caduca en 10 minutos.',
    name,
    blocks: [
      {
        kind: 'lead',
        text: [
          'Escribe este código en ',
          { strong: 'qando' },
          ' para eliminar tu cuenta y todos tus eventos.',
        ],
      },
      { kind: 'code', code },
      { kind: 'paragraph', text: ['Caduca en 10 minutos.'] },
    ],
    footer: ['Si no has sido tú, ignora este email: tu cuenta sigue como estaba.'],
    siteUrl,
  });
}
