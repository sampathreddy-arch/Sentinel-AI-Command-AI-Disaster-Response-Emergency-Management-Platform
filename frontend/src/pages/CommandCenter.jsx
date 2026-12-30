import { useMemo } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  Activity,
  ArrowRight,
  ArrowUpRight,
  Boxes,
  CheckCircle2,
  ChevronRight,
  Clock,
  MapPin,
  Megaphone,
  Radio,
  RefreshCw,
  Route,
  ShieldCheck,
  Siren,
  Sparkles,
  TrendingDown,
  TrendingUp,
  TriangleAlert,
  Users,
  Workflow,
  Zap,
} from "lucide-react";
import { useApp } from "../lib/store";
import {
  cx,
  fmtCompact,
  fmtInt,
  fmtNum,
  formatDateTime,
  formatTime,
  timeAgo,
  ALERT_META,
  HAZARD_META,
  RISK_META,
  TIER_META,
  STATUS_META,
} from "../lib/format";
import { HazardIcon } from "../components/icons";
import { Panel, PanelHeader, Pill, RiskPill, TierPill, StatusPill, AlertPill, ScoreRing, Progress, Spinner, EmptyState } from "../components/ui";
import { RiskTrendChart } from "../components/charts";

const SEG_COLORS = { severe: "#f04343", high: "#ff9d3f", moderate: "#ffc53d", low: "#34d399" };

function KpiCard({ icon: Icon, label, children, footer, tone = "ember", className }) {
  const toneMap = {
    ember: "border-ember-500/25 bg-ember-500/10 text-ember-400",
    crit: "border-crit-500/30 bg-crit-500/10 text-crit-300",
    ok: "border-ok-400/25 bg-ok-400/10 text-ok-300",
    sky: "border-sky-400/25 bg-sky-400/10 text-sky-300",
    violet: "border-violet-400/25 bg-violet-400/10 text-violet-300",
  };
  return (
    <div className={cx("panel panel-hover flex flex-col p-4", className)}>
      <div className="flex items-start justify-between gap-3">
        <p className="label leading-snug">{label}</p>
        <span className={cx("flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border", toneMap[tone])}>
          <Icon size={15} strokeWidth={2.1} />
        </span>
      </div>
      <div className="mt-2.5 flex-1">{children}</div>
      {footer ? <div className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 border-t border-white/[0.055] pt-2.5 text-[11px] text-mist-400">{footer}</div> : null}
    </div>
  );
}

function SectionLink({ to, children }) {
  return (
    <Link to={to} className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11.5px] font-medium text-ember-300 transition-colors hover:bg-ember-500/10 hover:text-ember-200">
      {children} <ChevronRight size={13} />
    </Link>
  );
}

const ACTIVITY_ICON = {
  incident: Siren,
  alert: Megaphone,
  dispatch: Boxes,
  ai: Sparkles,
  simulation: Zap,
  sensor: Radio,
};

const ACTIVITY_TONE = {
  critical: "border-crit-500/30 bg-crit-500/10 text-crit-300",
  warning: "border-ember-500/30 bg-ember-500/10 text-ember-300",
  info: "border-sky-400/25 bg-sky-400/10 text-sky-300",
  success: "border-ok-400/25 bg-ok-400/10 text-ok-300",
};

