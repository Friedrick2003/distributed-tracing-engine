import { useServiceGraph } from "../api/tracing";
import ServiceGraph from "../components/ServiceGraph";

export default function Graph() {
  const { data, isLoading, isError } = useServiceGraph();

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-lg font-bold text-slate-100">
          Service Dependency Graph
        </h2>
        <p className="text-xs text-slate-500 mt-1">
          Nodes are services (drag to rearrange). Edges show call direction
          with average latency and error rate. Node colour: green &lt;5% ·
          yellow 5–20% · red &gt;20% error rate.
        </p>
      </div>

      {isLoading ? (
        <div className="h-[480px] rounded-xl bg-slate-800/60 animate-pulse" />
      ) : isError || !data || data.nodes.length === 0 ? (
        <div className="p-10 rounded-xl bg-slate-900 border border-slate-800 text-center text-slate-400 text-sm">
          No service data yet — generate some traffic first.
        </div>
      ) : (
        <ServiceGraph data={data} />
      )}

      <div className="flex gap-4 text-xs text-slate-400">
        <span className="flex items-center gap-1.5">
          <span className="w-3 h-3 rounded-full bg-green-500/30 border-2 border-green-500" />
          &lt; 5% errors
        </span>
        <span className="flex items-center gap-1.5">
          <span className="w-3 h-3 rounded-full bg-yellow-500/30 border-2 border-yellow-500" />
          5–20% errors
        </span>
        <span className="flex items-center gap-1.5">
          <span className="w-3 h-3 rounded-full bg-red-500/30 border-2 border-red-500" />
          &gt; 20% errors
        </span>
      </div>
    </div>
  );
}
