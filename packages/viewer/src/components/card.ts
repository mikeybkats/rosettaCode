import { FASTElement, css, html, observable, repeat, when } from '@microsoft/fast-element';
import { descriptionParts, findGlossaryTerm, formatRef, italicParts, prosePieces, shortSha, termsUsedIn, type BodyCard, type Card, type CodeRef, type GlossaryTerm, type Priority, type ProsePiece } from '@awt/schema';
import type { Host } from '../host.js';
import { BACK_COMPAT_LABEL, baseStyles, emit, termAnchor } from './shared.js';
import './term.js';

function citeTitle(card: AwtCard, n: number): string {
  const ref = card.card?.refs[n - 1];
  return ref ? `Show what ${shortSha(ref.commit)} changed in ${formatRef(ref.file, ref.lines)}` : '';
}

/**
 * `<awt-card>`: one strategy or change card in full. Fixed fields, always in the same order:
 * description, trade-offs, systemic effect, fit against priorities, code.
 */
export class AwtCard extends FASTElement {
  declare card: BodyCard | null;
  declare cards: Card[];
  declare priorities: Priority[];
  declare sectionTitle: string;
  declare sectionProblem: string;
  declare position: string;
  declare canPrev: boolean;
  declare canNext: boolean;
  declare hostApi: Host | null;
  declare glossary: GlossaryTerm[];

  /** Prose, with each citation kept on the same line as the word it follows. */
  get pieces(): Piece[] {
    const parts = descriptionParts(this.card?.description ?? '');
    const pieces: Piece[] = [];
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i]!;
      const next = parts[i + 1];
      if (part.type === 'text' && next?.type === 'cite') {
        const italic = /^(.*?)(\*[^*]+\*)$/s.exec(part.text);
        const match = italic ?? /^(.*?)(\S+)$/s.exec(part.text);
        if (match?.[2]) {
          if (match[1]) pieces.push({ type: 'text', text: match[1] });
          pieces.push({ type: 'claim', word: match[2], n: next.n });
          i += 1;
          continue;
        }
      }
      if (part.type === 'text') pieces.push(part);
      else pieces.push({ type: 'claim', word: '', n: part.n });
    }
    return withItalics(withBreaks(pieces));
  }

  get titleParts() {
    return italicParts(this.card?.title ?? '');
  }

  get summaryParts(): ProsePiece[] {
    return prosePieces(this.card?.systemic.summary ?? '');
  }

  get usedTerms(): GlossaryTerm[] {
    const card = this.card;
    if (!card) return [];
    return termsUsedIn(
      [card.title, card.description, ...card.tradeoffs.flatMap((t) => [t.pro, t.con]), card.systemic.summary],
      this.glossary ?? [],
    );
  }

  definitionFor(term: string): string {
    return findGlossaryTerm(this.glossary ?? [], term)?.definition ?? '';
  }

  namedParts(text: string) {
    return italicParts(text).map((part) => (part.type === 'em' ? { ...part, definition: this.definitionFor(part.text) } : part));
  }

  get fitRows() {
    const labels = new Map((this.priorities ?? []).map((p) => [p.id, p.label]));
    return (this.card?.fit.byPriority ?? []).map((entry) => ({ ...entry, label: labels.get(entry.priority) ?? entry.priority }));
  }

  get builds(): Card[] {
    const ids = this.card?.dependsOn ?? [];
    return (this.cards ?? []).filter((c) => ids.includes(c.id));
  }

  can(action: 'openRef' | 'openCommitDiff'): boolean {
    return this.hostApi?.can(action) ?? false;
  }

  editorLinks(ref: CodeRef) {
    return ref.role === 'removed' ? [] : (this.hostApi?.editorLinks(ref.file, ref.lines?.[0]) ?? []);
  }

  openRef(ref: CodeRef) {
    emit(this, 'awt-action', { type: 'openRef', file: ref.file, commit: ref.commit, ...(ref.lines ? { lines: ref.lines } : {}), ...(ref.role === 'removed' ? { removed: true } : {}) });
  }

  openCiteNumber(n: number) {
    const ref = this.card?.refs[n - 1];
    if (ref) this.openCode(ref);
  }

  /** Inside the editor, show the commit diff. In a browser, open the file itself. */
  openCode(ref: CodeRef) {
    if (this.hostApi?.kind === 'browser') this.openRef(ref);
    else this.openDiff(ref);
  }

  /** The change this ref describes: the commit's diff of the file, with the cited lines selected. */
  openDiff(ref: CodeRef) {
    emit(this, 'awt-action', {
      type: 'openCommitDiff',
      file: ref.file,
      commit: ref.commit,
      // Removed lines exist only on the old side of the diff; selecting them on the new side misses.
      ...(ref.lines && ref.role !== 'removed' ? { lines: ref.lines } : {}),
    });
  }

  go(id: string) {
    emit(this, 'awt-select', { id });
  }

  move(delta: 1 | -1) {
    emit(this, 'awt-move', { delta });
  }

  showNodeView() {
    emit(this, 'awt-node-view', { show: true });
  }

  cardChanged() {
    this.scrollTop = 0;
  }
}
for (const name of ['card', 'cards', 'priorities', 'sectionTitle', 'sectionProblem', 'position', 'canPrev', 'canNext', 'hostApi', 'glossary']) {
  observable(AwtCard.prototype, name);
}

