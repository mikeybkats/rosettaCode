import { FASTElement, css, html, observable, ref, repeat, when } from '@microsoft/fast-element';
import cytoscape, { type Core, type ElementDefinition, type StylesheetJson } from 'cytoscape';
import { formatRef, shortSha, type Diagram, type DiagramNode, type Range } from '@awt/schema';
import { buildGraphModel, focusedNodes, groupNodeId, layoutKey, type GraphModel } from '../graph.js';
import { LAYOUT_VERSION, directionFor, edgeLabelSize, layoutGraph } from '../layout.js';
import type { Layout } from '../store.js';
import { sequenceSvg } from './sequence.js';
import { baseStyles, emit } from './shared.js';

interface Theme {
  bg: string;
  fg: string;
  muted: string;
  border: string;
  accent: string;
  font: string;
  status: Record<string, string>;
}

let probe: CanvasRenderingContext2D | null = null;

/** Resolves any CSS colour to [r, g, b] by painting it. */
function rgb(color: string): [number, number, number] {
  probe ??= document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  if (!probe) return [128, 128, 128];
  probe.clearRect(0, 0, 1, 1);
  probe.fillStyle = '#808080';
  probe.fillStyle = color;
  probe.fillRect(0, 0, 1, 1);
  const [r = 128, g = 128, b = 128] = probe.getImageData(0, 0, 1, 1).data;
  return [r, g, b];
}

function mix(a: string, b: string, amount: number): string {
  const x = rgb(a);
  const y = rgb(b);
  const channel = (i: 0 | 1 | 2) => Math.round(x[i] * amount + y[i] * (1 - amount));
  return `rgb(${channel(0)}, ${channel(1)}, ${channel(2)})`;
}

const MIN_ZOOM = 0.2;
const MAX_ZOOM = 4;
/** A diagram never opens smaller than this; a bigger one opens partly off-screen and is panned. */
const READABLE_ZOOM = 0.75;
/** A small diagram is not blown up past this when it opens or is fitted. */
const OPEN_MAX_ZOOM = 1.25;
const PAD = 24;
const ZOOM_STEP = 1.25;

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

interface Point {
  x: number;
  y: number;
}

/** Start of the view along one axis: centred if the content fits, else aligned to its start. */
const place = (start: number, size: number, room: number) => (size <= room - 2 * PAD ? (room - size) / 2 - start : PAD - start);

const labelNodeId = (edgeId: string) => `label:${edgeId}`;

/**
 * Data that makes Cytoscape draw an edge along the path the layout routed: from its start point
 * on the source node, through each bend, to its end point on the target node. Cytoscape describes
 * a bend by how far along the start-to-end line it is (weight) and how far off it (distance).
 * The `edge[se]` and `edge[sd]` rules in the stylesheet read these fields.
 */
function routeData(route: Point[] | undefined, source: Point | undefined, target: Point | undefined): Record<string, string> | null {
  if (!route || route.length < 2 || !source || !target) return null;
  const start = route[0]!;
  const end = route[route.length - 1]!;
  const bends = route.slice(1, -1);
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const length = Math.hypot(dx, dy);
  const ends = { se: `${start.x - source.x}px ${start.y - source.y}px`, te: `${end.x - target.x}px ${end.y - target.y}px` };
  if (bends.length === 0 || length === 0) return ends;
  return {
    ...ends,
    sw: bends.map((p) => ((p.x - start.x) * dx + (p.y - start.y) * dy) / (length * length)).join(' '),
    sd: bends.map((p) => ((p.x - start.x) * -dy + (p.y - start.y) * dx) / length).join(' '),
  };
}

const strike = (text: string) => [...text].map((ch) => ch + String.fromCharCode(0x336)).join('');

