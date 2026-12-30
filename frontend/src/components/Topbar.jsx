import { useEffect, useState } from "react";
import { useLocation } from "react-router-dom";
import { FlaskConical, Menu, RefreshCw, Sparkles, Workflow } from "lucide-react";
import { useApp } from "../lib/store";
import { cx, formatClock, ALERT_META } from "../lib/format";
import { Spinner } from "./ui";
import { HazardIcon } from "./icons";

const PAGE_META = [
  { match: /^\/$/, title: "Command Center", sub: "Unified operational picture & AI commander's brief" },
  { match: /^\/map/, title: "Live Map", sub: "Ward risk surface, assets and hazard-aware routes" },
  { match: /^\/incidents/, title: "Incident Queue", sub: "Fuzzy triage, AI analysis and field tasking" },
  { match: /^\/agents/, title: "AI Agent Workflow", sub: "LangGraph multi-agent trace and SOP reasoning" },
  { match: /^\/resources/, title: "Resource Planner", sub: "Optimal capability-slot dispatch under ETA constraints" },
  { match: /^\/evacuation/, title: "Evacuation Planner", sub: "Hazard-aware A* routing vs. fastest-path baseline" },
  { match: /^\/analytics/, title: "Analytics & Models", sub: "Risk ensemble, ML validation, Bayesian network & knowledge base" },
];

export default function Topbar() {
  const { state, runAgents, busy, refresh, setSimulatorOpen, setMobileNavOpen, openCopilot } = useApp();
  const location = useLocation();
  const [now, setNow] = useState(new Date());
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, []);

  const meta = PAGE_META.find((m) => m.match.test(location.pathname)) || PAGE_META[0];
  const scenario = state?.scenario;
  const alert = scenario ? ALERT_META[scenario.alert_level] || ALERT_META.yellow : null;

  const handleRefresh = async () => {
    setRefreshing(true);
    await refresh({ silent: false });
    setRefreshing(false);
  };

  return (
    <header className="sticky top-0 z-40 flex h-16 items-center justify-between gap-4 border-b border-white/[0.06] bg-ink-950/80 px-4 backdrop-blur-xl sm:px-6">
      <div className="flex min-w-0 items-center gap-3">
        <button
          type="button"
          onClick={() => setMobileNavOpen(true)}
          className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-white/10 bg-white/[0.03] text-mist-200 lg:hidden"
          aria-label="Open navigation"
        >
          <Menu size={18} />
        </button>
        <div className="min-w-0">
          <h1 className="truncate text-[15px] font-semibold tracking-[-0.01em] text-mist-50 sm:text-base">{meta.title}</h1>
          <p className="hidden truncate text-[11.5px] text-mist-500 sm:block">{meta.sub}</p>
        </div>
      </div>

      <div className="flex items-center gap-2 sm:gap-3">
        {scenario ? (
          <div className="hidden items-center gap-2.5 rounded-lg border border-white/[0.07] bg-white/[0.025] px-3 py-1.5 xl:flex">
            <HazardIcon hazard={scenario.hazard} size={14} style={{ color: ALERT_META[scenario.alert_level]?.hex }} />
            <span className="max-w-[210px] truncate text-xs font-medium text-mist-200">{scenario.name}</span>
            <span className={cx("rounded px-1.5 py-0.5 font-mono text-[9.5px] font-semibold uppercase tracking-wider", alert.bg, alert.text)}>
              {scenario.alert_level}
            </span>
          </div>
        ) : null}

        <div className="hidden items-center gap-2 border-l border-white/[0.07] pl-3 md:flex">
          <span className="num text-[15px] font-medium tabular-nums text-mist-100">{formatClock(now)}</span>
          <span className="font-mono text-[9.5px] uppercase tracking-[0.14em] text-mist-500">
            {now.toLocaleDateString("en-GB", { day: "2-digit", month: "short" })}
          </span>
        </div>

        <button type="button" onClick={handleRefresh} className="btn-ghost btn-sm h-9 w-9 !px-0" title="Refresh live state" aria-label="Refresh live state">
          <RefreshCw size={15} className={refreshing ? "animate-spin" : ""} />
        </button>
        <button type="button" onClick={() => setSimulatorOpen(true)} className="btn-outline btn-sm hidden h-9 sm:inline-flex">
          <FlaskConical size={14} className="text-ember-400" />
          Simulate
        </button>
        <button
          type="button"
          onClick={() => runAgents()}
          disabled={Boolean(busy.agents)}
          className="btn-primary btn-sm h-9"
        >
          {busy.agents ? <Spinner size={14} /> : <Workflow size={14} />}
          <span className="hidden sm:inline">{busy.agents ? "Agents working…" : "Run AI assessment"}</span>
          <span className="sm:hidden">AI run</span>
        </button>
        <button type="button" onClick={() => openCopilot()} className="btn-outline btn-sm h-9 !px-2.5 xl:hidden" title="Open Copilot" aria-label="Open Copilot">
          <Sparkles size={14} className="text-ember-400" />
        </button>
      </div>
    </header>
  );
}
