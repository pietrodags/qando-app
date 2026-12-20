// jsdom has neither modal dialogs nor popovers. A dialog taken away open closes itself, also as a
// spec's fixture is destroyed, after the spec has removed its own stand-ins; and one that closes
// shows itself on as a popover while it fades. These let any spec run with dialogs; a spec that
// looks at them stands in its own on `HTMLDialogElement.prototype`, which hides these.
const everyElement: Partial<HTMLDialogElement> = HTMLElement.prototype;
everyElement.showModal ??= function (this: HTMLElement): void {
  this.setAttribute('open', '');
};
everyElement.close ??= function (this: HTMLElement): void {
  if (!this.hasAttribute('open')) return;
  this.removeAttribute('open');
  this.dispatchEvent(new Event('close'));
};
everyElement.showPopover ??= (): void => undefined;
