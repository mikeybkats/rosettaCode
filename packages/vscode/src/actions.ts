import * as vscode from 'vscode';
import { formatRef, shortSha, type ViewerMessage } from '@awt/schema';
import type { GitApi, Repository } from './git-api.js';

type Action<T extends ViewerMessage['type']> = Extract<ViewerMessage, { type: T }>;

const sameText = (a: string, b: string) => a.replace(/\r\n/g, '\n') === b.replace(/\r\n/g, '\n');

/**
 * What happens in the editor when the reader clicks a ref or a diagram node. Everything goes
 * through the built-in Git extension's API; nothing here shells out to git.
 */
export class EditorActions {
  constructor(private readonly git: GitApi) {}

  repository(root: vscode.Uri): Repository {
    const repo = this.git.getRepository(root);
    if (!repo) throw new Error(`${root.fsPath} is not in a git repository that VS Code has opened.`);
    return repo;
  }

  /**
   * Opens a file at the lines a card refers to. If the working-tree file is identical to the file
   * at the ref's commit, the real (editable) file opens. Otherwise a read-only `git:` document of
   * the file at that commit opens, so the line numbers are always the ones the walkthrough means.
   */
  async openRef(root: vscode.Uri, action: Omit<Action<'openRef'>, 'type'>, column = vscode.ViewColumn.Beside): Promise<vscode.TextEditor> {
    const repo = this.repository(root);
    const file = vscode.Uri.joinPath(repo.rootUri, action.file);
    // A removed file no longer exists at the commit that removed it; show it as it was just before.
    const ref = action.removed ? `${action.commit}^` : action.commit;

    let target = this.git.toGitUri(file, ref);
    if (!action.removed) {
      try {
        const [atCommit, current] = await Promise.all([repo.show(ref, file.fsPath), vscode.workspace.openTextDocument(file)]);
        if (sameText(atCommit, current.getText())) target = file;
      } catch {
        // The file is missing from the working tree or from the commit: fall back to the git: document.
      }
    }

    const document = await vscode.workspace.openTextDocument(target);
    const editor = await vscode.window.showTextDocument(document, { viewColumn: column, preview: true });
    if (action.lines) {
      const last = Math.max(0, document.lineCount - 1);
      const start = Math.min(action.lines[0] - 1, last);
      const end = Math.min(action.lines[1] - 1, last);
      const range = new vscode.Range(start, 0, end, document.lineAt(end).text.length);
      editor.selection = new vscode.Selection(range.start, range.end);
      editor.revealRange(range, vscode.TextEditorRevealType.InCenterIfOutsideViewport);
    }
    return editor;
  }

  /**
   * What one commit changed in one file. `lines` are positions in the file after the commit,
   * so the diff opens with the range the card describes selected on the new side.
   */
  async openCommitDiff(root: vscode.Uri, action: Omit<Action<'openCommitDiff'>, 'type'>, column = vscode.ViewColumn.Beside): Promise<void> {
    const file = vscode.Uri.joinPath(this.repository(root).rootUri, action.file);
    const options: vscode.TextDocumentShowOptions = { viewColumn: column, preview: true };
    if (action.lines) {
      const start = Math.max(0, action.lines[0] - 1);
      const end = Math.max(start, action.lines[1] - 1);
      options.selection = new vscode.Range(start, 0, end, Number.MAX_SAFE_INTEGER);
    }
    await vscode.commands.executeCommand(
      'vscode.diff',
      this.git.toGitUri(file, `${action.commit}^`),
      this.git.toGitUri(file, action.commit),
      `${action.file} (${shortSha(action.commit)})`,
      options,
    );
  }

  /** Everything the branch changed in one file: base...head. */
  async openRangeDiff(root: vscode.Uri, file: string, range: { baseSha: string; headSha: string }, column = vscode.ViewColumn.Beside): Promise<void> {
    const uri = vscode.Uri.joinPath(this.repository(root).rootUri, file);
    await vscode.commands.executeCommand(
      'vscode.diff',
      this.git.toGitUri(uri, range.baseSha),
      this.git.toGitUri(uri, range.headSha),
      `${file} (${shortSha(range.baseSha)}…${shortSha(range.headSha)})`,
      { viewColumn: column, preview: true },
    );
  }

  /** Shows a whole commit: in GitLens if it is installed, otherwise as a pick list of its files. */
  async openCommit(root: vscode.Uri, commit: string): Promise<void> {
    const repo = this.repository(root);
    if (vscode.extensions.getExtension('eamodio.gitlens')) {
      try {
        await vscode.commands.executeCommand('gitlens.showQuickCommitDetails', repo.rootUri, { sha: commit });
        return;
      } catch {
        // GitLens changed or rejected the command: use the built-in fallback.
      }
    }
    const changes = await repo.diffBetween(`${commit}^`, commit);
    if (changes.length === 0) {
      void vscode.window.showInformationMessage(`Commit ${shortSha(commit)} changes no files.`);
      return;
    }
    const prefix = repo.rootUri.path.endsWith('/') ? repo.rootUri.path : `${repo.rootUri.path}/`;
    const items = changes.map((change) => {
      const uri = change.renameUri ?? change.uri;
      return { label: uri.path.startsWith(prefix) ? uri.path.slice(prefix.length) : uri.path };
    });
    const picked = await vscode.window.showQuickPick(items, { title: `Files changed in ${shortSha(commit)}`, placeHolder: 'Pick a file to see its diff' });
    if (picked) await this.openCommitDiff(root, { file: picked.label, commit });
  }

  describe(action: Omit<Action<'openRef'>, 'type'>): string {
    return `${formatRef(action.file, action.lines)} @ ${shortSha(action.commit)}`;
  }
}
