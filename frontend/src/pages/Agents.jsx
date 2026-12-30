import { useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  Activity,
  ArrowRight,
  BookOpen,
  Boxes,
  BrainCircuit,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Cpu,
  Database,
  Gauge,
  Network,
  Radio,
  Route,
  ShieldCheck,
  Sparkles,
  Timer,
  TriangleAlert,
  Workflow,
  Zap,
} from "lucide-react";
import { useApp } from "../lib/store";
import {
  cx,
  fmtNum,
  formatDateTime,
  formatTime,
  RISK_META,
  TIER_META,
  titleCase,
} from "../lib/format";
import {
  Panel,
  PanelHeader,
  Pill,
  RiskPill,
  ScoreRing,
  Spinner,
  TierPill,
} from "../components/ui";

const STEP_META = {
  perception: { icon: Radio, phase: "Sense", tone: "#38bdf8" },
  risk_analyst: { icon: Activity, phase: "Understand", tone: "#ff9d3f" },
  knowledge_reasoner: { icon: BookOpen, phase: "Reason", tone: "#a78bfa" },
  resource_planner: { icon: Boxes, phase: "Decide", tone: "#34d399" },
  evacuation_router: { icon: Route, phase: "Plan", tone: "#facc15" },
  commander: { icon: ShieldCheck, phase: "Act", tone: "#ff5c5c" },
  monitoring_brief: { icon: Gauge, phase: "Monitor", tone: "#94a3b8" },
};

const SEVERITY_TONE = {
  critical: "border-crit-500/30 bg-crit-500/10 text-crit-300",
  high: "border-ember-500/30 bg-ember-500/10 text-ember-300",
  medium: "border-amber-400/25 bg-amber-400/10 text-amber-200",
  low: "border-white/10 bg-white/[0.05] text-mist-300",
};

