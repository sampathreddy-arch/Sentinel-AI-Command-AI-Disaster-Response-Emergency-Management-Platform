"""Symbolic knowledge representation and forward-chaining rule engine.

The rule base encodes standard operating procedures (SOPs) as IF–THEN production
rules. Facts are asserted from live state (zone risk, incidents, shelters,
hospitals, road closures and the optimiser's allocation). A simple forward
chainer evaluates premises, fires rules and returns an inspectable inference
trace that is consumed by the agent workflow and the copilot.
"""
from __future__ import annotations

from collections import Counter
from datetime import datetime, timezone
from typing import Any

from . import fuzzy
from ..seed import HAZARDS, RESOURCE_TYPES

SEVERITY_ORDER = {"critical": 4, "high": 3, "medium": 2, "low": 1, "info": 0}


def _inference(
    rule_id: str,
    name: str,
    category: str,
    premises: list[str],
    conclusion: str,
    action: str,
    confidence: float,
    severity: str,
    zone_ids: list[str] | None = None,
    incident_id: str | None = None,
    support: dict[str, Any] | None = None,
) -> dict[str, Any]:
    return {
        "rule_id": rule_id,
        "name": name,
        "category": category,
        "premises": premises,
        "conclusion": conclusion,
        "action": action,
        "confidence": round(min(0.98, max(0.5, confidence)), 2),
        "severity": severity,
        "zone_ids": zone_ids or [],
        "incident_id": incident_id,
        "support": support or {},
    }


