import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Priority } from '@awt/schema';
import { changedFiles, fileAtCommit, git, parentOf, repoRoot, resolveCommit, type ChangedFile } from './git.js';
import { CONTEXT_FILE, ensureWalkthroughDir, loadDefaultPriorities } from './files.js';
import { changedLineRanges, languageOf, symbolsTouching, topLevelSymbols, type SymbolInfo } from './symbols.js';

export const DEFAULT_MAX_DIFF_BYTES = 200_000;

export interface CollectOptions {
  /** Directory inside the worktree to collect from. */
  cwd: string;
  base?: string;
  head?: string;
  /** Only collect commits after this sha (for updating an existing walkthrough). */
  since?: string;
  maxDiffBytes?: number;
  symbols?: boolean;
}

export interface CappedDiff {
  text: string;
  bytes: number;
  truncated: boolean;
  /** Files whose diff was cut to stay under the size cap. Read them with git if needed. */
  omitted: { file: string; bytes: number }[];
}

export interface ContextCommit {
  sha: string;
  shortSha: string;
  author: string;
  email: string;
  date: string;
  subject: string;
  body: string;
  files: ChangedFile[];
  diff: CappedDiff;
}

export interface WalkthroughContext {
  version: 1;
  collectedAt: string;
  repoRoot: string;
  range: { base: string; baseSha: string; head: string; headSha: string; commits: string[] };
  /** Set when collected with --since: commits and diff cover only what is new after this sha. */
  since?: string;
  commits: ContextCommit[];
  files: (ChangedFile & { language: string })[];
  symbols: SymbolInfo[];
  diff: CappedDiff;
  priorities: Priority[];
  notes: string[];
}

async function resolveBase(cwd: string, base: string): Promise<{ name: string; sha: string }> {
  const candidates = [base, `origin/${base}`, ...(base === 'main' ? ['master', 'origin/master'] : [])];
  for (const name of candidates) {
    const sha = await resolveCommit(cwd, name);
    if (sha) return { name, sha };
  }
  throw new Error(`Base "${base}" was not found (tried ${candidates.join(', ')}). Pass --base <branch>.`);
}

/** Splits a multi-file diff into per-file chunks. */
export function splitDiff(diff: string): { file: string; text: string }[] {
  const chunks = diff.split(/^(?=diff --git )/m).filter((c) => c.startsWith('diff --git '));
  return chunks.map((text) => {
    const header = text.slice(0, text.indexOf('\n'));
    const plus = /^\+\+\+ b\/(.+)$/m.exec(text)?.[1];
    const minus = /^--- a\/(.+)$/m.exec(text)?.[1];
    const fromHeader = / b\/(.+)$/.exec(header)?.[1];
    return { file: plus ?? minus ?? fromHeader ?? header, text };
  });
}

/** Keeps whole file diffs, in order, until the cap is reached. Lists what was left out. */
export function capDiff(diff: string, maxBytes: number): CappedDiff {
  const total = Buffer.byteLength(diff);
  if (total <= maxBytes) return { text: diff, bytes: total, truncated: false, omitted: [] };
  const kept: string[] = [];
  const omitted: CappedDiff['omitted'] = [];
  let used = 0;
  for (const chunk of splitDiff(diff)) {
    const bytes = Buffer.byteLength(chunk.text);
    if (used + bytes <= maxBytes) {
      kept.push(chunk.text);
      used += bytes;
    } else {
      omitted.push({ file: chunk.file, bytes });
    }
  }
  return { text: kept.join(''), bytes: total, truncated: true, omitted };
}

