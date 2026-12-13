import type { Diagram, DiagramNode, NodeType, Status } from '@awt/schema';

/** Groups are collapsed to one node each when a diagram has more nodes than this. */
export const COLLAPSE_THRESHOLD = 40;

export interface GraphNode {
  id: string;
  label: string;
  /** Second line: file name and commit count. */
  sub: string;
  type: NodeType | 'group';
  status: Status;
  /** Id of the group box this node sits in. */
  parent?: string;
  /** Set on a collapsed group: the diagram node ids it stands for. */
  members?: string[];
  /** Id of the group, for a collapsed group node. */
  groupId?: string;
  width: number;
  height: number;
}

export interface GraphEdge {
  id: string;
  from: string;
  to: string;
  kind: string;
  status: Status;
  label: string;
}

export interface GraphModel {
  diagramId: string;
  nodes: GraphNode[];
  /** Expanded groups, drawn as boxes around their nodes. */
  groups: { id: string; label: string; collapsible: boolean }[];
  edges: GraphEdge[];
  /** Maps every diagram node id to the graph node that shows it (itself, or its collapsed group). */
  shownAs: Record<string, string>;
}

export const groupNodeId = (groupId: string) => `group:${groupId}`;

const CHAR_WIDTH = 7.4;

function size(label: string, sub: string): { width: number; height: number } {
  const longest = Math.max(label.length, sub.length * 0.86);
  return { width: Math.max(96, Math.round(longest * CHAR_WIDTH + 30)), height: sub ? 48 : 36 };
}

function subLabel(node: DiagramNode): string {
  const parts: string[] = [];
  if (node.file) parts.push(node.file.split('/').pop()!);
  if (node.commits.length > 0) parts.push(`${node.commits.length} commit${node.commits.length === 1 ? '' : 's'}`);
  return parts.join(' · ');
}

function combinedStatus(members: DiagramNode[]): Status {
  const statuses = new Set(members.map((m) => m.status));
  if (statuses.size === 1) return members[0]!.status;
  return statuses.has('added') || statuses.has('modified') || statuses.has('removed') ? 'modified' : 'unchanged';
}

/**
 * Turns a diagram into what gets drawn. Small diagrams are drawn in full. Above
 * COLLAPSE_THRESHOLD nodes, each group becomes a single node until the reader expands it
 * (its id goes into `expanded`); edges are re-routed to the group node and de-duplicated.
 */
export function buildGraphModel(diagram: Diagram, expanded: ReadonlySet<string> = new Set()): GraphModel {
  const large = diagram.nodes.length > COLLAPSE_THRESHOLD;
  const collapsed = new Set(large ? diagram.groups.map((g) => g.id).filter((id) => !expanded.has(id)) : []);
  const shownAs: Record<string, string> = {};
  const nodes: GraphNode[] = [];
  const groups: GraphModel['groups'] = [];

  for (const group of diagram.groups) {
    const members = diagram.nodes.filter((n) => n.group === group.id);
    if (members.length === 0) continue;
    if (collapsed.has(group.id)) {
      const id = groupNodeId(group.id);
      const label = `${group.label} (${members.length})`;
      const sub = 'click to expand';
      nodes.push({ id, label, sub, type: 'group', status: combinedStatus(members), members: members.map((m) => m.id), groupId: group.id, ...size(label, sub) });
      for (const member of members) shownAs[member.id] = id;
    } else {
      groups.push({ id: group.id, label: group.label, collapsible: large });
    }
  }

  for (const node of diagram.nodes) {
    if (shownAs[node.id]) continue;
    const sub = subLabel(node);
    const inGroup = node.group !== undefined && groups.some((g) => g.id === node.group);
    nodes.push({ id: node.id, label: node.label, sub, type: node.type, status: node.status, ...(inGroup ? { parent: groupNodeId(node.group!) } : {}), ...size(node.label, sub) });
    shownAs[node.id] = node.id;
  }

  const edges = new Map<string, GraphEdge>();
  diagram.edges.forEach((edge, index) => {
    const from = shownAs[edge.from];
    const to = shownAs[edge.to];
    if (!from || !to || (from === to && from !== edge.from)) return; // drop edges inside a collapsed group
    const rerouted = from !== edge.from || to !== edge.to;
    const key = rerouted ? `${from}>${to}` : `e${index}`;
    const existing = edges.get(key);
    if (existing) {
      if (existing.status !== edge.status) existing.status = 'modified';
      existing.label = '';
    } else {
      edges.set(key, { id: key, from, to, kind: edge.kind, status: edge.status, label: edge.label ?? (edge.kind === 'uses' || edge.kind === 'calls' ? '' : edge.kind) });
    }
  });

  return { diagramId: diagram.id, nodes, groups, edges: [...edges.values()], shownAs };
}

/** Nodes to highlight for a card. An empty focus means "every changed node". */
export function focusedNodes(diagram: Diagram, focus: readonly string[]): Set<string> {
  if (focus.length > 0) return new Set(focus);
  return new Set(diagram.nodes.filter((n) => n.status !== 'unchanged').map((n) => n.id));
}

/** Changes whenever the layout would: used as the cache key for node positions. */
export function layoutKey(model: GraphModel): string {
  const parts = [
    ...model.nodes.map((n) => `${n.id}:${n.width}x${n.height}:${n.parent ?? ''}`),
    ...model.edges.map((e) => `${e.from}>${e.to}`),
  ];
  let hash = 5381;
  for (const char of parts.join('|')) hash = ((hash << 5) + hash + char.charCodeAt(0)) | 0;
  return `${model.diagramId}:${(hash >>> 0).toString(36)}`;
}
