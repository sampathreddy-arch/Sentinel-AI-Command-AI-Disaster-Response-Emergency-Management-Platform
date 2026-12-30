"""LangGraph multi-agent decision-support workflow.

Graph topology (compiled with ``langgraph.graph.StateGraph``):

    START → perception → risk_analyst → knowledge_reasoner
                                              │
                          escalation required? ├─ yes → resource_planner → evacuation_router → commander → END
                                              └─ no  → monitoring_brief → END

Every node records an inspectable trace step (summary, confidence, latency and
structured evidence).  The commander node uses an LLM for narrative synthesis
when configured, and otherwise composes a deterministic, fully grounded brief.
"""
from __future__ import annotations

import json
import operator
import time
import uuid
from datetime import datetime, timezone
from typing import Annotated, Any, TypedDict

from langgraph.graph import END, START, StateGraph

from ..seed import HAZARDS
from .allocation import optimize_allocation
from .knowledge import derive_inferences
from .llm import get_llm
from .routing import plan_evacuation

AGENT_TOPOLOGY: dict[str, Any] = {
    "framework": "LangGraph StateGraph",
    "nodes": [
        {
            "id": "perception", "name": "Perception Agent", "step": 1, "phase": "Sense",
            "description": "Fuses ward telemetry, incident reports, shelter census and resource status into a shared operational picture.",
            "tools": ["Sensor fusion", "Incident ingestion", "Shelter census"], "mode": "Signal aggregation",
        },
        {
            "id": "risk_analyst", "name": "Risk Analyst", "step": 2, "phase": "Understand",
            "description": "Scores every ward with exact Bayesian inference in HazardImpactNet, a flood ML ensemble member and Shapley attribution.",
            "tools": ["HazardImpactNet", "FloodRisk-ML", "Shapley values"], "mode": "Bayesian + ML ensemble",
        },
        {
            "id": "knowledge_reasoner", "name": "Knowledge Reasoner", "step": 3, "phase": "Reason",
            "description": "Forward-chains SOP production rules over live facts to derive obligations, risks and escalation gates.",
            "tools": ["Forward chainer", "15-rule SOP base"], "mode": "Symbolic reasoning",
        },
        {
            "id": "resource_planner", "name": "Tactical Planner", "step": 4, "phase": "Decide",
            "description": "Solves optimal capability-slot assignment under unit availability, readiness constraints and hazard-aware ETAs.",
            "tools": ["Hungarian matcher", "Hazard-aware A* ETAs"], "mode": "Combinatorial optimisation",
        },
        {
            "id": "evacuation_router", "name": "Evacuation Router", "step": 5, "phase": "Plan",
            "description": "Finds safe shelter routes with hazard-aware A*, benchmarks them against a time-only Dijkstra baseline and scores suitability.",
            "tools": ["Hazard-aware A*", "Dijkstra baseline", "Shelter suitability"], "mode": "Heuristic search",
        },
        {
            "id": "commander", "name": "Commander", "step": 6, "phase": "Act",
            "description": "Synthesises the decision brief, priority actions and evacuation notice from every upstream agent output.",
            "tools": ["Brief synthesis", "LLM narrative (optional)"], "mode": "LangChain LCEL + grounded fallback",
        },
        {
            "id": "monitoring_brief", "name": "Monitoring Brief", "step": 4, "phase": "Monitor",
            "description": "Alternate low-acuity path: issues a concise monitoring brief when no severe escalation condition is triggered.",
            "tools": ["Escalation gate"], "mode": "Rule-based", "alternate": True,
        },
    ],
    "edges": [
        {"source": "perception", "target": "risk_analyst", "label": "shared picture"},
        {"source": "risk_analyst", "target": "knowledge_reasoner", "label": "risk + attribution"},
        {"source": "knowledge_reasoner", "target": "resource_planner", "label": "escalation required"},
        {"source": "resource_planner", "target": "evacuation_router", "label": "allocated demand"},
        {"source": "evacuation_router", "target": "commander", "label": "routes + plans"},
        {"source": "knowledge_reasoner", "target": "monitoring_brief", "label": "no escalation", "conditional": True},
    ],
    "conditional": {
        "router": "route_after_knowledge",
        "source": "knowledge_reasoner",
        "condition": "severe zone risk OR any P1 incident OR red scenario alert",
        "true_path": "resource_planner",
        "false_path": "monitoring_brief",
    },
}


