import { randomBytes } from 'node:crypto';
import { basename } from 'node:path';
import * as vscode from 'vscode';
import { Walkthrough, normalizeRepoUrl, type HostMessage, type ViewerData, type ViewerMessage } from '@awt/schema';
import { loadDefaultPriorities, staleTip } from '@awt/core';
import type { EditorActions } from './actions.js';

/** One webview panel per walkthrough file. Reloads when the file is saved or the branch moves. */
export class WalkthroughPanel {
  private static readonly open = new Map<string, WalkthroughPanel>();
  static readonly viewType = 'awt.walkthrough';

  static show(context: vscode.ExtensionContext, file: vscode.Uri, actions: EditorActions): WalkthroughPanel {
    const existing = this.open.get(file.toString());
    if (existing) {
      existing.panel.reveal();
      return existing;
    }
    const panel = new WalkthroughPanel(context, file, actions);
    this.open.set(file.toString(), panel);
    return panel;
  }

  static get(file: vscode.Uri): WalkthroughPanel | undefined {
    return this.open.get(file.toString());
  }

  readonly panel: vscode.WebviewPanel;
  /** The data last sent to the webview. Tests read this. */
  data: ViewerData | null = null;
  private readonly disposables: vscode.Disposable[] = [];
  private reloadTimer: NodeJS.Timeout | undefined;

  private constructor(
    private readonly context: vscode.ExtensionContext,
    readonly file: vscode.Uri,
    private readonly actions: EditorActions,
  ) {
    const media = vscode.Uri.joinPath(context.extensionUri, 'media');
    this.panel = vscode.window.createWebviewPanel(WalkthroughPanel.viewType, basename(file.fsPath).replace(/\.walkthrough\.json$/, ''), vscode.ViewColumn.Active, {
      enableScripts: true,
      retainContextWhenHidden: true,
      localResourceRoots: [media],
    });
    this.panel.webview.html = this.html(media);

    this.panel.webview.onDidReceiveMessage((message: ViewerMessage) => void this.onMessage(message), null, this.disposables);
    this.panel.onDidDispose(() => this.dispose(), null, this.disposables);

    // Reload on save, and when the file changes on disk (an agent rewrote it, or a checkout).
    const watcher = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(vscode.Uri.joinPath(file, '..'), basename(file.fsPath)));
    watcher.onDidChange(() => this.scheduleReload(), null, this.disposables);
    watcher.onDidCreate(() => this.scheduleReload(), null, this.disposables);
    this.disposables.push(watcher);
    vscode.workspace.onDidSaveTextDocument((doc) => doc.uri.toString() === file.toString() && this.scheduleReload(), null, this.disposables);

    // The stale banner depends on where the branch is, so recheck when the repo changes.
    try {
      this.actions.repository(file).state.onDidChange(() => this.scheduleReload(1000), null, this.disposables);
    } catch {
      // Not in a repository: the viewer still renders, without git-backed actions.
    }
  }

  private scheduleReload(delay = 150) {
    clearTimeout(this.reloadTimer);
    this.reloadTimer = setTimeout(() => void this.load(), delay);
  }

  /** Reads the file and sends it to the webview. An invalid file shows an error, not a blank panel. */
  async load(): Promise<void> {
    const post = (message: HostMessage) => this.panel.webview.postMessage(message);
    try {
      const text = new TextDecoder().decode(await vscode.workspace.fs.readFile(this.file));
      const parsed = Walkthrough.safeParse(JSON.parse(text));
      if (!parsed.success) {
        const first = parsed.error.issues[0];
        await post({ type: 'error', message: `${basename(this.file.fsPath)} is not a valid walkthrough: ${first?.path.join('.')}: ${first?.message}. Run "Architectural Walkthrough: Validate" for the full list.` });
        return;
      }
      const walkthrough = parsed.data;
      const data: ViewerData = { walkthrough };
      try {
        const repo = this.actions.repository(this.file);
        const root = repo.rootUri.fsPath;
        const origin = repo.state.remotes.find((r) => r.name === 'origin')?.fetchUrl;
        data.repoRoot = root;
        data.repoUrl = origin ? normalizeRepoUrl(origin) : null;
        data.defaultPriorities = await loadDefaultPriorities(root);
        data.stale = (await staleTip(root, walkthrough.range.head, walkthrough.range.headSha)) !== null;
      } catch {
        // No repository or no priorities file: show the walkthrough as it is.
      }
      this.data = data;
      this.panel.title = walkthrough.title;
      await post({ type: 'load', data });
    } catch (error) {
      await post({ type: 'error', message: `Could not read ${basename(this.file.fsPath)}: ${(error as Error).message}` });
    }
  }

  /** Runs a message from the webview. Public so tests can drive it without a real click. */
  async onMessage(message: ViewerMessage): Promise<void> {
    try {
      switch (message.type) {
        case 'ready':
          return await this.load();
        case 'openRef':
          await this.actions.openRef(this.file, message);
          return;
        case 'openCommitDiff':
          return await this.actions.openCommitDiff(this.file, message);
        case 'openCommit':
          return await this.actions.openCommit(this.file, message.commit);
        case 'openRangeDiff':
          if (this.data) await this.actions.openRangeDiff(this.file, message.file, this.data.walkthrough.range);
          return;
      }
    } catch (error) {
      void vscode.window.showErrorMessage(`Architectural Walkthrough: ${(error as Error).message}`);
    }
  }

  private html(media: vscode.Uri): string {
    const { webview } = this.panel;
    const nonce = randomBytes(16).toString('base64');
    const script = webview.asWebviewUri(vscode.Uri.joinPath(media, 'viewer.js'));
    const style = webview.asWebviewUri(vscode.Uri.joinPath(media, 'viewer.css'));
    // Cytoscape sets inline styles on its canvases; ELK runs in a worker started from a blob.
    const csp = [
      "default-src 'none'",
      `img-src ${webview.cspSource} data:`,
      `style-src ${webview.cspSource} 'unsafe-inline'`,
      `font-src ${webview.cspSource}`,
      `script-src 'nonce-${nonce}'`,
      'worker-src blob:',
    ].join('; ');
    return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta http-equiv="Content-Security-Policy" content="${csp}" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <link rel="stylesheet" href="${style}" />
    <title>Architectural walkthrough</title>
  </head>
  <body>
    <awt-app></awt-app>
    <script nonce="${nonce}" src="${script}"></script>
  </body>
</html>`;
  }

  dispose() {
    clearTimeout(this.reloadTimer);
    WalkthroughPanel.open.delete(this.file.toString());
    for (const disposable of this.disposables.splice(0)) disposable.dispose();
  }
}
