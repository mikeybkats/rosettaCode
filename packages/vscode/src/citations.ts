import { relative } from 'node:path';
import * as vscode from 'vscode';
import { fileCitations, Walkthrough, type FileCitation } from '@awt/schema';

const WALKTHROUGH_GLOB = '**/.walkthroughs/*.walkthrough.json';

/**
 * Shows the walkthrough sentence that cites a range, above those lines in the editor and in a diff.
 * The reviewer can read the claim without leaving the code change.
 */
export class CitationView implements vscode.CodeLensProvider, vscode.Disposable {
  private readonly changed = new vscode.EventEmitter<void>();
  readonly onDidChangeCodeLenses = this.changed.event;
  private walkthroughs: Walkthrough[] = [];
  private readonly highlight = vscode.window.createTextEditorDecorationType({
    isWholeLine: true,
    backgroundColor: new vscode.ThemeColor('editor.rangeHighlightBackground'),
  });
  private readonly disposables: vscode.Disposable[] = [];

  constructor() {
    this.disposables.push(
      this.changed,
      this.highlight,
      vscode.languages.registerCodeLensProvider([{ scheme: 'file' }, { scheme: 'git' }], this),
      vscode.window.onDidChangeVisibleTextEditors(() => this.decorate()),
      vscode.workspace.onDidSaveTextDocument((document) => {
        if (document.uri.path.endsWith('.walkthrough.json')) void this.reload();
      }),
    );
    const watcher = vscode.workspace.createFileSystemWatcher(WALKTHROUGH_GLOB);
    watcher.onDidChange(() => void this.reload());
    watcher.onDidCreate(() => void this.reload());
    watcher.onDidDelete(() => void this.reload());
    this.disposables.push(watcher);
    void this.reload();
  }

  async reload(): Promise<void> {
    const files = await vscode.workspace.findFiles(WALKTHROUGH_GLOB, '**/node_modules/**');
    const loaded: Walkthrough[] = [];
    for (const file of files) {
      try {
        const parsed = Walkthrough.safeParse(JSON.parse(new TextDecoder().decode(await vscode.workspace.fs.readFile(file))));
        if (parsed.success) loaded.push(parsed.data);
      } catch {
        // An unreadable walkthrough simply contributes no citations.
      }
    }
    this.walkthroughs = loaded;
    this.changed.fire();
    this.decorate();
  }

  provideCodeLenses(document: vscode.TextDocument): vscode.CodeLens[] {
    return this.citationsFor(document).map((citation) => {
      const line = this.lineIndex(document, citation.lines?.[0] ?? 1);
      return new vscode.CodeLens(new vscode.Range(line, 0, line, 0), {
        title: citation.sentence,
        command: '',
        tooltip: citation.cardTitle,
      });
    });
  }

  dispose(): void {
    for (const disposable of this.disposables.splice(0)) disposable.dispose();
  }

  private decorate(): void {
    for (const editor of vscode.window.visibleTextEditors) {
      const ranges = this.citationsFor(editor.document)
        .filter((citation) => citation.lines)
        .map((citation) => {
          const start = this.lineIndex(editor.document, citation.lines![0]);
          const end = this.lineIndex(editor.document, citation.lines![1]);
          return new vscode.Range(start, 0, end, editor.document.lineAt(end).text.length);
        });
      editor.setDecorations(this.highlight, ranges);
    }
  }

  private citationsFor(document: vscode.TextDocument): FileCitation[] {
    const file = this.relativeFile(document);
    if (!file) return [];
    return this.walkthroughs.flatMap((walkthrough) => fileCitations(walkthrough, file));
  }

  private relativeFile(document: vscode.TextDocument): string | null {
    const folder = vscode.workspace.getWorkspaceFolder(document.uri) ?? vscode.workspace.workspaceFolders?.[0];
    if (!folder) return null;
    const path = relative(folder.uri.fsPath, document.uri.fsPath).replaceAll('\\', '/');
    return path.startsWith('..') ? null : path;
  }

  private lineIndex(document: vscode.TextDocument, line: number): number {
    return Math.min(Math.max(line, 1), document.lineCount) - 1;
  }
}
