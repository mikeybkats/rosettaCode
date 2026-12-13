import type { Event, Uri } from 'vscode';

/** The parts of the built-in Git extension's API (vscode.git, version 1) that this extension uses. */
export interface GitExtension {
  getAPI(version: 1): GitApi;
}

export interface GitApi {
  readonly repositories: Repository[];
  readonly onDidOpenRepository: Event<Repository>;
  getRepository(uri: Uri): Repository | null;
  /** A read-only `git:` URI for a file as it was at a ref. */
  toGitUri(uri: Uri, ref: string): Uri;
}

export interface Repository {
  readonly rootUri: Uri;
  readonly state: {
    readonly HEAD: { readonly name?: string; readonly commit?: string } | undefined;
    readonly remotes: { readonly name: string; readonly fetchUrl?: string }[];
    readonly onDidChange: Event<void>;
  };
  /** Contents of a file at a ref. `path` is absolute. */
  show(ref: string, path: string): Promise<string>;
  diffBetween(ref1: string, ref2: string): Promise<Change[]>;
}

export interface Change {
  readonly uri: Uri;
  readonly originalUri: Uri;
  readonly renameUri: Uri | undefined;
  readonly status: number;
}
