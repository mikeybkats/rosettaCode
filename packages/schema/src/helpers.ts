import { CROSS_CUTTING, VERIFICATION, type Card, type ChangeRole, type Walkthrough } from './schema.js';

/** Pure helpers shared by the validator, the exporter and the viewer. No Node APIs here. */

/** `[1]` or `[1, 2]` in a description, pointing at refs by position (1 is the first ref). A fresh regex each call: a shared /g pattern remembers where it last matched. */
const citationPattern = () => /\[(\d+(?:\s*,\s*\d+)*)\]/g;

export type DescriptionPart = { type: 'text'; text: string } | { type: 'cite'; n: number };

const citationNumbers = (text: string): number[] => {
  const numbers: number[] = [];
  for (const match of text.matchAll(citationPattern())) {
    for (const raw of match[1]!.split(',')) numbers.push(Number(raw.trim()));
  }
  return numbers;
};

const plainSentence = (text: string) =>
  text
    .replace(citationPattern(), '')
    .replace(italicPattern(), '$1')
    .replace(/\s+([.!?])/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();

/** The sentences in a card description that cite ref `n` (1 is the first ref), with markers removed. */
export function citingSentences(description: string, refNumber: number): string[] {
  return description
    .split(/(?<=[.!?])(?:\s+|$)/)
    .map((sentence) => sentence.trim())
    .filter((sentence) => citationNumbers(sentence).includes(refNumber))
    .map(plainSentence)
    .filter(Boolean);
}

export type FileCitation = {
  file: string;
  lines?: [number, number];
  sentence: string;
  cardId: string;
  cardTitle: string;
  ref: number;
};

/** Every sentence in the walkthrough that cites a ref in this file. */
export function fileCitations(walkthrough: Walkthrough, file: string): FileCitation[] {
  const citations: FileCitation[] = [];
  for (const card of walkthrough.cards) {
    if (card.kind === 'intro') continue;
    card.refs.forEach((ref, index) => {
      if (ref.file !== file) return;
      const sentences = citingSentences(card.description, index + 1);
      for (const sentence of sentences.length > 0 ? sentences : [card.title]) {
        citations.push({
          file,
          ...(ref.lines ? { lines: ref.lines } : {}),
          sentence,
          cardId: card.id,
          cardTitle: card.title,
          ref: index + 1,
        });
      }
    });
  }
  return citations;
}

/** Splits a description into prose and the citation numbers embedded in it. */
export function descriptionParts(text: string): DescriptionPart[] {
  const parts: DescriptionPart[] = [];
  let last = 0;
  for (const match of text.matchAll(citationPattern())) {
    const start = match.index ?? 0;
    if (start > last) parts.push({ type: 'text', text: text.slice(last, start) });
    for (const raw of match[1]!.split(',')) parts.push({ type: 'cite', n: Number(raw.trim()) });
    last = start + match[0].length;
  }
  if (last < text.length || parts.length === 0) parts.push({ type: 'text', text: text.slice(last) });
  return parts;
}

/** `*order manifest*` marks a name from the code. A fresh regex each call, same reason as citations. */
const italicPattern = () => /\*([^*]+)\*/g;

export type ItalicPart = { type: 'text'; text: string } | { type: 'em'; text: string };

/** Splits prose on `*italic*` markers. Unmatched asterisks stay in the text. */
export function italicParts(text: string): ItalicPart[] {
  const parts: ItalicPart[] = [];
  let last = 0;
  for (const match of text.matchAll(italicPattern())) {
    const start = match.index ?? 0;
    if (start > last) parts.push({ type: 'text', text: text.slice(last, start) });
    parts.push({ type: 'em', text: match[1]! });
    last = start + match[0].length;
  }
  if (last < text.length || parts.length === 0) parts.push({ type: 'text', text: text.slice(last) });
  return parts;
}

export type ProsePiece = ItalicPart | { type: 'break' };

/** Italic code-object names in a string, in the order they appear. */
export function italicTerms(text: string): string[] {
  return italicParts(text)
    .filter((part): part is { type: 'em'; text: string } => part.type === 'em')
    .map((part) => part.text);
}

export function glossaryKey(term: string): string {
  return term.trim().toLowerCase();
}

export function findGlossaryTerm(glossary: { term: string; definition: string }[], term: string) {
  const key = glossaryKey(term);
  return glossary.find((entry) => glossaryKey(entry.term) === key);
}

/** Glossary entries for the italic names that appear in these strings, first use first. */
export function termsUsedIn(texts: string[], glossary: { term: string; definition: string }[]) {
  const seen = new Set<string>();
  const used: { term: string; definition: string }[] = [];
  for (const text of texts) {
    for (const term of italicTerms(text)) {
      const key = glossaryKey(term);
      if (seen.has(key)) continue;
      seen.add(key);
      const entry = findGlossaryTerm(glossary, term);
      if (entry) used.push(entry);
    }
  }
  return used;
}

/** Italics, plus a break for each newline, for fields the viewer draws as wrapped prose. */
export function prosePieces(text: string): ProsePiece[] {
  const pieces: ProsePiece[] = [];
  text.split('\n').forEach((line, index) => {
    if (index > 0) pieces.push({ type: 'break' });
    for (const part of italicParts(line)) {
      if (part.text) pieces.push(part);
    }
  });
  return pieces;
}

export function wordCount(text: string): number {
  const prose = text.replace(citationPattern(), '').replace(italicPattern(), '$1');
  const words = prose.trim().match(/\S+/g);
  return words ? words.length : 0;
}

/** How many different files the change cards point at, ignoring unchanged `context` refs. */
export function changedFileCount(walkthrough: Walkthrough): number {
  const files = new Set<string>();
  for (const card of walkthrough.cards) {
    if (card.kind !== 'change') continue;
    for (const ref of card.refs) {
      if (ref.role !== 'context') files.add(ref.file);
    }
  }
  return files.size;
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
