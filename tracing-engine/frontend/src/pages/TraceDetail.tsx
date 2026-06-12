import { Link, useParams } from "react-router-dom";
import { formatTs, useTrace } from "../api/tracing";
import Waterfall from "../components/Waterfall";
import SpanTree from "../components/SpanTree";

export default function TraceDetail() {
  const { traceId } = useParams<{ traceId: string }>();
  const { data: spans, isLoading, isError } = useTrace(traceId);

  if (isLoading) {
    return (
      <div className="space-y-3 animate-pulse">
        <div className="h-8 w-2/3 bg-slate-800 rounded" />
        <div className="h-64 bg-slate-800/60 rounded-xl" />
        <div className="h-48 bg-slate-800/60 rounded-xl" />
      </div>
    );
  }

  if (isError || !spans || spans.length === 0) {
    return (
      <div className="p-8 rounded-xl bg-red-500/10 border border-red-500/30 text-center">
        <p className="text-red-300 mb-3">
          Trace <code className="font-mono">{traceId}</code> not found.
        </p>
        <Link to="/" className="text-sky-400 hover:underline text-sm">
          ← Back to Trace Explorer
        </Link>
      </div>
    );
  }

  const t0 = Math.min(...spans.map((s) => s.start_time));
  const t1 = Math.max(...spans.map((s) => s.end_time));
  const hasError = spans.some((s) => s.status === "ERROR");

  return (
    <div className="space-y-5">
      <div>
        <Link to="/" className="text-sm text-sky-400 hover:underline">
          ← Traces
        </Link>
        <div className="flex flex-wrap items-center gap-3 mt-2">
          <h2 className="text-lg font-bold font-mono text-slate-100 break-all">
            {traceId}
          </h2>
          {hasError ? (
            <span className="px-2 py-0.5 rounded-full text-xs font-semibold bg-red-500/15 text-red-400 border border-red-500/30">
              ❌ ERROR
            </span>
          ) : (
            <span className="px-2 py-0.5 rounded-full text-xs font-semibold bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
              ✅ OK
            </span>
          )}
        </div>
        <p className="text-xs text-slate-500 mt-1">
          {spans.length} spans · {(t1 - t0).toFixed(1)} ms total · started{" "}
          {formatTs(t0)}
        </p>
      </div>

      <section>
        <h3 className="text-sm font-semibold text-slate-300 uppercase tracking-wider mb-2">
          Waterfall
        </h3>
        <Waterfall spans={spans} />
      </section>

      <section>
        <h3 className="text-sm font-semibold text-slate-300 uppercase tracking-wider mb-2">
          Spans
        </h3>
        <SpanTree spans={spans} />
      </section>
    </div>
  );
}
