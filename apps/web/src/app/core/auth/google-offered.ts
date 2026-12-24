/**
 * Whether Google signs people in from this browser: it refuses the ones that apps carry inside. On
 * Apple's systems most of those give no name of their own, only leave out Safari's.
 */
export function googleOffered(): boolean {
  const browser = navigator.userAgent;
  const inAppleApp =
    /\((iPhone|iPad|iPod|Macintosh).*AppleWebKit/.test(browser) && !browser.includes(' Safari/');
  const inOtherApp = /; wv\)|Instagram|FBA[NV]\/| Line\/|MicroMessenger|Snapchat/.test(browser);
  return !inAppleApp && !inOtherApp;
}
