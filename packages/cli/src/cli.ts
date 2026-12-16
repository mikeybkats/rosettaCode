import { readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { normalizeRepoUrl, walkthroughJsonSchema, type Walkthrough } from '@awt/schema';
import {
  ADAPTERS,
  ADAPTER_INFO,
  DEFAULT_MAX_DIFF_BYTES,
  WALKTHROUGH_SUFFIX,
  collectContext,
  formatIssues,
  initRepo,
  listWalkthroughs,
  loadDefaultPriorities,
  originUrl,
  parseAdapters,
  readJson,
  renderPrompt,
  repoRoot,
  validateWalkthrough,
  walkthroughToHtml,
  walkthroughToMarkdown,
  walkthroughToMermaid,
  writeContext,
} from '@awt/core';

const HELP = `rosetta: architectural walkthroughs of a branch, for any coding agent

Usage: rosetta <command> [options]

Commands:
  collect   Gather git context for the branch into .walkthroughs/.cache/context.json
            --base <branch>       base branch (default: main)
            --head <ref>          head ref (default: HEAD)
            --since <sha>         only commits after this sha, to update a walkthrough
            --max-diff-bytes <n>  size cap for the diff (default: ${DEFAULT_MAX_DIFF_BYTES})
            --no-symbols          skip the changed-symbols pass
            --stdout              print the context instead of writing the file
  prompt    Print the generation instructions, filled in for the current branch
            --base, --head        as for collect
            --out <path>          walkthrough path to tell the agent to write
  validate  Check walkthrough files against the schema and the repo
            [files...]            default: every .walkthroughs/*.walkthrough.json
            --json                print issues as JSON
            --no-git              schema and structure checks only
  export    Export a walkthrough
            <file>                the walkthrough (default: the only one in .walkthroughs/)
            --markdown            Markdown with Mermaid diagrams, for a PR description (default)
            --mermaid             only the Mermaid diagrams
            --html                one self-contained HTML file with the interactive viewer
            --out <path>          write here instead of the default path ("-" for stdout)
            --repo-url <url>      repo page URL for permalinks (default: from the origin remote)
  schema    Print the JSON Schema of the walkthrough file
  init      Create .walkthroughs/ and write agent adapters
            --agents <list>       comma-separated, or "all": ${ADAPTERS.join(', ')}
  mcp       Start the MCP server on stdio

Global options:
  --worktree <path>   run in this worktree instead of the current directory
  -h, --help          show this help
`;

interface Io {
  out: (text: string) => void;
  err: (text: string) => void;
  cwd: string;
  /** How `rosetta init --agents mcp` should launch the server. Defaults to `rosetta mcp`. */
  mcp?: { command: string; args: string[] };
}

async function pickWalkthrough(root: string, cwd: string, file: string | undefined): Promise<string> {
  if (file) return isAbsolute(file) ? file : resolve(cwd, file);
  const found = await listWalkthroughs(root);
  if (found.length === 1) return found[0]!;
  if (found.length === 0) throw new Error(`No *${WALKTHROUGH_SUFFIX} files in .walkthroughs/. Pass a file.`);
  throw new Error(`Several walkthroughs found; pass one:\n${found.map((f) => `  ${relative(cwd, f)}`).join('\n')}`);
}

async function loadValid(path: string, root: string): Promise<Walkthrough> {
  const result = await validateWalkthrough(await readJson(path), { defaultPriorities: await loadDefaultPriorities(root) });
  if (!result.walkthrough) throw new Error(`${path} does not match the schema:\n${formatIssues(result, path)}`);
  return result.walkthrough;
}

async function repoUrlFor(root: string, override: string | undefined): Promise<string | null> {
  if (override) return override.replace(/\/$/, '');
  const remote = await originUrl(root);
  return remote ? normalizeRepoUrl(remote) : null;
}

async function viewerHtmlTemplate(): Promise<string> {
  try {
    return await readFile(createRequire(import.meta.url).resolve('@awt/viewer/standalone.html'), 'utf8');
  } catch {
    return await readFile(join(dirname(fileURLToPath(import.meta.url)), 'standalone.html'), 'utf8');
  }
}

/** Runs the CLI and returns the exit code: 0 ok, 1 validation failed, 2 usage or runtime error. */
export async function run(argv: string[], io: Partial<Io> = {}): Promise<number> {
  const out = io.out ?? ((text: string) => process.stdout.write(text.endsWith('\n') ? text : text + '\n'));
  const err = io.err ?? ((text: string) => process.stderr.write(text.endsWith('\n') ? text : text + '\n'));

  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      help: { type: 'boolean', short: 'h' },
      worktree: { type: 'string' },
      base: { type: 'string' },
      head: { type: 'string' },
      since: { type: 'string' },
      'max-diff-bytes': { type: 'string' },
      'no-symbols': { type: 'boolean' },
      stdout: { type: 'boolean' },
      out: { type: 'string' },
      json: { type: 'boolean' },
      'no-git': { type: 'boolean' },
      markdown: { type: 'boolean' },
      mermaid: { type: 'boolean' },
      html: { type: 'boolean' },
      'repo-url': { type: 'string' },
      agents: { type: 'string' },
    },
  });
  const [command, ...rest] = positionals;
  if (values.help || !command || command === 'help') {
    out(HELP);
    return command || values.help ? 0 : 2;
  }
  const cwd = resolve(io.cwd ?? process.cwd(), values.worktree ?? '.');
  const range = { ...(values.base ? { base: values.base } : {}), ...(values.head ? { head: values.head } : {}) };

  switch (command) {
    case 'collect': {
      const max = values['max-diff-bytes'];
      if (max !== undefined && !(Number(max) > 0)) throw new Error('--max-diff-bytes must be a positive number.');
      const context = await collectContext({
        cwd,
        ...range,
        ...(values.since ? { since: values.since } : {}),
        ...(max ? { maxDiffBytes: Number(max) } : {}),
        symbols: !values['no-symbols'],
      });
      if (values.stdout) {
        out(JSON.stringify(context, null, 2));
        return 0;
      }
      const path = await writeContext(context);
      const { range: r } = context;
      out(`${r.head} @ ${r.headSha.slice(0, 7)} vs ${r.base} (merge-base ${r.baseSha.slice(0, 7)})`);
      out(`${context.commits.length} commit(s), ${context.files.length} changed file(s), ${context.symbols.length} changed symbol(s)`);
      for (const note of context.notes) out(`note: ${note}`);
      out(`wrote ${relative(cwd, path) || path}`);
      return 0;
    }

    case 'prompt': {
      const context = await collectContext({ cwd, ...range, symbols: false });
      out(
        renderPrompt({
          repoRoot: context.repoRoot,
          ...context.range,
          commitCount: context.range.commits.length,
          priorities: context.priorities,
          ...(values.out ? { outputPath: values.out } : {}),
        }),
      );
      return 0;
    }

    case 'validate': {
      const root = await repoRoot(cwd);
      const files = rest.length > 0 ? rest.map((f) => resolve(cwd, f)) : await listWalkthroughs(root);
      if (files.length === 0) throw new Error(`No *${WALKTHROUGH_SUFFIX} files in .walkthroughs/. Pass a file.`);
      const defaultPriorities = await loadDefaultPriorities(root);
      let failed = false;
      const all: Record<string, unknown> = {};
      for (const file of files) {
        const result = await validateWalkthrough(await readJson(file), {
          ...(values['no-git'] ? {} : { repoRoot: root }),
          defaultPriorities,
        });
        failed ||= !result.ok;
        const name = relative(cwd, file) || file;
        if (values.json) all[name] = { ok: result.ok, issues: result.issues };
        else out(formatIssues(result, name));
      }
      if (values.json) out(JSON.stringify(all, null, 2));
      return failed ? 1 : 0;
    }

    case 'export': {
      const root = await repoRoot(cwd);
      const file = await pickWalkthrough(root, cwd, rest[0]);
      const walkthrough = await loadValid(file, root);
      const repoUrl = await repoUrlFor(root, values['repo-url']);
      const defaultPriorities = await loadDefaultPriorities(root);
      const stem = file.endsWith(WALKTHROUGH_SUFFIX) ? file.slice(0, -WALKTHROUGH_SUFFIX.length) : file;

      let content: string;
      let target: string;
      if (values.html) {
        const template = await viewerHtmlTemplate();
        content = walkthroughToHtml(template, { walkthrough, repoUrl, repoRoot: root, defaultPriorities });
        target = `${stem}.walkthrough.html`;
      } else if (values.mermaid) {
        content = walkthroughToMermaid(walkthrough, repoUrl)
          .map((d) => `%% ${d.title}\n${d.source}\n`)
          .join('\n');
        target = `${stem}.walkthrough.mmd`;
      } else {
        content = walkthroughToMarkdown(walkthrough, { repoUrl, defaultPriorities });
        target = `${stem}.walkthrough.md`;
      }
      if (values.out === '-') {
        out(content);
        return 0;
      }
      if (values.out) target = resolve(cwd, values.out);
      await writeFile(target, content);
      err(`wrote ${relative(cwd, target) || target}`);
      return 0;
    }

    case 'schema':
      out(JSON.stringify(walkthroughJsonSchema(), null, 2));
      return 0;

    case 'init': {
      const root = await repoRoot(cwd);
      const adapters = values.agents ? parseAdapters(values.agents) : [];
      const written = await initRepo(root, adapters, io.mcp ? { mcp: io.mcp } : {});
      for (const path of written) out(`wrote ${path}`);
      if (adapters.length === 0) {
        out('\nNo agent adapters written. Pick some with --agents <list> (or --agents all):');
        for (const name of ADAPTERS) out(`  ${name.padEnd(10)} ${ADAPTER_INFO[name]}`);
      }
      out(`\nNext: edit ${join('.walkthroughs', 'priorities.json')}, then ask an agent for an architectural walkthrough of this branch.`);
      return 0;
    }

    case 'mcp': {
      const { startStdioServer } = await import('@awt/mcp');
      await startStdioServer({ cwd });
      return 0;
    }

    default:
      err(`Unknown command "${command}".\n`);
      err(HELP);
      return 2;
  }
}
