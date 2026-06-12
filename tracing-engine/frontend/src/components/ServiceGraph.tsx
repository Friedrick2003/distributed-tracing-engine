import { useEffect, useRef, useState } from "react";
import {
  forceCenter,
  forceCollide,
  forceLink,
  forceManyBody,
  forceSimulation,
  SimulationLinkDatum,
  SimulationNodeDatum,
} from "d3-force";
import { ServiceGraphData } from "../api/tracing";

interface SimNode extends SimulationNodeDatum {
  id: string;
  spanCount: number;
  avgLatency: number;
  errorRate: number;
}

interface SimLink extends SimulationLinkDatum<SimNode> {
  callCount: number;
  avgLatency: number;
  errorRate: number;
}

const W = 860;
const H = 480;
const R = 34;

function nodeColor(errorRate: number): string {
  if (errorRate > 0.2) return "#ef4444"; // red
  if (errorRate >= 0.05) return "#eab308"; // yellow
  return "#22c55e"; // green
}

export default function ServiceGraph({ data }: { data: ServiceGraphData }) {
  const [nodes, setNodes] = useState<SimNode[]>([]);
  const [links, setLinks] = useState<SimLink[]>([]);
  const dragRef = useRef<{ node: SimNode | null }>({ node: null });
  const simRef = useRef<ReturnType<typeof forceSimulation<SimNode>> | null>(
    null,
  );
  const svgRef = useRef<SVGSVGElement>(null);

  useEffect(() => {
    const simNodes: SimNode[] = data.nodes.map((n) => ({
      id: n.name,
      spanCount: n.span_count,
      avgLatency: n.avg_latency_ms,
      errorRate: n.error_rate,
    }));
    const simLinks: SimLink[] = data.edges.map((e) => ({
      source: e.source,
      target: e.target,
      callCount: e.call_count,
      avgLatency: e.avg_latency_ms,
      errorRate: e.error_rate,
    }));

    const sim = forceSimulation<SimNode>(simNodes)
      .force(
        "link",
        forceLink<SimNode, SimLink>(simLinks)
          .id((d) => d.id)
          .distance(220),
      )
      .force("charge", forceManyBody().strength(-600))
      .force("center", forceCenter(W / 2, H / 2))
      .force("collide", forceCollide(R + 20))
      .on("tick", () => {
        setNodes([...simNodes]);
        setLinks([...simLinks]);
      });

    simRef.current = sim;
    return () => {
      sim.stop();
    };
  }, [data]);

  // -- drag handling -------------------------------------------------------
  const svgPoint = (e: React.PointerEvent) => {
    const rect = svgRef.current!.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * W,
      y: ((e.clientY - rect.top) / rect.height) * H,
    };
  };

  const onPointerDown = (node: SimNode) => (e: React.PointerEvent) => {
    e.preventDefault();
    dragRef.current.node = node;
    simRef.current?.alphaTarget(0.3).restart();
    const p = svgPoint(e);
    node.fx = p.x;
    node.fy = p.y;
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const node = dragRef.current.node;
    if (!node) return;
    const p = svgPoint(e);
    node.fx = p.x;
    node.fy = p.y;
  };

  const onPointerUp = () => {
    const node = dragRef.current.node;
    if (node) {
      node.fx = null;
      node.fy = null;
      simRef.current?.alphaTarget(0);
    }
    dragRef.current.node = null;
  };

  return (
    <svg
      ref={svgRef}
      viewBox={`0 0 ${W} ${H}`}
      className="w-full rounded-xl border border-slate-800 bg-slate-900/50 touch-none select-none"
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerLeave={onPointerUp}
    >
      <defs>
        <marker
          id="arrow"
          viewBox="0 0 10 10"
          refX={9}
          refY={5}
          markerWidth={7}
          markerHeight={7}
          orient="auto-start-reverse"
        >
          <path d="M 0 0 L 10 5 L 0 10 z" fill="#64748b" />
        </marker>
      </defs>

      {/* edges */}
      {links.map((l, i) => {
        const s = l.source as SimNode;
        const t = l.target as SimNode;
        if (s.x == null || t.x == null) return null;
        // shorten line so the arrow stops at the node edge
        const dx = t.x! - s.x!;
        const dy = t.y! - s.y!;
        const len = Math.hypot(dx, dy) || 1;
        const sx = s.x! + (dx / len) * R;
        const sy = s.y! + (dy / len) * R;
        const tx = t.x! - (dx / len) * (R + 6);
        const ty = t.y! - (dy / len) * (R + 6);
        const mx = (sx + tx) / 2;
        const my = (sy + ty) / 2;
        return (
          <g key={i}>
            <line
              x1={sx}
              y1={sy}
              x2={tx}
              y2={ty}
              stroke="#64748b"
              strokeWidth={1.5}
              markerEnd="url(#arrow)"
            />
            <g transform={`translate(${mx},${my})`}>
              <rect
                x={-58}
                y={-22}
                width={116}
                height={30}
                rx={6}
                fill="#0f172a"
                stroke="#334155"
              />
              <text
                y={-9}
                textAnchor="middle"
                fontSize={10}
                fill="#cbd5e1"
                className="tabular-nums"
              >
                {l.avgLatency.toFixed(1)} ms avg
              </text>
              <text
                y={3}
                textAnchor="middle"
                fontSize={10}
                fill={l.errorRate > 0.05 ? "#f87171" : "#86efac"}
              >
                {(l.errorRate * 100).toFixed(1)}% errors
              </text>
            </g>
          </g>
        );
      })}

      {/* nodes */}
      {nodes.map((n) => (
        <g
          key={n.id}
          transform={`translate(${n.x ?? W / 2},${n.y ?? H / 2})`}
          onPointerDown={onPointerDown(n)}
          className="cursor-grab"
        >
          <circle
            r={R}
            fill={nodeColor(n.errorRate)}
            fillOpacity={0.18}
            stroke={nodeColor(n.errorRate)}
            strokeWidth={2.5}
          />
          <text
            textAnchor="middle"
            y={-2}
            fontSize={11}
            fontWeight={700}
            fill="#e2e8f0"
          >
            {n.id}
          </text>
          <text textAnchor="middle" y={12} fontSize={9} fill="#94a3b8">
            {(n.errorRate * 100).toFixed(1)}% err
          </text>
          <text textAnchor="middle" y={R + 16} fontSize={10} fill="#64748b">
            {n.spanCount} spans · {n.avgLatency.toFixed(0)}ms avg
          </text>
        </g>
      ))}
    </svg>
  );
}
