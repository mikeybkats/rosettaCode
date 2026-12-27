import { FASTElement, css, html, observable, when } from '@microsoft/fast-element';
import { baseStyles, emit } from './shared.js';

/**
 * `<awt-term>`: an italic code-object name. Hover shows the definition; a click asks the card
 * to scroll to that definition at the bottom.
 */
export class AwtTerm extends FASTElement {
  declare term: string;
  declare definition: string;

  show() {
    if (this.definition) emit(this, 'awt-term', { term: this.term });
  }
}
for (const name of ['term', 'definition']) observable(AwtTerm.prototype, name);

AwtTerm.define({
  name: 'awt-term',
  template: html<AwtTerm>`
    ${when(
      (x) => Boolean(x.definition),
      html<AwtTerm>`<button class="term" title="${(x) => x.definition}" @click="${(x) => x.show()}">${(x) => x.term}</button>`,
    )}
    ${when((x) => !x.definition, html<AwtTerm>`<em>${(x) => x.term}</em>`)}
  `,
  styles: [
    baseStyles,
    css`
      :host {
        display: inline;
      }
    `,
  ],
});
