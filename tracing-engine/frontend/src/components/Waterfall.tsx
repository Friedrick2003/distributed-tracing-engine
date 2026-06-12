import { useMemo, useState } from "react";
import { Span, serviceColor } from "../api/tracing";

interface Props {
  spans: Span[];
}

interface Row {
  span: Span;
  depth: number;
}

interface Tooltip {
  x: number;
  y: number;
  span: Span;
}

/** Order spans depth-first by parent-child, computing indentation depth. */
function buildRows(spans: Span[]): Row[] {
  const byParent = new Map<string | null, Span[]>();
  const ids = new Set(spans.map((s) => s.span_id));
  for (const s of spans) {
    // treat spans whose parent isn't in this trace as roots
    const key =
      s.parent_span_id && ids.has(s.parent_span_id) ? s.parent_span_id : null;
    const list = byParent.get(key) ?? [];
    list.push(s);
    byParent.set(key, list);
  }
  for (const list of byParent.values())
    list.sort((a, b) => a.start_time - b.start_time);

  const rows: Row[] = [];
  const walk = (parent: string | null, depth: number) => {
    for (const s of byParent.get(parent) ?? []) {
      rows.push({ span: s, depth });
      walk(s.span_id, depth + 1);
    }
  };
  walk(null, 0);
  return rows;
}

const ROW_H = 36;
const LABEL_W = 220;
const AXIS_H = 26;

export default function Waterfall({ spans }: Props) {
  const [tooltip, setTooltip] = useState<Tooltip | null>(null);

  const rows = useMemo(() => buildRows(spans), [spans]);
  const t0 = Math.min(...spans.map((s) => s.start_time));
  const t1 = Math.max(...spans.map((s) => s.end_time));
  const total = Math.max(t1 - t0, 1);

  const width = 900;
  const chartW = width - LABEL_W;
  const height = AXIS_H + rows.length * ROW_H;

  // axis ticks: ~6 nice steps
  const step = niceStep(total / 5);
  const ticks: number[] = [];
  for (let t = 0; t <= total + 0.001; t += step) ticks.push(t);

  const x = (ms: number) => LABEL_W + ((ms - t0) / total) * chartW;

  return (
    <div className="relative overflow-x-auto rounded-xl border border-slate-800 bg-slate-900/50 p-3">
      <svg width={width} height={height} className="block min-w-full">
        {/* grid + axis */}
        {ticks.map((t) => (
          <g key={t}>
            <line
              x1={x(t0 + t)}
              x2={x(t0 + t)}
              y1={AXIS_H - 6}
              y2={height}
              stroke="#1e293b"
              strokeWidth={1}
            />
            <text
              x={x(t0 + t)}
              y={AXIS_H - 10}
              fill="#64748b"
              fontSize={10}
              textAnchor="middle"
            >
              {t.toFixed(0)}ms
            </text>
          </g>
        ))}

        {rows.map(({ span, depth }, i) => {
          const y = AXIS_H + i * ROW_H;
          const bx = x(span.start_time);
          const bw = Math.max(((span.end_time - span.start_time) / total) * chartW, 3);
          const color = serviceColor(span.service_name);
          const isErr = span.status === "ERROR";
          return (
            <g
              key={span.span_id}
              onMouseMove={(e) => {
                const rect = (
                  e.currentTarget.ownerSVGElement as SVGSVGElement
                ).getBoundingClientRect();
                setTooltip({
                  x: e.clientX - rect.left,
                  y: e.clientY - rect.top,
                  span,
                });
              }}
              onMouseLeave={() => setTooltip(null)}
              className="cursor-pointer"
            >
              {/* row hover background */}
              <rect
                x={0}
                y={y}
                width={width}
                height={ROW_H}
                fill="transparent"
                className="hover:fill-slate-800/40"
              />
              {/* label, indented by depth */}
              <text
                x={8 + depth * 16}
                y={y + ROW_H / 2 + 4}
                fill="#cbd5e1"
                fontSize={11}
                fontFamily="ui-monospace, monospace"
              >
                {span.service_name}
              </text>
              {/* bar */}
              <rect
                x={bx}
                y={y + 8}
                width={bw}
                height={ROW_H - 16}
                rx={4}
                fill={color}
                opacity={isErr ? 0.55 : 0.9}
                stroke={isErr ? "#ef4444" : "none"}
                strokeWidth={isErr ? 2 : 0}
              />
              {/* duration label */}
              <text
                x={bx + bw + 6}
                y={y + ROW_H / 2 + 4}
                fill={isErr ? "#f87171" : "#94a3b8"}
                fontSize={10}
              >
                {span.duration_ms.toFixed(1)}ms {isErr ? "✗" : ""}
              </text>
            </g>
          );
        })}
      </svg>

      {tooltip && (
        <div
          className="absolute z-30 pointer-events-none bg-slate-800 border border-slate-600 rounded-lg shadow-xl p-3 text-xs max-w-sm"
          style={{
            left: Math.min(tooltip.x + 12, width - 320),
            top: tooltip.y + 12,
          }}
        >
          <div className="flex items-center gap-2 mb-1">
            <span
              className="w-2.5 h-2.5 rounded-full"
              style={{ background: serviceColor(tooltip.span.service_name) }}
            />
            <span className="font-semibold text-slate-100">
              {tooltip.span.service_name}
            </span>
            <span
              className={
                tooltip.span.status === "OK"
                  ? "text-emerald-400"
                  : "text-red-400"
              }
            >
              {tooltip.span.status}
            </span>
          </div>
          <div className="text-slate-300 mb-1">
            {tooltip.span.operation_name} ·{" "}
            <span className="tabular-nums">
              {tooltip.span.duration_ms.toFixed(2)} ms
            </span>
          </div>
          {Object.keys(tooltip.span.tags).length > 0 && (
            <div className="border-t border-slate-700 pt-1 mt-1 space-y-0.5">
              {Object.entries(tooltip.span.tags).map(([k, v]) => (
                <div key={k} className="font-mono text-[10px] text-slate-400">
                  <span className="text-sky-400">{k}</span>={v}
                </div>
              ))}
            </div>
          )}
          {tooltip.span.logs.length > 0 && (
            <div className="border-t border-slate-700 pt-1 mt-1 space-y-0.5">
              {tooltip.span.logs.slice(0, 5).map((l, i) => (
                <div key={i} className="font-mono text-[10px] text-slate-500">
                  {l}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function niceStep(raw: number): number {
  const pow = Math.pow(10, Math.floor(Math.log10(Math.max(raw, 1))));
  const n = raw / pow;
  if (n <= 1) return pow;
  if (n <= 2) return 2 * pow;
  if (n <= 5) return 5 * pow;
  return 10 * pow;
}
