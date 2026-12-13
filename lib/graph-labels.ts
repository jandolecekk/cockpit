// Which nodes of the graph carry a label. Pure, so the rule can be tested without a browser.

export type GraphKind = "project" | "person" | "topic";

/** Below this width of the graph's frame (a phone), people and topics lose their labels until asked for. */
export const NARROW_GRAPH = 640;
/** On a narrow graph, the zoom from which people, and then topics, get their labels back. */
export const NARROW_LABEL_ZOOM: Record<Exclude<GraphKind, "project">, number> = { person: 0.9, topic: 1.2 };
/** On a wide graph, topics are labelled from this zoom up (people and projects always). */
export const WIDE_TOPIC_ZOOM = 0.55;

/**
 * Whether a node's label is drawn. `active`: the node is the one hovered, focused or tapped, or
 * a neighbour of it. Wide: projects and people always, topics once zoomed in a little. Narrow
 * (about 90 nodes do not fit 375px with their names): projects always, the active node and its
 * neighbours, and the rest as the zoom grows.
 */
export function showsLabel(o: { kind: GraphKind; narrow: boolean; zoom: number; active: boolean }): boolean {
  if (o.kind === "project" || o.active) return true;
  if (!o.narrow) return o.kind !== "topic" || o.zoom > WIDE_TOPIC_ZOOM;
  return o.zoom >= NARROW_LABEL_ZOOM[o.kind];
}
