import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { run } from '@awt/cli';
import { example, tempFixture } from '../../../test-support/fixture.ts';

let fixture: ReturnType<typeof tempFixture>;
beforeAll(() => {
  fixture = tempFixture({ withWalkthrough: true });
});
afterAll(() => fixture.cleanup());

async function awt(...argv: string[]) {
  const out: string[] = [];
  const err: string[] = [];
  const code = await run(argv, { cwd: fixture.root, out: (t) => out.push(t), err: (t) => err.push(t) });
  return { code, out: out.join('\n'), err: err.join('\n') };
}
const read = (path: string) => readFileSync(join(fixture.root, path), 'utf8');
const FILE = '.walkthroughs/redis-sessions.walkthrough.json';

describe('rosetta', () => {
  it('prints help', async () => {
    const result = await awt('--help');
    expect(result.code).toBe(0);
    for (const command of ['collect', 'validate', 'export', 'prompt', 'init', 'mcp']) expect(result.out).toContain(command);
  });

  it('rejects an unknown command', async () => {
    expect((await awt('frobnicate')).code).toBe(2);
  });

  it('collect writes the context file', async () => {
    const result = await awt('collect');
    expect(result.code).toBe(0);
    expect(result.out).toContain('4 commit(s), 11 changed file(s)');
    expect(JSON.parse(read('.walkthroughs/.cache/context.json')).range.head).toBe('feature/redis-sessions');
  });

  it('collect --worktree runs somewhere else', async () => {
    const out: string[] = [];
    const code = await run(['collect', '--stdout', '--worktree', fixture.root], { cwd: '/', out: (t) => out.push(t) });
    expect(code).toBe(0);
    expect(JSON.parse(out.join('')).range.headSha).toBe(fixture.head);
  });

  it('prompt prints the filled-in instructions', async () => {
    const result = await awt('prompt');
    expect(result.out).toContain('`feature/redis-sessions` at `9b3808b`');
    expect(result.out).toContain('**p99 latency**');
  });

  it('validate passes the example and exits 0', async () => {
    const result = await awt('validate');
    expect(result.code).toBe(0);
    expect(result.out).toContain('0 errors, 0 warnings');
  });

  it('validate exits 1 and explains each error', async () => {
    const broken = example();
    broken.cards[2].refs[0].lines = [18, 400];
    const tests = broken.cards.find((c) => c.id === 'tests');
    tests.fit.rating = 'unknown';
    tests.fit.missingInfo = [];
    writeFileSync(join(fixture.root, 'broken.walkthrough.json'), JSON.stringify(broken));
    const result = await awt('validate', 'broken.walkthrough.json');
    expect(result.code).toBe(1);
    expect(result.out).toContain('ref-lines');
    expect(result.out).toContain('cards[2].refs[0].lines');
    expect(result.out).toContain('fit-missing-info');
    expect(result.out).toContain('2 errors');

    const json = JSON.parse((await awt('validate', 'broken.walkthrough.json', '--json')).out);
    expect(json['broken.walkthrough.json'].ok).toBe(false);
  });

  it('export --markdown writes next to the walkthrough', async () => {
    const result = await awt('export', FILE, '--repo-url', 'https://github.com/acme/app/');
    expect(result.code).toBe(0);
    const markdown = read('.walkthroughs/redis-sessions.walkthrough.md');
    expect(markdown).toContain('# Move session storage to Redis');
    expect(markdown).toContain('https://github.com/acme/app/blob/e11d4c0/src/session/store.ts#L18-L40');
  });

  it('export --mermaid --out - prints the diagrams', async () => {
    const result = await awt('export', FILE, '--mermaid', '--out', '-');
    expect(result.out).toContain('flowchart LR');
    expect(result.out).toContain('sequenceDiagram');
  });

  it('export --html writes one self-contained page with the viewer and the data', async () => {
    const result = await awt('export', FILE, '--html', '--repo-url', 'https://github.com/acme/app');
    expect(result.code).toBe(0);
    const html = read('.walkthroughs/redis-sessions.walkthrough.html');
    expect(html).toContain('<awt-app>');
    expect(html).toContain('<title>Move session storage to Redis</title>');
    // Self-contained: no script, stylesheet or image is fetched from anywhere.
    expect(html).not.toMatch(/<script[^>]+src=|<link[^>]+href=/);
    const data = JSON.parse(/<script id="awt-data" type="application\/json">(.*?)<\/script>/s.exec(html)![1]!);
    expect(data.walkthrough.cards).toHaveLength(13);
    expect(data.repoUrl).toBe('https://github.com/acme/app');
    expect(data.repoRoot).toBe(fixture.root);
    expect(data.defaultPriorities).toHaveLength(3);
  });

  it('schema prints the JSON Schema', async () => {
    expect(JSON.parse((await awt('schema')).out).title).toBe('Architectural walkthrough');
  });
});

describe('rosetta init --agents', () => {
  it('writes every adapter from the one instructions file', async () => {
    writeFileSync(join(fixture.root, 'AGENTS.md'), '# Agents\n\nUse pnpm.\n');
    writeFileSync(join(fixture.root, '.mcp.json'), JSON.stringify({ mcpServers: { other: { command: 'x' } } }));
    const result = await awt('init', '--agents', 'all');
    expect(result.code).toBe(0);

    const agents = read('AGENTS.md');
    expect(agents).toContain('Use pnpm.');
    expect(agents).toContain('Do not ask the user to paste');
    expect(agents).toContain('rosetta collect');

    const skill = read('.agents/skills/rosetta-code/SKILL.md');
    expect(skill).toMatch(/^---\nname: rosetta-code\ndescription: /);
    expect(read('.claude/skills/rosetta-code/SKILL.md')).toBe(skill);
    expect(read('.cursor/rules/rosetta.mdc')).toContain('alwaysApply: false');
    expect(read('.cursor/skills/rosetta-code/SKILL.md')).toBe(skill);
    expect(read('.cursor/commands/rosetta.md')).toContain('Do not ask the user to paste a prompt');
    expect(read('.github/prompts/rosetta.prompt.md')).toContain('agent: agent');

    // The same instructions body in every adapter.
    const body = (text: string) => text.slice(text.indexOf('# Write an architectural walkthrough'));
    expect(body(read('.cursor/rules/rosetta.mdc'))).toBe(body(skill));
    expect(body(read('.github/prompts/rosetta.prompt.md'))).toBe(body(skill));
    expect(body(skill)).toContain('Line numbers come from the commit named in the ref');

    const mcp = JSON.parse(read('.mcp.json'));
    expect(mcp.mcpServers.other).toEqual({ command: 'x' });
    expect(mcp.mcpServers.rosetta).toEqual({ command: 'rosetta', args: ['mcp'] });
    expect(JSON.parse(read('.vscode/mcp.json')).servers.rosetta.args).toEqual(['mcp']);
  });

  it('is idempotent: running again does not duplicate the AGENTS.md section', async () => {
    await awt('init', '--agents', 'agents-md');
    await awt('init', '--agents', 'agents-md');
    expect(read('AGENTS.md').match(/rosetta:start/g)).toHaveLength(1);
  });

  it('keeps an existing priorities.json and rejects unknown adapters', async () => {
    const before = read('.walkthroughs/priorities.json');
    await awt('init');
    expect(read('.walkthroughs/priorities.json')).toBe(before);
    await expect(awt('init', '--agents', 'emacs')).rejects.toThrow(/Unknown adapter/);
    expect(existsSync(join(fixture.root, '.walkthroughs/.gitignore'))).toBe(true);
  });
});
