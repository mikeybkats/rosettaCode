import {
  Walkthrough,
  dependencyOrder,
  groupBySection,
  type Card,
  type Diagram,
  type Priority,
  type SectionGroup,
  type ViewerData,
} from '@awt/schema';

export type Order = 'problem' | 'dependency';
export type Positions = Record<string, { x: number; y: number }>;

/** A computed diagram layout: node centres, the points each edge passes through, and edge label centres (by edge id). */
export interface Layout {
  nodes: Positions;
  routes: Record<string, { x: number; y: number }[]>;
  labels: Positions;
}

export interface Persisted {
  activeId?: string;
  order?: Order;
  layouts?: Record<string, Layout>;
  diagramWidth?: number;
}

/**
 * The viewer's shared state: one small plain-TS store, no state library. Components never touch
 * it directly; the app element copies what they need into their properties on every `change`.
 */
export class Store extends EventTarget {
  data: ViewerData | null = null;
  error: string | null = null;
  activeId = '';
  order: Order = 'problem';
  layouts: Record<string, Layout> = {};
  diagramWidth: number | undefined;

  constructor(private readonly persist: (state: Persisted) => void = () => {}, restored: Persisted = {}) {
    super();
    this.activeId = restored.activeId ?? '';
    this.order = restored.order ?? 'problem';
    this.layouts = restored.layouts ?? {};
    this.diagramWidth = restored.diagramWidth;
  }

  /** Accepts data from the host. Applies schema defaults so components can rely on every field. */
  load(data: ViewerData) {
    const parsed = Walkthrough.safeParse(data.walkthrough);
    if (!parsed.success) {
      const first = parsed.error.issues[0];
      this.fail(`This file is not a valid walkthrough: ${first?.path.join('.')}: ${first?.message}. Run "rosetta validate" for the full list.`);
      return;
    }
    this.data = { ...data, walkthrough: parsed.data };
    this.error = null;
    if (!parsed.data.cards.some((c) => c.id === this.activeId)) this.activeId = parsed.data.cards[0]?.id ?? '';
    this.changed();
  }

  fail(message: string) {
    this.error = message;
    this.changed();
  }

  get walkthrough(): Walkthrough | null {
    return this.data?.walkthrough ?? null;
  }

  get priorities(): Priority[] {
    const own = this.walkthrough?.priorities ?? [];
    return own.length > 0 ? own : (this.data?.defaultPriorities ?? []);
  }

  /** Cards in the order the reader steps through them. */
  get cards(): Card[] {
    const cards = this.walkthrough?.cards ?? [];
    return this.order === 'dependency' ? dependencyOrder(cards) : cards;
  }

  /** Cards under headings for the list: by section in problem order, flat in dependency order. */
  get groups(): SectionGroup[] {
    const w = this.walkthrough;
    if (!w) return [];
    if (this.order === 'problem') return groupBySection(w);
    const cards = this.cards;
    return [
      { id: 'overview', title: 'Overview', cards: cards.filter((c) => c.kind !== 'change') },
      { id: 'dependency', title: 'Foundations first', cards: cards.filter((c) => c.kind === 'change') },
    ];
  }

  get active(): Card | null {
    return this.cards.find((c) => c.id === this.activeId) ?? this.cards[0] ?? null;
  }

  /** The component diagram for the tour. Class and sequence diagrams stay in the file but are not shown. */
  diagramFor(card: Card | null): Diagram | null {
    const diagrams = this.walkthrough?.diagrams ?? [];
    const wanted = diagrams.find((d) => d.id === card?.diagram?.id);
    if (wanted?.kind === 'component') return wanted;
    return diagrams.find((d) => d.kind === 'component') ?? diagrams[0] ?? null;
  }

  /** The first card, in the current order, that focuses this node of this diagram. */
  cardForNode(diagramId: string, nodeId: string): Card | null {
    const active = this.active;
    if (active?.diagram?.focus.includes(nodeId)) return active;
    const onDiagram = this.cards.find((c) => c.diagram?.id === diagramId && c.diagram.focus.includes(nodeId));
    if (onDiagram) return onDiagram;
    return this.cards.find((c) => c.diagram?.focus.includes(nodeId)) ?? null;
  }

  select(id: string) {
    if (id === this.activeId || !this.cards.some((c) => c.id === id)) return;
    this.activeId = id;
    this.changed();
  }

  /** Moves to the next (+1) or previous (-1) card. Returns false at either end. */
  move(delta: 1 | -1): boolean {
    const cards = this.cards;
    const next = cards[cards.findIndex((c) => c.id === this.active?.id) + delta];
    if (!next) return false;
    this.select(next.id);
    return true;
  }

  setOrder(order: Order) {
    if (order === this.order) return;
    this.order = order;
    this.changed();
  }

  rememberLayout(key: string, layout: Layout) {
    this.layouts = { ...this.layouts, [key]: layout };
    this.save();
  }

  setDiagramWidth(width: number) {
    this.diagramWidth = width;
    this.save();
  }

  private save() {
    this.persist({ activeId: this.activeId, order: this.order, layouts: this.layouts, ...(this.diagramWidth ? { diagramWidth: this.diagramWidth } : {}) });
  }

  private changed() {
    this.save();
    this.dispatchEvent(new Event('change'));
  }
}
