import { FASTElement, css, html, observable, when } from '@microsoft/fast-element';
import { changedFileCount, shortSha, type BodyCard, type Card, type Diagram, type GlossaryTerm, type IntroCard, type Priority, type Range, type SectionGroup } from '@awt/schema';
import { createHost, type Host } from '../host.js';
import { Store, type Order, type Layout, type Persisted } from '../store.js';
import { baseStyles, type AwtEvents } from './shared.js';

/**
 * `<awt-app>`: owns the store and the host bridge, lays out the tree and the card pane, and copies
 * state into the child components. Children never see the store; they emit DOM events and this
 * element reacts. The diagram replaces the card when Node View is open.
 */
export class AwtApp extends FASTElement {
  declare heading: string;
  declare range: Range | null;
  declare rangeText: string;
  declare stale: boolean;
  declare error: string | null;
  declare loaded: boolean;
  declare groups: SectionGroup[];
  declare cards: Card[];
  declare active: Card | null;
  declare order: Order;
  declare priorities: Priority[];
  declare sectionTitles: Record<string, string>;
  declare sectionTitle: string;
  declare sectionProblem: string;
  declare position: string;
  declare canPrev: boolean;
  declare canNext: boolean;
  declare diagram: Diagram | null;
  declare focusIds: string[];
  declare layouts: Record<string, Layout>;
  declare canOpen: boolean;
  declare canDiff: boolean;
  declare filesChanged: number;
  declare glossary: GlossaryTerm[];
  /** When true, the card pane shows the diagram instead of the write-up. */
  declare showDiagram: boolean;

  readonly hostApi: Host = createHost();
  readonly store = new Store((state) => this.hostApi.setState(state), this.hostApi.getState<Persisted>() ?? {});

