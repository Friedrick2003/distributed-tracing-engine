import { useState } from "react";
import { useHeatmap, useServiceGraph } from "../api/tracing";
import HeatmapChart from "../components/HeatmapChart";

export default function Heatmap() {
  const [service, setService] = useState("");
  const { data, isLoading, isError } = useHeatmap(service || undefined);
  const { data: graph } = useServiceGraph();
  const services = graph?.nodes.map((n) => n.name) ?? [];

  const total = data ? Object.values(data).reduce((a, b) => a + b, 0) : 0;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-slate-100">Latency Heatmap</h2>
          <p className="text-xs text-slate-500 mt-1">
            Distribution of span durations across latency buckets
            {data && ` · ${total} spans`}
          </p>
        </div>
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
      </div>

      {isLoading ? (
        <div className="h-[420px] rounded-xl bg-slate-800/60 animate-pulse" />
      ) : isError || !data ? (
        <div className="p-10 rounded-xl bg-slate-900 border border-slate-800 text-center text-slate-400 text-sm">
          Failed to load heatmap data.
        </div>
      ) : (
        <HeatmapChart data={data} />
      )}
    </div>
  );
}
