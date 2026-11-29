// jsdom has no Web Animations API, and Angular reads whether the browser has it once, as it loads:
// without it, an element's `animate.leave` never runs and the element goes at once. Each spec still
// stands in the animations it waits for; this only tells Angular, before it loads, that it can.
const prototype: Partial<Element> = Element.prototype;
prototype.getAnimations ??= (): Animation[] => [];