type Piece = { type: 'text'; text: string } | { type: 'em'; text: string } | { type: 'claim'; word: string; n: number } | { type: 'break' };

/** Turns newlines in description text into line breaks the card can render. */
function withBreaks(pieces: Piece[]): Piece[] {
  const out: Piece[] = [];
  for (const piece of pieces) {
    if (piece.type !== 'text' || !piece.text.includes('\n')) {
      out.push(piece);
      continue;
    }
    piece.text.split('\n').forEach((line, index) => {
      if (index > 0) out.push({ type: 'break' });
      if (line) out.push({ type: 'text', text: line });
    });
  }
  return out;
}

/** Turns `*code names*` in description text into italic pieces. */
function withItalics(pieces: Piece[]): Piece[] {
  const out: Piece[] = [];
  for (const piece of pieces) {
    if (piece.type !== 'text') {
      out.push(piece);
      continue;
    }
    for (const part of italicParts(piece.text)) {
      if (part.text) out.push(part);
    }
  }
  return out;
}

function claimLabel(word: string): string {
  return word.startsWith('*') && word.endsWith('*') ? word.slice(1, -1) : word;
}

function claimIsItalic(word: string): boolean {
  return word.startsWith('*') && word.endsWith('*') && word.length > 2;
}
type Tradeoff = BodyCard['tradeoffs'][number];
type Api = BodyCard['systemic']['api'][number];
type FitRow = AwtCard['fitRows'][number];

