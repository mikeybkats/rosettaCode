import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { validateWalkthrough, type ValidationResult } from '@awt/core';
import { card, example, gitIn, tempFixture, type Json } from '../../../test-support/fixture.ts';

let fixture: ReturnType<typeof tempFixture>;
beforeAll(() => {
  fixture = tempFixture();
});
afterAll(() => fixture.cleanup());

const validate = (w: Json, git = true) => validateWalkthrough(w, git ? { repoRoot: fixture.root } : {});
const rules = (result: ValidationResult, severity: 'error' | 'warning') =>
  result.issues.filter((i) => i.severity === severity).map((i) => i.rule);

/** Applies a change to the valid example and expects exactly this rule to fire. */
async function expectError(rule: string, mutate: (w: Json) => void, git = true) {
  const w = example();
  mutate(w);
  const result = await validate(w, git);
  expect(rules(result, 'error')).toContain(rule);
  expect(result.ok).toBe(false);
  return result;
}
async function expectWarning(rule: string, mutate: (w: Json) => void) {
  const w = example();
  mutate(w);
  const result = await validate(w);
  expect(rules(result, 'warning')).toContain(rule);
  return result;
}

describe('the example walkthrough', () => {
  it('passes every rule with no warnings', async () => {
    const result = await validate(example());
    expect(result.issues).toEqual([]);
    expect(result.ok).toBe(true);
    expect(result.walkthrough?.cards).toHaveLength(13);
  });

  it('passes the structure rules without a repo', async () => {
    expect((await validate(example(), false)).issues).toEqual([]);
  });
});

describe('glossary', () => {
  it('warns when an italic code name has no definition', async () => {
    const result = await expectWarning('glossary-missing', (w) => {
      card(w, 'intro').problem = 'The *session store* should survive a restart.';
    });
    expect(result.ok).toBe(true);
  });

  it('accepts an italic code name that the glossary defines', async () => {
    const w = example();
    w.glossary = [{ term: 'session store', definition: 'The map that stores signed-in sessions for this process.' }];
    card(w, 'intro').problem = 'The *session store* should survive a restart.';
    expect((await validate(w)).issues.filter((i) => i.rule === 'glossary-missing')).toEqual([]);
  });
});

describe('schema', () => {
  it('rejects a file that does not match the schema, with the path of the problem', async () => {
    const result = await expectError('schema', (w) => (card(w, 'redis-store').fit.rating = 'excellent'), false);
    expect(result.errors[0]!.path).toEqual(['cards', 2, 'fit', 'rating']);
    expect(result.walkthrough).toBeUndefined();
  });
  it('rejects a card with no refs (R6: every card but the intro references code)', () =>
    expectError('schema', (w) => (card(w, 'tests').refs = []), false));
  it('rejects an intro with fewer than 2 or more than 5 changes', async () => {
    await expectError('schema', (w) => card(w, 'intro').changes.pop(), false);
    await expectError('schema', (w) => {
      const intro = card(w, 'intro');
      intro.changes = Array.from({ length: 6 }, () => intro.changes[0]);
    }, false);
  });
  it('rejects a line range that runs backwards', () =>
    expectError('schema', (w) => (card(w, 'tests').refs[0].lines = [20, 10]), false));
});

describe('commits', () => {
  it('fails when range.headSha is not in the repo', () =>
    expectError('commit-not-found', (w) => (w.range.headSha = 'deadbeefdeadbeefdeadbeefdeadbeefdeadbeef')));
  it('fails when a ref names an unknown commit', async () => {
    const result = await expectError('commit-not-found', (w) => (card(w, 'redis-store').refs[0].commit = 'abc1234'));
    expect(result.errors[0]!.path).toEqual(['cards', 2, 'refs', 0, 'commit']);
  });
  it('fails when a diagram node names an unknown commit', () =>
    expectError('commit-not-found', (w) => (w.diagrams[0].nodes[1].commits = ['abc1234'])));
});

