import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  Activity,
  ArrowUpRight,
  BookOpen,
  Boxes,
  BrainCircuit,
  Building2,
  CheckCircle2,
  ChevronRight,
  Clock,
  Cpu,
  Database,
  Gauge,
  Info,
  Layers,
  MapPin,
  Network,
  RefreshCw,
  Route,
  ShieldCheck,
  Sparkles,
  Target,
  TrendingUp,
  TriangleAlert,
  Users,
  Zap,
} from "lucide-react";
import { useApp } from "../lib/store";
import {
  cx,
  fmtCompact,
  fmtInt,
  fmtNum,
  formatDateTime,
  HAZARD_META,
  RISK_META,
  TIER_META,
  titleCase,
} from "../lib/format";
import {
  CalibrationChart,
  CHART,
  DonutChart,
  FeatureImportanceChart,
  MiniBarChart,
  RiskScatterChart,
  RiskTrendChart,
} from "../components/charts";
import {
  EmptyState,
  Panel,
  PanelHeader,
  Pill,
  RiskPill,
  ScoreRing,
  Spinner,
  TierPill,
} from "../components/ui";

const SEVERITY_TONE = {
  critical: "border-crit-500/30 bg-crit-500/10 text-crit-300",
  high: "border-ember-500/30 bg-ember-500/10 text-ember-300",
  medium: "border-amber-400/25 bg-amber-400/10 text-amber-200",
  low: "border-white/10 bg-white/[0.05] text-mist-300",
};

function ScoreStat({ label, value, suffix, hint, tone }) {
  return (
    <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] px-3.5 py-3">
      <p className="label">{label}</p>
      <p className={cx("num mt-1.5 text-[20px] font-medium leading-none", tone || "text-mist-50")}>
        {value}
        {suffix ? <span className="ml-0.5 text-[11px] font-normal text-mist-500">{suffix}</span> : null}
      </p>
      {hint ? <p className="mt-1.5 text-[10.5px] leading-snug text-mist-500">{hint}</p> : null}
    </div>
  );
}

function MetricRow({ label, value, bar, barColor, suffix }) {
  return (
    <div className="flex items-center gap-3">
      <span className="w-[92px] shrink-0 text-[11.5px] font-medium text-mist-300">{label}</span>
      <div className="h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-white/[0.06]">
        <div className="h-full rounded-full transition-[width] duration-700" style={{ width: `${Math.min(100, Math.max(0, bar))}%`, background: barColor }} />
      </div>
      <span className="num w-[52px] shrink-0 text-right font-mono text-[11.5px] font-medium text-mist-100">
        {value}
        {suffix || ""}
      </span>
    </div>
  );
}

