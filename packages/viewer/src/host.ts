import { editorDeepLink, type HostMessage, type ViewerData, type ViewerMessage } from '@awt/schema';

/** An action the viewer asks its host to do. `ready` is internal to the VS Code bridge. */
export type HostAction = Exclude<ViewerMessage, { type: 'ready' }>;

/**
 * Where the viewer is running. Inside VS Code / Cursor, actions are messages to the extension,
 * which opens files and diffs. In a plain browser, the same clicks open the local file in the
 * editor. The walkthrough page stays put: the browser host never opens a GitHub page or navigates
 * away.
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

/** Cursor when the page is open in Cursor; otherwise VS Code. Both schemes are also listed on each ref. */
function editorScheme(): 'vscode' | 'cursor' {
  return /cursor/i.test(navigator.userAgent) ? 'cursor' : 'vscode';
}

/** Hand a custom-protocol URL to the editor without replacing or leaving the walkthrough page. */
function openEditorLink(url: string) {
  const frame = document.createElement('iframe');
  frame.hidden = true;
  frame.setAttribute('aria-hidden', 'true');
  frame.src = url;
  document.body.appendChild(frame);
  window.setTimeout(() => frame.remove(), 1500);
}

function browserHost(): Host {
  let data: ViewerData | null = null;
  const storageKey = `awt:${location.pathname}`;

  const localFile = (file: string, line?: number): string | null =>
    data?.repoRoot ? editorDeepLink(editorScheme(), `${data.repoRoot}/${file}`, line) : null;

  const urlFor = (action: HostAction): string | null => {
    switch (action.type) {
      case 'openRef':
      case 'openCommitDiff':
        return localFile(action.file, action.lines?.[0]);
      case 'openRangeDiff':
        return localFile(action.file);
      case 'openCommit':
        return null;
    }
  };

  return {
    kind: 'browser',
    can(type) {
      if (type === 'openCommit') return false;
      return Boolean(data?.repoRoot);
    },
    run(action) {
      const url = urlFor(action);
      if (url) openEditorLink(url);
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