function stylesheet(theme: Theme): StylesheetJson {
  const statusRules = Object.entries(theme.status).flatMap(([status, color]) => [
    {
      selector: `node[status = "${status}"]`,
      style: { 'border-color': color, 'background-color': mix(color, theme.bg, status === 'unchanged' ? 0.06 : 0.16) },
    },
    { selector: `edge[status = "${status}"]`, style: { 'line-color': color, 'target-arrow-color': color } },
  ]);
  return [
    {
      selector: 'node',
      style: {
        shape: 'round-rectangle',
        label: 'data(text)',
        'text-wrap': 'wrap',
        'text-valign': 'center',
        'text-halign': 'center',
        'font-family': theme.font,
        'font-size': 12,
        'line-height': 1.25,
        color: theme.fg,
        'border-width': 1.5,
        'border-color': theme.border,
        'background-color': theme.bg,
      },
    },
    { selector: 'node[width]', style: { width: 'data(width)', height: 'data(height)' } },
    { selector: 'node[type = "class"]', style: { shape: 'rectangle' } },
    { selector: 'node[type = "interface"]', style: { shape: 'rectangle', 'border-style': 'double', 'border-width': 4 } },
    { selector: 'node[type = "function"]', style: { shape: 'round-rectangle', 'corner-radius': 18 } as never },
    { selector: 'node[type = "service"]', style: { shape: 'hexagon' } },
    { selector: 'node[type = "datastore"]', style: { shape: 'barrel' } },
    { selector: 'node[type = "external"]', style: { shape: 'cut-rectangle' } },
    { selector: 'node[type = "actor"]', style: { shape: 'ellipse' } },
    { selector: 'node[type = "group"]', style: { shape: 'round-rectangle', 'border-style': 'dashed', 'border-width': 2 } },
    ...statusRules,
    { selector: 'node[status = "removed"]', style: { 'border-style': 'dashed' } },
    {
      selector: 'node.box',
      style: {
        shape: 'round-rectangle',
        label: 'data(text)',
        'text-valign': 'top',
        'text-halign': 'center',
        'text-margin-y': -4,
        'font-size': 11,
        color: theme.muted,
        'background-color': theme.fg,
        'background-opacity': 0.04,
        'border-width': 1,
        'border-style': 'dashed',
        'border-color': theme.border,
        padding: '14px',
      } as never,
    },
    {
      selector: 'node.edge-label',
      style: {
        shape: 'round-rectangle',
        label: 'data(text)',
        width: 'data(w)',
        height: 'data(h)',
        'font-size': 10.5,
        color: theme.muted,
        'background-color': theme.bg,
        'background-opacity': 1,
        'border-width': 0,
        events: 'no',
      },
    },
    {
      selector: 'edge',
      style: {
        width: 1.5,
        'curve-style': 'bezier',
        'target-arrow-shape': 'triangle',
        'arrow-scale': 1.1,
        label: 'data(label)',
        'font-family': theme.font,
        'font-size': 10,
        color: theme.muted,
        'text-background-color': theme.bg,
        'text-background-opacity': 0.9,
        'text-background-padding': '2px',
        'text-rotation': 'autorotate',
      },
    },
    // Edges the layout routed: fixed end points, and right-angle bends with rounded corners.
    { selector: 'edge[se]', style: { 'curve-style': 'straight', 'source-endpoint': 'data(se)', 'target-endpoint': 'data(te)' } },
    {
      selector: 'edge[sd]',
      style: { 'curve-style': 'round-segments', 'segment-radius': 10, 'edge-distances': 'endpoints', 'segment-weights': 'data(sw)', 'segment-distances': 'data(sd)' } as never,
    },
    { selector: 'edge[status = "removed"]', style: { 'line-style': 'dashed' } },
    { selector: 'edge[kind = "implements"]', style: { 'line-style': 'dashed', 'target-arrow-fill': 'hollow' } },
    { selector: 'edge[kind = "extends"]', style: { 'target-arrow-fill': 'hollow' } },
    { selector: '.dim', style: { opacity: 0.4 } },
    { selector: 'node.focus', style: { 'border-width': 3, 'font-weight': 'bold' } },
    { selector: 'edge.focus', style: { width: 2.5 } },
    { selector: 'node.selected', style: { 'underlay-color': theme.accent, 'underlay-opacity': 0.25, 'underlay-padding': 6 } as never },
  ] as StylesheetJson;
}

/**
 * `<awt-diagram>`: one shared diagram. Cytoscape.js draws it, ELK lays it out. The active card's
 * focus nodes are highlighted and the rest dimmed, so the reader keeps one mental map while
 * stepping through cards. Clicking a node emits `awt-node` and shows links to its file and commits.
 */
export class AwtDiagram extends FASTElement {
  declare diagram: Diagram | null;
  declare diagrams: Diagram[];
  declare focusIds: string[];
  declare range: Range | null;
  declare layouts: Record<string, Layout>;
  declare selected: DiagramNode | null;
  declare canOpen: boolean;
  declare canDiff: boolean;
  /** Current zoom, 1 = 100%. Shown in the toolbar. */
  declare zoomLevel: number;

  canvas!: HTMLDivElement;
  lanes!: HTMLDivElement;

