import { googleOffered } from './google-offered';

const iPhone = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15';
const android = 'Mozilla/5.0 (Linux; Android 15; Pixel 8';

describe('googleOffered', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  function offeredTo(userAgent: string): boolean {
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(userAgent);
    return googleOffered();
  }

  it.each([
    [
      'Safari on an iPhone',
      `${iPhone} (KHTML, like Gecko) Version/18.6 Mobile/15E148 Safari/604.1`,
    ],
    [
      'Chrome on an iPhone',
      `${iPhone} (KHTML, like Gecko) CriOS/140.0.7339.39 Mobile/15E148 Safari/604.1`,
    ],
    [
      'Chrome on Android',
      `${android}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36`,
    ],
    [
      'Safari on a Mac or an iPad',
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.6 Safari/605.1.15',
    ],
    [
      'Firefox on a Mac',
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:143.0) Gecko/20100101 Firefox/143.0',
    ],
    [
      'Edge on Windows',
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36 Edg/140.0.0.0',
    ],
  ])('is true in %s', (_browser, userAgent) => {
    expect(offeredTo(userAgent)).toBe(true);
  });

  it.each([
    ['an app on an iPhone', `${iPhone} (KHTML, like Gecko) Mobile/15E148`],
    [
      'an app on an iPod',
      `${iPhone.replaceAll('iPhone', 'iPod')} (KHTML, like Gecko) Mobile/15E148`,
    ],
    [
      'an app on an iPad',
      `${iPhone.replaceAll('iPhone', 'iPad')} (KHTML, like Gecko) Mobile/15E148`,
    ],
    [
      'an app on an iPad that asks for the pages of a computer',
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)',
    ],
    [
      'an app on Android',
      `${android}; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/140.0.0.0 Mobile Safari/537.36`,
    ],
    [
      'Instagram',
      `${android}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36 Instagram 390.0.0.43.81 Android`,
    ],
    [
      'Facebook on Android',
      `${android}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36 [FB_IAB/FB4A;FBAV/530.0.0.48.74;]`,
    ],
    [
      'Messenger on an iPhone',
      `${iPhone} (KHTML, like Gecko) Mobile/15E148 Safari/604.1 [FBAN/MessengerForiOS;FBDV/iPhone16,2]`,
    ],
    ['Line', `${iPhone} (KHTML, like Gecko) Mobile/15E148 Safari/604.1 Line/15.14.0`],
    [
      'WeChat',
      `${android}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36 MicroMessenger/8.0.60`,
    ],
    [
      'Snapchat',
      `${iPhone} (KHTML, like Gecko) Mobile/15E148 Snapchat/13.55.0.42 (like Safari/8621.3.11, panda)`,
    ],
  ])('is false inside %s', (_app, userAgent) => {
    expect(offeredTo(userAgent)).toBe(false);
  });
});
