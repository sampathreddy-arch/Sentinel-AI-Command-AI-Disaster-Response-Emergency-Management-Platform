import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import {
  Activity,
  ArrowRight,
  BrainCircuit,
  CheckCircle2,
  ChevronRight,
  Clock,
  Filter,
  ListFilter,
  MapPin,
  Plus,
  Search,
  Siren,
  Sparkles,
  TriangleAlert,
  Users,
  X,
} from "lucide-react";
import { useApp } from "../lib/store";
import {
  cx,
  fmtInt,
  fmtNum,
  formatDateTime,
  formatTime,
  timeAgo,
  HAZARD_META,
  RISK_META,
  RESOURCE_TYPES,
  SEVERITY_OPTIONS,
  STATUS_META,
  TIER_META,
  resourceTypeLabel,
  titleCase,
} from "../lib/format";
import { HazardIcon } from "../components/icons";
import {
  EmptyState,
  Modal,
  Panel,
  PanelHeader,
  Pill,
  ScoreRing,
  Spinner,
  StatusPill,
  TierPill,
} from "../components/ui";

const HAZARD_ORDER = ["flood", "cyclone", "earthquake", "landslide", "wildfire", "industrial"];
const STATUS_TABS = [
  { key: "active", label: "Active" },
  { key: "open", label: "Open" },
  { key: "assigned", label: "Assigned" },
  { key: "in_progress", label: "In progress" },
  { key: "resolved", label: "Resolved" },
  { key: "all", label: "All" },
];

function slaInfo(inc, now) {
  if (inc.status === "resolved") {
    const start = new Date(inc.reported_at).getTime();
    const end = inc.resolved_at ? new Date(inc.resolved_at).getTime() : now;
    const mins = Math.max(0, Math.round((end - start) / 60000));
    return { label: `Closed in ${mins}m`, tone: "text-ok-300", bar: 100, barColor: "#34d399", overdue: false };
  }
  const start = new Date(inc.reported_at).getTime();
  const due = new Date(inc.sla_due_at).getTime();
  const total = Math.max(1, due - start);
  const elapsed = Math.max(0, now - start);
  const remainingMin = Math.round((due - now) / 60000);
  const pct = Math.min(100, (elapsed / total) * 100);
  if (remainingMin < 0) {
    return { label: `SLA breached ${Math.abs(remainingMin)}m ago`, tone: "text-crit-300", bar: 100, barColor: "#f04343", overdue: true };
  }
  if (pct >= 70) {
    return { label: `${remainingMin}m to SLA`, tone: "text-ember-300", bar: pct, barColor: "#ff9d3f", overdue: false };
  }
  return { label: `SLA ${remainingMin}m left`, tone: "text-ok-300", bar: pct, barColor: "#34d399", overdue: false };
}

function StatTile({ label, value, unit, tone }) {
  return (
    <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] px-3 py-2.5">
      <p className="label">{label}</p>
      <p className={cx("num mt-1 text-[17px] font-medium leading-none", tone || "text-mist-50")}>
        {value}
        {unit ? <span className="ml-1 text-[11px] font-normal text-mist-500">{unit}</span> : null}
      </p>
    </div>
  );
}

