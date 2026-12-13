import type { ViewerData } from '@awt/schema';

export type { ViewerData };

export const DATA_PLACEHOLDER = '<script id="awt-data" type="application/json">null</script>';

/** Fills the viewer's single-file HTML template with a walkthrough. */
export function walkthroughToHtml(template: string, data: ViewerData): string {
  if (!template.includes(DATA_PLACEHOLDER)) {
    throw new Error('The viewer template has no data placeholder. Rebuild @awt/viewer.');
  }
  const json = JSON.stringify(data)
    .replace(/</g, '\\u003c')
    .split(String.fromCharCode(0x2028)).join('\\u2028')
    .split(String.fromCharCode(0x2029)).join('\\u2029');
  const title = data.walkthrough.title.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  return template
    .replace(DATA_PLACEHOLDER, () => `<script id="awt-data" type="application/json">${json}</script>`)
    .replace(/<title>[^<]*<\/title>/, () => `<title>${title}</title>`);
}