class AgentState(TypedDict, total=False):
    run_id: str
    started_at: str
    scenario: dict[str, Any]
    zones: list[dict[str, Any]]
    incidents: list[dict[str, Any]]
    resources: list[dict[str, Any]]
    shelters: list[dict[str, Any]]
    hospitals: list[dict[str, Any]]
    edges: list[dict[str, Any]]
    allocation: dict[str, Any] | None
    use_llm: bool
    trace: Annotated[list[dict[str, Any]], operator.add]
    perception: dict[str, Any]
    top_risks: list[dict[str, Any]]
    risk_snapshot: dict[str, Any]
    inferences: list[dict[str, Any]]
    escalation_needed: bool
    allocation_summary: dict[str, Any]
    evacuation_plan: dict[str, Any]
    brief: dict[str, Any]


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _step(agent: str, role: str, summary: str, confidence: float, details: dict[str, Any],
          started_perf: float, started_at: str, extra: dict[str, Any] | None = None) -> dict[str, Any]:
    step = {
        "id": f"step-{uuid.uuid4().hex[:8]}",
        "agent": agent,
        "name": role,
        "role": role,
        "status": "complete",
        "started_at": started_at,
        "duration_ms": max(1, int((time.perf_counter() - started_perf) * 1000)),
        "summary": summary,
        "confidence": round(max(0.0, min(0.99, float(confidence))), 2),
        "details": details,
    }
    if extra:
        step.update(extra)
    return step


def _zone_map(state: AgentState) -> dict[str, dict[str, Any]]:
    return {z["id"]: z for z in state["zones"]}


# ---------------------------------------------------------------------------
# Nodes
# ---------------------------------------------------------------------------
def perception_node(state: AgentState) -> dict[str, Any]:
    t0, at = time.perf_counter(), _now_iso()
    scenario = state["scenario"]
    zones = state["zones"]
    incidents = state["incidents"]
    resources = state["resources"]
    active = [i for i in incidents if i["status"] != "resolved"]
    open_count = sum(1 for i in incidents if i["status"] == "open")
    in_progress = sum(1 for i in incidents if i["status"] == "in_progress")
    severe = [z for z in zones if z["risk_level"] == "severe"]
    high = [z for z in zones if z["risk_level"] == "high"]
    available = sum(1 for r in resources if r["status"] == "available")
    deployed = sum(1 for r in resources if r["status"] == "deployed")
    maintenance = sum(1 for r in resources if r["status"] == "maintenance")

    hottest_rain = max(zones, key=lambda z: float(z["rainfall_mm"]))
    hottest_wind = max(zones, key=lambda z: float(z["wind_kph"]))
    hazard = scenario.get("hazard", "flood")
    signals = [
        {"icon": "activity", "label": "Hazard posture", "value": f"{HAZARDS.get(hazard, {}).get('label', hazard)} · {scenario.get('severity', 'red').upper()} alert"},
        {"icon": "cloud-rain", "label": "Peak rainfall", "value": f"{hottest_rain['name']} {float(hottest_rain['rainfall_mm']):.0f} mm/h"},
        {"icon": "wind", "label": "Peak wind", "value": f"{hottest_wind['name']} {float(hottest_wind['wind_kph']):.0f} km/h"},
        {"icon": "alert-triangle", "label": "Active incidents", "value": f"{len(active)} active · {open_count} unassigned · {in_progress} in progress"},
        {"icon": "shield", "label": "Unit posture", "value": f"{available} available · {deployed} deployed · {maintenance} maintenance"},
        {"icon": "home", "label": "Shelter network", "value": f"{len(state['shelters'])} open · {sum(s['available'] for s in state['shelters']):,} spaces free"},
    ]
    summary = (
        f"Fused telemetry from {len(zones)} wards, {len(active)} active incidents, {len(state['shelters'])} shelters and "
        f"{len(resources)} field units. {len(severe)} wards are severe and {len(high)} high-risk under the "
        f"{HAZARDS.get(hazard, {}).get('short', hazard).lower()} scenario."
    )
    perception = {
        "active_incidents": len(active), "open_incidents": open_count, "in_progress_incidents": in_progress,
        "signals": signals, "summary": summary,
    }
    return {
        "perception": perception,
        "trace": [_step("perception", "Perception Agent", summary, 0.96,
                        {"signals": signals, "scenario": scenario.get("name"), "data_freshness": "live"},
                        t0, at)],
    }


