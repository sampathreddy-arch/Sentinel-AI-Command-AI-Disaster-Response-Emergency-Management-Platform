import { Navigate, Route, Routes } from "react-router-dom";
import { RefreshCw, ShieldAlert, TriangleAlert } from "lucide-react";
import { AppStoreProvider, useApp } from "./lib/store";
import Sidebar from "./components/Sidebar";
import Topbar from "./components/Topbar";
import Toasts from "./components/Toasts";
import CopilotDrawer from "./components/CopilotDrawer";
import SimulatorModal from "./components/SimulatorModal";
import { Spinner } from "./components/ui";
import CommandCenter from "./pages/CommandCenter";
import LiveMap from "./pages/LiveMap";
import Incidents from "./pages/Incidents";
import Agents from "./pages/Agents";
import Resources from "./pages/Resources";
import Evacuation from "./pages/Evacuation";
import Analytics from "./pages/Analytics";

function BootScreen({ error, onRetry }) {
  return (
    <div className="grid-bg flex min-h-screen items-center justify-center px-6">
      <div className="w-full max-w-md text-center">
        <div className="mx-auto mb-6 flex h-16 w-16 items-center justify-center rounded-2xl bg-gradient-to-br from-ember-300 to-ember-600 text-ink-950 shadow-[0_16px_50px_-10px_rgba(255,122,26,0.8)]">
          <ShieldAlert size={30} strokeWidth={2.3} />
        </div>
        <p className="text-[22px] font-extrabold tracking-[-0.02em] text-mist-50">SENTINEL</p>
        <p className="mt-1 font-mono text-[10px] font-medium uppercase tracking-[0.3em] text-ember-400">AI Command</p>

        {error ? (
          <div className="mt-8 rounded-2xl border border-crit-500/30 bg-crit-500/[0.07] px-6 py-6 text-left">
            <div className="flex items-start gap-3">
              <TriangleAlert size={18} className="mt-0.5 shrink-0 text-crit-300" />
              <div>
                <p className="text-sm font-semibold text-mist-50">Command core unreachable</p>
                <p className="mt-1 text-xs leading-relaxed text-mist-400">
                  {error}. Start the FastAPI backend on port 8000 (<code className="rounded bg-white/[0.07] px-1 py-0.5 font-mono text-[11px] text-ember-300">run_backend.ps1</code> or{" "}
                  <code className="rounded bg-white/[0.07] px-1 py-0.5 font-mono text-[11px] text-ember-300">uvicorn app.main:app</code> from the backend folder), then retry.
                </p>
              </div>
            </div>
            <button type="button" onClick={onRetry} className="btn-primary mt-5 w-full">
              <RefreshCw size={14} /> Retry connection
            </button>
          </div>
        ) : (
          <div className="mt-8 flex flex-col items-center gap-3">
            <Spinner size={20} className="text-ember-400" />
            <p className="font-mono text-[10px] uppercase tracking-[0.22em] text-mist-500">Linking to command core…</p>
          </div>
        )}
      </div>
    </div>
  );
}

function Shell() {
  const { state, booting, bootError, reload } = useApp();

  if (booting && !state) return <BootScreen />;
  if (!state) return <BootScreen error={bootError || "No operational state returned"} onRetry={reload} />;

  return (
    <div className="flex h-screen overflow-hidden">
      <Sidebar />
      <div className="flex min-w-0 flex-1 flex-col">
        <Topbar />
        <main className="flex-1 overflow-y-auto">
          <Routes>
            <Route path="/" element={<CommandCenter />} />
            <Route path="/map" element={<LiveMap />} />
            <Route path="/incidents" element={<Incidents />} />
            <Route path="/agents" element={<Agents />} />
            <Route path="/resources" element={<Resources />} />
            <Route path="/evacuation" element={<Evacuation />} />
            <Route path="/analytics" element={<Analytics />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </main>
      </div>
      <CopilotDrawer />
      <SimulatorModal />
      <Toasts />
    </div>
  );
}

export default function App() {
  return (
    <AppStoreProvider>
      <Shell />
    </AppStoreProvider>
  );
}
