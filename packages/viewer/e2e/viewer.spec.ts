import { pathToFileURL } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import { PAGE } from './global-setup.ts';

async function open(page: Page) {
  // Record editor deep links. The walkthrough page itself must not navigate or open a tab.
  await page.addInitScript(() => {
    (window as unknown as { opened: string[] }).opened = [];
    window.open = (url) => {
      (window as unknown as { opened: string[] }).opened.push(`window.open:${String(url)}`);
      return null;
    };
    const watch = () => {
      new MutationObserver((records) => {
        for (const record of records) {
          for (const node of record.addedNodes) {
            if (node instanceof HTMLIFrameElement) {
              const src = node.getAttribute('src');
              if (src) (window as unknown as { opened: string[] }).opened.push(src);
            }
          }
        }
      }).observe(document.documentElement, { childList: true, subtree: true });
    };
    if (document.documentElement) watch();
    else document.addEventListener('DOMContentLoaded', watch);
  });
  await page.goto(pathToFileURL(PAGE).href);
  await expect(page.locator('awt-diagram[data-ready]')).toBeVisible();
}
const opened = (page: Page) => page.evaluate(() => (window as unknown as { opened: string[] }).opened);
const focus = (page: Page) => page.locator('awt-diagram').getAttribute('data-focus');
const expectFocus = (page: Page, ids: string) => expect(page.locator('awt-diagram')).toHaveAttribute('data-focus', ids);
const expectActive = (page: Page, id: string) => expect(page.locator('awt-app')).toHaveAttribute('data-active', id);

async function startTour(page: Page) {
  await page.getByRole('button', { name: 'Start the tour' }).click();
  // Wait for the intro (and its overview diagram) to be replaced by the card.
  await expect(page.locator('awt-intro')).toHaveCount(0);
  await expect(page.locator('awt-card article')).toBeVisible();
}

async function showNodeView(page: Page) {
  await page.getByRole('button', { name: 'Node View' }).click();
  await expect(page.locator('awt-app')).toHaveAttribute('data-view', 'diagram');
  await expect(page.locator('awt-diagram[data-ready]')).toBeVisible();
}

/** The diagram opens at a readable size and may run off the pane; Fit brings every node into view. */
const fit = (page: Page) => page.locator('awt-diagram').getByRole('button', { name: 'Fit', exact: true }).click();

async function clickNode(page: Page, id: string) {
  await fit(page);
  const point = await page.locator('awt-diagram').evaluate((el, nodeId) => (el as unknown as { nodePoint(id: string): { x: number; y: number } | null }).nodePoint(nodeId), id);
  expect(point, `node ${id} is drawn`).not.toBeNull();
  await page.mouse.click(point!.x, point!.y);
}

