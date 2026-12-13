import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { Walkthrough, type Diagram, type ViewerData } from '@awt/schema';
import { COLLAPSE_THRESHOLD, buildGraphModel, focusedNodes, groupNodeId, layoutKey } from '../src/graph.ts';
import { sequenceSvg } from '../src/components/sequence.ts';
import { Store, type Persisted } from '../src/store.ts';

const example = () =>
  JSON.parse(readFileSync(join(process.cwd(), 'examples/redis-sessions/redis-sessions.walkthrough.json'), 'utf8')) as ViewerData['walkthrough'];
const walkthrough = Walkthrough.parse(example());
const components = walkthrough.diagrams[0]!;

/** A diagram big enough to trigger collapsing: 3 groups of 15 nodes, plus one loose node. */
function largeDiagram(): Diagram {
  const groups = ['a', 'b', 'c'].map((id) => ({ id, label: `Group ${id.toUpperCase()}` }));
  const nodes: Diagram['nodes'] = groups.flatMap((g) =>
    Array.from({ length: 15 }, (_, i) => ({ id: `${g.id}${i}`, label: `${g.id}${i}`, type: 'module' as const, status: (g.id === 'a' ? 'added' : i === 0 ? 'modified' : 'unchanged') as Diagram['nodes'][number]['status'], commits: [], group: g.id })),
  );
  nodes.push({ id: 'loose', label: 'Loose', type: 'external', status: 'unchanged', commits: [] });
  const edge = (from: string, to: string) => ({ from, to, kind: 'calls', status: 'unchanged' as const });
  return { id: 'big', kind: 'component', title: 'Big', groups, nodes, edges: [edge('a0', 'b0'), edge('a1', 'b1'), edge('a0', 'a1'), edge('c0', 'loose')], messages: [] };
}

describe('graph model', () => {
  it('draws a small diagram in full, with groups as boxes', () => {
    const model = buildGraphModel(components);
    expect(model.nodes).toHaveLength(components.nodes.length);
    expect(model.groups.map((g) => g.id)).toEqual(['http', 'session', 'redis']);
    expect(model.nodes.find((n) => n.id === 'redis-store')).toMatchObject({ parent: groupNodeId('session'), sub: 'store.ts · 1 commit', status: 'added' });
    expect(model.nodes.find((n) => n.id === 'redis')!.parent).toBeUndefined();
    expect(model.edges).toHaveLength(components.edges.length);
  });

  it(`collapses groups above ${COLLAPSE_THRESHOLD} nodes and re-routes their edges`, () => {
    const model = buildGraphModel(largeDiagram());
    expect(model.nodes.map((n) => n.id)).toEqual([groupNodeId('a'), groupNodeId('b'), groupNodeId('c'), 'loose']);
    expect(model.groups).toEqual([]);
    expect(model.nodes[0]).toMatchObject({ label: 'Group A (15)', type: 'group', status: 'added' });
    expect(model.nodes[1]!.status).toBe('modified'); // a mix of modified and unchanged
    // a0->b0 and a1->b1 merge into one edge; a0->a1 is inside a collapsed group and is dropped.
    expect(model.edges.map((e) => `${e.from}>${e.to}`)).toEqual([`${groupNodeId('a')}>${groupNodeId('b')}`, `${groupNodeId('c')}>loose`]);
    expect(model.shownAs.a7).toBe(groupNodeId('a'));
  });

  it('expands a group on demand', () => {
    const model = buildGraphModel(largeDiagram(), new Set(['a']));
    expect(model.groups).toEqual([{ id: 'a', label: 'Group A', collapsible: true }]);
    expect(model.nodes.filter((n) => n.parent === groupNodeId('a'))).toHaveLength(15);
    expect(model.edges.map((e) => `${e.from}>${e.to}`)).toContain('a0>a1');
    expect(model.edges.map((e) => `${e.from}>${e.to}`)).toContain(`a0>${groupNodeId('b')}`);
  });

  it('highlights every changed node when a card gives no focus', () => {
    expect(focusedNodes(components, ['redis'])).toEqual(new Set(['redis']));
    const all = focusedNodes(components, []);
    expect(all.has('browser')).toBe(false);
    expect(all.has('sticky')).toBe(true);
    expect(all.size).toBe(components.nodes.filter((n) => n.status !== 'unchanged').length);
  });

  it('keys the layout cache on what affects the layout, not on focus', () => {
    const key = layoutKey(buildGraphModel(components));
    expect(layoutKey(buildGraphModel(components))).toBe(key);
    const renamed = structuredClone(components);
    renamed.nodes[1]!.label = 'a much longer label than before';
    expect(layoutKey(buildGraphModel(renamed))).not.toBe(key);
    expect(layoutKey(buildGraphModel(largeDiagram()))).not.toBe(layoutKey(buildGraphModel(largeDiagram(), new Set(['a']))));
  });
});