def risk_analyst_node(state: AgentState) -> dict[str, Any]:
    t0, at = time.perf_counter(), _now_iso()
    zones = state["zones"]
    scenario = state["scenario"]
    hazard = scenario.get("hazard", "flood")
    ordered = sorted(zones, key=lambda z: z["risk_score"], reverse=True)
    top = []
    for zone in ordered[:6]:
        factors = sorted(zone.get("factor_contributions", []), key=lambda f: f.get("impact_points", 0), reverse=True)
        top.append({
            "id": zone["id"], "name": zone["name"], "risk_score": zone["risk_score"],
            "risk_level": zone["risk_level"], "risk_label": zone.get("risk_label", zone["risk_level"].title()),
            "risk_prob": zone.get("risk_prob", zone["risk_score"] / 100.0),
            "confidence": zone.get("confidence", 0.8), "drivers": zone.get("drivers", []),
            "evacuation_recommended": zone.get("evacuation_recommended", False),
            "population": zone["population"],
            "top_factors": [
                {"label": f["label"], "impact_points": f["impact_points"], "evidence": f["evidence"]}
                for f in factors[:3]
            ],
            "bn_prob": zone.get("bn_prob", 0.0), "ml_flood_prob": zone.get("ml_flood_prob", 0.0),
            "hazard_prob": zone.get("hazard_prob", 0.0), "casualty_prob": zone.get("casualty_prob", 0.0),
            "infra_prob": zone.get("infra_prob", 0.0),
        })
    severe = [z for z in ordered if z["risk_level"] == "severe"]
    high = [z for z in ordered if z["risk_level"] == "high"]
    moderate = [z for z in ordered if z["risk_level"] == "moderate"]
    low = [z for z in ordered if z["risk_level"] == "low"]
    total_pop = sum(z["population"] for z in zones)
    weighted = sum(z["risk_prob"] * z["population"] for z in zones) / total_pop if total_pop else 0.0
    exposed_pop = sum(z["population"] for z in severe + high)
    top_zone = ordered[0]
    risk_snapshot = {
        "hazard": hazard,
        "mean_risk": round(weighted * 100.0, 1),
        "population_weighted_risk": round(weighted * 100.0, 1),
        "severe_count": len(severe), "high_count": len(high), "moderate_count": len(moderate), "low_count": len(low),
        "exposed_population": exposed_pop,
        "max_zone": {"id": top_zone["id"], "name": top_zone["name"], "risk_score": top_zone["risk_score"],
                     "risk_level": top_zone["risk_level"]},
        "distribution": {"severe": len(severe), "high": len(high), "moderate": len(moderate), "low": len(low)},
    }
    if top_zone.get("factor_contributions"):
        leading = sorted(top_zone["factor_contributions"], key=lambda f: f["impact_points"], reverse=True)[:2]
        leading_text = " and ".join(f"{f['label'].lower()} ({f['impact_points']:+.0f} pts)" for f in leading)
    else:
        leading = []
        leading_text = "combined hazard evidence"
    summary = (
        f"{len(severe)} wards at severe risk and {len(high)} at high risk. {top_zone['name']} is highest at "
        f"{top_zone['risk_score']:.0f}/100, led by {leading_text}. {exposed_pop / 1_000_000:.1f}M residents live in high or severe wards."
    )
    avg_conf = sum(z.get("confidence", 0.8) for z in zones) / max(1, len(zones))
    details = {
        "top_risks": top,
        "risk_snapshot": risk_snapshot,
        "leading_zone_factors": leading,
        "model_stack": [
            "HazardImpactNet — exact Bayesian inference with soft evidence",
            "FloodRisk-ML — logistic regression ensemble member (flood hazard only)",
            "Shapley values — exact attribution of composite risk",
        ],
        "component_means": {
            "trigger_prob": round(sum(z.get("trigger_prob", 0.0) for z in zones) / len(zones), 3),
            "hazard_prob": round(sum(z.get("hazard_prob", 0.0) for z in zones) / len(zones), 3),
            "ml_flood_prob": round(sum(z.get("ml_flood_prob", 0.0) for z in zones) / len(zones), 3),
        },
    }
    return {
        "top_risks": top,
        "risk_snapshot": risk_snapshot,
        "trace": [_step("risk_analyst", "Risk Analyst", summary, avg_conf,
                        details, t0, at)],
    }


def knowledge_reasoner_node(state: AgentState) -> dict[str, Any]:
    t0, at = time.perf_counter(), _now_iso()
    inferences = derive_inferences(state)
    active_inc = [i for i in state["incidents"] if i["status"] != "resolved"]
    severe_zones = [z for z in state["zones"] if z["risk_level"] == "severe"]
    p1 = [i for i in active_inc if i.get("priority_tier") == "P1"]
    scenario = state["scenario"]
    escalation = bool(severe_zones or p1 or scenario.get("severity") == "red")
    critical = [inf for inf in inferences if inf["severity"] == "critical"]
    high = [inf for inf in inferences if inf["severity"] == "high"]
    top = inferences[:4]
    top_text = "; ".join(f"{inf['rule_id']} {inf['conclusion']}" for inf in top[:2])
    summary = (
        f"{len(inferences)} SOP rules fired ({len(critical)} critical, {len(high)} high). "
        f"Key deductions: {top_text}. Escalation gate = {'OPEN → tactical planning' if escalation else 'closed → monitoring only'}."
    )
    details = {
        "inferences": inferences,
        "categories": sorted({inf["category"] for inf in inferences}),
        "escalation_needed": escalation,
        "gate_evidence": {
            "severe_zones": len(severe_zones), "p1_incidents": len(p1), "scenario_level": scenario.get("severity"),
        },
        "rule_engine": "Forward chaining over 15 production rules",
    }
    return {
        "inferences": inferences,
        "escalation_needed": escalation,
        "trace": [_step("knowledge_reasoner", "Knowledge Reasoner", summary, 0.9, details, t0, at)],
    }


