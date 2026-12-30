import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowRight, FlaskConical, RotateCcw, TriangleAlert } from "lucide-react";
import { useApp } from "../lib/store";
import { cx, HAZARD_META, RISK_META, clamp } from "../lib/format";
import { HazardIcon } from "./icons";
import { Modal, Spinner } from "./ui";

const HAZARD_ORDER = ["flood", "cyclone", "earthquake", "landslide", "wildfire", "industrial"];

const DEFAULT_ZONE = {
  flood: "dharavi",
  cyclone: "worli",
  earthquake: "andheri",
  landslide: "borivali",
  wildfire: "borivali",
  industrial: "chembur",
};

const HAZARD_EFFECT = {
  flood: "Rainfall + tide surge with a 10 km decay radius",
  cyclone: "Wind, storm surge + rainfall within 18 km",
  earthquake: "Ground shaking MMI within 14 km",
  landslide: "Rainfall + soil saturation within 8 km",
  wildfire: "Heat, dryness + wind within 9 km",
  industrial: "Hazmat plume + wind drift within 8 km",
};

const PRESETS = [
  { label: "Minor", value: 30 },
  { label: "Moderate", value: 50 },
  { label: "Significant", value: 66 },
  { label: "Severe", value: 80 },
  { label: "Extreme", value: 94 },
];

function bandFor(intensity) {
  if (intensity < 35) return { label: "Minor", color: "#34d399" };
  if (intensity < 55) return { label: "Moderate", color: "#ffc53d" };
  if (intensity < 70) return { label: "Significant", color: "#ff9d3f" };
  if (intensity < 85) return { label: "Severe", color: "#ff6b4a" };
  return { label: "Extreme", color: "#ff4d4d" };
}

