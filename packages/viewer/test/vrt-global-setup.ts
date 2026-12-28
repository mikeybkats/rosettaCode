import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { walkthroughToHtml } from '@awt/core';
import { Walkthrough } from '@awt/schema';

const here = dirname(fileURLToPath(import.meta.url));
export const PAGE = join(here, '.tmp', 'overflow.html');

/**
 * Long titles are the overflow case: section titles render as nowrap-prone tags, and the header
 * and intro heading have to wrap. The Redis example titles are too short to catch that.
 */
function overflowWalkthrough() {
  const example = JSON.parse(readFileSync(join(here, '../../../examples/redis-sessions/redis-sessions.walkthrough.json'), 'utf8'));
  example.title = 'Manuscripts store source paths, document lists change in *sitlu-core*, and the browser shell applies those lists';
  example.glossary = [{ term: 'sitlu-core', definition: 'The package that stores manuscript order and applies project list changes.' }];
  example.sections[0].title = 'A manuscript row pointed at a file, but delete and later edits treated it as a copy';
  example.sections[1].title = 'The window applied manuscript, note, set, outline, theme, and glossary rules after the host saved them';
  const intro = example.cards.find((card: { id: string }) => card.id === 'intro');
  intro.title = example.title;
  intro.problem = `${intro.problem} The store code is in *sitlu-core*.`;
  const strategy = example.cards.find((card: { id: string }) => card.id === 'strategy');
  strategy.title = 'Store manuscript order as paths, run list changes in *sitlu-core*, and apply a TypeScript copy in the browser';
  return Walkthrough.parse(example);
}

/** Builds the standalone viewer page the visual tests load. */
export default function globalSetup() {
  const template = readFileSync(join(here, '../dist/standalone/index.html'), 'utf8');
  mkdirSync(dirname(PAGE), { recursive: true });
  writeFileSync(
    PAGE,
    walkthroughToHtml(template, {
      walkthrough: overflowWalkthrough(),
      repoUrl: 'https://github.com/acme/session-service',
      repoRoot: '/work/session-service',
    }),
  );
}
