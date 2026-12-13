"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Maximize2 } from "lucide-react";
import { paletteColor, projectColor, wrapLabel } from "@/lib/ui-format";
import { NARROW_GRAPH, showsLabel } from "@/lib/graph-labels";
import { useI18n } from "./I18n";
import {
  forceCenter,
  forceCollide,
  forceLink,
  forceManyBody,
  forceSimulation,
  forceX,
  forceY,
  type SimulationLinkDatum,
  type SimulationNodeDatum,
} from "d3-force";

type Kind = "project" | "person" | "topic";
export type GNode = { id: string; kind: Kind; label: string; weight: number; href: string };
export type GEdge = { source: string; target: string; weight: number };

type SimNode = GNode & SimulationNodeDatum & { r: number };
type SimLink = SimulationLinkDatum<SimNode> & { weight: number };

/** The label as drawn under the node: topics get a #, long names wrap onto a second line and are cut. */
const labelLines = (n: GNode) => wrapLabel(n.kind === "topic" ? `#${n.label}` : n.label);
const labelOffset = (n: SimNode) => n.r + (n.kind === "project" ? 16 : 13);
const labelSize = (n: GNode) => (n.kind === "project" ? 13 : n.kind === "person" ? 12 : 11);
const LINE = 1.2; // line height of a wrapped label, in em
const MIN_LABEL = 11; // a label is never drawn smaller than this on screen, whatever the zoom

/**
 * Box around a node and its label, relative to the node's centre (label width estimated from its
 * length). `scale` is how much larger than its nominal size the label is drawn: 1 in the layout,
 * more when the view is zoomed out and the label is held at MIN_LABEL.
 */
function nodeBox(n: SimNode, scale = 1) {
  const charW = (n.kind === "project" ? 7 : 6.3) * scale;
  const lines = labelLines(n);
  const half = Math.max(n.r, (Math.max(...lines.map((l) => l.length)) * charW) / 2) + 4;
  const size = labelSize(n) * scale;
  return { left: -half, right: half, top: -n.r - 3, bottom: labelOffset(n) + size * (0.35 + (lines.length - 1) * LINE) + 3 };
}

/**
 * The zoom and offset that show every node with its whole label in a w × h view. Labels do not
 * shrink below MIN_LABEL, so their boxes grow (in graph units) as the zoom drops: the largest zoom
 * that still fits is searched for, not computed from the node centres alone.
 */
function fitView(nodes: SimNode[], w: number, h: number) {
  const pad = 12;
  const bounds = (k: number) => {
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const n of nodes) {
      const b = nodeBox(n, Math.max(1, MIN_LABEL / k / labelSize(n)));
      minX = Math.min(minX, (n.x || 0) + b.left);
      maxX = Math.max(maxX, (n.x || 0) + b.right);
      minY = Math.min(minY, (n.y || 0) + b.top);
      maxY = Math.max(maxY, (n.y || 0) + b.bottom);
    }
    return { minX, maxX, minY, maxY };
  };
  const fits = (k: number) => {
    const b = bounds(k);
    return (b.maxX - b.minX) * k <= w - 2 * pad && (b.maxY - b.minY) * k <= h - 2 * pad;
  };
  let lo = 0.25;
  let hi = 1.6;
  if (fits(hi)) lo = hi;
  else
    for (let i = 0; i < 20; i++) {
      const mid = (lo + hi) / 2;
      if (fits(mid)) lo = mid;
      else hi = mid;
    }
  const b = bounds(lo);
  return { k: lo, x: -((b.minX + b.maxX) / 2) * lo, y: -((b.minY + b.maxY) / 2) * lo };
}