export default function SimulatorModal() {
  const { simulatorOpen, setSimulatorOpen, state, simulate, resetScenario, busy } = useApp();
  const navigate = useNavigate();
  const [hazard, setHazard] = useState("flood");
  const [zoneId, setZoneId] = useState("dharavi");
  const [intensity, setIntensity] = useState(80);

  useEffect(() => {
    if (!simulatorOpen || !state) return;
    const initialHazard = state.scenario.simulated ? "flood" : state.scenario.hazard || "flood";
    setHazard(initialHazard);
    setZoneId(DEFAULT_ZONE[initialHazard] || state.zones[0]?.id || "dharavi");
    setIntensity(80);
  }, [simulatorOpen, state?.scenario?.hazard, state?.scenario?.simulated]); // eslint-disable-line react-hooks/exhaustive-deps

  const zones = state?.zones || [];
  const zone = zones.find((z) => z.id === zoneId);
  const meta = HAZARD_META[hazard] || HAZARD_META.flood;
  const band = bandFor(intensity);
  const alertLevel = intensity >= 55 ? "red" : "orange";
  const closures = hazard === "earthquake" ? (intensity >= 65 ? 1 : 0) : intensity < 50 ? 0 : intensity < 80 ? 1 : 2;
  const injected = intensity < 55 ? 2 : 3;
  const working = Boolean(busy.simulate || busy.reset);

  const chooseHazard = (key) => {
    setHazard(key);
    setZoneId(DEFAULT_ZONE[key]);
  };

  const scenarioTitle = useMemo(() => {
    const name = zone?.name || "—";
    const bandLabel = band.label;
    if (hazard === "earthquake") return `M${(5.0 + 2.9 * (intensity / 100)).toFixed(1)} Earthquake — ${name} Epicentre`;
    const names = { flood: "Flash Flood", cyclone: "Cyclone", landslide: "Landslide", wildfire: "Wildfire", industrial: "Industrial Release" };
    return `${bandLabel} ${names[hazard]} — ${name}`;
  }, [band.label, hazard, intensity, zone]);

  const launch = async () => {
    const res = await simulate({ hazard, zone_id: zoneId, intensity: Math.round(intensity) });
    if (res) {
      setSimulatorOpen(false);
      navigate("/");
    }
  };

  const reset = async () => {
    const res = await resetScenario();
    if (res) setSimulatorOpen(false);
  };

  return (
    <Modal
      open={simulatorOpen}
      onClose={() => !working && setSimulatorOpen(false)}
      title="Scenario Simulator"
      subtitle="Inject a hazard event into the digital twin. All AI models, triage, routes and dispatch re-compute automatically."
      icon={FlaskConical}
      maxWidth="max-w-3xl"
      footer={
        <>
          <button
            type="button"
            onClick={reset}
            disabled={working}
            className="btn-ghost mr-auto text-xs text-mist-400"
            title="Restore the monsoon flood red-alert baseline"
          >
            {busy.reset ? <Spinner size={13} /> : <RotateCcw size={13} />}
            Reset to baseline
          </button>
          <button type="button" onClick={() => setSimulatorOpen(false)} disabled={working} className="btn-outline">
            Cancel
          </button>
          <button type="button" onClick={launch} disabled={working || !zone} className="btn-primary">
            {busy.simulate ? <Spinner size={14} /> : <FlaskConical size={14} />}
            {busy.simulate ? "Running simulation…" : "Launch simulation"}
            {!busy.simulate ? <ArrowRight size={14} /> : null}
          </button>
        </>
      }
    >
      <div className="space-y-6">
        {state?.scenario?.simulated ? (
          <div className="flex items-start gap-2.5 rounded-xl border border-ember-500/25 bg-ember-500/[0.07] px-3.5 py-3 text-xs leading-relaxed text-ember-200/90">
            <TriangleAlert size={15} className="mt-0.5 shrink-0 text-ember-400" />
            <div>
              A simulated scenario is currently live: <strong className="text-mist-50">{state.scenario.name}</strong>. Launching a new simulation rebuilds
              from the baseline flood picture; use <em>Reset to baseline</em> to return to the original Monsoon Flood — Red Alert.
            </div>
          </div>
        ) : null}

        {/* Hazard picker */}
        <div>
          <div className="mb-2.5 flex items-baseline justify-between">
            <p className="label">1 · Hazard type</p>
            <span className="text-[11px] text-mist-500">{meta.blurb}</span>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {HAZARD_ORDER.map((key) => {
              const h = HAZARD_META[key];
              const active = hazard === key;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => chooseHazard(key)}
                  className={cx(
                    "flex items-center gap-2.5 rounded-xl border px-3 py-2.5 text-left transition-all",
                    active
                      ? "border-ember-500/60 bg-ember-500/[0.10] shadow-[0_0_0_1px_rgba(255,122,26,0.25),0_10px_30px_-14px_rgba(255,122,26,0.6)]"
                      : "border-white/[0.07] bg-white/[0.02] hover:border-white/20 hover:bg-white/[0.04]",
                  )}
                >
                  <span
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-white/[0.08] bg-ink-900"
                    style={{ color: active ? h.color : "#8493aa" }}
                  >
                    <HazardIcon hazard={key} size={16} />
                  </span>
                  <span className="min-w-0">
                    <span className={cx("block text-[13px] font-semibold leading-tight", active ? "text-mist-50" : "text-mist-300")}>{h.label}</span>
                    <span className="mt-0.5 block truncate font-mono text-[9.5px] uppercase tracking-wider text-mist-500">{HAZARD_EFFECT[key].split(" ")[0]} model</span>
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Origin zone */}
        <div>
          <div className="mb-2.5 flex items-baseline justify-between">
            <p className="label">2 · Origin / epicentre ward</p>
            <span className="font-mono text-[10px] text-mist-500">RISK SHOWN FROM CURRENT PICTURE</span>
          </div>
          <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
            {zones.map((z) => {
              const active = z.id === zoneId;
              const risk = RISK_META[z.risk_level] || RISK_META.moderate;
              return (
                <button
                  key={z.id}
                  type="button"
                  onClick={() => setZoneId(z.id)}
                  className={cx(
                    "flex items-center justify-between gap-2 rounded-lg border px-2.5 py-2 text-left text-xs transition-colors",
                    active ? "border-ember-500/60 bg-ember-500/[0.10] text-mist-50" : "border-white/[0.06] bg-white/[0.02] text-mist-300 hover:border-white/15",
                  )}
                >
                  <span className="truncate font-medium">{z.name}</span>
                  <span className="num flex items-center gap-1 text-[10.5px] text-mist-400">
                    <span className="h-1.5 w-1.5 rounded-full" style={{ background: risk.hex }} />
                    {Math.round(z.risk_score)}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Intensity */}
        <div>
          <div className="mb-2.5 flex items-center justify-between">
            <p className="label">3 · Intensity</p>
            <div className="flex items-center gap-2">
              <span className="rounded-md px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider" style={{ background: `${band.color}1f`, color: band.color }}>
                {band.label}
              </span>
              <span className="num text-lg font-medium text-mist-50">
                {intensity}
                <span className="text-xs text-mist-500">/100</span>
              </span>
            </div>
          </div>
          <input
            type="range"
            min={5}
            max={100}
            step={1}
            value={intensity}
            onChange={(e) => setIntensity(clamp(Number(e.target.value), 5, 100))}
            className="range-ember w-full"
            aria-label="Scenario intensity"
          />
          <div className="mt-3 flex flex-wrap gap-1.5">
            {PRESETS.map((p) => (
              <button
                key={p.label}
                type="button"
                onClick={() => setIntensity(p.value)}
                className={cx(
                  "rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors",
                  intensity === p.value
                    ? "border-ember-500/60 bg-ember-500/15 text-ember-200"
                    : "border-white/[0.08] bg-white/[0.02] text-mist-400 hover:border-white/20 hover:text-mist-200",
                )}
              >
                {p.label} · {p.value}
              </button>
            ))}
          </div>
        </div>

        {/* Preview */}
        <div className="rounded-xl border border-white/[0.08] bg-ink-900/70 p-4">
          <p className="label mb-2">Scenario preview</p>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <span className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/10 bg-ink-850" style={{ color: meta.color }}>
                <HazardIcon hazard={hazard} size={20} />
              </span>
              <div>
                <p className="text-sm font-semibold text-mist-50">{scenarioTitle}</p>
                <p className="mt-0.5 text-[11.5px] text-mist-400">
                  {zone?.name || "Ward"} at {intensity}/100 · {HAZARD_EFFECT[hazard]}
                </p>
              </div>
            </div>
            <span className={cx(
              "rounded-md border px-2 py-1 font-mono text-[10px] font-semibold uppercase tracking-wider",
              alertLevel === "red" ? "border-crit-500/40 bg-crit-500/15 text-crit-300" : "border-ember-500/40 bg-ember-500/15 text-ember-300",
            )}>
              {alertLevel === "red" ? "Red alert" : "Orange alert"}
            </span>
          </div>
          <div className="mt-3.5 grid grid-cols-3 gap-2 border-t border-white/[0.06] pt-3.5 text-center">
            <div>
              <p className="num text-base font-medium text-mist-50">{injected}</p>
              <p className="mt-0.5 font-mono text-[9.5px] uppercase tracking-wider text-mist-500">Incidents injected</p>
            </div>
            <div>
              <p className="num text-base font-medium text-mist-50">{closures}</p>
              <p className="mt-0.5 font-mono text-[9.5px] uppercase tracking-wider text-mist-500">Road closure{closures === 1 ? "" : "s"}</p>
            </div>
            <div>
              <p className="num text-base font-medium text-mist-50">12</p>
              <p className="mt-0.5 font-mono text-[9.5px] uppercase tracking-wider text-mist-500">Wards re-scored</p>
            </div>
          </div>
          <p className="mt-3 text-[11.5px] leading-relaxed text-mist-500">
            On launch, Sentinel rebuilds from the baseline dataset, perturbs hazard-specific sensor fields with a distance-decay kernel, injects the
            scenario incidents, optionally closes unsafe roads, re-scores every ward, re-triages incidents and runs the full multi-agent workflow.
          </p>
        </div>
      </div>
    </Modal>
  );
}
