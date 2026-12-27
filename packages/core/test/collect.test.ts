import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { capDiff, collectContext, splitDiff, topLevelSymbols, writeContext } from '@awt/core';
import { tempFixture } from '../../../test-support/fixture.ts';

let fixture: ReturnType<typeof tempFixture>;
beforeAll(() => {
  fixture = tempFixture();
});
afterAll(() => fixture.cleanup());

describe('rosetta collect', () => {
  it('matches the snapshot for the redis-sessions fixture', async () => {
    const context = await collectContext({ cwd: fixture.root });
    // collectedAt and repoRoot differ by machine. Git also writes UTC as either Z or +00:00.
    expect({
      ...context,
      collectedAt: '<now>',
      repoRoot: '<root>',
      commits: context.commits.map((commit) => ({ ...commit, date: commit.date.replace(/\+00:00$/, 'Z') })),
    }).toMatchSnapshot();
  });

  it('uses the merge-base, not the tip of main', async () => {
    const context = await collectContext({ cwd: fixture.root });
    expect(context.range.baseSha).toBe(fixture.base);
    expect(context.range.baseSha).not.toBe(fixture.mainTip);
    expect(context.range.head).toBe('feature/redis-sessions');
    expect(context.range.headSha).toBe(fixture.head);
    expect(context.range.commits).toEqual(Object.values(fixture.commits));
  });

  it('lists changed files with status, stats and language', async () => {
    const { files } = await collectContext({ cwd: fixture.root });
    const byPath = Object.fromEntries(files.map((f) => [f.path, f]));
    expect(byPath['src/session/sticky.ts']).toMatchObject({ status: 'removed', deletions: 10 });
    expect(byPath['src/redis/client.ts']).toMatchObject({ status: 'added', additions: 23, language: 'typescript' });
    expect(byPath['src/session/store.ts']!.status).toBe('modified');
    expect(byPath['README.md']!.language).toBe('markdown');
    expect(files).toHaveLength(11);
  });

  it('names the changed top-level symbols with their line ranges at head', async () => {
    const { symbols } = await collectContext({ cwd: fixture.root });
    expect(symbols).toContainEqual({ file: 'src/session/store.ts', name: 'RedisSessionStore', kind: 'class', lines: [19, 40] });
    expect(symbols).toContainEqual({ file: 'src/middleware/auth.ts', name: 'requireSession', kind: 'function', lines: [6, 14] });
    // Unauthorized in auth.ts was not touched by the branch.
    expect(symbols.find((s) => s.name === 'Unauthorized')).toBeUndefined();
  });

  it('gives each commit its message, files and diff', async () => {
    const { commits } = await collectContext({ cwd: fixture.root });
    expect(commits.map((c) => c.subject)).toEqual([
      'Add Redis client wrapper and config',
      'Make SessionStore async and back it with Redis',
      'Await session lookups; drop the sticky cookie',
      'Test cross-pod reads, restarts and expiry; document REDIS_URL',
    ]);
    expect(commits[2]!.body).toContain('Breaking');
    expect(commits[2]!.files.map((f) => f.path)).toContain('src/session/sticky.ts');
    expect(commits[0]!.diff.text).toContain('+export interface RedisClient');
  });

  it('caps the diff and lists what was cut', async () => {
    const context = await collectContext({ cwd: fixture.root, maxDiffBytes: 3000 });
    expect(context.diff.truncated).toBe(true);
    expect(Buffer.byteLength(context.diff.text)).toBeLessThanOrEqual(3000);
    expect(context.diff.omitted.length).toBeGreaterThan(0);
    const kept = splitDiff(context.diff.text).map((c) => c.file);
    for (const cut of context.diff.omitted) expect(kept).not.toContain(cut.file);
    expect(kept.length + context.diff.omitted.length).toBe(context.files.length);
    expect(context.notes.join(' ')).toContain('were left out');
  });

  it('collects only new commits with --since', async () => {
    const context = await collectContext({ cwd: fixture.root, since: fixture.commits.callers });
    expect(context.commits.map((c) => c.sha)).toEqual([fixture.commits.tests]);
    expect(context.files.map((f) => f.path)).toEqual(['README.md', 'test/session.test.ts']);
    expect(context.range.commits).toHaveLength(4);
    expect(context.since).toBe(fixture.commits.callers);
  });

  it('writes context.json and keeps the cache out of git', async () => {
    const path = await writeContext(await collectContext({ cwd: fixture.root }));
    expect(path).toBe(join(fixture.root, '.walkthroughs/.cache/context.json'));
    expect(JSON.parse(readFileSync(path, 'utf8')).version).toBe(1);
    expect(readFileSync(join(fixture.root, '.walkthroughs/.gitignore'), 'utf8')).toContain('.cache/');
    expect(existsSync(path)).toBe(true);
  });

  it('explains a missing base branch', async () => {
    await expect(collectContext({ cwd: fixture.root, base: 'develop' })).rejects.toThrow(/Base "develop" was not found/);
  });
});

describe('helpers', () => {
  it('capDiff leaves a small diff alone', () => {
    const diff = 'diff --git a/x b/x\n--- a/x\n+++ b/x\n@@ -1 +1 @@\n-a\n+b\n';
    expect(capDiff(diff, 1000)).toEqual({ text: diff, bytes: Buffer.byteLength(diff), truncated: false, omitted: [] });
  });

  it('finds Python top-level symbols', () => {
    const symbols = topLevelSymbols('app.py', 'import os\n\ndef main():\n    pass\n\nclass App:\n    def run(self):\n        pass\n');
    expect(symbols.map((s) => [s.name, s.kind, s.lines])).toEqual([
      ['main', 'def', [3, 4]],
      ['App', 'class', [6, 8]],
    ]);
  });
});
