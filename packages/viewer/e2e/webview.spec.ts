import { pathToFileURL } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import { WEBVIEW_PAGE } from './global-setup.ts';

const posted = (page: Page) => page.evaluate(() => (window as unknown as { posted: { type: string }[] }).posted);

test.describe('inside a VS Code webview', () => {
  test.use({ colorScheme: 'light' }); // the theme must come from VS Code's variables, not from the OS

  test('renders under the webview CSP, follows the editor theme and posts actions to the extension', async ({ page }) => {
    const problems: string[] = [];
    page.on('console', (message) => {
      if (message.type() === 'error' || message.text().includes('ELK layout failed')) problems.push(message.text());
    });
    page.on('pageerror', (error) => problems.push(error.message));

    await page.goto(pathToFileURL(WEBVIEW_PAGE).href);
    await expect(page.locator('awt-diagram[data-ready]')).toBeVisible();
    expect((await posted(page))[0]).toEqual({ type: 'ready' });

    // Colours come from --vscode-* variables.
    await expect(page.locator('awt-app')).toHaveCSS('background-color', 'rgb(30, 30, 30)');
    await expect(page.getByRole('heading', { level: 1 })).toHaveCSS('color', 'rgb(212, 212, 212)');

    // The extension said the branch has moved on.
    await expect(page.getByRole('status')).toContainText('The branch has moved on');

    await page.getByRole('button', { name: 'Start the tour' }).click();
    await expect(page.locator('awt-intro')).toHaveCount(0);
    await page.keyboard.press('j');
    const card = page.locator('awt-card');
    await expect(card.getByRole('heading', { level: 1, name: /RedisSessionStore keeps each session/ })).toBeVisible();
    await expect(card.getByRole('button', { name: 'Node View' })).toBeVisible();
    await expect(page.locator('awt-diagram')).toHaveCount(0);

    await card.getByRole('button', { name: /RedisSessionStore.*src\/session\/store\.ts:18-40/ }).click();
    await card.getByRole('button', { name: /^diff e11d4c0/ }).first().click();
    // Editor deep links are for browsers; inside the editor the extension opens files itself.
    await expect(card.getByRole('link', { name: 'Cursor' })).toHaveCount(0);

    await page.locator('awt-card-list').getByRole('button', { name: /The sticky cookie is gone/ }).click();
    await card.getByRole('button', { name: /stickyCookie \(deleted\)/ }).click();

    expect((await posted(page)).slice(1)).toEqual([
      { type: 'openRef', file: 'src/session/store.ts', commit: 'e11d4c0', lines: [18, 40] },
      { type: 'openCommitDiff', file: 'src/session/store.ts', commit: 'e11d4c0' },
      { type: 'openRef', file: 'src/session/sticky.ts', commit: 'f34b9d8', lines: [1, 10], removed: true },
    ]);

    // Position and cached layouts are kept in webview state, so re-opening the tab restores them.
    const state = await page.evaluate(() => (window as unknown as { vscodeState: { activeId: string; layouts: object } }).vscodeState);
    expect(state.activeId).toBe('drop-sticky');
    expect(Object.keys(state.layouts).length).toBeGreaterThan(0);

    expect(problems, 'no CSP violations, script errors or layout fallbacks').toEqual([]);
  });
});
