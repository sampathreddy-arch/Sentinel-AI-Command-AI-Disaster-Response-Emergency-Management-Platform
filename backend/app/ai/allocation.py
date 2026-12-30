"""Constrained resource allocation via exact maximum-weight bipartite matching.

Every open incident generates one slot per required capability. Available units
form the supply side. A utility for assigning unit r to slot s combines:

    utility = priority_weight(tier) × slot_weight × readiness_factor − delay_penalty

subject to each unit being used at most once and only matching capabilities
being eligible. The assignment is solved to optimality with the Hungarian
algorithm; dummy zero-value columns guarantee that a slot stays unfilled rather
than being filled by an ineligible unit.
"""
from __future__ import annotations

from collections import Counter, defaultdict
from datetime import datetime, timezone
from typing import Any

from ..seed import RESOURCE_TYPES
from .routing import RoutingGraph, build_graph

PRIORITY_WEIGHT = {"P1": 100.0, "P2": 72.0, "P3": 46.0, "P4": 22.0}
REPEAT_SLOT_WEIGHTS = (1.0, 0.68, 0.46, 0.32)
DELAY_PENALTY_PER_MIN = 0.42
MOBILISATION_MIN = 2.0
FORBIDDEN_COST = 1_000_000.0


def _hungarian_min(cost: list[list[float]]) -> list[int]:
    """Rectangular Hungarian algorithm (rows <= columns).

    Returns the chosen column index for each row. Implementation follows the
    standard O(n²m) shortest-augmenting-path formulation.
    """
    n = len(cost)
    if n == 0:
        return []
    m = len(cost[0])
    if n > m:
        raise ValueError("Hungarian solver requires rows <= columns")

    u = [0.0] * (n + 1)
    v = [0.0] * (m + 1)
    p = [0] * (m + 1)
    way = [0] * (m + 1)

    for i in range(1, n + 1):
        p[0] = i
        j0 = 0
        minv = [float("inf")] * (m + 1)
        used = [False] * (m + 1)
        while True:
            used[j0] = True
            i0 = p[j0]
            delta = float("inf")
            j1 = 0
            row = cost[i0 - 1]
            for j in range(1, m + 1):
                if not used[j]:
                    cur = row[j - 1] - u[i0] - v[j]
                    if cur < minv[j]:
                        minv[j] = cur
                        way[j] = j0
                    if minv[j] < delta:
                        delta = minv[j]
                        j1 = j
            for j in range(0, m + 1):
                if used[j]:
                    u[p[j]] += delta
                    v[j] -= delta
                else:
                    minv[j] -= delta
            j0 = j1
            if p[j0] == 0:
                break
        while True:
            j1 = way[j0]
            p[j0] = p[j1]
            j0 = j1
            if j0 == 0:
                break

    assignment = [-1] * n
    for j in range(1, m + 1):
        if p[j] != 0:
            assignment[p[j] - 1] = j - 1
    return assignment


def _build_slots(incidents: list[dict[str, Any]]) -> list[dict[str, Any]]:
    slots: list[dict[str, Any]] = []
    ordered = sorted(incidents, key=lambda inc: (inc.get("priority_score", 0.0), inc.get("people_affected", 0)), reverse=True)
    for incident in ordered:
        seen: Counter[str] = Counter()
        for req_type in incident.get("required_resources", []):
            occurrence = seen[req_type]
            seen[req_type] += 1
            weight = REPEAT_SLOT_WEIGHTS[min(occurrence, len(REPEAT_SLOT_WEIGHTS) - 1)]
            slots.append({
                "incident_id": incident["id"],
                "incident_title": incident["title"],
                "incident_tier": incident.get("priority_tier", "P3"),
                "incident_zone_id": incident["zone_id"],
                "priority_score": float(incident.get("priority_score", 0.0)),
                "required_type": req_type,
                "type_label": RESOURCE_TYPES.get(req_type, {}).get("label", req_type.title()),
                "occurrence": occurrence,
                "slot_weight": weight,
            })
    return slots


