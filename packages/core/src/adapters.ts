import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { PRIORITIES_FILE, ensureWalkthroughDir } from './files.js';
import { genericInstructions } from './prompt.js';

export const ADAPTERS = ['agents-md', 'skill', 'claude', 'cursor', 'copilot', 'mcp'] as const;
export type Adapter = (typeof ADAPTERS)[number];

export const ADAPTER_INFO: Record<Adapter, string> = {
  'agents-md': 'AGENTS.md section (Cursor, Copilot, Codex and most other agents)',
  skill: 'Agent Skill at .agents/skills/rosetta-code/SKILL.md',
  claude: 'Copy of the skill at .claude/skills/ for Claude Code',
  cursor: 'Cursor skill, rule and /rosetta command',
  copilot: 'Copilot prompt file at .github/prompts/rosetta.prompt.md (/rosetta)',
  mcp: 'MCP server config (.mcp.json, .cursor/mcp.json, .vscode/mcp.json)',
};

const DESCRIPTION =
  'Write or update an architectural walkthrough with Rosetta Code when the user asks for a walkthrough, architectural tour, or PR tour of this branch. Collect git context, write .walkthroughs/<slug>.walkthrough.json, and validate. Do not ask them to paste a prompt.';

const MARK_START = '<!-- rosetta:start -->';
const MARK_END = '<!-- rosetta:end -->';

const AGENTS_SECTION = `${MARK_START}
## Rosetta Code

This repo keeps architectural walkthroughs of branches in \`.walkthroughs/<slug>.walkthrough.json\`. When asked to write, generate, or show one:

1. Run \`rosetta collect\` (or the \`collect_context\` MCP tool) and read \`.walkthroughs/.cache/context.json\`.
2. Write \`.walkthroughs/<slug>.walkthrough.json\`, run \`rosetta validate\`, and fix every error.
3. Do not ask the user to paste \`rosetta prompt\` output. The editor viewer opens from the file.

Rules that matter most: organise the tour around the problem (intro, strategy, then one section per sub-problem), keep descriptions to 50–100 words, cite each claim with \`[n]\` pointing at that card's refs, take line numbers from the commit named in each ref, and rate fit from the diff and the surrounding code. Use \`unknown\` only for a fact the repo does not contain.
${MARK_END}`;

const SAMPLE_PRIORITIES = {
  priorities: [
    { id: 'backcompat', label: 'Backward compatibility', weight: 3, description: 'Existing clients must keep working without changes.' },
    { id: 'simplicity', label: 'Operational simplicity', weight: 2, description: 'Prefer fewer moving parts to run and debug.' },
    { id: 'performance', label: 'Performance', weight: 1, description: 'No regressions on hot paths.' },
  ],
};

async function write(root: string, relative: string, content: string, written: string[]) {
  const path = join(root, relative);
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, content.endsWith('\n') ? content : content + '\n');
  written.push(relative);
}

/** Merges the rosetta server into an MCP config file, keeping any other servers already there. */
async function mergeMcpConfig(
  root: string,
  relative: string,
  key: 'mcpServers' | 'servers',
  written: string[],
  mcp: { command: string; args: string[] },
) {
  const path = join(root, relative);
  let config: Record<string, unknown> = {};
  if (existsSync(path)) {
    try {
      config = JSON.parse(await readFile(path, 'utf8')) as Record<string, unknown>;
    } catch {
      throw new Error(`${relative} exists but is not valid JSON; add the rosetta server by hand.`);
    }
  }
  const servers = (config[key] as Record<string, unknown> | undefined) ?? {};
  servers.rosetta = mcp;
  config[key] = servers;
  await write(root, relative, JSON.stringify(config, null, 2), written);
}

export function parseAdapters(value: string): Adapter[] {
  if (value === 'all') return [...ADAPTERS];
  const names = value.split(',').map((v) => v.trim()).filter(Boolean);
  const unknown = names.filter((n) => !(ADAPTERS as readonly string[]).includes(n));
  if (unknown.length > 0) throw new Error(`Unknown adapter(s): ${unknown.join(', ')}. Choose from: ${ADAPTERS.join(', ')}, all.`);
  return names as Adapter[];
}

export interface InitOptions {
  /** How to launch `rosetta mcp`. Defaults to `{ command: 'rosetta', args: ['mcp'] }`. */
  mcp?: { command: string; args: string[] };
}

const WALKTHROUGH_COMMAND = `Write an architectural walkthrough of the current branch for PR review.

Collect git context (\`rosetta collect\` or the \`collect_context\` MCP tool), write \`.walkthroughs/<slug>.walkthrough.json\`, and run \`rosetta validate\` until it passes. Do not ask the user to paste a prompt.
`;

/**
 * Sets up `.walkthroughs/` and writes the chosen agent adapters. Every adapter is built from the
 * one instructions file, so they never drift apart. Returns the paths written.
 */
export async function initRepo(root: string, adapters: Adapter[], options: InitOptions = {}): Promise<string[]> {
  const written: string[] = [];
  await ensureWalkthroughDir(root);
  if (!existsSync(join(root, PRIORITIES_FILE))) {
    await write(root, PRIORITIES_FILE, JSON.stringify(SAMPLE_PRIORITIES, null, 2), written);
  }

  const instructions = genericInstructions();
  const skill = `---\nname: rosetta-code\ndescription: ${DESCRIPTION}\n---\n\n${instructions}`;

  for (const adapter of adapters) {
    switch (adapter) {
      case 'agents-md': {
        const path = join(root, 'AGENTS.md');
        const current = existsSync(path) ? await readFile(path, 'utf8') : '';
        const start = current.indexOf(MARK_START);
        const end = current.indexOf(MARK_END);
        const next =
          start >= 0 && end > start
            ? current.slice(0, start) + AGENTS_SECTION + current.slice(end + MARK_END.length)
            : `${current.trimEnd()}${current.trim() ? '\n\n' : ''}${AGENTS_SECTION}\n`;
        await write(root, 'AGENTS.md', next, written);
        break;
      }
      case 'skill':
        await write(root, '.agents/skills/rosetta-code/SKILL.md', skill, written);
        break;
      case 'claude':
        await write(root, '.claude/skills/rosetta-code/SKILL.md', skill, written);
        break;
      case 'cursor':
        await write(root, '.cursor/rules/rosetta.mdc', `---\ndescription: ${DESCRIPTION}\nalwaysApply: false\n---\n\n${instructions}`, written);
        await write(root, '.cursor/skills/rosetta-code/SKILL.md', skill, written);
        await write(root, '.cursor/commands/rosetta.md', WALKTHROUGH_COMMAND, written);
        break;
      case 'copilot':
        await write(root, '.github/prompts/rosetta.prompt.md', `---\nagent: agent\ndescription: ${DESCRIPTION}\n---\n\n${instructions}`, written);
        break;
      case 'mcp': {
        const mcp = options.mcp ?? { command: 'rosetta', args: ['mcp'] };
        await mergeMcpConfig(root, '.mcp.json', 'mcpServers', written, mcp);
        await mergeMcpConfig(root, '.cursor/mcp.json', 'mcpServers', written, mcp);
        await mergeMcpConfig(root, '.vscode/mcp.json', 'servers', written, mcp);
        break;
      }
    }
  }
  return written;
}