export default function Analytics() {
  const { state, analytics, analyticsLoading, loadAnalytics, openCopilot } = useApp();
  const [generatedLocally, setGeneratedLocally] = useState(null);

  useEffect(() => {
    loadAnalytics();
  }, [loadAnalytics]);

  const refresh = async () => {
    const data = await loadAnalytics({ force: true });
    if (data) setGeneratedLocally(new Date());
  };

  const an = analytics;

  const riskDonut = useMemo(() => {
    if (!an) return [];
    const d = an.risk_distribution || {};
    return [
      { name: "Severe", value: d.severe || 0, color: CHART.red },
      { name: "High", value: d.high || 0, color: CHART.ember },
      { name: "Moderate", value: d.moderate || 0, color: CHART.amber },
      { name: "Low", value: d.low || 0, color: CHART.green },
    ].filter((x) => x.value > 0);
  }, [an]);

  const tierData = useMemo(() => {
    if (!an) return [];
    return (an.tier_mix || []).map((t) => ({
      label: t.tier,
      value: t.value,
      color: (TIER_META[t.tier] || TIER_META.P4).hex,
    }));
  }, [an]);

  const hazardData = useMemo(() => {
    if (!an) return [];
    return (an.incident_mix || []).map((h) => ({
      label: h.label,
      value: h.value,
      color: (HAZARD_META[h.hazard] || HAZARD_META.flood).color,
    }));
  }, [an]);

  if (!an) {
    return (
      <div className="mx-auto max-w-[1560px] p-4 sm:p-6">
        <Panel>
          {analyticsLoading ? (
            <div className="flex flex-col items-center justify-center gap-3 px-6 py-24 text-mist-400">
              <Spinner size={20} className="text-ember-400" />
              <p className="text-[12.5px]">Fitting models, calibrating probabilities and computing explanations…</p>
            </div>
          ) : (
            <EmptyState
              icon={Activity}
              title="Analytics could not be loaded"
              message="The decision intelligence service did not respond. Check that the backend is running and try again."
              action={
                <button type="button" onClick={refresh} className="btn-primary btn-sm">
                  <RefreshCw size={13} /> Retry analytics
                </button>
              }
            />
          )}
        </Panel>
      </div>
    );
  }

  const ml = an.ml_model;
  const metrics = ml.metrics;
  const bn = an.bayesian_network;
  const kn = an.knowledge;
  const ensemble = an.ensemble || {};
  const corpus = an.corpus || {};
  const nodesById = Object.fromEntries((bn.nodes || []).map((n) => [n.id, n]));
  const evidenceNodes = (bn.nodes || []).filter((n) => n.kind === "evidence");
  const latentNodes = (bn.nodes || []).filter((n) => n.kind === "latent");
  const topRisk = an.zone_ranking?.[0];
  const totalIncidents = (an.tier_mix || []).reduce((s, t) => s + t.value, 0);

  return (
    <div className="mx-auto max-w-[1560px] space-y-4 p-4 sm:p-6">
      {/* ------------------------------------------------------------- Header */}
      <Panel className="relative overflow-hidden p-5">
        <div className="pointer-events-none absolute -right-24 -top-28 h-72 w-72 rounded-full bg-violet-500/[0.09] blur-3xl" />
        <div className="relative flex flex-col gap-5 xl:flex-row xl:items-start xl:justify-between">
          <div className="flex items-start gap-4">
            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-violet-400/25 bg-violet-400/10 text-violet-200">
              <BrainCircuit size={22} />
            </span>
            <div>
              <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-violet-300">Model observatory · explainable decision intelligence</p>
              <h2 className="mt-1 text-[20px] font-bold tracking-[-0.02em] text-mist-50 sm:text-[22px]">Analytics &amp; AI Model Transparency</h2>
              <p className="mt-1.5 max-w-3xl text-[12.5px] leading-relaxed text-mist-400">
                Inspect every model behind the recommendation: the Bayesian hazard network, the calibrated flood-occurrence classifier, Shapley risk
                attributions, production-rule inferences and their ensemble weights.
              </p>
              <p className="mt-2 font-mono text-[9.5px] uppercase tracking-wider text-mist-600">
                Scenario {an.scenario.id} · generated {formatDateTime(an.generated_at)}
                {generatedLocally ? " · refreshed on demand" : ""}
              </p>
            </div>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <button type="button" onClick={refresh} disabled={analyticsLoading} className="btn-outline h-10">
              {analyticsLoading ? <Spinner size={14} /> : <RefreshCw size={14} />}
              {analyticsLoading ? "Recomputing…" : "Refresh analytics"}
            </button>
            <button
              type="button"
              onClick={() => openCopilot("Explain how the risk models work together")}
              className="btn-primary h-10 px-4"
            >
              <Sparkles size={15} /> Ask Copilot
            </button>
          </div>
        </div>

        <div className="relative mt-5 grid grid-cols-2 gap-2.5 border-t border-white/[0.06] pt-4 sm:grid-cols-3 xl:grid-cols-6">
          <ScoreStat label="Composite theatre risk" value={fmtNum(state.kpis.composite_risk, 1)} suffix="/100" hint={`Top ward ${topRisk?.name || "—"} at ${fmtNum(topRisk?.risk_score, 1)}`} tone="text-ember-300" />
          <ScoreStat label="ML ROC-AUC" value={fmtNum(metrics.roc_auc, 3)} hint={`${metrics.test_size} held-out test samples · Brier ${fmtNum(metrics.brier_score, 3)}`} tone="text-ok-300" />
          <ScoreStat label="Ensemble weighting" value={`${Math.round((ensemble.flood_bn_weight || 0) * 100)}/${Math.round((ensemble.flood_ml_weight || 0) * 100)}`} hint="Bayesian network / flood ML blend for hazard impact" />
          <ScoreStat label="Bayesian network" value={(bn.nodes || []).length} suffix="nodes" hint={`${(bn.edges || []).length} noisy-OR causal edges · exact enumeration`} />
          <ScoreStat label="Knowledge layer" value={kn.active_inferences} suffix="live facts" hint={`${kn.rule_count} production rules · ${kn.graph?.fact_count ?? 0} materialised facts`} />
          <ScoreStat label="SOP corpus" value={corpus.documents} suffix="docs" hint={`${corpus.terms} indexed terms · ${corpus.retriever}`} />
        </div>
      </Panel>

      {/* -------------------------------------------- Risk trend + distribution */}
      <div className="grid gap-4 xl:grid-cols-12">
        <Panel className="xl:col-span-8">
          <PanelHeader
            title="Composite risk trajectory"
            subtitle="Population-weighted theatre risk over the last operational window — evacuation threshold marked at 65"
            icon={TrendingUp}
            action={
              <span className="num font-mono text-[10px] text-mist-500">
                {an.risk_trend?.length || 0} observations · latest {fmtNum(an.risk_trend?.[an.risk_trend.length - 1]?.risk, 1)}
              </span>
            }
          />
          <div className="px-3 pb-3">
            <RiskTrendChart data={an.risk_trend} height={246} threshold={65} />
          </div>
        </Panel>

        <Panel className="xl:col-span-4">
          <PanelHeader
            title="Ward risk posture"
            subtitle={`${(an.zone_ranking || []).length} wards classified by composite risk band`}
            icon={Gauge}
          />
          <div className="flex flex-col items-center gap-4 px-5 pb-5 sm:flex-row xl:flex-col">
            <div className="w-full max-w-[230px]">
              <DonutChart data={riskDonut} height={190} centerLabel={an.zone_ranking?.length || 0} centerSub="Wards" />
            </div>
            <div className="grid w-full flex-1 grid-cols-2 gap-2">
              {riskDonut.map((d) => (
                <div key={d.name} className="rounded-lg border border-white/[0.06] bg-white/[0.02] px-3 py-2">
                  <div className="flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-full" style={{ background: d.color }} />
                    <span className="text-[11.5px] font-medium text-mist-300">{d.name}</span>
                  </div>
                  <p className="num mt-1 text-[16px] font-medium leading-none text-mist-50">
                    {d.value} <span className="text-[10px] font-normal text-mist-500">wards</span>
                  </p>
                </div>
              ))}
            </div>
          </div>
        </Panel>
      </div>

      {/* ------------------------------------- Scatter + ML classifier details */}
      <div className="grid gap-4 xl:grid-cols-12">
        <Panel className="xl:col-span-7">
          <PanelHeader
            title="Vulnerability vs risk exposure"
            subtitle="Each bubble is a ward; bubble size is population. Classification bands should separate cleanly."
            icon={Target}
            action={
              <div className="hidden items-center gap-2.5 sm:flex">
                {["severe", "high", "moderate", "low"].map((g) => (
                  <span key={g} className="flex items-center gap-1.5 font-mono text-[9px] uppercase tracking-wider text-mist-500">
                    <span className="h-2 w-2 rounded-full" style={{ background: (RISK_META[g] || RISK_META.moderate).hex }} /> {g}
                  </span>
                ))}
              </div>
            }
          />
          <div className="px-3 pb-3">
            <RiskScatterChart data={an.scatter} height={310} />
          </div>
        </Panel>

        <Panel className="xl:col-span-5">
          <PanelHeader
            title={`${ml.name} v${ml.version}`}
            subtitle={ml.type}
            icon={Cpu}
            action={
              <Pill meta={{ bg: "bg-ok-400/10", border: "border-ok-400/25", text: "text-ok-300" }} dot className="font-mono text-[10px]">
                Trained
              </Pill>
            }
          />
          <div className="space-y-4 px-5 pb-5">
            <div className="flex items-start gap-4">
              <ScoreRing value={metrics.roc_auc * 100} size={92} stroke={7} color={CHART.green} label={fmtNum(metrics.roc_auc, 2)} sublabel="ROC-AUC" />
              <div className="min-w-0 flex-1 space-y-2">
                <MetricRow label="Accuracy" value={fmtNum(metrics.accuracy, 3)} bar={metrics.accuracy * 100} barColor={CHART.green} />
                <MetricRow label="Precision" value={fmtNum(metrics.precision, 3)} bar={metrics.precision * 100} barColor={CHART.ember} />
                <MetricRow label="Recall" value={fmtNum(metrics.recall, 3)} bar={metrics.recall * 100} barColor={CHART.amber} />
                <MetricRow label="F1 score" value={fmtNum(metrics.f1, 3)} bar={metrics.f1 * 100} barColor={CHART.sky} />
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div className="rounded-lg border border-white/[0.06] bg-white/[0.02] px-3 py-2">
                <p className="label">Brier score</p>
                <p className="num mt-1 text-[14px] font-medium text-mist-50">{fmtNum(metrics.brier_score, 3)}</p>
              </div>
              <div className="rounded-lg border border-white/[0.06] bg-white/[0.02] px-3 py-2">
                <p className="label">Log loss</p>
                <p className="num mt-1 text-[14px] font-medium text-mist-50">{fmtNum(metrics.log_loss, 3)}</p>
              </div>
              <div className="rounded-lg border border-white/[0.06] bg-white/[0.02] px-3 py-2">
                <p className="label">Train / test</p>
                <p className="num mt-1 text-[14px] font-medium text-mist-50">{fmtInt(metrics.train_size)}<span className="text-mist-600">/</span>{fmtInt(metrics.test_size)}</p>
              </div>
            </div>

            <div className="rounded-xl border border-white/[0.055] bg-ink-950/40 px-3.5 py-3">
              <p className="text-[11.5px] font-semibold text-mist-200">{metrics.algorithm}</p>
              <p className="mt-0.5 text-[11px] leading-snug text-mist-500">{metrics.task}</p>
              <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 font-mono text-[9.5px] uppercase tracking-wider text-mist-600">
                <span>{metrics.features} features</span>
                <span>{metrics.epochs} epochs</span>
                <span>loss {fmtNum(metrics.final_training_loss, 3)}</span>
                <span>positive rate {Math.round(metrics.positive_rate * 100)}%</span>
                <span>bias {fmtNum(ml.bias, 3)}</span>
              </div>
            </div>
          </div>
        </Panel>
      </div>

      <div className="grid gap-4 xl:grid-cols-12">
        <Panel className="xl:col-span-7">
          <PanelHeader
            title="Flood classifier feature attribution"
            subtitle="Standardised logistic coefficients — relative importance share and sign of effect"
            icon={Layers}
          />
          <div className="px-3 pb-3">
            <FeatureImportanceChart data={ml.feature_importance} height={236} />
          </div>
        </Panel>
        <Panel className="xl:col-span-5">
          <PanelHeader
            title="Probability calibration"
            subtitle="Reliability diagram over held-out bins — predicted vs observed event frequency"
            icon={Gauge}
            action={<span className="font-mono text-[9.5px] uppercase tracking-wider text-mist-600">Brier {fmtNum(metrics.brier_score, 3)}</span>}
          />
          <div className="px-3 pb-3">
            <CalibrationChart data={ml.calibration} height={230} />
          </div>
          <p className="px-5 pb-4 text-[11px] leading-relaxed text-mist-500">
            Each bar pair compares the mean predicted flood probability in a confidence bin with the observed frequency. Close alignment indicates the
            probabilities can be treated as calibrated likelihoods in the Bayesian ensemble.
          </p>
        </Panel>
      </div>

      {/* --------------------------------------- Bayesian network + rule engine */}
      <div className="grid gap-4 xl:grid-cols-12">
        <Panel className="xl:col-span-7">
          <PanelHeader
            title={`${bn.name} — causal structure`}
            subtitle={`${bn.inference} · ${bn.risk_aggregation}`}
            icon={Network}
            action={
              <span className="num font-mono text-[10px] text-mist-500">{(bn.nodes || []).length} nodes · {(bn.edges || []).length} edges</span>
            }
          />
          <div className="space-y-4 px-5 pb-5">
            <p className="text-[12px] leading-relaxed text-mist-400">{bn.description}</p>

            {/* Layered network diagram */}
            <div className="rounded-2xl border border-white/[0.06] bg-ink-950/45 p-4">
              <div className="grid gap-4 lg:grid-cols-[1fr_auto_1fr_auto_1fr] lg:items-center">
                <div>
                  <p className="mb-2 text-center font-mono text-[9px] uppercase tracking-[0.16em] text-mist-600">Observed evidence</p>
                  <div className="grid grid-cols-2 gap-2">
                    {evidenceNodes.map((n) => (
                      <div key={n.id} className="rounded-xl border border-sky-400/25 bg-sky-400/[0.06] px-2.5 py-2 text-center">
                        <p className="num font-mono text-[11px] font-bold text-sky-300">{n.id}</p>
                        <p className="mt-0.5 text-[10.5px] font-medium leading-tight text-mist-200">{n.label}</p>
                      </div>
                    ))}
                  </div>
                </div>
                <ChevronRight size={18} className="mx-auto hidden text-mist-600 lg:block" />
                <div>
                  <p className="mb-2 text-center font-mono text-[9px] uppercase tracking-[0.16em] text-mist-600">Latent hazards</p>
                  <div className="space-y-2">
                    {latentNodes.map((n) => (
                      <div key={n.id} className="rounded-xl border border-ember-500/30 bg-ember-500/[0.08] px-3 py-2.5 text-center">
                        <p className="num font-mono text-[11px] font-bold text-ember-300">{n.id}</p>
                        <p className="mt-0.5 text-[11.5px] font-semibold text-mist-100">{n.label}</p>
                      </div>
                    ))}
                  </div>
                </div>
                <ChevronRight size={18} className="mx-auto hidden text-mist-600 lg:block" />
                <div>
                  <p className="mb-2 text-center font-mono text-[9px] uppercase tracking-[0.16em] text-mist-600">Decision outputs</p>
                  <div className="space-y-2">
                    {[
                      { label: "Risk score", value: topRisk ? `${fmtNum(topRisk.risk_score, 1)}/100` : "—" },
                      { label: "Top ward", value: topRisk?.name || "—" },
                      { label: "Evac posture", value: `${state.kpis.severe_zones} severe ward(s)` },
                    ].map((o) => (
                      <div key={o.label} className="rounded-xl border border-ok-400/25 bg-ok-400/[0.06] px-3 py-2.5 text-center">
                        <p className="font-mono text-[9px] uppercase tracking-wider text-ok-300">{o.label}</p>
                        <p className="num mt-0.5 truncate text-[12.5px] font-semibold text-mist-100">{o.value}</p>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              <div className="mt-4 flex flex-wrap justify-center gap-1.5 border-t border-white/[0.055] pt-3.5">
                {(bn.edges || []).map((e) => (
                  <span key={`${e.source}-${e.target}`} className="rounded-md border border-white/[0.08] bg-white/[0.03] px-2 py-1 font-mono text-[10px] text-mist-300">
                    {nodesById[e.source]?.id || e.source} <span className="text-ember-400">→</span> {nodesById[e.target]?.id || e.target}
                    <span className="ml-1.5 text-mist-600">{e.mechanism}</span>
                  </span>
                ))}
              </div>
            </div>

            {/* CPT table */}
            <div>
              <p className="label mb-2">Conditional probability tables · noisy-OR parameters</p>
              <div className="overflow-hidden rounded-xl border border-white/[0.06]">
                <table className="w-full text-left text-[12px]">
                  <thead className="bg-white/[0.035] font-mono text-[9px] uppercase tracking-wider text-mist-500">
                    <tr>
                      <th className="px-3 py-2 font-medium">Node</th>
                      <th className="px-2 py-2 font-medium">Parents &amp; weights</th>
                      <th className="px-2 py-2 text-right font-medium">Leak</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.045]">
                    {(bn.cpts || []).map((cpt) => (
                      <tr key={cpt.node}>
                        <td className="px-3 py-2.5">
                          <span className="font-mono text-[11px] font-bold text-ember-300">{cpt.node}</span>
                          <span className="ml-2 text-[11px] text-mist-400">{nodesById[cpt.node]?.label}</span>
                        </td>
                        <td className="px-2 py-2.5">
                          <div className="flex flex-wrap gap-1.5">
                            {(cpt.weights || []).map((w) => (
                              <span key={w.parent} className="rounded border border-white/[0.07] bg-white/[0.03] px-1.5 py-0.5 font-mono text-[10px] text-mist-300">
                                {w.parent} <span className="text-ember-300">w={fmtNum(w.weight, 2)}</span>
                              </span>
                            ))}
                          </div>
                        </td>
                        <td className="num px-2 py-2.5 text-right font-mono text-[11px] text-mist-200">{fmtNum(cpt.leak, 3)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="mt-2 font-mono text-[9px] uppercase tracking-wider text-mist-600">
                P(node=1 | parents) = 1 − (1 − leak) · Π (1 − wᵢ · parentᵢ) · exact inference over 2⁷ states
              </p>
            </div>
          </div>
        </Panel>

        <div className="space-y-4 xl:col-span-5">
          <Panel>
            <PanelHeader
              title="Forward-chaining rule engine"
              subtitle={`${kn.rule_count} SOP production rules · ${kn.active_inferences} inferences derived from live facts`}
              icon={BookOpen}
              action={
                <Link to="/agents" className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11.5px] font-medium text-ember-300 hover:bg-ember-500/10">
                  Agent trace <ChevronRight size={13} />
                </Link>
              }
            />
            <div className="px-5 pb-5">
              <div className="mb-4">
                <p className="label mb-2">Active inferences by category</p>
                <div className="space-y-2">
                  {(kn.by_category || []).map((c) => {
                    const max = Math.max(1, ...(kn.by_category || []).map((x) => x.count));
                    return (
                      <div key={c.category} className="flex items-center gap-3">
                        <span className="w-[124px] shrink-0 truncate text-[11.5px] font-medium text-mist-300">{titleCase(c.category)}</span>
                        <div className="h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-white/[0.06]">
                          <div className="h-full rounded-full bg-gradient-to-r from-violet-400 to-ember-400" style={{ width: `${(c.count / max) * 100}%` }} />
                        </div>
                        <span className="num w-5 shrink-0 text-right font-mono text-[11px] text-mist-200">{c.count}</span>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div>
                <p className="label mb-2">Highest-confidence conclusions</p>
                <div className="space-y-1.5">
                  {(kn.top_inferences || []).map((inf, i) => (
                    <div key={`${inf.rule_id}-${i}`} className="rounded-lg border border-white/[0.055] bg-white/[0.02] px-3 py-2.5">
                      <div className="flex items-center gap-2">
                        <span className="rounded bg-white/[0.06] px-1.5 py-0.5 font-mono text-[9px] font-semibold text-violet-200">{inf.rule_id}</span>
                        <span className="truncate text-[12px] font-semibold text-mist-100">{inf.name}</span>
                        <span className={cx("ml-auto shrink-0 rounded border px-1.5 py-0.5 font-mono text-[8.5px] uppercase tracking-wider", SEVERITY_TONE[inf.severity] || SEVERITY_TONE.low)}>
                          {inf.severity}
                        </span>
                      </div>
                      <p className="mt-1 text-[11.5px] leading-snug text-mist-300">{inf.conclusion}</p>
                      <p className="mt-1 font-mono text-[9.5px] uppercase tracking-wider text-mist-600">confidence {Math.round((inf.confidence || 0) * 100)}%</p>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </Panel>

          <Panel>
            <PanelHeader title="Retrieval-augmented SOP memory" subtitle="Local BM25 index grounding copilot answers and briefs in standard operating procedures" icon={Database} />
            <div className="grid grid-cols-3 gap-2 px-5 pb-3">
              <div className="rounded-lg border border-white/[0.06] bg-white/[0.02] px-3 py-2.5 text-center">
                <p className="num text-[17px] font-medium text-mist-50">{corpus.documents}</p>
                <p className="mt-0.5 font-mono text-[8.5px] uppercase tracking-wider text-mist-500">Documents</p>
              </div>
              <div className="rounded-lg border border-white/[0.06] bg-white/[0.02] px-3 py-2.5 text-center">
                <p className="num text-[17px] font-medium text-mist-50">{fmtInt(corpus.terms)}</p>
                <p className="mt-0.5 font-mono text-[8.5px] uppercase tracking-wider text-mist-500">Index terms</p>
              </div>
              <div className="rounded-lg border border-white/[0.06] bg-white/[0.02] px-3 py-2.5 text-center">
                <p className="num text-[17px] font-medium text-mist-50">{kn.graph?.fact_count ?? 0}</p>
                <p className="mt-0.5 font-mono text-[8.5px] uppercase tracking-wider text-mist-500">KG facts</p>
              </div>
            </div>
            <div className="flex flex-wrap gap-1.5 px-5 pb-5">
              {(corpus.categories || []).map((c) => (
                <span key={c} className="chip text-[10.5px]">
                  <CheckCircle2 size={11} className="text-ok-300" /> {c}
                </span>
              ))}
              <button
                type="button"
                onClick={() => openCopilot("What does the SOP say about evacuation triggers?")}
                className="chip ml-auto border-ember-500/30 text-[10.5px] text-ember-200 hover:border-ember-500/60"
              >
                <Sparkles size={11} /> Query the SOPs
              </button>
            </div>
          </Panel>
        </div>
      </div>

      {/* ----------------------------------------------- Zone risk leaderboard */}
      <Panel>
        <PanelHeader
          title="Ward risk ranking — full attribution"
          subtitle="Composite score, model probabilities, confidence and leading Shapley contributions per ward"
          icon={Building2}
          action={
            <Link to="/map" className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11.5px] font-medium text-ember-300 hover:bg-ember-500/10">
              Open live map <ArrowUpRight size={13} />
            </Link>
          }
        />
        <div className="overflow-x-auto px-2 pb-2 sm:px-4">
          <table className="w-full min-w-[980px] text-left text-[12px]">
            <thead className="font-mono text-[9px] uppercase tracking-wider text-mist-500">
              <tr>
                <th className="px-3 py-2 font-medium">#</th>
                <th className="px-3 py-2 font-medium">Ward</th>
                <th className="px-3 py-2 font-medium">Composite risk</th>
                <th className="px-3 py-2 text-right font-medium">BN P(H)</th>
                <th className="px-3 py-2 text-right font-medium">Flood ML</th>
                <th className="px-3 py-2 text-right font-medium">Confidence</th>
                <th className="px-3 py-2 font-medium">Top drivers</th>
                <th className="px-3 py-2 font-medium">Leading Shapley factor</th>
                <th className="px-3 py-2 text-right font-medium">Population</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.045]">
              {(an.zone_ranking || []).map((z, i) => {
                const meta = RISK_META[z.risk_level] || RISK_META.moderate;
                const topFactor = [...(z.factor_contributions || [])].sort((a, b) => b.impact_points - a.impact_points)[0];
                return (
                  <tr key={z.id} className="group transition-colors hover:bg-white/[0.02]">
                    <td className="px-3 py-2.5 font-mono text-[10.5px] text-mist-600">{String(i + 1).padStart(2, "0")}</td>
                    <td className="px-3 py-2.5">
                      <Link to={`/map?zone=${z.id}`} className="font-semibold text-mist-100 group-hover:text-ember-200">
                        {z.name}
                      </Link>
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="flex items-center gap-2.5">
                        <span className="num w-9 font-mono text-[12px] font-semibold" style={{ color: meta.hex }}>{fmtNum(z.risk_score, 1)}</span>
                        <div className="h-1.5 w-24 overflow-hidden rounded-full bg-white/[0.06]">
                          <div className="h-full rounded-full" style={{ width: `${z.risk_score}%`, background: meta.hex }} />
                        </div>
                        <RiskPill level={z.risk_level} label={z.risk_label} className="!px-1.5 !py-0 text-[10px]" />
                      </div>
                    </td>
                    <td className="num px-3 py-2.5 text-right font-mono text-[11.5px] text-mist-200">{Math.round(z.bn_prob * 100)}%</td>
                    <td className="num px-3 py-2.5 text-right font-mono text-[11.5px] text-mist-200">{Math.round(z.ml_flood_prob * 100)}%</td>
                    <td className="px-3 py-2.5 text-right">
                      <span className="num font-mono text-[11.5px] text-mist-200">{Math.round(z.confidence * 100)}%</span>
                    </td>
                    <td className="max-w-[240px] px-3 py-2.5">
                      <div className="flex flex-wrap gap-1">
                        {(z.drivers || []).slice(0, 3).map((d) => (
                          <span key={d} className="chip !px-2 !py-0.5 text-[10px]">{d}</span>
                        ))}
                      </div>
                    </td>
                    <td className="max-w-[260px] px-3 py-2.5">
                      {topFactor ? (
                        <>
                          <p className="text-[11.5px] font-medium text-mist-200">
                            {topFactor.label} <span className="num font-mono text-ember-300">+{fmtNum(topFactor.impact_points, 1)}</span>
                          </p>
                          <p className="mt-0.5 truncate text-[10.5px] text-mist-500" title={topFactor.evidence}>{topFactor.evidence}</p>
                        </>
                      ) : (
                        <span className="text-mist-600">—</span>
                      )}
                    </td>
                    <td className="num px-3 py-2.5 text-right font-mono text-[11.5px] text-mist-300">{fmtCompact(z.population)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Panel>

      {/* ---------------------------- Readiness + shelter + incident composition */}
      <div className="grid gap-4 xl:grid-cols-12">
        <Panel className="xl:col-span-7">
          <PanelHeader
            title="Capability readiness by fleet"
            subtitle="Total units, status distribution and mean readiness across each capability type"
            icon={Boxes}
            action={
              <Link to="/resources" className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11.5px] font-medium text-ember-300 hover:bg-ember-500/10">
                Resource planner <ChevronRight size={13} />
              </Link>
            }
          />
          <div className="space-y-3 px-5 pb-5">
            {(an.resource_readiness || []).map((r) => {
              const total = Math.max(1, r.total);
              return (
                <div key={r.type} className="rounded-xl border border-white/[0.055] bg-white/[0.02] px-3.5 py-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[12.5px] font-semibold text-mist-100">{r.label}</span>
                    <span className="flex items-center gap-3 font-mono text-[10px] text-mist-500">
                      <span className="text-ok-300">{r.available} avail</span>
                      <span className="text-ember-300">{r.deployed} deployed</span>
                      <span>{r.maintenance} maint</span>
                    </span>
                  </div>
                  <div className="mt-2 flex h-2 w-full overflow-hidden rounded-full bg-white/[0.06]">
                    <div className="h-full bg-ok-400" style={{ width: `${(r.available / total) * 100}%` }} title={`${r.available} available`} />
                    <div className="h-full bg-ember-400" style={{ width: `${(r.deployed / total) * 100}%` }} title={`${r.deployed} deployed`} />
                    <div className="h-full bg-mist-500/60" style={{ width: `${(r.maintenance / total) * 100}%` }} title={`${r.maintenance} maintenance`} />
                  </div>
                  <div className="mt-1.5 flex items-center justify-between font-mono text-[9.5px] uppercase tracking-wider text-mist-600">
                    <span>{r.total} unit(s) · {Math.round(r.available_pct)}% available</span>
                    <span>Mean readiness {Math.round(r.avg_readiness * 100)}%</span>
                  </div>
                </div>
              );
            })}
          </div>
        </Panel>

        <div className="space-y-4 xl:col-span-5">
          <Panel>
            <PanelHeader
              title="Shelter capacity utilisation"
              subtitle={`${fmtInt(state.kpis.shelter_available)} beds free of ${fmtInt(state.kpis.shelter_capacity)} total · ${state.kpis.shelters_open} open shelters`}
              icon={Users}
              action={
                <Link to="/evacuation" className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11.5px] font-medium text-ember-300 hover:bg-ember-500/10">
                  Evacuation <ChevronRight size={13} />
                </Link>
              }
            />
            <div className="space-y-2.5 px-5 pb-5">
              {[...(an.shelter_utilization || [])]
                .sort((a, b) => b.occupancy_pct - a.occupancy_pct)
                .map((s) => {
                  const tone = s.occupancy_pct >= 85 ? CHART.red : s.occupancy_pct >= 65 ? CHART.ember : CHART.violet;
                  return (
                    <div key={s.id}>
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="truncate text-[12px] font-medium text-mist-200">{s.name}</span>
                        <span className="num shrink-0 font-mono text-[10.5px] text-mist-400">
                          {fmtInt(s.occupancy)} / {fmtInt(s.capacity)} <span className="text-mist-600">·</span> {Math.round(s.occupancy_pct)}%
                        </span>
                      </div>
                      <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-white/[0.06]">
                        <div className="h-full rounded-full" style={{ width: `${Math.min(100, s.occupancy_pct)}%`, background: tone }} />
                      </div>
                    </div>
                  );
                })}
            </div>
          </Panel>

          <Panel>
            <PanelHeader
              title="Incident composition"
              subtitle={`${totalIncidents} incident(s) by triage tier and hazard type`}
              icon={TriangleAlert}
            />
            <div className="grid gap-4 px-5 pb-5 sm:grid-cols-2">
              <div>
                <p className="label mb-1.5">By priority tier</p>
                <MiniBarChart data={tierData} height={142} />
              </div>
              <div>
                <p className="label mb-1.5">By hazard</p>
                <MiniBarChart data={hazardData} height={142} />
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-1.5 border-t border-white/[0.055] px-5 py-3">
              <span className="label mr-1">Ensemble</span>
              <span className="chip text-[10.5px]">BN weight {(ensemble.flood_bn_weight ?? 0).toFixed(2)}</span>
              <span className="chip text-[10.5px]">ML weight {(ensemble.flood_ml_weight ?? 0).toFixed(2)}</span>
              <span className="chip text-[10.5px]">Fuzzy Mamdani triage</span>
              <span className="chip text-[10.5px]">Hungarian allocation</span>
            </div>
          </Panel>
        </div>
      </div>

      <p className="flex flex-wrap items-center gap-x-2 gap-y-1 px-1 pb-2 font-mono text-[9.5px] uppercase tracking-[0.14em] text-mist-600">
        <Info size={11} /> Model outputs are decision support only — every dispatch requires explicit human approval in the Resource Planner.
      </p>
    </div>
  );
}
