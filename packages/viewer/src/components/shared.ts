import { css } from '@microsoft/fast-element';
import { slugify } from '@awt/schema';
import type { HostAction } from '../host.js';
import type { Layout, Order } from '../store.js';

/** Id of the definition block for an italic code-object name. */
export function termAnchor(term: string): string {
  return `term-${slugify(term)}`;
}

/** Components talk to the app through these DOM events. All bubble and cross shadow roots. */
export interface AwtEvents {
  'awt-select': { id: string };
  'awt-move': { delta: 1 | -1 };
  'awt-order': { order: Order };
  'awt-action': HostAction;
  'awt-node': { diagramId: string; nodeId: string };
  'awt-node-view': { show: boolean };
  'awt-layout': { key: string; layout: Layout };
  'awt-term': { term: string };
}

export function emit<K extends keyof AwtEvents>(from: HTMLElement, name: K, detail: AwtEvents[K]) {
  from.dispatchEvent(new CustomEvent(name, { detail, bubbles: true, composed: true }));
}

export const baseStyles = css`
  :host {
    box-sizing: border-box;
    font-family: var(--awt-font);
    font-size: var(--awt-size);
    color: var(--awt-fg);
  }
  *,
  *::before,
  *::after {
    box-sizing: inherit;
  }
  button {
    font: inherit;
    color: inherit;
    background: none;
    border: 1px solid var(--awt-border);
    border-radius: 4px;
    padding: 3px 9px;
    cursor: pointer;
  }
  button:hover:not(:disabled) {
    background: var(--awt-hover);
  }
  button:disabled {
    opacity: 0.45;
    cursor: default;
  }
  button:focus-visible,
  a:focus-visible,
  select:focus-visible {
    outline: 1px solid var(--awt-accent);
    outline-offset: 1px;
  }
  button.primary {
    background: var(--awt-button);
    color: var(--awt-button-fg);
    border-color: transparent;
    padding: 6px 16px;
    font-weight: 600;
  }
  button.primary:hover:not(:disabled) {
    background: var(--awt-button);
    filter: brightness(1.12);
  }
  a {
    color: var(--awt-link);
  }
  button.term {
    display: inline;
    border: none;
    background: transparent;
    padding: 0;
    font: inherit;
    font-style: italic;
    color: inherit;
    cursor: help;
    text-decoration: underline dotted;
    text-underline-offset: 2px;
  }
  button.term:hover:not(:disabled) {
    background: transparent;
    color: var(--awt-link);
  }
  .terms {
    margin-top: 22px;
  }
  .terms dl {
    margin: 0;
  }
  .terms dl > div {
    margin: 0 0 10px;
  }
  .terms dt {
    font-style: italic;
    font-weight: 600;
  }
  .terms dd {
    margin: 2px 0 0;
    color: var(--awt-muted);
  }
  code,
  .mono {
    font-family: var(--awt-mono);
    font-size: 0.92em;
  }
  .tag {
    display: inline-block;
    padding: 0 6px;
    border: 1px solid var(--awt-border);
    border-radius: 999px;
    font-size: 0.82em;
    line-height: 1.6;
    color: var(--awt-muted);
    white-space: nowrap;
  }
  .tag.breaking {
    color: var(--awt-removed);
    border-color: var(--awt-removed);
  }
  .tag.migration-required {
    color: var(--awt-modified);
    border-color: var(--awt-modified);
  }
  .tag.added {
    color: var(--awt-added);
    border-color: var(--awt-added);
  }
  .tag.modified {
    color: var(--awt-modified);
    border-color: var(--awt-modified);
  }
  .tag.removed {
    color: var(--awt-removed);
    border-color: var(--awt-removed);
  }
  h1,
  h2,
  h3,
  p {
    margin: 0;
  }
  .muted {
    color: var(--awt-muted);
  }
`;

export const BACK_COMPAT_LABEL: Record<string, string> = {
  compatible: 'compatible',
  breaking: 'breaking',
  'migration-required': 'migration',
  unknown: 'compat unknown',
};