describe('refs point at real code', () => {
  it('fails when the file does not exist at the commit', () =>
    expectError('ref-file-missing', (w) => (card(w, 'redis-store').refs[0].file = 'src/session/nope.ts')));
  it('fails when the file exists at head but not yet at the named commit', () =>
    // memory-store.ts is added in e11d4c0; 8f0e67e comes before it.
    expectError('ref-file-missing', (w) => (card(w, 'memory-store').refs[0].commit = '8f0e67e')));
  it('fails when the line range runs past the end of the file at that commit', async () => {
    const result = await expectError('ref-lines', (w) => (card(w, 'redis-store').refs[0].lines = [18, 400]));
    expect(result.errors[0]!.message).toContain('40 lines');
  });
  it('reads a removed ref from the parent of the commit that removed it', async () => {
    // The example has such a ref (sticky.ts); it is valid as "removed" and invalid as "modified".
    await expectError('ref-file-missing', (w) => (card(w, 'drop-sticky').refs[0].role = 'modified'));
  });
  it('fails when a diagram node file is missing at headSha', () =>
    expectError('node-file-missing', (w) => (w.diagrams[0].nodes[1].file = 'src/gone.ts')));
  it('fails when a diagram node line range is outside the file', () =>
    expectError('node-lines', (w) => (w.diagrams[0].nodes[1].lines = [1, 999])));
  it('reads a removed node from baseSha', () =>
    expectError('node-file-missing', (w) => (w.diagrams[0].nodes[8].status = 'modified')));
});

describe('intro card', () => {
  it('fails when there is no intro', () => expectError('intro-card', (w) => w.cards.shift(), false));
  it('fails when the intro is not first', () =>
    expectError('intro-card', (w) => w.cards.splice(1, 0, w.cards.shift()), false));
  it('fails when there are two intros', () =>
    expectError('intro-card', (w) => w.cards.splice(1, 0, { ...w.cards[0], id: 'intro-2' }), false));
  it('fails when the intro has refs', () =>
    expectError('intro-no-refs', (w) => (card(w, 'intro').refs = [{ file: 'README.md', commit: '9b3808b' }]), false));
  it('fails when an intro change names an undeclared section', () =>
    expectError('intro-changes-section', (w) => (card(w, 'intro').changes[0].section = 'speed'), false));
});

describe('strategy card', () => {
  it('fails when there is no strategy', () => expectError('strategy-card', (w) => w.cards.splice(1, 1), false));
  it('fails when the strategy is not second', () =>
    expectError('strategy-card', (w) => w.cards.splice(2, 0, w.cards.splice(1, 1)[0]), false));
});

describe('sections, roles and reading order', () => {
  it('fails when a card names an undeclared section', () =>
    expectError('card-section', (w) => (card(w, 'redis-client').section = 'speed'), false));
  it('fails when a cross-cutting card has another role', () =>
    expectError('card-role', (w) => (card(w, 'config-rollout').role = 'key'), false));
  it('fails when a verification role sits in a problem section', () =>
    expectError('card-role', (w) => (card(w, 'redis-client').role = 'verification'), false));
  it('fails when sections are out of order', () =>
    expectError('card-order', (w) => w.cards.push(w.cards.splice(2, 1)[0]), false));
  it('fails when a supporting card comes before the key card of its section', () =>
    expectError('card-order', (w) => {
      const [key] = w.cards.splice(2, 1);
      w.cards.splice(3, 0, key);
    }, false));
  it('fails when verification comes before cross-cutting', () =>
    expectError('card-order', (w) => {
      const tests = w.cards.pop();
      w.cards.splice(w.cards.length - 1, 0, tests);
    }, false));
  it('fails when a section has no key card', async () => {
    const result = await expectError('section-key-card', (w) => (card(w, 'shared-store').role = 'supporting'), false);
    expect(result.errors.find((e) => e.rule === 'section-key-card')!.path).toEqual(['sections', 1]);
  });
});

describe('dependsOn', () => {
  it('fails on a cycle', async () => {
    const result = await expectError('depends-cycle', (w) => (card(w, 'redis-client').dependsOn = ['async-callers']), false);
    expect(result.errors[0]!.message).toMatch(/redis-store|async-callers/);
  });
  it('fails when a card depends on itself', () =>
    expectError('depends-cycle', (w) => (card(w, 'tests').dependsOn = ['tests']), false));
  it('fails on an unknown card id', () =>
    expectError('depends-unknown', (w) => (card(w, 'tests').dependsOn = ['ghost']), false));
});

