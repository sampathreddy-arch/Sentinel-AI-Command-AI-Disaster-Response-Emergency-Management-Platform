import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  ArrowRight,
  Boxes,
  CheckCircle2,
  ChevronRight,
  Clock,
  Info,
  Layers,
  MapPin,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  Target,
  TriangleAlert,
  Truck,
  Zap,
} from "lucide-react";
import { useApp } from "../lib/store";
import {
  cx,
  fmtNum,
  formatDateTime,
  timeAgo,
  RESOURCE_STATUS_META,
  RESOURCE_TYPES,
  TIER_META,
  resourceTypeLabel,
} from "../lib/format";
import {
  EmptyState,
  Panel,
  PanelHeader,
  Pill,
  Progress,
  ResourcePill,
  Spinner,
  TierPill,
} from "../components/ui";

const TIER_ORDER = { P1: 0, P2: 1, P3: 2, P4: 3 };

function Metric({ label, value, unit, tone, hint }) {
  return (
    <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] px-3.5 py-3">
      <p className="label">{label}</p>
      <p className={cx("num mt-1.5 text-[21px] font-medium leading-none", tone || "text-mist-50")}>
        {value}
        {unit ? <span className="ml-1 text-[11px] font-normal text-mist-500">{unit}</span> : null}
      </p>
      {hint ? <p className="mt-1.5 text-[10.5px] leading-snug text-mist-500">{hint}</p> : null}
    </div>
  );
}