  private cy: Core | null = null;
  private model: GraphModel | null = null;
  private expanded = new Set<string>();
  private routes: Layout['routes'] = {};
  private token = 0;
  private resize: ResizeObserver | null = null;
  private themeWatch: MutationObserver | null = null;
  private media: MediaQueryList | null = null;
  private readonly onTheme = () => this.restyle();
  /** True once the reader has zoomed or panned; from then on a resize keeps their view. */
  private touched = false;
  private hovered = false;
  private suppressClick = false;
  /** Pan and zoom of a sequence diagram (Cytoscape keeps its own for the other kinds). */
  private view = { x: 0, y: 0, k: 1 };
  private sequenceSize = { width: 0, height: 0 };

  /** Like Figma: pinch or ctrl/cmd + wheel zooms at the pointer, a plain wheel or two-finger scroll pans. */
  private readonly onWheel = (event: WheelEvent) => {
    event.preventDefault();
    const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 400 : 1;
    if (event.ctrlKey || event.metaKey) {
      const box = (event.currentTarget as HTMLElement).getBoundingClientRect();
      const delta = clamp(event.deltaY * unit, -30, 30);
      this.zoomTo(this.zoomLevel * Math.exp(-delta * 0.01), { x: event.clientX - box.left, y: event.clientY - box.top });
      return;
    }
    let dx = event.deltaX * unit;
    let dy = event.deltaY * unit;
    if (event.shiftKey && dx === 0) [dx, dy] = [dy, 0];
    this.panBy(-dx, -dy);
  };

  private readonly onCanvasDown = () => {
    this.canvas.classList.add('panning');
    window.addEventListener('pointerup', () => this.canvas.classList.remove('panning'), { once: true });
  };