/** Pushes nodes apart until their boxes (circle plus label) no longer overlap, so labels stay readable. */
function forceLabelBoxes(strength = 0.9) {
  let nodes: SimNode[] = [];
  let boxes: ReturnType<typeof nodeBox>[] = [];
  const force = () => {
    for (let i = 0; i < nodes.length; i++) {
      const a = nodes[i];
      const ba = boxes[i];
      for (let j = i + 1; j < nodes.length; j++) {
        const b = nodes[j];
        const bb = boxes[j];
        const ax = (a.x ?? 0) + (a.vx ?? 0);
        const ay = (a.y ?? 0) + (a.vy ?? 0);
        const bx = (b.x ?? 0) + (b.vx ?? 0);
        const by = (b.y ?? 0) + (b.vy ?? 0);
        const ox = Math.min(ax + ba.right, bx + bb.right) - Math.max(ax + ba.left, bx + bb.left);
        if (ox <= 0) continue;
        const oy = Math.min(ay + ba.bottom, by + bb.bottom) - Math.max(ay + ba.top, by + bb.top);
        if (oy <= 0) continue;
        const k = strength * 0.5;
        // Separate along the axis that needs the smaller move.
        if (ox < oy) {
          const d = (ax < bx ? -1 : 1) * ox * k;
          a.vx = (a.vx ?? 0) + d;
          b.vx = (b.vx ?? 0) - d;
        } else {
          const d = (ay < by ? -1 : 1) * oy * k;
          a.vy = (a.vy ?? 0) + d;
          b.vy = (b.vy ?? 0) - d;
        }
      }
    }
  };
  force.initialize = (n: SimNode[]) => {
    nodes = n;
    boxes = n.map((x) => nodeBox(x));
  };
  return force;
}

const radius = (n: GNode) =>
  n.kind === "project" ? 14 + Math.sqrt(n.weight) * 3.2 : n.kind === "person" ? 9 + Math.sqrt(n.weight) * 2.2 : 6 + Math.sqrt(n.weight) * 1.8;

function initials(name: string) {
  const p = name.trim().split(/\s+/);
  return ((p[0]?.[0] || "") + (p.length > 1 ? p[p.length - 1][0] : "")).toUpperCase();
}

function nameHue(name: string) {
  let h = 0;
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) % 360;
  return h;
}