def route_after_knowledge(state: AgentState) -> str:
    return "resource_planner" if state.get("escalation_needed") else "monitoring_brief"


def _priority_queue(state: AgentState) -> list[dict[str, Any]]:
    active = [i for i in state["incidents"] if i["status"] != "resolved"]
    tier_rank = {"P1": 4, "P2": 3, "P3": 2, "P4": 1}
    active.sort(
        key=lambda i: (tier_rank.get(i.get("priority_tier", "P3"), 0), i.get("priority_score", 0.0), i.get("reported_at", "")),
        reverse=True,
    )
    return [
        {"id": i["id"], "title": i["title"], "tier": i.get("priority_tier", "P3"),
         "priority_score": i.get("priority_score", 0.0), "status": i["status"], "zone_id": i["zone_id"],
         "people_affected": i.get("people_affected", 0), "trapped": i.get("trapped", 0)}
        for i in active
    ]


def resource_planner_node(state: AgentState) -> dict[str, Any]:
    t0, at = time.perf_counter(), _now_iso()
    allocation = state.get("allocation")
    if not allocation or allocation.get("status") != "recommended":
        allocation = optimize_allocation(dict(state))
    summary_data = allocation.get("summary", {})
    assignments = allocation.get("assignments", [])
    gaps = allocation.get("gaps", [])
    top_by_incident = {}
    for a in assignments:
        top_by_incident.setdefault(a["incident_id"], []).append(a)
    highlights = []
    for inc in allocation.get("by_incident", [])[:4]:
        units = ", ".join(a["resource_name"] for a in inc.get("assignments", [])[:4])
        highlights.append({
            "incident_id": inc["incident_id"], "title": inc["incident_title"], "tier": inc["incident_tier"],
            "coverage_pct": inc["coverage_pct"], "units": units or None, "missing_types": inc.get("missing_types", []),
        })
    gap_text = f"{len(gaps)} capability gap(s) remain" if gaps else "no capability gaps"
    summary = (
        f"Solved optimal matching for {summary_data.get('slots_total', 0)} capability slots using {summary_data.get('units_assigned', 0)} units. "
        f"Weighted coverage {summary_data.get('coverage_pct', 0):.0f}% · average ETA {summary_data.get('avg_eta_min', 0):.0f} min · {gap_text}."
    )
    details = {
        "summary": summary_data,
        "method": allocation.get("method"),
        "objective": allocation.get("objective"),
        "highlights": highlights,
        "assignments": assignments,
        "gaps": gaps,
        "constraints": allocation.get("constraints", []),
        "priority_queue": _priority_queue(state),
    }
    priority_queue = _priority_queue(state)
    return {
        "allocation": allocation,
        "allocation_summary": {"summary": summary_data, "assignments": assignments, "gaps": gaps, "by_incident": allocation.get("by_incident", [])},
        "trace": [_step("resource_planner", "Tactical Planner", summary, 0.93, details, t0, at)],
    }


def evacuation_router_node(state: AgentState) -> dict[str, Any]:
    t0, at = time.perf_counter(), _now_iso()
    zones = state["zones"]
    flagged = sorted([z for z in zones if z.get("evacuation_recommended")], key=lambda z: z["risk_score"], reverse=True)
    if not flagged:
        flagged = sorted(zones, key=lambda z: z["risk_score"], reverse=True)[:1]
    plans: list[dict[str, Any]] = []
    for zone in flagged[:3]:
        try:
            result = plan_evacuation(zones, state["shelters"], state["edges"], zone["id"])
        except ValueError:
            continue
        selected = result["selected"]
        rec = selected["recommended_route"]
        base = selected["baseline_route"]
        plans.append({
            "origin_id": zone["id"], "origin_name": zone["name"], "risk_score": zone["risk_score"],
            "shelter_id": selected["shelter"]["id"], "shelter_name": selected["shelter"]["name"],
            "eta_min": rec["total_time_min"], "distance_km": rec["total_distance_km"],
            "hazard_exposure": rec["hazard_exposure"],
            "baseline_eta_min": base.get("total_time_min") if base.get("found") else None,
            "baseline_exposure": base.get("hazard_exposure") if base.get("found") else None,
            "extra_time_min": selected["extra_time_min"],
            "hazard_exposure_reduction_pct": selected["hazard_exposure_reduction_pct"],
            "same_as_baseline": selected["same_as_baseline"],
            "tradeoff_note": selected["tradeoff_note"], "suitability": selected["suitability"],
            "path_names": rec.get("path_names", []), "steps": selected["steps"],
            "shelter_occupancy_pct": selected["shelter"]["occupancy_pct"],
            "alternatives": [
                {"shelter_name": alt["shelter"]["name"], "eta_min": alt["recommended_route"]["total_time_min"],
                 "suitability": alt["suitability"]}
                for alt in result["alternatives"][:2]
            ],
        })
    if plans:
        lead = plans[0]
        summary = (
            f"Planned hazard-aware evacuation for {len(plans)} ward(s). Lead route: {lead['origin_name']} → {lead['shelter_name']} "
            f"in {lead['eta_min']:.0f} min ({lead['distance_km']:.1f} km, hazard exposure {lead['hazard_exposure'] * 100:.0f}%). "
            f"{lead['tradeoff_note']}"
        )
    else:
        summary = "No evacuation route could be constructed from the flagged wards."
    details = {
        "plans": plans,
        "severity_rule": "Wards with composite risk ≥ 65 are flagged for evacuation planning",
        "notices": [
            f"{p['origin_name']} → {p['shelter_name']} ({p['eta_min']:.0f} min). {p['tradeoff_note']}" for p in plans
        ],
    }
    return {
        "evacuation_plan": {
            "count": len(plans), "plans": plans,
            "notice": " ".join(
                f"{p['origin_name']} → {p['shelter_name']} ({p['eta_min']:.0f} min via {p['path_names'][1] if len(p['path_names']) > 2 else 'direct access'})."
                for p in plans
            ) or "No preventive evacuation currently required.",
        },
        "trace": [_step("evacuation_router", "Evacuation Router", summary, 0.91, details, t0, at)],
    }


