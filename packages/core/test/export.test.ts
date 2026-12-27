// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import mermaid from 'mermaid';
import { beforeAll, describe, expect, it } from 'vitest';
import { Walkthrough } from '@awt/schema';
import {
  DATA_PLACEHOLDER,
  GENERATE_MD,
  INSTRUCTIONS_VERSION,
  genericInstructions,
  renderPrompt,
  walkthroughToHtml,
  walkthroughToMarkdown,
  walkthroughToMermaid,
} from '@awt/core';
import { example } from '../../../test-support/fixture.ts';

const REPO = 'https://github.com/acme/session-service';
const walkthrough = Walkthrough.parse(example());

beforeAll(() => {
  mermaid.initialize({ startOnLoad: false });
});

describe('Mermaid export', () => {
  const diagrams = walkthroughToMermaid(walkthrough, REPO);

  it('picks the diagram type from the kind', () => {
    expect(diagrams.map((d) => d.source.split('\n')[0])).toEqual(['flowchart LR', 'classDiagram', 'sequenceDiagram']);
  });

  it.each(diagrams.map((d) => [d.id, d.source] as const))('%s parses with mermaid.parse()', async (_id, source) => {
    await expect(mermaid.parse(source)).resolves.toBeTruthy();
  });

  it('also parses without a repo URL (no click links)', async () => {
    for (const diagram of walkthroughToMermaid(walkthrough, null)) {
      expect(diagram.source).not.toContain('click ');
      await expect(mermaid.parse(diagram.source)).resolves.toBeTruthy();
    }
  });

  it('links nodes to permalinks at the head commit, and removed nodes at the base', () => {
    const flow = diagrams[0]!.source;
    expect(flow).toContain(`click n_redis_store href "${REPO}/blob/${walkthrough.range.headSha}/src/session/store.ts#L18-L40"`);
    expect(flow).toContain(`click n_sticky href "${REPO}/blob/${walkthrough.range.baseSha}/src/session/sticky.ts"`);
  });

  it('survives awkward labels', async () => {
    const tricky = Walkthrough.parse(example());
    tricky.diagrams[0]!.nodes[1]!.label = 'say "hi" [now]; end';
    tricky.diagrams[0]!.nodes[2]!.id = 'end';
    tricky.diagrams[0]!.edges = [];
    tricky.cards.forEach((c) => delete c.diagram);
    await expect(mermaid.parse(walkthroughToMermaid(tricky, REPO)[0]!.source)).resolves.toBeTruthy();
  });
});

