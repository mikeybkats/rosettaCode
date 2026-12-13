import ELK, { type ElkNode } from 'elkjs/lib/elk-api.js';
import elkWorkerSource from 'elkjs/lib/elk-worker.min.js?raw';
import type { DiagramKind } from '@awt/schema';
import { groupNodeId, type GraphModel } from './graph.js';
import type { Layout } from './store.js';

/** Part of the cache key for stored layouts. Bump it when the layout options change. */
export const LAYOUT_VERSION = 'v2';

let elk: InstanceType<typeof ELK> | null = null;

/**
 * ELK runs in a web worker so a big layout never blocks the cards. The worker script is inlined
 * and started from a blob URL, which works in a single-file HTML page and in a VS Code webview
 * (whose CSP allows `worker-src blob:`).
 */
function engine(): InstanceType<typeof ELK> {
  if (!elk) {
    const url = URL.createObjectURL(new Blob([elkWorkerSource], { type: 'text/javascript' }));
    elk = new ELK({ workerFactory: () => new Worker(url) });
  }
  return elk;
}

export type Direction = 'RIGHT' | 'DOWN' | 'UP';

/**
 * Layout direction comes from the diagram kind: components and dataflows read left to right,
 * class diagrams put the interface on top. Unless the pane is clearly wider than it is tall, a
 * left-to-right graph would be shrunk to fit, so it flows top to bottom there instead.
 */
export function directionFor(kind: DiagramKind, pane: { width: number; height: number }): Direction {
  if (kind === 'class') return 'UP';
  if (kind === 'state') return 'DOWN';
  return pane.width > pane.height * 1.4 ? 'RIGHT' : 'DOWN';
}

const GROUP_PADDING = '[top=40,left=26,bottom=26,right=26]';

/** Generous spacing: the reader pans and zooms, so the diagram need not fit the pane. Groups need it too; ELK options are not inherited. */
const SPACING = {
  'elk.layered.spacing.nodeNodeBetweenLayers': '72',
  'elk.layered.spacing.edgeNodeBetweenLayers': '28',
  'elk.layered.spacing.edgeEdgeBetweenLayers': '18',
  'elk.spacing.nodeNode': '44',
  'elk.spacing.edgeNode': '28',
  'elk.spacing.edgeEdge': '18',
  'elk.spacing.edgeLabel': '6',
};

/** The box ELK reserves for an edge label, and the size it is drawn at. */
export function edgeLabelSize(label: string): { width: number; height: number } {
  return { width: Math.round(label.length * 6.1 + 12), height: 18 };
}

/**
 * Lays the graph out with ELK's layered algorithm. Returns the centre of every node, the path of
 * every edge (routed at right angles around the nodes) and the centre of every edge label, which
 * ELK gives its own space on the edge so nodes never cover it.
 */
export async function layoutGraph(model: GraphModel, direction: Direction): Promise<Layout> {
  const leaf = (id: string): ElkNode => {
    const node = model.nodes.find((n) => n.id === id)!;
    return { id, width: node.width, height: node.height };
  };
  const children: ElkNode[] = [
    ...model.groups.map((group) => ({
      id: groupNodeId(group.id),
      layoutOptions: { 'elk.padding': GROUP_PADDING, ...SPACING },
      children: model.nodes.filter((n) => n.parent === groupNodeId(group.id)).map((n) => leaf(n.id)),
    })),
    ...model.nodes.filter((n) => !n.parent).map((n) => leaf(n.id)),
  ];
  const graph: ElkNode = {
    id: 'root',
    layoutOptions: {
      'elk.algorithm': 'layered',
      'elk.direction': direction,
      'elk.hierarchyHandling': 'INCLUDE_CHILDREN',
      'elk.edgeRouting': 'ORTHOGONAL',
      // Every coordinate in the result is absolute, not relative to a group.
      'elk.json.shapeCoords': 'ROOT',
      'elk.json.edgeCoords': 'ROOT',
      ...SPACING,
      'elk.layered.nodePlacement.strategy': 'NETWORK_SIMPLEX',
      'elk.layered.considerModelOrder.strategy': 'NODES_AND_EDGES',
    },
    children,
    edges: model.edges.map((edge) => ({
      id: edge.id,
      sources: [edge.from],
      targets: [edge.to],
      // An inline label sits on the edge's own line, in space ELK keeps clear of nodes.
      ...(edge.label ? { labels: [{ id: `label:${edge.id}`, text: edge.label, ...edgeLabelSize(edge.label), layoutOptions: { 'elk.edgeLabels.inline': 'true' } }] } : {}),
    })),
  };

  try {
    // A worker that fails to start never answers, so don't wait for it forever.
    const result = await Promise.race([
      engine().layout(graph),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error('ELK did not answer within 10 seconds')), 10_000)),
    ]);
    const layout: Layout = { nodes: {}, routes: {}, labels: {} };
    const centre = (box: { x?: number; y?: number; width?: number; height?: number }) => ({
      x: Math.round((box.x ?? 0) + (box.width ?? 0) / 2),
      y: Math.round((box.y ?? 0) + (box.height ?? 0) / 2),
    });
    const walk = (node: ElkNode) => {
      for (const child of node.children ?? []) {
        if (child.children?.length) walk(child);
        else layout.nodes[child.id] = centre(child);
      }
    };
    walk(result);
    for (const edge of result.edges ?? []) {
      const points = (edge.sections ?? []).flatMap((section) => [section.startPoint, ...(section.bendPoints ?? []), section.endPoint]);
      if (points.length >= 2) layout.routes[edge.id] = points.map((p) => ({ x: p.x, y: p.y }));
      const label = edge.labels?.[0];
      if (label) layout.labels[edge.id] = centre(label);
    }
    return layout;
  } catch (error) {
    console.warn('ELK layout failed; falling back to a grid.', error);
    return gridLayout(model);
  }
}

/** A plain grid, used only if ELK can't run (for example, workers are blocked). */
export function gridLayout(model: GraphModel): Layout {
  const columns = Math.max(1, Math.ceil(Math.sqrt(model.nodes.length)));
  const layout: Layout = { nodes: {}, routes: {}, labels: {} };
  model.nodes.forEach((node, index) => {
    layout.nodes[node.id] = { x: (index % columns) * 300 + 150, y: Math.floor(index / columns) * 150 + 75 };
  });
  return layout;
}
