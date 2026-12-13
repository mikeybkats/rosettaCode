import { FASTElement, css, html, observable, ref, when } from '@microsoft/fast-element';
import { shortSha, type BodyCard, type Card, type Diagram, type IntroCard, type Priority, type Range, type SectionGroup } from '@awt/schema';
import { createHost, type Host } from '../host.js';
import { Store, type Order, type Layout, type Persisted } from '../store.js';
import { baseStyles, type AwtEvents } from './shared.js';

/**
 * `<awt-app>`: owns the store and the host bridge, lays out the three panes and copies state into
 * the child components. Children never see the store; they emit DOM events and this element reacts.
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
  declare diagrams: Diagram[];
  declare focusIds: string[];
  declare layouts: Record<string, Layout>;
  declare canOpen: boolean;
  declare canDiff: boolean;

  readonly hostApi: Host = createHost();
  readonly store = new Store((state) => this.hostApi.setState(state), this.hostApi.getState<Persisted>() ?? {});
  body!: HTMLDivElement;

  /** A diagram the reader picked by hand; cleared when they move to another card. */
  private pickedDiagram: string | null = null;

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
    const picked = w.diagrams.find((d) => d.id === this.pickedDiagram);

    document.title = w.title;
    this.heading = w.title;
    this.range = w.range;
    this.rangeText = `${w.range.head} @ ${shortSha(w.range.headSha)} → ${w.range.base} · ${w.range.commits.length} commit${w.range.commits.length === 1 ? '' : 's'}`;
    this.stale = store.data?.stale === true;
    this.order = store.order;
    this.priorities = store.priorities;
    this.groups = store.groups;
    this.cards = cards;
    this.sectionTitles = Object.fromEntries(w.sections.map((s) => [s.id, s.title]));
    this.sectionTitle = section?.title ?? '';
    this.sectionProblem = section?.problem ?? '';
    this.position = `${index + 1} of ${cards.length}`;
    this.canPrev = index > 0;
    this.canNext = index < cards.length - 1;
    this.diagrams = w.diagrams;
    this.layouts = store.layouts;
    this.canOpen = this.hostApi.can('openRef');
    this.canDiff = this.hostApi.can('openCommitDiff');
    this.diagram = picked ?? store.diagramFor(active);
    // Focus only applies to the diagram the card points at.
    this.focusIds = active?.diagram && active.diagram.id === this.diagram?.id ? active.diagram.focus : [];
    this.active = active;
    this.setAttribute('data-active', active?.id ?? '');
    if (store.diagramWidth) this.body?.style.setProperty('--awt-diagram-width', `${store.diagramWidth}px`);
  }

  private move(delta: 1 | -1) {
    this.pickedDiagram = null;
    this.store.move(delta);
  }

  onSelect(event: CustomEvent<AwtEvents['awt-select']>) {
    this.pickedDiagram = null;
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

  onDiagram(event: CustomEvent<AwtEvents['awt-diagram']>) {
    this.pickedDiagram = event.detail.id;
    this.sync();
  }

  onLayout(event: CustomEvent<AwtEvents['awt-layout']>) {
    this.store.rememberLayout(event.detail.key, event.detail.layout);
  }

  /** Drag the splitter to resize the diagram pane. */
  startResize(event: PointerEvent) {
    const handle = event.currentTarget as HTMLElement;
    const pane = this.body.querySelector<HTMLElement>('.diagram')!;
    const startX = event.clientX;
    const startWidth = pane.getBoundingClientRect().width;
    handle.setPointerCapture(event.pointerId);
    const onMove = (move: PointerEvent) => {
      const width = Math.min(Math.max(260, startWidth + (startX - move.clientX)), this.body.clientWidth - 560);
      this.body.style.setProperty('--awt-diagram-width', `${width}px`);
    };
    const onUp = () => {
      handle.removeEventListener('pointermove', onMove);
      handle.removeEventListener('pointerup', onUp);
      this.store.setDiagramWidth(pane.getBoundingClientRect().width);
    };
    handle.addEventListener('pointermove', onMove);
    handle.addEventListener('pointerup', onUp);
  }
}
for (const name of [
  'heading', 'range', 'rangeText', 'stale', 'error', 'loaded', 'groups', 'cards', 'active', 'order', 'priorities', 'sectionTitles',
  'sectionTitle', 'sectionProblem', 'position', 'canPrev', 'canNext', 'diagram', 'diagrams', 'focusIds', 'layouts', 'canOpen', 'canDiff',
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
      @awt-diagram="${(x, c) => x.onDiagram(event<'awt-diagram'>(c.event))}"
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
              :diagram="${(x) => x.diagram}"
              :range="${(x) => x.range}"
              :layouts="${(x) => x.layouts}"
              :cardCount="${(x) => x.cards.length}"
            ></awt-intro>`,
            html<AwtApp>`<div class="body" ${ref('body')}>
              <aside class="list">
                <awt-card-list
                  :groups="${(x) => x.groups}"
                  :activeId="${(x) => x.active?.id ?? ''}"
                  :order="${(x) => x.order}"
                  :priorities="${(x) => x.priorities}"
                  :sectionTitles="${(x) => x.sectionTitles}"
                ></awt-card-list>
              </aside>
              <main class="card">
                <awt-card
                  :card="${(x) => x.bodyCard}"
                  :cards="${(x) => x.cards}"
                  :priorities="${(x) => x.priorities}"
                  :sectionTitle="${(x) => x.sectionTitle}"
                  :sectionProblem="${(x) => x.sectionProblem}"
                  :position="${(x) => x.position}"
                  :canPrev="${(x) => x.canPrev}"
                  :canNext="${(x) => x.canNext}"
                  :hostApi="${(x) => x.hostApi}"
                ></awt-card>
              </main>
              <div
                class="splitter"
                role="separator"
                aria-orientation="vertical"
                title="Drag to resize"
                @pointerdown="${(x, c) => x.startResize(c.event as PointerEvent)}"
              ></div>
              <section class="diagram" aria-label="Diagram">
                <awt-diagram
                  :diagram="${(x) => x.diagram}"
                  :diagrams="${(x) => x.diagrams}"
                  :focusIds="${(x) => x.focusIds}"
                  :range="${(x) => x.range}"
                  :layouts="${(x) => x.layouts}"
                  :canOpen="${(x) => x.canOpen}"
                  :canDiff="${(x) => x.canDiff}"
                ></awt-diagram>
              </section>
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
        grid-template-columns: 270px minmax(0, 1fr) 5px var(--awt-diagram-width, 42%);
      }
      .list {
        overflow-y: auto;
        border-right: 1px solid var(--awt-border);
        background: var(--awt-panel);
      }
      .card,
      .diagram {
        min-width: 0;
        min-height: 0;
      }
      .splitter {
        cursor: col-resize;
        background: var(--awt-border);
        touch-action: none;
      }
      .splitter:hover {
        background: var(--awt-accent);
      }
      /* Narrow panels: the diagram moves below the card. */
      @media (max-width: 1000px) {
        .body {
          grid-template-columns: 230px minmax(0, 1fr);
          grid-template-rows: minmax(0, 1fr) minmax(240px, 42%);
        }
        .list {
          grid-row: 1 / span 2;
        }
        .splitter {
          display: none;
        }
        .diagram {
          border-top: 1px solid var(--awt-border);
        }
      }
    `,
  ],
});