export default function Resources() {
  const { state, busy, approveAllocation, optimizeAllocation, openCopilot } = useApp();
  const { allocation, resources, zones, dispatches } = state;
  const zoneById = useMemo(() => Object.fromEntries(zones.map((z) => [z.id, z])), [zones]);

  const [typeFilter, setTypeFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [query, setQuery] = useState("");

  const s = allocation.summary;
  const approved = allocation.status === "approved" || allocation.status === "dispatched";
  const working = Boolean(busy.approve || busy.optimize);

  const byIncident = useMemo(
    () =>
      [...(allocation.by_incident || [])].sort(
        (a, b) => (TIER_ORDER[a.incident_tier] ?? 9) - (TIER_ORDER[b.incident_tier] ?? 9) || (b.priority_score || 0) - (a.priority_score || 0),
      ),
    [allocation.by_incident],
  );

  const resourceTypes = useMemo(() => {
    const present = new Set(resources.map((r) => r.type));
    return Object.keys(RESOURCE_TYPES).filter((t) => present.has(t));
  }, [resources]);

  const filteredResources = useMemo(() => {
    const q = query.trim().toLowerCase();
    const order = { deployed: 0, available: 1, maintenance: 2 };
    return resources
      .filter((r) => (typeFilter === "all" || r.type === typeFilter) && (statusFilter === "all" || r.status === statusFilter))
      .filter((r) => !q || `${r.name} ${r.id} ${r.type_label} ${r.assigned_incident || ""}`.toLowerCase().includes(q))
      .sort((a, b) => (order[a.status] ?? 9) - (order[b.status] ?? 9) || b.readiness - a.readiness);
  }, [resources, typeFilter, statusFilter, query]);

  const incidentById = useMemo(() => Object.fromEntries((state.incidents || []).map((i) => [i.id, i])), [state.incidents]);

  return (
    <div className="mx-auto max-w-[1560px] space-y-4 p-4 sm:p-6">
      {/* Header */}
      <Panel className="relative overflow-hidden p-5">
        <div className="pointer-events-none absolute -right-20 -top-24 h-64 w-64 rounded-full bg-ok-400/[0.07] blur-3xl" />
        <div className="relative flex flex-col gap-5 lg:flex-row lg:items-start lg:justify-between">
          <div className="flex items-start gap-4">
            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-ember-500/25 bg-ember-500/10 text-ember-400">
              <Boxes size={22} />
            </span>
            <div>
              <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-ember-400">Tactical planner · combinatorial optimisation</p>
              <div className="mt-1 flex flex-wrap items-center gap-2.5">
                <h2 className="text-[20px] font-bold tracking-[-0.02em] text-mist-50 sm:text-[22px]">Optimal Dispatch Plan</h2>
                <Pill
                  meta={approved ? { bg: "bg-ok-400/10", border: "border-ok-400/30", text: "text-ok-300" } : { bg: "bg-ember-500/10", border: "border-ember-500/35", text: "text-ember-300" }}
                  dot
                  className="uppercase tracking-wider font-mono text-[10px]"
                >
                  {approved ? "Approved & dispatched" : "Recommended · awaiting approval"}
                </Pill>
              </div>
              <p className="mt-1.5 max-w-3xl text-[12.5px] leading-relaxed text-mist-400">
                {allocation.method}. {allocation.objective}. Each capability slot is matched once, honouring unit readiness, hazard-aware travel time and
                incident priority weights.
              </p>
              <p className="mt-2 font-mono text-[9.5px] uppercase tracking-wider text-mist-600">
                Plan {allocation.id} · computed {formatDateTime(allocation.created_at)} · {allocation.available_resources} available units in pool
              </p>
            </div>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <button type="button" onClick={optimizeAllocation} disabled={working} className="btn-outline h-10">
              {busy.optimize ? <Spinner size={14} /> : <RefreshCw size={14} />}
              {busy.optimize ? "Optimising…" : "Re-optimise plan"}
            </button>
            {approved ? (
              <span className="inline-flex h-10 items-center gap-2 rounded-lg border border-ok-400/35 bg-ok-400/10 px-4 text-[13px] font-semibold text-ok-300">
                <CheckCircle2 size={16} /> {allocation.assignments?.length || 0} units dispatched
              </span>
            ) : (
              <button type="button" onClick={approveAllocation} disabled={working} className="btn-primary h-10 px-4">
                {busy.approve ? <Spinner size={15} /> : <ShieldCheck size={16} />}
                {busy.approve ? "Committing units…" : `Approve & dispatch ${s.units_assigned} units`}
              </button>
            )}
            <button type="button" onClick={() => openCopilot("What resources are most constrained?")} className="btn-outline h-10 !px-3" title="Ask Copilot about resource constraints">
              <Sparkles size={15} className="text-ember-400" />
            </button>
          </div>
        </div>

        <div className="relative mt-5 grid grid-cols-2 gap-2.5 border-t border-white/[0.06] pt-4 sm:grid-cols-3 xl:grid-cols-6">
          <Metric label="Priority-weighted coverage" value={`${fmtNum(s.coverage_pct, 1)}%`} tone="text-ember-300" hint={`${s.slots_filled} of ${s.slots_total} capability slots filled`} />
          <Metric label="Units committed" value={s.units_assigned} unit={`of ${s.available_resources}`} hint={`${fmtNum(s.resources_committed_pct, 0)}% of available fleet`} />
          <Metric label="Average hazard ETA" value={fmtNum(s.avg_eta_min, 1)} unit="min" hint="A* travel time adjusted for ward hazard" />
          <Metric label="Slot coverage" value={`${fmtNum(s.slot_coverage_pct, 1)}%`} hint={`${s.slots_filled}/${s.slots_total} slots matched`} />
          <Metric label="Open incidents served" value={s.open_incidents} hint={`Priority mix P1 ${s.priority_breakdown?.P1 ?? 0} · P2 ${s.priority_breakdown?.P2 ?? 0} · P3 ${s.priority_breakdown?.P3 ?? 0}`} />
          <Metric label="Capability gaps" value={s.gaps_count} tone={s.gaps_count ? "text-crit-300" : "text-ok-300"} hint={s.gaps_count ? "Unmet demand after optimal matching" : "All demand matched"} />
        </div>
      </Panel>

      <div className="grid gap-4 xl:grid-cols-12">
        {/* Plan by incident */}
        <div className="space-y-4 xl:col-span-8">
          <Panel>
            <PanelHeader
              title="Dispatch plan by incident"
              subtitle="Optimal unit packages ordered by fuzzy triage tier, with unmet capability slots called out"
              icon={Target}
              action={<span className="num font-mono text-[10px] text-mist-500">Total utility {fmtNum(s.total_utility, 1)}</span>}
            />
            <div className="space-y-3 px-4 pb-5 sm:px-5">
              {byIncident.length === 0 ? (
                <EmptyState icon={CheckCircle2} title="No open demand" message="All incidents are resolved or no units are needed for the current queue." />
              ) : (
                byIncident.map((grp) => {
                  const tmeta = TIER_META[grp.incident_tier] || TIER_META.P3;
                  const gap = grp.missing_types?.length > 0;
                  return (
                    <div key={grp.incident_id} className="overflow-hidden rounded-xl border border-white/[0.07] bg-white/[0.018]">
                      <div className="flex flex-wrap items-start gap-3 border-b border-white/[0.055] px-4 py-3">
                        <TierPill tier={grp.incident_tier} />
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                            <Link to={`/incidents?focus=${grp.incident_id}`} className="font-mono text-[11px] font-semibold tracking-wide text-ember-300 hover:text-ember-200">
                              {grp.incident_id}
                            </Link>
                            <span className="inline-flex items-center gap-1 text-[10.5px] text-mist-500"><MapPin size={10} /> {grp.zone_name}</span>
                            <span className="font-mono text-[9.5px] uppercase tracking-wider text-mist-600">urgency {Math.round(grp.priority_score)}</span>
                          </div>
                          <p className="mt-0.5 text-[13px] font-semibold leading-snug text-mist-50">{grp.incident_title}</p>
                        </div>
                        <div className="w-full shrink-0 sm:w-[190px]">
                          <div className="flex items-baseline justify-between gap-2">
                            <span className="font-mono text-[9.5px] uppercase tracking-wider text-mist-500">{grp.slots_filled}/{grp.slots_total} slots</span>
                            <span className="num text-[12px] font-medium" style={{ color: grp.coverage_pct >= 100 ? "#6ee7b7" : grp.coverage_pct > 0 ? "#ffc46b" : "#ff9b9b" }}>
                              {fmtNum(grp.coverage_pct, 0)}%
                            </span>
                          </div>
                          <div className="mt-1.5">
                            <Progress value={grp.coverage_pct} tone={grp.coverage_pct >= 100 ? "#34d399" : grp.coverage_pct > 0 ? "#ff9d3f" : "#f04343"} />
                          </div>
                        </div>
                      </div>

                      {grp.assignments?.length ? (
                        <ul className="divide-y divide-white/[0.04]">
                          {grp.assignments.map((a) => (
                            <li key={a.resource_id} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-4 py-2.5">
                              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-ember-500/25 bg-ember-500/10 text-ember-400">
                                <Truck size={13} />
                              </span>
                              <div className="min-w-0 flex-1">
                                <p className="truncate text-[12.5px] font-semibold text-mist-100">
                                  {a.resource_name}
                                  <span className="ml-1.5 font-mono text-[10px] font-normal text-mist-500">{a.resource_id}</span>
                                </p>
                                <p className="mt-0.5 text-[10.5px] leading-snug text-mist-500">
                                  {a.resource_type_label} · from {a.base_zone_name} · {a.reason}
                                </p>
                              </div>
                              <div className="flex shrink-0 items-center gap-2.5">
                                <span className="chip font-mono text-[10px] text-mist-300">util {fmtNum(a.utility, 1)}</span>
                                <span className="num inline-flex items-center gap-1 rounded-md border border-ember-500/25 bg-ember-500/[0.08] px-2 py-1 font-mono text-[10.5px] font-medium text-ember-200">
                                  <Clock size={10} /> {fmtNum(a.eta_min, 0)} min
                                </span>
                              </div>
                            </li>
                          ))}
                        </ul>
                      ) : null}

                      {gap ? (
                        <div className="flex flex-wrap items-center gap-2 border-t border-ember-500/15 bg-ember-500/[0.05] px-4 py-2.5">
                          <TriangleAlert size={13} className="shrink-0 text-ember-400" />
                          <span className="text-[11.5px] text-ember-200/90">Unmet capability:</span>
                          {grp.missing_types.map((m) => (
                            <span key={m.type} className="rounded-md border border-ember-500/30 bg-ember-500/10 px-1.5 py-0.5 font-mono text-[10px] font-medium text-ember-200">
                              {m.label} ×{m.count}
                            </span>
                          ))}
                          <button
                            type="button"
                            onClick={() => openCopilot(`What capability gaps remain and how should we cover ${grp.incident_id}?`)}
                            className="ml-auto inline-flex items-center gap-1 text-[11px] font-semibold text-ember-300 hover:text-ember-200"
                          >
                            Ask Copilot <ChevronRight size={12} />
                          </button>
                        </div>
                      ) : null}
                    </div>
                  );
                })
              )}
            </div>
          </Panel>

          {/* Dispatches */}
          <Panel>
            <PanelHeader
              title="Dispatch log"
              subtitle="Immutable record of units committed from approved plans"
              icon={Zap}
              action={<span className="num font-mono text-[10px] text-mist-500">{(dispatches || []).length} dispatch record(s)</span>}
            />
            <div className="px-5 pb-5">
              {dispatches?.length ? (
                <ul className="space-y-1.5">
                  {dispatches.slice(0, 8).map((d) => (
                    <li key={d.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-white/[0.055] bg-white/[0.02] px-3 py-2.5">
                      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-ok-400/25 bg-ok-400/10 text-ok-300">
                        <CheckCircle2 size={13} />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[12.5px] font-semibold text-mist-100">
                          {d.resource_name} <span className="font-mono text-[10px] font-normal text-mist-500">{d.resource_id}</span>
                        </p>
                        <p className="truncate text-[10.5px] text-mist-500">
                          → {d.incident_id} · {d.incident_title}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-2 font-mono text-[10px]">
                        <span className="num text-ember-300">ETA {fmtNum(d.eta_min, 0)}m</span>
                        <span className="rounded border border-sky-400/25 bg-sky-400/10 px-1.5 py-0.5 uppercase tracking-wider text-sky-300">{d.status?.replace("_", " ")}</span>
                        <span className="hidden text-mist-600 sm:inline">{timeAgo(d.dispatched_at)}</span>
                      </div>
                    </li>
                  ))}
                </ul>
              ) : (
                <div className="rounded-xl border border-dashed border-white/10 bg-white/[0.015] px-4 py-5 text-center text-[12px] leading-relaxed text-mist-500">
                  No units have been dispatched yet. Review the recommended plan above and press <strong className="font-semibold text-mist-200">Approve &amp; dispatch</strong> to
                  commit units — the field roster, incident tasking and dashboard KPIs update immediately.
                </div>
              )}
            </div>
          </Panel>
        </div>

        {/* Side rail */}
        <div className="space-y-4 xl:col-span-4">
          <Panel>
            <PanelHeader title="Optimiser model" subtitle="Why this plan is optimal" icon={Info} />
            <div className="space-y-3 px-5 pb-5 text-[12px] leading-relaxed text-mist-300">
              <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] px-3.5 py-3">
                <p className="text-[12.5px] font-semibold text-mist-100">{allocation.method}</p>
                <p className="mt-1 text-[11.5px] text-mist-500">{allocation.objective}</p>
              </div>
              <div>
                <p className="label mb-2">Operational constraints</p>
                <ul className="space-y-1.5">
                  {(allocation.constraints || []).map((c) => (
                    <li key={c} className="flex gap-2 text-[12px] text-mist-300">
                      <span className="mt-[7px] h-1 w-1 shrink-0 rounded-full bg-ok-400" />
                      <span>{c}</span>
                    </li>
                  ))}
                </ul>
              </div>
              <p className="rounded-lg border border-white/[0.05] bg-ink-950/40 px-3 py-2 font-mono text-[9.5px] uppercase leading-relaxed tracking-wider text-mist-600">
                Utility = tier weight × coverage − ETA penalty × hazard multiplier; assigned via the Hungarian algorithm for a globally optimal matching.
              </p>
            </div>
          </Panel>

          <Panel>
            <PanelHeader
              title="Field unit roster"
              subtitle={`${resources.filter((r) => r.status === "available").length} available · ${resources.filter((r) => r.status === "deployed").length} deployed · ${resources.filter((r) => r.status === "maintenance").length} maintenance`}
              icon={Layers}
              action={<span className="num font-mono text-[10px] text-mist-500">{filteredResources.length} shown</span>}
            />
            <div className="space-y-2.5 border-b border-white/[0.055] px-5 pb-3.5">
              <div className="relative">
                <Search size={13} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-mist-500" />
                <input
                  className="input !py-1.5 !pl-8 text-[12px]"
                  placeholder="Search units or incident…"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  aria-label="Search field units"
                />
              </div>
              <div className="flex flex-wrap gap-1.5">
                {["all", "available", "deployed", "maintenance"].map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setStatusFilter(st)}
                    className={cx(
                      "rounded-md border px-2 py-1 font-mono text-[10px] font-medium capitalize transition-colors",
                      statusFilter === st ? "border-ember-500/50 bg-ember-500/15 text-ember-200" : "border-white/[0.07] text-mist-400 hover:border-white/20 hover:text-mist-200",
                    )}
                  >
                    {st}
                  </button>
                ))}
              </div>
              <select className="select !py-1.5 text-[12px]" value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)} aria-label="Filter by capability type">
                <option value="all">All capabilities</option>
                {resourceTypes.map((t) => (
                  <option key={t} value={t}>{resourceTypeLabel(t)}</option>
                ))}
              </select>
            </div>
            <div className="max-h-[560px] overflow-y-auto px-3 py-3">
              {filteredResources.length === 0 ? (
                <p className="px-3 py-8 text-center text-[12px] text-mist-500">No units match these filters.</p>
              ) : (
                <ul className="space-y-1.5">
                  {filteredResources.map((r) => {
                    const stMeta = RESOURCE_STATUS_META[r.status] || RESOURCE_STATUS_META.available;
                    const inc = r.assigned_incident ? incidentById[r.assigned_incident] : null;
                    return (
                      <li key={r.id} className="rounded-lg border border-white/[0.055] bg-white/[0.02] px-3 py-2.5">
                        <div className="flex items-start gap-2.5">
                          <span className="mt-1 h-2 w-2 shrink-0 rounded-full" style={{ background: stMeta.dot === "bg-ember-400" ? "#ff9d3f" : stMeta.dot === "bg-ok-400" ? "#34d399" : "#7b8aa2" }} />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center justify-between gap-2">
                              <p className="truncate text-[12.5px] font-semibold text-mist-100">{r.name}</p>
                              <span className={cx("shrink-0 font-mono text-[10px] font-medium", stMeta.text)}>{stMeta.label}</span>
                            </div>
                            <p className="mt-0.5 truncate text-[10.5px] text-mist-500">
                              {r.id} · {r.type_label} · {r.crew} crew · base {zoneById[r.base_zone_id]?.name || r.base_zone_id}
                            </p>
                            <div className="mt-1.5 flex items-center gap-2">
                              <div className="h-1 flex-1 overflow-hidden rounded-full bg-white/[0.06]">
                                <div className="h-full rounded-full" style={{ width: `${Math.round(r.readiness * 100)}%`, background: r.readiness >= 0.85 ? "#34d399" : r.readiness >= 0.7 ? "#ffc53d" : "#ff9d3f" }} />
                              </div>
                              <span className="num shrink-0 font-mono text-[9.5px] text-mist-400">{Math.round(r.readiness * 100)}% ready</span>
                            </div>
                            {r.assigned_incident ? (
                              <Link to={`/incidents?focus=${r.assigned_incident}`} className="mt-1.5 inline-flex max-w-full items-center gap-1 truncate text-[10.5px] font-medium text-ember-300 hover:text-ember-200">
                                <ArrowRight size={10} className="shrink-0" /> Assigned to {r.assigned_incident}{inc ? ` · ${inc.title}` : ""}
                              </Link>
                            ) : null}
                          </div>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </Panel>
        </div>
      </div>
    </div>
  );
}
