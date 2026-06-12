import { useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  formatTs,
  serviceColor,
  useServiceGraph,
  useTraces,
} from "../api/tracing";

function Skeleton() {
  return (
    <div className="space-y-2 animate-pulse">
      {Array.from({ length: 8 }).map((_, i) => (
        <div key={i} className="h-12 rounded-lg bg-slate-800/60" />
      ))}
    </div>
  );
}

function StatusBadge({ status }: { status: "OK" | "ERROR" }) {
  return status === "OK" ? (
    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
      ✅ OK
    </span>
  ) : (
    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold bg-red-500/15 text-red-400 border border-red-500/30">
      ❌ ERROR
    </span>
  );
}

export default function TraceExplorer() {
  const navigate = useNavigate();
  const [search, setSearch] = useState("");
  const [service, setService] = useState("");
  const [status, setStatus] = useState<"" | "OK" | "ERROR">("");

  const { data: traces, isLoading, isError, dataUpdatedAt } = useTraces({
    service: service || undefined,
    status: status || undefined,
  });
  const { data: graph } = useServiceGraph();
  const services = graph?.nodes.map((n) => n.name) ?? [];

  const onSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const id = search.trim();
    if (id) navigate(`/trace/${id}`);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <form onSubmit={onSearch} className="flex-1 min-w-[280px] flex gap-2">
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by exact Trace ID…"
            className="flex-1 bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-sm font-mono placeholder:font-sans focus:outline-none focus:border-sky-500"
          />
          <button
            type="submit"
            className="px-4 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 text-sm font-medium text-white"
          >
            Search
          </button>
        </form>

        <select
          value={service}
          onChange={(e) => setService(e.target.value)}
          className="bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-sky-500"
        >
          <option value="">All Services</option>
          {services.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>

        <select
          value={status}
          onChange={(e) => setStatus(e.target.value as "" | "OK" | "ERROR")}
          className="bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-sky-500"
        >
          <option value="">All Status</option>
          <option value="OK">OK</option>
          <option value="ERROR">ERROR</option>
        </select>
      </div>

      <div className="flex items-center justify-between text-xs text-slate-500">
        <span>
          {traces ? `${traces.length} traces` : "loading…"} · auto-refresh 5s
        </span>
        {dataUpdatedAt > 0 && (
          <span>updated {formatTs(dataUpdatedAt)}</span>
        )}
      </div>

      {isLoading ? (
        <Skeleton />
      ) : isError ? (
        <div className="p-6 rounded-lg bg-red-500/10 border border-red-500/30 text-red-300 text-sm">
          Failed to load traces — is the collector running?
        </div>
      ) : !traces || traces.length === 0 ? (
        <div className="p-10 rounded-lg bg-slate-900 border border-slate-800 text-center text-slate-400 text-sm">
          No traces yet. Run{" "}
          <code className="text-sky-400 font-mono">python load_gen.py</code> to
          generate traffic.
        </div>
      ) : (
        <div className="rounded-xl border border-slate-800 overflow-hidden">
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-slate-900 text-left text-slate-400 text-xs uppercase tracking-wider">
                <th className="px-4 py-3">Trace ID</th>
                <th className="px-4 py-3">Root Service</th>
                <th className="px-4 py-3 text-right">Total Spans</th>
                <th className="px-4 py-3 text-right">Duration</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Timestamp</th>
              </tr>
            </thead>
            <tbody>
              {traces.map((t) => (
                <tr
                  key={t.trace_id}
                  onClick={() => navigate(`/trace/${t.trace_id}`)}
                  className="border-t border-slate-800/70 hover:bg-slate-800/40 cursor-pointer transition-colors"
                >
                  <td className="px-4 py-3 font-mono text-sky-400 text-xs">
                    {t.trace_id.slice(0, 16)}…
                  </td>
                  <td className="px-4 py-3">
                    <span className="inline-flex items-center gap-2">
                      <span
                        className="w-2.5 h-2.5 rounded-full"
                        style={{ background: serviceColor(t.root_service) }}
                      />
                      {t.root_service}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums">
                    {t.span_count}
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums">
                    {t.duration_ms.toFixed(0)} ms
                  </td>
                  <td className="px-4 py-3">
                    <StatusBadge status={t.status} />
                  </td>
                  <td className="px-4 py-3 text-slate-400 tabular-nums">
                    {formatTs(t.start_time)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
