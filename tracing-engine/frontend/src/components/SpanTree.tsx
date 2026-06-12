import { useMemo, useState } from "react";
import { Span, serviceColor } from "../api/tracing";

interface Props {
  spans: Span[];
}

interface TreeNode {
  span: Span;
  children: TreeNode[];
}

function buildTree(spans: Span[]): TreeNode[] {
  const ids = new Set(spans.map((s) => s.span_id));
  const nodes = new Map<string, TreeNode>(
    spans.map((s) => [s.span_id, { span: s, children: [] }]),
  );
  const roots: TreeNode[] = [];
  for (const node of nodes.values()) {
    const p = node.span.parent_span_id;
    if (p && ids.has(p)) {
      nodes.get(p)!.children.push(node);
    } else {
      roots.push(node);
    }
  }
  const sortRec = (list: TreeNode[]) => {
    list.sort((a, b) => a.span.start_time - b.span.start_time);
    list.forEach((n) => sortRec(n.children));
  };
  sortRec(roots);
  return roots;
}

function SpanRow({ node, depth }: { node: TreeNode; depth: number }) {
  const [open, setOpen] = useState(true);
  const [expanded, setExpanded] = useState(false);
  const { span } = node;
  const hasChildren = node.children.length > 0;

  return (
    <div>
      <div
        className="flex items-center gap-2 py-1.5 px-2 rounded hover:bg-slate-800/50 cursor-pointer text-sm"
        style={{ paddingLeft: 8 + depth * 20 }}
        onClick={() => setExpanded((v) => !v)}
      >
        {hasChildren ? (
          <button
            onClick={(e) => {
              e.stopPropagation();
              setOpen((v) => !v);
            }}
            className="w-4 text-slate-500 hover:text-slate-300"
          >
            {open ? "▾" : "▸"}
          </button>
        ) : (
          <span className="w-4 text-slate-700">·</span>
        )}
        <span
          className="w-2.5 h-2.5 rounded-full shrink-0"
          style={{ background: serviceColor(span.service_name) }}
        />
        <span className="font-medium text-slate-200">{span.service_name}</span>
        <span className="text-slate-400">{span.operation_name}</span>
        <span className="ml-auto tabular-nums text-slate-400">
          {span.duration_ms.toFixed(1)} ms
        </span>
        <span
          className={`text-xs font-semibold ${
            span.status === "OK" ? "text-emerald-400" : "text-red-400"
          }`}
        >
          {span.status === "OK" ? "✅" : "❌"}
        </span>
      </div>

      {expanded && (
        <div
          className="mb-2 mr-2 rounded-lg bg-slate-900 border border-slate-800 p-3 text-xs space-y-2"
          style={{ marginLeft: 28 + depth * 20 }}
        >
          <div className="font-mono text-slate-500">
            span_id: <span className="text-slate-300">{span.span_id}</span>
            {span.parent_span_id && (
              <>
                {" "}· parent:{" "}
                <span className="text-slate-300">{span.parent_span_id}</span>
              </>
            )}
          </div>
          <div>
            <div className="text-slate-500 uppercase text-[10px] tracking-wider mb-1">
              Tags
            </div>
            <div className="flex flex-wrap gap-1">
              {Object.entries(span.tags).map(([k, v]) => (
                <span
                  key={k}
                  className="px-1.5 py-0.5 rounded bg-slate-800 font-mono text-[10px]"
                >
                  <span className="text-sky-400">{k}</span>=
                  <span className="text-slate-300">{v}</span>
                </span>
              ))}
            </div>
          </div>
          {span.logs.length > 0 && (
            <div>
              <div className="text-slate-500 uppercase text-[10px] tracking-wider mb-1">
                Logs
              </div>
              <div className="space-y-0.5 font-mono text-[10px] text-slate-400">
                {span.logs.map((l, i) => (
                  <div key={i}>{l}</div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {open &&
        node.children.map((c) => (
          <SpanRow key={c.span.span_id} node={c} depth={depth + 1} />
        ))}
    </div>
  );
}

export default function SpanTree({ spans }: Props) {
  const roots = useMemo(() => buildTree(spans), [spans]);
  return (
    <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-2">
      {roots.map((r) => (
        <SpanRow key={r.span.span_id} node={r} depth={0} />
      ))}
    </div>
  );
}