def _local_brief(state: AgentState) -> dict[str, Any]:
    scenario = state["scenario"]
    hazard = scenario.get("hazard", "flood")
    hazard_label = HAZARDS.get(hazard, {}).get("label", hazard).lower()
    snapshot = state.get("risk_snapshot") or {}
    top_risks = state.get("top_risks") or []
    inferences = state.get("inferences") or []
    allocation = state.get("allocation_summary") or {}
    alloc_summary = allocation.get("summary") or {}
    evac = state.get("evacuation_plan") or {"plans": [], "count": 0, "notice": "No preventive evacuation currently required."}
    incidents = [i for i in state["incidents"] if i["status"] != "resolved"]
    zone_names = {z["id"]: z["name"] for z in state["zones"]}
    top_zone = top_risks[0] if top_risks else None
    p1 = [i for i in incidents if i.get("priority_tier") == "P1"]
    top_incident = sorted(incidents, key=lambda i: (i.get("priority_tier") == "P1", i.get("priority_score", 0.0)), reverse=True)[0] if incidents else None
    severe_names = [z["name"] for z in state["zones"] if z["risk_level"] == "severe"]
    high_names = [z["name"] for z in state["zones"] if z["risk_level"] == "high"]
    exposed = int(snapshot.get("exposed_population", 0))
    severe_n = int(snapshot.get("severe_count", 0))
    high_n = int(snapshot.get("high_count", 0))
    severe_txt = f"{severe_n} {'ward' if severe_n == 1 else 'wards'} {'is' if severe_n == 1 else 'are'} at severe composite risk"
    high_txt = f"{high_n} {'is' if high_n == 1 else 'are'} at high risk"
    alert_level = scenario.get("alert_level", "red")
    article = "An" if alert_level.lower()[0] in "aeiou" else "A"

    findings: list[str] = []
    if top_zone:
        driver_text = ", ".join(d["label"].lower() for d in top_zone.get("top_factors", [])[:2])
        findings.append(
            f"{severe_txt[0].upper() + severe_txt[1:]} ({', '.join(severe_names[:4]) or 'none'}) and "
            f"{high_n} {'ward' if high_n == 1 else 'wards'} at high risk. {top_zone['name']} is highest at {top_zone['risk_score']:.0f}/100, driven by {driver_text}."
        )
    findings.append(
        f"{exposed / 1_000_000:.1f}M residents live in high or severe risk wards; {severe_txt} and "
        f"{'meets' if severe_n == 1 else 'meet'} the preventive evacuation threshold."
        if exposed else "No residents currently sit in high or severe risk wards."
    )
    if top_incident:
        trapped_txt = f" with {top_incident.get('trapped')} trapped" if top_incident.get("trapped") else ""
        findings.append(
            f"{len(p1)} P1 critical incident(s) active. Lead incident {top_incident['id']} — {top_incident['title']}{trapped_txt} "
            f"({top_incident.get('zone_id', '').replace('_', ' ').title() if top_incident.get('zone_id') else ''}); fuzzy urgency {top_incident.get('priority_score', 0):.0f}/100."
        )
    if allocation:
        gaps = allocation.get("gaps", [])
        gap_txt = "Unmet: " + "; ".join(
            f"{g['incident_id']} needs {', '.join(m['label'] for m in g['missing_types'])}" for g in gaps[:2]
        ) if gaps else "No capability gaps remain."
        findings.append(
            f"Optimal dispatch uses {alloc_summary.get('units_assigned', 0)} units for {alloc_summary.get('slots_filled', 0)}/"
            f"{alloc_summary.get('slots_total', 0)} slots — {alloc_summary.get('coverage_pct', 0):.0f}% priority-weighted coverage, "
            f"average hazard-aware ETA {alloc_summary.get('avg_eta_min', 0):.0f} min. {gap_txt}"
        )
    if evac.get("plans"):
        shelter_counts: dict[str, int] = {}
        for plan in evac["plans"]:
            shelter_counts[plan["shelter_name"]] = shelter_counts.get(plan["shelter_name"], 0) + 1
        shelter_txt = "; ".join(f"{name} ({count} ward{'s' if count > 1 else ''})" for name, count in shelter_counts.items())
        findings.append(
            f"Hazard-aware A* evacuation plans are ready for {', '.join(p['origin_name'] for p in evac['plans'])}. "
            f"Reception capacity is assigned to {shelter_txt}; pre-departure checks must confirm road closures."
        )
    infra_notes = [inf for inf in inferences if inf["category"] in ("infrastructure", "health", "shelter", "hazmat")]
    if infra_notes:
        top_note = infra_notes[0]
        findings.append(f"{top_note['rule_id']} — {top_note['conclusion']}. {top_note['action']}")

    actions: list[dict[str, Any]] = []
    if evac.get("plans"):
        lead = evac["plans"][0]
        actions.append({
            "priority": "P1", "timeframe": "Immediate", "owner": "Field Operations",
            "action": f"Initiate preventive evacuation of {lead['origin_name']} toward {lead['shelter_name']} via the hazard-aware route ({lead['eta_min']:.0f} min). {lead['tradeoff_note']}",
            "zone_id": lead["origin_id"], "rule_id": "R01",
        })
    if p1 and allocation:
        top_p1 = p1[0]
        units = allocation.get("assignments", [])
        inc_units = [a for a in units if a["incident_id"] == top_p1["id"]]
        if inc_units:
            unit_text = ", ".join(f"{a['resource_name']} (ETA {a['eta_min']:.0f} min)" for a in inc_units)
            actions.append({
                "priority": "P1", "timeframe": "Immediate", "owner": "Tactical Planner",
                "action": f"Dispatch rescue-first package to {top_p1['id']} ({top_p1['title']}): {unit_text}. Confirm arrival on scene and casualty count.",
                "incident_id": top_p1["id"], "rule_id": "R02",
            })
        else:
            actions.append({
                "priority": "P1", "timeframe": "Immediate", "owner": "Duty Commander",
                "action": f"No optimal capability slot covers {top_p1['id']}. Request mutual-aid rescue capability and re-task the nearest cross-trained team.",
                "incident_id": top_p1["id"], "rule_id": "R11",
            })
    for inf in inferences:
        if len(actions) >= 3:
            break
        if inf["rule_id"] in ("R02", "R01", "R11"):
            continue
        if any(inf["rule_id"] == a.get("rule_id") for a in actions):
            continue
        actions.append({
            "priority": "P2" if inf["severity"] in ("high", "critical") else "P3",
            "timeframe": "0–30 min" if inf["severity"] in ("high", "critical") else "30–90 min",
            "owner": {"health": "Health Cell", "shelter": "Shelter Cell", "hazmat": "Hazmat Cell",
                      "infrastructure": "Infrastructure Cell", "logistics": "Logistics Cell",
                      "anticipatory-action": "Ward Control Room"}.get(inf["category"], "Operations Cell"),
            "action": inf["action"], "rule_id": inf["rule_id"],
            "zone_id": inf["zone_ids"][0] if inf.get("zone_ids") else None,
        })
    if allocation and alloc_summary.get("units_assigned", 0) > 0:
        actions.append({
            "priority": "P2", "timeframe": "Next 15 min", "owner": "Duty Commander",
            "action": f"Review and approve the optimised dispatch of {alloc_summary.get('units_assigned', 0)} units, then re-optimise as each incident is resolved.",
            "rule_id": "PLAN",
        })
    if not actions:
        actions.append({
            "priority": "P4", "timeframe": "Next 2 h", "owner": "Operations Cell",
            "action": "Maintain monitoring posture, verify sensor feeds and keep shelters on standby. No escalation trigger is active.",
            "rule_id": "MONITOR",
        })
    actions = actions[:5]

    evac_notice = "Preventive evacuation is not currently triggered. Maintain monitoring and verify shelter readiness."
    if evac.get("plans"):
        parts = []
        for plan in evac["plans"]:
            parts.append(
                f"{plan['origin_name']} → {plan['shelter_name']} ({plan['eta_min']:.0f} min, hazard exposure {plan['hazard_exposure'] * 100:.0f}%)"
            )
        evac_notice = (
            f"Preventive evacuation is recommended for {', '.join(plan['origin_name'] for plan in evac['plans'])}. "
            f"Hazard-aware A* routes: {'; '.join(parts)}."
        )

    driver_names = ""
    if top_zone and top_zone.get("top_factors"):
        driver_names = " and ".join(f["label"].lower() for f in top_zone["top_factors"][:2])
    gap_count = len(allocation.get("gaps", [])) if allocation else 0
    if evac.get("plans") and allocation:
        assessment = (
            f"{article} {alert_level.upper()} {hazard_label} posture is active across the Mumbai Metropolitan Region. "
            f"{severe_txt} and {high_txt}; "
            f"{top_zone['name'] if top_zone else 'the leading ward'} ranks highest at {top_zone['risk_score'] if top_zone else 0:.0f}/100, "
            f"primarily because of {driver_names or 'combined hazard evidence'}. "
            f"Roughly {exposed / 1_000_000:.1f} million residents sit in high or severe risk wards. "
            f"{len(p1)} P1 incident(s) require rescue-first tasking; {top_incident['id'] if top_incident else 'no incident'} is the most urgent. "
            f"Hazard-aware evacuation routes have been generated for {', '.join(p['origin_name'] for p in evac['plans'])}. "
            f"The optimiser achieves {alloc_summary.get('coverage_pct', 0):.0f}% weighted capability coverage at an average {alloc_summary.get('avg_eta_min', 0):.0f}-minute ETA"
            f"{f', with {gap_count} unresolved capability gap(s)' if gap_count else ' with no capability gaps'}. "
            f"Immediate priority: approve dispatch, open reception shelters and begin phased evacuation of the highest-risk ward."
        )
    else:
        assessment = (
            f"{article} {alert_level.upper()} {hazard_label} watch is active. "
            f"No ward currently meets the severe escalation threshold (highest {top_zone['name'] if top_zone else 'n/a'} at "
            f"{top_zone['risk_score'] if top_zone else 0:.0f}/100). {len(incidents)} active incident(s) remain within routine capacity. "
            f"Maintain telemetry watch, verify resource readiness and re-run the agent workflow if any ward crosses the escalation gate."
        )

    overall_conf = 0.9
    return {
        "title": f"{scenario.get('name', 'Operational brief')} — Commander's Brief",
        "generated_at": _now_iso(),
        "executive_summary": assessment,
        "key_findings": findings[:6],
        "priority_actions": actions,
        "zones_to_watch": [{"id": z["id"], "name": z["name"], "risk_score": z["risk_score"],
                            "risk_level": z["risk_level"]} for z in top_risks[:4]],
        "resource_posture": (
            f"{alloc_summary.get('units_assigned', 0)} units recommended across {alloc_summary.get('open_incidents', 0)} open incidents; "
            f"{alloc_summary.get('coverage_pct', 0):.0f}% priority-weighted coverage; avg ETA {alloc_summary.get('avg_eta_min', 0):.0f} min."
            if allocation else "Tactical planning path not triggered."
        ),
        "evacuation_notice": evac_notice,
        "confidence": overall_conf,
        "narrative_mode": "local-reasoning",
        "model_used": "Sentinel grounded brief synthesis",
    }


