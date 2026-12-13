import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { PrioritiesFile, type Priority } from '@awt/schema';

export const WALKTHROUGH_DIR = '.walkthroughs';
export const CACHE_DIR = '.walkthroughs/.cache';
export const CONTEXT_FILE = '.walkthroughs/.cache/context.json';
export const PRIORITIES_FILE = '.walkthroughs/priorities.json';
export const WALKTHROUGH_SUFFIX = '.walkthrough.json';

export async function readJson(path: string): Promise<unknown> {
  const text = await readFile(path, 'utf8');
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new Error(`${path} is not valid JSON: ${(error as Error).message}`, { cause: error });
  }
}

/** Repo-wide default priorities from `.walkthroughs/priorities.json`. Empty if the file is absent. */
export async function loadDefaultPriorities(root: string): Promise<Priority[]> {
  const path = join(root, PRIORITIES_FILE);
  if (!existsSync(path)) return [];
  const parsed = PrioritiesFile.safeParse(await readJson(path));
  if (!parsed.success) {
    throw new Error(`${PRIORITIES_FILE} is invalid: ${parsed.error.issues.map((i) => i.message).join('; ')}`);
  }
  return parsed.data;
}

/** The walkthrough's own list wins; the repo-wide file is the fallback. */
export function effectivePriorities(own: Priority[], defaults: Priority[]): Priority[] {
  return own.length > 0 ? own : defaults;
}

export async function listWalkthroughs(root: string): Promise<string[]> {
  const dir = join(root, WALKTHROUGH_DIR);
  if (!existsSync(dir)) return [];
  const names = await readdir(dir);
  return names
    .filter((n) => n.endsWith(WALKTHROUGH_SUFFIX))
    .sort()
    .map((n) => join(dir, n));
}

/** Creates `.walkthroughs/` with a .gitignore that keeps the cache out of the repo. */
export async function ensureWalkthroughDir(root: string): Promise<void> {
  await mkdir(join(root, CACHE_DIR), { recursive: true });
  const ignore = join(root, WALKTHROUGH_DIR, '.gitignore');
  if (!existsSync(ignore)) await writeFile(ignore, '.cache/\n');
}