describe('fit', () => {
  it('fails when rating is unknown and missingInfo is empty', () =>
    expectError('fit-missing-info', (w) => {
      const tests = card(w, 'tests');
      tests.fit.rating = 'unknown';
      tests.fit.missingInfo = [];
    }, false));
  it('fails when a description cites no code', () =>
    expectError('cite-missing', (w) => (card(w, 'redis-store').description = card(w, 'redis-store').description.replace(/\[\d+\]/g, '')), false));
  it('fails when a citation points past the refs', () =>
    expectError('cite-ref', (w) => (card(w, 'redis-store').description += '[9]'), false));
  it('fails when byPriority names an unknown priority', () =>
    expectError('fit-unknown-priority', (w) => (card(w, 'tests').fit.byPriority[0].priority = 'cost'), false));
  it('accepts priorities that come from the repo-wide file', async () => {
    const w = example();
    const defaults = w.priorities;
    w.priorities = [];
    expect((await validateWalkthrough(w, { defaultPriorities: defaults })).issues).toEqual([]);
  });
  it('warns when cards are rated but no priorities exist anywhere', async () => {
    const w = example();
    w.priorities = [];
    for (const c of w.cards) if (c.fit) c.fit.byPriority = [];
    const result = await validateWalkthrough(w);
    expect(rules(result, 'warning')).toContain('fit-no-priorities');
    expect(result.ok).toBe(true);
  });
});

describe('diagrams', () => {
  it('fails when a card points at a diagram that does not exist', () =>
    expectError('diagram-unknown', (w) => (card(w, 'tests').diagram.id = 'nope'), false));
  it('fails when focus names a node that is not in the diagram', () =>
    expectError('diagram-focus', (w) => card(w, 'tests').diagram.focus.push('redis'), false));
  it('fails when an edge names a missing node', () =>
    expectError('diagram-edge', (w) => (w.diagrams[0].edges[0].to = 'ghost'), false));
  it('fails when a sequence message names a missing node', () =>
    expectError('diagram-edge', (w) => (w.diagrams[2].messages[0].from = 'ghost'), false));
  it('fails when a node names a missing group', () =>
    expectError('diagram-group', (w) => (w.diagrams[0].nodes[1].group = 'ghost'), false));
  it('fails on duplicate ids', () =>
    expectError('duplicate-id', (w) => w.diagrams[0].nodes.push({ ...w.diagrams[0].nodes[0] }), false));
});

describe('warnings', () => {
  it('warns when a description is under 50 words', async () => {
    const result = await expectWarning('word-count', (w) => (card(w, 'tests').description = 'Too short to explain the tests[1].'));
    expect(result.ok).toBe(true);
  });
  it('warns when a description is over 100 words', () =>
    expectWarning('word-count', (w) => (card(w, 'tests').description = `word `.repeat(101) + '[1]')));
  it('warns when the intro problem is outside 50-100 words', () =>
    expectWarning('word-count', (w) => (card(w, 'intro').problem = 'Sessions get lost.')));
  it('warns when an intro what or why is over 15 words', () =>
    expectWarning('intro-brevity', (w) => (card(w, 'intro').changes[0].why = 'so '.repeat(16))));
  it('warns when a title uses a verb that does not name the operation', async () => {
    const result = await expectWarning('vague-verb', (w) => {
      w.title = 'Manuscripts stay lists of files';
    });
    expect(result.ok).toBe(true);
  });
  it('fails when a changed file has no card of its own', async () => {
    const result = await expectError('file-card', (w) => {
      const connect = card(w, 'redis-connect');
      connect.refs.push({ ...connect.refs[0], file: 'src/redis/client.ts', label: 'also the client' });
    });
    expect(result.errors.map((i) => i.message).join()).toContain('src/redis/connect.ts');
  });
});

describe('staleness', () => {
  it('warns when the branch has moved past headSha, but not for commits that only touch .walkthroughs/', async () => {
    const repo = tempFixture({ withWalkthrough: true });
    try {
      const check = () => validateWalkthrough(example(), { repoRoot: repo.root });

      gitIn(repo.root, 'add', '.walkthroughs');
      gitIn(repo.root, 'commit', '--quiet', '-m', 'Add walkthrough');
      expect((await check()).issues).toEqual([]);

      writeFileSync(join(repo.root, 'src/config.ts'), '// changed\n');
      gitIn(repo.root, 'commit', '--quiet', '-am', 'Change config');
      const result = await check();
      expect(rules(result, 'warning')).toContain('stale');
      expect(result.ok).toBe(true);
    } finally {
      repo.cleanup();
    }
  });
});