def optimize_allocation(state: dict[str, Any]) -> dict[str, Any]:
    zones = state["zones"]
    shelters = state["shelters"]
    edges = state["edges"]
    graph: RoutingGraph = build_graph(zones, shelters, edges)

    available = [r for r in state["resources"] if r["status"] == "available"]
    open_incidents = [i for i in state.get("incidents", []) if i["status"] == "open"]
    slots = _build_slots(open_incidents)

    zone_names = {z["id"]: z["name"] for z in zones}
    # Pre-compute hazard-aware travel times between resource bases and incident zones.
    travel_cache: dict[tuple[str, str], tuple[float, float, list[str]]] = {}

    def travel(base: str, dest: str) -> tuple[float, float, list[str]]:
        key = (base, dest)
        if key not in travel_cache:
            time_min, path = graph.travel_time(base, dest)
            distance = 0.0
            for a, b in zip(path, path[1:]):
                for edge in graph.adj.get(a, []):
                    if edge["to"] == b:
                        distance += edge["distance_km"]
                        break
            eta = round(time_min + MOBILISATION_MIN, 1) if time_min < 900 else 999.0
            travel_cache[key] = (eta, round(distance, 1), path)
        return travel_cache[key]

    utilities: dict[tuple[int, int], float] = {}
    for s_idx, slot in enumerate(slots):
        priority_weight = PRIORITY_WEIGHT.get(slot["incident_tier"], 46.0)
        for r_idx, resource in enumerate(available):
            if resource["type"] != slot["required_type"]:
                continue
            eta, _dist, _path = travel(resource["base_zone_id"], slot["incident_zone_id"])
            if eta >= 900:
                continue
            readiness_factor = 0.55 + 0.45 * float(resource.get("readiness", 0.8))
            utility = priority_weight * slot["slot_weight"] * readiness_factor - DELAY_PENALTY_PER_MIN * eta
            if utility > 0.5:
                utilities[(s_idx, r_idx)] = utility

    n_slots = len(slots)
    n_resources = len(available)
    if n_slots == 0:
        cost_matrix: list[list[float]] = []
    else:
        # Columns: one per available resource, then n_slots dummy "unfilled" options.
        cost_matrix = []
        for s_idx in range(n_slots):
            row = [FORBIDDEN_COST] * n_resources + [0.0] * n_slots
            for r_idx in range(n_resources):
                if (s_idx, r_idx) in utilities:
                    row[r_idx] = -utilities[(s_idx, r_idx)]
            cost_matrix.append(row)

    chosen_columns = _hungarian_min(cost_matrix) if n_slots else []

    assignments: list[dict[str, Any]] = []
    filled_by_slot: dict[int, int] = {}
    for s_idx, col in enumerate(chosen_columns):
        if 0 <= col < n_resources:
            filled_by_slot[s_idx] = col

    for s_idx, r_idx in filled_by_slot.items():
        slot = slots[s_idx]
        resource = available[r_idx]
        eta, dist, path = travel(resource["base_zone_id"], slot["incident_zone_id"])
        utility = utilities[(s_idx, r_idx)]
        readiness = float(resource.get("readiness", 0.8))
        assignments.append({
            "resource_id": resource["id"],
            "resource_name": resource["name"],
            "resource_type": resource["type"],
            "resource_type_label": RESOURCE_TYPES.get(resource["type"], {}).get("label", resource["type"].title()),
            "base_zone_id": resource["base_zone_id"],
            "base_zone_name": zone_names.get(resource["base_zone_id"], resource["base_zone_id"]),
            "incident_id": slot["incident_id"],
            "incident_title": slot["incident_title"],
            "incident_tier": slot["incident_tier"],
            "incident_zone_id": slot["incident_zone_id"],
            "incident_zone_name": zone_names.get(slot["incident_zone_id"], slot["incident_zone_id"]),
            "eta_min": eta,
            "distance_km": dist,
            "utility": round(utility, 2),
            "readiness": round(readiness, 2),
            "slot_weight": slot["slot_weight"],
            "required_type": slot["required_type"],
            "path": path,
            "reason": (
                f"{slot['incident_tier']} demand · {slot['type_label']} match · "
                f"{readiness * 100:.0f}% readiness · {eta:.0f} min hazard-aware ETA"
            ),
        })

    assignments.sort(key=lambda a: (-PRIORITY_WEIGHT.get(a["incident_tier"], 46.0), a["eta_min"], a["resource_name"]))

    # Slots that could not be filled, grouped by incident.
    missing: dict[str, list[str]] = defaultdict(list)
    for s_idx, slot in enumerate(slots):
        if s_idx not in filled_by_slot:
            missing[slot["incident_id"]].append(slot["required_type"])

    by_incident: list[dict[str, Any]] = []
    for incident in sorted(open_incidents, key=lambda i: (-i.get("priority_score", 0.0), i["id"])):
        inc_assignments = [a for a in assignments if a["incident_id"] == incident["id"]]
        inc_slots = [s for s in slots if s["incident_id"] == incident["id"]]
        filled = len(inc_assignments)
        by_incident.append({
            "incident_id": incident["id"],
            "incident_title": incident["title"],
            "incident_tier": incident.get("priority_tier", "P3"),
            "priority_score": incident.get("priority_score", 0.0),
            "zone_id": incident["zone_id"],
            "zone_name": zone_names.get(incident["zone_id"], incident["zone_id"]),
            "slots_total": len(inc_slots),
            "slots_filled": filled,
            "coverage_pct": round(100.0 * filled / len(inc_slots), 1) if inc_slots else 100.0,
            "assignments": inc_assignments,
            "missing_types": missing.get(incident["id"], []),
        })

    total_weight = sum(
        PRIORITY_WEIGHT.get(slot["incident_tier"], 46.0) * slot["slot_weight"] for slot in slots
    )
    filled_weight = sum(
        PRIORITY_WEIGHT.get(slots[s_idx]["incident_tier"], 46.0) * slots[s_idx]["slot_weight"]
        for s_idx in filled_by_slot
    )
    coverage_pct = round(100.0 * filled_weight / total_weight, 1) if total_weight > 0 else 100.0
    avg_eta = round(sum(a["eta_min"] for a in assignments) / len(assignments), 1) if assignments else 0.0
    priority_cover = Counter(a["incident_tier"] for a in assignments)

    gaps: list[dict[str, Any]] = []
    for inc in open_incidents:
        if inc["id"] in missing:
            counts = Counter(missing[inc["id"]])
            gaps.append({
                "incident_id": inc["id"],
                "incident_title": inc["title"],
                "incident_tier": inc.get("priority_tier", "P3"),
                "missing_types": [{"type": t, "label": RESOURCE_TYPES.get(t, {}).get("label", t.title()), "count": c}
                                  for t, c in counts.items()],
                "reason": "No available unit with this capability, or all matching units are committed.",
            })

    return {
        "id": f"ALLOC-{datetime.now(timezone.utc).strftime('%H%M%S')}",
        "created_at": datetime.now(timezone.utc).isoformat(),
        "status": "recommended",
        "method": "Exact maximum-weight bipartite matching (Hungarian algorithm)",
        "objective": "Maximise priority-weighted capability coverage minus hazard-aware delay penalty",
        "summary": {
            "total_utility": round(sum(a["utility"] for a in assignments), 2),
            "coverage_pct": coverage_pct,
            "slot_coverage_pct": round(100.0 * len(assignments) / len(slots), 1) if slots else 100.0,
            "slots_total": len(slots),
            "slots_filled": len(assignments),
            "avg_eta_min": avg_eta,
            "units_assigned": len(assignments),
            "available_resources": len(available),
            "resources_committed_pct": round(100.0 * len(assignments) / len(available), 1) if available else 0.0,
            "open_incidents": len(open_incidents),
            "priority_breakdown": dict(priority_cover),
            "gaps_count": len(gaps),
        },
        "assignments": assignments,
        "by_incident": by_incident,
        "gaps": gaps,
        "available_resources": len(available),
        "constraints": [
            "One unit may be assigned to at most one incident.",
            "A unit can only fill a matching capability slot.",
            "Deployed and maintenance units are excluded.",
            "Travel times are hazard-aware A* ETAs plus 2 min mobilisation.",
            "If no eligible unit exists, the slot is deliberately left unfilled.",
        ],
    }