/* ------------------------------------------------------------ Fuzzy panel */
function FuzzyPanel({ inc }) {
  const f = inc.fuzzy_triage;
  if (!f) return null;
  const inputs = [
    { key: "life_threat", label: "Life threat", hint: `${inc.trapped || 0} trapped · ${inc.injuries || 0} injured` },
    { key: "population_impact", label: "Population impact", hint: `${fmtInt(inc.people_affected)} people affected` },
    { key: "time_pressure", label: "Time pressure", hint: `${fmtNum(f.inputs?.elapsed_minutes || 0, 0)} min elapsed · SLA ${f.sla_minutes} min` },
  ];
  const rules = f.triggered_rules || [];
  return (
    <Panel>
      <PanelHeader
        title="Fuzzy urgency breakdown"
        subtitle={f.method || "Mamdani min–max inference + centroid defuzzification"}
        icon={Activity}
        action={<span className="num font-mono text-[10px] text-mist-500">{f.rules_fired_count ?? rules.length} rules fired</span>}
      />
      <div className="space-y-4 px-5 pb-5">
        <div className="flex items-center gap-4">
          <ScoreRing
            value={f.score}
            size={84}
            stroke={7}
            color={(TIER_META[f.tier] || TIER_META.P3).hex}
            sublabel="Urgency"
          />
          <div className="min-w-0 flex-1 space-y-2.5">
            {inputs.map((inp) => (
              <div key={inp.key}>
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-[12px] font-medium text-mist-200">{inp.label}</span>
                  <span className="num text-[11.5px] text-mist-300">{fmtNum(f.inputs?.[inp.key], 1)}<span className="text-mist-600">/10</span></span>
                </div>
                <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-white/[0.06]">
                  <div
                    className="h-full rounded-full"
                    style={{
                      width: `${Math.min(100, (Number(f.inputs?.[inp.key]) || 0) * 10)}%`,
                      background: "linear-gradient(90deg, #ffb020, #ff7a1a)",
                    }}
                  />
                </div>
                <p className="mt-0.5 text-[10.5px] text-mist-500">{inp.hint}</p>
              </div>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-3 gap-2 text-center">
          <div className="rounded-lg border border-white/[0.06] bg-white/[0.02] px-2 py-2">
            <p className="num text-[13px] font-medium text-mist-50">{fmtNum(f.crisp_score, 1)}</p>
            <p className="mt-0.5 font-mono text-[8.5px] uppercase tracking-wider text-mist-500">Crisp output</p>
          </div>
          <div className="rounded-lg border border-white/[0.06] bg-white/[0.02] px-2 py-2">
            <p className="num text-[13px] font-medium text-mist-50">+{fmtNum(f.equity_adjustment, 1)}</p>
            <p className="mt-0.5 font-mono text-[8.5px] uppercase tracking-wider text-mist-500">Equity adj.</p>
          </div>
          <div className="rounded-lg border border-white/[0.06] bg-white/[0.02] px-2 py-2">
            <p className="num text-[13px] font-medium text-mist-50">{f.sla_minutes} min</p>
            <p className="mt-0.5 font-mono text-[8.5px] uppercase tracking-wider text-mist-500">SLA target</p>
          </div>
        </div>

        {rules.length ? (
          <div>
            <p className="label mb-1.5">Triggered fuzzy rules</p>
            <div className="space-y-1.5">
              {rules.map((r, i) => (
                <div key={i} className="flex items-start gap-2.5 rounded-lg border border-white/[0.055] bg-white/[0.02] px-2.5 py-2">
                  <span className="mt-0.5 shrink-0 rounded bg-ember-500/12 px-1.5 py-0.5 font-mono text-[9px] font-semibold text-ember-300">
                    {r.output}
                  </span>
                  <p className="min-w-0 flex-1 text-[11px] leading-snug text-mist-300">{r.rule}</p>
                  <span className="num shrink-0 font-mono text-[10px] text-mist-400">{r.strength.toFixed(2)}</span>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <p className="text-[11.5px] text-mist-500">No fuzzy rule fired above threshold for this incident.</p>
        )}
      </div>
    </Panel>
  );
}

/* --------------------------------------------------------- Analysis panel */
function AnalysisPanel({ inc, onAnalyze, analyzing, openCopilot }) {
  const a = inc.ai_analysis;
  const required = inc.required_resources || [];

  return (
    <Panel>
      <PanelHeader
        title="AI triage & response analysis"
        subtitle="Forward-chaining SOP rules · resource matching · hazard context"
        icon={BrainCircuit}
        action={
          <button type="button" onClick={() => onAnalyze(inc.id)} disabled={analyzing} className="btn-outline btn-sm">
            {analyzing ? <Spinner size={13} /> : <Sparkles size={13} className="text-ember-400" />}
            {analyzing ? "Analysing…" : a ? "Re-run analysis" : "Run AI analysis"}
          </button>
        }
      />
      <div className="px-5 pb-5">
        {!a ? (
          <div className="rounded-xl border border-dashed border-white/10 bg-white/[0.015] px-5 py-7 text-center">
            <span className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-xl border border-ember-500/25 bg-ember-500/10 text-ember-400">
              <Sparkles size={19} />
            </span>
            <p className="text-sm font-semibold text-mist-100">This incident has not been analysed by the AI reasoner yet</p>
            <p className="mx-auto mt-1 max-w-md text-xs leading-relaxed text-mist-500">
              Run the analysis to score contributing factors, retrieve matched field actions from 15 SOP production rules and preview the optimal unit
              package with ETAs.
            </p>
            <button type="button" onClick={() => onAnalyze(inc.id)} disabled={analyzing} className="btn-primary btn-sm mt-4">
              {analyzing ? <Spinner size={13} /> : <Sparkles size={13} />}
              {analyzing ? "Running triage…" : "Run AI triage now"}
            </button>
          </div>
        ) : (
          <div className="space-y-4">
            <p className="text-[13px] leading-relaxed text-mist-200">{a.summary}</p>

            {a.capability_gap ? (
              <div className="flex items-start gap-2.5 rounded-xl border border-ember-500/25 bg-ember-500/[0.07] px-3.5 py-2.5 text-[12px] leading-snug text-ember-200/90">
                <TriangleAlert size={14} className="mt-0.5 shrink-0 text-ember-400" />
                <span>
                  <strong className="font-semibold text-mist-50">Capability gap:</strong> no available unit for{" "}
                  {a.capability_gap.missing_types?.map((m) => m.label).join(", ")}. Request mutual aid or re-task the nearest eligible unit.
                </span>
              </div>
            ) : null}

            <div className="grid gap-4 md:grid-cols-2">
              <div>
                <p className="label mb-2">Contributing factors</p>
                <div className="space-y-1.5">
                  {(a.contributing_factors || []).map((f) => (
                    <div key={f.label} className="flex items-start justify-between gap-3 rounded-lg border border-white/[0.055] bg-white/[0.02] px-2.5 py-2">
                      <div className="min-w-0">
                        <p className="text-[12px] font-semibold text-mist-100">{f.label}</p>
                        <p className="mt-0.5 text-[10.5px] leading-snug text-mist-500">{f.detail}</p>
                      </div>
                      <span className="num shrink-0 text-[12px] font-medium text-ember-300">{f.value}</span>
                    </div>
                  ))}
                </div>
              </div>

              <div>
                <p className="label mb-2">Recommended actions</p>
                <ol className="space-y-2">
                  {(a.recommended_actions || []).map((act, i) => (
                    <li key={i} className="flex gap-2.5 text-[12px] leading-snug text-mist-200">
                      <span className="mt-px flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-md bg-ember-500/12 font-mono text-[9.5px] font-semibold text-ember-300">
                        {i + 1}
                      </span>
                      <span>{act}</span>
                    </li>
                  ))}
                </ol>
              </div>
            </div>

            <div>
              <p className="label mb-2">Resource needs & matched package</p>
              <div className="grid gap-2 sm:grid-cols-2">
                {(a.resource_needs || []).map((need) => (
                  <div key={need.type} className="rounded-xl border border-white/[0.06] bg-white/[0.02] px-3 py-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[12.5px] font-semibold text-mist-100">
                        {need.label} <span className="font-mono text-[10px] font-normal text-mist-500">×{need.quantity}</span>
                      </span>
                      {need.shortfall > 0 ? (
                        <span className="rounded border border-ember-500/30 bg-ember-500/10 px-1.5 py-0.5 font-mono text-[9px] font-semibold uppercase tracking-wider text-ember-300">
                          Gap {need.shortfall}
                        </span>
                      ) : (
                        <span className="rounded border border-ok-400/25 bg-ok-400/10 px-1.5 py-0.5 font-mono text-[9px] font-semibold uppercase tracking-wider text-ok-300">
                          Covered
                        </span>
                      )}
                    </div>
                    {need.recommended_units?.length ? (
                      <div className="mt-1.5 space-y-1">
                        {need.recommended_units.map((u) => (
                          <div key={u.id} className="flex items-center justify-between gap-2 text-[11px]">
                            <span className="truncate text-mist-300">{u.name} <span className="text-mist-600">· from {u.from}</span></span>
                            <span className="num shrink-0 font-medium text-ember-300">{fmtNum(u.eta_min, 0)} min</span>
                          </div>
                        ))}
                      </div>
                    ) : null}
                    {need.on_scene_units?.length ? (
                      <p className="mt-1 text-[10.5px] text-ok-300">On scene: {need.on_scene_units.map((u) => u.name).join(", ")}</p>
                    ) : null}
                    {!need.recommended_units?.length && !need.on_scene_units?.length ? (
                      <p className="mt-1 text-[11px] text-ember-300/80">No unit currently available in the plan for this capability.</p>
                    ) : null}
                  </div>
                ))}
              </div>
            </div>

            {a.rules_fired?.length ? (
              <div>
                <p className="label mb-2">SOP rules fired</p>
                <div className="space-y-1.5">
                  {a.rules_fired.map((r) => (
                    <div key={`${r.rule_id}-${r.conclusion}`} className="flex items-start gap-2.5 rounded-lg border border-white/[0.055] bg-white/[0.02] px-2.5 py-2">
                      <span className="mt-0.5 shrink-0 rounded bg-white/[0.06] px-1.5 py-0.5 font-mono text-[9px] font-semibold text-ember-300">{r.rule_id}</span>
                      <div className="min-w-0 flex-1">
                        <p className="text-[11.5px] font-semibold leading-snug text-mist-100">{r.name}</p>
                        <p className="mt-0.5 text-[11px] leading-snug text-mist-400">{r.action}</p>
                      </div>
                      <span className="num shrink-0 font-mono text-[10px] text-mist-500">{Math.round((r.confidence || 0) * 100)}%</span>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.055] pt-3">
              <span className="font-mono text-[9.5px] uppercase tracking-wider text-mist-600">
                {a.method} · confidence {Math.round((a.confidence || 0) * 100)}% · {formatTime(a.generated_at)}
              </span>
              <button
                type="button"
                onClick={() => openCopilot(`Brief me on ${inc.id}`)}
                className="btn-ghost btn-sm text-ember-300 hover:text-ember-200"
              >
                <Sparkles size={12} /> Ask Copilot
              </button>
            </div>
          </div>
        )}

        {required.length ? (
          <div className="mt-4 flex flex-wrap items-center gap-1.5 border-t border-white/[0.055] pt-3.5">
            <span className="label mr-1">Capability requirements</span>
            {required.map((r) => (
              <span key={r} className="chip">
                <span className="h-1.5 w-1.5 rounded-full bg-ember-400" /> {resourceTypeLabel(r)}
              </span>
            ))}
          </div>
        ) : null}
      </div>
    </Panel>
  );
}

/* --------------------------------------------------------- Create modal */
function CreateIncidentModal({ open, onClose, onCreated, zones }) {
  const { createIncident, busy } = useApp();
  const [form, setForm] = useState({
    title: "",
    hazard: "flood",
    zone_id: "dharavi",
    severity: "high",
    people_affected: 25,
    trapped: 0,
    injuries: 0,
    water_depth_m: "0.4",
    location_detail: "",
    description: "",
  });
  const [error, setError] = useState(null);

  useEffect(() => {
    if (open) {
      setError(null);
      setForm((prev) => ({ ...prev, zone_id: zones.some((z) => z.id === prev.zone_id) ? prev.zone_id : zones[0]?.id || "dharavi" }));
    }
  }, [open, zones]);

  const set = (key) => (e) => setForm((prev) => ({ ...prev, [key]: e.target.value }));

  const submit = async (e) => {
    e.preventDefault();
    if (form.title.trim().length < 3) {
      setError("Title must be at least 3 characters.");
      return;
    }
    setError(null);
    const payload = {
      title: form.title.trim(),
      description: form.description.trim(),
      zone_id: form.zone_id,
      hazard: form.hazard,
      severity: form.severity,
      people_affected: Math.max(0, parseInt(form.people_affected, 10) || 0),
      trapped: Math.max(0, parseInt(form.trapped, 10) || 0),
      injuries: Math.max(0, parseInt(form.injuries, 10) || 0),
      water_depth_m: form.water_depth_m === "" ? null : Math.max(0, parseFloat(form.water_depth_m) || 0),
      location_detail: form.location_detail.trim() || null,
      source: "eoc_operator",
    };
    try {
      const res = await createIncident(payload);
      onCreated(res.incident);
      setForm((prev) => ({ ...prev, title: "", location_detail: "", description: "", trapped: 0, injuries: 0 }));
    } catch (err) {
      setError(err.message || "Unable to create incident.");
    }
  };

  return (
    <Modal
      open={open}
      onClose={() => !busy.createIncident && onClose()}
      title="Report new incident"
      subtitle="The report is immediately fuzzy-triaged and added to the dispatch optimiser queue."
      icon={Siren}
      maxWidth="max-w-2xl"
      footer={
        <>
          <button type="button" onClick={onClose} disabled={Boolean(busy.createIncident)} className="btn-outline">
            Cancel
          </button>
          <button type="submit" form="incident-form" disabled={Boolean(busy.createIncident)} className="btn-primary">
            {busy.createIncident ? <Spinner size={14} /> : <Plus size={14} />}
            {busy.createIncident ? "Submitting…" : "Create & triage"}
          </button>
        </>
      }
    >
      <form id="incident-form" onSubmit={submit} className="space-y-4">
        {error ? (
          <div className="flex items-start gap-2 rounded-lg border border-crit-500/30 bg-crit-500/10 px-3 py-2.5 text-xs text-crit-300">
            <TriangleAlert size={14} className="mt-0.5 shrink-0" /> {error}
          </div>
        ) : null}

        <div>
          <label className="label mb-1.5 block" htmlFor="inc-title">Incident title</label>
          <input
            id="inc-title"
            className="input"
            placeholder="e.g. Building collapse near Saki Naka junction"
            value={form.title}
            onChange={set("title")}
            maxLength={140}
            autoFocus
          />
        </div>

        <div className="grid gap-4 sm:grid-cols-3">
          <div>
            <label className="label mb-1.5 block" htmlFor="inc-hazard">Hazard</label>
            <select id="inc-hazard" className="select" value={form.hazard} onChange={set("hazard")}>
              {HAZARD_ORDER.map((h) => (
                <option key={h} value={h}>{HAZARD_META[h].label}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="label mb-1.5 block" htmlFor="inc-zone">Ward</label>
            <select id="inc-zone" className="select" value={form.zone_id} onChange={set("zone_id")}>
              {zones.map((z) => (
                <option key={z.id} value={z.id}>{z.name}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="label mb-1.5 block" htmlFor="inc-severity">Declared severity</label>
            <select id="inc-severity" className="select" value={form.severity} onChange={set("severity")}>
              {SEVERITY_OPTIONS.map((s) => (
                <option key={s} value={s}>{titleCase(s)}</option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-4">
          <div>
            <label className="label mb-1.5 block" htmlFor="inc-people">People affected</label>
            <input id="inc-people" type="number" min="0" className="input num" value={form.people_affected} onChange={set("people_affected")} />
          </div>
          <div>
            <label className="label mb-1.5 block" htmlFor="inc-trapped">Trapped</label>
            <input id="inc-trapped" type="number" min="0" className="input num" value={form.trapped} onChange={set("trapped")} />
          </div>
          <div>
            <label className="label mb-1.5 block" htmlFor="inc-injuries">Injuries</label>
            <input id="inc-injuries" type="number" min="0" className="input num" value={form.injuries} onChange={set("injuries")} />
          </div>
          <div>
            <label className="label mb-1.5 block" htmlFor="inc-depth">Water depth (m)</label>
            <input id="inc-depth" type="number" min="0" step="0.1" className="input num" value={form.water_depth_m} onChange={set("water_depth_m")} placeholder="0.0" />
          </div>
        </div>

        <div>
          <label className="label mb-1.5 block" htmlFor="inc-location">Landmark / street</label>
          <input
            id="inc-location"
            className="input"
            placeholder="e.g. Near Saki Naka junction, Andheri East"
            value={form.location_detail}
            onChange={set("location_detail")}
            maxLength={240}
          />
        </div>

        <div>
          <label className="label mb-1.5 block" htmlFor="inc-desc">Field notes</label>
          <textarea
            id="inc-desc"
            className="input min-h-[76px] resize-y"
            placeholder="What did the caller or field team report? Access constraints, hazards, vulnerable groups…"
            value={form.description}
            onChange={set("description")}
            maxLength={2000}
          />
        </div>

        <p className="rounded-lg border border-white/[0.06] bg-white/[0.02] px-3 py-2 text-[11.5px] leading-relaxed text-mist-500">
          Required capabilities are derived automatically from the hazard and impact profile. Life-safety (trapped / injured) and declared severity
          drive the fuzzy urgency inputs.
        </p>
      </form>
    </Modal>
  );
}

/* --------------------------------------------------------------- Page */
export default function Incidents() {
  const { state, busy, analyzeIncident, updateIncidentStatus, openCopilot } = useApp();
  const [searchParams, setSearchParams] = useSearchParams();
  const incidents = state.incidents;
  const zones = state.zones;
  const zoneById = useMemo(() => Object.fromEntries(zones.map((z) => [z.id, z])), [zones]);
  const focusParam = searchParams.get("focus");

  const [selectedId, setSelectedId] = useState(() => (focusParam && incidents.some((i) => i.id === focusParam) ? focusParam : incidents[0]?.id || null));
  const [statusFilter, setStatusFilter] = useState("active");
  const [tierFilter, setTierFilter] = useState("all");
  const [query, setQuery] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [note, setNote] = useState("");
  const [now, setNow] = useState(() => Date.now());
  const detailRef = useRef(null);

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 20000);
    return () => clearInterval(t);
  }, []);

  // Deep-link ?focus=INC-xxxx
  useEffect(() => {
    if (focusParam && incidents.some((i) => i.id === focusParam)) {
      setSelectedId(focusParam);
    }
  }, [focusParam, incidents]);

  const selectIncident = useCallback(
    (id, { scroll = true } = {}) => {
      setSelectedId(id);
      setSearchParams((prev) => {
        const next = new URLSearchParams(prev);
        next.set("focus", id);
        return next;
      }, { replace: true });
      setNote("");
      if (scroll && typeof window !== "undefined" && window.innerWidth < 1280) {
        setTimeout(() => detailRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 60);
      }
    },
    [setSearchParams],
  );

  const counts = useMemo(() => {
    const base = { active: 0, all: incidents.length, open: 0, assigned: 0, in_progress: 0, resolved: 0 };
    incidents.forEach((i) => {
      if (i.status !== "resolved") base.active += 1;
      if (base[i.status] !== undefined) base[i.status] += 1;
    });
    return base;
  }, [incidents]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return incidents.filter((i) => {
      if (statusFilter === "active" && i.status === "resolved") return false;
      if (statusFilter !== "active" && statusFilter !== "all" && i.status !== statusFilter) return false;
      if (tierFilter !== "all" && i.priority_tier !== tierFilter) return false;
      if (q) {
        const hay = `${i.id} ${i.title} ${i.location_detail || ""} ${zoneById[i.zone_id]?.name || ""} ${i.hazard}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [incidents, statusFilter, tierFilter, query, zoneById]);

  const selected = incidents.find((i) => i.id === selectedId) || filtered[0] || null;

  const onCreated = (incident) => {
    setCreateOpen(false);
    setStatusFilter("active");
    setTierFilter("all");
    setQuery("");
    selectIncident(incident.id);
  };

  const handleStatus = async (status) => {
    if (!selected) return;
    const res = await updateIncidentStatus(selected.id, status, note.trim() || undefined);
    if (res) setNote("");
  };

  return (
    <div className="mx-auto max-w-[1560px] space-y-4 p-4 sm:p-6">
      {/* Header strip */}
      <div className="panel flex flex-wrap items-center gap-x-4 gap-y-3 px-4 py-3.5 sm:px-5">
        <div className="flex items-center gap-3">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl border border-crit-500/25 bg-crit-500/10 text-crit-300">
            <Siren size={17} />
          </span>
          <div>
            <p className="text-[14px] font-semibold text-mist-50">Operational incident queue</p>
            <p className="text-[11.5px] text-mist-500">
              {counts.active} active · {counts.open} unassigned · {counts.resolved} resolved · ranked by fuzzy urgency
            </p>
          </div>
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {["P1", "P2"].map((t) => {
            const n = incidents.filter((i) => i.priority_tier === t && i.status !== "resolved").length;
            return n ? (
              <span key={t} className={cx("chip", t === "P1" ? "border-crit-500/30 bg-crit-500/10 text-crit-300" : "border-ember-500/30 bg-ember-500/10 text-ember-300")}>
                {n} × {t} {t === "P1" ? "critical" : "urgent"}
              </span>
            ) : null;
          })}
          <button type="button" onClick={() => setCreateOpen(true)} className="btn-primary btn-sm h-9">
            <Plus size={14} /> Report incident
          </button>
        </div>
      </div>

      <div className="grid gap-4 xl:grid-cols-12">
        {/* ------------------------------------------------ Queue list */}
        <div className="space-y-3 xl:col-span-5 2xl:col-span-4">
          <Panel className="overflow-hidden">
            <div className="space-y-3 border-b border-white/[0.06] p-3.5">
              <div className="relative">
                <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-mist-500" />
                <input
                  className="input !pl-8"
                  placeholder="Search ID, title, ward, landmark…"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  aria-label="Search incidents"
                />
                {query ? (
                  <button type="button" onClick={() => setQuery("")} className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-mist-500 hover:text-white" aria-label="Clear search">
                    <X size={13} />
                  </button>
                ) : null}
              </div>
              <div className="flex flex-wrap gap-1">
                {STATUS_TABS.map((tab) => (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => setStatusFilter(tab.key)}
                    className={cx(
                      "inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11.5px] font-medium transition-colors",
                      statusFilter === tab.key ? "bg-ember-500/[0.16] text-ember-200" : "text-mist-400 hover:bg-white/[0.04] hover:text-mist-200",
                    )}
                  >
                    {tab.label}
                    <span className={cx("num rounded px-1 py-px font-mono text-[9.5px]", statusFilter === tab.key ? "bg-ember-500/20 text-ember-200" : "bg-white/[0.05] text-mist-500")}>
                      {counts[tab.key]}
                    </span>
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-1.5">
                <ListFilter size={12} className="text-mist-500" />
                {["all", "P1", "P2", "P3", "P4"].map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setTierFilter(t)}
                    className={cx(
                      "rounded-md border px-2 py-1 font-mono text-[10px] font-medium tracking-wide transition-colors",
                      tierFilter === t ? "border-ember-500/50 bg-ember-500/15 text-ember-200" : "border-white/[0.07] text-mist-400 hover:border-white/20 hover:text-mist-200",
                    )}
                  >
                    {t === "all" ? "ALL TIERS" : t}
                  </button>
                ))}
              </div>
            </div>

            {filtered.length === 0 ? (
              <EmptyState
                icon={Filter}
                title="No incidents match these filters"
                message="Try clearing the search or switching to the All tab."
                action={
                  <button type="button" onClick={() => { setQuery(""); setStatusFilter("all"); setTierFilter("all"); }} className="btn-outline btn-sm">
                    Clear filters
                  </button>
                }
              />
            ) : (
              <ul className="max-h-[calc(100vh-330px)] min-h-[240px] divide-y divide-white/[0.045] overflow-y-auto">
                {filtered.map((inc) => {
                  const tmeta = TIER_META[inc.priority_tier] || TIER_META.P3;
                  const active = selected?.id === inc.id;
                  const sla = slaInfo(inc, now);
                  const smeta = STATUS_META[inc.status] || STATUS_META.open;
                  return (
                    <li key={inc.id}>
                      <button
                        type="button"
                        onClick={() => selectIncident(inc.id)}
                        className={cx(
                          "group relative flex w-full items-start gap-3 px-4 py-3 text-left transition-colors",
                          active ? "bg-ember-500/[0.075]" : "hover:bg-white/[0.025]",
                        )}
                      >
                        {active ? <span className="absolute inset-y-0 left-0 w-[3px] bg-ember-400" /> : null}
                        <span
                          className="mt-0.5 flex h-10 w-10 shrink-0 flex-col items-center justify-center rounded-lg border font-mono"
                          style={{ background: tmeta.bg, borderColor: `${tmeta.hex}55`, color: tmeta.hex }}
                        >
                          <span className="text-[11.5px] font-bold leading-none">{inc.priority_tier}</span>
                          <span className="mt-0.5 text-[8.5px] leading-none opacity-80">{Math.round(inc.priority_score)}</span>
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-[10px] font-medium tracking-wide text-mist-500">{inc.id}</span>
                            <span className={cx("rounded px-1.5 py-px text-[9.5px] font-semibold", smeta.bg, smeta.text)}>{smeta.label}</span>
                            <span className="ml-auto font-mono text-[9.5px] text-mist-600">{timeAgo(inc.reported_at)}</span>
                          </div>
                          <p className="mt-1 line-clamp-2 text-[13px] font-semibold leading-snug text-mist-50">{inc.title}</p>
                          <div className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[10.5px] text-mist-500">
                            <span className="inline-flex items-center gap-1"><MapPin size={10} /> {zoneById[inc.zone_id]?.name || inc.zone_id}</span>
                            <span className="inline-flex items-center gap-1"><Users size={10} /> {fmtInt(inc.people_affected)}</span>
                            {inc.trapped > 0 ? <span className="font-medium text-crit-300">{inc.trapped} trapped</span> : null}
                            <span className={cx("ml-auto inline-flex items-center gap-1 font-mono text-[9.5px]", sla.tone)}>
                              <Clock size={10} /> {sla.label}
                            </span>
                          </div>
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </Panel>
          <p className="px-1 font-mono text-[9.5px] uppercase tracking-[0.14em] text-mist-600">
            Priority = Mamdani urgency + equity adjustment · list re-orders as SLA clocks advance
          </p>
        </div>

        {/* ----------------------------------------------- Detail pane */}
        <div ref={detailRef} className="space-y-4 xl:col-span-7 2xl:col-span-8">
          {!selected ? (
            <Panel>
              <EmptyState icon={Siren} title="Select an incident" message="Choose an incident from the queue to inspect its triage, analysis and tasking." />
            </Panel>
          ) : (
            (() => {
              const inc = selected;
              const zone = zoneById[inc.zone_id];
              const sla = slaInfo(inc, now);
              const tmeta = TIER_META[inc.priority_tier] || TIER_META.P3;
              const hazardMeta = HAZARD_META[inc.hazard] || HAZARD_META.flood;
              const analyzing = Boolean(busy[`analyze:${inc.id}`]);
              const updating = Boolean(busy[`status:${inc.id}`]);
              return (
                <>
                  <Panel className="relative overflow-hidden">
                    <div className="pointer-events-none absolute -right-16 -top-20 h-48 w-48 rounded-full blur-3xl" style={{ background: `${tmeta.hex}1f` }} />
                    <div className="relative p-5">
                      <div className="flex flex-wrap items-center gap-2">
                        <TierPill tier={inc.priority_tier} score={inc.priority_score} showScore />
                        <StatusPill status={inc.status} />
                        <span className="font-mono text-[11px] font-medium tracking-wide text-mist-400">{inc.id}</span>
                        {inc.source === "simulation" ? (
                          <span className="rounded border border-ember-500/30 bg-ember-500/10 px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-wider text-ember-300">Simulated</span>
                        ) : null}
                        <span className="ml-auto font-mono text-[9.5px] uppercase tracking-wider text-mist-600">Reported {formatDateTime(inc.reported_at)}</span>
                      </div>

                      <h2 className="mt-3 text-[20px] font-bold leading-snug tracking-[-0.015em] text-mist-50 sm:text-[22px]">{inc.title}</h2>
                      {inc.description ? <p className="mt-2 max-w-3xl text-[13px] leading-relaxed text-mist-300">{inc.description}</p> : null}

                      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[12px] text-mist-400">
                        <span className="inline-flex items-center gap-1.5"><MapPin size={13} className="text-ember-400" /> {zone?.name || inc.zone_id}{inc.location_detail ? ` · ${inc.location_detail}` : ""}</span>
                        <span className="inline-flex items-center gap-1.5">
                          <HazardIcon hazard={inc.hazard} size={13} style={{ color: hazardMeta.color }} /> {hazardMeta.label}
                        </span>
                        <span className="inline-flex items-center gap-1.5 capitalize">Declared severity: <span className="font-medium text-mist-200">{inc.severity}</span></span>
                      </div>

                      <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
                        <StatTile label="People affected" value={fmtInt(inc.people_affected)} />
                        <StatTile label="Trapped" value={fmtInt(inc.trapped)} tone={inc.trapped > 0 ? "text-crit-300" : undefined} />
                        <StatTile label="Injuries" value={fmtInt(inc.injuries)} tone={inc.injuries > 0 ? "text-ember-300" : undefined} />
                        <StatTile label="Water depth" value={inc.water_depth_m != null ? fmtNum(inc.water_depth_m, 1) : "—"} unit={inc.water_depth_m != null ? "m" : ""} />
                      </div>

                      {/* SLA */}
                      <div className="mt-4">
                        <div className="flex items-center justify-between gap-3 text-[11.5px]">
                          <span className="flex items-center gap-1.5 font-medium text-mist-300">
                            <Clock size={12} className={sla.overdue ? "text-crit-400" : "text-mist-400"} />
                            Response SLA · {inc.sla_minutes || TIER_META[inc.priority_tier]?.sla} min target
                          </span>
                          <span className={cx("num font-mono text-[10.5px]", sla.tone)}>{sla.label}</span>
                        </div>
                        <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-white/[0.06]">
                          <div className="h-full rounded-full transition-[width] duration-700" style={{ width: `${sla.bar}%`, background: sla.barColor }} />
                        </div>
                      </div>

                      {/* Actions */}
                      <div className="mt-4 flex flex-col gap-2.5 border-t border-white/[0.06] pt-4">
                        <div className="flex flex-wrap items-center gap-2">
                          {inc.status !== "resolved" ? (
                            <>
                              {inc.status === "open" ? (
                                <button type="button" disabled={updating} onClick={() => handleStatus("assigned")} className="btn-outline btn-sm">
                                  {updating ? <Spinner size={12} /> : <ArrowRight size={13} />} Mark assigned
                                </button>
                              ) : null}
                              {inc.status !== "in_progress" ? (
                                <button type="button" disabled={updating} onClick={() => handleStatus("in_progress")} className="btn-outline btn-sm">
                                  <Activity size={13} /> Start response
                                </button>
                              ) : null}
                              <button type="button" disabled={updating} onClick={() => handleStatus("resolved")} className="btn-ok btn-sm">
                                {updating ? <Spinner size={12} /> : <CheckCircle2 size={13} />} Resolve incident
                              </button>
                            </>
                          ) : (
                            <button type="button" disabled={updating} onClick={() => handleStatus("open")} className="btn-outline btn-sm">
                              {updating ? <Spinner size={12} /> : <ArrowRight size={13} />} Reopen incident
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => openCopilot(`Brief me on ${inc.id}`)}
                            className="btn-outline btn-sm ml-auto border-ember-500/30 text-ember-200 hover:border-ember-500/50"
                          >
                            <Sparkles size={13} className="text-ember-400" /> Copilot brief
                          </button>
                        </div>
                        {inc.status !== "resolved" ? (
                          <div className="flex items-center gap-2">
                            <input
                              className="input !py-1.5 text-[12px]"
                              placeholder="Optional status note for the timeline (e.g. boat team on scene)…"
                              value={note}
                              onChange={(e) => setNote(e.target.value)}
                              maxLength={400}
                              aria-label="Status note"
                            />
                          </div>
                        ) : (
                          <p className="text-[11.5px] text-ok-300">
                            Closed {inc.resolved_at ? formatDateTime(inc.resolved_at) : "—"} · units released back to the available pool
                          </p>
                        )}
                      </div>
                    </div>
                  </Panel>

                  <AnalysisPanel inc={inc} onAnalyze={analyzeIncident} analyzing={analyzing} openCopilot={openCopilot} />

                  <div className="grid gap-4 lg:grid-cols-2">
                    <FuzzyPanel inc={inc} />

                    <div className="space-y-4">
                      <Panel>
                        <PanelHeader
                          title="Assigned units"
                          subtitle="Committed through the optimal dispatch plan"
                          icon={Users}
                          action={<span className="num font-mono text-[10px] text-mist-500">{inc.assigned_units?.length || 0} unit(s)</span>}
                        />
                        <div className="px-5 pb-5">
                          {inc.assigned_units?.length ? (
                            <ul className="space-y-1.5">
                              {inc.assigned_units.map((u) => {
                                const rtype = RESOURCE_TYPES[u.type];
                                return (
                                  <li key={u.resource_id} className="flex items-center gap-2.5 rounded-lg border border-white/[0.055] bg-white/[0.02] px-2.5 py-2">
                                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-ember-500/25 bg-ember-500/10 font-mono text-[9px] font-bold text-ember-300">
                                      {(rtype?.short || u.type || "?").slice(0, 3).toUpperCase()}
                                    </span>
                                    <div className="min-w-0 flex-1">
                                      <p className="truncate text-[12px] font-semibold text-mist-100">{u.name}</p>
                                      <p className="text-[10.5px] text-mist-500">{u.resource_id} · {rtype?.label || resourceTypeLabel(u.type)}</p>
                                    </div>
                                    <span className="num shrink-0 font-mono text-[10.5px] text-ember-300">ETA {fmtNum(u.eta_min, 0)}m</span>
                                  </li>
                                );
                              })}
                            </ul>
                          ) : (
                            <div className="rounded-xl border border-dashed border-white/10 px-3.5 py-4 text-[12px] leading-relaxed text-mist-500">
                              No units dispatched yet.{" "}
                              {inc.status !== "resolved"
                                ? "Approve the optimal dispatch plan to commit units to this incident."
                                : "This incident was closed before dispatch."}
                            </div>
                          )}
                          {zone ? (
                            <div className="mt-3 flex items-center gap-2 rounded-lg border border-white/[0.055] bg-white/[0.02] px-3 py-2 text-[11.5px] text-mist-400">
                              <span className="h-2 w-2 rounded-full" style={{ background: (RISK_META[zone.risk_level] || RISK_META.moderate).hex }} />
                              Scene ward <strong className="font-medium text-mist-200">{zone.name}</strong> · risk {zone.risk_score.toFixed(0)}/100 ({zone.risk_label})
                            </div>
                          ) : null}
                        </div>
                      </Panel>

                      <Panel>
                        <PanelHeader title="Timeline" subtitle="Reports, AI triage, dispatch and status events" icon={Clock} />
                        <div className="px-5 pb-5">
                          <ol className="relative space-y-3 before:absolute before:bottom-2 before:left-[5px] before:top-2 before:w-px before:bg-white/[0.08]">
                            {[...(inc.timeline || [])].reverse().map((ev, i) => (
                              <li key={`${ev.at}-${i}`} className="relative flex items-start gap-3">
                                <span className={cx("relative z-10 mt-1 h-[11px] w-[11px] shrink-0 rounded-full border-2 border-ink-850", i === 0 ? "bg-ember-400" : "bg-ink-500")} />
                                <div className="min-w-0 flex-1">
                                  <p className="text-[12px] font-medium leading-snug text-mist-100">{ev.event}</p>
                                  <p className="mt-0.5 font-mono text-[9.5px] uppercase tracking-wider text-mist-500">
                                    {formatTime(ev.at)} · {ev.actor || "EOC"}
                                  </p>
                                </div>
                              </li>
                            ))}
                          </ol>
                        </div>
                      </Panel>
                    </div>
                  </div>
                </>
              );
            })()
          )}
        </div>
      </div>

      <CreateIncidentModal open={createOpen} onClose={() => setCreateOpen(false)} onCreated={onCreated} zones={zones} />
    </div>
  );
}