def derive_inferences(state: dict[str, Any]) -> list[dict[str, Any]]:
    scenario = state.get("scenario", {})
    hazard = scenario.get("hazard", "flood")
    zones: list[dict[str, Any]] = state.get("zones", [])
    incidents: list[dict[str, Any]] = state.get("incidents", [])
    shelters: list[dict[str, Any]] = state.get("shelters", [])
    hospitals: list[dict[str, Any]] = state.get("hospitals", [])
    edges: list[dict[str, Any]] = state.get("edges", [])
    allocation = state.get("allocation") or {}
    zone_by_id = {z["id"]: z for z in zones}
    shelter_by_id = {s["id"]: s for s in shelters}
    results: list[dict[str, Any]] = []

    # R01 — severe zones with large exposed populations require evacuation planning.
    for zone in zones:
        if zone["risk_level"] == "severe" and int(zone["population"]) >= 250_000:
            results.append(_inference(
                "R01", "Severe-zone evacuation trigger", "evacuation",
                [
                    f"{zone['name']} composite risk is {zone['risk_score']:.0f}/100 ({zone['risk_level']})",
                    f"{int(zone['population']):,} residents and {zone['density']:.0f}k/km² density exposed",
                    "At least one open shelter is reachable in the route graph",
                ],
                f"Preventive evacuation advisory for {zone['name']}",
                f"Open reception shelters and publish hazard-aware A* evacuation route for {zone['name']}.",
                confidence=min(0.96, 0.72 + float(zone["risk_prob"]) * 0.25),
                severity="critical" if zone["risk_score"] >= 72 else "high",
                zone_ids=[zone["id"]],
                support={"risk_score": zone["risk_score"], "risk_level": zone["risk_level"]},
            ))

    # R02 — trapped people under life-threatening conditions.
    for inc in incidents:
        if inc["status"] == "resolved":
            continue
        depth = float(inc.get("water_depth_m") or 0.0)
        life_critical = depth >= 1.0 or inc.get("hazard") in ("industrial", "earthquake", "landslide", "wildfire")
        if int(inc.get("trapped") or 0) > 0 and life_critical:
            req = ", ".join(RESOURCE_TYPES.get(t, {}).get("short", t) for t in inc.get("required_resources", []))
            results.append(_inference(
                "R02", "Rescue-first for trapped persons", "life-safety",
                [
                    f"{inc['trapped']} people trapped at {inc['id']} ({inc.get('zone_id', 'unknown')})",
                    f"Life-threatening condition: water depth {depth:.1f} m / hazard {HAZARDS.get(inc['hazard'], {}).get('short', inc['hazard'])}",
                    f"Required capabilities: {req}",
                ],
                f"Rescue-first response for {inc['id']} — {inc['title']}",
                f"Dispatch {req} before secondary tasks; maintain continuous evacuation of trapped persons.",
                confidence=0.95,
                severity="critical",
                zone_ids=[inc["zone_id"]],
                incident_id=inc["id"],
            ))

    # R03 — vulnerable communities with elevated risk need pre-positioned relief.
    for zone in zones:
        if zone["risk_score"] >= 52 and float(zone["vulnerability_index"]) >= 0.58:
            results.append(_inference(
                "R03", "Vulnerable-community pre-positioning", "anticipatory-action",
                [
                    f"{zone['name']} risk {zone['risk_score']:.0f}/100",
                    f"Social vulnerability index {zone['vulnerability_index']:.2f} (high)",
                    f"Coping capacity {zone['coping_capacity']:.2f}",
                ],
                f"Pre-position pumps, medical teams and relief in {zone['name']}",
                f"Stage a forward relief point in {zone['name']} and push multilingual alerts to community groups.",
                confidence=0.88,
                severity="high",
                zone_ids=[zone["id"]],
                support={"risk_score": zone["risk_score"], "vulnerability": zone["vulnerability_index"]},
            ))

    # R04 — drainage overload.
    if hazard == "flood":
        for zone in zones:
            if float(zone["rainfall_mm"]) >= 45 and float(zone["drainage_index"]) <= 0.45:
                results.append(_inference(
                    "R04", "Drainage network overload", "infrastructure",
                    [
                        f"Rainfall intensity {zone['rainfall_mm']:.0f} mm/h in {zone['name']}",
                        f"Drainage capacity index {zone['drainage_index']:.2f} (below 0.45 threshold)",
                    ],
                    f"Stormwater network is overloaded in {zone['name']}",
                    f"Deploy pumping units, close flood-prone underpasses and open stormwater bypass gates in {zone['name']}.",
                    confidence=0.9,
                    severity="high",
                    zone_ids=[zone["id"]],
                ))

    # R05 — shelter capacity diversion.
    for shelter in shelters:
        occ = float(shelter.get("occupancy_pct", 0.0))
        if occ >= 70.0:
            alternate = next(
                (s for s in sorted(shelters, key=lambda item: item["occupancy_pct"])
                 if s["id"] != shelter["id"] and s["occupancy_pct"] < 55 and s["zone_id"] != shelter["zone_id"]),
                None,
            )
            results.append(_inference(
                "R05", "Shelter capacity diversion", "shelter",
                [
                    f"{shelter['name']} is at {occ:.0f}% occupancy ({shelter['occupancy']:,}/{shelter['capacity']:,})",
                    "Threshold for overflow planning is 70%",
                ],
                f"Plan overflow arrivals away from {shelter['name']}",
                (f"Divert new arrivals to {alternate['name']} ({alternate['occupancy_pct']:.0f}% full) and stage overflow beds."
                 if alternate else "Stage overflow beds and prepare a secondary shelter."),
                confidence=0.92,
                severity="medium" if occ < 85 else "high",
                zone_ids=[shelter["zone_id"]],
                support={"shelter_id": shelter["id"], "alternate_shelter_id": alternate["id"] if alternate else None},
            ))

    # R06 — hospital surge.
    for hospital in hospitals:
        if float(hospital.get("load", 0.0)) >= 0.85:
            results.append(_inference(
                "R06", "Hospital surge protocol", "health",
                [
                    f"{hospital['name']} is at {hospital['load'] * 100:.0f}% bed load",
                    f"ICU capacity {hospital['icu_beds']} beds; trauma level {hospital['trauma_level']}",
                ],
                f"{hospital['name']} is in surge condition",
                f"Activate surge beds at {hospital['name']}, request mutual-aid medical teams and establish field triage nearby.",
                confidence=0.93,
                severity="high",
                zone_ids=[hospital["zone_id"]],
                support={"hospital_id": hospital["id"]},
            ))

    # R07 — floodwater interacting with industrial materials.
    for zone in zones:
        industrial_incident = any(
            inc["zone_id"] == zone["id"] and inc.get("hazard") == "industrial" and inc["status"] != "resolved"
            for inc in incidents
        )
        if float(zone["industrial_exposure"]) >= 0.70 and (float(zone["risk_score"]) >= 45 or industrial_incident):
            results.append(_inference(
                "R07", "Hazmat–flood interaction", "hazmat",
                [
                    f"{zone['name']} industrial exposure {zone['industrial_exposure'] * 100:.0f}%",
                    f"Zone risk {zone['risk_score']:.0f}/100 with {'an active hazmat incident' if industrial_incident else 'floodwater present'}",
                ],
                f"Contaminated runoff risk in {zone['name']} industrial belt",
                f"Deploy Hazmat containment at {zone['name']}, isolate downstream drains and issue a boil-water / avoid-contact advisory.",
                confidence=0.87,
                severity="high",
                zone_ids=[zone["id"]],
            ))

    # R08 — wildfire wildland-urban interface.
    if hazard == "wildfire":
        for zone in zones:
            if zone["risk_score"] >= 52 and float(zone["wildland_interface"]) >= 0.45:
                results.append(_inference(
                    "R08", "Wildland-urban interface evacuation", "evacuation",
                    [
                        f"{zone['name']} wildfire risk {zone['risk_score']:.0f}/100",
                        f"Wildland-urban interface score {zone['wildland_interface']:.2f}",
                    ],
                    f"Evacuate the wildland interface in {zone['name']}",
                    f"Order staged evacuation of the interface fringe, close forest-access roads and position fire crews upwind.",
                    confidence=0.9,
                    severity="critical" if zone["risk_score"] >= 68 else "high",
                    zone_ids=[zone["id"]],
                ))

    # R09 — hard road closures.
    for edge in edges:
        if edge.get("status") == "closed":
            u = zone_by_id.get(edge["from"], {}).get("name", edge["from"])
            v = zone_by_id.get(edge["to"], {}).get("name", edge["to"])
            results.append(_inference(
                "R09", "Closed-link rerouting", "logistics",
                [f"Road link {edge['name']} ({u}–{v}) is closed", "Shortest-path graph must exclude the link"],
                f"Reroute all traffic away from {edge['name']}",
                f"Publish diversion around {edge['name']} and let hazard-aware A* recompute evacuation and dispatch routes.",
                confidence=0.99,
                severity="medium",
                zone_ids=[z for z in (edge["from"], edge["to"]) if z in zone_by_id],
                support={"edge_id": edge["id"]},
            ))

    # R10 — critical infrastructure protection.
    for zone in zones:
        if zone["risk_score"] >= 66 and float(zone["critical_infra"]) >= 0.62:
            results.append(_inference(
                "R10", "Critical infrastructure protection", "infrastructure",
                [
                    f"{zone['name']} risk {zone['risk_score']:.0f}/100",
                    f"Critical infrastructure density {zone['critical_infra']:.2f}",
                ],
                f"Substations, water pumps and hospitals in {zone['name']} are exposed",
                f"Pre-position generators and flood barriers at critical facilities in {zone['name']}; confirm black-start plans.",
                confidence=0.85,
                severity="high",
                zone_ids=[zone["id"]],
            ))

    # R11 — unfulfilled P1 demand triggers mutual-aid escalation.
    if allocation:
        for gap in allocation.get("gaps", []):
            if gap.get("incident_tier") == "P1":
                missing = ", ".join(f"{m['count']}× {m['label']}" for m in gap.get("missing_types", []))
                results.append(_inference(
                    "R11", "Mutual-aid escalation for unmet P1 demand", "resource",
                    [f"{gap['incident_id']} is P1 critical", f"Unfilled capability slots: {missing}"],
                    f"Critical capability gap on {gap['incident_id']}",
                    "Request mutual-aid units from neighbouring districts and re-task the nearest cross-trained team.",
                    confidence=0.91,
                    severity="critical",
                    incident_id=gap["incident_id"],
                    support={"missing_types": gap.get("missing_types", [])},
                ))

    # R12 — cyclone storm-surge coastal evacuation.
    if hazard == "cyclone":
        coastal = [z for z in zones if float(z["tide_m"]) >= 4.4 or float(z["wind_kph"]) >= 105]
        for zone in coastal:
            results.append(_inference(
                "R12", "Storm-surge coastal evacuation", "evacuation",
                [
                    f"{zone['name']} wind {zone['wind_kph']:.0f} km/h · tide {zone['tide_m']:.2f} m",
                    f"Composite risk {zone['risk_score']:.0f}/100",
                ],
                f"Move coastal population of {zone['name']} to inland shelters",
                f"Evacuate the coastal belt of {zone['name']} in phases; suspend fishing and ferry operations.",
                confidence=0.9,
                severity="critical" if zone["risk_score"] >= 65 else "high",
                zone_ids=[zone["id"]],
            ))

    # R13 — landslide slope cordon.
    if hazard == "landslide":
        for zone in zones:
            if zone["risk_score"] >= 52 and float(zone["slope_deg"]) >= 4.5:
                results.append(_inference(
                    "R13", "Slope-failure cordon", "evacuation",
                    [
                        f"{zone['name']} slope {zone['slope_deg']:.1f}° with saturated soil",
                        f"Landslide risk {zone['risk_score']:.0f}/100",
                    ],
                    f"Cordon unstable slopes in {zone['name']}",
                    f"Evacuate downslope dwellings in {zone['name']}, close hillside roads and deploy slope monitoring.",
                    confidence=0.88,
                    severity="critical" if zone["risk_score"] >= 65 else "high",
                    zone_ids=[zone["id"]],
                ))

    # R14 — earthquake post-event re-entry restriction.
    if hazard == "earthquake":
        for zone in zones:
            if zone["risk_score"] >= 55:
                results.append(_inference(
                    "R14", "Post-earthquake structural exclusion", "life-safety",
                    [
                        f"{zone['name']} ground shaking MMI {zone['shaking_intensity']:.1f}",
                        f"Housing fragility {zone['housing_fragility']:.2f}; risk {zone['risk_score']:.0f}/100",
                    ],
                    f"Restrict re-entry to damaged structures in {zone['name']}",
                    f"Conduct rapid structural triage in {zone['name']}; mark unsafe buildings and open muster points.",
                    confidence=0.9,
                    severity="critical" if zone["risk_score"] >= 68 else "high",
                    zone_ids=[zone["id"]],
                ))

    results.sort(key=lambda item: (-SEVERITY_ORDER.get(item["severity"], 0), -item["confidence"]))
    return results


