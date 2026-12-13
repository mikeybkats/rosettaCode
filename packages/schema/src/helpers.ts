import { CROSS_CUTTING, VERIFICATION, type Card, type ChangeRole, type Walkthrough } from './schema.js';

/** Pure helpers shared by the validator, the exporter and the viewer. No Node APIs here. */

export function wordCount(text: string): number {
  const words = text.trim().match(/\S+/g);
  return words ? words.length : 0;
}

export const DESCRIPTION_WORDS = { min: 50, max: 100 } as const;
export const INTRO_ITEM_MAX_WORDS = 15;

/** Rank of a role inside a problem section: key, then supporting, then effect. */
export const ROLE_RANK: Record<ChangeRole, number> = {
  key: 0,
  supporting: 1,
  effect: 2,
  'cross-cutting': 3,
  verification: 4,
};

export interface SectionGroup {
  id: string;
  title: string;
  problem?: string;
  cards: Card[];
}

/** Cards grouped under their section headings, in reading order. Empty groups are dropped. */
export function groupBySection(walkthrough: Walkthrough): SectionGroup[] {
  const groups: SectionGroup[] = [
    { id: 'overview', title: 'Overview', cards: [] },
    ...walkthrough.sections.map((s) => ({ id: s.id, title: s.title, problem: s.problem, cards: [] as Card[] })),
    { id: CROSS_CUTTING, title: 'Cross-cutting effects', cards: [] },
    { id: VERIFICATION, title: 'Verification', cards: [] },
  ];
  const byId = new Map(groups.map((g) => [g.id, g]));
  for (const card of walkthrough.cards) {
    const key = card.kind === 'change' ? card.section : 'overview';
    (byId.get(key) ?? byId.get('overview')!).cards.push(card);
  }
  return groups.filter((g) => g.cards.length > 0);
}

/** Returns the ids on a dependency cycle, or null when `dependsOn` is acyclic. */
export function findDependencyCycle(cards: Card[]): string[] | null {
  const deps = new Map(cards.map((c) => [c.id, c.kind === 'intro' ? [] : c.dependsOn]));
  const state = new Map<string, 'visiting' | 'done'>();
  const stack: string[] = [];
  const visit = (cardId: string): string[] | null => {
    if (state.get(cardId) === 'done') return null;
    if (state.get(cardId) === 'visiting') return [...stack.slice(stack.indexOf(cardId)), cardId];
    state.set(cardId, 'visiting');
    stack.push(cardId);
    for (const dep of deps.get(cardId) ?? []) {
      if (!deps.has(dep)) continue;
      const cycle = visit(dep);
      if (cycle) return cycle;
    }
    stack.pop();
    state.set(cardId, 'done');
    return null;
  };
  for (const card of cards) {
    const cycle = visit(card.id);
    if (cycle) return cycle;
  }
  return null;
}

/**
 * Bottom-up order: the intro and strategy stay first, then change cards sorted so that every card
 * comes after the cards it depends on. Ties keep reading order. Cards on a cycle keep reading order.
 */
export function dependencyOrder(cards: Card[]): Card[] {
  const head = cards.filter((c) => c.kind !== 'change');
  const rest = cards.filter((c) => c.kind === 'change');
  const ids = new Set(rest.map((c) => c.id));
  const placed = new Set<string>();
  const out: Card[] = [];
  let remaining = rest;
  while (remaining.length > 0) {
    const ready = remaining.filter((c) => c.dependsOn.every((d) => !ids.has(d) || placed.has(d)));
    const batch = ready.length > 0 ? ready : remaining;
    for (const card of batch) {
      out.push(card);
      placed.add(card.id);
    }
    remaining = remaining.filter((c) => !placed.has(c.id));
  }
  return [...head, ...out];
}

export function shortSha(sha: string): string {
  return sha.slice(0, 7);
}

export function sameSha(a: string, b: string): boolean {
  const x = a.toLowerCase();
  const y = b.toLowerCase();
  return x.startsWith(y) || y.startsWith(x);
}

export function slugify(value: string): string {
  return (
    value
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'walkthrough'
  );
}
