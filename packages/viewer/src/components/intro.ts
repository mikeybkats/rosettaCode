import { FASTElement, css, html, observable, repeat, when } from '@microsoft/fast-element';
import { findGlossaryTerm, italicParts, prosePieces, termsUsedIn, type Diagram, type GlossaryTerm, type IntroCard, type Priority, type ProsePiece, type Range } from '@awt/schema';
import type { Layout } from '../store.js';
import { baseStyles, emit, termAnchor } from './shared.js';
import './term.js';

type Change = IntroCard['changes'][number] & { sectionTitle: string };

/**
 * `<awt-intro>`: the first thing a reviewer sees. The story before any code: the problem, then the
 * main changes and why each is needed. Full width, with the overview diagram.
 */
export class AwtIntro extends FASTElement {
  declare card: IntroCard | null;
  declare sectionTitles: Record<string, string>;
  declare priorities: Priority[];
  declare diagram: Diagram | null;
  declare range: Range | null;
  declare layouts: Record<string, Layout>;
  declare cardCount: number;
  declare filesChanged: number;
  declare glossary: GlossaryTerm[];

  get changes(): Change[] {
    return (this.card?.changes ?? []).map((c) => ({ ...c, sectionTitle: this.sectionTitles?.[c.section] ?? c.section }));
  }

  get titleParts() {
    return italicParts(this.card?.title ?? '');
  }

  get problemParts(): ProsePiece[] {
    return prosePieces(this.card?.problem ?? '');
  }

  get usedTerms(): GlossaryTerm[] {
    const card = this.card;
    if (!card) return [];
    return termsUsedIn([card.title, card.problem, ...card.changes.flatMap((c) => [c.what, c.why])], this.glossary ?? []);
  }

  definitionFor(term: string): string {
    return findGlossaryTerm(this.glossary ?? [], term)?.definition ?? '';
  }

  namedParts(text: string) {
    return italicParts(text).map((part) => (part.type === 'em' ? { ...part, definition: this.definitionFor(part.text) } : part));
  }

  start() {
    emit(this, 'awt-move', { delta: 1 });
  }
}
for (const name of ['card', 'sectionTitles', 'priorities', 'diagram', 'range', 'layouts', 'cardCount', 'filesChanged', 'glossary']) observable(AwtIntro.prototype, name);

