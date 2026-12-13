import { FASTElement, css, html } from '@microsoft/fast-element';

/** `<awt-fit-badge rating="good|mixed|poor|unknown" [label] [compact]>`: a coloured dot and a word. */
export class AwtFitBadge extends FASTElement {
  declare rating: string;
  declare label: string;
}

const SYMBOL: Record<string, string> = { good: '●', mixed: '◐', poor: '○', unknown: '?' };

AwtFitBadge.define({
  name: 'awt-fit-badge',
  attributes: ['rating', 'label'],
  template: html<AwtFitBadge>`<span
    class="badge ${(x) => x.rating || 'unknown'}"
    role="img"
    aria-label="fit: ${(x) => x.rating || 'unknown'}"
    title="Fit against priorities: ${(x) => x.rating || 'unknown'}"
    ><span class="dot" aria-hidden="true">${(x) => SYMBOL[x.rating] ?? '?'}</span
    ><span class="text">${(x) => x.label || x.rating || 'unknown'}</span></span
  >`,
  styles: css`
    :host {
      display: inline-flex;
    }
    .badge {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 0 7px 0 5px;
      border: 1px solid currentColor;
      border-radius: 999px;
      font-size: 0.82em;
      line-height: 1.6;
      white-space: nowrap;
      color: var(--awt-unknown);
    }
    /* The symbol differs per rating, so the badge doesn't rely on colour alone. */
    .dot {
      font-size: 0.9em;
    }
    .good {
      color: var(--awt-good);
    }
    .mixed {
      color: var(--awt-mixed);
    }
    .poor {
      color: var(--awt-poor);
    }
    :host([compact]) .text {
      display: none;
    }
    :host([compact]) .badge {
      border: none;
      padding: 0;
      font-size: 1em;
    }
  `,
});
