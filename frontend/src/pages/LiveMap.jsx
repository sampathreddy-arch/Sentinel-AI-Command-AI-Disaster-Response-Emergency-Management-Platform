import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import {
  ArrowRight,
  Crosshair,
  Layers,
  MapPin,
  Route,
  Sparkles,
  TriangleAlert,
  Users,
  X,
} from "lucide-react";
import { useApp } from "../lib/store";
import {
  cx,
  fmtCompact,
  fmtInt,
  fmtNum,
  RISK_META,
  HAZARD_META,
} from "../lib/format";
import { HazardIcon } from "../components/icons";
import MapView, { MapLegend } from "../components/MapView";
import { Panel, PanelHeader, RiskPill, ScoreRing, Spinner } from "../components/ui";

const LAYER_DEFS = [
  { key: "zones", label: "Ward risk", color: "#ff7a1a" },
  { key: "incidents", label: "Incidents", color: "#ff5c5c" },
  { key: "shelters", label: "Shelters", color: "#34d399" },
  { key: "hospitals", label: "Hospitals", color: "#38bdf8" },
  { key: "resources", label: "Field units", color: "#a78bfa" },
  { key: "routes", label: "Evac route", color: "#ffb020" },
];

const SENSOR_TILES = [
  { key: "rainfall_mm", label: "Rainfall", format: (v) => `${fmtNum(v, 0)} mm/h` },
  { key: "tide_m", label: "Tide", format: (v) => `${fmtNum(v, 2)} m` },
  { key: "wind_kph", label: "Wind", format: (v) => `${fmtNum(v, 0)} km/h` },
  { key: "soil_moisture", label: "Soil moisture", format: (v) => `${Math.round(Number(v) * 100)}%` },
  { key: "humidity_pct", label: "Humidity", format: (v) => `${fmtNum(v, 0)}%` },
  { key: "drainage_index", label: "Drainage", format: (v) => `${Math.round(Number(v) * 100)}%` },
  { key: "elevation_m", label: "Elevation", format: (v) => `${fmtNum(v, 1)} m` },
  { key: "vulnerability_index", label: "Vulnerability", format: (v) => fmtNum(v, 2) },
];

function FactorList({ zone }) {
  const factors = [...(zone.factor_contributions || [])].sort((a, b) => b.impact_points - a.impact_points);
  const max = Math.max(1, ...factors.map((f) => f.impact_points));
  return (
    <div className="space-y-2.5">
      {factors.map((f) => (
        <div key={f.key}>
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-[12px] font-semibold text-mist-100">{f.label}</span>
            <span className="num text-[11.5px] font-medium text-ember-300">+{fmtNum(f.impact_points, 1)} pts</span>
          </div>
          <p className="mt-0.5 text-[11px] leading-snug text-mist-500">{f.evidence}</p>
          <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-white/[0.06]">
            <div
              className="h-full rounded-full"
              style={{ width: `${(f.impact_points / max) * 100}%`, background: "linear-gradient(90deg, #ffb020, #ff5c5c)" }}
            />
          </div>
          <p className="mt-1 font-mono text-[9px] uppercase tracking-wider text-mist-600">
            Shapley contribution · P(evidence) {Math.round(f.evidence_probability * 100)}%
          </p>
        </div>
      ))}
    </div>
  );
}

