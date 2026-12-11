import { byPerson, onPageInput } from './page-input';

describe('onPageInput', () => {
  const inputs = ['touchstart', 'touchmove', 'pointerdown', 'wheel', 'keydown'];
  let box: HTMLElement;

  beforeEach(() => {
    box = document.createElement('div');
    document.body.append(box);
  });

  afterEach(() => {
    box.remove();
  });

  it.each(inputs)('tells of each input (%s), also one that an element stops', (input) => {
    const told = vi.fn();
    const stop = onPageInput(told);
    box.addEventListener(input, (event) => {
      event.stopPropagation();
    });

    box.dispatchEvent(new Event(input, { bubbles: true }));
    box.dispatchEvent(new Event(input, { bubbles: true }));
    stop();

    expect(told).toHaveBeenCalledTimes(2);
  });

  it.each(inputs)('tells of nothing done to what is inert, as no person does (%s)', (input) => {
    const told = vi.fn();
    const stop = onPageInput(told);
    const inside = document.createElement('p');
    box.append(inside);
    box.setAttribute('inert', '');

    inside.dispatchEvent(new Event(input, { bubbles: true }));
    expect(told).not.toHaveBeenCalled();
    document.dispatchEvent(new Event(input, { bubbles: true }));
    expect(told).toHaveBeenCalledOnce();
    stop();
  });

  it.each(inputs)('tells of nothing once stopped (%s)', (input) => {
    const told = vi.fn();
    onPageInput(told)();

    box.dispatchEvent(new Event(input, { bubbles: true }));

    expect(told).not.toHaveBeenCalled();
  });
});

describe('byPerson', () => {
  it('takes for a person’s the drag of a finger put down on what has gone inert since', () => {
    const card = document.createElement('div');
    card.setAttribute('inert', '');

    expect(byPerson({ target: card, isTrusted: true })).toBe(true);
    expect(byPerson({ target: card, isTrusted: false })).toBe(false);
  });
});