/** Deterministic git context for an agent to write a walkthrough from. No LLM involved. */
export async function collectContext(options: CollectOptions): Promise<WalkthroughContext> {
  const root = await repoRoot(options.cwd);
  const maxDiffBytes = options.maxDiffBytes ?? DEFAULT_MAX_DIFF_BYTES;
  const headRef = options.head ?? 'HEAD';

  const headSha = await resolveCommit(root, headRef);
  if (!headSha) throw new Error(`Head "${headRef}" does not name a commit.`);
  const branch = (await git(root, ['rev-parse', '--abbrev-ref', headRef])).trim();
  const base = await resolveBase(root, options.base ?? 'main');
  const baseSha = (await git(root, ['merge-base', base.sha, headSha])).trim();

  const notes: string[] = [];
  let from = baseSha;
  if (options.since) {
    const since = await resolveCommit(root, options.since);
    if (!since) throw new Error(`--since "${options.since}" does not name a commit.`);
    from = since;
    notes.push(`Collected with --since ${since.slice(0, 7)}: "commits", "files", "symbols" and "diff" cover only changes after that commit. "range" still spans the whole branch.`);
  }
  if (branch === 'HEAD') notes.push('HEAD is detached, so range.head is "HEAD". Set it to the branch name in the walkthrough.');

  const allShas = (await git(root, ['rev-list', '--reverse', `${baseSha}..${headSha}`])).split('\n').filter(Boolean);
  const log = await git(root, ['log', '--reverse', '--format=%H%x1f%an%x1f%ae%x1f%aI%x1f%s%x1f%b%x1e', `${from}..${headSha}`]);
  const entries = log.split('\x1e').map((e) => e.replace(/^\n/, '')).filter((e) => e.trim());
  const perCommitCap = Math.max(2_000, Math.floor(maxDiffBytes / Math.max(1, entries.length)));

  const commits: ContextCommit[] = [];
  for (const entry of entries) {
    const [sha = '', author = '', email = '', date = '', subject = '', body = ''] = entry.split('\x1f');
    const parent = await parentOf(root, sha);
    const [files, diff] = await Promise.all([changedFiles(root, parent, sha), git(root, ['diff', '-M', parent, sha])]);
    commits.push({ sha, shortSha: sha.slice(0, 7), author, email, date, subject, body: body.trim(), files, diff: capDiff(diff, perCommitCap) });
  }

  const files = (await changedFiles(root, from, headSha)).map((f) => ({ ...f, language: languageOf(f.path) }));
  const fullDiff = await git(root, ['diff', '-M', from, headSha]);
  const diff = capDiff(fullDiff, maxDiffBytes);
  if (diff.truncated) {
    notes.push(`The diff is ${diff.bytes} bytes, over the ${maxDiffBytes}-byte cap. ${diff.omitted.length} file diff(s) were left out (see diff.omitted); read them with "git diff ${from.slice(0, 7)} ${headSha.slice(0, 7)} -- <file>".`);
  }
  if (commits.some((c) => c.diff.truncated)) notes.push('Some per-commit diffs were cut to fit the size cap (see commits[].diff.omitted).');

  const symbols: SymbolInfo[] = [];
  if (options.symbols !== false) {
    const zeroContext = splitDiff(await git(root, ['diff', '-M', '-U0', from, headSha]));
    const hunks = new Map(zeroContext.map((c) => [c.file, changedLineRanges(c.text)]));
    for (const file of files) {
      if (file.status === 'removed' || file.binary) continue;
      const content = await fileAtCommit(root, headSha, file.path);
      if (content === null) continue;
      const all = topLevelSymbols(file.path, content);
      symbols.push(...(file.status === 'added' ? all : symbolsTouching(all, hunks.get(file.path) ?? [])));
    }
  }

  return {
    version: 1,
    collectedAt: new Date().toISOString(),
    repoRoot: root,
    range: { base: base.name, baseSha, head: branch, headSha, commits: allShas },
    ...(options.since ? { since: from } : {}),
    commits,
    files,
    symbols,
    diff,
    priorities: await loadDefaultPriorities(root),
    notes,
  };
}

/** Writes the context to `.walkthroughs/.cache/context.json` and returns its path. */
export async function writeContext(context: WalkthroughContext): Promise<string> {
  await ensureWalkthroughDir(context.repoRoot);
  const path = join(context.repoRoot, CONTEXT_FILE);
  await writeFile(path, JSON.stringify(context, null, 2) + '\n');
  return path;
}
