import type { Priority, Walkthrough } from './schema.js';

/** Everything the viewer needs to render one walkthrough. */
export interface ViewerData {
  walkthrough: Walkthrough;
  /** https URL of the repo page, for permalinks outside the editor. */
  repoUrl?: string | null;
  /** Absolute path of the repo, for vscode:// and cursor:// deep links. */
  repoRoot?: string | null;
  /** Priorities from `.walkthroughs/priorities.json`, used when the walkthrough defines none. */
  defaultPriorities?: Priority[];
  /** True when the branch has moved past `range.headSha`. */
  stale?: boolean;
}

/** Messages the viewer sends to its host (the VS Code extension). */
export type ViewerMessage =
  | { type: 'ready' }
  | { type: 'openRef'; file: string; lines?: [number, number]; commit: string; removed?: boolean }
  | { type: 'openCommitDiff'; file: string; commit: string; lines?: [number, number] }
  | { type: 'openCommit'; commit: string }
  | { type: 'openRangeDiff'; file: string };

/** Messages the host sends to the viewer. */
export type HostMessage = { type: 'load'; data: ViewerData } | { type: 'error'; message: string };
