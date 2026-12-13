import { FASTElement, css, html, observable, repeat, when } from '@microsoft/fast-element';
import type { Diagram, IntroCard, Priority, Range } from '@awt/schema';
import type { Layout } from '../store.js';
import { baseStyles, emit } from './shared.js';

type Change = IntroCard['changes'][number] & { sectionTitle: string };

/**
 * `<awt-intro>`: the first thing a reviewer sees. The story before any code: the problem, the main
 * changes and why each is needed, and what to look out for. Full width, with the overview diagram.
 */
export class AwtIntro extends FASTElement {
  declare card: IntroCard | null;
  declare sectionTitles: Record<string, string>;
  declare priorities: Priority[];
  declare diagram: Diagram | null;
  declare range: Range | null;
  declare layouts: Record<string, Layout>;
  declare cardCount: number;

  get changes(): Change[] {
    return (this.card?.changes ?? []).map((c) => ({ ...c, sectionTitle: this.sectionTitles?.[c.section] ?? c.section }));
  }

  start() {
    emit(this, 'awt-move', { delta: 1 });
  }
}
for (const name of ['card', 'sectionTitles', 'priorities', 'diagram', 'range', 'layouts', 'cardCount']) observable(AwtIntro.prototype, name);

AwtIntro.define({
  name: 'awt-intro',
  template: html<AwtIntro>`${when(
    (x) => x.card,
    html<AwtIntro>`
      <div class="page">
        <article>
          <p class="eyebrow">Introduction</p>
          <h1>${(x) => x.card!.title}</h1>
          <p class="problem">${(x) => x.card!.problem}</p>

          <h2>What changes, and why</h2>
          <ol class="changes">
            ${repeat(
              (x) => x.changes,
              html<Change>`<li>
                <strong>${(c) => c.what}</strong>
                <span class="why">${(c) => c.why}</span>
                <span class="tag" title="The sub-problem this solves">${(c) => c.sectionTitle}</span>
              </li>`,
            )}
          </ol>

          <h2>Look out for</h2>
          <ul class="focus">
            ${repeat((x) => x.card!.reviewFocus, html<string>`<li>${(item) => item}</li>`)}
          </ul>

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
        grid-template-columns: minmax(320px, 5fr) minmax(360px, 6fr);
        gap: 28px;
        max-width: 1500px;
        min-height: 100%;
        margin: 0 auto;
        padding: 28px 32px;
      }
      @media (max-width: 900px) {
        .page {
          grid-template-columns: 1fr;
        }
        .overview {
          height: 420px;
        }
      }
      article {
        line-height: 1.55;
        max-width: 640px;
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
        margin: 6px 0 14px;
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
      .focus {
        margin: 0;
        padding-left: 20px;
      }
      .focus li {
        margin: 3px 0;
      }
      .focus li::marker {
        color: var(--awt-modified);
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
        min-height: 420px;
        border: 1px solid var(--awt-border);
        border-radius: 8px;
        overflow: hidden;
      }
    `,
  ],
});
