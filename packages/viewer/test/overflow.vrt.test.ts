import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { commands, page } from 'vitest/browser';

const WIDTHS = [360, 480, 640, 720, 960, 1100, 1200, 1440] as const;
const SCREENSHOTS = import.meta.env.VRT_SCREENSHOTS === '1';
const PAGE_PATH = 'packages/viewer/test/.tmp/overflow.html';

interface Overflow {
  path: string;
  tag: string;
  className: string;
  text: string;
  scroll: number;
  client: number;
}

let frame: HTMLIFrameElement;

function viewerDocument(): Document {
  const doc = frame.contentDocument;
  if (!doc) throw new Error('The viewer iframe has no document.');
  return doc;
}

function walkthroughRoot(doc: Document): ShadowRoot {
  const app = doc.querySelector('awt-app');
  if (!app?.shadowRoot) throw new Error('awt-app did not render.');
  return app.shadowRoot;
}

async function waitFor(check: () => boolean, message: string) {
  const start = Date.now();
  while (Date.now() - start < 15_000) {
    if (check()) return;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error(message);
}

async function openViewer() {
  // The standalone viewer restores the last card from sessionStorage.
  sessionStorage.clear();
  const html = await commands.readFile(PAGE_PATH);
  frame = document.createElement('iframe');
  frame.title = 'Walkthrough';
  frame.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;border:0;';
  document.body.replaceChildren(frame);
  const loaded = new Promise<void>((resolve, reject) => {
    frame.addEventListener('load', () => resolve(), { once: true });
    frame.addEventListener('error', () => reject(new Error('The viewer iframe failed to load.')), { once: true });
  });
  frame.srcdoc = html;
  await loaded;
  const doc = viewerDocument();
  try {
    doc.defaultView?.sessionStorage.clear();
  } catch {
    // srcdoc frames can deny storage access; the parent clear is enough when they share it.
  }
  await waitFor(() => {
    const intro = walkthroughRoot(doc).querySelector('awt-intro');
    return Boolean(intro?.shadowRoot?.querySelector('awt-diagram[data-ready]'));
  }, 'The intro diagram did not become ready.');
}

function findOverflows(doc: Document): Overflow[] {
  const found: Overflow[] = [];
  const walk = (root: Document | ShadowRoot, path: string) => {
    for (const el of root.querySelectorAll('*')) {
      const overflowX = doc.defaultView!.getComputedStyle(el).overflowX;
      const text = (el.textContent ?? '').trim();
      // Diagrams pan and zoom, so their canvas is allowed to be larger than the pane.
      const inDiagram = path.includes('awt-diagram') || el.tagName.toLowerCase() === 'awt-diagram';
      if (
        !inDiagram &&
        text &&
        el.clientWidth > 0 &&
        el.scrollWidth > el.clientWidth + 1 &&
        overflowX !== 'auto' &&
        overflowX !== 'scroll' &&
        overflowX !== 'hidden'
      ) {
        found.push({
          path,
          tag: el.tagName.toLowerCase(),
          className: String(el.className).slice(0, 40),
          text: text.slice(0, 80),
          scroll: el.scrollWidth,
          client: el.clientWidth,
        });
      }
      if (el.shadowRoot) walk(el.shadowRoot, `${path}>${el.tagName.toLowerCase()}`);
    }
  };
  walk(doc, 'doc');
  if (doc.documentElement.scrollWidth > doc.defaultView!.innerWidth + 1) {
    found.push({
      path: 'html',
      tag: 'html',
      className: '',
      text: '',
      scroll: doc.documentElement.scrollWidth,
      client: doc.defaultView!.innerWidth,
    });
  }
  return found;
}

function tagsOutsideViewport(doc: Document): string[] {
  const intro = walkthroughRoot(doc).querySelector('awt-intro');
  if (!intro?.shadowRoot) return [];
  const width = doc.defaultView!.innerWidth;
  return [...intro.shadowRoot.querySelectorAll('.changes .tag')]
    .filter((tag) => {
      const rect = tag.getBoundingClientRect();
      return rect.right > width + 1 || rect.left < -1;
    })
    .map((tag) => (tag.textContent ?? '').trim());
}

async function startTour(doc: Document) {
  const intro = walkthroughRoot(doc).querySelector('awt-intro');
  const start = intro?.shadowRoot?.getElementById('start');
  // The button lives in the iframe, so it is not an instance of this window's HTMLElement.
  if (!start || typeof (start as HTMLElement).click !== 'function') throw new Error('Start the tour is missing.');
  (start as HTMLElement).click();
  await waitFor(() => Boolean(walkthroughRoot(doc).querySelector('awt-card')?.shadowRoot?.querySelector('article')), 'The strategy card did not open.');
}

function crushedFitLabels(doc: Document): string[] {
  const card = walkthroughRoot(doc).querySelector('awt-card');
  if (!card?.shadowRoot) return [];
  return [...card.shadowRoot.querySelectorAll('.fit th')]
    .filter((th) => th.clientWidth > 0 && th.clientWidth < 80)
    .map((th) => (th.textContent ?? '').trim());
}

function headingTermLinks(doc: Document): string[] {
  const root = walkthroughRoot(doc);
  const hosts = [root.querySelector('awt-intro'), root.querySelector('awt-card')].filter(Boolean);
  return hosts.flatMap((host) =>
    [...(host!.shadowRoot?.querySelectorAll('h1 awt-term, h1 .term, h2 awt-term, h2 .term') ?? [])].map(
      (el) => (el.textContent ?? '').trim(),
    ),
  );
}

async function expectNoOverflow(label: string) {
  const doc = viewerDocument();
  expect(findOverflows(doc), `${label} overflow`).toEqual([]);
  expect(tagsOutsideViewport(doc), `${label} tags`).toEqual([]);
  expect(crushedFitLabels(doc), `${label} fit labels`).toEqual([]);
  expect(headingTermLinks(doc), `${label} heading links`).toEqual([]);
}

beforeEach(() => {
  document.body.style.margin = '0';
});

afterEach(() => {
  frame?.remove();
});

describe('viewer overflow', () => {
  test.each(WIDTHS)('intro text stays inside a %ipx viewport', async (width) => {
    await page.viewport(width, 900);
    await openViewer();
    await expectNoOverflow(`intro at ${width}px`);
    if (SCREENSHOTS && (width === 480 || width === 1200)) {
      await expect(page).toMatchScreenshot(`intro-${width}`);
    }
  });

  test.each(WIDTHS)('card text stays inside a %ipx viewport', async (width) => {
    await page.viewport(width, 900);
    await openViewer();
    await startTour(viewerDocument());
    await expectNoOverflow(`card at ${width}px`);
    if (SCREENSHOTS && (width === 360 || width === 480)) {
      if (width === 360) {
        viewerDocument()
          .querySelector('awt-app')
          ?.shadowRoot?.querySelector('awt-card')
          ?.shadowRoot?.querySelector('.fit')
          ?.scrollIntoView({ block: 'start' });
      }
      await expect(page).toMatchScreenshot(`card-${width}`);
    }
  });

  test('hovering a glossary term opens its definition popover', async () => {
    await page.viewport(960, 900);
    await openViewer();
    const intro = walkthroughRoot(viewerDocument()).querySelector('awt-intro');
    const term = intro?.shadowRoot?.querySelector('awt-term');
    const anchor = term?.shadowRoot?.querySelector('.term');
    const popover = term?.shadowRoot?.querySelector('.definition');
    expect(anchor?.textContent?.trim()).toBe('sitlu-core');
    expect(popover?.matches(':popover-open')).toBe(false);
    anchor?.dispatchEvent(new MouseEvent('mouseenter', { bubbles: true }));
    await waitFor(() => Boolean(popover?.matches(':popover-open')), 'The definition popover did not open.');
    expect(popover?.textContent?.trim()).toBe('The package that stores manuscript order and applies project list changes.');
    const box = popover!.getBoundingClientRect();
    expect(box.width).toBeGreaterThan(0);
    expect(box.bottom).toBeLessThanOrEqual(viewerDocument().defaultView!.innerHeight + 1);
    anchor?.dispatchEvent(new MouseEvent('mouseleave', { bubbles: true }));
    await waitFor(() => !popover?.matches(':popover-open'), 'The definition popover did not close.');
  });
});