describe('sequence diagram', () => {
  const sequence = walkthrough.diagrams[2]!;
  it('draws one lane per participant and one row per message, and escapes text', () => {
    const svg = sequenceSvg(sequence, new Set(['pod-a']), 'pod-a');
    expect(svg.match(/class="participant /g)).toHaveLength(4);
    expect(svg.match(/class="message /g)).toHaveLength(7);
    expect(svg).toContain('SET session:&lt;id&gt; EX ttl');
    expect(svg).toMatch(/participant modified focus selected" data-node="pod-a"/);
    expect(svg).toMatch(/participant added dim " data-node="redis"/);
  });
});

describe('store', () => {
  const load = (restored: Persisted = {}) => {
    const saved: Persisted[] = [];
    const store = new Store((state) => saved.push(state), restored);
    store.load({ walkthrough: example() });
    return { store, saved };
  };

  it('starts on the intro and steps through cards in problem order', () => {
    const { store } = load();
    expect(store.active?.id).toBe('intro');
    expect(store.move(-1)).toBe(false);
    store.move(1);
    store.move(1);
    expect(store.active?.id).toBe('redis-store');
    expect(store.groups.map((g) => g.id)).toEqual(['overview', 'persist', 'scale', 'cross-cutting', 'verification']);
  });

  it('switches to dependency order', () => {
    const { store } = load();
    store.setOrder('dependency');
    const ids = store.cards.map((c) => c.id);
    expect(ids.indexOf('redis-client')).toBeLessThan(ids.indexOf('redis-store'));
    expect(store.groups.map((g) => g.id)).toEqual(['overview', 'dependency']);
    store.select('strategy');
    store.move(1);
    expect(store.active?.id).toBe(ids[2]);
  });

  it('finds the first card that focuses a node, preferring the active card', () => {
    const { store } = load();
    expect(store.cardForNode('components', 'config')?.id).toBe('config-rollout');
    expect(store.cardForNode('components', 'redis')?.id).toBe('strategy');
    store.select('redis-client');
    expect(store.cardForNode('components', 'redis')?.id).toBe('redis-client');
    expect(store.cardForNode('components', 'browser')).toBeNull();
  });

  it('shows the component diagram even when a card points at another kind', () => {
    const { store } = load();
    store.select('shared-store');
    expect(store.diagramFor(store.active)?.id).toBe('components');
    expect(store.diagramFor(null)?.id).toBe('components');
  });

  it('persists and restores the position, the order and cached layouts', () => {
    const { store, saved } = load();
    store.select('tests');
    store.rememberLayout('k', { nodes: { a: { x: 1, y: 2 } }, routes: {}, labels: {} });
    const last = saved.at(-1)!;
    expect(last).toMatchObject({ activeId: 'tests', order: 'problem', layouts: { k: { nodes: { a: { x: 1, y: 2 } } } } });
    expect(load(last).store.active?.id).toBe('tests');
    expect(load({ activeId: 'gone' }).store.active?.id).toBe('intro');
  });

  it('falls back to repo-wide priorities and reports invalid files', () => {
    const store = new Store();
    const w = example();
    const priorities = w.priorities;
    w.priorities = [];
    store.load({ walkthrough: w, defaultPriorities: priorities });
    expect(store.priorities).toHaveLength(3);

    store.load({ walkthrough: { ...w, version: 2 } as never });
    expect(store.error).toContain('not a valid walkthrough');
  });
});
