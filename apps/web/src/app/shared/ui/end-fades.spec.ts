import { endFades } from './end-fades';

describe('endFades', () => {
  it('ends what moves in each element, and in what is inside it', () => {
    const others = [document.createElement('div'), document.createElement('div')];
    const finish = vi.fn();
    const asked = vi.fn<(options: unknown) => unknown>(() => [{ finish }, { finish }]);
    for (const each of others) Object.defineProperty(each, 'getAnimations', { value: asked });

    endFades(others);

    expect(asked.mock.calls).toEqual([[{ subtree: true }], [{ subtree: true }]]);
    expect(finish).toHaveBeenCalledTimes(4);
  });

  it('does nothing in a browser without animations', () => {
    const kept = Object.getOwnPropertyDescriptor(Element.prototype, 'getAnimations');
    Reflect.deleteProperty(Element.prototype, 'getAnimations');

    expect(() => {
      endFades([document.createElement('div')]);
    }).not.toThrow();

    if (kept) Object.defineProperty(Element.prototype, 'getAnimations', kept);
  });
});