describe('Markdown export', () => {
  const markdown = walkthroughToMarkdown(walkthrough, { repoUrl: REPO });

  it('opens with the intro, before any code', () => {
    const intro = markdown.indexOf('## Sessions now survive restarts and work on any pod');
    const contents = markdown.indexOf('## Contents');
    expect(intro).toBeGreaterThan(0);
    expect(intro).toBeLessThan(contents);
    expect(markdown.slice(intro, contents)).not.toMatch(/blob\/|\.ts/);
    expect(markdown.slice(intro, contents)).not.toContain('**Review focus**');
    expect(markdown.slice(intro, contents)).toContain('11 files changed.');
  });

  it('has a table of contents grouped by section, in reading order', () => {
    const toc = markdown.slice(markdown.indexOf('## Contents'), markdown.indexOf('## Priorities'));
    const order = ['**Overview**', '**Sessions are lost on restart**', "**Sessions don't work across pods**", '**Cross-cutting effects**', '**Verification**'];
    const positions = order.map((heading) => toc.indexOf(heading));
    expect(positions.every((p) => p >= 0)).toBe(true);
    expect([...positions].sort((a, b) => a - b)).toEqual(positions);
    expect(toc).toContain('(#card-redis-store)');
  });

  it("renders each card's fields", () => {
    expect(markdown).toContain('<a id="card-async-callers"></a>');
    expect(markdown).toContain('| Pro | Con |');
    expect(markdown).toContain('**Systemic effect.**');
    expect(markdown).toContain('`requireSession`: returns Promise<Session> instead of Session **(breaking)**');
    expect(markdown).toContain('| Backward compatibility | 🔴 poor |');
    expect(markdown).toContain('<sup>[[1]](https://github.com/acme/session-service/blob/e11d4c0/src/session/store.ts#L9-L14)</sup>');
    expect(markdown).not.toContain('**Missing information:**');
  });

  it('links refs to permalinks at the commit they name', () => {
    expect(markdown).toContain(`(${REPO}/blob/e11d4c0/src/session/store.ts#L18-L40)`);
    // A removed file links to the commit that removed it.
    expect(markdown).toContain(`(${REPO}/commit/f34b9d8)`);
  });

  it('includes every diagram as a mermaid block', () => {
    expect(markdown.match(/```mermaid/g)).toHaveLength(3);
  });

  it('falls back to plain refs without a repo URL', () => {
    const plain = walkthroughToMarkdown(walkthrough);
    expect(plain).toContain('`src/session/store.ts:18-40` @ `e11d4c0`');
    expect(plain).not.toContain('https://github.com');
  });
});

describe('HTML export', () => {
  it('injects the data safely into the template', () => {
    const template = `<html><head><title>x</title></head><body>${DATA_PLACEHOLDER}</body></html>`;
    const tricky = Walkthrough.parse(example());
    tricky.title = 'A </script><script>alert(1)</script> title';
    const html = walkthroughToHtml(template, { walkthrough: tricky, repoUrl: REPO });
    expect(html).not.toContain('</script><script>alert(1)');
    const json = /<script id="awt-data" type="application\/json">(.*?)<\/script>/s.exec(html)![1]!;
    expect(JSON.parse(json).walkthrough.title).toBe(tricky.title);
    expect(html).toContain('<title>A &lt;/script>');
  });

  it('refuses a template without the placeholder', () => {
    expect(() => walkthroughToHtml('<html></html>', { walkthrough })).toThrow(/placeholder/);
  });
});

describe('instructions', () => {
  it('embeds generate.md unchanged (single source of truth)', () => {
    const source = readFileSync(join(process.cwd(), 'packages/core/instructions/generate.md'), 'utf8');
    expect(GENERATE_MD).toBe(source);
    expect(INSTRUCTIONS_VERSION).toBe('0.1.10');
  });

  it('fills in the range for rosetta prompt', () => {
    const prompt = renderPrompt({
      repoRoot: '/repo',
      base: 'main',
      baseSha: walkthrough.range.baseSha,
      head: 'feature/redis-sessions',
      headSha: walkthrough.range.headSha,
      commitCount: 4,
      priorities: walkthrough.priorities,
    });
    expect(prompt).toContain('`feature/redis-sessions` at `9b3808b`');
    expect(prompt).toContain('.walkthroughs/feature-redis-sessions.walkthrough.json');
    expect(prompt).toContain('`backcompat` — **Backward compatibility** (weight 3)');
    expect(prompt).not.toMatch(/\{\{\w+\}\}|range:start/);
    expect(prompt).toContain('Line numbers come from the commit named in the ref, not from the working tree.');
  });

  it('tells the agent what to do when there are no priorities', () => {
    const prompt = renderPrompt({ repoRoot: '/r', base: 'main', baseSha: 'a'.repeat(40), head: 'x', headSha: 'b'.repeat(40), commitCount: 1, priorities: [] });
    expect(prompt).toContain('No priorities defined');
  });

  it('has a generic form with no placeholders for the adapters', () => {
    const generic = genericInstructions();
    expect(generic).not.toMatch(/\{\{\w+\}\}|range:(start|end)/);
    expect(generic).toContain('Do not wait for a pasted prompt');
    expect(generic).toContain('rosetta collect');
  });
});
