// jsdom has neither modal dialogs nor popovers. A dialog closes itself when it is destroyed open,
// also as a spec's fixture is destroyed after the spec removed its own stand-ins, and shows itself
// as a popover while it fades. On `Element.prototype`, below where specs put their own (`showModal`
// and `close` on `HTMLDialogElement.prototype`, `showPopover` on `HTMLElement.prototype`): there,
// a spec that deletes its own would delete these for the rest of its file.
const everyElement: Partial<HTMLDialogElement> = Element.prototype;
everyElement.showModal ??= function (this: HTMLElement): void {
  this.setAttribute('open', '');
};
everyElement.close ??= function (this: HTMLElement): void {
  if (!this.hasAttribute('open')) return;
  this.removeAttribute('open');
  this.dispatchEvent(new Event('close'));
};
everyElement.showPopover ??= (): void => undefined;
