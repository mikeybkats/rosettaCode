import { execFile } from 'node:child_process';

export class GitError extends Error {
  constructor(
    message: string,
    readonly args: string[],
    readonly stderr: string,
  ) {
    super(message);
    this.name = 'GitError';
  }
}

export const EMPTY_TREE = '4b825dc642cb6eb9a060e54bf8d69288fbee4904';

/** Runs git and returns stdout. Rejects with GitError on a non-zero exit. */
export function git(cwd: string, args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(
      'git',
      args,
      { cwd, maxBuffer: 512 * 1024 * 1024, env: { ...process.env, GIT_OPTIONAL_LOCKS: '0', LC_ALL: 'C' } },
      (error, stdout, stderr) => {
        if (error) reject(new GitError(`git ${args.join(' ')} failed: ${stderr.trim() || error.message}`, args, stderr));
        else resolve(stdout);
      },
    );
  });
}

export async function tryGit(cwd: string, args: string[]): Promise<string | null> {
  try {
    return await git(cwd, args);
  } catch {
    return null;
  }
}

export async function repoRoot(cwd: string): Promise<string> {
  return (await git(cwd, ['rev-parse', '--show-toplevel'])).trim();
}

/** Full sha of a commit-ish, or null if it doesn't name a commit. */
export async function resolveCommit(cwd: string, rev: string): Promise<string | null> {
  const out = await tryGit(cwd, ['rev-parse', '--verify', '--quiet', `${rev}^{commit}`]);
  return out ? out.trim() : null;
}

/** File contents at a commit, or null if the file doesn't exist there. */
export function fileAtCommit(cwd: string, rev: string, file: string): Promise<string | null> {
  return tryGit(cwd, ['show', `${rev}:${file}`]);
}

/** The commit's first parent, or the empty tree for a root commit. */
export async function parentOf(cwd: string, sha: string): Promise<string> {
  return (await resolveCommit(cwd, `${sha}^`)) ?? EMPTY_TREE;
}

export function countLines(content: string): number {
  if (content.length === 0) return 0;
  const lines = content.split('\n').length;
  return content.endsWith('\n') ? lines - 1 : lines;
}

export interface ChangedFile {
  path: string;
  oldPath?: string;
  status: 'added' | 'modified' | 'removed' | 'renamed';
  additions: number;
  deletions: number;
  binary: boolean;
}

const STATUS: Record<string, ChangedFile['status']> = { A: 'added', D: 'removed', R: 'renamed', C: 'added' };

/** Files changed between two trees, with rename detection and line stats. */
export async function changedFiles(cwd: string, from: string, to: string): Promise<ChangedFile[]> {
  const [statusOut, numOut] = await Promise.all([
    git(cwd, ['diff', '--name-status', '-z', '-M', from, to]),
    git(cwd, ['diff', '--numstat', '-z', '-M', from, to]),
  ]);

  const stats = new Map<string, { additions: number; deletions: number; binary: boolean }>();
  const num = numOut.split('\0');
  for (let i = 0; i < num.length; i++) {
    const entry = num[i];
    if (!entry) continue;
    const [add = '', del = '', path = ''] = entry.split('\t');
    const binary = add === '-';
    const stat = { additions: binary ? 0 : Number(add), deletions: binary ? 0 : Number(del), binary };
    if (path === '') {
      // rename: "adds\tdels\t" NUL old NUL new
      stats.set(num[i + 2] ?? '', stat);
      i += 2;
    } else {
      stats.set(path, stat);
    }
  }

  const files: ChangedFile[] = [];
  const parts = statusOut.split('\0');
  for (let i = 0; i < parts.length; i++) {
    const code = parts[i];
    if (!code) continue;
    const letter = code[0] ?? 'M';
    let oldPath: string | undefined;
    let path: string;
    if (letter === 'R' || letter === 'C') {
      oldPath = parts[i + 1];
      path = parts[i + 2] ?? '';
      i += 2;
    } else {
      path = parts[i + 1] ?? '';
      i += 1;
    }
    const stat = stats.get(path) ?? { additions: 0, deletions: 0, binary: false };
    files.push({ path, ...(oldPath && letter === 'R' ? { oldPath } : {}), status: STATUS[letter] ?? 'modified', ...stat });
  }
  return files.sort((a, b) => a.path.localeCompare(b.path));
}

export async function originUrl(cwd: string): Promise<string | null> {
  const out = await tryGit(cwd, ['remote', 'get-url', 'origin']);
  return out ? out.trim() : null;
}