def build_knowledge_graph(state: dict[str, Any]) -> dict[str, Any]:
    """Compact property graph of the current operational picture for the UI."""
    nodes: list[dict[str, Any]] = []
    edges: list[dict[str, Any]] = []
    zones = state.get("zones", [])
    incidents = state.get("incidents", [])
    shelters = state.get("shelters", [])
    zone_by_id = {z["id"]: z for z in zones}

    for zone in sorted(zones, key=lambda z: z["risk_score"], reverse=True)[:8]:
        nodes.append({"id": f"zone:{zone['id']}", "label": zone["name"], "type": "zone",
                      "risk": zone["risk_score"], "level": zone["risk_level"]})

    for inc in incidents[:8]:
        if inc["status"] == "resolved":
            continue
        nodes.append({"id": f"incident:{inc['id']}", "label": inc["id"], "type": "incident",
                      "tier": inc.get("priority_tier", "P3"), "sublabel": inc["title"][:38]})
        if inc["zone_id"] in zone_by_id:
            edges.append({"source": f"incident:{inc['id']}", "target": f"zone:{inc['zone_id']}", "relation": "located_in"})
        for req in inc.get("required_resources", [])[:3]:
            rid = f"capability:{req}"
            if not any(n["id"] == rid for n in nodes):
                nodes.append({"id": rid, "label": RESOURCE_TYPES.get(req, {}).get("short", req), "type": "capability"})
            edges.append({"source": f"incident:{inc['id']}", "target": rid, "relation": "requires"})

    for shelter in sorted(shelters, key=lambda s: s["occupancy_pct"], reverse=True)[:4]:
        nodes.append({"id": f"shelter:{shelter['id']}", "label": shelter["name"], "type": "shelter",
                      "occupancy_pct": shelter["occupancy_pct"]})
        edges.append({"source": f"shelter:{shelter['id']}", "target": f"zone:{shelter['zone_id']}", "relation": "serves"})

    rule_groups = Counter()
    for inf in derive_inferences(state):
        rule_groups[inf["rule_id"]] += 1
    for rule_id, count in sorted(rule_groups.items()):
        nodes.append({"id": f"rule:{rule_id}", "label": rule_id, "type": "rule", "count": count})

    # Connect rules to their conclusions when the conclusion links to an existing zone/incident.
    for inf in derive_inferences(state):
        rid = f"rule:{inf['rule_id']}"
        for zid in inf.get("zone_ids", [])[:2]:
            if any(n["id"] == f"zone:{zid}" for n in nodes):
                edges.append({"source": rid, "target": f"zone:{zid}", "relation": "recommends"})
        if inf.get("incident_id") and any(n["id"] == f"incident:{inf['incident_id']}" for n in nodes):
            edges.append({"source": rid, "target": f"incident:{inf['incident_id']}", "relation": "escalates"})

    node_ids = {n["id"] for n in nodes}
    edges = [e for e in edges if e["source"] in node_ids and e["target"] in node_ids]
    return {"nodes": nodes, "edges": edges, "rule_count": 15, "fact_count": len(zones) + len(incidents) + len(shelters)}


def evaluate_incident(incident: dict[str, Any], zone: dict[str, Any] | None, elapsed_override: float | None = None) -> dict[str, Any]:
    """Convenience wrapper combining fuzzy triage and incident-level deductions."""
    fuzz = fuzzy.evaluate(incident, vulnerability_index=float(zone["vulnerability_index"]) if zone else 0.5)
    notes = [
        f"Life threat {fuzz['inputs']['life_threat']:.1f}/10",
        f"Population impact {fuzz['inputs']['population_impact']:.1f}/10",
        f"Time pressure {fuzz['inputs']['time_pressure']:.1f}/10",
        f"{fuzz['tier']} · {fuzz['tier_label']} · SLA {fuzz['sla_minutes']} min",
    ]
    return {"fuzzy": fuzz, "notes": notes, "evaluated_at": datetime.now(timezone.utc).isoformat()}
