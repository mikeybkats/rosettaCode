import { FASTElement, css, html, observable, when } from '@microsoft/fast-element';
import { baseStyles } from './shared.js';

const EDGE = 8;
const GAP = 6;

interface PopoverBox {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

/** Viewport-clamped top-left for a definition popover under its term. */
export function popoverPoint(
  anchor: PopoverBox,
  size: { width: number; height: number },
  viewport: { width: number; height: number },
): { x: number; y: number } {
  let x = anchor.left;
  let y = anchor.bottom + GAP;
  if (y + size.height > viewport.height - EDGE) y = anchor.top - size.height - GAP;
  x = clamp(x, EDGE, viewport.width - size.width - EDGE);
  y = clamp(y, EDGE, viewport.height - size.height - EDGE);
  return { x: Math.round(x), y: Math.round(y) };
}

function clamp(value: number, min: number, max: number): number {
  if (max < min) return min;
  return Math.min(Math.max(min, value), max);
}

/**
 * `<awt-term>`: an italic code-object name. Hover or focus opens a native popover with the
 * glossary definition. The Terms list at the bottom of the card stays the full glossary.
 */
export class AwtTerm extends FASTElement {
  declare term: string;
  declare definition: string;

  private readonly hideOnScroll = () => this.hide();

  connectedCallback() {
    super.connectedCallback();
    window.addEventListener('scroll', this.hideOnScroll, true);
  }

  disconnectedCallback() {
    window.removeEventListener('scroll', this.hideOnScroll, true);
    this.hide();
    super.disconnectedCallback();
  }

  show() {
    const popover = this.definitionPopover();
    const anchor = this.anchor();
    if (!popover || !anchor || !this.definition) return;
    popover.style.left = '-10000px';
    popover.style.top = '-10000px';
    try {
      popover.showPopover();
    } catch {
      // Already open.
    }
    const point = popoverPoint(anchor.getBoundingClientRect(), { width: popover.offsetWidth, height: popover.offsetHeight }, {
      width: window.innerWidth,
      height: window.innerHeight,
    });
    popover.style.left = `${point.x}px`;
    popover.style.top = `${point.y}px`;
  }

  hide() {
    try {
      this.definitionPopover()?.hidePopover();
    } catch {
      // Already closed.
    }
  }

  leave(event: Event) {
    const next = (event as MouseEvent).relatedTarget;
    if (next instanceof Node && (this.contains(next) || Boolean(this.shadowRoot?.contains(next)))) return;
    this.hide();
  }

  onKey(event: KeyboardEvent) {
    if (event.key === 'Escape') {
      this.hide();
      return;
    }
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      this.show();
    }
  }

  private anchor(): HTMLElement | null {
    return this.shadowRoot?.querySelector('.term') ?? null;
  }

  private definitionPopover(): (HTMLElement & { showPopover(): void; hidePopover(): void }) | null {
    return this.shadowRoot?.querySelector('.definition') ?? null;
  }
}
for (const name of ['term', 'definition']) observable(AwtTerm.prototype, name);

AwtTerm.define({
  name: 'awt-term',
  template: html<AwtTerm>`
    ${when(
      (x) => Boolean(x.definition),
      html<AwtTerm>`
        <span
          class="term"
          tabindex="0"
          aria-describedby="definition"
          @mouseenter="${(x) => x.show()}"
          @mouseleave="${(x, c) => x.leave(c.event)}"
          @focus="${(x) => x.show()}"
          @blur="${(x, c) => x.leave(c.event)}"
          @click="${(x) => x.show()}"
          @keydown="${(x, c) => x.onKey(c.event as KeyboardEvent)}"
          >${(x) => x.term}</span
        >
        <div
          class="definition"
          id="definition"
          popover="manual"
          role="tooltip"
          @mouseenter="${(x) => x.show()}"
          @mouseleave="${(x, c) => x.leave(c.event)}"
        >
          ${(x) => x.definition}
        </div>
      `,
    )}
    ${when((x) => !x.definition, html<AwtTerm>`<em>${(x) => x.term}</em>`)}
  `,
  styles: [
    baseStyles,
    css`
      :host {
        display: inline;
      }
      .term {
        font-style: italic;
        cursor: help;
        text-decoration: underline dotted;
        text-underline-offset: 2px;
      }
      .term:hover,
      .term:focus-visible {
        color: var(--awt-link);
      }
      .term:focus-visible {
        outline: 1px solid var(--awt-accent);
        outline-offset: 1px;
      }
      .definition {
        display: none;
        box-sizing: border-box;
        margin: 0;
        padding: 8px 10px;
        max-width: 18rem;
        border: 1px solid var(--awt-border);
        border-radius: 6px;
        background: var(--awt-panel);
        color: var(--awt-fg);
        font-style: normal;
        font-size: 0.92em;
        line-height: 1.4;
        box-shadow: 0 6px 16px color-mix(in srgb, var(--awt-fg) 14%, transparent);
      }
      .definition:popover-open {
        display: block;
        inset: unset;
        position: fixed;
      }
    `,
  ],
});