  /** Drag anywhere on a sequence diagram to move it. A drag does not count as a click. */
  private readonly onLaneDown = (event: PointerEvent) => {
    if (event.button !== 0) return;
    const start = { x: event.clientX, y: event.clientY };
    let last = start;
    let moved = false;
    const move = (e: PointerEvent) => {
      if (!moved && Math.hypot(e.clientX - start.x, e.clientY - start.y) < 4) return;
      moved = true;
      this.lanes.classList.add('panning');
      this.panBy(e.clientX - last.x, e.clientY - last.y);
      last = { x: e.clientX, y: e.clientY };
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      this.lanes.classList.remove('panning');
      this.suppressClick = moved;
      setTimeout(() => (this.suppressClick = false));
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  };

  private readonly onEnter = () => (this.hovered = true);
  private readonly onLeave = () => (this.hovered = false);

  /** While the pointer is over the diagram: + and - zoom, Shift+0 is 100%, Shift+1 fits. */
  private readonly onZoomKey = (event: KeyboardEvent) => {
    if (!this.hovered || event.ctrlKey || event.metaKey || event.altKey) return;
    if ((event.target as HTMLElement).matches?.('input, textarea, select')) return;
    if (event.key === '+' || event.key === '=') this.zoomIn();
    else if (event.key === '-' || event.key === '_') this.zoomOut();
    else if (event.shiftKey && event.code === 'Digit0') this.zoomActual();
    else if (event.shiftKey && event.code === 'Digit1') this.fit();
    else return;
    event.preventDefault();
  };

  connectedCallback() {
    super.connectedCallback();
    this.zoomLevel ??= 1;
    this.resize = new ResizeObserver(() => {
      this.cy?.resize();
      if (!this.touched) this.home();
    });
    this.resize.observe(this.canvas);
    this.resize.observe(this.lanes);
    this.canvas.addEventListener('wheel', this.onWheel, { passive: false });
    this.lanes.addEventListener('wheel', this.onWheel, { passive: false });
    this.canvas.addEventListener('pointerdown', this.onCanvasDown);
    this.lanes.addEventListener('pointerdown', this.onLaneDown);
    this.addEventListener('pointerenter', this.onEnter);
    this.addEventListener('pointerleave', this.onLeave);
    window.addEventListener('keydown', this.onZoomKey);
    // VS Code swaps theme classes on <body>; a browser flips prefers-color-scheme.
    this.themeWatch = new MutationObserver(this.onTheme);
    this.themeWatch.observe(document.body, { attributes: true, attributeFilter: ['class', 'data-vscode-theme-id'] });
    this.media = window.matchMedia('(prefers-color-scheme: dark)');
    this.media.addEventListener('change', this.onTheme);
    void this.render();
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    this.token++;
    this.resize?.disconnect();
    this.canvas.removeEventListener('wheel', this.onWheel);
    this.lanes.removeEventListener('wheel', this.onWheel);
    this.canvas.removeEventListener('pointerdown', this.onCanvasDown);
    this.lanes.removeEventListener('pointerdown', this.onLaneDown);
    this.removeEventListener('pointerenter', this.onEnter);
    this.removeEventListener('pointerleave', this.onLeave);
    window.removeEventListener('keydown', this.onZoomKey);
    this.themeWatch?.disconnect();
    this.media?.removeEventListener('change', this.onTheme);
    this.cy?.destroy();
    this.cy = null;
  }

  diagramChanged(previous: Diagram | null, next: Diagram | null) {
    if (previous?.id !== next?.id) {
      this.expanded = new Set();
      this.selected = null;
    }
    if (this.$fastController.isConnected) void this.render();
  }

  focusIdsChanged() {
    if (!this.$fastController.isConnected) return;
    if (this.diagram?.kind === 'sequence') {
      this.drawSequence();
    } else {
      this.applyFocus();
      this.revealFocus(true);
    }
  }

  get isSequence(): boolean {
    return this.diagram?.kind === 'sequence';
  }

  get selectedRef(): string {
    return this.selected?.file ? formatRef(this.selected.file, this.selected.lines) : '';
  }

  get commitLabels(): { sha: string; short: string }[] {
    return (this.selected?.commits ?? []).map((sha) => ({ sha, short: shortSha(sha) }));
  }

  private theme(): Theme {
    const style = getComputedStyle(this);
    const get = (name: string, fallback: string) => style.getPropertyValue(name).trim() || fallback;
    return {
      bg: get('--awt-bg', '#ffffff'),
      fg: get('--awt-fg', '#1f2328'),
      muted: get('--awt-muted', '#59636e'),
      border: get('--awt-border', '#d1d9e0'),
      accent: get('--awt-accent', '#0969da'),
      font: get('--awt-font', 'sans-serif'),
      status: {
        added: get('--awt-added', '#1a7f37'),
        modified: get('--awt-modified', '#9a6700'),
        removed: get('--awt-removed', '#cf222e'),
        unchanged: get('--awt-unchanged', '#818b98'),
      },
    };
  }

  private restyle() {
    this.cy?.style(stylesheet(this.theme()));
  }

  private async render() {
    const diagram = this.diagram;
    const token = ++this.token;
    this.removeAttribute('data-ready');
    this.cy?.destroy();
    this.cy = null;
    this.model = null;
    this.touched = false;
    this.sequenceSize = { width: 0, height: 0 };
    if (!diagram) return;

    if (diagram.kind === 'sequence') {
      this.drawSequence();
      this.home();
      this.setAttribute('data-ready', '');
      return;
    }

    const model = buildGraphModel(diagram, this.expanded);
    const direction = directionFor(diagram.kind, this.canvas.getBoundingClientRect());
    const key = `${layoutKey(model)}:${direction}:${LAYOUT_VERSION}`;
    let layout = this.layouts?.[key];
    if (!layout?.nodes) {
      layout = await layoutGraph(model, direction);
      if (token !== this.token) return; // a newer render started while ELK was working
      emit(this, 'awt-layout', { key, layout });
    }
    const { nodes: positions, routes, labels } = layout;
    this.routes = routes;

    const elements: ElementDefinition[] = [
      ...model.groups.map((group) => ({
        data: { id: groupNodeId(group.id), text: group.collapsible ? `${group.label} (click to collapse)` : group.label, groupId: group.id },
        classes: 'box',
        pannable: true,
      })),
      ...model.nodes.map((node) => {
        const title = node.status === 'removed' ? strike(node.label) : node.label;
        return {
          data: { ...node, text: node.sub ? `${title}\n${node.sub}` : title },
          position: positions[node.id] ?? { x: 0, y: 0 },
          // Nodes can't be moved, so dragging one moves the whole diagram, like dragging the background.
          pannable: true,
        };
      }),
      ...model.edges.map((edge) => {
        const route = routeData(routes[edge.id], positions[edge.from], positions[edge.to]);
        // A routed edge's label is drawn as its own element, at the spot the layout kept clear for it.
        const placed = route !== null && labels[edge.id] !== undefined;
        return { data: { ...edge, ...route, label: placed ? '' : edge.label, source: edge.from, target: edge.to } };
      }),
      ...model.edges
        .filter((edge) => edge.label && routes[edge.id] && labels[edge.id])
        .map((edge) => {
          const { width, height } = edgeLabelSize(edge.label);
          return { data: { id: labelNodeId(edge.id), text: edge.label, w: width, h: height }, position: labels[edge.id]!, classes: 'edge-label', pannable: true };
        }),
    ];

    this.model = model;
    const cy = cytoscape({
      container: this.canvas,
      elements,
      layout: { name: 'preset' },
      style: stylesheet(this.theme()),
      minZoom: MIN_ZOOM,
      maxZoom: MAX_ZOOM,
      autoungrabify: true,
      boxSelectionEnabled: false,
      // The wheel is handled in onWheel, so that a plain wheel pans and only pinch or ctrl + wheel zooms.
      userZoomingEnabled: false,
    });
    this.cy = cy;
    cy.on('zoom', () => (this.zoomLevel = cy.zoom()));
    cy.on('dragpan', () => (this.touched = true));

    cy.on('tap', 'node', (event) => {
      const data = event.target.data() as { id: string; groupId?: string; members?: string[] };
      if (data.groupId) {
        // A collapsed group expands; an expanded group's box collapses again.
        if (this.expanded.has(data.groupId)) this.expanded.delete(data.groupId);
        else this.expanded.add(data.groupId);
        void this.render();
        return;
      }
      this.pick(data.id);
    });
    cy.on('tap', (event) => {
      if (event.target === cy) this.selected = null;
      this.markSelected();
    });
    cy.on('mouseover', 'node', () => this.canvas.classList.add('over-node'));
    cy.on('mouseout', 'node', () => this.canvas.classList.remove('over-node'));

    this.applyFocus();
    this.home();
    this.setAttribute('data-ready', '');
  }

  private pick(nodeId: string) {
    const diagram = this.diagram;
    if (!diagram) return;
    this.selected = diagram.nodes.find((n) => n.id === nodeId) ?? null;
    this.markSelected();
    emit(this, 'awt-node', { diagramId: diagram.id, nodeId });
  }

  private markSelected() {
    this.cy?.nodes().removeClass('selected');
    if (this.selected) this.cy?.getElementById(this.selected.id).addClass('selected');
    if (this.isSequence) this.drawSequence();
  }

  private applyFocus() {
    const { cy, model, diagram } = this;
    if (!cy || !model || !diagram) return;
    const focus = new Set([...focusedNodes(diagram, this.focusIds ?? [])].map((id) => model.shownAs[id] ?? id));
    cy.batch(() => {
      cy.nodes().forEach((node) => {
        if (node.hasClass('box') || node.hasClass('edge-label')) return;
        const lit = focus.has(node.id());
        node.toggleClass('focus', lit).toggleClass('dim', !lit);
      });
      cy.edges().forEach((edge) => {
        const lit = focus.has(edge.source().id()) && focus.has(edge.target().id());
        const near = focus.has(edge.source().id()) || focus.has(edge.target().id());
        edge.toggleClass('focus', lit).toggleClass('dim', !near);
        cy.getElementById(labelNodeId(edge.id())).toggleClass('dim', !near);
      });
    });
    this.setAttribute('data-focus', [...focus].sort().join(' '));
  }

  private drawSequence() {
    const diagram = this.diagram;
    if (!diagram || !this.lanes) return;
    const focus = focusedNodes(diagram, this.focusIds ?? []);
    this.lanes.innerHTML = sequenceSvg(diagram, focus, this.selected?.id ?? null);
    const svg = this.lanes.querySelector('svg');
    this.sequenceSize = { width: Number(svg?.getAttribute('width')) || 0, height: Number(svg?.getAttribute('height')) || 0 };
    this.applyView();
    this.setAttribute('data-focus', [...focus].sort().join(' '));
  }

  onLaneClick(event: Event) {
    const target = (event.target as Element).closest('[data-node]');
    if (target && !this.suppressClick) this.pick(target.getAttribute('data-node')!);
  }

  onLaneKey(event: KeyboardEvent) {
    if (event.key === 'Enter' || event.key === ' ') this.onLaneClick(event);
    return true;
  }

  /**
   * What is drawn, in diagram coordinates: each node's box, each edge label's box, and the points
   * each edge passes through beside the route the layout asked for. Used by tests and tooling.
   */
  geometry() {
    const cy = this.cy;
    if (!cy) return null;
    const box = (node: { boundingBox(options: object): { x1: number; y1: number; x2: number; y2: number } }) => {
      const { x1, y1, x2, y2 } = node.boundingBox({ includeLabels: false, includeOverlays: false, includeUnderlays: false });
      return { x1, y1, x2, y2 };
    };
    return {
      nodes: cy.nodes().filter((n) => !n.hasClass('box') && !n.hasClass('edge-label')).map((n) => ({ id: n.id(), ...box(n) })),
      labels: cy.nodes('.edge-label').map((n) => ({ id: n.id(), ...box(n) })),
      edges: cy.edges().map((e) => ({
        id: e.id(),
        from: e.source().id(),
        to: e.target().id(),
        drawn: [e.sourceEndpoint(), ...(e.segmentPoints() ?? []), e.targetEndpoint()].map((p) => ({ x: p.x, y: p.y })),
        route: this.routes[e.id()] ?? null,
      })),
    };
  }

  /** Viewport coordinates of a node's centre, or null if it isn't drawn. Used by tests and tooling. */
  nodePoint(id: string): { x: number; y: number } | null {
    const node = this.cy?.getElementById(this.model?.shownAs[id] ?? id);
    if (!node || node.empty()) return null;
    const point = node.renderedPosition();
    const box = this.canvas.getBoundingClientRect();
    return { x: box.left + point.x, y: box.top + point.y };
  }

  /** Positions a sequence diagram's SVG. It is resized rather than scaled, so it stays sharp. */
  private applyView() {
    const svg = this.lanes?.querySelector('svg');
    if (!svg) return;
    const { x, y, k } = this.view;
    svg.style.width = `${this.sequenceSize.width * k}px`;
    svg.style.height = `${this.sequenceSize.height * k}px`;
    svg.style.transform = `translate(${x}px, ${y}px)`;
    this.zoomLevel = k;
  }

  /**
   * The opening view: the whole diagram if it is readable at that size. A larger diagram opens at
   * a readable zoom from its top-left corner, moved to show the active card's nodes.
   */
  private home() {
    if (this.isSequence) {
      const { width } = this.sequenceSize;
      const box = this.lanes.getBoundingClientRect();
      if (!width || !box.width) return;
      const k = clamp((box.width - 2 * PAD) / width, READABLE_ZOOM, 1);
      this.view = { k, x: place(0, width * k, box.width), y: PAD };
      this.applyView();
    } else if (this.cy) {
      const cy = this.cy;
      if (!cy.width() || !cy.height()) return;
      cy.stop();
      cy.fit(undefined, PAD);
      cy.zoom(clamp(cy.zoom(), READABLE_ZOOM, OPEN_MAX_ZOOM));
      this.panToShow(cy.elements(), false);
      this.revealFocus(false);
    }
    this.touched = false;
  }

  /** Moves the view, without zooming, so the elements are centred, or start at the top-left if they don't fit. */
  private panToShow(eles: { empty(): boolean; boundingBox(): { x1: number; y1: number; w: number; h: number } }, animate: boolean) {
    const cy = this.cy;
    if (!cy || eles.empty()) return;
    const box = eles.boundingBox();
    const zoom = cy.zoom();
    const pan = { x: place(box.x1 * zoom, box.w * zoom, cy.width()), y: place(box.y1 * zoom, box.h * zoom, cy.height()) };
    cy.stop();
    if (animate && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) cy.animate({ pan, duration: 200 });
    else cy.pan(pan);
  }

  /** If the active card's nodes are not all in view, moves the diagram to show them. */
  private revealFocus(animate: boolean) {
    const cy = this.cy;
    if (!cy) return;
    const lit = cy.nodes('.focus');
    if (lit.empty()) return;
    const box = lit.boundingBox();
    const seen = cy.extent();
    if (box.x1 >= seen.x1 && box.x2 <= seen.x2 && box.y1 >= seen.y1 && box.y2 <= seen.y2) return;
    this.panToShow(lit, animate);
  }

  private zoomTo(level: number, at?: Point) {
    const k = clamp(level, MIN_ZOOM, MAX_ZOOM);
    this.touched = true;
    if (this.isSequence) {
      const box = this.lanes.getBoundingClientRect();
      const point = at ?? { x: box.width / 2, y: box.height / 2 };
      const ratio = k / this.view.k;
      this.view = { k, x: point.x - (point.x - this.view.x) * ratio, y: point.y - (point.y - this.view.y) * ratio };
      this.applyView();
    } else if (this.cy) {
      this.cy.stop();
      this.cy.zoom({ level: k, renderedPosition: at ?? { x: this.cy.width() / 2, y: this.cy.height() / 2 } });
    }
  }

  private panBy(dx: number, dy: number) {
    this.touched = true;
    if (this.isSequence) {
      this.view = { ...this.view, x: this.view.x + dx, y: this.view.y + dy };
      this.applyView();
    } else {
      this.cy?.stop();
      this.cy?.panBy({ x: dx, y: dy });
    }
  }

  zoomIn() {
    this.zoomTo(this.zoomLevel * ZOOM_STEP);
  }

  zoomOut() {
    this.zoomTo(this.zoomLevel / ZOOM_STEP);
  }

  zoomActual() {
    this.zoomTo(1);
  }

  get zoomPercent(): string {
    return `${Math.round((this.zoomLevel ?? 1) * 100)}%`;
  }

  /** Shows the whole diagram, however small that makes it. */
  fit() {
    this.touched = true;
    if (this.isSequence) {
      const { width, height } = this.sequenceSize;
      const box = this.lanes.getBoundingClientRect();
      if (!width || !box.width) return;
      const k = clamp(Math.min((box.width - 2 * PAD) / width, (box.height - 2 * PAD) / height), MIN_ZOOM, OPEN_MAX_ZOOM);
      this.view = { k, x: (box.width - width * k) / 2, y: (box.height - height * k) / 2 };
      this.applyView();
    } else if (this.cy) {
      this.cy.stop();
      this.cy.fit(undefined, PAD);
      if (this.cy.zoom() > OPEN_MAX_ZOOM) {
        this.cy.zoom(OPEN_MAX_ZOOM);
        this.cy.center();
      }
    }
  }

  choose(event: Event) {
    emit(this, 'awt-diagram', { id: (event.target as HTMLSelectElement).value });
  }

  openFile() {
    const node = this.selected;
    if (!node?.file || !this.range) return;
    // A removed node only exists on the base side.
    const commit = node.status === 'removed' ? this.range.baseSha : this.range.headSha;
    emit(this, 'awt-action', { type: 'openRef', file: node.file, commit, ...(node.lines ? { lines: node.lines } : {}) });
  }

  openRangeDiff() {
    if (this.selected?.file) emit(this, 'awt-action', { type: 'openRangeDiff', file: this.selected.file });
  }

  openCommit(sha: string) {
    const file = this.selected?.file;
    emit(this, 'awt-action', file ? { type: 'openCommitDiff', file, commit: sha } : { type: 'openCommit', commit: sha });
  }
}
for (const name of ['diagram', 'diagrams', 'focusIds', 'range', 'layouts', 'selected', 'canOpen', 'canDiff', 'zoomLevel']) observable(AwtDiagram.prototype, name);

AwtDiagram.define({
  name: 'awt-diagram',
  template: html<AwtDiagram>`
    <div class="head">
      ${when(
        (x) => (x.diagrams?.length ?? 0) > 1,
        html<AwtDiagram>`<select aria-label="Diagram" @change="${(x, c) => x.choose(c.event)}">
          ${repeat(
            (x) => x.diagrams,
            html<Diagram, AwtDiagram>`<option value="${(d) => d.id}" ?selected="${(d, c) => d.id === c.parent.diagram?.id}">${(d) => d.title}</option>`,
          )}
        </select>`,
        html<AwtDiagram>`<strong class="title">${(x) => x.diagram?.title}</strong>`,
      )}
      <span class="tag">${(x) => x.diagram?.kind}</span>
      <span class="legend" aria-label="Legend">
        <span class="key added">added</span><span class="key modified">modified</span><span class="key removed">removed</span
        ><span class="key unchanged">unchanged</span>
      </span>
      <span class="zoom" role="group" aria-label="Zoom">
        <button @click="${(x) => x.zoomOut()}" title="Zoom out (-)" aria-label="Zoom out">−</button>
        <button class="level" @click="${(x) => x.zoomActual()}" title="Zoom to 100% (Shift+0)" aria-label="Zoom to 100%">${(x) => x.zoomPercent}</button>
        <button @click="${(x) => x.zoomIn()}" title="Zoom in (+)" aria-label="Zoom in">+</button>
        <button @click="${(x) => x.fit()}" title="Fit the whole diagram in the panel (Shift+1)">Fit</button>
      </span>
    </div>
    <div class="canvas" ${ref('canvas')} ?hidden="${(x) => x.isSequence}"></div>
    <div
      class="lanes"
      ${ref('lanes')}
      ?hidden="${(x) => !x.isSequence}"
      @click="${(x, c) => x.onLaneClick(c.event)}"
      @keydown="${(x, c) => x.onLaneKey(c.event as KeyboardEvent)}"
    ></div>
    ${when(
      (x) => x.selected,
      html<AwtDiagram>`<div class="details">
        <span class="tag ${(x) => x.selected!.status}">${(x) => x.selected!.status}</span>
        <strong>${(x) => x.selected!.label}</strong>
        <span class="muted">${(x) => x.selected!.type}</span>
        ${when(
          (x) => x.selected!.file,
          html<AwtDiagram>`<button class="file" ?disabled="${(x) => x.canOpen === false}" @click="${(x) => x.openFile()}" title="Open this code">
              <code>${(x) => x.selectedRef}</code>
            </button>
            ${when(
              (x) => x.canDiff !== false,
              html<AwtDiagram>`<button @click="${(x) => x.openRangeDiff()}" title="Everything this branch changed in the file">branch diff</button>`,
            )}`,
          html`<span class="muted">not in this repo</span>`,
        )}
        ${when(
          (x) => x.canDiff !== false,
          html<AwtDiagram>`${repeat(
            (x) => x.commitLabels,
            html<{ sha: string; short: string }, AwtDiagram>`<button class="commit" @click="${(c, ctx) => ctx.parent.openCommit(c.sha)}" title="Show this commit">
              <code>${(c) => c.short}</code>
            </button>`,
          )}`,
        )}
      </div>`,
    )}
  `,
  styles: [
    baseStyles,
    css`
      :host {
        display: flex;
        flex-direction: column;
        height: 100%;
        min-height: 0;
        background: var(--awt-bg);
      }
      [hidden] {
        display: none !important;
      }
      .head {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 8px;
        padding: 6px 10px;
        border-bottom: 1px solid var(--awt-border);
      }
      .title {
        font-weight: 600;
      }
      select {
        font: inherit;
        color: var(--awt-fg);
        background: var(--awt-bg);
        border: 1px solid var(--awt-border);
        border-radius: 4px;
        padding: 2px 4px;
        max-width: 100%;
      }
      .legend {
        display: flex;
        gap: 10px;
        margin-left: auto;
        font-size: 0.85em;
        color: var(--awt-muted);
      }
      .key::before {
        content: '';
        display: inline-block;
        width: 9px;
        height: 9px;
        margin-right: 4px;
        border: 2px solid currentColor;
        border-radius: 2px;
        vertical-align: -1px;
      }
      .key.added::before {
        color: var(--awt-added);
      }
      .key.modified::before {
        color: var(--awt-modified);
      }
      .key.removed::before {
        color: var(--awt-removed);
        border-style: dashed;
      }
      .key.unchanged::before {
        color: var(--awt-unchanged);
      }
      .zoom {
        display: flex;
        gap: 4px;
      }
      .zoom .level {
        min-width: 4.2em;
        font-variant-numeric: tabular-nums;
      }
      /* Both surfaces are dragged with a hand, like a canvas in a design tool. */
      .canvas,
      .lanes {
        flex: 1;
        min-height: 0;
        position: relative;
        cursor: grab;
        touch-action: none;
      }
      .canvas.over-node {
        cursor: pointer;
      }
      .lanes {
        overflow: hidden;
        user-select: none;
        -webkit-user-select: none;
      }
      .canvas.panning,
      .lanes.panning,
      .lanes.panning .participant {
        cursor: grabbing;
      }
      .details {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 8px;
        padding: 7px 10px;
        border-top: 1px solid var(--awt-border);
        background: var(--awt-panel);
      }
      .details code {
        color: var(--awt-link);
      }

      /* Sequence diagram (inline SVG) */
      .lanes svg {
        display: block;
        position: absolute;
        left: 0;
        top: 0;
      }
      svg text {
        font-family: var(--awt-font);
        font-size: 12px;
        fill: var(--awt-fg);
      }
      .participant {
        cursor: pointer;
        color: var(--awt-unchanged);
      }
      .participant.added {
        color: var(--awt-added);
      }
      .participant.modified {
        color: var(--awt-modified);
      }
      .participant.removed {
        color: var(--awt-removed);
      }
      .participant rect {
        fill: color-mix(in srgb, currentColor 14%, var(--awt-bg));
        stroke: currentColor;
        stroke-width: 1.5;
      }
      .participant.focus rect {
        stroke-width: 3;
      }
      .participant.focus text {
        font-weight: 700;
      }
      .participant.selected rect {
        outline: 3px solid color-mix(in srgb, var(--awt-accent) 45%, transparent);
        outline-offset: 2px;
      }
      .participant:focus-visible {
        outline: none;
      }
      .participant:focus-visible rect {
        stroke: var(--awt-accent);
      }
      .lifeline {
        stroke: var(--awt-border);
        stroke-dasharray: 4 4;
      }
      .message {
        color: var(--awt-unchanged);
      }
      .message.added {
        color: var(--awt-added);
      }
      .message.modified {
        color: var(--awt-modified);
      }
      .message.removed {
        color: var(--awt-removed);
      }
      .message line,
      .message path {
        stroke: currentColor;
        stroke-width: 1.5;
        fill: none;
      }
      .message.return line {
        stroke-dasharray: 5 4;
      }
      .message text {
        font-size: 11px;
      }
      .dim {
        opacity: 0.3;
      }
    `,
  ],
});
