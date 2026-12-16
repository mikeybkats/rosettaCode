import { commitUrl, editorDeepLink, permalink, type HostMessage, type ViewerData, type ViewerMessage } from '@awt/schema';

/** An action the viewer asks its host to do. `ready` is internal to the VS Code bridge. */
export type HostAction = Exclude<ViewerMessage, { type: 'ready' }>;

/**
 * Where the viewer is running. Inside VS Code / Cursor, actions are messages to the extension,
 * which opens files and diffs. In a plain browser they become links: repo permalinks when the repo
 * URL is known, otherwise editor deep links.
 */
export interface Host {
  readonly kind: 'vscode' | 'browser';
  /** False when the action can't do anything here, so the UI can hide it. */
  can(action: HostAction['type']): boolean;
  run(action: HostAction): void;
  /** Extra `vscode://` / `cursor://` links for a file, shown next to refs in the browser. */
  editorLinks(file: string, line?: number): { label: string; href: string }[];
  getState<T>(): T | undefined;
  setState(state: unknown): void;
  /** Starts listening for data. Calls back whenever the host has a walkthrough to show. */
  connect(onData: (data: ViewerData) => void, onError: (message: string) => void): void;
}

interface VsCodeApi {
  postMessage(message: ViewerMessage): void;
  getState(): unknown;
  setState(state: unknown): void;
}
declare function acquireVsCodeApi(): VsCodeApi;

function vscodeHost(api: VsCodeApi): Host {
  return {
    kind: 'vscode',
    can: () => true,
    run: (action) => api.postMessage(action),
    editorLinks: () => [],
    getState: <T>() => api.getState() as T | undefined,
    setState: (state) => api.setState(state),
    connect(onData, onError) {
      window.addEventListener('message', (event: MessageEvent<HostMessage>) => {
        if (event.data?.type === 'load') onData(event.data.data);
        else if (event.data?.type === 'error') onError(event.data.message);
      });
      api.postMessage({ type: 'ready' });
    },
  };
}

function browserHost(): Host {
  let data: ViewerData | null = null;
  const storageKey = `awt:${location.pathname}`;

  const urlFor = (action: HostAction): string | null => {
    const repoUrl = data?.repoUrl;
    const range = data?.walkthrough.range;
    switch (action.type) {
      case 'openRef':
        if (repoUrl) {
          // A removed file doesn't exist at the commit that removed it; show the commit instead.
          return action.removed ? commitUrl(repoUrl, action.commit) : permalink(repoUrl, action.commit, action.file, action.lines);
        }
        return data?.repoRoot ? editorDeepLink('vscode', `${data.repoRoot}/${action.file}`, action.lines?.[0]) : null;
      case 'openCommitDiff':
      case 'openCommit':
        return repoUrl ? commitUrl(repoUrl, action.commit) : null;
      case 'openRangeDiff':
        return repoUrl && range ? `${repoUrl}/compare/${range.baseSha}...${range.headSha}` : null;
    }
  };

  return {
    kind: 'browser',
    can(type) {
      if (type === 'openRef') return Boolean(data?.repoUrl || data?.repoRoot);
      return Boolean(data?.repoUrl);
    },
    run(action) {
      const url = urlFor(action);
      if (url) window.open(url, url.startsWith('http') ? '_blank' : '_self', 'noopener');
    },
    editorLinks(file, line) {
      if (!data?.repoRoot) return [];
      const path = `${data.repoRoot}/${file}`;
      return [
        { label: 'VS Code', href: editorDeepLink('vscode', path, line) },
        { label: 'Cursor', href: editorDeepLink('cursor', path, line) },
      ];
    },
    getState<T>() {
      try {
        const raw = sessionStorage.getItem(storageKey);
        return raw ? (JSON.parse(raw) as T) : undefined;
      } catch {
        return undefined;
      }
    },
    setState(state) {
      try {
        sessionStorage.setItem(storageKey, JSON.stringify(state));
      } catch {
        // Storage can be unavailable (file:// in some browsers). The viewer works without it.
      }
    },
    connect(onData, onError) {
      const deliver = (value: ViewerData) => {
        data = value;
        onData(value);
      };
      const embedded = document.getElementById('awt-data')?.textContent;
      const parsed = embedded ? (JSON.parse(embedded) as ViewerData | null) : null;
      if (parsed) {
        deliver(parsed);
        return;
      }
      // Dev server and bare template: load ?file=<url of a walkthrough.json>.
      const file = new URLSearchParams(location.search).get('file');
      if (!file) {
        onError('No walkthrough to show. Create this page with "rosetta export --html <file>", or open the template with ?file=<url of a .walkthrough.json>.');
        return;
      }
      fetch(file)
        .then((response) => (response.ok ? response.json() : Promise.reject(new Error(`${response.status} ${response.statusText}`))))
        .then((json) => deliver({ walkthrough: json, repoUrl: new URLSearchParams(location.search).get('repo') }))
        .catch((error: Error) => onError(`Could not load ${file}: ${error.message}`));
    },
  };
}

export function createHost(): Host {
  return typeof acquireVsCodeApi === 'function' ? vscodeHost(acquireVsCodeApi()) : browserHost();
}
