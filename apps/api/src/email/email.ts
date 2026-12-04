import nodemailer from 'nodemailer';

export interface EmailContent {
  readonly subject: string;
  readonly text: string;
  readonly html: string;
}

export interface OutgoingEmail extends EmailContent {
  readonly to: string;
  /**
   * The same each time this email is sent again, so mail clients take every copy for one message.
   * Without it, each send is a new message.
   */
  readonly id?: string | undefined;
}

/**
 * Port. Resolves once the email server took the email; rejects when it refused it or could not be
 * reached, with an error that may quote the address.
 */
export type SendEmail = (email: OutgoingEmail) => Promise<void>;

export interface SmtpSettings {
  readonly host: string;
  readonly port: number;
  /**
   * TLS required, with STARTTLS (Scaleway on 587). Off only for a local sink, whose certificate,
   * if it offers one, is not trusted: then nothing is encrypted.
   */
  readonly secure: boolean;
  /** Both or neither: a local sink takes mail without signing in. */
  readonly user?: string | undefined;
  readonly password?: string | undefined;
  /** The sender, e.g. `qando <no-reply@qando.app>`. */
  readonly from: string;
}

/** Waits that fit inside a request: Nodemailer's defaults reach two minutes. */
const connectionTimeoutMs = 10_000;
const socketTimeoutMs = 20_000;

/** One connection per email (no pool), as codes are sent one at a time. */
export function smtpEmail({ host, port, secure, user, password, from }: SmtpSettings): SendEmail {
  const senderDomain = from.slice(from.lastIndexOf('@') + 1).replace('>', '');
  const transport = nodemailer.createTransport({
    host,
    port,
    requireTLS: secure,
    ignoreTLS: !secure,
    ...(user !== undefined && password !== undefined && { auth: { user, pass: password } }),
    connectionTimeout: connectionTimeoutMs,
    greetingTimeout: connectionTimeoutMs,
    socketTimeout: socketTimeoutMs,
  });
  return async ({ to, subject, text, html, id }) => {
    await transport.sendMail({
      from,
      to,
      subject,
      text,
      html,
      ...(id !== undefined && { messageId: `<${id}@${senderDomain}>` }),
    });
  };
}