function ZoneInspector({ zone, route, routeLoading, onClose, compact = false }) {
  const { openCopilot } = useApp();
  const navigate = useNavigate();
  if (!zone) return null;
  const meta = RISK_META[zone.risk_level] || RISK_META.moderate;
  const rec = route?.selected;

  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-mono text-[9.5px] uppercase tracking-[0.16em] text-mist-500">Ward {zone.ward} · {fmtCompact(zone.population)} residents</p>
          <h3 className="mt-1 truncate text-[20px] font-bold tracking-[-0.02em] text-mist-50">{zone.name}</h3>
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
            <RiskPill level={zone.risk_level} label={`${zone.risk_label} risk`} />
            {zone.evacuation_recommended ? (
              <span className="rounded-md border border-crit-500/35 bg-crit-500/10 px-2 py-0.5 font-mono text-[9.5px] font-semibold uppercase tracking-wider text-crit-300">
                Evacuation recommended
              </span>
            ) : null}
          </div>
        </div>
        {onClose ? (
          <button type="button" onClick={onClose} className="rounded-lg p-1.5 text-mist-500 hover:bg-white/5 hover:text-white" aria-label="Close ward inspector">
            <X size={16} />
          </button>
        ) : null}
      </div>

      {/* Score */}
      <div className="flex items-center gap-4 rounded-xl border border-white/[0.07] bg-white/[0.025] p-3.5">
        <ScoreRing value={zone.risk_score} size={92} stroke={7} color={meta.hex} sublabel="Risk" />
        <div className="grid min-w-0 flex-1 grid-cols-2 gap-x-3 gap-y-2.5">
          <div>
            <p className="label">Trigger P</p>
            <p className="num mt-0.5 text-[14px] font-medium text-mist-50">{Math.round(zone.trigger_prob * 100)}%</p>
          </div>
          <div>
            <p className="label">Bayesian BN</p>
            <p className="num mt-0.5 text-[14px] font-medium text-mist-50">{Math.round(zone.bn_prob * 100)}%</p>
          </div>
          <div>
            <p className="label">Flood ML</p>
            <p className="num mt-0.5 text-[14px] font-medium text-mist-50">{Math.round(zone.ml_flood_prob * 100)}%</p>
          </div>
          <div>
            <p className="label">Confidence</p>
            <p className="num mt-0.5 text-[14px] font-medium text-mist-50">{Math.round(zone.confidence * 100)}%</p>
          </div>
        </div>
      </div>

      {zone.drivers?.length ? (
        <div className="flex flex-wrap gap-1.5">
          {zone.drivers.map((d) => (
            <span key={d} className="chip">{d}</span>
          ))}
        </div>
      ) : null}

      {/* Evacuation preview */}
      {routeLoading ? (
        <div className="flex items-center gap-2 rounded-xl border border-white/[0.07] bg-white/[0.025] px-3.5 py-3 text-[12px] text-mist-400">
          <Spinner size={13} /> Computing hazard-aware evacuation route…
        </div>
      ) : rec ? (
        <div className="rounded-xl border border-ember-500/25 bg-gradient-to-br from-ember-500/[0.09] to-transparent p-3.5">
          <div className="flex items-center justify-between gap-2">
            <p className="label flex items-center gap-1.5 text-ember-300"><Route size={11} /> Evacuation preview</p>
            <span className="num text-[11px] text-mist-300">{fmtNum(rec.recommended_route.total_time_min, 0)} min · {fmtNum(rec.recommended_route.total_distance_km, 1)} km</span>
          </div>
          <p className="mt-2 text-[13px] font-semibold text-mist-50">
            {zone.name} <span className="mx-1 text-mist-500">→</span> {rec.shelter.name}
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-mist-400">
            <span>Hazard exposure <strong className="num font-medium text-amber-200">{Math.round(rec.recommended_route.hazard_exposure * 100)}%</strong></span>
            <span>Suitability <strong className="num font-medium text-ember-300">{rec.suitability.toFixed(0)}</strong></span>
            <span>{rec.shelter.available.toLocaleString("en-IN")} beds free</span>
          </div>
          <button type="button" onClick={() => navigate(`/evacuation?zone=${zone.id}`)} className="btn-primary btn-sm mt-3 w-full">
            Open evacuation planner <ArrowRight size={13} />
          </button>
        </div>
      ) : null}

      {/* Factor contributions */}
      <div>
        <PanelHeader className="!px-0 !pt-0 !pb-2.5" title="Why this score" subtitle="Shapley decomposition of HazardImpactNet" icon={TriangleAlert} />
        <FactorList zone={zone} />
      </div>

      {/* Sensors */}
      <div>
        <p className="label mb-2">Live sensor readings</p>
        <div className="grid grid-cols-2 gap-1.5">
          {SENSOR_TILES.map((s) => (
            <div key={s.key} className="rounded-lg border border-white/[0.06] bg-white/[0.02] px-2.5 py-2">
              <p className="font-mono text-[9px] uppercase tracking-wider text-mist-500">{s.label}</p>
              <p className="num mt-0.5 text-[12.5px] font-medium text-mist-100">{s.format(zone[s.key])}</p>
            </div>
          ))}
        </div>
      </div>

      <div className="flex flex-wrap gap-2 border-t border-white/[0.06] pt-3.5">
        <button
          type="button"
          onClick={() => openCopilot(`Why is ${zone.name} rated ${zone.risk_label.toLowerCase()}?`)}
          className="btn-outline btn-sm flex-1"
        >
          <Sparkles size={13} className="text-ember-400" /> Ask Copilot why
        </button>
        <button
          type="button"
          onClick={() => openCopilot(`What should we do in ${zone.name} right now?`)}
          className="btn-outline btn-sm flex-1"
        >
          Action plan
        </button>
      </div>
    </div>
  );
}