/* ------------------------------------------------------- Detail renderers */
function DetailPerception({ details }) {
  return (
    <div className="space-y-3">
      <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
        {(details.signals || []).map((s) => (
          <div key={s.label} className="rounded-lg border border-white/[0.06] bg-white/[0.02] px-3 py-2.5">
            <p className="label">{s.label}</p>
            <p className="mt-1 text-[12.5px] font-medium text-mist-100">{s.value}</p>
          </div>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2 text-[11px] text-mist-500">
        <span className="chip">Scenario · {details.scenario}</span>
        <span className="chip">Telemetry freshness · {details.data_freshness}</span>
      </div>
    </div>
  );
}

function DetailRisk({ details }) {
  const means = details.component_means || {};
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-3 gap-2">
        {[
          { label: "Mean hazard trigger", value: means.trigger_prob },
          { label: "Mean hazard impact", value: means.hazard_prob },
          { label: "Mean flood ML prob", value: means.ml_flood_prob },
        ].map((m) => (
          <div key={m.label} className="rounded-lg border border-white/[0.06] bg-white/[0.02] px-3 py-2.5">
            <p className="label">{m.label}</p>
            <p className="num mt-1 text-[16px] font-medium text-mist-50">{Math.round((m.value || 0) * 100)}%</p>
          </div>
        ))}
      </div>

      <div>
        <p className="label mb-1.5">Top ward risks</p>
        <div className="overflow-hidden rounded-xl border border-white/[0.06]">
          <table className="w-full text-left text-[12px]">
            <thead className="bg-white/[0.035] font-mono text-[9px] uppercase tracking-wider text-mist-500">
              <tr>
                <th className="px-3 py-2 font-medium">Ward</th>
                <th className="px-2 py-2 font-medium">Score</th>
                <th className="hidden px-2 py-2 font-medium sm:table-cell">Drivers</th>
                <th className="px-3 py-2 text-right font-medium">Posture</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.045]">
              {(details.top_risks || []).map((z) => (
                <tr key={z.id}>
                  <td className="px-3 py-2 font-medium text-mist-100">{z.name}</td>
                  <td className="num px-2 py-2 text-mist-200">{z.risk_score.toFixed(1)}</td>
                  <td className="hidden px-2 py-2 text-[11px] text-mist-500 sm:table-cell">{z.drivers?.slice(0, 2).join(" · ")}</td>
                  <td className="px-3 py-2 text-right">
                    <RiskPill level={z.risk_level} label={z.risk_label} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="flex flex-wrap gap-1.5">
        {(details.model_stack || []).map((m) => (
          <span key={m} className="chip"><Cpu size={10} className="text-ember-400" /> {m}</span>
        ))}
      </div>
    </div>
  );
}

function DetailKnowledge({ details }) {
  const inferences = details.inferences || [];
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2 text-[11px]">
        <span className="chip border-violet-400/25 bg-violet-400/10 text-violet-200">{details.rule_engine}</span>
        {details.escalation_needed ? (
          <span className="chip border-crit-500/30 bg-crit-500/10 text-crit-300"><TriangleAlert size={10} /> Escalation gate passed</span>
        ) : (
          <span className="chip">Escalation gate not triggered</span>
        )}
        {details.gate_evidence ? (
          <span className="font-mono text-[9.5px] uppercase tracking-wider text-mist-600">
            severe wards {details.gate_evidence.severe_zones} · P1 {details.gate_evidence.p1_incidents} · alert {details.gate_evidence.scenario_level}
          </span>
        ) : null}
      </div>
      <div className="max-h-[330px] space-y-1.5 overflow-y-auto pr-1">
        {inferences.map((inf, i) => (
          <div key={`${inf.rule_id}-${i}`} className="rounded-lg border border-white/[0.055] bg-white/[0.02] px-3 py-2.5">
            <div className="flex items-center gap-2">
              <span className="rounded bg-white/[0.06] px-1.5 py-0.5 font-mono text-[9px] font-semibold text-violet-200">{inf.rule_id}</span>
              <span className="truncate text-[12px] font-semibold text-mist-100">{inf.name}</span>
              <span className={cx("ml-auto shrink-0 rounded border px-1.5 py-0.5 font-mono text-[8.5px] uppercase tracking-wider", SEVERITY_TONE[inf.severity] || SEVERITY_TONE.low)}>
                {inf.severity}
              </span>
              <span className="num shrink-0 font-mono text-[10px] text-mist-500">{Math.round((inf.confidence || 0) * 100)}%</span>
            </div>
            <p className="mt-1.5 text-[11.5px] leading-snug text-mist-300">{inf.conclusion}</p>
            {inf.action ? <p className="mt-1 text-[11px] leading-snug text-mist-500">→ {inf.action}</p> : null}
          </div>
        ))}
      </div>
    </div>
  );
}

function DetailPlanner({ details }) {
  const s = details.summary || {};
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {[
          { label: "Weighted coverage", value: `${fmtNum(s.coverage_pct, 1)}%` },
          { label: "Units assigned", value: s.units_assigned },
          { label: "Avg hazard ETA", value: `${fmtNum(s.avg_eta_min, 1)} min` },
          { label: "Capability gaps", value: s.gaps_count, tone: s.gaps_count ? "text-ember-300" : "text-ok-300" },
        ].map((k) => (
          <div key={k.label} className="rounded-lg border border-white/[0.06] bg-white/[0.02] px-3 py-2.5">
            <p className="label">{k.label}</p>
            <p className={cx("num mt-1 text-[16px] font-medium", k.tone || "text-mist-50")}>{k.value}</p>
          </div>
        ))}
      </div>

      <div>
        <p className="label mb-1.5">Assignments ({details.assignments?.length || 0})</p>
        <div className="max-h-[220px] overflow-y-auto rounded-xl border border-white/[0.06]">
          <table className="w-full text-left text-[11.5px]">
            <thead className="sticky top-0 bg-ink-800 font-mono text-[9px] uppercase tracking-wider text-mist-500">
              <tr>
                <th className="px-3 py-2 font-medium">Unit</th>
                <th className="px-2 py-2 font-medium">Incident</th>
                <th className="px-2 py-2 text-right font-medium">ETA</th>
                <th className="px-3 py-2 text-right font-medium">Utility</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.045]">
              {(details.assignments || []).map((a) => (
                <tr key={a.resource_id}>
                  <td className="px-3 py-1.5">
                    <span className="font-medium text-mist-100">{a.resource_name}</span>
                    <span className="ml-1.5 font-mono text-[9.5px] text-mist-600">{a.resource_id}</span>
                  </td>
                  <td className="px-2 py-1.5">
                    <span className="font-mono text-[10px] text-ember-300">{a.incident_id}</span>
                    <span className="ml-1.5 text-[10.5px] text-mist-500">{a.incident_zone_name}</span>
                  </td>
                  <td className="num px-2 py-1.5 text-right text-mist-200">{fmtNum(a.eta_min, 0)}m</td>
                  <td className="num px-3 py-1.5 text-right text-mist-300">{fmtNum(a.utility, 1)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {details.gaps?.length ? (
        <div>
          <p className="label mb-1.5">Unresolved capability gaps</p>
          <div className="space-y-1.5">
            {details.gaps.map((g) => (
              <div key={g.incident_id} className="flex items-start gap-2.5 rounded-lg border border-ember-500/20 bg-ember-500/[0.05] px-3 py-2 text-[11.5px]">
                <TriangleAlert size={13} className="mt-0.5 shrink-0 text-ember-400" />
                <span className="text-mist-300">
                  <strong className="font-mono font-semibold text-mist-100">{g.incident_id}</strong> · {g.incident_title} — missing{" "}
                  {g.missing_types.map((m) => `${m.count}× ${m.label}`).join(", ")}
                </span>
              </div>
            ))}
          </div>
        </div>
      ) : null}

      <div className="rounded-lg border border-white/[0.055] bg-white/[0.02] px-3 py-2.5">
        <p className="text-[11.5px] font-semibold text-mist-200">{details.method}</p>
        <p className="mt-0.5 text-[11px] text-mist-500">{details.objective}</p>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {(details.constraints || []).map((c) => (
            <span key={c} className="chip text-[10px]">{c}</span>
          ))}
        </div>
      </div>
    </div>
  );
}

function DetailEvacuation({ details }) {
  return (
    <div className="space-y-3">
      {(details.plans || []).map((p) => (
        <div key={p.origin_id} className="rounded-xl border border-white/[0.065] bg-white/[0.02] px-3.5 py-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[13px] font-semibold text-mist-50">
              {p.origin_name} <span className="mx-1 text-mist-600">→</span> {p.shelter_name}
            </span>
            <span className="num ml-auto font-mono text-[11px] text-ember-300">{fmtNum(p.eta_min, 0)} min · {fmtNum(p.distance_km, 1)} km</span>
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            <span className="chip text-[10px]">Hazard exposure {Math.round(p.hazard_exposure * 100)}%</span>
            <span className="chip text-[10px]">Baseline {fmtNum(p.baseline_eta_min, 0)} min / {Math.round(p.baseline_exposure * 100)}%</span>
            <span className="chip border-ember-500/25 bg-ember-500/10 text-[10px] text-ember-200">Suitability {p.suitability.toFixed(0)}</span>
            {p.same_as_baseline ? <span className="chip text-[10px]">No safer detour</span> : <span className="chip text-[10px] text-ok-300">Exposure −{p.hazard_exposure_reduction_pct}%</span>}
          </div>
          <p className="mt-2 text-[11.5px] leading-snug text-mist-400">{p.tradeoff_note}</p>
          <p className="mt-1.5 font-mono text-[9.5px] uppercase tracking-wider text-mist-600">
            {p.path_names?.join(" → ")} · shelter occupancy {Math.round(p.shelter_occupancy_pct)}%
          </p>
        </div>
      ))}
      {(details.notices || []).length ? (
        <div className="rounded-lg border border-white/[0.055] bg-white/[0.02] px-3 py-2 text-[11px] text-mist-500">
          <span className="label mr-2">Rule</span> {details.severity_rule}
        </div>
      ) : null}
    </div>
  );
}

function DetailCommander({ details }) {
  return (
    <div className="space-y-3">
      <p className="text-[12.5px] leading-relaxed text-mist-200">{details.executive_summary}</p>
      <div>
        <p className="label mb-1.5">Key findings</p>
        <ul className="space-y-1.5">
          {(details.key_findings || []).map((f) => (
            <li key={f} className="flex gap-2 text-[12px] leading-snug text-mist-300">
              <span className="mt-[6px] h-1 w-1 shrink-0 rounded-full bg-ember-400" />
              <span>{f}</span>
            </li>
          ))}
        </ul>
      </div>
      <div>
        <p className="label mb-1.5">Priority actions</p>
        <div className="space-y-1.5">
          {(details.priority_actions || []).map((a, i) => (
            <div key={i} className="rounded-lg border border-white/[0.055] bg-white/[0.02] px-3 py-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <TierPill tier={a.priority} />
                <span className="font-mono text-[9px] uppercase tracking-wider text-mist-500">{a.owner} · {a.timeframe}</span>
                {a.rule_id ? <span className="ml-auto font-mono text-[9px] text-ember-400/80">{a.rule_id}</span> : null}
              </div>
              <p className="mt-1.5 text-[12px] leading-snug text-mist-200">{a.action}</p>
            </div>
          ))}
        </div>
      </div>
      <p className="rounded-lg border border-white/[0.055] bg-white/[0.02] px-3 py-2 text-[11.5px] leading-snug text-mist-400">
        <span className="label mr-2">Evacuation notice</span>
        {details.evacuation_notice}
      </p>
    </div>
  );
}

function StepDetail({ agent, details }) {
  if (!details) return null;
  switch (agent) {
    case "perception":
      return <DetailPerception details={details} />;
    case "risk_analyst":
      return <DetailRisk details={details} />;
    case "knowledge_reasoner":
      return <DetailKnowledge details={details} />;
    case "resource_planner":
      return <DetailPlanner details={details} />;
    case "evacuation_router":
      return <DetailEvacuation details={details} />;
    case "commander":
      return <DetailCommander details={details} />;
    default:
      return <pre className="overflow-x-auto rounded-lg bg-ink-950/60 p-3 text-[11px] text-mist-400">{JSON.stringify(details, null, 2)}</pre>;
  }
}

/* -------------------------------------------------------------- Page */
export default function Agents() {
  const { state, runAgents, busy, openCopilot } = useApp();
  const [openStep, setOpenStep] = useState("risk_analyst");
  const traceRefs = useRef({});
  const run = state.agent_run;
  const topology = state.agent_topology;
  const graph = state.knowledge_graph;
  const brief = run.brief;

  const traceByAgent = useMemo(() => Object.fromEntries((run.trace || []).map((t) => [t.agent, t])), [run]);
  const nodeById = useMemo(() => Object.fromEntries((topology.nodes || []).map((n) => [n.id, n])), [topology]);
  const path = run.path || [];

  const graphCounts = useMemo(() => {
    const counts = {};
    (graph.nodes || []).forEach((n) => {
      counts[n.type] = (counts[n.type] || 0) + 1;
    });
    return counts;
  }, [graph]);

  const jumpToStep = (id) => {
    setOpenStep(id);
    setTimeout(() => {
      const el = traceRefs.current[id];
      if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 40);
  };

  const llmReady = Boolean(state.model_info?.llm?.configured);

  return (
    <div className="mx-auto max-w-[1560px] space-y-4 p-4 sm:p-6">
      {/* Header strip */}
      <Panel className="relative overflow-hidden p-5">
        <div className="pointer-events-none absolute -right-20 -top-24 h-64 w-64 rounded-full bg-ember-500/10 blur-3xl" />
        <div className="relative flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-start gap-4">
            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-ember-300 to-ember-600 text-ink-950 shadow-[0_10px_30px_-8px_rgba(255,122,26,0.7)]">
              <Workflow size={22} strokeWidth={2.2} />
            </span>
            <div>
              <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-ember-400">Autonomous command pipeline</p>
              <h2 className="mt-1 text-[20px] font-bold tracking-[-0.02em] text-mist-50 sm:text-[22px]">LangGraph Multi-Agent Workflow</h2>
              <p className="mt-1 max-w-2xl text-[12.5px] leading-relaxed text-mist-400">
                Six specialist agents share one operational state — from sensor perception through Bayesian risk analysis, SOP rule reasoning,
                Hungarian resource allocation and hazard-aware routing to the commander&apos;s brief.
              </p>
            </div>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <button type="button" onClick={() => runAgents()} disabled={Boolean(busy.agents)} className="btn-primary h-10 px-4">
              {busy.agents ? <Spinner size={15} /> : <Zap size={15} />}
              {busy.agents ? "Agents reasoning…" : "Run AI assessment"}
            </button>
            <button type="button" onClick={() => openCopilot("Why did the agents prioritise these actions?")} className="btn-outline h-10">
              <Sparkles size={14} className="text-ember-400" /> Ask Copilot
            </button>
          </div>
        </div>

        <div className="relative mt-5 grid grid-cols-2 gap-2.5 border-t border-white/[0.06] pt-4 sm:grid-cols-3 xl:grid-cols-6">
          {[
            { label: "Run ID", value: run.id, mono: true },
            { label: "Orchestration", value: run.framework, mono: false },
            { label: "Wall time", value: `${run.duration_ms} ms`, mono: true },
            { label: "Agents executed", value: `${run.trace?.length || 0} / ${topology.nodes?.length ? topology.nodes.length - 1 : 6}`, mono: true },
            { label: "Narrative mode", value: run.llm_mode === "llm" ? "LLM + grounding" : "Local reasoning", mono: false },
            { label: "Completed", value: formatDateTime(run.finished_at), mono: true },
          ].map((m) => (
            <div key={m.label} className="min-w-0">
              <p className="label">{m.label}</p>
              <p className={cx("mt-0.5 truncate text-[12.5px] font-medium text-mist-100", m.mono && "num")} title={String(m.value)}>{m.value}</p>
            </div>
          ))}
        </div>
      </Panel>

      {/* Topology */}
      <Panel>
        <PanelHeader
          title="Agent topology & live execution state"
          subtitle={`${topology.framework} · conditional gate after Knowledge Reasoner · ${topology.edges?.length || 6} edges`}
          icon={Network}
          action={
            <Pill meta={{ bg: "bg-ok-400/10", border: "border-ok-400/25", text: "text-ok-300" }} dot className="font-mono text-[10px]">
              Run {run.status}
            </Pill>
          }
        />
        <div className="px-5 pb-5">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-6">
            {path.map((agentId, idx) => {
              const node = nodeById[agentId] || { name: agentId, phase: "", description: "" };
              const step = traceByAgent[agentId];
              const meta = STEP_META[agentId] || { icon: Cpu, tone: "#ff9d3f" };
              const Icon = meta.icon;
              const active = openStep === agentId;
              return (
                <button
                  key={agentId}
                  type="button"
                  onClick={() => jumpToStep(agentId)}
                  className={cx(
                    "group relative flex flex-col rounded-xl border p-3.5 text-left transition-all",
                    active
                      ? "border-ember-500/55 bg-ember-500/[0.07] shadow-[0_0_0_1px_rgba(255,122,26,0.2),0_14px_36px_-18px_rgba(255,122,26,0.65)]"
                      : "border-white/[0.07] bg-white/[0.02] hover:border-white/20 hover:bg-white/[0.035]",
                  )}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-[9px] uppercase tracking-[0.16em] text-mist-500">
                      {String(idx + 1).padStart(2, "0")} · {node.phase || meta.phase}
                    </span>
                    <span className="flex h-7 w-7 items-center justify-center rounded-lg border border-white/[0.08] bg-ink-900" style={{ color: meta.tone }}>
                      <Icon size={14} />
                    </span>
                  </div>
                  <p className="mt-2 text-[13.5px] font-semibold leading-tight text-mist-50">{node.name}</p>
                  <p className="mt-1 line-clamp-2 flex-1 text-[11px] leading-snug text-mist-500">{node.description}</p>
                  <div className="mt-3 flex items-center justify-between gap-2 text-[10px]">
                    <span className="flex items-center gap-1.5 text-ok-300">
                      <CheckCircle2 size={11} /> {step?.status || "complete"}
                      <span className="num font-mono text-mist-500">{step?.duration_ms ?? 0} ms</span>
                    </span>
                    <span className="num font-mono font-medium text-mist-200">{Math.round((step?.confidence || 0) * 100)}%</span>
                  </div>
                  <div className="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-white/[0.06]">
                    <div className="h-full rounded-full" style={{ width: `${Math.round((step?.confidence || 0) * 100)}%`, background: meta.tone }} />
                  </div>
                </button>
              );
            })}
          </div>

          <div className="mt-4 flex flex-col gap-2 rounded-xl border border-white/[0.06] bg-white/[0.02] px-4 py-3 text-[11.5px] text-mist-400 sm:flex-row sm:items-center sm:justify-between">
            <span className="flex items-start gap-2">
              <BrainCircuit size={14} className="mt-0.5 shrink-0 text-violet-300" />
              <span>
                <strong className="font-medium text-mist-200">Conditional escalation gate</strong> after Knowledge Reasoner — {topology.conditional?.condition}.
              </span>
            </span>
            <span className="flex shrink-0 flex-wrap items-center gap-1.5 font-mono text-[9.5px] uppercase tracking-wider">
              <span className="rounded border border-ok-400/30 bg-ok-400/10 px-1.5 py-0.5 text-ok-300">True → Tactical Planner</span>
              <span className="rounded border border-white/10 bg-white/[0.04] px-1.5 py-0.5 text-mist-500">False → Monitoring Brief (not taken)</span>
            </span>
          </div>
        </div>
      </Panel>

      <div className="grid gap-4 xl:grid-cols-12">
        {/* Trace */}
        <div className="space-y-4 xl:col-span-7">
          <Panel>
            <PanelHeader
              title="Execution trace"
              subtitle="Select a step to inspect the structured reasoning emitted by each agent"
              icon={Activity}
              action={<span className="num font-mono text-[10px] text-mist-500">{run.trace?.length || 0} steps · {run.duration_ms} ms</span>}
            />
            <div className="space-y-2 px-4 pb-4 sm:px-5">
              {(run.trace || []).map((step, idx) => {
                const node = nodeById[step.agent] || {};
                const meta = STEP_META[step.agent] || { icon: Cpu, tone: "#ff9d3f" };
                const Icon = meta.icon;
                const open = openStep === step.agent;
                return (
                  <div
                    key={step.id || step.agent}
                    ref={(el) => {
                      traceRefs.current[step.agent] = el;
                    }}
                    className={cx(
                      "overflow-hidden rounded-xl border transition-colors",
                      open ? "border-ember-500/35 bg-ember-500/[0.035]" : "border-white/[0.065] bg-white/[0.018]",
                    )}
                  >
                    <button
                      type="button"
                      onClick={() => setOpenStep(open ? null : step.agent)}
                      className="flex w-full items-start gap-3 px-4 py-3.5 text-left"
                      aria-expanded={open}
                    >
                      <span className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-white/[0.08] bg-ink-900" style={{ color: meta.tone }}>
                        <Icon size={16} />
                        <span className="absolute -left-1 -top-1 flex h-4 w-4 items-center justify-center rounded-full bg-ink-700 font-mono text-[8px] font-bold text-mist-200">
                          {idx + 1}
                        </span>
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                          <span className="text-[13.5px] font-semibold text-mist-50">{step.name}</span>
                          <span className="font-mono text-[9.5px] uppercase tracking-wider text-mist-500">{node.phase} · {node.tools?.[0] || "reasoning"}</span>
                          <span className="ml-auto flex shrink-0 items-center gap-2 font-mono text-[10px]">
                            <span className="flex items-center gap-1 text-mist-500"><Timer size={10} /> {step.duration_ms} ms</span>
                            <span className="rounded border border-white/10 bg-white/[0.04] px-1.5 py-0.5 text-mist-200">conf {Math.round((step.confidence || 0) * 100)}%</span>
                          </span>
                        </div>
                        <p className="mt-1.5 text-[12.5px] leading-relaxed text-mist-300">{step.summary}</p>
                      </div>
                      <ChevronDown size={16} className={cx("mt-1 shrink-0 text-mist-500 transition-transform", open && "rotate-180 text-ember-400")} />
                    </button>
                    {open ? (
                      <div className="border-t border-white/[0.06] px-4 py-4 sm:px-5">
                        <StepDetail agent={step.agent} details={step.details} />
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          </Panel>
        </div>

        {/* Brief + knowledge */}
        <div className="space-y-4 xl:col-span-5">
          <Panel className="relative overflow-hidden">
            <div className="pointer-events-none absolute -right-16 -top-16 h-44 w-44 rounded-full bg-ember-500/[0.09] blur-2xl" />
            <PanelHeader
              title={brief?.title || "Commander's Brief"}
              subtitle={`Generated ${formatDateTime(brief?.generated_at)} · ${brief?.narrative_mode === "llm" ? "LLM narrative" : "grounded local synthesis"}`}
              icon={ShieldCheck}
              action={<ScoreRing value={(brief?.confidence || 0) * 100} size={48} stroke={5} color="#34d399" label={`${Math.round((brief?.confidence || 0) * 100)}%`} />}
            />
            <div className="space-y-4 px-5 pb-5">
              <p className="text-[13px] leading-relaxed text-mist-200">{brief?.executive_summary}</p>

              <div>
                <p className="label mb-1.5">Key findings</p>
                <ul className="space-y-1.5">
                  {(brief?.key_findings || []).map((f) => (
                    <li key={f} className="flex gap-2 text-[12.5px] leading-snug text-mist-300">
                      <span className="mt-[7px] h-1 w-1 shrink-0 rounded-full bg-ember-400" />
                      <span>{f}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div>
                <p className="label mb-1.5">Priority actions · {brief?.priority_actions?.length || 0}</p>
                <div className="space-y-2">
                  {(brief?.priority_actions || []).map((a, i) => (
                    <div key={i} className="rounded-xl border border-white/[0.065] bg-white/[0.025] p-3">
                      <div className="flex flex-wrap items-center gap-2">
                        <TierPill tier={a.priority} />
                        <span className="font-mono text-[9px] uppercase tracking-wider text-mist-500">{a.owner} · {a.timeframe}</span>
                        {a.rule_id ? <span className="ml-auto font-mono text-[9px] text-ember-400/80">{a.rule_id}</span> : null}
                      </div>
                      <p className="mt-1.5 text-[12px] leading-snug text-mist-200">{a.action}</p>
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {a.zone_id ? (
                          <Link to={`/map?zone=${a.zone_id}`} className="chip !py-0 text-[10px] hover:border-ember-500/40 hover:text-ember-200">
                            Ward · {titleCase(a.zone_id)}
                          </Link>
                        ) : null}
                        {a.incident_id ? (
                          <Link to={`/incidents?focus=${a.incident_id}`} className="chip !py-0 text-[10px] hover:border-ember-500/40 hover:text-ember-200">
                            Incident · {a.incident_id}
                          </Link>
                        ) : null}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="space-y-2.5 rounded-xl border border-white/[0.06] bg-white/[0.02] px-3.5 py-3 text-[12px] leading-relaxed text-mist-300">
                <p><span className="label mr-2">Resource posture</span>{brief?.resource_posture}</p>
                <p><span className="label mr-2">Evacuation</span>{brief?.evacuation_notice}</p>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {(brief?.zones_to_watch || []).map((z) => (
                  <Link key={z.id} to={`/map?zone=${z.id}`} className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.08] bg-white/[0.03] px-2 py-1 text-[11px] text-mist-300 transition-colors hover:border-ember-500/40 hover:text-white">
                    <span className="h-1.5 w-1.5 rounded-full" style={{ background: (RISK_META[z.risk_level] || RISK_META.moderate).hex }} />
                    {z.name} <span className="num font-mono text-[10px] text-mist-500">{z.risk_score.toFixed(0)}</span>
                  </Link>
                ))}
              </div>

              <div className="flex items-center justify-between gap-2 border-t border-white/[0.06] pt-3 font-mono text-[9.5px] uppercase tracking-wider text-mist-600">
                <span>{brief?.model_used}</span>
                <span className="flex items-center gap-1.5">
                  <span className={cx("h-1.5 w-1.5 rounded-full", llmReady ? "bg-ok-400" : "bg-ember-400")} />
                  {llmReady ? "LLM connected" : "Offline reasoning"}
                </span>
              </div>
            </div>
          </Panel>

          <Panel>
            <PanelHeader
              title="Forward-chaining rule engine"
              subtitle={`${graph.rule_count} production rules · ${brief?.priority_actions?.length ? run.knowledge_inferences?.length : 0} inferences fired on live facts`}
              icon={BookOpen}
              action={<Link to="/analytics" className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11.5px] font-medium text-ember-300 hover:bg-ember-500/10">Rule book <ChevronRight size={13} /></Link>}
            />
            <div className="px-5 pb-5">
              <div className="mb-3 grid grid-cols-3 gap-2">
                <div className="rounded-lg border border-white/[0.06] bg-white/[0.02] px-3 py-2.5 text-center">
                  <p className="num text-[17px] font-medium text-mist-50">{run.knowledge_inferences?.length || 0}</p>
                  <p className="mt-0.5 font-mono text-[8.5px] uppercase tracking-wider text-mist-500">Inferences</p>
                </div>
                <div className="rounded-lg border border-white/[0.06] bg-white/[0.02] px-3 py-2.5 text-center">
                  <p className="num text-[17px] font-medium text-mist-50">{graph.rule_count}</p>
                  <p className="mt-0.5 font-mono text-[8.5px] uppercase tracking-wider text-mist-500">Rules</p>
                </div>
                <div className="rounded-lg border border-white/[0.06] bg-white/[0.02] px-3 py-2.5 text-center">
                  <p className="num text-[17px] font-medium text-mist-50">{graph.edges?.length || 0}</p>
                  <p className="mt-0.5 font-mono text-[8.5px] uppercase tracking-wider text-mist-500">KG edges</p>
                </div>
              </div>
              <div className="max-h-[300px] space-y-1.5 overflow-y-auto pr-1">
                {(run.knowledge_inferences || []).map((inf, i) => (
                  <div key={`${inf.rule_id}-${i}`} className="rounded-lg border border-white/[0.055] bg-white/[0.02] px-3 py-2.5">
                    <div className="flex items-center gap-2">
                      <span className="rounded bg-white/[0.06] px-1.5 py-0.5 font-mono text-[9px] font-semibold text-violet-200">{inf.rule_id}</span>
                      <span className="truncate text-[12px] font-semibold text-mist-100">{inf.name}</span>
                      <span className={cx("ml-auto shrink-0 rounded border px-1.5 py-0.5 font-mono text-[8.5px] uppercase tracking-wider", SEVERITY_TONE[inf.severity] || SEVERITY_TONE.low)}>
                        {inf.severity}
                      </span>
                    </div>
                    <p className="mt-1.5 text-[11.5px] leading-snug text-mist-300">{inf.conclusion}</p>
                    <p className="mt-1 text-[11px] leading-snug text-mist-500">{inf.action}</p>
                  </div>
                ))}
              </div>
              <div className="mt-3 space-y-2 border-t border-white/[0.06] pt-3.5">
                <p className="label">Knowledge graph composition</p>
                <div className="flex flex-wrap gap-1.5">
                  {Object.entries(graphCounts).map(([type, count]) => (
                    <span key={type} className="chip text-[10.5px]">
                      <Database size={10} className="text-ember-400" /> {count} {titleCase(type)}{count === 1 ? "" : "s"}
                    </span>
                  ))}
                </div>
                <p className="text-[11px] leading-relaxed text-mist-500">
                  Facts are materialised from live ward risk, incident triage, shelter capacity, field-unit capabilities and fired SOP rules to ground
                  both the commander&apos;s narrative and the copilot.
                </p>
              </div>
            </div>
          </Panel>
        </div>
      </div>

      <p className="px-1 pb-2 font-mono text-[9.5px] uppercase tracking-[0.14em] text-mist-600">
        {state.agent_runs_count} assessment{state.agent_runs_count === 1 ? "" : "s"} this scenario · {llmReady ? "LLM narrative enabled with state grounding" : "No LLM key detected — grounded deterministic reasoning active"}
      </p>
    </div>
  );
}