def _llm_context(state: AgentState, brief: dict[str, Any]) -> dict[str, Any]:
    snapshot = state.get("risk_snapshot", {})
    top_risks = state.get("top_risks", [])[:5]
    allocation = state.get("allocation_summary", {})
    evac = state.get("evacuation_plan", {})
    return {
        "scenario": {
            "name": state["scenario"].get("name"), "hazard": state["scenario"].get("hazard"),
            "alert_level": state["scenario"].get("alert_level"), "description": state["scenario"].get("description"),
        },
        "risk_snapshot": snapshot,
        "top_risks": [
            {"name": z["name"], "score": z["risk_score"], "level": z["risk_level"],
             "top_factors": [f["label"] for f in z.get("top_factors", [])[:2]]}
            for z in top_risks
        ],
        "priority_incidents": _priority_queue(state)[:5],
        "allocation_summary": allocation.get("summary", {}),
        "capability_gaps": [g["incident_id"] for g in allocation.get("gaps", [])],
        "evacuation_plans": [
            {"origin": p["origin_name"], "shelter": p["shelter_name"], "eta_min": p["eta_min"],
             "hazard_exposure": p["hazard_exposure"], "tradeoff": p["tradeoff_note"]}
            for p in evac.get("plans", [])
        ],
        "priority_actions": [a["action"] for a in brief.get("priority_actions", [])[:4]],
    }