test.describe('introduction', () => {
  test('the tour opens on the intro card: the story, no code', async ({ page }) => {
    await open(page);
    await expect(page.getByRole('heading', { level: 1, name: 'Sessions now survive restarts and work on any pod' })).toBeVisible();
    await expect(page.getByText('What changes, and why')).toBeVisible();
    await expect(page.getByText('Sessions move from process memory to Redis')).toBeVisible();
    await expect(page.getByText('11 files changed')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Look out for' })).toHaveCount(0);
    const intro = page.locator('awt-intro article');
    await expect(intro.getByRole('heading', { name: 'Priorities' })).toBeVisible();
    await expect(intro.getByText('Backward compatibility')).toBeVisible();
    await expect(intro.getByText('p99 latency')).toBeVisible();
    await expect(intro.getByText('Operational simplicity')).toBeVisible();
    await expect(intro.getByText('Existing clients and signed-in users must keep working without changes.')).toBeVisible();
    await expect(intro).not.toContainText('.ts');
    // The overview highlights every changed node.
    expect((await focus(page))!.split(' ')).toContain('redis-store');
    expect((await focus(page))!.split(' ')).not.toContain('browser');
    await expect(page).toHaveScreenshot('intro.png');
  });

  test('"Start the tour" moves to the strategy card', async ({ page }) => {
    await open(page);
    await startTour(page);
    await expectActive(page, 'strategy');
    await expect(page.getByRole('heading', { level: 1, name: /Put sessions behind an async interface/ })).toBeVisible();
  });
});

test.describe('cards', () => {
  test('a card shows its fixed fields', async ({ page }) => {
    await open(page);
    await startTour(page);
    const card = page.locator('awt-card');
    for (const heading of ['Trade-offs', 'Systemic effect', 'Fit against priorities', 'Code']) {
      await expect(card.getByRole('heading', { name: heading })).toBeVisible();
    }
    await expect(card.getByRole('columnheader', { name: 'Pro' })).toBeVisible();
    await expect(card.getByRole('rowheader', { name: 'Backward compatibility' })).toBeVisible();
    await expect(card.getByRole('button', { name: 'Code supporting this claim, 1' })).toBeVisible();
    await expect(card.getByText('Missing information')).toHaveCount(0);
    const header = card.locator('header');
    await expect(header.locator('awt-fit-badge')).toContainText('fit: mixed');
    await expect(header.locator('.tag')).toHaveText(['breaking']);
    await expect(header).not.toContainText('strategy');
    await expect(header).not.toContainText(/\b(api|data|ops|performance)\b/);
    await expect(card.getByRole('button', { name: 'Node View' })).toBeVisible();
    await expect(page).toHaveScreenshot('strategy.png');
  });

  test('Node View opens the diagram in the card area; Close returns to the card', async ({ page }) => {
    await open(page);
    await startTour(page);
    await expect(page.locator('awt-app')).toHaveAttribute('data-view', 'card');
    await expect(page.locator('awt-diagram')).toHaveCount(0);

    await showNodeView(page);
    await expect(page.locator('awt-card')).toHaveCount(0);
    await expect(page.locator('awt-diagram .title')).toHaveText('Session handling after this change');
    await expect(page.locator('awt-diagram').getByRole('button', { name: 'Close' })).toBeVisible();

    await page.locator('awt-diagram').getByRole('button', { name: 'Close' }).click();
    await expect(page.locator('awt-app')).toHaveAttribute('data-view', 'card');
    await expect(page.locator('awt-card article')).toBeVisible();
    await expect(page.locator('awt-diagram')).toHaveCount(0);
  });

  test('the list is grouped by section and selecting a card moves the diagram focus', async ({ page }) => {
    await open(page);
    await startTour(page);
    const list = page.locator('awt-card-list');
    await expect(list.getByRole('heading')).toHaveText(['Overview', 'Sessions are lost on restart', "Sessions don't work across pods", 'Cross-cutting effects', 'Verification']);
    await expect(list.getByRole('heading', { name: 'Priorities' })).toHaveCount(0);
    await expect(list.locator('.tag, awt-fit-badge')).toHaveCount(0);
    await expect(list.locator('button.card.active .title')).toHaveCSS('font-weight', '700');
    await expect(list.locator('button.card:not(.active) .title').first()).toHaveCSS('font-weight', '300');

    await list.getByRole('button', { name: /A three-command Redis client/ }).click();
    await expectActive(page, 'redis-client');
    await expect(page.locator('awt-card')).toContainText('Solves: Sessions are lost on restart');
    await showNodeView(page);
    await expectFocus(page, 'redis redis-client');
  });

  test('j / k and the arrow keys step through the cards', async ({ page }) => {
    await open(page);
    await page.keyboard.press('j');
    await expectActive(page, 'strategy');
    await page.keyboard.press('j');
    await expectActive(page, 'redis-store');
    await page.keyboard.press('ArrowDown');
    await expectActive(page, 'redis-client');
    await page.keyboard.press('k');
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('k');
    await expectActive(page, 'intro');
    await expect(page.getByRole('button', { name: 'Start the tour' })).toBeVisible();
  });

  test('dependency order puts foundations first', async ({ page }) => {
    await open(page);
    await startTour(page);
    const order = () => page.locator('awt-card-list button.card').evaluateAll((cards) => cards.map((c) => c.getAttribute('data-card')));
    expect(await order()).toEqual(['intro', 'strategy', 'redis-store', 'redis-client', 'redis-connect', 'memory-store', 'async-callers', 'login', 'shared-store', 'drop-sticky', 'config-rollout', 'readme', 'tests']);

    await page.getByRole('button', { name: 'Dependency order' }).click();
    await expect(page.locator('awt-card-list').getByRole('heading', { name: 'Foundations first' })).toBeVisible();
    const sorted = await order();
    expect(sorted.slice(0, 2)).toEqual(['intro', 'strategy']);
    expect(sorted.indexOf('redis-client')).toBeLessThan(sorted.indexOf('redis-store'));
    expect(sorted.indexOf('config-rollout')).toBeLessThan(sorted.indexOf('shared-store'));

    // Stepping follows the order on screen.
    await page.keyboard.press('j');
    await expectActive(page, sorted[2]!);
  });

  test('a ref opens the local file in the editor at those lines', async ({ page }) => {
    await open(page);
    await startTour(page);
    await page.keyboard.press('j'); // redis-store
    const card = page.locator('awt-card');
    await expect(card.getByRole('heading', { level: 1, name: /RedisSessionStore stores each session/ })).toBeVisible();
    await card.getByRole('button', { name: 'Code supporting this claim, 1' }).first().click();
    await card.getByRole('button', { name: /RedisSessionStore.*src\/session\/store\.ts:18-40/ }).click();
    await card.getByRole('button', { name: 'file', exact: true }).first().click();
    const file = 'vscode://file/work/session-service/src/session/store.ts:18';
    expect(await opened(page)).toEqual([file, file, file]);
    await expect(card.getByRole('link', { name: 'Cursor' }).first()).toHaveAttribute('href', 'cursor://file/work/session-service/src/session/store.ts:18');
  });
});

test.describe('diagram', () => {
  test('clicking a node selects the first card that focuses on it, and links to its code', async ({ page }) => {
    await open(page);
    await startTour(page);
    await showNodeView(page);
    await clickNode(page, 'config');
    await expectActive(page, 'config-rollout');

    const details = page.locator('awt-diagram .details');
    await expect(details).toContainText('loadConfig()');
    await details.getByRole('button', { name: 'src/config.ts:9-19' }).click();
    await details.getByRole('button', { name: '8f0e67e' }).click();
    await details.getByRole('button', { name: 'branch diff' }).click();
    expect(await opened(page)).toEqual([
      'vscode://file/work/session-service/src/config.ts:9',
      'vscode://file/work/session-service/src/config.ts',
      'vscode://file/work/session-service/src/config.ts',
    ]);
    await expect(page).toHaveURL(pathToFileURL(PAGE).href);
  });

  test('the tour stays on the component diagram and moves focus with the card', async ({ page }) => {
    await open(page);
    await startTour(page);
    await showNodeView(page);
    await expect(page.locator('awt-diagram select')).toHaveCount(0);
    await expect(page.locator('awt-diagram .title')).toHaveText('Session handling after this change');

    await page.keyboard.press('j'); // redis-store pointed at a class diagram
    await expectActive(page, 'redis-store');
    await expect(page.locator('awt-diagram .title')).toHaveText('Session handling after this change');
    await expectFocus(page, 'redis-store store-interface');
    await expect(page.locator('awt-diagram .lanes')).toBeHidden();
  });
});

test.describe('moving around a diagram', () => {
  type Handle = { zoomLevel: number; nodePoint(id: string): { x: number; y: number } | null };
  const zoom = (page: Page) => page.locator('awt-diagram').evaluate((el) => (el as unknown as Handle).zoomLevel);
  const nodeAt = (page: Page, id: string) => page.locator('awt-diagram').evaluate((el, nodeId) => (el as unknown as Handle).nodePoint(nodeId)!, id);
  const level = (page: Page) => page.locator('awt-diagram .zoom .level');

  test('ctrl + wheel zooms at the pointer, a plain wheel pans, and the toolbar shows the zoom', async ({ page }) => {
    await open(page);
    await startTour(page);
    await showNodeView(page);
    await fit(page);
    const before = await zoom(page);
    const anchor = await nodeAt(page, 'config');

    await page.mouse.move(anchor.x, anchor.y);
    await page.keyboard.down('Control');
    await page.mouse.wheel(0, -30);
    await page.mouse.wheel(0, -30);
    await page.keyboard.up('Control');
    const zoomed = await zoom(page);
    expect(zoomed).toBeGreaterThan(before * 1.5);
    await expect(level(page)).toHaveText(`${Math.round(zoomed * 100)}%`);
    // The node under the pointer stays under the pointer.
    const after = await nodeAt(page, 'config');
    expect(Math.abs(after.x - anchor.x)).toBeLessThan(2);
    expect(Math.abs(after.y - anchor.y)).toBeLessThan(2);

    await page.mouse.wheel(40, 60);
    const panned = await nodeAt(page, 'config');
    expect(panned.x).toBeCloseTo(after.x - 40, 0);
    expect(panned.y).toBeCloseTo(after.y - 60, 0);
    expect(await zoom(page)).toBe(zoomed);

    await level(page).click();
    expect(await zoom(page)).toBe(1);
    await page.locator('awt-diagram').getByRole('button', { name: 'Zoom in' }).click();
    expect(await zoom(page)).toBeCloseTo(1.25, 5);
    await page.locator('awt-diagram').getByRole('button', { name: 'Zoom out' }).click();
    expect(await zoom(page)).toBeCloseTo(1, 5);
    await page.keyboard.press('+'); // the pointer is still over the diagram
    expect(await zoom(page)).toBeCloseTo(1.25, 5);
  });

  test('dragging moves the diagram with a grabbing hand, even from a node, without selecting it', async ({ page }) => {
    await open(page);
    await startTour(page);
    await showNodeView(page);
    const canvas = page.locator('awt-diagram .canvas');
    await expect(canvas).toHaveCSS('cursor', 'grab');
    await fit(page);
    const active = await page.locator('awt-app').getAttribute('data-active');
    const start = await nodeAt(page, 'config');

    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    await page.mouse.move(start.x + 40, start.y + 25, { steps: 4 });
    await page.mouse.move(start.x + 90, start.y + 50, { steps: 4 });
    await expect(canvas).toHaveCSS('cursor', 'grabbing');
    await page.mouse.up();

    const moved = await nodeAt(page, 'config');
    expect(moved.x - start.x).toBeGreaterThan(60);
    expect(moved.y - start.y).toBeGreaterThan(30);
    await expectActive(page, active!);
    await expect(page.locator('awt-diagram .details')).toHaveCount(0);
  });

  test('a resize keeps the zoom the reader chose; Fit shows the whole diagram again', async ({ page }) => {
    await open(page);
    await startTour(page);
    await showNodeView(page);
    const opened = await zoom(page);
    await page.locator('awt-diagram').getByRole('button', { name: 'Zoom in' }).click();
    await page.locator('awt-diagram').getByRole('button', { name: 'Zoom in' }).click();
    const chosen = await zoom(page);
    await page.setViewportSize({ width: 1200, height: 760 });
    await page.waitForTimeout(150);
    expect(await zoom(page)).toBe(chosen);

    await page.locator('awt-diagram').getByRole('button', { name: 'Fit', exact: true }).click();
    expect(await zoom(page)).toBeLessThan(chosen);
    expect(await zoom(page)).toBeLessThanOrEqual(Math.max(opened, 1.25));
    const box = (await page.locator('awt-diagram .canvas').boundingBox())!;
    for (const id of ['config', 'redis-store']) {
      const point = await nodeAt(page, id);
      expect(point.x).toBeGreaterThan(box.x);
      expect(point.x).toBeLessThan(box.x + box.width);
      expect(point.y).toBeGreaterThan(box.y);
      expect(point.y).toBeLessThan(box.y + box.height);
    }
  });

  test('a diagram too big to read whole opens at a readable zoom and follows the active card', async ({ page }) => {
    await page.setViewportSize({ width: 700, height: 420 });
    await open(page);
    await startTour(page);
    await showNodeView(page);
    expect(await zoom(page)).toBeGreaterThanOrEqual(0.75);
    const box = (await page.locator('awt-diagram .canvas').boundingBox())!;
    for (let step = 0; step < 4; step++) {
      await page.keyboard.press('j');
      await page.waitForTimeout(350); // the move to the next card's nodes is animated
      // At least one of the card's nodes is in view (they may not all fit at a readable zoom).
      const ids = ((await focus(page)) ?? '').split(' ').filter(Boolean);
      const points = await Promise.all(ids.map((id) => nodeAt(page, id)));
      const inView = points.filter((p) => p.x > box.x && p.x < box.x + box.width && p.y > box.y && p.y < box.y + box.height);
      expect(inView.length, `step ${step}: a focused node is in view`).toBeGreaterThan(0);
    }
  });
});

test.describe('diagram layout', () => {
  type Box = { id: string; x1: number; y1: number; x2: number; y2: number };
  type Geometry = { nodes: Box[]; labels: Box[]; edges: { id: string; from: string; to: string; drawn: { x: number; y: number }[]; route: { x: number; y: number }[] | null }[] };
  const geometry = (page: Page) => page.locator('awt-diagram').evaluate((el) => (el as unknown as { geometry(): Geometry }).geometry());
  const overlap = (a: Box, b: Box, gap = 0) => a.x1 < b.x2 + gap && b.x1 < a.x2 + gap && a.y1 < b.y2 + gap && b.y1 < a.y2 + gap;

  for (const size of [
    { width: 1440, height: 900 }, // tall pane: top to bottom
    { width: 2400, height: 700 }, // wide pane: left to right
  ]) {
    test(`edges go around nodes and labels have their own space (${size.width}x${size.height})`, async ({ page }) => {
      await page.setViewportSize(size);
      await open(page);
      await startTour(page);
      await showNodeView(page);
      const { nodes, labels, edges } = await geometry(page);
      expect(nodes.length).toBeGreaterThan(8);
      expect(labels.length).toBeGreaterThan(3);

      // Nodes keep their distance from each other.
      for (const a of nodes) for (const b of nodes) if (a.id < b.id) expect(overlap(a, b, 30), `${a.id} is clear of ${b.id}`).toBe(false);
      // No node covers an edge label.
      for (const label of labels) for (const node of nodes) expect(overlap(label, node, 2), `${label.id} is clear of ${node.id}`).toBe(false);
      for (const a of labels) for (const b of labels) if (a.id < b.id) expect(overlap(a, b), `${a.id} is clear of ${b.id}`).toBe(false);

      for (const edge of edges) {
        // The edge is drawn through exactly the points the layout routed.
        expect(edge.route, `${edge.id} has a route`).not.toBeNull();
        expect(edge.drawn.length, `${edge.id} bends`).toBe(edge.route!.length);
        edge.drawn.forEach((point, index) => {
          expect(Math.abs(point.x - edge.route![index]!.x), `${edge.id} point ${index} x`).toBeLessThan(1.5);
          expect(Math.abs(point.y - edge.route![index]!.y), `${edge.id} point ${index} y`).toBeLessThan(1.5);
        });
        // No stretch of it passes under a node it doesn't connect.
        for (let i = 1; i < edge.drawn.length; i++) {
          const [p, q] = [edge.drawn[i - 1]!, edge.drawn[i]!];
          const stretch = { id: edge.id, x1: Math.min(p.x, q.x), y1: Math.min(p.y, q.y), x2: Math.max(p.x, q.x), y2: Math.max(p.y, q.y) };
          for (const node of nodes) {
            if (node.id === edge.from || node.id === edge.to) continue;
            expect(overlap(stretch, node), `${edge.id} is clear of ${node.id}`).toBe(false);
          }
        }
      }
    });
  }
});