export function Graph({
  nodes,
  edges,
  labels,
}: {
  nodes: GNode[];
  edges: GEdge[];
  labels: Record<Kind, string>;
}) {
  const router = useRouter();
  const { t } = useI18n();
  const wrap = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 900, h: 640 });
  const [show, setShow] = useState<Record<Kind, boolean>>({ project: true, person: true, topic: true });
  const [hover, setHover] = useState<string | null>(null);
  const [focused, setFocused] = useState<string | null>(null);
  // A node tapped on a narrow (phone) graph: it and its neighbours show their names; a second tap opens it.
  const [selected, setSelected] = useState<string | null>(null);
  const [view, setView] = useState({ x: 0, y: 0, k: 1 });
  const [, setTick] = useState(0);
  const simRef = useRef<ReturnType<typeof forceSimulation<SimNode>> | null>(null);
  const fitted = useRef(false);
  const sizeRef = useRef(size);
  sizeRef.current = size;
  const drag = useRef<{ mode: "pan" | "node"; id?: string; sx: number; sy: number; moved: boolean; vx: number; vy: number; touch: boolean } | null>(null);
  const narrow = size.w < NARROW_GRAPH;

  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setSize({ w: e.contentRect.width, h: Math.max(480, e.contentRect.height) }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // A live refresh (LiveRefresh) hands over new arrays even when nothing in the graph changed:
  // keep the previous ones then, so the layout is not started again.
  const signature = JSON.stringify([
    nodes.map((n) => [n.id, n.kind, n.label, n.weight, n.href]),
    edges.map((e) => [e.source, e.target, e.weight]),
  ]);
  const content = useRef({ signature, nodes, edges });
  if (content.current.signature !== signature) content.current = { signature, nodes, edges };
  const graph = content.current;
  // Where each node was last drawn: a real change (or a filter) starts from there, not from scratch.
  const placed = useRef(new Map<string, { x: number; y: number }>());

  const { simNodes, simLinks } = useMemo(() => {
    const visible = graph.nodes.filter((n) => show[n.kind]);
    const ids = new Set(visible.map((n) => n.id));
    const simNodes: SimNode[] = visible.map((n) => ({ ...n, r: radius(n), ...placed.current.get(n.id) }));
    const simLinks: SimLink[] = graph.edges
      .filter((e) => ids.has(e.source) && ids.has(e.target))
      .map((e) => ({ source: e.source, target: e.target, weight: e.weight }));
    return { simNodes, simLinks };
  }, [graph, show]);

  useEffect(() => {
    const known = simNodes.filter((n) => placed.current.has(n.id)).length;
    // Gravity shapes the picture like its frame: wider than tall on a desktop, taller than wide on a phone.
    const el = wrap.current;
    const portrait = !!el && el.clientWidth < el.clientHeight;
    const sim = forceSimulation<SimNode>(simNodes)
      .alphaDecay(0.045)
      .force(
        "link",
        forceLink<SimNode, SimLink>(simLinks)
          .id((d) => d.id)
          .distance((l) => {
            const s = l.source as SimNode;
            const t = l.target as SimNode;
            if (s.kind === "project" && t.kind === "project") return 220 + s.r + t.r;
            if (s.kind === "project" || t.kind === "project") return 95 + s.r + t.r;
            return 120 + s.r + t.r;
          })
          .strength((l) => {
            const s = l.source as SimNode;
            const t = l.target as SimNode;
            const base = s.kind === "project" || t.kind === "project" ? 0.25 : 0.04;
            return Math.min(0.8, base + l.weight * 0.08);
          }),
      )
      .force("charge", forceManyBody<SimNode>().strength((d) => (d.kind === "project" ? -1100 : -320)).distanceMax(420))
      .force("collide", forceCollide<SimNode>().radius((d) => d.r + (d.kind === "topic" ? 22 : 16)).strength(0.9))
      .force("labels", forceLabelBoxes())
      .force("center", forceCenter(0, 0))
      // Gravity keeps small, unconnected clusters (one project, one person) near the middle.
      .force("x", forceX(0).strength(portrait ? 0.075 : 0.045))
      .force("y", forceY(0).strength(portrait ? 0.04 : 0.065))
      .on("tick", () => {
        for (const n of simNodes) placed.current.set(n.id, { x: n.x ?? 0, y: n.y ?? 0 });
        setTick((t) => t + 1);
      })
      .on("end", () => {
        if (fitted.current || !simNodes.length) return;
        fitted.current = true;
        const { w, h } = sizeRef.current;
        setView(fitView(simNodes, w, h));
      });
    if (known === 0) fitted.current = false; // first layout: fit the view when it settles
    // Nodes already placed only settle around what changed, so the picture does not reshuffle.
    else sim.alpha(known === simNodes.length ? 0.05 : 0.3);
    simRef.current = sim;
    return () => {
      sim.stop();
    };
  }, [simNodes, simLinks]);

  const neighbors = useMemo(() => {
    const m = new Map<string, Set<string>>();
    for (const l of simLinks) {
      const s = typeof l.source === "object" ? (l.source as SimNode).id : String(l.source);
      const t = typeof l.target === "object" ? (l.target as SimNode).id : String(l.target);
      (m.get(s) || m.set(s, new Set()).get(s)!).add(t);
      (m.get(t) || m.set(t, new Set()).get(t)!).add(s);
    }
    return m;
  }, [simLinks]);

  // What the picture is centred on: the node under the pointer or with the focus, else the tapped one.
  const spot = hover || (narrow ? selected : null);
  const lit = (id: string) => !spot || spot === id || !!neighbors.get(spot)?.has(id);
  const toWorld = (cx: number, cy: number) => {
    const rect = wrap.current!.getBoundingClientRect();
    return { x: (cx - rect.left - size.w / 2 - view.x) / view.k, y: (cy - rect.top - size.h / 2 - view.y) / view.k };
  };

  // Zoom with the wheel without scrolling the page (React's onWheel is passive).
  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      const { w, h } = sizeRef.current;
      const px = e.clientX - rect.left - w / 2;
      const py = e.clientY - rect.top - h / 2;
      setView((v) => {
        const k = Math.min(3, Math.max(0.3, v.k * Math.exp(-e.deltaY * 0.0015)));
        return { k, x: px - ((px - v.x) / v.k) * k, y: py - ((py - v.y) / v.k) * k };
      });
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  const onPointerDown = (e: React.PointerEvent, id?: string) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    (e.target as Element).setPointerCapture?.(e.pointerId);
    drag.current = { mode: id ? "node" : "pan", id, sx: e.clientX, sy: e.clientY, moved: false, vx: view.x, vy: view.y, touch: e.pointerType !== "mouse" };
    if (id) {
      const n = simNodes.find((x) => x.id === id);
      if (n) {
        n.fx = n.x;
        n.fy = n.y;
      }
      simRef.current?.alphaTarget(0.2).restart();
    }
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    if (Math.abs(e.clientX - d.sx) + Math.abs(e.clientY - d.sy) > 4) d.moved = true;
    if (d.mode === "pan") setView((v) => ({ ...v, x: d.vx + e.clientX - d.sx, y: d.vy + e.clientY - d.sy }));
    else {
      const n = simNodes.find((x) => x.id === d.id);
      if (n) {
        const w = toWorld(e.clientX, e.clientY);
        n.fx = w.x;
        n.fy = w.y;
      }
    }
  };

  const onPointerUp = () => {
    const d = drag.current;
    drag.current = null;
    simRef.current?.alphaTarget(0);
    if (!d) return;
    if (d.mode !== "node") {
      // A tap on the background lets go of the tapped node.
      if (!d.moved) setSelected(null);
      return;
    }
    const n = simNodes.find((x) => x.id === d.id);
    if (!d.moved && n) {
      // On a phone most names are hidden: the first tap shows the node's name and links, the second opens it.
      if (narrow && d.touch && selected !== n.id) setSelected(n.id);
      else router.push(n.href);
    }
    if (n) {
      n.fx = null;
      n.fy = null;
    }
  };

  // A project node's id is "p:<slug>".
  const projectFill = (n: SimNode) => projectColor(n.id.slice(2));

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-1.5">
        {(["project", "person", "topic"] as Kind[]).map((k) => (
          <button
            key={k}
            type="button"
            aria-pressed={show[k]}
            onClick={() => setShow((s) => ({ ...s, [k]: !s[k] }))}
            className={`inline-flex h-6 items-center gap-1.5 rounded-md px-2 text-[12px] font-medium transition-colors pointer-coarse:h-9 pointer-coarse:px-3 ${
              show[k]
                ? "bg-panel text-ink shadow-btn ring-1 ring-line-strong/60 ring-inset hover:bg-panel-3"
                : "text-ink-3 ring-1 ring-line ring-inset hover:text-ink-2"
            }`}
          >
            <span
              aria-hidden
              className={`inline-block rounded-full ${k === "topic" ? "size-2 border-[1.5px] border-ink-3" : "size-2"}`}
              style={{
                background: k === "project" ? paletteColor("blue") : k === "person" ? "oklch(var(--avatar-l) var(--avatar-c) 60)" : "var(--panel)",
                opacity: show[k] ? 1 : 0.4,
              }}
            />
            {labels[k]}
            <span className="font-normal text-ink-3 tabular-nums">{nodes.filter((n) => n.kind === k).length}</span>
          </button>
        ))}
        <button
          type="button"
          aria-label={t("fitGraph")}
          title={t("fitGraph")}
          onClick={() => {
            fitted.current = false;
            simRef.current?.alpha(0.3).restart();
          }}
          className="ml-auto grid size-6 place-items-center rounded-md bg-panel text-ink-2 shadow-btn ring-1 ring-line-strong/60 ring-inset transition-colors hover:bg-panel-3 hover:text-ink pointer-coarse:size-9"
        >
          <Maximize2 className="size-3.5" aria-hidden />
        </button>
      </div>

      <div
        ref={wrap}
        className="relative h-[calc(100vh-230px)] min-h-[480px] touch-none overflow-hidden rounded-panel bg-panel-2 select-none"
        onPointerDown={(e) => onPointerDown(e)}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerLeave={onPointerUp}
        style={{
          backgroundImage: "radial-gradient(var(--line-strong) 0.75px, transparent 0.75px)",
          backgroundSize: `${22 * view.k}px ${22 * view.k}px`,
          backgroundPosition: `${view.x + size.w / 2}px ${view.y + size.h / 2}px`,
        }}
      >
        <svg width={size.w} height={size.h} className="block">
          <g transform={`translate(${size.w / 2 + view.x},${size.h / 2 + view.y}) scale(${view.k})`}>
            {simLinks.map((l, i) => {
              const s = l.source as SimNode;
              const t = l.target as SimNode;
              if (s.x == null || t.x == null) return null;
              const on = !spot || spot === s.id || spot === t.id;
              const pp = s.kind === "project" && t.kind === "project";
              return (
                <line
                  key={i}
                  x1={s.x}
                  y1={s.y}
                  x2={t.x}
                  y2={t.y}
                  style={{
                    stroke: spot && on ? "var(--accent)" : pp ? "var(--ink)" : "var(--ink-3)",
                    strokeOpacity: spot ? (on ? 0.8 : 0.05) : pp ? 0.45 : 0.28,
                    strokeWidth: Math.min(6, 0.8 + l.weight * 0.8) / Math.sqrt(view.k),
                    strokeDasharray: pp ? "5 4" : undefined,
                  }}
                />
              );
            })}
            {simNodes.map((n) => {
              if (n.x == null) return null;
              const on = lit(n.id);
              const showLabel = showsLabel({ kind: n.kind, narrow, zoom: view.k, active: !!spot && on });
              return (
                <g
                  key={n.id}
                  transform={`translate(${n.x},${n.y})`}
                  role="link"
                  tabIndex={0}
                  aria-label={`${labels[n.kind]}: ${n.label}`}
                  onKeyDown={(e) => e.key === "Enter" && router.push(n.href)}
                  onFocus={(e) => {
                    setHover(n.id);
                    if (e.currentTarget.matches(":focus-visible")) setFocused(n.id);
                  }}
                  onBlur={() => {
                    setHover((h) => (h === n.id ? null : h));
                    setFocused((f) => (f === n.id ? null : f));
                  }}
                  onPointerDown={(e) => onPointerDown(e, n.id)}
                  onPointerEnter={() => setHover(n.id)}
                  onPointerLeave={() => setHover((h) => (h === n.id ? null : h))}
                  style={{ cursor: "pointer", opacity: on ? 1 : 0.18, transition: "opacity 150ms", outline: "none" }}
                >
                  {/* Keyboard focus: an accent ring, as the focus halo elsewhere in the app. */}
                  {focused === n.id && (
                    <circle r={n.r + (n.kind === "project" ? 8 : 5)} style={{ fill: "none", stroke: "var(--accent)", strokeOpacity: 0.6, strokeWidth: 3 / view.k }} />
                  )}
                  {n.kind === "project" && (
                    <>
                      <circle r={n.r + 4} style={{ fill: "none", stroke: projectFill(n), strokeOpacity: 0.45, strokeWidth: 1.5 }} />
                      <circle r={n.r} style={{ fill: projectFill(n), stroke: "var(--panel-2)", strokeWidth: 2 }} />
                    </>
                  )}
                  {n.kind === "person" && (
                    <>
                      <circle r={n.r} style={{ fill: `oklch(var(--avatar-l) var(--avatar-c) ${nameHue(n.label)})`, stroke: "var(--panel-2)", strokeWidth: 2 }} />
                      <text
                        textAnchor="middle"
                        dy="0.35em"
                        style={{ fill: "var(--accent-ink)", fontSize: Math.max(11, n.r * 0.75), fontWeight: 600, letterSpacing: "-0.03em", pointerEvents: "none" }}
                      >
                        {initials(n.label)}
                      </text>
                    </>
                  )}
                  {n.kind === "topic" && (
                    <circle r={n.r} style={{ fill: "var(--panel)", stroke: "var(--ink-3)", strokeWidth: 1.5 }} />
                  )}
                  {showLabel && (
                    <text
                      // Never smaller than 11px on screen, whatever the zoom.
                      y={labelOffset(n) + (Math.max(labelSize(n), MIN_LABEL / view.k) - labelSize(n)) * 0.7}
                      textAnchor="middle"
                      style={{
                        fill: n.kind === "topic" ? "var(--ink-2)" : "var(--ink)",
                        fontSize: Math.max(labelSize(n), MIN_LABEL / view.k),
                        fontWeight: n.kind === "project" ? 600 : n.kind === "person" ? 500 : 400,
                        letterSpacing: n.kind === "project" ? "-0.01em" : undefined,
                        paintOrder: "stroke",
                        stroke: "var(--panel-2)",
                        strokeWidth: 4,
                        strokeLinejoin: "round",
                        pointerEvents: "none",
                      }}
                    >
                      {labelLines(n).map((line, i) => (
                        <tspan key={i} x={0} dy={i === 0 ? 0 : `${LINE}em`}>
                          {line}
                        </tspan>
                      ))}
                    </text>
                  )}
                </g>
              );
            })}
          </g>
        </svg>
      </div>
      {narrow && <p className="text-[12px] leading-4 text-ink-3">{t("graphNarrowHint")}</p>}
    </div>
  );
}