AwtIntro.define({
  name: 'awt-intro',
  template: html<AwtIntro>`${when(
    (x) => x.card,
    html<AwtIntro>`
      <div class="page">
        <article>
          <p class="eyebrow">Introduction</p>
          <h1>
            ${repeat(
              (x) => x.titleParts,
              html`${when((p) => p.type === 'text', html`${(p) => p.text}`)}${when((p) => p.type === 'em', html`<em>${(p) => p.text}</em>`)}`,
            )}
          </h1>
          <p class="files">${(x) => (x.filesChanged === 1 ? '1 file changed' : `${x.filesChanged ?? 0} files changed`)}</p>
          <p class="problem">
            ${repeat(
              (x) => x.problemParts,
              html<ProsePiece>`
                ${when((p) => p.type === 'text', html<ProsePiece>`${(p) => (p.type === 'text' ? p.text : '')}`)}
                ${when(
                  (p) => p.type === 'em',
                  html<ProsePiece, AwtIntro>`<awt-term :term="${(p) => (p.type === 'em' ? p.text : '')}" :definition="${(p, c) => (p.type === 'em' ? c.parent.definitionFor(p.text) : '')}"></awt-term>`,
                )}
                ${when((p) => p.type === 'break', html`<br />`)}
              `,
            )}
          </p>

          <h2>What changes, and why</h2>
          <ol class="changes">
            ${repeat(
              (x) => x.changes,
              html<Change, AwtIntro>`<li>
                <strong>
                  ${repeat(
                    (c, x) => x.parent.namedParts(c.what),
                    html`${when((p) => p.type === 'text', html`${(p) => p.text}`)}${when(
                (p) => p.type === 'em',
                html`<awt-term :term="${(p) => p.text}" :definition="${(p) => p.definition ?? ''}"></awt-term>`,
              )}`,
                  )}
                </strong>
                <span class="why">
                  ${repeat(
                    (c, x) => x.parent.namedParts(c.why),
                    html`${when((p) => p.type === 'text', html`${(p) => p.text}`)}${when(
                (p) => p.type === 'em',
                html`<awt-term :term="${(p) => p.text}" :definition="${(p) => p.definition ?? ''}"></awt-term>`,
              )}`,
                  )}
                </span>
                <span class="tag" title="The sub-problem this solves">${(c) => c.sectionTitle}</span>
              </li>`,
            )}
          </ol>

          <h2>Priorities</h2>
          ${when(
            (x) => (x.priorities?.length ?? 0) > 0,
            html<AwtIntro>`<ul class="priorities" aria-label="Fit priorities">
              ${repeat(
                (x) => x.priorities,
                html<Priority>`<li>
                  <span class="priority-head">
                    <span class="priority-label">${(p) => p.label}</span>
                    <span class="weight" title="weight">×${(p) => p.weight}</span>
                  </span>
                  ${when((p) => Boolean(p.description), html<Priority>`<span class="meaning">${(p) => p.description}</span>`)}
                </li>`,
              )}
            </ul>`,
            html`<p class="muted">None defined. Fit on later cards is unknown.</p>`,
          )}

          ${when(
            (x) => x.card!.links.length > 0,
            html<AwtIntro>`<p class="links">
              ${repeat(
                (x) => x.card!.links,
                html<{ label: string; url: string }>`<a href="${(l) => l.url}" target="_blank" rel="noopener">${(l) => l.label} ↗</a>`,
              )}
            </p>`,
          )}

          ${when(
            (x) => x.usedTerms.length > 0,
            html<AwtIntro>`<section class="terms" aria-label="Terms">
              <h2>Terms</h2>
              <dl>
                ${repeat(
                  (x) => x.usedTerms,
                  html<GlossaryTerm>`<div id="${(t) => termAnchor(t.term)}">
                    <dt>${(t) => t.term}</dt>
                    <dd>${(t) => t.definition}</dd>
                  </div>`,
                )}
              </dl>
            </section>`,
          )}

          <p class="start">
            <button class="primary" id="start" @click="${(x) => x.start()}">Start the tour →</button>
            <span class="muted">${(x) => x.cardCount} cards · <kbd>j</kbd> / <kbd>k</kbd> to step</span>
          </p>
        </article>

        ${when(
          (x) => x.diagram,
          html<AwtIntro>`<awt-diagram
            class="overview"
            :diagram="${(x) => x.diagram}"
            :focusIds="${(x) => x.card?.diagram?.focus ?? []}"
            :range="${(x) => x.range}"
            :layouts="${(x) => x.layouts}"
          ></awt-diagram>`,
        )}
      </div>
    `,
  )}`,
  styles: [
    baseStyles,
    css`
      :host {
        display: block;
        height: 100%;
        overflow-y: auto;
      }
      .page {
        display: grid;
        grid-template-columns: minmax(0, 5fr) minmax(0, 6fr);
        gap: 28px;
        max-width: 1500px;
        min-height: 100%;
        margin: 0 auto;
        padding: 28px 32px;
      }
      @media (max-width: 1100px) {
        .page {
          grid-template-columns: minmax(0, 1fr);
        }
        .overview {
          height: 420px;
        }
      }
      @media (max-width: 640px) {
        .page {
          gap: 18px;
          padding: 18px 16px;
        }
        h1 {
          font-size: 1.6em;
        }
      }
      article {
        line-height: 1.55;
        max-width: 640px;
        min-width: 0;
      }
      .eyebrow {
        font-size: 0.8em;
        font-weight: 600;
        letter-spacing: 0.08em;
        text-transform: uppercase;
        color: var(--awt-muted);
      }
      h1 {
        font-size: 2em;
        font-weight: 650;
        line-height: 1.18;
        margin: 6px 0 8px;
        overflow-wrap: anywhere;
      }
      .files {
        margin: 0 0 14px;
        font-weight: 600;
        color: var(--awt-muted);
      }
      .problem {
        font-size: 1.12em;
      }
      h2 {
        font-size: 0.8em;
        font-weight: 600;
        text-transform: uppercase;
        letter-spacing: 0.05em;
        color: var(--awt-muted);
        margin: 26px 0 8px;
      }
      .changes {
        margin: 0;
        padding: 0;
        list-style: none;
        counter-reset: change;
      }
      .changes li {
        counter-increment: change;
        position: relative;
        padding: 9px 12px 9px 42px;
        border: 1px solid var(--awt-border);
        border-radius: 6px;
        margin-bottom: 8px;
        background: var(--awt-panel);
      }
      .changes li::before {
        content: counter(change);
        position: absolute;
        left: 12px;
        top: 9px;
        width: 20px;
        height: 20px;
        border-radius: 50%;
        background: var(--awt-button);
        color: var(--awt-button-fg);
        font-size: 0.85em;
        font-weight: 600;
        text-align: center;
        line-height: 20px;
      }
      .changes strong {
        display: block;
        font-size: 1.05em;
      }
      .why {
        display: block;
        margin-bottom: 4px;
      }
      .changes .tag {
        max-width: 100%;
        white-space: normal;
        overflow-wrap: anywhere;
      }
      .priorities {
        list-style: none;
        margin: 0;
        padding: 0;
      }
      .priorities li {
        padding: 8px 0;
        border-bottom: 1px solid var(--awt-border);
      }
      .priorities li:last-child {
        border-bottom: none;
        padding-bottom: 0;
      }
      .priority-head {
        display: flex;
        justify-content: space-between;
        align-items: baseline;
        gap: 12px;
      }
      .priority-label {
        font-weight: 600;
      }
      .weight {
        color: var(--awt-muted);
        font-variant-numeric: tabular-nums;
      }
      .meaning {
        display: block;
        color: var(--awt-muted);
        margin-top: 2px;
      }
      .links {
        display: flex;
        gap: 14px;
        margin-top: 16px;
      }
      .start {
        display: flex;
        align-items: center;
        gap: 14px;
        margin-top: 28px;
      }
      .start button {
        font-size: 1.1em;
        padding: 8px 20px;
      }
      kbd {
        font-family: var(--awt-mono);
        font-size: 0.9em;
        border: 1px solid var(--awt-border);
        border-radius: 3px;
        padding: 0 4px;
      }
      .overview {
        min-width: 0;
        min-height: 420px;
        border: 1px solid var(--awt-border);
        border-radius: 8px;
        overflow: hidden;
      }
    `,
  ],
});
