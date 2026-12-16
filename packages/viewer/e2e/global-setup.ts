import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { walkthroughToHtml } from '@awt/core';
import { Walkthrough } from '@awt/schema';

const here = dirname(fileURLToPath(import.meta.url));
export const PAGE = join(here, '.tmp', 'redis-sessions.html');
export const REPO_URL = 'https://github.com/acme/session-service';
export const WEBVIEW_PAGE = join(here, '.tmp', 'webview.html');

/**
 * A stand-in for the VS Code webview: the webview bundle under the same Content-Security-Policy
 * the extension sets, VS Code theme variables, and a stub `acquireVsCodeApi` that records what the
 * viewer posts and answers "ready" with the walkthrough.
 */
function webviewPage(data: unknown): string {
  const csp = "default-src 'none'; img-src file: data:; style-src file: 'unsafe-inline'; font-src file:; script-src 'nonce-test'; worker-src blob:";
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta http-equiv="Content-Security-Policy" content="${csp}" />
    <link rel="stylesheet" href="../../dist/webview/viewer.css" />
    <style>
      html { --vscode-editor-background: #1e1e1e; --vscode-editor-foreground: #d4d4d4; --vscode-sideBar-background: #252526;
             --vscode-panel-border: #454545; --vscode-gitDecoration-addedResourceForeground: #81b88b; --vscode-font-size: 13px; }
    </style>
  </head>
  <body class="vscode-dark">
    <awt-app></awt-app>
    <script nonce="test">
      window.posted = [];
      window.acquireVsCodeApi = () => ({
        postMessage(message) {
          window.posted.push(message);
          if (message.type === 'ready') window.postMessage({ type: 'load', data: ${JSON.stringify(data).replace(/</g, '\\u003c')} }, '*');
        },
        getState: () => window.vscodeState,
        setState: (state) => { window.vscodeState = state; },
      });
    </script>
    <script nonce="test" src="../../dist/webview/viewer.js"></script>
  </body>
</html>`;
}

/** Builds the page under test the same way `rosetta export --html` does, from the checked-in example. */
export default function globalSetup() {
  const template = readFileSync(join(here, '../dist/standalone/index.html'), 'utf8');
  const example = JSON.parse(readFileSync(join(here, '../../../examples/redis-sessions/redis-sessions.walkthrough.json'), 'utf8'));
  mkdirSync(dirname(PAGE), { recursive: true });
  writeFileSync(PAGE, walkthroughToHtml(template, { walkthrough: Walkthrough.parse(example), repoUrl: REPO_URL, repoRoot: '/work/session-service' }));
  writeFileSync(WEBVIEW_PAGE, webviewPage({ walkthrough: example, repoRoot: '/work/session-service', stale: true }));
}
