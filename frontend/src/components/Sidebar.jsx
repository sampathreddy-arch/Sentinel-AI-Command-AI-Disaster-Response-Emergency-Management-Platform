import { NavLink, Link } from "react-router-dom";
import {
  Bot, Boxes, ChartNoAxesCombined, Cpu, LayoutDashboard, Map as MapIcon, Radio, Route, ShieldAlert,
  Siren, Sparkles, Workflow, X,
} from "lucide-react";
import { useApp } from "../lib/store";
import { cx, ALERT_META, HAZARD_META, timeAgo } from "../lib/format";
import { HazardIcon } from "./icons";
import { Pill } from "./ui";

const NAV_GROUPS = [
  {
    label: "Operations",
    items: [
      { to: "/", label: "Command Center", icon: LayoutDashboard, end: true },
      { to: "/map", label: "Live Map", icon: MapIcon },
    ],
  },
  {
    label: "Response",
    items: [
      { to: "/incidents", label: "Incidents", icon: Siren, badge: "incidents" },
      { to: "/agents", label: "AI Agents", icon: Workflow },
      { to: "/resources", label: "Resource Planner", icon: Boxes },
      { to: "/evacuation", label: "Evacuation", icon: Route },
    ],
  },
  {
    label: "Intelligence",
    items: [{ to: "/analytics", label: "Analytics", icon: ChartNoAxesCombined }],
  },
];

