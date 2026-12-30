import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import {
  ArrowRight,
  CheckCircle2,
  Clock,
  Info,
  MapPin,
  Route as RouteIcon,
  ShieldCheck,
  Sparkles,
  TriangleAlert,
  Users,
} from "lucide-react";
import { useApp } from "../lib/store";
import {
  cx,
  fmtCompact,
  fmtInt,
  fmtNum,
  formatTime,
  RISK_META,
} from "../lib/format";
import MapView, { MapLegend } from "../components/MapView";
import {
  EmptyState,
  Panel,
  PanelHeader,
  Pill,
  Progress,
  RiskPill,
  Spinner,
} from "../components/ui";

function ExposureComparison({ selected }) {
  const rec = selected.recommended_route;
  const base = selected.baseline_route;
  const rows = [
    { key: "recommended", label: "Hazard-aware A*", sub: "Recommended", route: rec, color: "#ff9d3f", accent: "text-ember-300" },
    { key: "baseline", label: "Fastest path (Dijkstra)", sub: "Time-only baseline", route: base, color: "#8493aa", accent: "text-mist-300" },
  ];
  return (
    <div className="space-y-3">
      {rows.map((row) => {
        const r = row.route || {};
        return (
          <div key={row.key} className={cx("rounded-xl border px-3.5 py-3", row.key === "recommended" ? "border-ember-500/30 bg-ember-500/[0.055]" : "border-white/[0.06] bg-white/[0.02]")}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="h-2 w-2 rounded-full" style={{ background: row.color }} />
                <span className="text-[12.5px] font-semibold text-mist-100">{row.label}</span>
                <span className="font-mono text-[9px] uppercase tracking-wider text-mist-500">{row.sub}</span>
              </div>
              <div className="flex items-center gap-2.5 font-mono text-[10.5px]">
                <span className="num text-mist-200">{fmtNum(r.total_time_min ?? 0, 0)} min</span>
                <span className="text-mist-600">·</span>
                <span className="num text-mist-200">{fmtNum(r.total_distance_km ?? 0, 1)} km</span>
              </div>
            </div>
            <div className="mt-2.5 flex items-center gap-3">
              <span className="label w-[104px] shrink-0">Hazard exposure</span>
              <div className="h-2 flex-1 overflow-hidden rounded-full bg-white/[0.06]">
                <div className="h-full rounded-full transition-[width] duration-700" style={{ width: `${Math.round((r.hazard_exposure || 0) * 100)}%`, background: row.color }} />
              </div>
              <span className={cx("num w-10 shrink-0 text-right font-mono text-[11.5px] font-medium", row.accent)}>{Math.round((r.hazard_exposure || 0) * 100)}%</span>
            </div>
            <p className="mt-2 font-mono text-[9.5px] uppercase tracking-wider text-mist-600">
              {r.algorithm === "astar" ? "A* search · f = time × hazard risk multiplier + admissible heuristic" : "Dijkstra shortest-time search · hazard-blind"}
            </p>
          </div>
        );
      })}
    </div>
  );
}