AwtCard.define({
  name: 'awt-card',
  template: html<AwtCard>`${when(
    (x) => x.card,
    html<AwtCard>`
      <article>
        <header>
          <p class="kicker">
            ${when(
              (x) => x.sectionTitle,
              html<AwtCard>`<span class="serves" title="${(x) => x.sectionProblem}">Solves: <strong>${(x) => x.sectionTitle}</strong></span>`,
            )}
            <span class="position muted">${(x) => x.position}</span>
          </p>
          <h1>
            ${repeat(
              (x) => x.titleParts,
              html`${when((p) => p.type === 'text', html`${(p) => p.text}`)}${when((p) => p.type === 'em', html`<em>${(p) => p.text}</em>`)}`,
            )}
          </h1>
          <p class="badges">
            <awt-fit-badge rating="${(x) => x.card!.fit.rating}" label="fit: ${(x) => x.card!.fit.rating}"></awt-fit-badge>
            <span class="tag ${(x) => x.card!.systemic.backCompat}">${(x) => BACK_COMPAT_LABEL[x.card!.systemic.backCompat]}</span>
          </p>
        </header>

        <p class="description">
          ${repeat(
            (x) => x.pieces,
            html<Piece, AwtCard>`
              ${when(
                (p) => p.type === 'text',
                html<Piece>`${(p) => (p.type === 'text' ? p.text : '')}`,
              )}
              ${when(
                (p) => p.type === 'em',
                html<Piece, AwtCard>`<awt-term :term="${(p) => (p.type === 'em' ? p.text : '')}" :definition="${(p, c) => (p.type === 'em' ? c.parent.definitionFor(p.text) : '')}"></awt-term>`,
              )}
              ${when((p) => p.type === 'break', html`<br />`)}
              ${when(
                (p) => p.type === 'claim',
                html<Piece, AwtCard>`<span class="claim"
                  >${when(
                    (p) => p.type === 'claim' && claimIsItalic(p.word),
                    html<Piece, AwtCard>`<awt-term
                      :term="${(p) => (p.type === 'claim' ? claimLabel(p.word) : '')}"
                      :definition="${(p, c) => (p.type === 'claim' ? c.parent.definitionFor(claimLabel(p.word)) : '')}"
                    ></awt-term>`,
                  )}${when(
                    (p) => p.type === 'claim' && !claimIsItalic(p.word),
                    html<Piece>`${(p) => (p.type === 'claim' ? p.word : '')}`,
                  )}<sup
                    ><button
                      class="cite"
                      aria-label="Code supporting this claim, ${(p) => (p.type === 'claim' ? p.n : '')}"
                      title="${(p, c) => (p.type === 'claim' ? citeTitle(c.parent, p.n) : '')}"
                      @click="${(p, c) => p.type === 'claim' && c.parent.openCiteNumber(p.n)}"
                    >
                      ${(p) => (p.type === 'claim' ? p.n : '')}
                    </button></sup
                  ></span
                >`,
              )}
            `,
          )}
        </p>

        <section aria-label="Trade-offs">
          <h2>Trade-offs</h2>
          <table class="tradeoffs">
            <thead>
              <tr>
                <th scope="col">Pro</th>
                <th scope="col">Con</th>
              </tr>
            </thead>
            <tbody>
              ${repeat(
                (x) => x.card!.tradeoffs,
                html<Tradeoff, AwtCard>`<tr>
                  <td>
                    ${repeat(
                      (t, c) => c.parent.namedParts(t.pro),
                      html`${when((p) => p.type === 'text', html`${(p) => p.text}`)}${when(
                (p) => p.type === 'em',
                html`<awt-term :term="${(p) => p.text}" :definition="${(p) => p.definition ?? ''}"></awt-term>`,
              )}`,
                    )}
                  </td>
                  <td>
                    ${repeat(
                      (t, c) => c.parent.namedParts(t.con),
                      html`${when((p) => p.type === 'text', html`${(p) => p.text}`)}${when(
                (p) => p.type === 'em',
                html`<awt-term :term="${(p) => p.text}" :definition="${(p) => p.definition ?? ''}"></awt-term>`,
              )}`,
                    )}
                  </td>
                </tr>`,
              )}
            </tbody>
          </table>
        </section>

        <section aria-label="Systemic effect">
          <h2>Systemic effect</h2>
          <p>
            ${repeat(
              (x) => x.summaryParts,
              html<ProsePiece>`
                ${when((p) => p.type === 'text', html<ProsePiece>`${(p) => (p.type === 'text' ? p.text : '')}`)}
                ${when(
                  (p) => p.type === 'em',
                  html<ProsePiece, AwtCard>`<awt-term :term="${(p) => (p.type === 'em' ? p.text : '')}" :definition="${(p, c) => (p.type === 'em' ? c.parent.definitionFor(p.text) : '')}"></awt-term>`,
                )}
                ${when((p) => p.type === 'break', html`<br />`)}
              `,
            )}
          </p>
          ${when(
            (x) => x.card!.systemic.api.length > 0,
            html<AwtCard>`<ul class="api">
              ${repeat(
                (x) => x.card!.systemic.api,
                html<Api>`<li>
                  <code>${(a) => a.symbol}</code> ${(a) => a.change}
                  ${when((a) => a.breaking, html`<span class="tag breaking">breaking</span>`)}
                </li>`,
              )}
            </ul>`,
          )}
        </section>

        <section aria-label="Fit against priorities">
          <h2>Fit against priorities</h2>
          ${when(
            (x) => x.fitRows.length > 0,
            html<AwtCard>`<table class="fit">
              <tbody>
                ${repeat(
                  (x) => x.fitRows,
                  html<FitRow>`<tr>
                    <th scope="row">${(f) => f.label}</th>
                    <td><awt-fit-badge rating="${(f) => f.rating}"></awt-fit-badge></td>
                    <td>${(f) => f.reason}</td>
                  </tr>`,
                )}
              </tbody>
            </table>`,
          )}
          ${when(
            (x) => x.card!.fit.missingInfo.length > 0,
            html<AwtCard>`<div class="missing">
              <strong>Missing information</strong>
              <ul>
                ${repeat((x) => x.card!.fit.missingInfo, html<string>`<li>${(m) => m}</li>`)}
              </ul>
            </div>`,
          )}
        </section>

        <p class="node-view">
          <button class="link" @click="${(x) => x.showNodeView()}">Node View</button>
        </p>

        <section aria-label="Code">
          <h2>Code</h2>
          <ul class="refs">
            ${repeat(
              (x) => x.card!.refs,
              html<CodeRef, AwtCard>`<li>
                <span class="cite-n" aria-hidden="true">${(_r, c) => c.index + 1}</span>
                <button
                  class="ref"
                  data-ref="${(r) => r.file}"
                  ?disabled="${(_r, c) => !c.parent.can('openCommitDiff') && !c.parent.can('openRef')}"
                  title="Show what ${(r) => shortSha(r.commit)} changed in ${(r) => formatRef(r.file, r.lines)}"
                  @click="${(r, c) => c.parent.openCode(r)}"
                >
                  <span class="tag ${(r) => r.role}">${(r) => r.role}</span>
                  ${when((r) => r.label, html<CodeRef>`<span class="ref-label">${(r) => r.label}</span>`)}
                  <code>${(r) => formatRef(r.file, r.lines)}</code>
                </button>
                ${when(
                  (_r, c) => (c.parent as AwtCard).can('openRef'),
                  html<CodeRef, AwtCard>`<button
                    class="mini"
                    title="Open ${(r) => formatRef(r.file, r.lines)} as of ${(r) => shortSha(r.commit)}"
                    @click="${(r, c) => c.parent.openRef(r)}"
                  >
                    file
                  </button>`,
                )}
                ${repeat(
                  (r, c) => (c.parent as AwtCard).editorLinks(r),
                  html<{ label: string; href: string }>`<a class="mini" href="${(l) => l.href}">${(l) => l.label}</a>`,
                )}
              </li>`,
              { positioning: true },
            )}
          </ul>
        </section>

        ${when(
          (x) => x.usedTerms.length > 0,
          html<AwtCard>`<section class="terms" aria-label="Terms">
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

        ${when(
          (x) => x.builds.length > 0,
          html<AwtCard>`<p class="builds">
            <span class="muted">Builds on:</span>
            ${repeat(
              (x) => x.builds,
              html<Card, AwtCard>`<button class="link" @click="${(b, c) => c.parent.go(b.id)}">${(b) => b.title}</button>`,
            )}
          </p>`,
        )}

        <footer>
          <button ?disabled="${(x) => !x.canPrev}" @click="${(x) => x.move(-1)}" title="Previous card (k)">← Previous</button>
          <button class="primary" ?disabled="${(x) => !x.canNext}" @click="${(x) => x.move(1)}" title="Next card (j)">Next →</button>
        </footer>
      </article>
    `,
  )}`,
  styles: [
    baseStyles,
    css`
      :host {
        display: block;
        overflow-y: auto;
        height: 100%;
      }
      article {
        max-width: 760px;
        margin: 0 auto;
        padding: 18px 24px 28px;
        line-height: 1.5;
        min-width: 0;
      }
      @media (max-width: 640px) {
        article {
          padding: 14px 16px 22px;
        }
      }
      .kicker {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 8px;
      }
      .serves {
        color: var(--awt-muted);
      }
      .serves strong {
        color: var(--awt-fg);
        font-weight: 600;
      }
      .position {
        margin-left: auto;
      }
      h1 {
        font-size: 1.5em;
        font-weight: 600;
        line-height: 1.25;
        margin: 8px 0;
      }
      .badges {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
        align-items: center;
      }
      .description {
        font-size: 1.08em;
        margin: 16px 0 4px;
      }
      .claim {
        white-space: nowrap;
      }
      @media (max-width: 640px) {
        .claim {
          white-space: normal;
        }
      }
      button.cite {
        display: inline;
        border: none;
        background: transparent;
        padding: 0 1px;
        font-size: 0.72em;
        font-weight: 700;
        line-height: 1;
        color: var(--awt-link);
        vertical-align: baseline;
        white-space: nowrap;
      }
      .cite-n {
        font-size: 0.78em;
        font-weight: 700;
        color: var(--awt-muted);
        min-width: 1.2em;
      }
      h2 {
        font-size: 0.8em;
        font-weight: 600;
        text-transform: uppercase;
        letter-spacing: 0.05em;
        color: var(--awt-muted);
        margin: 20px 0 6px;
      }
      table {
        width: 100%;
        border-collapse: collapse;
      }
      th,
      td {
        text-align: left;
        vertical-align: top;
        padding: 6px 10px;
        border: 1px solid var(--awt-border);
      }
      thead th {
        background: var(--awt-panel);
        font-weight: 600;
        width: 50%;
      }
      .tradeoffs thead th:first-child {
        color: var(--awt-added);
      }
      .tradeoffs thead th:last-child {
        color: var(--awt-removed);
      }
      .fit th {
        font-weight: 600;
        width: 28%;
        min-width: 6.5em;
      }
      .fit td:nth-child(2) {
        width: 1%;
        white-space: nowrap;
      }
      @media (max-width: 640px) {
        .fit,
        .fit tbody,
        .fit tr,
        .fit th,
        .fit td {
          display: block;
          width: auto;
          min-width: 0;
        }
        .fit tr {
          padding: 8px 0;
          border-bottom: 1px solid var(--awt-border);
        }
        .fit th,
        .fit td {
          border: none;
          padding: 2px 0;
        }
      }
      .api,
      .refs,
      .missing ul {
        margin: 6px 0 0;
        padding-left: 18px;
      }
      .missing {
        margin-top: 8px;
        padding: 8px 10px;
        border-left: 3px solid var(--awt-unknown);
        background: var(--awt-panel);
      }
      .refs {
        list-style: none;
        padding: 0;
      }
      .refs li {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 6px;
        margin: 4px 0;
      }
      .ref {
        display: inline-flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 6px;
        padding: 4px 8px;
        text-align: left;
      }
      .ref code {
        color: var(--awt-link);
      }
      .ref-label {
        font-weight: 600;
      }
      .mini {
        font-size: 0.88em;
        padding: 2px 7px;
        color: var(--awt-muted);
        text-decoration: none;
        border: 1px solid var(--awt-border);
        border-radius: 4px;
      }
      .node-view {
        margin: 22px 0 0;
      }
      .node-view .link {
        font-weight: 600;
      }
      .builds {
        margin-top: 18px;
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
        align-items: center;
      }
      .link {
        border: none;
        padding: 0 2px;
        color: var(--awt-link);
        text-decoration: underline;
      }
      footer {
        display: flex;
        justify-content: space-between;
        margin-top: 26px;
        padding-top: 14px;
        border-top: 1px solid var(--awt-border);
      }
    `,
  ],
});
