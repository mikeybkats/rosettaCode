import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createServer } from '@awt/mcp';
import { example, tempFixture } from '../../../test-support/fixture.ts';

let fixture: ReturnType<typeof tempFixture>;
let client: Client;

beforeAll(async () => {
  fixture = tempFixture({ withWalkthrough: true });
  const server = createServer({ cwd: fixture.root });
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  client = new Client({ name: 'test', version: '0.0.0' });
  await Promise.all([server.connect(serverSide), client.connect(clientSide)]);
});
afterAll(async () => {
  await client.close();
  fixture.cleanup();
});

async function call(name: string, args: Record<string, unknown> = {}) {
  const result = (await client.callTool({ name, arguments: args })) as { content: { text: string }[]; isError?: boolean };
  return { text: result.content[0]!.text, isError: result.isError === true };
}
const FILE = '.walkthroughs/redis-sessions.walkthrough.json';

describe('MCP server', () => {
  it('lists the four tools and the prompt', async () => {
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual(['collect_context', 'export_markdown', 'get_schema', 'validate_walkthrough']);
    const { prompts } = await client.listPrompts();
    expect(prompts.map((p) => p.name)).toEqual(['generate_walkthrough']);
  });

  it('collect_context returns the git context', async () => {
    const context = JSON.parse((await call('collect_context')).text);
    expect(context.range.headSha).toBe(fixture.head);
    expect(context.commits).toHaveLength(4);
  });

  it('get_schema returns the JSON Schema', async () => {
    expect(JSON.parse((await call('get_schema')).text).title).toBe('Architectural walkthrough');
  });

  it('validate_walkthrough checks a file by path', async () => {
    expect((await call('validate_walkthrough', { path: FILE })).text).toContain('0 errors, 0 warnings');
  });

  it('validate_walkthrough checks inline content against the repo', async () => {
    const broken = example();
    broken.cards[2].refs[0].file = 'src/nope.ts';
    const result = await call('validate_walkthrough', { content: JSON.stringify(broken) });
    expect(result.text).toContain('ref-file-missing');
    expect(result.text).toContain('file-card');
    expect(result.text).toContain('2 errors');
  });

  it('export_markdown returns Markdown with Mermaid', async () => {
    const { text } = await call('export_markdown', { path: FILE });
    expect(text).toContain('# Move session storage to Redis');
    expect(text).toContain('```mermaid');
  });

  it('reports failures as tool errors', async () => {
    const result = await call('validate_walkthrough', { path: 'missing.json' });
    expect(result.isError).toBe(true);
  });

  it('serves the instructions as a prompt, filled in for the branch', async () => {
    const prompt = await client.getPrompt({ name: 'generate_walkthrough', arguments: {} });
    const content = prompt.messages[0]!.content as { text: string };
    expect(content.text).toContain('# Write an architectural walkthrough');
    expect(content.text).toContain('`feature/redis-sessions` at `9b3808b`');
  });
});