def commander_node(state: AgentState) -> dict[str, Any]:
    t0, at = time.perf_counter(), _now_iso()
    brief = _local_brief(state)
    mode = "local-reasoning"
    model_used = "Sentinel grounded brief synthesis"
    llm = get_llm()
    if state.get("use_llm", True) and llm.configured:
        system_prompt = (
            "You are the Commander synthesis agent in Sentinel, an AI disaster response command centre. "
            "Write a 120–160 word executive situation assessment for the Emergency Operations Centre. "
            "Use ONLY the supplied facts and numbers. Do not invent data, units or place names. "
            "Be calm, decisive and operational. No headings, no bullet lists, no markdown. "
            "End with the single most important next action."
        )
        context = _llm_context(state, brief)
        result = llm.invoke(system_prompt, json.dumps(context, indent=2, default=str))
        if result.get("text"):
            brief["executive_summary"] = result["text"]
            mode = "llm"
            model_used = f"LangChain LCEL · {result.get('model')}"
        else:
            mode = "local-reasoning-fallback"
    brief["narrative_mode"] = mode
    brief["model_used"] = model_used
    brief["confidence"] = round(
        (sum(step.get("confidence", 0.9) for step in state.get("trace", [])) + 0.9) / (len(state.get("trace", [])) + 1), 2
    )
    conflict_count = len(brief.get("priority_actions", []))
    summary = (
        f"Commander's brief synthesised in {'LLM' if mode == 'llm' else 'grounded local'} mode. "
        f"{conflict_count} priority actions issued; {len(brief.get('key_findings', []))} key findings; overall confidence {brief['confidence'] * 100:.0f}%."
    )
    details = {
        "executive_summary": brief["executive_summary"],
        "key_findings": brief["key_findings"],
        "priority_actions": brief["priority_actions"],
        "zones_to_watch": brief["zones_to_watch"],
        "evacuation_notice": brief["evacuation_notice"],
        "narrative_mode": mode,
        "model_used": model_used,
    }
    return {
        "brief": brief,
        "trace": [_step("commander", "Commander", summary, brief["confidence"], details, t0, at)],
    }


