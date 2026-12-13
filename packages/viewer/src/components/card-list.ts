import { FASTElement, css, html, observable, repeat, when } from '@microsoft/fast-element';
import type { Card, Priority, SectionGroup } from '@awt/schema';
import type { Order } from '../store.js';
import { BACK_COMPAT_LABEL, baseStyles, emit } from './shared.js';

interface Row {
  heading?: { title: string; problem?: string };
  card?: Card;
  number: number;
  active: boolean;
  /** Shown in dependency order, where cards are no longer under their section heading. */
  sectionTag: string;
}

/** `<awt-card-list>`: priorities, the order toggle and the cards under their section headings. */
export class AwtCardList extends FASTElement {
  declare groups: SectionGroup[];
  declare activeId: string;
  declare order: Order;
  declare priorities: Priority[];
  declare sectionTitles: Record<string, string>;

  get rows(): Row[] {
    const rows: Row[] = [];
    let number = 0;
    for (const group of this.groups ?? []) {
      rows.push({ heading: { title: group.title, ...(group.problem ? { problem: group.problem } : {}) }, number: 0, active: false, sectionTag: '' });
      for (const card of group.cards) {
        rows.push({
          card,
          number: card.kind === 'intro' ? 0 : ++number,
          active: card.id === this.activeId,
          sectionTag: this.order === 'dependency' && card.kind === 'change' ? (this.sectionTitles?.[card.section] ?? card.section) : '',
        });
      }
    }
    return rows;
  }

  pick(id: string) {
    emit(this, 'awt-select', { id });
  }

  setOrder(order: Order) {
    emit(this, 'awt-order', { order });
  }

  activeIdChanged() {
    // Keep the active card visible when stepping with the keyboard.
    queueMicrotask(() => this.shadowRoot?.querySelector('.card.active')?.scrollIntoView({ block: 'nearest' }));
  }
}
observable(AwtCardList.prototype, 'groups');
observable(AwtCardList.prototype, 'activeId');
observable(AwtCardList.prototype, 'order');
observable(AwtCardList.prototype, 'priorities');
observable(AwtCardList.prototype, 'sectionTitles');

const roleOf = (card: Card) => (card.kind === 'change' ? card.role : card.kind);

AwtCardList.define({
  name: 'awt-card-list',
  template: html<AwtCardList>`
    <div class="order" role="group" aria-label="Card order">
      <button
        class="${(x) => (x.order === 'problem' ? 'on' : '')}"
        aria-pressed="${(x) => x.order === 'problem'}"
        title="Top-down: each sub-problem, then the change that solves it"
        @click="${(x) => x.setOrder('problem')}"
      >
        Problem order
      </button>
      <button
        class="${(x) => (x.order === 'dependency' ? 'on' : '')}"
        aria-pressed="${(x) => x.order === 'dependency'}"
        title="Bottom-up: foundations first, then what builds on them"
        @click="${(x) => x.setOrder('dependency')}"
      >
        Dependency order
      </button>
    </div>

    <section class="priorities" aria-label="Priorities">
      <h2>Priorities</h2>
      ${when(
        (x) => (x.priorities?.length ?? 0) > 0,
        html<AwtCardList>`<ul>
          ${repeat(
            (x) => x.priorities,
            html<Priority>`<li title="${(p) => p.description ?? ''}">
              <span>${(p) => p.label}</span><span class="weight" title="weight">×${(p) => p.weight}</span>
            </li>`,
          )}
        </ul>`,
        html`<p class="muted">None defined. Add <code>.walkthroughs/priorities.json</code> to rate fit.</p>`,
      )}
    </section>

    <nav aria-label="Cards">
      ${repeat(
        (x) => x.rows,
        html<Row, AwtCardList>`${when(
          (row) => row.heading,
          html<Row>`<h2 class="section" title="${(row) => row.heading?.problem ?? ''}">${(row) => row.heading?.title}</h2>`,
          html<Row, AwtCardList>`<button
            class="card ${(row) => (row.active ? 'active' : '')}"
            aria-current="${(row) => (row.active ? 'step' : 'false')}"
            data-card="${(row) => row.card!.id}"
            @click="${(row, c) => c.parent.pick(row.card!.id)}"
          >
            <span class="number">${(row) => (row.number > 0 ? row.number : '★')}</span>
            <span class="body">
              <span class="title">${(row) => row.card!.title}</span>
              <span class="meta">
                <span class="tag">${(row) => roleOf(row.card!)}</span>
                ${when((row) => row.sectionTag, html<Row>`<span class="tag">${(row) => row.sectionTag}</span>`)}
                ${when(
                  (row) => row.card!.kind !== 'intro',
                  html<Row>`<awt-fit-badge compact rating="${(row) => (row.card!.kind !== 'intro' ? row.card!.fit.rating : '')}"></awt-fit-badge>
                    ${when(
                      (row) => row.card!.kind !== 'intro' && row.card!.systemic.backCompat !== 'compatible',
                      html<Row>`<span class="tag ${(row) => (row.card!.kind !== 'intro' ? row.card!.systemic.backCompat : '')}"
                        >${(row) => (row.card!.kind !== 'intro' ? BACK_COMPAT_LABEL[row.card!.systemic.backCompat] : '')}</span
                      >`,
                    )}`,
                )}
              </span>
            </span>
          </button>`,
        )}`,
      )}
    </nav>
  `,
  styles: [
    baseStyles,
    css`
      :host {
        display: block;
        padding: 10px 8px 24px;
      }
      h2 {
        font-size: 0.78em;
        font-weight: 600;
        text-transform: uppercase;
        letter-spacing: 0.05em;
        color: var(--awt-muted);
        margin: 14px 6px 4px;
      }
      .order {
        display: flex;
        margin: 0 4px;
      }
      .order button {
        flex: 1;
        border-radius: 0;
        padding: 4px 6px;
        font-size: 0.9em;
      }
      .order button:first-child {
        border-radius: 4px 0 0 4px;
      }
      .order button:last-child {
        border-radius: 0 4px 4px 0;
        border-left: none;
      }
      .order button.on {
        background: var(--awt-button);
        color: var(--awt-button-fg);
        border-color: var(--awt-button);
      }
      .priorities ul {
        list-style: none;
        margin: 0;
        padding: 0 6px;
      }
      .priorities li {
        display: flex;
        justify-content: space-between;
        gap: 8px;
        padding: 1px 0;
      }
      .priorities p {
        padding: 0 6px;
      }
      .weight {
        color: var(--awt-muted);
      }
      .card {
        display: flex;
        gap: 8px;
        width: 100%;
        text-align: left;
        border: 1px solid transparent;
        border-radius: 5px;
        padding: 5px 6px;
        margin: 1px 0;
      }
      .card.active {
        background: var(--awt-active);
        color: var(--awt-active-fg);
        border-color: var(--awt-accent);
      }
      .card.active:hover {
        background: var(--awt-active);
      }
      .number {
        flex: none;
        width: 1.6em;
        text-align: right;
        color: var(--awt-muted);
        font-variant-numeric: tabular-nums;
      }
      .card.active .number {
        color: inherit;
      }
      .body {
        display: flex;
        flex-direction: column;
        gap: 3px;
        min-width: 0;
      }
      .title {
        line-height: 1.3;
      }
      .meta {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 4px;
      }
      .card.active .tag:not(.breaking):not(.migration-required) {
        color: inherit;
        border-color: currentColor;
      }
    `,
  ],
});
