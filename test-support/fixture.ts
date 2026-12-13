import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { EXAMPLE_WALKTHROUGH, makeRedisSessions, type RedisSessionsFixture } from '../examples/make-fixtures.ts';

export type Json = Record<string, any>;

/** Builds the redis-sessions fixture repo in a temp dir. Call `cleanup()` when done. */
export function tempFixture(options: { withWalkthrough?: boolean } = {}): RedisSessionsFixture & { cleanup: () => void } {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'awt-fixture-')));
  const fixture = makeRedisSessions(root, options);
  return { ...fixture, cleanup: () => rmSync(root, { recursive: true, force: true }) };
}

/** A fresh, mutable copy of the example walkthrough. */
export function example(): Json {
  return JSON.parse(readFileSync(EXAMPLE_WALKTHROUGH, 'utf8')) as Json;
}

export function card(walkthrough: Json, id: string): Json {
  const found = (walkthrough.cards as Json[]).find((c) => c.id === id);
  if (!found) throw new Error(`no card ${id}`);
  return found;
}

export function gitIn(root: string, ...args: string[]): string {
  return execFileSync('git', args, {
    cwd: root,
    encoding: 'utf8',
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: 'Test',
      GIT_AUTHOR_EMAIL: 'test@example.com',
      GIT_COMMITTER_NAME: 'Test',
      GIT_COMMITTER_EMAIL: 'test@example.com',
      GIT_AUTHOR_DATE: '2026-02-01T00:00:00Z',
      GIT_COMMITTER_DATE: '2026-02-01T00:00:00Z',
    },
  }).trim();
}
