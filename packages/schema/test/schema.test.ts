import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  Walkthrough,
  dependencyOrder,
  editorDeepLink,
  findDependencyCycle,
  groupBySection,
  normalizeRepoUrl,
  permalink,
  slugify,
  walkthroughJsonSchema,
  descriptionParts,
  wordCount,
} from '@awt/schema';
import { example } from '../../../test-support/fixture.ts';

describe('schema', () => {
  it('parses the example and fills in defaults', () => {
    const w = Walkthrough.parse(example());
    expect(w.cards[0]!.kind).toBe('intro');
    expect(w.diagrams[2]!.edges).toEqual([]);
    expect(w.diagrams[0]!.messages).toEqual([]);
  });

  it('rejects reserved section ids', () => {
    const w = example();
    w.sections[0].id = 'verification';
    expect(Walkthrough.safeParse(w).success).toBe(false);
  });

  it('publishes a JSON Schema that is checked in and up to date', () => {
    const schema = walkthroughJsonSchema();
    expect(schema.$id).toMatch(/walkthrough\.schema\.json$/);
    const onDisk = JSON.parse(readFileSync(new URL('../walkthrough.schema.json', import.meta.url), 'utf8'));
    expect(onDisk).toEqual(JSON.parse(JSON.stringify(schema)));
    expect(JSON.stringify(schema)).toContain('"intro"');
  });
});

describe('helpers', () => {
  const w = Walkthrough.parse(example());

  it('counts words', () => {
    expect(wordCount('  one two\nthree  ')).toBe(3);
    expect(wordCount('')).toBe(0);
    expect(wordCount('Sessions expire themselves[1]. Callers await the store[2].')).toBe(7);
    expect(wordCount('again[1]')).toBe(1);
    expect(descriptionParts('Promises[1], then Redis[2].')).toEqual([
      { type: 'text', text: 'Promises' },
      { type: 'cite', n: 1 },
      { type: 'text', text: ', then Redis' },
      { type: 'cite', n: 2 },
      { type: 'text', text: '.' },
    ]);
  });

  it('groups cards under their sections in reading order', () => {
    expect(groupBySection(w).map((g) => [g.id, g.cards.map((c) => c.id)])).toEqual([
      ['overview', ['intro', 'strategy']],
      ['persist', ['redis-store', 'redis-client', 'redis-connect', 'memory-store', 'async-callers', 'login']],
      ['scale', ['shared-store', 'drop-sticky']],
      ['cross-cutting', ['config-rollout', 'readme']],
      ['verification', ['tests']],
    ]);
  });

  it('puts foundations first in dependency order', () => {
    const order = dependencyOrder(w.cards).map((c) => c.id);
    expect(order.slice(0, 2)).toEqual(['intro', 'strategy']);
    const before = (a: string, b: string) => expect(order.indexOf(a)).toBeLessThan(order.indexOf(b));
    before('redis-connect', 'redis-client');
    before('redis-client', 'redis-store');
    before('redis-store', 'async-callers');
    before('config-rollout', 'shared-store');
    before('shared-store', 'drop-sticky');
    before('async-callers', 'tests');
    expect([...order].sort()).toEqual(w.cards.map((c) => c.id).sort());
  });

  it('finds dependency cycles', () => {
    expect(findDependencyCycle(w.cards)).toBeNull();
    const cyclic = Walkthrough.parse(example());
    const client = cyclic.cards.find((c) => c.id === 'redis-client')!;
    if (client.kind !== 'intro') client.dependsOn = ['async-callers'];
    expect(findDependencyCycle(cyclic.cards)).toContain('redis-client');
    // dependencyOrder still returns every card when there is a cycle.
    expect(dependencyOrder(cyclic.cards)).toHaveLength(cyclic.cards.length);
  });

  it('builds permalinks', () => {
    expect(normalizeRepoUrl('git@github.com:acme/app.git')).toBe('https://github.com/acme/app');
    expect(normalizeRepoUrl('https://user@gitlab.com/group/sub/app.git')).toBe('https://gitlab.com/group/sub/app');
    expect(normalizeRepoUrl('')).toBeNull();
    expect(permalink('https://github.com/acme/app', 'abc1234', 'src/a b.ts', [3, 9])).toBe('https://github.com/acme/app/blob/abc1234/src/a%20b.ts#L3-L9');
    expect(permalink('https://gitlab.com/g/app', 'abc1234', 'x.ts', [3, 9])).toBe('https://gitlab.com/g/app/-/blob/abc1234/x.ts#L3-9');
    expect(editorDeepLink('cursor', '/repo/src/x.ts', 12)).toBe('cursor://file/repo/src/x.ts:12');
  });

  it('slugifies branch names', () => {
    expect(slugify('feature/Redis_Sessions')).toBe('feature-redis-sessions');
  });
});
