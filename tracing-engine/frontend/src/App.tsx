import { NavLink, Route, Routes } from "react-router-dom";
import TraceExplorer from "./pages/TraceExplorer";
import TraceDetail from "./pages/TraceDetail";
import Graph from "./pages/Graph";
import Heatmap from "./pages/Heatmap";

const navClass = ({ isActive }: { isActive: boolean }) =>
  `px-3 py-1.5 rounded-md text-sm font-medium transition-colors ${
    isActive
      ? "bg-sky-500/20 text-sky-300"
      : "text-slate-400 hover:text-slate-200 hover:bg-slate-800"
  }`;

export default function App() {
  return (
    <div className="min-h-screen">
      <header className="border-b border-slate-800 bg-slate-900/80 backdrop-blur sticky top-0 z-20">
        <div className="max-w-7xl mx-auto px-4 h-14 flex items-center gap-6">
          <div className="flex items-center gap-2">
            <span className="text-xl">🛰️</span>
            <h1 className="font-bold text-slate-100 tracking-tight">
              Tracing Engine
            </h1>
          </div>
          <nav className="flex gap-1">
            <NavLink to="/" end className={navClass}>
              Traces
            </NavLink>
            <NavLink to="/graph" className={navClass}>
              Service Graph
            </NavLink>
            <NavLink to="/heatmap" className={navClass}>
              Latency Heatmap
            </NavLink>
          </nav>
        </div>
      </header>
      <main className="max-w-7xl mx-auto px-4 py-6">
        <Routes>
          <Route path="/" element={<TraceExplorer />} />
          <Route path="/trace/:traceId" element={<TraceDetail />} />
          <Route path="/graph" element={<Graph />} />
          <Route path="/heatmap" element={<Heatmap />} />
        </Routes>
      </main>
    </div>
  );
}
