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
