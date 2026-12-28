import { rememberSignOut } from '../../core/auth/last-sign-out';
import { type KeptCode, forgetCode, keepCode, keptCode } from './kept-code';

const evas: KeptCode = {
  name: 'Eva',
  email: 'eva@example.com',
  token: 'gnBC8IUdhskzM84pbChyLw',
  choice: 'days',
  resendAt: 1_781_510_430_000,
};

describe('the code a tab waits for', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
    sessionStorage.clear();
  });

  it('is kept for its event alone', () => {
    keepCode('k3Jd9', evas);

    expect(keptCode('k3Jd9')).toEqual(evas);
    expect(keptCode('m8Qz2')).toBeNull();
  });

  it('is none until one is kept', () => {
    expect(keptCode('k3Jd9')).toBeNull();
  });

  it('is forgotten with its event, not with another', () => {
    keepCode('k3Jd9', evas);

    forgetCode('m8Qz2');
    expect(keptCode('k3Jd9')).toEqual(evas);

    forgetCode('k3Jd9');
    expect(sessionStorage).toHaveLength(0);
  });

  it('is not shown once somebody has signed out of the browser', () => {
    keepCode('k3Jd9', evas);

    rememberSignOut();

    expect(keptCode('k3Jd9')).toBeNull();
    forgetCode('k3Jd9');
    expect(sessionStorage).toHaveLength(0);
  });

  it('is kept as well after a sign-out before it', () => {
    rememberSignOut();

    keepCode('k3Jd9', evas);

    expect(keptCode('k3Jd9')).toEqual(evas);
  });

  it('is none where the browser refuses its storage', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('refused', 'SecurityError');
    });
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('refused', 'SecurityError');
    });

    keepCode('k3Jd9', evas);
    forgetCode('k3Jd9');

    expect(keptCode('k3Jd9')).toBeNull();
  });
});
