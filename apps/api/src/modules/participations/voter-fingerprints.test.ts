import { describe, expect, it } from 'vitest';
import { voterFingerprints } from './voter-fingerprints.js';

const fingerprintOf = voterFingerprints('a secret of the server');

describe('voterFingerprints', () => {
  it('knows an email again in its event', () => {
    expect(fingerprintOf('cena', 'eva@example.com')).toBe(fingerprintOf('cena', 'eva@example.com'));
  });

  it('tells emails apart, and the same email in two events', () => {
    const fingerprints = [
      fingerprintOf('cena', 'eva@example.com'),
      fingerprintOf('cena', 'luis@example.com'),
      fingerprintOf('viaje', 'eva@example.com'),
    ];
    expect(new Set(fingerprints).size).toBe(3);
  });

  it.each([
    ['what follows a "+"', 'eva@example.com', 'eva+cena@example.com'],
    ['whatever follows the first "+"', 'eva@example.com', 'eva+cena+2@example.com'],
    ['the dots of a Gmail address', 'evaruiz@gmail.com', 'e.va.ruiz@gmail.com'],
    ['both in a Gmail address', 'evaruiz@gmail.com', 'eva.ruiz+cena.2@gmail.com'],
    ['Gmail’s other domain', 'evaruiz@gmail.com', 'eva.ruiz@googlemail.com'],
    ['what Proton leaves out', 'evaruiz@proton.me', 'e.va-ru_iz+cena@proton.me'],
    [
      'what Proton leaves out, in its first domain',
      'evaruiz@protonmail.ch',
      'eva-ruiz@protonmail.ch',
    ],
    ['what Proton leaves out, in its .com', 'evaruiz@protonmail.com', 'eva_ruiz@protonmail.com'],
    ['what Proton leaves out, in its short domain', 'evaruiz@pm.me', 'eva.ruiz@pm.me'],
  ])('knows a mailbox however its email is written: %s', (_, email, sameMailbox) => {
    expect(fingerprintOf('cena', sameMailbox)).toBe(fingerprintOf('cena', email));
  });

  it.each([
    ['the name in Gmail', 'eva@gmail.com', 'luis@gmail.com'],
    ['the hyphens of a Gmail address', 'evaruiz@gmail.com', 'eva-ruiz@gmail.com'],
    ['the dots in any other domain', 'evaruiz@example.com', 'eva.ruiz@example.com'],
    ['the domain', 'eva@example.com', 'eva@example.org'],
    ['a domain that ends as Gmail’s', 'eva.ruiz@notgmail.com', 'evaruiz@notgmail.com'],
    ['a domain that starts as Gmail’s', 'eva.ruiz@gmail.com.es', 'evaruiz@gmail.com.es'],
    ['a name that starts with "+"', '+eva@example.com', '+luis@example.com'],
  ])('tells two mailboxes apart by %s', (_, email, another) => {
    expect(fingerprintOf('cena', another)).not.toBe(fingerprintOf('cena', email));
  });

  it('is of the server’s secret: nobody else can try addresses against it', () => {
    expect(voterFingerprints('another secret')('cena', 'eva@example.com')).not.toBe(
      fingerprintOf('cena', 'eva@example.com'),
    );
  });

  it('stays the same from one version to the next, or the votes stored would lose their email', () => {
    expect(fingerprintOf('cena', 'eva@example.com')).toBe(
      '0bccb97f3115f13d9f479939bbbcb25be516677b99c5c8776cb9b66303825256',
    );
  });
});
