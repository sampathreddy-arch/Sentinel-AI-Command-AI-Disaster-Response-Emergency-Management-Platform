"""Hazard-aware search algorithms for evacuation and dispatch routing.

Two classical search strategies are implemented from first principles:

* ``dijkstra_route`` — time-only shortest path (the standard baseline). Hard road
  closures are respected, but hazard exposure is ignored.
* ``astar_route`` — hazard-aware A* using an admissible straight-line heuristic.
  Every edge's travel time is inflated by a non-linear hazard multiplier so
  safe detours are preferred over crossing severely affected wards.

The planner compares both routes so commanders can see the cost of safety.
"""
from __future__ import annotations

import heapq
import itertools
import math
from typing import Any, Callable

HAZARD_MULTIPLIER = 3.0
MAX_SPEED_KMH = 60.0


def haversine_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    radius = 6371.0088
    p1, p2 = math.radians(lat1), math.radians(lat2)
    d_phi = math.radians(lat2 - lat1)
    d_lambda = math.radians(lon2 - lon1)
    a = math.sin(d_phi / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(d_lambda / 2) ** 2
    return 2 * radius * math.asin(min(1.0, math.sqrt(a)))


class RoutingGraph:
    def __init__(self, zones: list[dict[str, Any]], shelters: list[dict[str, Any]], edges: list[dict[str, Any]]):
        self.nodes: dict[str, dict[str, Any]] = {}
        for zone in zones:
            self.nodes[zone["id"]] = {
                "id": zone["id"], "name": zone["name"], "kind": "zone",
                "lat": float(zone["lat"]), "lng": float(zone["lng"]),
                "risk": float(zone.get("risk_prob", zone.get("risk_score", 0.0) / 100.0)),
                "zone_id": zone["id"], "elevation_m": float(zone.get("elevation_m", 5.0)),
            }
        zone_risk = {z["id"]: float(z.get("risk_prob", z.get("risk_score", 0.0) / 100.0)) for z in zones}
        for shelter in shelters:
            host_risk = zone_risk.get(shelter["zone_id"], 0.0)
            self.nodes[shelter["id"]] = {
                "id": shelter["id"], "name": shelter["name"], "kind": "shelter",
                "lat": float(shelter["lat"]), "lng": float(shelter["lng"]),
                "risk": host_risk * 0.55, "zone_id": shelter["zone_id"],
            }
        self.node_hazard = {nid: min(1.0, max(0.0, n["risk"])) for nid, n in self.nodes.items()}

        self.adj: dict[str, list[dict[str, Any]]] = {nid: [] for nid in self.nodes}
        self.edges: dict[str, dict[str, Any]] = {}
        for edge in edges:
            u, v = edge["from"], edge["to"]
            if u not in self.nodes or v not in self.nodes:
                continue
            self.edges[edge["id"]] = edge
            for a, b in ((u, v), (v, u)):
                hazard = 0.65 * max(self.node_hazard[a], self.node_hazard[b]) + 0.35 * (
                    (self.node_hazard[a] + self.node_hazard[b]) / 2.0
                )
                self.adj[a].append({
                    "to": b, "edge_id": edge["id"], "name": edge["name"],
                    "base_time_min": float(edge["base_time_min"]),
                    "distance_km": float(edge["distance_km"]),
                    "status": edge.get("status", "open"), "kind": edge.get("kind", "arterial"),
                    "hazard": hazard,
                })

    # ---------------------------------------------------------------- helpers
    def heuristic(self, node: str, goal: str) -> float:
        a, b = self.nodes[node], self.nodes[goal]
        # Straight-line distance at the network speed cap (60 km/h) = minutes.
        return haversine_km(a["lat"], a["lng"], b["lat"], b["lng"])

    def _search(
        self,
        start: str,
        goal: str,
        mode: str,
        cost_fn: Callable[[dict[str, Any]], float],
        heuristic_fn: Callable[[str], float],
    ) -> dict[str, Any]:
        if start not in self.nodes or goal not in self.nodes:
            return {"found": False, "reason": "Unknown origin or destination", "path": []}
        if start == goal:
            return {"found": True, "path": [start], "legs": [], "total_time_min": 0.0, "total_distance_km": 0.0,
                    "hazard_exposure": 0.0, "nodes_expanded": 0, "algorithm": mode, "cost": 0.0}

        counter = itertools.count()
        best_g: dict[str, float] = {start: 0.0}
        came_from: dict[str, str] = {}
        came_edge: dict[str, dict[str, Any]] = {}
        expanded: set[str] = set()
        frontier: list[tuple[float, int, float, str]] = [(heuristic_fn(start), next(counter), 0.0, start)]
        nodes_expanded = 0

        while frontier:
            _, _, g, current = heapq.heappop(frontier)
            if current in expanded:
                continue
            expanded.add(current)
            nodes_expanded += 1
            if current == goal:
                break
            for edge in self.adj.get(current, []):
                if edge["status"] == "closed":
                    continue
                nxt = edge["to"]
                if nxt in expanded:
                    continue
                tentative = g + cost_fn(edge)
                if tentative < best_g.get(nxt, float("inf")) - 1e-9:
                    best_g[nxt] = tentative
                    came_from[nxt] = current
                    came_edge[nxt] = edge
                    heapq.heappush(frontier, (tentative + heuristic_fn(nxt), next(counter), tentative, nxt))

        if goal not in came_from:
            return {"found": False, "reason": "No traversable route — all paths blocked by closures", "path": []}

        path = [goal]
        while path[-1] != start:
            path.append(came_from[path[-1]])
        path.reverse()
        legs: list[dict[str, Any]] = []
        total_time = 0.0
        total_distance = 0.0
        exposure_num = 0.0
        for a, b in zip(path, path[1:]):
            edge = came_edge[b]
            total_time += edge["base_time_min"]
            total_distance += edge["distance_km"]
            exposure_num += edge["base_time_min"] * edge["hazard"]
            legs.append({
                "from": a, "to": b, "from_name": self.nodes[a]["name"], "to_name": self.nodes[b]["name"],
                "name": edge["name"], "base_time_min": round(edge["base_time_min"], 1),
                "distance_km": round(edge["distance_km"], 1), "hazard": round(edge["hazard"], 3),
                "risk_multiplier": round(1 + HAZARD_MULTIPLIER * edge["hazard"], 2) if mode == "astar" else 1.0,
            })
        return {
            "found": True,
            "path": path,
            "path_names": [self.nodes[n]["name"] for n in path],
            "legs": legs,
            "geometry": [[self.nodes[n]["lat"], self.nodes[n]["lng"]] for n in path],
            "total_time_min": round(total_time, 1),
            "total_distance_km": round(total_distance, 1),
            "hazard_exposure": round(exposure_num / total_time, 4) if total_time > 0 else 0.0,
            "nodes_expanded": nodes_expanded,
            "algorithm": mode,
            "cost": round(best_g.get(goal, 0.0), 2),
        }

    # ------------------------------------------------------------- algorithms
    def dijkstra_route(self, start: str, goal: str) -> dict[str, Any]:
        result = self._search(start, goal, "dijkstra", lambda edge: edge["base_time_min"], lambda _n: 0.0)
        result["label"] = "Time-optimal Dijkstra"
        return result

    def astar_route(self, start: str, goal: str) -> dict[str, Any]:
        result = self._search(
            start,
            goal,
            "astar",
            lambda edge: edge["base_time_min"] * (1.0 + HAZARD_MULTIPLIER * edge["hazard"]),
            lambda node: self.heuristic(node, goal),
        )
        result["label"] = "Hazard-aware A*"
        return result

    def travel_time(self, start: str, goal: str) -> tuple[float, list[str]]:
        """Hazard-adjusted shortest ETA, used by the dispatch optimiser."""
        res = self.astar_route(start, goal)
        if not res.get("found"):
            return 999.0, []
        return float(res["total_time_min"]), res.get("path", [])

    def route_to_node(self, start: str, goal: str, hazard_aware: bool = True) -> dict[str, Any]:
        return self.astar_route(start, goal) if hazard_aware else self.dijkstra_route(start, goal)


def build_graph(zones: list[dict[str, Any]], shelters: list[dict[str, Any]], edges: list[dict[str, Any]]) -> RoutingGraph:
    return RoutingGraph(zones, shelters, edges)


# ---------------------------------------------------------------------------
# Evacuation planner
# ---------------------------------------------------------------------------
def _suitability(route: dict[str, Any], shelter: dict[str, Any]) -> float:
    occupancy_pct = float(shelter.get("occupancy_pct", 0.0))
    raw = 100.0 - (0.62 * route["total_time_min"] + 34.0 * route["hazard_exposure"] + 0.16 * occupancy_pct)
    return round(max(0.0, min(100.0, raw)), 1)


def _make_steps(route: dict[str, Any]) -> list[str]:
    steps: list[str] = []
    for leg in route.get("legs", []):
        if leg["name"] == "Shelter access road":
            steps.append(f"Arrive at shelter via local access road ({leg['base_time_min']:.0f} min)")
        else:
            steps.append(f"{leg['from_name']} → {leg['to_name']} on {leg['name']} ({leg['base_time_min']:.0f} min)")
    return steps or ["Origin is already at destination"]


def _option(graph: RoutingGraph, start: str, shelter: dict[str, Any], affordable_search: bool = True) -> dict[str, Any] | None:
    recommended = graph.astar_route(start, shelter["id"])
    if not recommended.get("found"):
        return None
    baseline = graph.dijkstra_route(start, shelter["id"]) if affordable_search else recommended
    extra_time = round(recommended["total_time_min"] - baseline.get("total_time_min", recommended["total_time_min"]), 1)
    exposure_reduction = 0.0
    if baseline.get("found") and baseline["hazard_exposure"] > 0:
        exposure_reduction = round(
            100.0 * (baseline["hazard_exposure"] - recommended["hazard_exposure"]) / baseline["hazard_exposure"], 1
        )
    same_route = recommended.get("path") == baseline.get("path")
    if same_route:
        note = "The fastest route is also the safest available; no safer detour was found."
    elif extra_time > 0 and exposure_reduction > 0:
        note = f"Adds {extra_time:.0f} min to cut hazard exposure by {exposure_reduction:.0f}%."
    elif extra_time <= 0 and exposure_reduction > 0:
        note = f"Faster and {exposure_reduction:.0f}% less hazardous than the time-optimal route."
    else:
        note = "Safer passage selected; check local closures before departure."
    shelter_summary = {
        "id": shelter["id"], "name": shelter["name"], "zone_id": shelter["zone_id"],
        "lat": shelter["lat"], "lng": shelter["lng"], "capacity": shelter["capacity"],
        "occupancy": shelter["occupancy"], "available": shelter["capacity"] - shelter["occupancy"],
        "occupancy_pct": shelter["occupancy_pct"], "facilities": shelter.get("facilities", []),
    }
    return {
        "shelter": shelter_summary,
        "algorithm": recommended.get("algorithm"),
        "recommended_route": recommended,
        "baseline_route": baseline,
        "extra_time_min": extra_time,
        "hazard_exposure_reduction_pct": exposure_reduction,
        "same_as_baseline": same_route,
        "tradeoff_note": note,
        "steps": _make_steps(recommended),
        "suitability": _suitability(recommended, shelter),
        "summary": (
            f"Hazard-aware A* selects {shelter['name']} in {recommended['total_time_min']:.0f} min "
            f"({recommended['total_distance_km']:.1f} km, hazard exposure {recommended['hazard_exposure'] * 100:.0f}%)."
        ),
    }


def plan_evacuation(
    zones: list[dict[str, Any]],
    shelters: list[dict[str, Any]],
    edges: list[dict[str, Any]],
    origin_zone_id: str,
    destination_shelter_id: str | None = None,
) -> dict[str, Any]:
    graph = build_graph(zones, shelters, edges)
    if origin_zone_id not in graph.nodes or graph.nodes[origin_zone_id]["kind"] != "zone":
        raise ValueError(f"Unknown origin zone: {origin_zone_id}")

    options: list[dict[str, Any]] = []
    for shelter in shelters:
        if shelter.get("status", "open") != "open":
            continue
        option = _option(graph, origin_zone_id, shelter, affordable_search=True)
        if option is not None:
            options.append(option)
    if not options:
        raise ValueError("No reachable open shelter found from this origin")

    options.sort(key=lambda opt: (opt["suitability"], -opt["recommended_route"]["total_time_min"]), reverse=True)
    chosen = options[0]
    destination_requested = destination_shelter_id
    if destination_shelter_id:
        matching = next((opt for opt in options if opt["shelter"]["id"] == destination_shelter_id), None)
        if matching is None:
            raise ValueError("Selected shelter is not reachable from this origin")
        chosen = matching

    for idx, option in enumerate(options, start=1):
        option["ai_rank"] = idx
    chosen["selected_by_user"] = bool(destination_requested)
    top = options[:4]
    if chosen not in top:
        top = [chosen] + top[:3]
    alternatives = [opt for opt in top if opt["shelter"]["id"] != chosen["shelter"]["id"]][:3]

    return {
        "origin": {
            "id": origin_zone_id, "name": graph.nodes[origin_zone_id]["name"],
            "lat": graph.nodes[origin_zone_id]["lat"], "lng": graph.nodes[origin_zone_id]["lng"],
        },
        "selected": chosen,
        "alternatives": alternatives,
        "top_options": top,
        "generated_at": datetime_now_iso(),
        "assumptions": {
            "hazard_multiplier": HAZARD_MULTIPLIER,
            "heuristic": "Haversine straight-line distance at 60 km/h (admissible)",
            "exposure_formula": "Travel-time-weighted mean edge hazard",
            "closures": [e["name"] for e in edges if e.get("status") == "closed"],
        },
    }


def datetime_now_iso() -> str:
    from datetime import datetime, timezone

    return datetime.now(timezone.utc).isoformat()