export default function LiveMap() {
  const { state, planRoute } = useApp();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const mapRef = useRef(null);
  const routeReqRef = useRef(0);

  const zones = state.zones;
  const zoneById = useMemo(() => Object.fromEntries(zones.map((z) => [z.id, z])), [zones]);
  const initialZone = searchParams.get("zone");
  const [selectedZoneId, setSelectedZoneId] = useState(initialZone && zoneById[initialZone] ? initialZone : zones[0]?.id || null);
  const [focus, setFocus] = useState(() => {
    const z = initialZone && zoneById[initialZone] ? zoneById[initialZone] : zones[0];
    return z ? { lat: z.lat, lng: z.lng, zoom: 12.3, nonce: Date.now() } : null;
  });
  const [layers, setLayers] = useState({
    zones: true,
    incidents: true,
    shelters: true,
    hospitals: true,
    resources: false,
    routes: true,
  });
  const [route, setRoute] = useState(null);
  const [routeLoading, setRouteLoading] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);

  const selectedZone = selectedZoneId ? zoneById[selectedZoneId] : null;
  const scenario = state.scenario;
  const hazardMeta = HAZARD_META[scenario.hazard] || HAZARD_META.flood;

  const chooseZone = useCallback(
    (id, { fly = false, openSheet = false } = {}) => {
      setSelectedZoneId(id || null);
      if (openSheet) setSheetOpen(true);
      const z = id ? zoneById[id] : null;
      setSearchParams((prev) => {
        const next = new URLSearchParams(prev);
        if (id) next.set("zone", id);
        else next.delete("zone");
        return next;
      }, { replace: true });
      if (fly && z) setFocus({ lat: z.lat, lng: z.lng, zoom: 12.3, nonce: Date.now() });
    },
    [zoneById, setSearchParams],
  );

  // Keep selection in sync when arriving from another page with ?zone=
  useEffect(() => {
    const q = searchParams.get("zone");
    if (q && zoneById[q] && q !== selectedZoneId) {
      setSelectedZoneId(q);
      const z = zoneById[q];
      setFocus({ lat: z.lat, lng: z.lng, zoom: 12.3, nonce: Date.now() });
    }
    if (q && zoneById[q]) setSheetOpen(true);
  }, [searchParams, zoneById, selectedZoneId]);

  // Fetch a hazard-aware evacuation preview whenever the ward or route layer changes.
  useEffect(() => {
    if (!selectedZoneId || !layers.routes) {
      setRoute(null);
      setRouteLoading(false);
      return undefined;
    }
    const req = ++routeReqRef.current;
    setRouteLoading(true);
    let alive = true;
    planRoute(selectedZoneId)
      .then((res) => {
        if (alive && req === routeReqRef.current) setRoute(res);
      })
      .catch(() => {
        if (alive && req === routeReqRef.current) setRoute(null);
      })
      .finally(() => {
        if (alive && req === routeReqRef.current) setRouteLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [selectedZoneId, layers.routes, planRoute, state?.generated_at]);

  const toggleLayer = (key) => setLayers((prev) => ({ ...prev, [key]: !prev[key] }));

  const recenter = () => {
    const z = selectedZone || zones[0];
    if (z) setFocus({ lat: z.lat, lng: z.lng, zoom: 12.3, nonce: Date.now() });
  };

  return (
    <div className="flex h-full min-h-[620px] flex-col gap-3 p-4 sm:p-6">
      {/* Toolbar */}
      <div className="panel flex flex-wrap items-center gap-x-4 gap-y-3 px-4 py-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-white/[0.08] bg-ink-900" style={{ color: hazardMeta.color }}>
            <HazardIcon hazard={scenario.hazard} size={15} />
          </span>
          <div className="min-w-0">
            <p className="truncate text-[13px] font-semibold leading-tight text-mist-50">{scenario.name}</p>
            <p className="font-mono text-[9.5px] uppercase tracking-wider text-mist-500">Theatre map · {zones.length} wards · live risk surface</p>
          </div>
        </div>

        <div className="hidden h-8 w-px bg-white/[0.07] lg:block" />

        <div className="flex items-center gap-1.5">
          <span className="label hidden sm:inline">Layers</span>
          <div className="flex flex-wrap items-center gap-1.5">
            {LAYER_DEFS.map((l) => {
              const active = layers[l.key];
              return (
                <button
                  key={l.key}
                  type="button"
                  onClick={() => toggleLayer(l.key)}
                  className={cx(
                    "inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11.5px] font-medium transition-colors",
                    active
                      ? "border-white/15 bg-white/[0.07] text-mist-100"
                      : "border-white/[0.06] bg-transparent text-mist-500 hover:text-mist-300",
                  )}
                  aria-pressed={active}
                >
                  <span className="h-2 w-2 rounded-full transition-opacity" style={{ background: l.color, opacity: active ? 1 : 0.3 }} />
                  {l.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="ml-auto flex items-center gap-2">
          <select
            className="select !h-9 !w-auto max-w-[190px] !py-0 text-[12.5px]"
            value={selectedZoneId || ""}
            onChange={(e) => chooseZone(e.target.value, { fly: true, openSheet: true })}
            aria-label="Jump to ward"
          >
            {zones.map((z) => (
              <option key={z.id} value={z.id}>
                {z.name} · {Math.round(z.risk_score)}
              </option>
            ))}
          </select>
          <button type="button" onClick={recenter} className="btn-outline btn-sm h-9" title="Recentre map on selected ward">
            <Crosshair size={14} />
          </button>
        </div>
      </div>

      {/* Map + inspector */}
      <div className="grid min-h-0 flex-1 gap-3 xl:grid-cols-[minmax(0,1fr)_352px]">
        <div className="panel relative min-h-[420px] overflow-hidden">
          <MapView
            state={state}
            layers={layers}
            selectedZoneId={selectedZoneId}
            onSelectZone={(id) => chooseZone(id, { openSheet: true })}
            route={layers.routes ? route : null}
            focus={focus}
            className="absolute inset-0"
            onReady={(map) => {
              mapRef.current = map;
            }}
          />

          {/* Legend overlay */}
          <div className="pointer-events-none absolute left-3 top-3 z-10 max-w-[calc(100%-24px)] rounded-xl border border-white/[0.08] bg-ink-950/85 px-3.5 py-2.5 backdrop-blur-md">
            <p className="mb-1.5 font-mono text-[9px] uppercase tracking-[0.16em] text-mist-500">Ward risk surface</p>
            <MapLegend layers={layers} compact />
          </div>

          {/* Route summary overlay */}
          {layers.routes && route?.selected ? (
            <div className="pointer-events-auto absolute bottom-3 left-3 z-10 hidden max-w-[380px] rounded-xl border border-ember-500/30 bg-ink-950/90 px-3.5 py-3 backdrop-blur-md xl:block">
              <div className="flex items-center gap-2">
                <Route size={14} className="shrink-0 text-ember-400" />
                <p className="truncate text-[12.5px] font-semibold text-mist-50">
                  {route.origin?.name} → {route.selected.shelter.name}
                </p>
              </div>
              <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-mist-400">
                <span className="num text-mist-200">{fmtNum(route.selected.recommended_route.total_time_min, 0)} min</span>
                <span>{fmtNum(route.selected.recommended_route.total_distance_km, 1)} km</span>
                <span>Exposure {Math.round(route.selected.recommended_route.hazard_exposure * 100)}%</span>
                <span className="font-mono text-[9.5px] uppercase tracking-wider text-ember-300">Hazard-aware A*</span>
              </div>
            </div>
          ) : null}

          <div className="pointer-events-none absolute right-3 top-3 z-10 hidden rounded-lg border border-white/[0.07] bg-ink-950/80 px-2.5 py-1.5 font-mono text-[9px] uppercase tracking-wider text-mist-500 backdrop-blur md:block">
            <Layers size={10} className="mr-1 inline" /> Click any ward bubble to inspect
          </div>
        </div>

        {/* Desktop inspector */}
        <Panel className="hidden min-h-0 flex-col overflow-hidden xl:flex">
          {selectedZone ? (
            <div className="min-h-0 flex-1 overflow-y-auto p-5">
              <ZoneInspector zone={selectedZone} route={route} routeLoading={routeLoading} compact />
            </div>
          ) : (
            <div className="flex flex-1 flex-col items-center justify-center px-6 text-center">
              <MapPin size={22} className="mb-2 text-mist-600" />
              <p className="text-sm font-semibold text-mist-200">Select a ward</p>
              <p className="mt-1 text-xs text-mist-500">Click a risk bubble on the map or pick a ward from the list to inspect its evidence.</p>
            </div>
          )}
        </Panel>
      </div>

      {/* Mobile inspector sheet — only opens after an explicit ward selection */}
      {selectedZone && sheetOpen ? (
        <div className="fixed inset-x-0 bottom-0 z-[90] max-h-[72vh] overflow-y-auto rounded-t-2xl border-t border-white/10 bg-ink-900/97 px-5 pb-6 pt-4 shadow-[0_-24px_60px_-12px_rgba(0,0,0,0.85)] backdrop-blur-xl xl:hidden">
          <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-white/15" />
          <ZoneInspector zone={selectedZone} route={route} routeLoading={routeLoading} onClose={() => setSheetOpen(false)} compact />
        </div>
      ) : null}
    </div>
  );
}