export default function CommandCenter() {
  const {
    state,
    busy,
    approveAllocation,
    optimizeAllocation,
    openCopilot,
    setSimulatorOpen,
  } = useApp();
  const navigate = useNavigate();

  const {
    scenario,
    kpis,
    zones,
    incidents,
    alerts,
    activity,
    risk_history,
    allocation,
    agent_run: run,
    shelters,
    generated_at,
  } = state;

  const alertMeta = ALERT_META[scenario.alert_level] || ALERT_META.yellow;
  const hazardMeta = HAZARD_META[scenario.hazard] || HAZARD_META.flood;
  const approved = allocation.status === "approved" || allocation.status === "dispatched";
  const summary = allocation.summary;
  const totalWards = zones.length || 12;

  const topZones = zones.slice(0, 6);
  const priorityIncidents = useMemo(
    () => incidents.filter((i) => i.status !== "resolved").slice(0, 5),
    [incidents],
  );
  const evacPlans = run?.evacuation_plan?.plans || [];
  const brief = run?.brief;
  const pendingActions = (brief?.priority_actions || []).filter((a) => a.priority === "P1" || a.priority === "P2").slice(0, 3);
  const zoneName = useMemo(() => Object.fromEntries(zones.map((z) => [z.id, z.name])), [zones]);

  const severePct = (kpis.severe_zones / totalWards) * 100;
  const highPct = (kpis.high_zones / totalWards) * 100;
  const modPct = (kpis.moderate_zones / totalWards) * 100;
  const lowPct = (kpis.low_zones / totalWards) * 100;
  const topMeta = RISK_META[kpis.top_risk_zone?.risk_level] || RISK_META.severe;

  return (
    <div className="mx-auto max-w-[1560px] space-y-4 p-4 sm:p-6">
      {/* ---------------------------------------------------------- Hero */}
      <section
        className={cx(
          "relative overflow-hidden rounded-2xl border p-5 sm:p-6 animate-[fade-up_0.35s_cubic-bezier(0.16,1,0.3,1)_both]",
          scenario.alert_level === "red"
            ? "border-crit-500/25 bg-gradient-to-r from-crit-500/[0.13] via-ember-500/[0.05] to-transparent"
            : "border-ember-500/25 bg-gradient-to-r from-ember-500/[0.12] via-ember-500/[0.04] to-transparent",
        )}
      >
        <div
          className="pointer-events-none absolute -right-24 -top-32 h-80 w-80 rounded-full blur-3xl"
          style={{ background: scenario.alert_level === "red" ? "rgba(240,67,67,0.14)" : "rgba(255,122,26,0.14)" }}
        />
        <div className="relative flex flex-col gap-6 xl:flex-row xl:items-center xl:justify-between">
          <div className="flex items-start gap-4">
            <span
              className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl border border-white/10 bg-ink-950/60 shadow-inner"
              style={{ color: hazardMeta.color }}
            >
              <HazardIcon hazard={scenario.hazard} size={26} strokeWidth={2} />
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="flex items-center gap-1.5 font-mono text-[10px] font-medium uppercase tracking-[0.18em] text-mist-400">
                  <span className={cx("h-1.5 w-1.5 rounded-full", alertMeta.dot, scenario.alert_level === "red" && "animate-pulse")} />
                  Live operation · Mumbai Metropolitan Region
                </span>
                {scenario.simulated ? (
                  <span className="rounded border border-ember-500/35 bg-ember-500/10 px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-wider text-ember-300">
                    Simulated scenario
                  </span>
                ) : null}
              </div>
              <div className="mt-1.5 flex flex-wrap items-center gap-2.5">
                <h2 className="text-[22px] font-bold leading-tight tracking-[-0.02em] text-mist-50 sm:text-[26px]">{scenario.name}</h2>
                <AlertPill level={scenario.alert_level} />
              </div>
              <p className="mt-2 max-w-3xl text-[13px] leading-relaxed text-mist-300">{scenario.description}</p>
              <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-[10px] uppercase tracking-wider text-mist-500">
                <span className="flex items-center gap-1.5">
                  <Clock size={11} /> Activated {formatDateTime(scenario.started_at)}
                </span>
                <span className="flex items-center gap-1.5">
                  <Zap size={11} /> Assessment {formatDateTime(run.finished_at)}
                </span>
                <span className="flex items-center gap-1.5 text-mist-400">
                  <Sparkles size={11} className="text-ember-400" /> Confidence {Math.round((brief?.confidence || 0.93) * 100)}%
                </span>
              </div>
            </div>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-2">
            {approved ? (
              <span className="inline-flex h-10 items-center gap-2 rounded-lg border border-ok-400/35 bg-ok-400/10 px-3.5 text-[13px] font-semibold text-ok-300">
                <CheckCircle2 size={15} /> Dispatch approved · {allocation.assignments?.length || 0} units committed
              </span>
            ) : (
              <button type="button" onClick={approveAllocation} disabled={Boolean(busy.approve || busy.optimize)} className="btn-primary h-10 px-4">
                {busy.approve ? <Spinner size={15} /> : <ShieldCheck size={16} />}
                {busy.approve ? "Dispatching…" : `Approve & dispatch ${summary.units_assigned} units`}
              </button>
            )}
            <button
              type="button"
              onClick={optimizeAllocation}
              disabled={Boolean(busy.optimize || busy.approve)}
              className="btn-outline h-10"
              title="Re-run the Hungarian optimiser on the current incident queue"
            >
              {busy.optimize ? <Spinner size={14} /> : <RefreshCw size={14} />}
              Re-optimise
            </button>
            <button type="button" onClick={() => setSimulatorOpen(true)} className="btn-outline h-10">
              <Zap size={14} className="text-ember-400" /> Simulate
            </button>
            <button type="button" onClick={() => openCopilot()} className="btn-outline h-10 !px-3" title="Ask Sentinel Copilot">
              <Sparkles size={15} className="text-ember-400" />
            </button>
          </div>
        </div>
      </section>

      {/* ----------------------------------------------------------- KPIs */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-6">
        <KpiCard icon={Activity} label="Composite risk index" tone="ember" footer={<span>Driven by <strong className="font-semibold text-mist-200">{kpis.top_risk_zone?.name}</strong> · {kpis.top_risk_zone?.risk_score.toFixed(1)}/100</span>}>
          <div className="flex items-center justify-between gap-2">
            <div>
              <p className="num text-[32px] font-medium leading-none text-mist-50">
                {kpis.composite_risk.toFixed(1)}
                <span className="ml-1 text-sm text-mist-500">/100</span>
              </p>
              <RiskPill level={kpis.top_risk_zone?.risk_level} label={topMeta.label} className="mt-2.5" />
            </div>
            <ScoreRing value={kpis.composite_risk} size={74} stroke={6} color={topMeta.hex} sublabel="Risk" />
          </div>
        </KpiCard>

        <KpiCard
          icon={TriangleAlert}
          label="Wards in severe / high"
          tone="crit"
          footer={
            <>
              <span className="flex items-center gap-1.5"><span className="h-1.5 w-1.5 rounded-full bg-crit-400" />{kpis.severe_zones} severe</span>
              <span className="flex items-center gap-1.5"><span className="h-1.5 w-1.5 rounded-full bg-ember-400" />{kpis.high_zones} high</span>
              <span className="ml-auto font-mono text-[10px] text-mist-500">{kpis.evacuation_population ? `${fmtCompact(kpis.evacuation_population)} evac` : ""}</span>
            </>
          }
        >
          <p className="num text-[32px] font-medium leading-none text-mist-50">
            {kpis.severe_zones + kpis.high_zones}
            <span className="ml-1 text-sm text-mist-500">/ {totalWards} wards</span>
          </p>
          <div className="mt-3 flex h-2 w-full gap-0.5 overflow-hidden rounded-full bg-white/[0.04]">
            <span style={{ width: `${severePct}%`, background: SEG_COLORS.severe }} />
            <span style={{ width: `${highPct}%`, background: SEG_COLORS.high }} />
            <span style={{ width: `${modPct}%`, background: SEG_COLORS.moderate, opacity: 0.75 }} />
            <span style={{ width: `${lowPct}%`, background: SEG_COLORS.low, opacity: 0.7 }} />
          </div>
          <p className="mt-2 text-[11px] text-mist-400">
            {kpis.moderate_zones} moderate · {kpis.low_zones} low risk
          </p>
        </KpiCard>

        <KpiCard
          icon={Users}
          label="Population at risk"
          tone="sky"
          footer={<span>{fmtCompact(kpis.total_population)} residents in theatre · {fmtCompact(kpis.evacuation_population)} in wards flagged for evacuation</span>}
        >
          <p className="num text-[32px] font-medium leading-none text-mist-50">
            {fmtCompact(kpis.population_at_risk)}
            <span className="ml-1.5 text-sm text-mist-500">people</span>
          </p>
          <div className="mt-3 flex items-center gap-2">
            <Progress value={kpis.population_at_risk_pct} tone="#38bdf8" />
            <span className="num shrink-0 text-[11px] text-mist-300">{kpis.population_at_risk_pct.toFixed(0)}%</span>
          </div>
          <p className="mt-2 text-[11px] text-mist-400">Live in moderate, high or severe wards</p>
        </KpiCard>

        <KpiCard
          icon={Siren}
          label="Active incidents"
          tone="crit"
          footer={
            <>
              {kpis.critical_incidents > 0 ? <TierPill tier="P1" showScore={false} /> : null}
              {kpis.urgent_incidents > 0 ? <TierPill tier="P2" showScore={false} /> : null}
              <span className="ml-auto font-mono text-[10px] text-mist-500">{kpis.open_incidents} open · {kpis.in_progress_incidents} in progress</span>
            </>
          }
        >
          <div className="flex items-baseline gap-2">
            <p className="num text-[32px] font-medium leading-none text-mist-50">{kpis.active_incidents}</p>
            <span className="text-sm text-mist-500">in queue</span>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-1.5">
            <span className="chip border-crit-500/30 bg-crit-500/10 text-crit-300">{kpis.critical_incidents} critical</span>
            <span className="chip border-ember-500/30 bg-ember-500/10 text-ember-300">{kpis.urgent_incidents} urgent</span>
            <span className="chip">{kpis.resolved_incidents} resolved</span>
          </div>
          <p className="mt-2 text-[11px] text-mist-400">Avg fuzzy urgency score {fmtNum(kpis.avg_priority_score, 1)}/100</p>
        </KpiCard>

        <KpiCard
          icon={Boxes}
          label="Dispatch coverage"
          tone="ok"
          footer={
            <>
              <span>{summary.slots_filled}/{summary.slots_total} capability slots matched</span>
              {summary.gaps_count > 0 ? (
                <span className="ml-auto font-mono text-[10px] text-ember-300">{summary.gaps_count} gap{summary.gaps_count === 1 ? "" : "s"}</span>
              ) : (
                <span className="ml-auto font-mono text-[10px] text-ok-300">no gaps</span>
              )}
            </>
          }
        >
          <div className="flex items-end justify-between gap-3">
            <p className="num text-[32px] font-medium leading-none text-mist-50">
              {summary.coverage_pct.toFixed(1)}
              <span className="ml-0.5 text-base text-mist-500">%</span>
            </p>
            <span
              className={cx(
                "mb-0.5 rounded-md border px-2 py-0.5 font-mono text-[9.5px] font-semibold uppercase tracking-wider",
                approved ? "border-ok-400/35 bg-ok-400/10 text-ok-300" : "border-ember-500/35 bg-ember-500/10 text-ember-300",
              )}
            >
              {approved ? "Dispatched" : "Awaiting approval"}
            </span>
          </div>
          <div className="mt-3">
            <Progress value={summary.coverage_pct} tone={approved ? "#34d399" : "#ff7a1a"} />
          </div>
          <p className="mt-2 text-[11px] text-mist-400">
            {summary.units_assigned} units · avg ETA {fmtNum(summary.avg_eta_min, 1)} min · {summary.available_resources} available
          </p>
        </KpiCard>

        <KpiCard
          icon={Route}
          label="Shelter capacity"
          tone="violet"
          footer={
            <>
              <span>{kpis.shelters_open} shelters open</span>
              <span className="ml-auto font-mono text-[10px] text-mist-500">{kpis.shelters_high_occupancy} near capacity</span>
            </>
          }
        >
          <p className="num text-[32px] font-medium leading-none text-mist-50">
            {fmtInt(kpis.shelter_available)}
            <span className="ml-1.5 text-sm text-mist-500">beds free</span>
          </p>
          <div className="mt-3 flex items-center gap-2">
            <Progress value={kpis.shelter_occupancy_pct} tone="#a78bfa" />
            <span className="num shrink-0 text-[11px] text-mist-300">{kpis.shelter_occupancy_pct.toFixed(0)}%</span>
          </div>
          <p className="mt-2 text-[11px] text-mist-400">
            {fmtCompact(kpis.shelter_occupancy)} occupied of {fmtCompact(kpis.shelter_capacity)} capacity
          </p>
        </KpiCard>
      </div>

      {/* ------------------------------------------- Trend + Command brief */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <div className="space-y-4 xl:col-span-8">
          <Panel className="animate-[fade-up_0.4s_cubic-bezier(0.16,1,0.3,1)_both]">
            <PanelHeader
              title="Composite risk trajectory"
              subtitle="Population-weighted risk index across all 12 wards · rolling 24-hour window"
              icon={Activity}
              action={
                <div className="hidden items-center gap-3 sm:flex">
                  <span className="flex items-center gap-1.5 text-[11px] text-mist-400">
                    <span className="h-1.5 w-1.5 rounded-full bg-ember-400" /> Now{" "}
                    <span className="num font-medium text-mist-100">{kpis.composite_risk.toFixed(1)}</span>
                  </span>
                  <Pill meta={{ bg: "bg-crit-500/10", border: "border-crit-500/25", text: "text-crit-300" }} className="font-mono text-[10px]">
                    Peak alerts {risk_history.filter((h) => h.risk >= 65).length ? risk_history[risk_history.length - 1].label : "—"}
                  </Pill>
                </div>
              }
            />
            <div className="px-4 pb-4">
              <RiskTrendChart data={risk_history} height={236} />
              <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.055] px-2 pt-3 text-[11px] text-mist-500">
                <span>
                  Risk index fuses <span className="text-mist-300">HazardImpactNet</span> Bayesian posterior (68%) with{" "}
                  <span className="text-mist-300">FloodRisk-ML</span> logistic probability (32%).
                </span>
                <span className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-wider">
                  <span className="h-px w-4 border-t border-dashed border-crit-400" /> Evacuation threshold 65
                </span>
              </div>
            </div>
          </Panel>

          <Panel>
            <PanelHeader
              title="High-risk wards"
              subtitle="Ranked by weighted ensemble score · click through for full evidence on the live map"
              icon={TriangleAlert}
              action={<SectionLink to="/map">Open live map</SectionLink>}
            />
            <div className="px-5 pb-4">
              <div className="hidden grid-cols-[28px_minmax(0,1.4fr)_minmax(0,1.6fr)_120px_84px] items-center gap-3 border-b border-white/[0.06] pb-2 font-mono text-[9.5px] uppercase tracking-[0.14em] text-mist-500 md:grid">
                <span>#</span>
                <span>Ward</span>
                <span>Primary drivers</span>
                <span>Risk score</span>
                <span className="text-right">Posture</span>
              </div>
              <ul className="divide-y divide-white/[0.045]">
                {topZones.map((z, idx) => {
                  const meta = RISK_META[z.risk_level] || RISK_META.moderate;
                  return (
                    <li key={z.id}>
                      <button
                        type="button"
                        onClick={() => navigate(`/map?zone=${z.id}`)}
                        className="group grid w-full grid-cols-[24px_minmax(0,1fr)_auto] items-center gap-3 py-3 text-left transition-colors hover:bg-white/[0.025] md:grid-cols-[28px_minmax(0,1.4fr)_minmax(0,1.6fr)_120px_84px]"
                      >
                        <span className={cx("num text-xs font-medium", idx === 0 ? "text-ember-300" : "text-mist-500")}>
                          {String(idx + 1).padStart(2, "0")}
                        </span>
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="truncate text-[13.5px] font-semibold text-mist-50 group-hover:text-white">{z.name}</span>
                            <span className="hidden shrink-0 font-mono text-[9.5px] uppercase tracking-wider text-mist-500 lg:inline">Ward {z.ward}</span>
                          </div>
                          <div className="mt-0.5 flex items-center gap-2 text-[11px] text-mist-500">
                            <span>{fmtCompact(z.population)} residents</span>
                            {z.risk_delta ? (
                              <span className={cx("inline-flex items-center gap-0.5 font-mono text-[10px]", z.risk_delta > 0 ? "text-crit-300" : "text-ok-300")}>
                                {z.risk_delta > 0 ? <TrendingUp size={10} /> : <TrendingDown size={10} />}
                                {z.risk_delta > 0 ? "+" : ""}
                                {z.risk_delta.toFixed(1)}
                              </span>
                            ) : null}
                          </div>
                          <div className="mt-1.5 flex flex-wrap items-center gap-1.5 md:hidden">
                            <RiskPill level={z.risk_level} label={z.risk_label} className="!px-1.5 !py-0 text-[10px]" />
                            {z.evacuation_recommended ? (
                              <span className="font-mono text-[9px] uppercase tracking-wider text-crit-300">Evac flag</span>
                            ) : null}
                          </div>
                          <div className="mt-1 flex flex-wrap gap-1 md:hidden">
                            {z.drivers?.slice(0, 3).map((d) => (
                              <span key={d} className="chip !py-0 text-[10px]">{d}</span>
                            ))}
                          </div>
                        </div>
                        <div className="hidden min-w-0 md:block">
                          <div className="flex flex-wrap gap-1">
                            {z.drivers?.slice(0, 3).map((d) => (
                              <span key={d} className="chip !py-0 text-[10px]">{d}</span>
                            ))}
                          </div>
                      </div>
                        <div>
                          <div className="flex items-baseline justify-between gap-2">
                            <span className="num text-[15px] font-medium" style={{ color: meta.hex }}>{z.risk_score.toFixed(1)}</span>
                            <span className="num text-[10px] text-mist-500">/100</span>
                          </div>
                          <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-white/[0.06]">
                            <div className="h-full rounded-full transition-[width] duration-700" style={{ width: `${z.risk_score}%`, background: meta.hex, boxShadow: `0 0 10px ${meta.hex}55` }} />
                          </div>
                        </div>
                        <div className="hidden flex-col items-end gap-1 md:flex">
                          <RiskPill level={z.risk_level} label={z.risk_label} />
                          {z.evacuation_recommended ? (
                            <span className="font-mono text-[9px] uppercase tracking-wider text-crit-300">Evac flag</span>
                          ) : null}
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          </Panel>
        </div>

        <div className="space-y-4 xl:col-span-4">
          {/* Commander's brief */}
          <Panel className="relative overflow-hidden">
            <div className="pointer-events-none absolute -right-16 -top-16 h-44 w-44 rounded-full bg-ember-500/[0.09] blur-2xl" />
            <PanelHeader
              title="AI Commander's Brief"
              subtitle={`${run.framework} · ${run.path?.length || 6} agents · ${run.llm_mode === "llm" ? "LLM narrative" : "grounded local reasoning"}`}
              icon={Sparkles}
              action={<Pill meta={{ bg: "bg-ok-400/10", border: "border-ok-400/25", text: "text-ok-300" }} dot className="font-mono text-[10px]">{(brief?.confidence * 100 || 93).toFixed(0)}% conf</Pill>}
            />
            <div className="space-y-3.5 px-5 pb-4">
              <p className="text-[13px] leading-relaxed text-mist-200">{brief?.executive_summary}</p>

              <div>
                <p className="label mb-1.5">Key findings</p>
                <ul className="space-y-1.5">
                  {(brief?.key_findings || []).slice(0, 4).map((f) => (
                    <li key={f} className="flex gap-2 text-[12.5px] leading-snug text-mist-300">
                      <span className="mt-[7px] h-1 w-1 shrink-0 rounded-full bg-ember-400" />
                      <span>{f}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div>
                <p className="label mb-1.5">Priority actions</p>
                <div className="space-y-2">
                  {pendingActions.map((a, i) => {
                    const tmeta = TIER_META[a.priority] || TIER_META.P2;
                    return (
                      <div key={`${a.rule_id}-${i}`} className="rounded-xl border border-white/[0.07] bg-white/[0.025] p-3">
                        <div className="flex flex-wrap items-center gap-2">
                          <TierPill tier={a.priority} />
                          <span className="font-mono text-[9.5px] uppercase tracking-wider text-mist-500">{a.owner} · {a.timeframe}</span>
                          {a.rule_id ? <span className="ml-auto font-mono text-[9.5px] text-ember-400/80">{a.rule_id}</span> : null}
                        </div>
                        <p className="mt-1.5 text-[12.5px] leading-snug text-mist-200">{a.action}</p>
                        {a.incident_id ? (
                          <button
                            type="button"
                            onClick={() => navigate(`/incidents?focus=${a.incident_id}`)}
                            className="mt-2 inline-flex items-center gap-1 text-[11px] font-semibold text-ember-300 hover:text-ember-200"
                          >
                            Open {a.incident_id} <ArrowUpRight size={12} />
                          </button>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 border-t border-white/[0.055] pt-3.5">
                <Link to="/agents" className="btn-outline btn-sm">
                  <Workflow size={13} /> Agent trace
                </Link>
                <button type="button" onClick={() => openCopilot("Summarise the current situation and what I should do next")} className="btn-outline btn-sm">
                  <Sparkles size={13} className="text-ember-400" /> Ask Copilot
                </button>
                <span className="ml-auto font-mono text-[9.5px] uppercase tracking-wider text-mist-600">{run.duration_ms} ms · run {run.mode}</span>
              </div>
            </div>
          </Panel>

          {/* Dispatch plan */}
          <Panel>
            <PanelHeader
              title="Optimal dispatch plan"
              subtitle="Exact Hungarian assignment · priority × hazard-aware ETA utility"
              icon={Boxes}
              action={
                <Pill
                  meta={approved ? { bg: "bg-ok-400/10", border: "border-ok-400/25", text: "text-ok-300" } : { bg: "bg-ember-500/10", border: "border-ember-500/30", text: "text-ember-300" }}
                  dot
                >
                  {approved ? "Approved" : "Recommended"}
                </Pill>
              }
            />
            <div className="px-5 pb-4">
              <div className="grid grid-cols-3 gap-2">
                <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] px-3 py-2.5">
                  <p className="label">Coverage</p>
                  <p className="num mt-1 text-lg font-medium text-mist-50">{summary.coverage_pct.toFixed(1)}%</p>
                </div>
                <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] px-3 py-2.5">
                  <p className="label">Units</p>
                  <p className="num mt-1 text-lg font-medium text-mist-50">{summary.units_assigned}</p>
                </div>
                <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] px-3 py-2.5">
                  <p className="label">Avg ETA</p>
                  <p className="num mt-1 text-lg font-medium text-mist-50">{fmtNum(summary.avg_eta_min, 1)}<span className="text-[11px] text-mist-500"> min</span></p>
                </div>
              </div>

              <div className="mt-3 space-y-1.5">
                {(allocation.assignments || []).slice(0, 3).map((a) => (
                  <div key={a.resource_id} className="flex items-center gap-2.5 rounded-lg border border-white/[0.055] bg-white/[0.02] px-2.5 py-2">
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-ember-500/12 font-mono text-[9px] font-bold text-ember-300">
                      {a.incident_tier}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[12px] font-semibold text-mist-100">{a.resource_name}</p>
                      <p className="truncate text-[10.5px] text-mist-500">→ {a.incident_id} · {a.incident_zone_name}</p>
                    </div>
                    <span className="num shrink-0 text-[11.5px] font-medium text-ember-300">{fmtNum(a.eta_min, 0)} min</span>
                  </div>
                ))}
              </div>

              {allocation.gaps?.length ? (
                <div className="mt-3 flex items-start gap-2 rounded-lg border border-ember-500/20 bg-ember-500/[0.06] px-3 py-2 text-[11.5px] leading-snug text-ember-200/90">
                  <TriangleAlert size={13} className="mt-0.5 shrink-0 text-ember-400" />
                  <span>
                    {allocation.gaps.length} unmet capability gap{allocation.gaps.length === 1 ? "" : "s"} —{" "}
                    {allocation.gaps.map((g) => `${g.incident_id} (${g.missing_types.map((m) => m.label).join(", ")})`).join("; ")}.
                  </span>
                </div>
              ) : null}

              <div className="mt-3.5 flex items-center gap-2">
                {approved ? (
                  <span className="btn-ok btn-sm flex-1 !py-2">
                    <CheckCircle2 size={14} /> {allocation.assignments?.length || 0} units dispatched
                  </span>
                ) : (
                  <button type="button" onClick={approveAllocation} disabled={Boolean(busy.approve || busy.optimize)} className="btn-primary btn-sm flex-1 !py-2">
                    {busy.approve ? <Spinner size={14} /> : <ShieldCheck size={14} />}
                    {busy.approve ? "Dispatching…" : "Approve & dispatch"}
                  </button>
                )}
                <Link to="/resources" className="btn-outline btn-sm !py-2">
                  Planner <ArrowRight size={13} />
                </Link>
              </div>
            </div>
          </Panel>
        </div>
      </div>

      {/* --------------------------------------- Incidents + Evacuation */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <Panel className="xl:col-span-7">
          <PanelHeader
            title="Priority incident queue"
            subtitle="Ranked by Mamdani fuzzy urgency (life threat · population impact · time pressure)"
            icon={Siren}
            action={<SectionLink to="/incidents">All incidents</SectionLink>}
          />
          <div className="px-5 pb-4">
            {priorityIncidents.length === 0 ? (
              <EmptyState icon={CheckCircle2} title="Queue clear" message="No unresolved incidents at this time." />
            ) : (
              <ul className="divide-y divide-white/[0.045]">
                {priorityIncidents.map((inc) => {
                  const tmeta = TIER_META[inc.priority_tier] || TIER_META.P3;
                  const smeta = STATUS_META[inc.status] || STATUS_META.open;
                  return (
                    <li key={inc.id}>
                      <button
                        type="button"
                        onClick={() => navigate(`/incidents?focus=${inc.id}`)}
                        className="group flex w-full items-start gap-3 py-3 text-left transition-colors hover:bg-white/[0.025]"
                      >
                        <div className="flex w-[52px] shrink-0 flex-col items-center gap-1">
                          <TierPill tier={inc.priority_tier} />
                          <span className="num text-[10px] text-mist-500">{Math.round(inc.priority_score)}/100</span>
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                            <span className="font-mono text-[10.5px] font-medium tracking-wide text-mist-400">{inc.id}</span>
                            <span className={cx("rounded px-1.5 py-0.5 text-[10px] font-semibold", smeta.bg, smeta.text)}>{smeta.label}</span>
                            {inc.assigned_units?.length ? (
                              <span className="font-mono text-[9.5px] uppercase tracking-wider text-ok-300">{inc.assigned_units.length} unit{inc.assigned_units.length === 1 ? "" : "s"} assigned</span>
                            ) : (
                              <span className="font-mono text-[9.5px] uppercase tracking-wider text-ember-300">unassigned</span>
                            )}
                          </div>
                          <p className="mt-1 truncate text-[13.5px] font-semibold text-mist-50 group-hover:text-white">{inc.title}</p>
                          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-mist-500">
                            <span className="inline-flex items-center gap-1"><MapPin size={11} /> {zoneName[inc.zone_id] || inc.zone_id}{inc.location_detail ? ` · ${inc.location_detail}` : ""}</span>
                            <span className="inline-flex items-center gap-1"><Users size={11} /> {fmtInt(inc.people_affected)} affected{inc.trapped ? ` · ${inc.trapped} trapped` : ""}</span>
                            <span className="inline-flex items-center gap-1"><Clock size={11} /> {timeAgo(inc.reported_at)}</span>
                          </div>
                        </div>
                        <ChevronRight size={16} className="mt-1 shrink-0 text-mist-600 transition-transform group-hover:translate-x-0.5 group-hover:text-ember-400" />
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </Panel>

        <Panel className="xl:col-span-5">
          <PanelHeader
            title="Evacuation routes"
            subtitle="Hazard-aware A* for wards breaching the 65-point evacuation threshold"
            icon={Route}
            action={<SectionLink to="/evacuation">Open planner</SectionLink>}
          />
          <div className="px-5 pb-4">
            {evacPlans.length === 0 ? (
              <EmptyState icon={Route} title="No wards flagged for evacuation" message="No ward currently exceeds the composite-risk evacuation threshold." />
            ) : (
              <ul className="space-y-2">
                {evacPlans.slice(0, 4).map((p) => (
                  <li key={p.origin_id}>
                    <button
                      type="button"
                      onClick={() => navigate(`/evacuation?zone=${p.origin_id}`)}
                      className="group flex w-full items-center gap-3 rounded-xl border border-white/[0.065] bg-white/[0.02] px-3.5 py-3 text-left transition-colors hover:border-ember-500/35 hover:bg-ember-500/[0.045]"
                    >
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-ember-500/25 bg-ember-500/10 text-ember-400">
                        <Route size={16} />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[13px] font-semibold text-mist-50">
                          {p.origin_name} <span className="mx-1 text-mist-600">→</span> {p.shelter_name}
                        </p>
                        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-mist-500">
                          <span className="num text-mist-300">{fmtNum(p.eta_min, 0)} min</span>
                          <span>{fmtNum(p.distance_km, 1)} km</span>
                          <span>Exposure {Math.round(p.hazard_exposure * 100)}%</span>
                          <span className="font-mono text-[9.5px] uppercase tracking-wider text-mist-600">Risk {p.risk_score.toFixed(0)}</span>
                        </div>
                      </div>
                      <div className="hidden shrink-0 text-right sm:block">
                        <p className="label">Suitability</p>
                        <p className="num text-[14px] font-medium text-ember-300">{p.suitability.toFixed(0)}</p>
                      </div>
                      <ChevronRight size={15} className="shrink-0 text-mist-600 transition-transform group-hover:translate-x-0.5 group-hover:text-ember-400" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <div className="mt-3 flex items-center justify-between rounded-xl border border-white/[0.06] bg-white/[0.02] px-3.5 py-2.5 text-[11.5px] text-mist-400">
              <span className="flex items-center gap-2">
                <Users size={13} className="text-ember-400" />
                {fmtCompact(kpis.evacuation_population)} residents in {evacPlans.length} evacuation zone{evacPlans.length === 1 ? "" : "s"}
              </span>
              <span className="font-mono text-[9.5px] uppercase tracking-wider text-mist-600">{fmtCompact(kpis.shelter_available)} shelter beds free</span>
            </div>
          </div>
        </Panel>
      </div>

      {/* ------------------------------------------- Alerts + Activity log */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <Panel className="xl:col-span-6">
          <PanelHeader
            title="Active alerts"
            subtitle="Official advisories fused with sensor triggers"
            icon={Megaphone}
            action={<Pill className="font-mono text-[10px]">{alerts.length} active</Pill>}
          />
          <div className="space-y-2 px-5 pb-4">
            {alerts.map((a) => {
              const am = ALERT_META[a.level] || ALERT_META.yellow;
              return (
                <div key={a.id} className="rounded-xl border border-white/[0.065] bg-white/[0.02] px-3.5 py-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <AlertPill level={a.level} />
                    <span className="font-mono text-[9.5px] uppercase tracking-wider text-mist-500">{a.id} · {a.source}</span>
                    <span className="ml-auto font-mono text-[9.5px] text-mist-600">{timeAgo(a.issued_at)}</span>
                  </div>
                  <p className="mt-2 text-[13px] font-semibold leading-snug text-mist-50">{a.title}</p>
                  <p className="mt-1 text-[12px] leading-relaxed text-mist-400">{a.message}</p>
                  <div className="mt-2 flex flex-wrap gap-1">
                    {a.zone_ids?.map((zid) => (
                      <button
                        key={zid}
                        type="button"
                        onClick={() => navigate(`/map?zone=${zid}`)}
                        className="chip !py-0 text-[10px] transition-colors hover:border-ember-500/40 hover:text-ember-200"
                      >
                        <MapPin size={9} /> {zoneName[zid] || zid}
                      </button>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </Panel>

        <Panel className="xl:col-span-6">
          <PanelHeader
            title="Operations log"
            subtitle="Chronological feed of incidents, alerts and AI decisions"
            icon={Activity}
            action={<span className="font-mono text-[9.5px] uppercase tracking-wider text-mist-600">State refreshed {formatTime(generated_at)}</span>}
          />
          <div className="px-5 pb-4">
            <ol className="relative space-y-3 before:absolute before:bottom-2 before:left-[15px] before:top-2 before:w-px before:bg-white/[0.07]">
              {activity.slice(0, 9).map((item) => {
                const Icon = ACTIVITY_ICON[item.type] || Activity;
                return (
                  <li key={item.id} className="relative flex items-start gap-3">
                    <span className={cx("relative z-10 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border bg-ink-850", ACTIVITY_TONE[item.severity] || ACTIVITY_TONE.info)}>
                      <Icon size={14} />
                    </span>
                    <div className="min-w-0 flex-1 pt-0.5">
                      <div className="flex items-start justify-between gap-3">
                        <p className="text-[12.5px] font-semibold leading-snug text-mist-100">{item.title}</p>
                        <span className="shrink-0 font-mono text-[9.5px] text-mist-600">{timeAgo(item.ts)}</span>
                      </div>
                      {item.description ? <p className="mt-0.5 text-[11.5px] leading-snug text-mist-500">{item.description}</p> : null}
                    </div>
                  </li>
                );
              })}
            </ol>
          </div>
        </Panel>
      </div>

      <footer className="flex flex-wrap items-center justify-between gap-2 px-1 pb-2 font-mono text-[9.5px] uppercase tracking-[0.16em] text-mist-600">
        <span>Sentinel AI Command · Emergency Operations Centre · Mumbai Metropolitan Region</span>
        <span>Fusion of Bayesian inference · ML · fuzzy triage · ILP matching · heuristic routing · LangGraph agents</span>
      </footer>
    </div>
  );
}
