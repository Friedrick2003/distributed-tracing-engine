import { useQuery } from "@tanstack/react-query";

// ----------------------------------------------------------------------- //
// Types (mirror collector models)
// ----------------------------------------------------------------------- //
export interface Span {
  trace_id: string;
  span_id: string;
  parent_span_id: string | null;
  service_name: string;
  operation_name: string;
  start_time: number; // unix ms
  end_time: number; // unix ms
  duration_ms: number;
  status: "OK" | "ERROR";
  tags: Record<string, string>;
  logs: string[];
}

export interface TraceSummary {
  trace_id: string;
  root_service: string;
  root_operation: string;
  span_count: number;
  duration_ms: number;
  status: "OK" | "ERROR";
  start_time: number;
  services: string[];
}

export interface ServiceNode {
  name: string;
  span_count: number;
  avg_latency_ms: number;
  error_rate: number; // 0..1
}

export interface ServiceEdge {
  source: string;
  target: string;
  call_count: number;
  avg_latency_ms: number;
  error_rate: number; // 0..1
}

export interface ServiceGraphData {
  nodes: ServiceNode[];
  edges: ServiceEdge[];
}

export type HeatmapData = Record<string, number>;

// ----------------------------------------------------------------------- //
// Fetch helpers
// ----------------------------------------------------------------------- //
const BASE = "/api";

async function fetchJson<T>(path: string): Promise<T> {
  const res = await fetch(`${BASE}${path}`);
  if (!res.ok) {
    throw new Error(`${res.status} ${res.statusText}`);
  }
  return res.json() as Promise<T>;
}

// ----------------------------------------------------------------------- //
// React Query hooks
// ----------------------------------------------------------------------- //
export interface TraceFilters {
  status?: "OK" | "ERROR";
  service?: string;
  search?: string;
}

export function useTraces(filters: TraceFilters = {}) {
  const params = new URLSearchParams();
  if (filters.status) params.set("status", filters.status);
  if (filters.service) params.set("service", filters.service);
  if (filters.search) params.set("search", filters.search);
  const qs = params.toString() ? `?${params.toString()}` : "";

  return useQuery<TraceSummary[]>({
    queryKey: ["traces", filters],
    queryFn: () => fetchJson<TraceSummary[]>(`/traces${qs}`),
    refetchInterval: 5000, // poll every 5s
    staleTime: 4000,
  });
}

export function useTrace(traceId: string | undefined) {
  return useQuery<Span[]>({
    queryKey: ["trace", traceId],
    queryFn: () => fetchJson<Span[]>(`/trace/${traceId}`),
    enabled: Boolean(traceId),
    retry: 1,
  });
}

export function useServiceGraph() {
  return useQuery<ServiceGraphData>({
    queryKey: ["services"],
    queryFn: () => fetchJson<ServiceGraphData>("/services"),
    refetchInterval: 10000,
  });
}

export function useHeatmap(service?: string) {
  const qs = service ? `?service=${encodeURIComponent(service)}` : "";
  return useQuery<HeatmapData>({
    queryKey: ["heatmap", service ?? "all"],
    queryFn: () => fetchJson<HeatmapData>(`/heatmap${qs}`),
    refetchInterval: 10000,
  });
}

// ----------------------------------------------------------------------- //
// Shared UI helpers
// ----------------------------------------------------------------------- //
export const SERVICE_COLORS: Record<string, string> = {
  "api-gateway": "#38bdf8", // sky
  "order-service": "#a78bfa", // violet
  "payment-service": "#fbbf24", // amber
};

export function serviceColor(name: string): string {
  if (SERVICE_COLORS[name]) return SERVICE_COLORS[name];
  // deterministic fallback colour
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) % 360;
  return `hsl(${h}, 70%, 60%)`;
}

export function formatTs(ms: number): string {
  return new Date(ms).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}