def monitoring_brief_node(state: AgentState) -> dict[str, Any]:
    t0, at = time.perf_counter(), _now_iso()
    brief = _local_brief(state)
    summary = "Escalation gate remained closed; concise monitoring brief issued without tactical tasking."
    return {
        "brief": brief,
        "trace": [_step("monitoring_brief", "Monitoring Brief", summary, 0.9,
                        {"executive_summary": brief["executive_summary"],
                         "key_findings": brief["key_findings"],
                         "priority_actions": brief["priority_actions"]}, t0, at)],
    }


# ---------------------------------------------------------------------------
# Compile graph once
# ---------------------------------------------------------------------------
def _build_workflow():
    builder = StateGraph(AgentState)
    builder.add_node("perception", perception_node)
    builder.add_node("risk_analyst", risk_analyst_node)
    builder.add_node("knowledge_reasoner", knowledge_reasoner_node)
    builder.add_node("resource_planner", resource_planner_node)
    builder.add_node("evacuation_router", evacuation_router_node)
    builder.add_node("commander", commander_node)
    builder.add_node("monitoring_brief", monitoring_brief_node)

    builder.add_edge(START, "perception")
    builder.add_edge("perception", "risk_analyst")
    builder.add_edge("risk_analyst", "knowledge_reasoner")
    builder.add_conditional_edges(
        "knowledge_reasoner",
        route_after_knowledge,
        {"resource_planner": "resource_planner", "monitoring_brief": "monitoring_brief"},
    )
    builder.add_edge("resource_planner", "evacuation_router")
    builder.add_edge("evacuation_router", "commander")
    builder.add_edge("commander", END)
    builder.add_edge("monitoring_brief", END)
    return builder.compile()


WORKFLOW = _build_workflow()


def run_agent_workflow(state: dict[str, Any], use_llm: bool = True) -> dict[str, Any]:
    """Execute the compiled LangGraph workflow and return an ``agent_run`` record."""
    run_id = f"RUN-{datetime.now(timezone.utc).strftime('%Y%m%d-%H%M%S')}-{uuid.uuid4().hex[:4].upper()}"
    started_at = _now_iso()
    started_perf = time.perf_counter()
    initial: AgentState = {
        "run_id": run_id,
        "started_at": started_at,
        "scenario": state["scenario"],
        "zones": state["zones"],
        "incidents": state["incidents"],
        "resources": state["resources"],
        "shelters": state["shelters"],
        "hospitals": state["hospitals"],
        "edges": state["edges"],
        "allocation": state.get("allocation"),
        "use_llm": use_llm,
        "trace": [],
    }
    final = WORKFLOW.invoke(initial)
    brief = final.get("brief") or _local_brief(final)
    trace = final.get("trace", [])
    mode = "full" if final.get("escalation_needed") else "monitoring"
    total_ms = max(1, int((time.perf_counter() - started_perf) * 1000))
    llm = get_llm()
    return {
        "id": run_id,
        "started_at": started_at,
        "finished_at": _now_iso(),
        "duration_ms": total_ms,
        "mode": mode,
        "framework": "LangGraph StateGraph",
        "llm_mode": brief.get("narrative_mode", "local-reasoning"),
        "model_used": brief.get("model_used"),
        "llm_status": llm.status(),
        "path": [step["agent"] for step in trace],
        "trace": trace,
        "brief": brief,
        "risk_snapshot": final.get("risk_snapshot", {}),
        "knowledge_inferences": final.get("inferences", []),
        "allocation": final.get("allocation"),
        "allocation_summary": final.get("allocation_summary", {}),
        "evacuation_plan": final.get("evacuation_plan", {}),
        "status": "complete",
    }
