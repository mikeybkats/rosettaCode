// Launches VS Code with the extension and a fresh fixture repo as the workspace, then runs the
// suite inside the extension host.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { runTests } from '@vscode/test-electron';

async function main() {
  const extensionDevelopmentPath = resolve(__dirname, '../..');
  const repoRoot = resolve(extensionDevelopmentPath, '../..');
  const workspace = join(realpathSync(mkdtempSync(join(tmpdir(), 'awt-vscode-'))), 'session-service');
  execFileSync(process.execPath, [join(repoRoot, 'examples/make-fixtures.ts'), '--out', workspace, '--with-walkthrough'], { stdio: ['ignore', 'ignore', 'inherit'] });
  try {
    await runTests({
      extensionDevelopmentPath,
      extensionTestsPath: resolve(__dirname, 'suite/index.js'),
      // Built-in extensions (including vscode.git) stay on; everything else is off.
      launchArgs: [workspace, '--disable-extensions', '--disable-workspace-trust', '--skip-welcome', '--skip-release-notes'],
      extensionTestsEnv: { AWT_TEST_WORKSPACE: workspace },
    });
  } finally {
    rmSync(resolve(workspace, '..'), { recursive: true, force: true });
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