  private readonly onKey = (event: KeyboardEvent) => {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    const target = event.composedPath()[0] as HTMLElement | undefined;
    if (target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return;
    if (event.key === 'j' || event.key === 'ArrowDown' || event.key === 'ArrowRight') this.move(1);
    else if (event.key === 'k' || event.key === 'ArrowUp' || event.key === 'ArrowLeft') this.move(-1);
    else return;
    event.preventDefault();
  };

  connectedCallback() {
    super.connectedCallback();
    this.store.addEventListener('change', () => this.sync());
    window.addEventListener('keydown', this.onKey);
    this.hostApi.connect(
      (data) => this.store.load(data),
      (message) => this.store.fail(message),
    );
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    window.removeEventListener('keydown', this.onKey);
  }

  get isIntro(): boolean {
    return this.active?.kind === 'intro';
  }

  get intro(): IntroCard | null {
    return this.active?.kind === 'intro' ? this.active : null;
  }

  get bodyCard(): BodyCard | null {
    return this.active && this.active.kind !== 'intro' ? this.active : null;
  }

  private sync() {
    const { store } = this;
    const w = store.walkthrough;
    this.error = store.error;
    this.loaded = Boolean(w);
    if (!w) return;

    const cards = store.cards;
    const active = store.active;
    const index = cards.findIndex((c) => c.id === active?.id);
    const section = active?.kind === 'change' ? w.sections.find((s) => s.id === active.section) : undefined;
    document.title = w.title;
    this.heading = w.title;
    this.range = w.range;
    this.rangeText = `${w.range.head} @ ${shortSha(w.range.headSha)} → ${w.range.base} · ${w.range.commits.length} commit${w.range.commits.length === 1 ? '' : 's'}`;
    this.stale = store.data?.stale === true;
    this.order = store.order;
    this.priorities = store.priorities;
    this.glossary = w.glossary;
    this.groups = store.groups;
    this.cards = cards;
    this.filesChanged = changedFileCount(w);
    this.sectionTitles = Object.fromEntries(w.sections.map((s) => [s.id, s.title]));
    this.sectionTitle = section?.title ?? '';
    this.sectionProblem = section?.problem ?? '';
    this.position = `${index + 1} of ${cards.length}`;
    this.canPrev = index > 0;
    this.canNext = index < cards.length - 1;
    this.layouts = store.layouts;
    this.canOpen = this.hostApi.can('openRef');
    this.canDiff = this.hostApi.can('openCommitDiff');
    this.diagram = store.diagramFor(active);
    const shown = new Set(this.diagram?.nodes.map((n) => n.id) ?? []);
    this.focusIds = (active?.diagram?.focus ?? []).filter((id) => shown.has(id));
    this.active = active;
    if (active?.kind === 'intro') this.showDiagram = false;
    this.setAttribute('data-active', active?.id ?? '');
    this.setAttribute('data-view', this.showDiagram ? 'diagram' : 'card');
  }

  private move(delta: 1 | -1) {
    this.store.move(delta);
  }

  onSelect(event: CustomEvent<AwtEvents['awt-select']>) {
    this.store.select(event.detail.id);
  }

  onMove(event: CustomEvent<AwtEvents['awt-move']>) {
    this.move(event.detail.delta);
  }

  onOrder(event: CustomEvent<AwtEvents['awt-order']>) {
    this.store.setOrder(event.detail.order);
  }

  onAction(event: CustomEvent<AwtEvents['awt-action']>) {
    this.hostApi.run(event.detail);
  }

  /** Clicking a diagram node selects the first card that focuses on it. */
  onNode(event: CustomEvent<AwtEvents['awt-node']>) {
    if (this.isIntro) return; // on the intro the diagram is an overview; clicking only shows node details
    const card = this.store.cardForNode(event.detail.diagramId, event.detail.nodeId);
    if (card) this.store.select(card.id);
  }

  onNodeView(event: CustomEvent<AwtEvents['awt-node-view']>) {
    this.showDiagram = event.detail.show;
    this.setAttribute('data-view', this.showDiagram ? 'diagram' : 'card');
  }

  onLayout(event: CustomEvent<AwtEvents['awt-layout']>) {
    this.store.rememberLayout(event.detail.key, event.detail.layout);
  }
}
for (const name of [
  'heading', 'range', 'rangeText', 'stale', 'error', 'loaded', 'groups', 'cards', 'active', 'order', 'priorities', 'sectionTitles', 'filesChanged',
  'sectionTitle', 'sectionProblem', 'position', 'canPrev', 'canNext', 'diagram', 'focusIds', 'layouts', 'canOpen', 'canDiff', 'showDiagram', 'glossary',
]) {
  observable(AwtApp.prototype, name);
}

const event = <K extends keyof AwtEvents>(e: Event) => e as CustomEvent<AwtEvents[K]>;

AwtApp.define({
  name: 'awt-app',
  template: html<AwtApp>`
    <div
      class="app"
      @awt-select="${(x, c) => x.onSelect(event<'awt-select'>(c.event))}"
      @awt-move="${(x, c) => x.onMove(event<'awt-move'>(c.event))}"
      @awt-order="${(x, c) => x.onOrder(event<'awt-order'>(c.event))}"
      @awt-action="${(x, c) => x.onAction(event<'awt-action'>(c.event))}"
      @awt-node="${(x, c) => x.onNode(event<'awt-node'>(c.event))}"
      @awt-node-view="${(x, c) => x.onNodeView(event<'awt-node-view'>(c.event))}"
      @awt-layout="${(x, c) => x.onLayout(event<'awt-layout'>(c.event))}"
    >
      ${when((x) => x.error, html<AwtApp>`<div class="error" role="alert">${(x) => x.error}</div>`)}
      ${when(
        (x) => x.loaded,
        html<AwtApp>`
          <header class="top">
            <strong class="name">${(x) => x.heading}</strong>
            <span class="range mono muted">${(x) => x.rangeText}</span>
          </header>
          ${when(
            (x) => x.stale,
            html<AwtApp>`<div class="stale" role="status">
              The branch has moved on since this walkthrough was written (it describes
              <code>${(x) => (x.range ? shortSha(x.range.headSha) : '')}</code>). Line numbers may be off until it is updated.
            </div>`,
          )}
          ${when(
            (x) => x.isIntro,
            html<AwtApp>`<awt-intro
              class="intro"
              :card="${(x) => x.intro}"
              :sectionTitles="${(x) => x.sectionTitles}"
              :priorities="${(x) => x.priorities}"
              :diagram="${(x) => x.diagram}"
              :range="${(x) => x.range}"
              :layouts="${(x) => x.layouts}"
              :cardCount="${(x) => x.cards.length}"
              :filesChanged="${(x) => x.filesChanged}"
              :glossary="${(x) => x.glossary}"
            ></awt-intro>`,
            html<AwtApp>`<div class="body">
              <aside class="list">
                <awt-card-list
                  :groups="${(x) => x.groups}"
                  :activeId="${(x) => x.active?.id ?? ''}"
                  :order="${(x) => x.order}"
                ></awt-card-list>
              </aside>
              <main class="stage">
                ${when(
                  (x) => x.showDiagram,
                  html<AwtApp>`<awt-diagram
                    :diagram="${(x) => x.diagram}"
                    :focusIds="${(x) => x.focusIds}"
                    :range="${(x) => x.range}"
                    :layouts="${(x) => x.layouts}"
                    :canOpen="${(x) => x.canOpen}"
                    :canDiff="${(x) => x.canDiff}"
                    :closable="${() => true}"
                  ></awt-diagram>`,
                  html<AwtApp>`<awt-card
                    :card="${(x) => x.bodyCard}"
                    :cards="${(x) => x.cards}"
                    :priorities="${(x) => x.priorities}"
                    :sectionTitle="${(x) => x.sectionTitle}"
                    :sectionProblem="${(x) => x.sectionProblem}"
                    :position="${(x) => x.position}"
                    :canPrev="${(x) => x.canPrev}"
                    :canNext="${(x) => x.canNext}"
                    :hostApi="${(x) => x.hostApi}"
                    :glossary="${(x) => x.glossary}"
                  ></awt-card>`,
                )}
              </main>
            </div>`,
          )}
        `,
      )}
    </div>
  `,
  styles: [
    baseStyles,
    css`
      :host {
        display: block;
        height: 100%;
        overflow: hidden;
        background: var(--awt-bg);
      }
      .app {
        display: flex;
        flex-direction: column;
        height: 100%;
      }
      .top {
        display: flex;
        flex-wrap: wrap;
        align-items: baseline;
        gap: 4px 14px;
        padding: 8px 14px;
        border-bottom: 1px solid var(--awt-border);
        background: var(--awt-panel);
      }
      .name,
      .range {
        min-width: 0;
        overflow-wrap: anywhere;
      }
      .name {
        font-size: 1.1em;
      }
      .stale,
      .error {
        padding: 7px 14px;
        background: var(--awt-warn-bg);
        color: var(--awt-warn-fg);
        border-bottom: 1px solid var(--awt-border);
      }
      .error {
        margin: 24px;
        border: 1px solid var(--awt-removed);
        border-radius: 6px;
      }
      .intro {
        flex: 1;
        min-height: 0;
      }
      .body {
        flex: 1;
        min-height: 0;
        display: grid;
        grid-template-columns: 270px minmax(0, 1fr);
      }
      .list {
        overflow-y: auto;
        border-right: 1px solid var(--awt-border);
        background: var(--awt-panel);
      }
      .stage {
        min-width: 0;
        min-height: 0;
        display: flex;
        flex-direction: column;
        overflow: hidden;
      }
      .stage > * {
        flex: 1;
        min-width: 0;
        min-height: 0;
      }
      @media (max-width: 1000px) {
        .body {
          grid-template-columns: 230px minmax(0, 1fr);
        }
      }
      @media (max-width: 720px) {
        .body {
          grid-template-columns: minmax(0, 1fr);
          grid-template-rows: minmax(120px, 32%) minmax(0, 1fr);
        }
        .list {
          border-right: none;
          border-bottom: 1px solid var(--awt-border);
        }
      }
    `,
  ],
});