function SidebarContent({ onNavigate }) {
  const { state, openCopilot, setSimulatorOpen } = useApp();
  if (!state) return null;
  const { scenario, kpis, agent_run: run, model_info: modelInfo } = state;
  const alert = ALERT_META[scenario.alert_level] || ALERT_META.yellow;
  const hazard = HAZARD_META[scenario.hazard] || HAZARD_META.flood;
  const llmReady = Boolean(modelInfo?.llm?.configured);

  return (
    <div className="flex h-full flex-col">
      {/* Brand */}
      <div className="flex items-center justify-between gap-3 px-5 pb-5 pt-5">
        <Link to="/" onClick={onNavigate} className="flex items-center gap-3 group">
          <span className="relative flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-ember-300 to-ember-600 text-ink-950 shadow-[0_8px_24px_-6px_rgba(255,122,26,0.7)]">
            <ShieldAlert size={21} strokeWidth={2.4} />
            <span className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full border-2 border-ink-900 bg-crit-400 animate-blink" />
          </span>
          <span className="leading-none">
            <span className="block text-[17px] font-extrabold tracking-[-0.02em] text-mist-50">SENTINEL</span>
            <span className="mt-1 block font-mono text-[9px] font-medium uppercase tracking-[0.26em] text-ember-400">AI Command</span>
          </span>
        </Link>
        {onNavigate ? (
          <button type="button" onClick={onNavigate} className="rounded-lg p-1.5 text-mist-400 hover:bg-white/5 hover:text-white lg:hidden" aria-label="Close navigation">
            <X size={18} />
          </button>
        ) : null}
      </div>

      {/* Scenario card */}
      <div className="px-4">
        <button
          type="button"
          onClick={() => {
            setSimulatorOpen(true);
            onNavigate?.();
          }}
          className="group w-full rounded-xl border border-white/[0.07] bg-gradient-to-b from-white/[0.045] to-transparent p-3.5 text-left transition-colors hover:border-ember-500/35"
          title="Open scenario simulator"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-2 font-mono text-[10px] uppercase tracking-[0.16em] text-mist-500">
              <Radio size={11} className={cx("text-crit-400", scenario.alert_level === "red" && "animate-pulse")} />
              Live theatre
            </span>
            <span className={cx("h-2 w-2 rounded-full", alert.dot)} />
          </div>
          <div className="mt-2.5 flex items-start gap-2.5">
            <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-white/[0.08] bg-ink-900" style={{ color: hazard.color }}>
              <HazardIcon hazard={scenario.hazard} size={16} />
            </span>
            <div className="min-w-0">
              <p className="truncate text-[13px] font-semibold leading-snug text-mist-50">{scenario.name}</p>
              <p className="mt-0.5 text-[11px] text-mist-400">Mumbai Metropolitan Region</p>
            </div>
          </div>
          <div className="mt-2.5 flex items-center gap-1.5">
            <Pill meta={alert} dot className="uppercase tracking-wider font-mono text-[9.5px]">
              {alert.label}
            </Pill>
            {scenario.simulated ? (
              <span className="chip border-ember-500/30 bg-ember-500/10 text-[10px] text-ember-300">Simulated</span>
            ) : (
              <span className="chip text-[10px]">Baseline</span>
            )}
          </div>
        </button>
      </div>

      {/* Navigation */}
      <nav className="mt-5 flex-1 overflow-y-auto px-3 pb-3">
        {NAV_GROUPS.map((group) => (
          <div key={group.label} className="mb-5">
            <p className="label px-3 pb-2">{group.label}</p>
            <ul className="space-y-1">
              {group.items.map((item) => {
                const Icon = item.icon;
                return (
                  <li key={item.to}>
                    <NavLink
                      to={item.to}
                      end={item.end}
                      onClick={onNavigate}
                      className={({ isActive }) =>
                        cx(
                          "group relative flex items-center gap-3 rounded-lg px-3 py-2 text-[13px] font-medium transition-all",
                          isActive
                            ? "bg-gradient-to-r from-ember-500/[0.16] to-transparent text-mist-50"
                            : "text-mist-400 hover:bg-white/[0.04] hover:text-mist-100",
                        )
                      }
                    >
                      {({ isActive }) => (
                        <>
                          {isActive ? <span className="absolute left-0 top-1/2 h-5 w-[3px] -translate-y-1/2 rounded-r-full bg-ember-400 shadow-[0_0_10px_rgba(255,154,61,0.7)]" /> : null}
                          <Icon size={17} strokeWidth={2} className={isActive ? "text-ember-400" : "text-mist-500 group-hover:text-mist-300"} />
                          <span className="flex-1">{item.label}</span>
                          {item.badge === "incidents" && kpis.active_incidents > 0 ? (
                            <span className={cx(
                              "rounded-md px-1.5 py-0.5 font-mono text-[10px] font-medium",
                              kpis.critical_incidents > 0 ? "bg-crit-500/20 text-crit-300" : "bg-white/[0.07] text-mist-300",
                            )}>
                              {kpis.active_incidents}
                            </span>
                          ) : null}
                        </>
                      )}
                    </NavLink>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>

      {/* Bottom */}
      <div className="border-t border-white/[0.06] p-4">
        <button
          type="button"
          onClick={() => {
            openCopilot();
            onNavigate?.();
          }}
          className="group flex w-full items-center gap-3 rounded-xl border border-ember-500/25 bg-gradient-to-r from-ember-500/[0.14] to-transparent px-3.5 py-3 text-left transition-colors hover:border-ember-500/50"
        >
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-ember-300 to-ember-600 text-ink-950">
            <Sparkles size={15} />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-[13px] font-semibold text-mist-50">Ask Sentinel Copilot</span>
            <span className="block truncate text-[11px] text-mist-400">Situation · risk · evacuation</span>
          </span>
          <Bot size={16} className="text-ember-400/70 transition-transform group-hover:translate-x-0.5" />
        </button>

        <div className="mt-3 rounded-xl border border-white/[0.06] bg-ink-950/50 px-3.5 py-3">
          <div className="flex items-center justify-between text-[11px]">
            <span className="flex items-center gap-1.5 text-mist-400">
              <Cpu size={12} className={llmReady ? "text-ok-400" : "text-ember-400"} />
              Reasoning engine
            </span>
            <span className={cx("font-mono text-[10px] font-medium uppercase tracking-wider", llmReady ? "text-ok-300" : "text-ember-300")}>
              {llmReady ? "LLM + local" : "Local · offline"}
            </span>
          </div>
          <div className="mt-2 flex items-center justify-between text-[11px] text-mist-500">
            <span className="flex items-center gap-1.5">
              <Cpu size={12} /> Last assessment
            </span>
            <span className="font-mono text-[10px] text-mist-400">{run ? timeAgo(run.finished_at) : "—"}</span>
          </div>
          <div className="mt-1.5 flex items-center justify-between text-[11px] text-mist-500">
            <span className="flex items-center gap-1.5">
              <Cpu size={12} /> Agent runs
            </span>
            <span className="font-mono text-[10px] text-mist-400">{state.agent_runs_count}</span>
          </div>
        </div>
        <p className="mt-3 px-1 font-mono text-[9px] uppercase tracking-[0.18em] text-mist-600">Sentinel v1.0 · EOC Grade</p>
      </div>
    </div>
  );
}

export default function Sidebar() {
  const { mobileNavOpen, setMobileNavOpen } = useApp();
  return (
    <>
      <aside className="hidden lg:flex w-[256px] shrink-0 flex-col border-r border-white/[0.06] bg-ink-900/70 backdrop-blur-xl">
        <SidebarContent />
      </aside>
      {mobileNavOpen ? (
        <div className="fixed inset-0 z-[110] lg:hidden">
          <div className="absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={() => setMobileNavOpen(false)} aria-hidden />
          <div className="absolute left-0 top-0 h-full w-[272px] border-r border-white/10 bg-ink-900 shadow-2xl animate-[slide-in_0.25s_ease-out_both]">
            <SidebarContent onNavigate={() => setMobileNavOpen(false)} />
          </div>
        </div>
      ) : null}
    </>
  );
}
