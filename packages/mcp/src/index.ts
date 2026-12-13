import { isAbsolute, join } from 'node:path';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { walkthroughJsonSchema } from '@awt/schema';
import {
  INSTRUCTIONS_VERSION,
  collectContext,
  formatIssues,
  genericInstructions,
  loadDefaultPriorities,
  originUrl,
  readJson,
  renderPrompt,
  repoRoot,
  validateWalkthrough,
  walkthroughToMarkdown,
  writeContext,
} from '@awt/core';
import { normalizeRepoUrl } from '@awt/schema';

export interface ServerOptions {
  /** Directory the tools resolve relative paths against. Defaults to the process cwd. */
  cwd?: string;
}

const text = (value: string, isError = false) => ({ content: [{ type: 'text' as const, text: value }], isError });

/** Builds the MCP server. Useful for agents that can't run shell commands. */
export function createServer(options: ServerOptions = {}): McpServer {
  const cwd = options.cwd ?? process.cwd();
  const resolve = (path: string) => (isAbsolute(path) ? path : join(cwd, path));
  const server = new McpServer({ name: 'architectural-walkthrough', version: INSTRUCTIONS_VERSION });

  const guard = async (run: () => Promise<string>) => {
    try {
      return text(await run());
    } catch (error) {
      return text((error as Error).message, true);
    }
  };

  server.registerTool(
    'collect_context',
    {
      description:
        'Collect the git context for a walkthrough: commits, changed files, symbols and diffs of the branch compared with its base. Writes .walkthroughs/.cache/context.json and returns it.',
      inputSchema: {
        base: z.string().optional().describe('Base branch. Default "main".'),
        head: z.string().optional().describe('Head ref. Default "HEAD".'),
        since: z.string().optional().describe('Only collect commits after this sha, to update an existing walkthrough.'),
        maxDiffBytes: z.number().int().positive().optional().describe('Size cap for the diff.'),
      },
    },
    (args) =>
      guard(async () => {
        const context = await collectContext({ cwd, ...args });
        await writeContext(context);
        return JSON.stringify(context, null, 2);
      }),
  );

  server.registerTool(
    'get_schema',
    { description: 'The JSON Schema of the walkthrough file.', inputSchema: {} },
    () => guard(async () => JSON.stringify(walkthroughJsonSchema(), null, 2)),
  );

  server.registerTool(
    'validate_walkthrough',
    {
      description:
        'Validate a walkthrough against the schema and the repo: commits, files and line ranges must be real, cards must be in problem order. Give a file path or the JSON itself. Fix every error and validate again.',
      inputSchema: {
        path: z.string().optional().describe('Path to the .walkthrough.json file.'),
        content: z.string().optional().describe('The walkthrough JSON as a string, instead of a path.'),
      },
    },
    ({ path, content }) =>
      guard(async () => {
        if (!path && !content) throw new Error('Give "path" or "content".');
        const raw = content ? (JSON.parse(content) as unknown) : await readJson(resolve(path!));
        const root = await repoRoot(cwd);
        const result = await validateWalkthrough(raw, { repoRoot: root, defaultPriorities: await loadDefaultPriorities(root) });
        return formatIssues(result, path ?? 'walkthrough');
      }),
  );

  server.registerTool(
    'export_markdown',
    {
      description: 'Export a walkthrough as Markdown with Mermaid diagrams, for a PR description.',
      inputSchema: { path: z.string().describe('Path to the .walkthrough.json file.') },
    },
    ({ path }) =>
      guard(async () => {
        const root = await repoRoot(cwd);
        const defaults = await loadDefaultPriorities(root);
        const result = await validateWalkthrough(await readJson(resolve(path)), { defaultPriorities: defaults });
        if (!result.walkthrough) throw new Error(formatIssues(result, path));
        const remote = await originUrl(root);
        return walkthroughToMarkdown(result.walkthrough, { repoUrl: remote ? normalizeRepoUrl(remote) : null, defaultPriorities: defaults });
      }),
  );

  server.registerPrompt(
    'generate_walkthrough',
    {
      title: 'Write an architectural walkthrough',
      description: 'Instructions for writing a walkthrough of the current branch.',
      argsSchema: { base: z.string().optional().describe('Base branch. Default "main".') },
    },
    async ({ base }) => {
      let prompt: string;
      try {
        const context = await collectContext({ cwd, ...(base ? { base } : {}), symbols: false });
        prompt = renderPrompt({
          repoRoot: context.repoRoot,
          ...context.range,
          commitCount: context.range.commits.length,
          priorities: context.priorities,
        });
      } catch {
        prompt = genericInstructions();
      }
      return { messages: [{ role: 'user' as const, content: { type: 'text' as const, text: prompt } }] };
    },
  );

  return server;
}

/** Starts the server on stdio: what `awt mcp` runs. */
export async function startStdioServer(options: ServerOptions = {}): Promise<void> {
  const server = createServer(options);
  await server.connect(new StdioServerTransport());
}
