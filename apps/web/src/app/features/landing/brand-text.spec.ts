import { TestBed } from '@angular/core/testing';
import { BrandText } from './brand-text';

describe('BrandText', () => {
  async function render(text: string): Promise<HTMLElement> {
    const fixture = TestBed.createComponent(BrandText);
    fixture.componentRef.setInput('text', text);
    await fixture.whenStable();
    return fixture.nativeElement as HTMLElement;
  }

  function bold(element: HTMLElement): (string | null)[] {
    return [...element.querySelectorAll('strong')].map((part) => part.textContent);
  }

  it.each([
    ['at the start', 'qando encuentra la fecha', 1],
    ['in the middle, between marks', 'Ponle de nombre «qando» y pega', 1],
    ['at the end', 'Vota con qando', 1],
    ['each time it is said', 'qando y qando.', 2],
  ])("writes the product's name in bold %s", async (_where, text, times) => {
    const element = await render(text);

    expect(bold(element)).toEqual(Array.from({ length: times }, () => 'qando'));
    expect(element.textContent).toBe(text);
  });

  it.each(['https://qando.app/api/mcp', 'qando.app/vote/…', 'qandos', 'miqando', '¿Cuándo?'])(
    'writes "%s" as it is: an address, another word',
    async (text) => {
      const element = await render(text);

      expect(bold(element)).toEqual([]);
      expect(element.textContent).toBe(text);
    },
  );
});
