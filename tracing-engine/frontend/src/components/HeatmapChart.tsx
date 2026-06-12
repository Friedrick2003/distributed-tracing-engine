import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { HeatmapData } from "../api/tracing";

const BUCKET_ORDER = ["0-50ms", "50-100ms", "100-200ms", "200-500ms", "500ms+"];

// green → yellow → red as latency increases
const BUCKET_COLORS = ["#22c55e", "#84cc16", "#eab308", "#f97316", "#ef4444"];

export default function HeatmapChart({ data }: { data: HeatmapData }) {
  const chartData = BUCKET_ORDER.map((bucket, i) => ({
    bucket,
    count: data[bucket] ?? 0,
    fill: BUCKET_COLORS[i],
  }));

  return (
    <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-4 h-[420px]">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={chartData} margin={{ top: 10, right: 20, left: 0, bottom: 5 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" vertical={false} />
          <XAxis
            dataKey="bucket"
            tick={{ fill: "#94a3b8", fontSize: 12 }}
            axisLine={{ stroke: "#334155" }}
            tickLine={false}
          />
          <YAxis
            allowDecimals={false}
            tick={{ fill: "#94a3b8", fontSize: 12 }}
            axisLine={{ stroke: "#334155" }}
            tickLine={false}
            label={{
              value: "span count",
              angle: -90,
              position: "insideLeft",
              fill: "#64748b",
              fontSize: 11,
            }}
          />
          <Tooltip
            cursor={{ fill: "rgba(148,163,184,0.08)" }}
            contentStyle={{
              background: "#1e293b",
              border: "1px solid #334155",
              borderRadius: 8,
              color: "#e2e8f0",
              fontSize: 12,
            }}
            formatter={(value: number) => [`${value} spans`, "count"]}
          />
          <Bar dataKey="count" radius={[6, 6, 0, 0]}>
            {chartData.map((entry) => (
              <Cell key={entry.bucket} fill={entry.fill} />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