export default function Evacuation() {
  const { state, planRoute, openCopilot } = useApp();
  const [searchParams, setSearchParams] = useSearchParams();
  const zones = state.zones;
  const zoneById = useMemo(() => Object.fromEntries(zones.map((z) => [z.id, z])), [zones]);
  const evacPlans = state.agent_run?.evacuation_plan?.plans || [];
  const evacPlanByOrigin = useMemo(() => Object.fromEntries(evacPlans.map((p) => [p.origin_id, p])), [evacPlans]);

  const zoneParam = searchParams.get("zone");
  const initialOrigin = zoneParam && zoneById[zoneParam] ? zoneParam : zones.find((z) => z.evacuation_recommended)?.id || zones[0]?.id;

  const [originId, setOriginId] = useState(initialOrigin);
  const [destId, setDestId] = useState(null);
  const [plan, setPlan] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [focus, setFocus] = useState(null);
  const reqRef = useRef(0);

  const origin = zoneById[originId];

  const chooseOrigin = useCallback(
    (id) => {
      setOriginId(id);
      setDestId(null);
      setSearchParams((prev) => {
        const next = new URLSearchParams(prev);
        next.set("zone", id);
        return next;
      }, { replace: true });
      const z = zoneById[id];
      if (z) setFocus({ lat: z.lat, lng: z.lng, zoom: 11.5, nonce: Date.now() });
    },
    [zoneById, setSearchParams],
  );

  // Sync when arriving with ?zone= from another page.
  useEffect(() => {
    const q = searchParams.get("zone");
    if (q && zoneById[q] && q !== originId) {
      setOriginId(q);
      setDestId(null);
      const z = zoneById[q];
      setFocus({ lat: z.lat, lng: z.lng, zoom: 11.5, nonce: Date.now() });
    }
  }, [searchParams, zoneById, originId]);

  // Fetch plan whenever origin / destination changes.
  useEffect(() => {
    if (!originId) return undefined;
    const req = ++reqRef.current;
    let alive = true;
    setLoading(true);
    setError(null);
    planRoute(originId, destId)
      .then((res) => {
        if (alive && req === reqRef.current) {
          setPlan(res);
          setLoading(false);
        }
      })
      .catch((err) => {
        if (alive && req === reqRef.current) {
          setPlan(null);
          setError(err.message || "Unable to plan an evacuation route for this ward.");
          setLoading(false);
        }
      });
    return () => {
      alive = false;
    };
  }, [originId, destId, planRoute, state?.generated_at]);

  const selected = plan?.selected;
  const shelter = selected?.shelter;
  const rec = selected?.recommended_route;
  const base = selected?.baseline_route;
  const options = plan?.top_options || [];
  const assumptions = plan?.assumptions;
  const evacZones = zones.filter((z) => z.evacuation_recommended);
  const hasReduction = selected && !selected.same_as_baseline && selected.hazard_exposure_reduction_pct > 0;

  return (
    <div className="mx-auto max-w-[1560px] space-y-4 p-4 sm:p-6">
      {/* Header */}
      <Panel className="relative overflow-hidden p-5">
        <div className="pointer-events-none absolute -right-20 -top-24 h-64 w-64 rounded-full bg-ember-500/10 blur-3xl" />
        <div className="relative flex flex-col gap-5 lg:flex-row lg:items-start lg:justify-between">
          <div className="flex items-start gap-4">
            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-ember-500/25 bg-ember-500/10 text-ember-400">
              <RouteIcon size={22} />
            </span>
            <div>
              <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-ember-400">Evacuation router · heuristic search</p>
              <h2 className="mt-1 text-[20px] font-bold tracking-[-0.02em] text-mist-50 sm:text-[22px]">Hazard-Aware Evacuation Planner</h2>
              <p className="mt-1.5 max-w-3xl text-[12.5px] leading-relaxed text-mist-400">
                A* search minimises travel time inflated by live hazard exposure on every road edge, then compares the result against a time-only
                Dijkstra baseline. Shelters are ranked by suitability — safety, capacity and occupancy — not just distance.
              </p>
            </div>
          </div>
          <div className="flex shrink-0 flex-col gap-2 sm:flex-row sm:items-center lg:flex-col lg:items-end">
            <div className="flex items-center gap-2">
              <label htmlFor="origin-zone" className="label whitespace-nowrap">Origin ward</label>
              <select
                id="origin-zone"
                className="select !h-10 !w-auto min-w-[180px] !py-0 text-[13px]"
                value={originId}
                onChange={(e) => chooseOrigin(e.target.value)}
              >
                {zones.map((z) => (
                  <option key={z.id} value={z.id}>
                    {z.name} · risk {Math.round(z.risk_score)}
                  </option>
                ))}
              </select>
            </div>
            <button
              type="button"
              onClick={() => openCopilot(`Plan an evacuation for ${origin?.name || "the highest risk ward"}`)}
              className="btn-outline h-10"
            >
              <Sparkles size={14} className="text-ember-400" /> Ask Copilot to plan
            </button>
          </div>
        </div>

        {/* Evacuation-triggered wards */}
        <div className="relative mt-5 border-t border-white/[0.06] pt-4">
          <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
            <p className="label">Wards breaching the 65-point preventive evacuation threshold</p>
            <span className="font-mono text-[9.5px] uppercase tracking-wider text-mist-600">
              {evacZones.length} flagged · {fmtCompact(state.kpis.evacuation_population)} residents
            </span>
          </div>
          <div className="flex flex-wrap gap-2">
            {evacZones.length === 0 ? (
              <p className="text-[12px] text-mist-500">No ward currently exceeds the evacuation threshold — you can still plan a contingency route for any ward above.</p>
            ) : (
              evacZones.map((z) => {
                const meta = RISK_META[z.risk_level] || RISK_META.severe;
                const ep = evacPlanByOrigin[z.id];
                const active = z.id === originId;
                return (
                  <button
                    key={z.id}
                    type="button"
                    onClick={() => chooseOrigin(z.id)}
                    className={cx(
                      "flex items-center gap-3 rounded-xl border px-3.5 py-2.5 text-left transition-all",
                      active ? "border-ember-500/60 bg-ember-500/[0.1]" : "border-white/[0.07] bg-white/[0.02] hover:border-white/20 hover:bg-white/[0.04]",
                    )}
                  >
                    <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: meta.hex }} />
                    <span>
                      <span className="block text-[13px] font-semibold leading-tight text-mist-50">{z.name}</span>
                      <span className="mt-0.5 block text-[10.5px] text-mist-500">
                        Risk {z.risk_score.toFixed(0)} · {ep ? `→ ${ep.shelter_name.replace(/,.*/, "")} · ${fmtNum(ep.eta_min, 0)} min` : `${fmtCompact(z.population)} residents`}
                      </span>
                    </span>
                  </button>
                );
              })
            )}
          </div>
        </div>
      </Panel>

      <div className="grid gap-4 xl:grid-cols-12">
        {/* Map */}
        <div className="xl:col-span-5">
          <Panel className="overflow-hidden">
            <PanelHeader
              title="Route geometry"
              subtitle={origin ? `From ${origin.name} · safest path to the best available shelter` : "Select an origin ward"}
              icon={MapPin}
              action={
                <span className="font-mono text-[9.5px] uppercase tracking-wider text-mist-500">
                  {selected ? `${selected.recommended_route.nodes_expanded ?? "—"} nodes expanded` : ""}
                </span>
              }
            />
            <div className="relative h-[430px] border-t border-white/[0.055]">
              <MapView
                state={state}
                layers={{ zones: true, incidents: false, shelters: true, hospitals: false, resources: false, routes: true, labels: true }}
                selectedZoneId={originId}
                route={plan}
                focus={focus}
                className="absolute inset-0"
              />
              {loading ? (
                <div className="absolute inset-0 z-[600] flex items-center justify-center bg-ink-950/45 backdrop-blur-[2px]">
                  <span className="flex items-center gap-2 rounded-xl border border-white/10 bg-ink-900/95 px-4 py-2.5 text-[12.5px] font-medium text-mist-200 shadow-2xl">
                    <Spinner size={14} className="text-ember-400" /> Running hazard-aware A* search…
                  </span>
                </div>
              ) : null}
              <div className="pointer-events-none absolute left-3 top-3 z-[500] rounded-xl border border-white/[0.08] bg-ink-950/85 px-3 py-2 backdrop-blur-md">
                <MapLegend layers={{ hospitals: false }} compact />
              </div>
            </div>
            {assumptions ? (
              <div className="space-y-1.5 border-t border-white/[0.055] bg-white/[0.015] px-5 py-3.5">
                <p className="label">Routing assumptions</p>
                <div className="flex flex-wrap gap-1.5">
                  <span className="chip text-[10px]">Hazard multiplier ×{fmtNum(assumptions.hazard_multiplier, 1)}</span>
                  <span className="chip text-[10px]">Heuristic · {assumptions.heuristic}</span>
                  <span className="chip text-[10px]">Exposure · {assumptions.exposure_formula}</span>
                  <span className="chip text-[10px]">{assumptions.closures?.length ? `${assumptions.closures.length} road closure(s) avoided` : "No road closures active"}</span>
                </div>
              </div>
            ) : null}
          </Panel>
        </div>

        {/* Plan details */}
        <div className="space-y-4 xl:col-span-7">
          {error ? (
            <Panel>
              <EmptyState
                icon={TriangleAlert}
                title="No reachable shelter"
                message={`${error}. Try another origin ward or wait for road status to update.`}
                action={
                  <button type="button" onClick={() => chooseOrigin(zones[0].id)} className="btn-outline btn-sm">
                    Plan from {zones[0].name}
                  </button>
                }
              />
            </Panel>
          ) : !plan || !selected ? (
            <Panel>
              <div className="flex items-center justify-center gap-2 px-6 py-16 text-[12.5px] text-mist-400">
                <Spinner size={15} className="text-ember-400" /> Computing the safest route…
              </div>
            </Panel>
          ) : (
            <>
              {/* Selected route hero */}
              <Panel className={cx("relative overflow-hidden transition-opacity", loading && "opacity-70")}>
                <div className="pointer-events-none absolute -right-16 -top-20 h-52 w-52 rounded-full bg-ember-500/[0.09] blur-3xl" />
                <div className="relative p-5">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="flex items-start gap-3.5">
                      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-ember-300 to-ember-600 text-ink-950 shadow-[0_10px_26px_-8px_rgba(255,122,26,0.7)]">
                        <ShieldCheck size={20} />
                      </span>
                      <div>
                        <p className="flex flex-wrap items-center gap-2">
                          <span className="text-[12px] font-semibold uppercase tracking-wider text-ember-400">{origin?.name}</span>
                          <ArrowRight size={13} className="text-mist-500" />
                          <span className="text-[17px] font-bold leading-tight tracking-[-0.01em] text-mist-50">{shelter.name}</span>
                        </p>
                        <p className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11.5px] text-mist-400">
                          <span>Shelter in {zoneById[shelter.zone_id]?.name || shelter.zone_id}</span>
                          <span className="text-mist-600">·</span>
                          <span>{fmtInt(shelter.available)} of {fmtInt(shelter.capacity)} beds free</span>
                          <span className="text-mist-600">·</span>
                          <span>{shelter.occupancy_pct.toFixed(0)}% occupied</span>
                        </p>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {selected.selected_by_user ? (
                        <Pill meta={{ bg: "bg-sky-400/10", border: "border-sky-400/30", text: "text-sky-300" }} dot>Operator selected</Pill>
                      ) : (
                        <Pill meta={{ bg: "bg-ok-400/10", border: "border-ok-400/30", text: "text-ok-300" }} dot>AI top-ranked shelter</Pill>
                      )}
                      <Pill meta={{ bg: "bg-ember-500/10", border: "border-ember-500/30", text: "text-ember-300" }} className="font-mono">Suitability {selected.suitability.toFixed(1)}</Pill>
                    </div>
                  </div>

                  {/* Headline metrics */}
                  <div className="mt-5 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                    <div className="rounded-xl border border-white/[0.07] bg-white/[0.025] px-3.5 py-3">
                      <p className="label">Travel time</p>
                      <p className="num mt-1.5 text-[22px] font-medium leading-none text-mist-50">
                        {fmtNum(rec.total_time_min, 0)}
                        <span className="ml-1 text-[11px] font-normal text-mist-500">min</span>
                      </p>
                      <p className="mt-1.5 font-mono text-[9.5px] uppercase tracking-wider text-mist-500">
                        {selected.same_as_baseline ? "Same as fastest path" : `+${fmtNum(selected.extra_time_min, 0)} min vs fastest`}
                      </p>
                    </div>
                    <div className="rounded-xl border border-white/[0.07] bg-white/[0.025] px-3.5 py-3">
                      <p className="label">Distance</p>
                      <p className="num mt-1.5 text-[22px] font-medium leading-none text-mist-50">
                        {fmtNum(rec.total_distance_km, 1)}
                        <span className="ml-1 text-[11px] font-normal text-mist-500">km</span>
                      </p>
                      <p className="mt-1.5 font-mono text-[9.5px] uppercase tracking-wider text-mist-500">{rec.legs?.length || 1} road leg(s)</p>
                    </div>
                    <div className="rounded-xl border border-white/[0.07] bg-white/[0.025] px-3.5 py-3">
                      <p className="label">Hazard exposure</p>
                      <p className="num mt-1.5 text-[22px] font-medium leading-none text-amber-200">
                        {Math.round(rec.hazard_exposure * 100)}
                        <span className="ml-0.5 text-[13px] text-mist-500">%</span>
                      </p>
                      <p className="mt-1.5 font-mono text-[9.5px] uppercase tracking-wider text-mist-500">
                        Baseline {Math.round((base?.hazard_exposure || 0) * 100)}%
                      </p>
                    </div>
                    <div className="rounded-xl border border-white/[0.07] bg-white/[0.025] px-3.5 py-3">
                      <p className="label">Shelter occupancy</p>
                      <p className="num mt-1.5 text-[22px] font-medium leading-none text-mist-50">
                        {shelter.occupancy_pct.toFixed(0)}
                        <span className="ml-0.5 text-[13px] text-mist-500">%</span>
                      </p>
                      <div className="mt-2">
                        <Progress value={shelter.occupancy_pct} tone={shelter.occupancy_pct >= 85 ? "#f04343" : "#a78bfa"} height="h-1" />
                      </div>
                    </div>
                  </div>

                  {/* Tradeoff callout */}
                  <div
                    className={cx(
                      "mt-4 flex items-start gap-2.5 rounded-xl border px-3.5 py-3 text-[12.5px] leading-relaxed",
                      hasReduction ? "border-ok-400/25 bg-ok-400/[0.06] text-mist-200" : "border-white/[0.07] bg-white/[0.02] text-mist-300",
                    )}
                  >
                    {hasReduction ? <CheckCircle2 size={15} className="mt-0.5 shrink-0 text-ok-300" /> : <Info size={15} className="mt-0.5 shrink-0 text-ember-400" />}
                    <div>
                      <p>
                        <strong className="font-semibold text-mist-50">{selected.tradeoff_note}</strong>
                      </p>
                      {hasReduction ? (
                        <p className="mt-1 text-[11.5px] text-mist-400">
                          The hazard-aware route accepts {fmtNum(selected.extra_time_min, 1)} extra minute(s) to cut hazard exposure by{" "}
                          <strong className="font-semibold text-ok-300">{fmtNum(selected.hazard_exposure_reduction_pct, 1)}%</strong> versus the fastest path.
                        </p>
                      ) : (
                        <p className="mt-1 text-[11.5px] text-mist-500">
                          No alternative corridor reduces exposure further under the current hazard map, so the fastest path is recommended.
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="mt-4 flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => openCopilot(`Plan an evacuation for ${origin?.name}`)}
                      className="btn-primary btn-sm"
                    >
                      <Sparkles size={13} /> Copilot evacuation brief
                    </button>
                    <span className="font-mono text-[9.5px] uppercase tracking-wider text-mist-600">
                      Generated {selected.recommended_route.algorithm === "astar" ? "by A* with hazard multiplier" : "by shortest-path search"} · {formatTime(plan.generated_at)}
                    </span>
                  </div>
                </div>
              </Panel>

              {/* Comparison + steps */}
              <div className="grid gap-4 lg:grid-cols-2">
                <Panel>
                  <PanelHeader
                    title="Recommended vs baseline"
                    subtitle="Hazard-aware A* compared with time-only Dijkstra"
                    icon={RouteIcon}
                    action={
                      hasReduction ? (
                        <span className="rounded-md border border-ok-400/30 bg-ok-400/10 px-2 py-0.5 font-mono text-[10px] font-semibold text-ok-300">
                          −{fmtNum(selected.hazard_exposure_reduction_pct, 1)}% exposure
                        </span>
                      ) : (
                        <span className="rounded-md border border-white/10 bg-white/[0.04] px-2 py-0.5 font-mono text-[10px] font-medium text-mist-400">Identical corridor</span>
                      )
                    }
                  />
                  <div className="px-5 pb-5">
                    <ExposureComparison selected={selected} />
                    <p className="mt-3 text-[11.5px] leading-relaxed text-mist-500">{selected.summary}</p>
                  </div>
                </Panel>

                <Panel>
                  <PanelHeader
                    title="Turn-by-turn movement"
                    subtitle={`${rec.legs?.length || 0} leg(s) · ${fmtNum(rec.total_time_min, 0)} min total`}
                    icon={Clock}
                  />
                  <div className="px-5 pb-5">
                    <ol className="space-y-2.5">
                      {(rec.legs || []).map((leg, i) => (
                        <li key={`${leg.from}-${leg.to}-${i}`} className="rounded-xl border border-white/[0.06] bg-white/[0.02] px-3.5 py-2.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="flex min-w-0 items-center gap-1.5 text-[12.5px] font-semibold text-mist-100">
                              <span className="truncate">{leg.from_name}</span>
                              <ArrowRight size={12} className="shrink-0 text-ember-400" />
                              <span className="truncate">{leg.to_name}</span>
                            </span>
                            <span className="num shrink-0 font-mono text-[11px] font-medium text-ember-300">{fmtNum(leg.base_time_min, 0)} min</span>
                          </div>
                          <p className="mt-1 text-[10.5px] text-mist-500">
                            {leg.name} · {fmtNum(leg.distance_km, 1)} km · edge hazard {Math.round((leg.hazard ?? leg.hazard_exposure ?? 0) * 100)}%
                            {leg.risk_multiplier ? ` · risk multiplier ×${fmtNum(leg.risk_multiplier, 2)}` : ""}
                          </p>
                        </li>
                      ))}
                    </ol>
                    {selected.steps?.length ? (
                      <div className="mt-3 rounded-xl border border-white/[0.055] bg-white/[0.02] px-3.5 py-2.5">
                        <p className="label mb-1.5">Field instructions</p>
                        <ul className="space-y-1">
                          {selected.steps.map((st, i) => (
                            <li key={i} className="flex gap-2 text-[11.5px] leading-snug text-mist-300">
                              <span className="mt-[6px] h-1 w-1 shrink-0 rounded-full bg-ember-400" />
                              <span>{st}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    ) : null}
                  </div>
                </Panel>
              </div>

              {/* Shelter facilities */}
              {shelter.facilities?.length ? (
                <Panel>
                  <PanelHeader
                    title="Reception shelter readiness"
                    subtitle={`${shelter.name} · ${zoneById[shelter.zone_id]?.name || shelter.zone_id}`}
                    icon={Users}
                    action={
                      <span className="num font-mono text-[10px] text-mist-500">
                        {fmtInt(shelter.available)} / {fmtInt(shelter.capacity)} beds available
                      </span>
                    }
                  />
                  <div className="flex flex-wrap items-center gap-1.5 px-5 pb-5">
                    {shelter.facilities.map((f) => (
                      <span key={f} className="chip"><CheckCircle2 size={11} className="text-ok-300" /> {f}</span>
                    ))}
                    <span className="chip ml-auto">Zone risk {zoneById[shelter.zone_id]?.risk_score?.toFixed(0) ?? "—"}/100</span>
                  </div>
                </Panel>
              ) : null}
            </>
          )}
        </div>
      </div>

      {/* Shelter options */}
      {plan && options.length ? (
        <Panel>
          <PanelHeader
            title="Reception shelter options"
            subtitle="Ranked by suitability score combining route safety, travel time, bed availability and shelter facility coverage — select any option to re-plunge the router"
            icon={ShieldCheck}
            action={
              destId ? (
                <button type="button" onClick={() => setDestId(null)} className="btn-ghost btn-sm text-ember-300">
                  Reset to AI top pick
                </button>
              ) : (
                <span className="font-mono text-[9.5px] uppercase tracking-wider text-mist-500">Auto-selected by suitability</span>
              )
            }
          />
          <div className="grid gap-3 px-5 pb-5 sm:grid-cols-2 xl:grid-cols-4">
            {options.map((opt) => {
              const sh = opt.shelter;
              const active = shelter?.id === sh.id;
              const r = opt.recommended_route || {};
              return (
                <button
                  key={sh.id}
                  type="button"
                  onClick={() => setDestId(sh.id)}
                  disabled={active}
                  className={cx(
                    "flex flex-col rounded-xl border p-4 text-left transition-all",
                    active
                      ? "border-ember-500/60 bg-ember-500/[0.08] shadow-[0_0_0_1px_rgba(255,122,26,0.2)]"
                      : "border-white/[0.07] bg-white/[0.02] hover:border-white/20 hover:bg-white/[0.04]",
                  )}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-[13px] font-semibold text-mist-50">{sh.name}</p>
                      <p className="mt-0.5 text-[10.5px] text-mist-500">{zoneById[sh.zone_id]?.name || sh.zone_id}</p>
                    </div>
                    <span className={cx("shrink-0 rounded-md px-2 py-0.5 font-mono text-[10.5px] font-semibold", active ? "bg-ember-500/20 text-ember-200" : "bg-white/[0.06] text-mist-300")}>
                      {opt.suitability.toFixed(1)}
                    </span>
                  </div>
                  <div className="mt-3 grid grid-cols-2 gap-x-3 gap-y-1.5 text-[11px]">
                    <span className="flex items-center gap-1.5 text-mist-400"><Clock size={11} className="text-ember-400" /> {fmtNum(r.total_time_min, 0)} min</span>
                    <span className="flex items-center gap-1.5 text-mist-400"><RouteIcon size={11} className="text-ember-400" /> {fmtNum(r.total_distance_km, 1)} km</span>
                    <span className="col-span-2 text-mist-400">Exposure <strong className="num font-medium text-amber-200">{Math.round((r.hazard_exposure || 0) * 100)}%</strong> · {fmtInt(sh.available)} beds free</span>
                  </div>
                  <div className="mt-3 h-1 w-full overflow-hidden rounded-full bg-white/[0.06]">
                    <div className="h-full rounded-full" style={{ width: `${Math.min(100, sh.occupancy_pct)}%`, background: sh.occupancy_pct >= 85 ? "#f04343" : "#a78bfa" }} />
                  </div>
                  <div className="mt-2.5 flex items-center justify-between gap-2">
                    <span className="font-mono text-[9px] uppercase tracking-wider text-mist-600">{sh.occupancy_pct.toFixed(0)}% occupied</span>
                    {active ? (
                      <span className="inline-flex items-center gap-1 font-mono text-[9.5px] font-semibold uppercase tracking-wider text-ember-300"><CheckCircle2 size={11} /> {opt.selected_by_user ? "Selected" : "AI pick"}</span>
                    ) : (
                      <span className="font-mono text-[9.5px] font-semibold uppercase tracking-wider text-mist-500 group-hover:text-ember-300">Route here →</span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </Panel>
      ) : null}
    </div>
  );
}
