"""Application service: orchestrates state, AI modules and persistence."""
from __future__ import annotations

import copy
import math
import random
import threading
import uuid
from collections import Counter, defaultdict
from datetime import datetime, timedelta, timezone
from typing import Any

from .ai.agents import AGENT_TOPOLOGY, run_agent_workflow
from .ai.allocation import optimize_allocation
from .ai.bayesian import NETWORK_INFO
from .ai.copilot import answer_question
from .ai.fuzzy import TIER_LABELS, evaluate as fuzzy_evaluate
from .ai.knowledge import build_knowledge_graph, derive_inferences
from .ai.llm import get_llm
from .ai.ml_model import get_flood_model
from .ai.retrieval import bm25_search, corpus_stats
from .ai.risk import (
    FLOOD_BN_WEIGHT,
    FLOOD_ML_WEIGHT,
    HAZARD_LABELS,
    risk_band,
    score_zones,
)
from .ai.routing import build_graph, haversine_km, plan_evacuation
from .config import Settings, get_settings
from .seed import (
    HAZARDS,
    MAINTENANCE_AT_BASELINE,
    RESOURCE_TYPES,
    ago,
    build_base_state,
    iso,
    utcnow,
)
from .store import MongoStateStore, StateStore, create_state_store

STATE_VERSION = 1
TIER_RANK = {"P1": 4, "P2": 3, "P3": 2, "P4": 1}
ALLOWED_SENSOR_FIELDS = (
    "rainfall_mm", "tide_m", "wind_kph", "temperature_c", "humidity_pct",
    "soil_moisture", "dryness", "shaking_intensity", "hazmat_plume",
)
VALID_STATUSES = ("open", "assigned", "in_progress", "resolved")


class ServiceError(Exception):
    def __init__(self, detail: str, status_code: int = 400):
        super().__init__(detail)
        self.detail = detail
        self.status_code = status_code


def _parse_dt(value: str | None) -> datetime | None:
    if not value:
        return None
    try:
        dt = datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        return None
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt


def _clip(value: float, low: float, high: float) -> float:
    return max(low, min(high, value))


class DisasterService:
    def __init__(self, settings: Settings | None = None, store: StateStore | MongoStateStore | None = None):
        self.settings = settings or get_settings()
        self.store = store or create_state_store(self.settings)
        self.model = get_flood_model()
        self.llm = get_llm()
        self._lock = threading.RLock()
        state = self.store.load()
        if not state or state.get("version") != STATE_VERSION or "zones" not in state:
            state = self._build_ready_baseline()
            self.store.save(state)
        else:
            self._refresh_dynamic(state)
        self.state: dict[str, Any] = state

    # ------------------------------------------------------------------ setup
    def _build_ready_baseline(self) -> dict[str, Any]:
        state = build_base_state()
        score_zones("flood", state["zones"], previous=None)
        self._set_incident_coords(state)
        self._refresh_dynamic(state)
        state["allocation"] = optimize_allocation(state)
        run = run_agent_workflow(state, use_llm=False)
        if run.get("allocation"):
            state["allocation"] = run["allocation"]
        state["agent_run"] = run
        state["agent_runs_count"] = 1
        state["risk_history"] = self._generate_risk_history(state)
        return state

    def _set_incident_coords(self, state: dict[str, Any]) -> None:
        zones = {z["id"]: z for z in state["zones"]}
        for idx, inc in enumerate(state["incidents"]):
            zone = zones.get(inc["zone_id"])
            if not zone:
                continue
            # Deterministic, small offset so multiple pins in a ward do not overlap.
            angle = (idx * 137.5) % 360
            inc["lat"] = round(float(zone["lat"]) + 0.010 * math.sin(math.radians(angle)), 5)
            inc["lng"] = round(float(zone["lng"]) + 0.012 * math.cos(math.radians(angle)), 5)

    # ------------------------------------------------------------ risk history
    def _generate_risk_history(self, state: dict[str, Any]) -> list[dict[str, Any]]:
        zones = state["zones"]
        scenario = state["scenario"]
        total_pop = sum(int(z["population"]) for z in zones) or 1
        current_mean = sum(float(z["risk_score"]) * int(z["population"]) for z in zones) / total_pop
        severe_now = sum(1 for z in zones if z["risk_level"] == "severe")
        high_now = sum(1 for z in zones if z["risk_level"] in ("severe", "high"))
        active_now = sum(1 for i in state["incidents"] if i["status"] != "resolved")
        rng = random.Random(f"{scenario.get('hazard')}-{scenario.get('id')}-{scenario.get('origin_zone_id')}")
        now_local = datetime.now().astimezone()
        points: list[dict[str, Any]] = []
        for i in range(24):
            frac = i / 23.0
            if i == 23:
                value, severe, high, active = current_mean, severe_now, high_now, active_now
            else:
                curve = 0.46 + 0.54 * (frac ** 1.35)
                wobble = 1.0 + (0.030 * math.sin(i * 0.82 + 0.5) + rng.uniform(-0.016, 0.016)) * (1.0 - 0.7 * frac)
                value = _clip(current_mean * curve * wobble, 0.0, 100.0)
                severe = int(round(severe_now * (frac ** 1.55) + 0.45 * math.sin(i * 0.7))) if severe_now else 0
                high = int(round(high_now * (frac ** 1.25) + 0.5 * math.cos(i * 0.55))) if high_now else 0
                active = int(round(active_now * (0.35 + 0.65 * frac)))
                severe = max(0, min(severe_now, severe)) if frac < 1 else severe_now
                high = max(severe, min(high_now, high))
                active = max(1 if active_now else 0, min(active_now, active))
            ts = now_local - timedelta(hours=23 - i)
            points.append({
                "ts": ts.isoformat(),
                "label": ts.strftime("%H:%M"),
                "risk": round(value, 1),
                "severe_zones": severe,
                "high_zones": high,
                "incidents": active,
            })
        return points

    # ---------------------------------------------------------- dynamic fields
    def _refresh_dynamic(self, state: dict[str, Any]) -> None:
        zone_by_id = {z["id"]: z for z in state["zones"]}
        now = utcnow()
        for inc in state.get("incidents", []):
            zone = zone_by_id.get(inc["zone_id"])
            vuln = float(zone["vulnerability_index"]) if zone else 0.5
            fuzz = fuzzy_evaluate(inc, vulnerability_index=vuln, now=now)
            inc["fuzzy_triage"] = fuzz
            inc["priority_score"] = fuzz["score"]
            inc["priority_tier"] = fuzz["tier"]
            inc["priority_label"] = fuzz["tier_label"]
            inc["sla_minutes"] = fuzz["sla_minutes"]
            reported = _parse_dt(inc.get("reported_at") or inc.get("created_at"))
            if reported:
                inc["sla_due_at"] = iso(reported + timedelta(minutes=fuzz["sla_minutes"]))
        zones = state["zones"]
        total_pop = sum(z["population"] for z in zones) or 1
        state["_composite_risk"] = round(sum(z["risk_score"] * z["population"] for z in zones) / total_pop, 1)

    def _sorted_incidents(self, state: dict[str, Any]) -> list[dict[str, Any]]:
        unresolved = [i for i in state["incidents"] if i["status"] != "resolved"]
        resolved = [i for i in state["incidents"] if i["status"] == "resolved"]
        unresolved.sort(key=lambda i: (-TIER_RANK.get(i.get("priority_tier", "P3"), 0), -i.get("priority_score", 0.0), i.get("reported_at", "")))
        resolved.sort(key=lambda i: i.get("resolved_at") or "", reverse=True)
        return [copy.deepcopy(i) for i in unresolved + resolved]

    def _compute_kpis(self, state: dict[str, Any]) -> dict[str, Any]:
        zones = state["zones"]
        incidents = state["incidents"]
        resources = state["resources"]
        shelters = state["shelters"]
        allocation = state.get("allocation") or {}
        active = [i for i in incidents if i["status"] != "resolved"]
        total_pop = sum(int(z["population"]) for z in zones)
        high_risk_pop = sum(int(z["population"]) for z in zones if z["risk_level"] in ("severe", "high"))
        evac_pop = sum(int(z["population"]) for z in zones if z.get("evacuation_recommended"))
        top_zone = max(zones, key=lambda z: z["risk_score"]) if zones else None
        capacity = sum(int(s["capacity"]) for s in shelters)
        occupancy = sum(int(s["occupancy"]) for s in shelters)
        alloc_summary = allocation.get("summary", {}) if allocation else {}
        return {
            "active_incidents": len(active),
            "critical_incidents": sum(1 for i in active if i.get("priority_tier") == "P1"),
            "urgent_incidents": sum(1 for i in active if i.get("priority_tier") == "P2"),
            "open_incidents": sum(1 for i in active if i["status"] == "open"),
            "in_progress_incidents": sum(1 for i in active if i["status"] in ("assigned", "in_progress")),
            "resolved_incidents": sum(1 for i in incidents if i["status"] == "resolved"),
            "total_population": total_pop,
            "population_at_risk": high_risk_pop,
            "population_at_risk_pct": round(100.0 * high_risk_pop / total_pop, 1) if total_pop else 0.0,
            "evacuation_population": evac_pop,
            "severe_zones": sum(1 for z in zones if z["risk_level"] == "severe"),
            "high_zones": sum(1 for z in zones if z["risk_level"] == "high"),
            "moderate_zones": sum(1 for z in zones if z["risk_level"] == "moderate"),
            "low_zones": sum(1 for z in zones if z["risk_level"] == "low"),
            "top_risk_zone": {
                "id": top_zone["id"], "name": top_zone["name"], "risk_score": top_zone["risk_score"],
                "risk_level": top_zone["risk_level"],
            } if top_zone else None,
            "composite_risk": state.get("_composite_risk", 0.0),
            "resources_total": len(resources),
            "resources_available": sum(1 for r in resources if r["status"] == "available"),
            "resources_deployed": sum(1 for r in resources if r["status"] == "deployed"),
            "resources_maintenance": sum(1 for r in resources if r["status"] == "maintenance"),
            "shelter_capacity": capacity,
            "shelter_occupancy": occupancy,
            "shelter_available": capacity - occupancy,
            "shelter_occupancy_pct": round(100.0 * occupancy / capacity, 1) if capacity else 0.0,
            "shelters_open": sum(1 for s in shelters if s.get("status") == "open"),
            "shelters_high_occupancy": sum(1 for s in shelters if s["occupancy_pct"] >= 70),
            "active_alerts": sum(1 for a in state["alerts"] if a.get("status") == "active"),
            "avg_priority_score": round(sum(i.get("priority_score", 0.0) for i in active) / len(active), 1) if active else 0.0,
            "allocation_status": allocation.get("status"),
            "allocation_coverage_pct": alloc_summary.get("coverage_pct"),
            "allocation_units": alloc_summary.get("units_assigned", 0),
            "allocation_avg_eta_min": alloc_summary.get("avg_eta_min"),
        }

    def _payload(self) -> dict[str, Any]:
        state = self.state
        allocation = state.get("allocation")
        ml_info = self.model.info()
        return {
            "version": state.get("version", STATE_VERSION),
            "generated_at": iso(),
            "scenario": copy.deepcopy(state["scenario"]),
            "zones": copy.deepcopy(sorted(state["zones"], key=lambda z: z["risk_score"], reverse=True)),
            "incidents": self._sorted_incidents(state),
            "resources": copy.deepcopy(state["resources"]),
            "shelters": copy.deepcopy(sorted(state["shelters"], key=lambda s: s["occupancy_pct"], reverse=True)),
            "hospitals": copy.deepcopy(state["hospitals"]),
            "edges": copy.deepcopy(state["edges"]),
            "alerts": copy.deepcopy(state["alerts"]),
            "activity": copy.deepcopy(state.get("activity", [])[:40]),
            "risk_history": copy.deepcopy(state.get("risk_history", [])),
            "allocation": copy.deepcopy(allocation),
            "dispatches": copy.deepcopy(state.get("dispatches", [])),
            "agent_run": copy.deepcopy(state.get("agent_run")),
            "agent_runs_count": state.get("agent_runs_count", 0),
            "agent_topology": copy.deepcopy(AGENT_TOPOLOGY),
            "knowledge_graph": build_knowledge_graph(state),
            "kpis": self._compute_kpis(state),
            "model_info": {
                "name": "Sentinel Adaptive Risk & Response Intelligence",
                "ml": {
                    "name": ml_info["name"], "version": ml_info["version"], "type": ml_info["type"],
                    "metrics": ml_info["metrics"],
                    "feature_count": len(ml_info["feature_importance"]),
                    "trained_at": ml_info["trained_at"],
                },
                "bayesian": {
                    "name": NETWORK_INFO["name"], "inference": NETWORK_INFO["inference"],
                    "nodes": len(NETWORK_INFO["nodes"]), "edges": len(NETWORK_INFO["edges"]),
                },
                "fuzzy": {"name": "Mamdani triage FIS", "rules": 27, "inputs": 3, "output_sets": 4},
                "ensemble": {"flood_bn_weight": FLOOD_BN_WEIGHT, "flood_ml_weight": FLOOD_ML_WEIGHT},
                "llm": self.llm.status(),
                "corpus": corpus_stats(),
            },
            "llm_status": self.llm.status(),
        }

    def _touch(self, state: dict[str, Any]) -> None:
        state["updated_at"] = iso()

    def _add_activity(self, state: dict[str, Any], type_: str, severity: str, title: str, description: str) -> None:
        state.setdefault("activity", []).insert(0, {
            "id": f"act-{uuid.uuid4().hex[:8]}", "ts": iso(), "type": type_, "severity": severity,
            "title": title, "description": description,
        })
        state["activity"] = state["activity"][:60]

    def _save(self, state: dict[str, Any] | None = None) -> None:
        state = state or self.state
        self._touch(state)
        self.store.save(state)

    # ------------------------------------------------------------- read models
    def get_state(self) -> dict[str, Any]:
        with self._lock:
            self._refresh_dynamic(self.state)
            return self._payload()

    def analytics(self) -> dict[str, Any]:
        with self._lock:
            self._refresh_dynamic(self.state)
            state = self.state
            zones = state["zones"]
            incidents = state["incidents"]
            resources = state["resources"]
            shelters = state["shelters"]
            resource_types: list[dict[str, Any]] = []
            for rtype, meta in RESOURCE_TYPES.items():
                units = [r for r in resources if r["type"] == rtype]
                if not units:
                    continue
                available = sum(1 for r in units if r["status"] == "available")
                deployed = sum(1 for r in units if r["status"] == "deployed")
                maintenance = sum(1 for r in units if r["status"] == "maintenance")
                resource_types.append({
                    "type": rtype, "label": meta["label"], "short": meta["short"],
                    "total": len(units), "available": available, "deployed": deployed, "maintenance": maintenance,
                    "avg_readiness": round(sum(float(r["readiness"]) for r in units) / len(units), 2),
                    "available_pct": round(100.0 * available / len(units), 1),
                })
            tier_mix = Counter(i.get("priority_tier", "P3") for i in incidents if i["status"] != "resolved")
            hazard_mix_counter = Counter(i.get("hazard", "flood") for i in incidents)
            hazard_mix = [
                {"hazard": key, "label": HAZARDS.get(key, {}).get("short", key.title()), "value": count}
                for key, count in hazard_mix_counter.most_common()
            ]
            inferences = derive_inferences(state)
            category_counts = Counter(inf["category"] for inf in inferences)
            ml_info = self.model.info()
            scatter = [
                {
                    "id": z["id"], "name": z["name"], "population": z["population"], "density": z["density"],
                    "risk_score": z["risk_score"], "risk_level": z["risk_level"],
                    "vulnerability": z["vulnerability_index"], "ml_flood_prob": round(z["ml_flood_prob"] * 100, 1),
                    "bn_prob": round(z["bn_prob"] * 100, 1),
                }
                for z in zones
            ]
            return {
                "generated_at": iso(),
                "scenario": copy.deepcopy(state["scenario"]),
                "risk_trend": copy.deepcopy(state.get("risk_history", [])),
                "zone_ranking": [
                    {
                        "id": z["id"], "name": z["name"], "risk_score": z["risk_score"], "risk_level": z["risk_level"],
                        "risk_label": z["risk_label"], "population": z["population"], "vulnerability_index": z["vulnerability_index"],
                        "bn_prob": z["bn_prob"], "ml_flood_prob": z["ml_flood_prob"], "confidence": z["confidence"],
                        "factor_contributions": z["factor_contributions"], "drivers": z["drivers"],
                    }
                    for z in sorted(zones, key=lambda z: z["risk_score"], reverse=True)
                ],
                "risk_distribution": {
                    "severe": sum(1 for z in zones if z["risk_level"] == "severe"),
                    "high": sum(1 for z in zones if z["risk_level"] == "high"),
                    "moderate": sum(1 for z in zones if z["risk_level"] == "moderate"),
                    "low": sum(1 for z in zones if z["risk_level"] == "low"),
                },
                "scatter": scatter,
                "resource_readiness": resource_types,
                "shelter_utilization": [
                    {"id": s["id"], "name": s["name"], "zone_id": s["zone_id"], "capacity": s["capacity"],
                     "occupancy": s["occupancy"], "available": s["available"], "occupancy_pct": s["occupancy_pct"]}
                    for s in sorted(shelters, key=lambda s: s["occupancy_pct"], reverse=True)
                ],
                "incident_mix": hazard_mix,
                "tier_mix": [{"tier": t, "value": tier_mix.get(t, 0)} for t in ("P1", "P2", "P3", "P4")],
                "ml_model": {
                    "name": ml_info["name"], "version": ml_info["version"], "type": ml_info["type"],
                    "metrics": ml_info["metrics"], "feature_importance": ml_info["feature_importance"],
                    "calibration": ml_info["calibration"], "weights": ml_info["weights"], "bias": ml_info["bias"],
                    "trained_at": ml_info["trained_at"],
                },
                "bayesian_network": NETWORK_INFO,
                "knowledge": {
                    "rule_count": 15, "active_inferences": len(inferences),
                    "by_category": [{"category": k, "count": v} for k, v in category_counts.most_common()],
                    "top_inferences": [
                        {"rule_id": i["rule_id"], "name": i["name"], "severity": i["severity"],
                         "conclusion": i["conclusion"], "confidence": i["confidence"]}
                        for i in inferences[:5]
                    ],
                    "graph": build_knowledge_graph(state),
                },
                "ensemble": {"flood_bn_weight": FLOOD_BN_WEIGHT, "flood_ml_weight": FLOOD_ML_WEIGHT},
                "corpus": corpus_stats(),
            }

    # ---------------------------------------------------------------- incidents
    def _find_incident(self, state: dict[str, Any], incident_id: str) -> dict[str, Any]:
        inc = next((i for i in state["incidents"] if i["id"] == incident_id), None)
        if not inc:
            raise ServiceError(f"Incident {incident_id} not found", 404)
        return inc

    def _allocate_incident_coords(self, state: dict[str, Any], incident: dict[str, Any], index: int) -> None:
        zone = next((z for z in state["zones"] if z["id"] == incident["zone_id"]), None)
        if not zone:
            incident["lat"], incident["lng"] = 19.076, 72.8777
            return
        angle = (index * 137.5 + 33) % 360
        incident["lat"] = round(float(zone["lat"]) + 0.010 * math.sin(math.radians(angle)), 5)
        incident["lng"] = round(float(zone["lng"]) + 0.012 * math.cos(math.radians(angle)), 5)

    def create_incident(self, payload: dict[str, Any]) -> dict[str, Any]:
        with self._lock:
            state = self.state
            zone = next((z for z in state["zones"] if z["id"] == payload.get("zone_id")), None)
            if not zone:
                raise ServiceError("Unknown zone_id", 422)
            hazard = payload.get("hazard") or state["scenario"]["hazard"]
            if hazard not in HAZARDS:
                raise ServiceError("Unknown hazard", 422)
            required = payload.get("required_resources") or self._default_capabilities(hazard, payload)
            required = [r for r in required if r in RESOURCE_TYPES]
            if not required:
                required = self._default_capabilities(hazard, payload)
            numbers = []
            for inc in state["incidents"]:
                try:
                    numbers.append(int(inc["id"].split("-")[1]))
                except (ValueError, IndexError):
                    continue
            next_num = (max(numbers) if numbers else 2400) + 1
            incident_id = f"INC-{next_num}"
            now = iso()
            reported_at = payload.get("reported_at") or now
            incident = {
                "id": incident_id,
                "title": str(payload["title"]).strip(),
                "description": str(payload.get("description") or "").strip(),
                "hazard": hazard,
                "zone_id": zone["id"],
                "location_detail": str(payload.get("location_detail") or f"{zone['name']} — reported location").strip(),
                "severity": payload.get("severity", "medium"),
                "status": "open",
                "people_affected": int(payload.get("people_affected") or 0),
                "trapped": int(payload.get("trapped") or 0),
                "injuries": int(payload.get("injuries") or 0),
                "water_depth_m": float(payload["water_depth_m"]) if payload.get("water_depth_m") not in (None, "") else None,
                "source": payload.get("source") or "operator_entry",
                "reported_at": reported_at,
                "created_at": now,
                "updated_at": now,
                "resolved_at": None,
                "required_resources": required,
                "assigned_units": [],
                "ai_analysis": None,
                "timeline": [
                    {"at": reported_at, "event": "Incident logged by duty operator", "actor": "Operations Cell"},
                ],
                "priority_score": 0.0,
                "priority_tier": "P3",
                "priority_label": "Priority",
                "sla_minutes": 60,
            }
            state["incidents"].append(incident)
            self._allocate_incident_coords(state, incident, len(state["incidents"]) - 1)
            self._refresh_dynamic(state)
            state["allocation"] = optimize_allocation(state)
            self._add_activity(
                state, "incident",
                "critical" if incident["priority_tier"] == "P1" else "warning" if incident["priority_tier"] == "P2" else "info",
                f"New incident {incident_id}: {incident['title']}",
                f"Logged in {zone['name']} · AI triage {incident['priority_tier']} ({incident['priority_score']:.0f}/100).",
            )
            self._save(state)
            return {"state": self._payload(), "incident": copy.deepcopy(incident)}

    @staticmethod
    def _default_capabilities(hazard: str, inc: dict[str, Any]) -> list[str]:
        trapped = int(inc.get("trapped") or 0)
        depth = float(inc.get("water_depth_m") or 0.0)
        if hazard == "flood":
            if trapped or depth >= 1.0:
                return ["boat", "medical", "sar"]
            if depth >= 0.5:
                return ["engineering", "police"]
            return ["police"]
        if hazard == "cyclone":
            return ["sar", "medical", "engineering"]
        if hazard == "earthquake":
            return ["sar", "sar" if trapped > 3 else "medical", "medical", "fire"] if trapped else ["sar", "medical", "fire"]
        if hazard == "landslide":
            return ["sar", "medical", "engineering"]
        if hazard == "wildfire":
            return ["fire", "medical", "police"]
        return ["hazmat", "fire", "medical"]

    def analyze_incident(self, incident_id: str) -> dict[str, Any]:
        with self._lock:
            state = self.state
            inc = self._find_incident(state, incident_id)
            self._refresh_dynamic(state)
            fuzz = inc["fuzzy_triage"]
            zone = next((z for z in state["zones"] if z["id"] == inc["zone_id"]), None)
            zone_name = zone["name"] if zone else inc["zone_id"]
            allocation = state.get("allocation") or {}
            assignments = [a for a in allocation.get("assignments", []) if a["incident_id"] == incident_id]
            gap = next((g for g in allocation.get("gaps", []) if g["incident_id"] == incident_id), None)
            inferences = derive_inferences(state)
            relevant_rules = [
                inf for inf in inferences
                if inf.get("incident_id") == incident_id
                or (inc["zone_id"] in inf.get("zone_ids", []) and inf["rule_id"] in ("R01", "R03", "R04", "R07", "R08", "R10", "R12", "R13", "R14"))
            ]
            inputs = fuzz["inputs"]
            required_counts = Counter(inc.get("required_resources", []))
            units_by_type: dict[str, list[dict[str, Any]]] = defaultdict(list)
            for a in assignments:
                units_by_type[a["required_type"]].append(a)
            existing_by_type: dict[str, list[dict[str, Any]]] = defaultdict(list)
            for u in inc.get("assigned_units", []):
                existing_by_type[u.get("type", "")].append(u)
            resource_needs: list[dict[str, Any]] = []
            for rtype, qty in required_counts.items():
                assigned_here = units_by_type.get(rtype, [])
                existing_here = existing_by_type.get(rtype, [])
                shortfall = max(0, qty - len(assigned_here) - len(existing_here))
                resource_needs.append({
                    "type": rtype, "label": RESOURCE_TYPES.get(rtype, {}).get("label", rtype.title()), "quantity": qty,
                    "recommended_units": [
                        {"id": a["resource_id"], "name": a["resource_name"], "eta_min": a["eta_min"], "from": a["base_zone_name"]}
                        for a in assigned_here
                    ],
                    "on_scene_units": [{"id": u.get("resource_id"), "name": u.get("name")} for u in existing_here],
                    "shortfall": shortfall,
                })
            contributing: list[dict[str, Any]] = [
                {"label": "Life threat", "value": f"{inputs['life_threat']:.1f}/10",
                 "detail": f"{inc.get('trapped', 0)} trapped · {inc.get('injuries', 0)} injured · declared {inc.get('severity')}"},
                {"label": "Population impact", "value": f"{inputs['population_impact']:.1f}/10",
                 "detail": f"{inc.get('people_affected', 0)} people affected"},
                {"label": "Time pressure", "value": f"{inputs['time_pressure']:.1f}/10",
                 "detail": f"{inputs['elapsed_minutes']:.0f} min elapsed since report"},
            ]
            if zone:
                for factor in sorted(zone.get("factor_contributions", []), key=lambda f: f["impact_points"], reverse=True)[:2]:
                    contributing.append({
                        "label": factor["label"], "value": f"{factor['impact_points']:+.1f} pts",
                        "detail": factor["evidence"],
                    })

            actions: list[str] = []
            req_labels = ", ".join(RESOURCE_TYPES.get(r, {}).get("short", r) for r in inc.get("required_resources", []))
            if inc.get("trapped", 0) > 0:
                actions.append(f"Rescue-first: reach and evacuate the {inc['trapped']} trapped people before secondary tasks; confirm safe access for {req_labels}.")
            else:
                actions.append(f"Establish scene command and confirm the {req_labels} package is en route to {inc.get('location_detail') or zone_name}.")
            hazard = inc.get("hazard", "flood")
            if hazard == "flood":
                actions.append("Isolate electricity to inundated structures and keep boat-based access open; do not enter moving water above knee height without a tether.")
            elif hazard == "industrial":
                actions.append("Set hot/warm/cold zones, approach upwind and contain contaminated runoff before it enters downstream drains.")
            elif hazard == "earthquake":
                actions.append("Cordon the collapse footprint, watch for aftershocks and complete rapid structural triage before re-entry.")
            elif hazard == "landslide":
                actions.append("Post slope lookouts and keep rescue teams out of the runout path until the slope is monitored.")
            elif hazard == "wildfire":
                actions.append("Position crews upwind, keep an escape route open and evacuate the downwind interface fringe first.")
            elif hazard == "cyclone":
                actions.append("Suspend outside operations if sustained wind exceeds 90 km/h and move casualties to an inland shelter.")
            if assignments:
                unit_text = ", ".join(f"{a['resource_name']} (ETA {a['eta_min']:.0f} min)" for a in assignments)
                actions.append(f"Dispatch recommended package: {unit_text}.")
            elif gap:
                miss = ", ".join(m["label"] for m in gap["missing_types"])
                actions.append(f"Capability gap for {miss}: request mutual-aid support now and re-task the nearest eligible unit.")
            elif inc.get("assigned_units"):
                actions.append("Maintain current unit tasking and confirm scene arrival status.")
            for rule in relevant_rules:
                if len(actions) >= 5:
                    break
                if rule["rule_id"] in ("R01", "R02", "R11"):
                    continue
                if rule["action"] not in actions:
                    actions.append(f"{rule['rule_id']} — {rule['action']}")
            if zone and zone.get("evacuation_recommended") and len(actions) < 6:
                actions.append(f"Coordinate with the evacuation plan for {zone['name']} (risk {zone['risk_score']:.0f}/100); stage evacuees at an open shelter.")
            actions = actions[:6]

            tier = fuzz["tier"]
            summary = (
                f"{incident_id} is triaged {tier} · {fuzz['tier_label']} at {fuzz['score']:.0f}/100 with a {fuzz['sla_minutes']}-minute response target. "
                f"Life threat is {inputs['life_threat']:.1f}/10 ({inc.get('trapped', 0)} trapped, {inc.get('injuries', 0)} injured), "
                f"population impact {inputs['population_impact']:.1f}/10 and time pressure {inputs['time_pressure']:.1f}/10. "
                + (f"{zone_name} is at {zone['risk_score']:.0f}/100 ({zone['risk_label']}) composite risk, which raises scene safety requirements. " if zone else "")
                + (f"The optimiser has matched {len(assignments)} unit(s) to this incident." if assignments else ("A capability gap remains for this incident." if gap else "Existing unit tasking is being maintained."))
            )
            analysis = {
                "summary": summary,
                "priority_score": fuzz["score"],
                "priority_tier": tier,
                "priority_label": fuzz["tier_label"],
                "sla_minutes": fuzz["sla_minutes"],
                "fuzzy": fuzz,
                "contributing_factors": contributing,
                "resource_needs": resource_needs,
                "assigned_package": [
                    {"resource_id": a["resource_id"], "name": a["resource_name"], "eta_min": a["eta_min"], "from": a["base_zone_name"]}
                    for a in assignments
                ],
                "capability_gap": gap,
                "recommended_actions": actions,
                "rules_fired": [
                    {"rule_id": r["rule_id"], "name": r["name"], "conclusion": r["conclusion"], "action": r["action"],
                     "confidence": r["confidence"], "severity": r["severity"]}
                    for r in relevant_rules[:5]
                ],
                "risk_context": {
                    "zone_id": zone["id"], "zone_name": zone["name"], "risk_score": zone["risk_score"],
                    "risk_level": zone["risk_level"], "risk_label": zone["risk_label"], "confidence": zone["confidence"],
                    "hazard_prob": zone["hazard_prob"], "casualty_prob": zone["casualty_prob"], "infra_prob": zone["infra_prob"],
                    "ml_flood_prob": zone["ml_flood_prob"], "drivers": zone["drivers"],
                    "factor_contributions": zone["factor_contributions"],
                } if zone else None,
                "confidence": round(0.9 + 0.03 * float(zone["sensor_quality"]) if zone else 0.9, 3),
                "method": "Mamdani fuzzy triage + forward-chaining rules + route-aware dispatch preview",
                "generated_at": iso(),
            }
            inc["ai_analysis"] = analysis
            inc["updated_at"] = iso()
            inc["timeline"].append({"at": iso(), "event": f"AI triage completed — {tier} {fuzz['tier_label']} ({fuzz['score']:.0f}/100)", "actor": "Risk Analyst Agent"})
            if inc["status"] == "open":
                state["allocation"] = optimize_allocation(state)
            self._add_activity(
                state, "ai", "info", f"AI triage completed for {incident_id}",
                f"{tier} · {fuzz['tier_label']} ({fuzz['score']:.0f}/100), SLA {fuzz['sla_minutes']} min.",
            )
            self._save(state)
            return {"state": self._payload(), "analysis": copy.deepcopy(analysis)}

    def update_incident_status(self, incident_id: str, status: str, note: str | None = None) -> dict[str, Any]:
        if status not in VALID_STATUSES:
            raise ServiceError(f"status must be one of {', '.join(VALID_STATUSES)}", 422)
        with self._lock:
            state = self.state
            inc = self._find_incident(state, incident_id)
            previous = inc["status"]
            if previous == status and not note:
                return {"state": self._payload(), "incident": copy.deepcopy(inc)}
            now = iso()
            inc["status"] = status
            inc["updated_at"] = now
            if status == "resolved":
                inc["resolved_at"] = now
                freed: list[str] = []
                for unit in inc.get("assigned_units", []):
                    resource = next((r for r in state["resources"] if r["id"] == unit.get("resource_id")), None)
                    if resource and resource.get("assigned_incident") == incident_id:
                        resource["status"] = "available"
                        resource["assigned_incident"] = None
                        freed.append(resource["name"])
                event = "Incident resolved — scene closed" + (f"; released {', '.join(freed)}" if freed else "")
                inc.setdefault("timeline", []).append({"at": now, "event": event, "actor": "Duty Commander"})
                self._add_activity(state, "incident", "success", f"{incident_id} resolved",
                                   f"{inc['title']} closed. {len(freed)} unit(s) returned to available pool.")
            else:
                inc["resolved_at"] = None
                label = {"open": "re-opened / queued", "assigned": "assigned for response", "in_progress": "marked in progress"}[status]
                event = f"Status changed to {status.replace('_', ' ')} ({label})"
                if note:
                    event += f" — {note}"
                inc.setdefault("timeline", []).append({"at": now, "event": event, "actor": "Duty Commander"})
                self._add_activity(state, "incident", "info", f"{incident_id} {label}", note or inc["title"])
            self._refresh_dynamic(state)
            state["allocation"] = optimize_allocation(state)
            self._save(state)
            return {"state": self._payload(), "incident": copy.deepcopy(inc)}

    # ---------------------------------------------------------------- planner
    def optimize(self) -> dict[str, Any]:
        with self._lock:
            state = self.state
            self._refresh_dynamic(state)
            allocation = optimize_allocation(state)
            state["allocation"] = allocation
            self._add_activity(
                state, "planner", "info", "Tactical planner re-optimised dispatch",
                f"{allocation['summary']['units_assigned']} units matched · {allocation['summary']['coverage_pct']:.0f}% weighted coverage · avg ETA {allocation['summary']['avg_eta_min']:.0f} min.",
            )
            self._save(state)
            return {"state": self._payload(), "allocation": copy.deepcopy(allocation)}

    def approve_allocation(self) -> dict[str, Any]:
        with self._lock:
            state = self.state
            self._refresh_dynamic(state)
            allocation = state.get("allocation")
            if not allocation:
                raise ServiceError("No allocation plan exists. Run the tactical planner first.", 400)
            if allocation.get("status") == "approved":
                raise ServiceError("This allocation plan has already been approved.", 409)
            if not allocation.get("assignments"):
                raise ServiceError("The current plan has no units to dispatch.", 400)
            dispatched: list[dict[str, Any]] = []
            now = iso()
            incident_ids: set[str] = set()
            for assignment in allocation["assignments"]:
                resource = next((r for r in state["resources"] if r["id"] == assignment["resource_id"]), None)
                inc = next((i for i in state["incidents"] if i["id"] == assignment["incident_id"]), None)
                if not resource or not inc or resource["status"] != "available":
                    continue
                resource["status"] = "deployed"
                resource["assigned_incident"] = inc["id"]
                if inc["status"] == "open":
                    inc["status"] = "assigned"
                inc["updated_at"] = now
                if not any(u.get("resource_id") == resource["id"] for u in inc.get("assigned_units", [])):
                    inc.setdefault("assigned_units", []).append({
                        "resource_id": resource["id"], "name": resource["name"], "type": resource["type"],
                        "eta_min": assignment["eta_min"],
                    })
                inc.setdefault("timeline", []).append({
                    "at": now,
                    "event": f"{resource['name']} ({resource['id']}) dispatched — ETA {assignment['eta_min']:.0f} min",
                    "actor": "Tactical Planner",
                })
                record = {
                    "id": f"DSP-{uuid.uuid4().hex[:6].upper()}", "resource_id": resource["id"],
                    "resource_name": resource["name"], "resource_type": resource["type"],
                    "incident_id": inc["id"], "incident_title": inc["title"], "eta_min": assignment["eta_min"],
                    "dispatched_at": now, "status": "en_route",
                }
                state.setdefault("dispatches", []).insert(0, record)
                dispatched.append(record)
                incident_ids.add(inc["id"])
            allocation["status"] = "approved"
            allocation["approved_at"] = now
            allocation["dispatched_count"] = len(dispatched)
            self._add_activity(
                state, "dispatch", "warning", f"Dispatch approved: {len(dispatched)} units committed",
                f"{len(incident_ids)} incident(s) receiving resources; ETAs computed with hazard-aware A*.",
            )
            self._save(state)
            return {"state": self._payload(), "allocation": copy.deepcopy(allocation), "dispatched": dispatched}

    # ------------------------------------------------------------------ routes
    def plan_routes(self, origin_zone_id: str, destination_shelter_id: str | None = None) -> dict[str, Any]:
        with self._lock:
            self._refresh_dynamic(self.state)
            try:
                return plan_evacuation(self.state["zones"], self.state["shelters"], self.state["edges"],
                                       origin_zone_id, destination_shelter_id)
            except ValueError as exc:
                raise ServiceError(str(exc), 422) from exc

    # ------------------------------------------------------------------ agents
    def run_agents(self) -> dict[str, Any]:
        with self._lock:
            state = self.state
            self._refresh_dynamic(state)
            state["allocation"] = optimize_allocation(state)
            run = run_agent_workflow(state, use_llm=True)
            if run.get("allocation"):
                state["allocation"] = run["allocation"]
            state["agent_run"] = run
            state["agent_runs_count"] = state.get("agent_runs_count", 0) + 1
            self._add_activity(
                state, "ai", "info", "Multi-agent assessment completed",
                f"{len(run.get('trace', []))} agents · {run.get('duration_ms', 0)} ms · mode {run.get('llm_mode')} · {run['brief'].get('priority_actions', []) and len(run['brief']['priority_actions'])} priority actions.",
            )
            self._save(state)
            return {"state": self._payload(), "agent_run": copy.deepcopy(run)}

    # ----------------------------------------------------------------- copilot
    def chat(self, question: str) -> dict[str, Any]:
        with self._lock:
            self._refresh_dynamic(self.state)
            if not question or not question.strip():
                raise ServiceError("Question must not be empty", 422)
            return answer_question(question, self.state)

    # -------------------------------------------------------------- simulation
    def reset(self) -> dict[str, Any]:
        with self._lock:
            self.state = self._build_ready_baseline()
            self.store.save(self.state)
            return {"state": self._payload()}

    def _apply_hazard_event(self, base: dict[str, Any], hazard: str, origin: dict[str, Any], intensity: float) -> dict[str, Any]:
        zones = base["zones"]
        I = intensity / 100.0
        scale = {"flood": 10.0, "cyclone": 18.0, "earthquake": 14.0, "landslide": 8.0, "wildfire": 9.0, "industrial": 8.0}[hazard]
        for zone in zones:
            dist = haversine_km(origin["lat"], origin["lng"], zone["lat"], zone["lng"])
            falloff = math.exp(-((dist / scale) ** 2))
            zone["sim_influence"] = round(falloff, 3)
            if hazard == "flood":
                influence = 0.25 + 0.75 * falloff
                zone["rainfall_mm"] = round(zone["rainfall_mm"] + 88.0 * I * influence, 1)
                zone["tide_m"] = round(min(6.2, zone["tide_m"] + 1.7 * I * (0.30 + 0.70 * falloff)), 2)
                zone["soil_moisture"] = round(min(1.0, zone["soil_moisture"] + 0.08 * I * influence), 2)
            elif hazard == "cyclone":
                zone["wind_kph"] = round(zone["wind_kph"] + 175.0 * I * falloff, 1)
                zone["rainfall_mm"] = round(zone["rainfall_mm"] + 60.0 * I * (0.10 + 0.90 * falloff), 1)
                zone["tide_m"] = round(min(6.6, zone["tide_m"] + 2.8 * I * (0.15 + 0.85 * falloff)), 2)
                zone["humidity_pct"] = round(min(98.0, zone["humidity_pct"] + 5.0 * I * falloff), 1)
                zone["temperature_c"] = round(zone["temperature_c"] - 2.0 * I * falloff, 1)
            elif hazard == "earthquake":
                zone["shaking_intensity"] = round(min(12.0, zone["shaking_intensity"] + 9.0 * I * falloff), 2)
            elif hazard == "landslide":
                influence = 0.15 + 0.85 * falloff
                zone["rainfall_mm"] = round(zone["rainfall_mm"] + 110.0 * I * influence, 1)
                zone["soil_moisture"] = round(min(1.0, zone["soil_moisture"] + 0.16 * I * (0.35 + 0.65 * falloff)), 2)
            elif hazard == "wildfire":
                influence = max(falloff, 0.30)
                zone["temperature_c"] = round(zone["temperature_c"] + 14.5 * I * influence, 1)
                zone["humidity_pct"] = round(max(16.0, zone["humidity_pct"] - 52.0 * I * max(falloff, 0.35)), 1)
                zone["wind_kph"] = round(zone["wind_kph"] + 42.0 * I * max(falloff, 0.25), 1)
                zone["dryness"] = round(min(1.0, zone["dryness"] + 0.84 * I * (0.35 + 0.65 * falloff)), 2)
                zone["soil_moisture"] = round(max(0.12, zone["soil_moisture"] - 0.46 * I * falloff), 2)
            else:  # industrial
                zone["hazmat_plume"] = round(min(1.0, zone["hazmat_plume"] + 0.94 * I * falloff), 2)
                zone["wind_kph"] = round(zone["wind_kph"] + 14.0 * I * falloff, 1)
                zone["rainfall_mm"] = round(zone["rainfall_mm"] + 12.0 * I * (0.25 + 0.75 * falloff), 1)
            zone["sensors_updated_at"] = iso()
        return base

    def _sim_incidents(self, hazard: str, origin: dict[str, Any], second: dict[str, Any], intensity: float) -> list[dict[str, Any]]:
        I = intensity / 100.0
        o, s = origin["name"], second["name"]
        injured_base = max(1, int(round(3 + 12 * I)))
        trapped_base = max(2, int(round(3 + 14 * I)))
        if hazard == "flood":
            raw = [
                dict(title=f"Flash inundation — {trapped_base} residents trapped in {o}", severity="critical",
                     description=f"A cloudburst cell has submerged ground-floor homes in {o}. {trapped_base} residents, including children and older adults, are on rooftops. Water is rising at roughly 15 cm per hour and the approach lane is impassable.",
                     location_detail=f"Low-lying colony, {o}", people_affected=int(90 + 150 * I), trapped=trapped_base, injuries=max(2, int(4 + 7 * I)),
                     water_depth_m=round(1.0 + 0.7 * I, 1), required_resources=["boat", "boat", "medical", "sar"], minutes_ago=6),
                dict(title=f"Creek overflow strands commuters in {s}", severity="high",
                     description=f"Floodwater from the creek has surrounded two buses and stalled traffic in {s}. Passengers are safe on the upper deck for now, but the water level is climbing.",
                     location_detail=f"Creek-side arterial, {s}", people_affected=int(70 + 50 * I), trapped=0, injuries=max(0, int(1 + 3 * I)),
                     water_depth_m=round(0.7 + 0.5 * I, 1), required_resources=["boat", "police", "engineering"], minutes_ago=11),
                dict(title=f"Substation inundated — power risk in {o}", severity="high",
                     description=f"Floodwater has entered a distribution substation serving {o}. Feeder lines must be isolated before rescue boats operate nearby; a hospital backup generator has about six hours of fuel.",
                     location_detail=f"Distribution substation, {o}", people_affected=int(25 + 30 * I), trapped=0, injuries=1,
                     water_depth_m=round(0.7 + 0.4 * I, 1), required_resources=["engineering", "fire", "police"], minutes_ago=15),
            ]
        elif hazard == "cyclone":
            raw = [
                dict(title=f"Building collapse — {trapped_base} trapped in {o}", severity="critical",
                     description=f"Sustained cyclonic winds have partially collapsed a four-storey residential block in {o}. {trapped_base} people are pinned under debris; a gas line is hissing nearby. Approach from the windward side is blocked.",
                     location_detail=f"Residential block, {o}", people_affected=int(80 + 100 * I), trapped=trapped_base, injuries=injured_base,
                     water_depth_m=None, required_resources=["sar", "sar", "medical", "fire", "engineering"], minutes_ago=5),
                dict(title=f"Storm-surge flooding in {s}", severity="high",
                     description=f"A storm surge has overtopped the sea wall in {s}. Streets are under half a metre of seawater and an informal settlement is cut off; at least 4 people are sheltering on a roof.",
                     location_detail=f"Coastal belt, {s}", people_affected=int(140 + 120 * I), trapped=max(2, int(2 + 5 * I)), injuries=max(1, int(2 + 5 * I)),
                     water_depth_m=round(0.5 + 0.6 * I, 1), required_resources=["boat", "boat", "medical", "police"], minutes_ago=10),
                dict(title=f"Fallen transmission tower blocks corridor in {o}", severity="high",
                     description=f"High winds brought down a transmission tower and multiple trees across the main evacuation corridor in {o}. Live conductors are on the road; fire crews are needed to isolate the feeder.",
                     location_detail=f"Arterial corridor, {o}", people_affected=45, trapped=0, injuries=2,
                     water_depth_m=None, required_resources=["fire", "engineering", "police"], minutes_ago=14),
            ]
        elif hazard == "earthquake":
            raw = [
                dict(title=f"Structural collapse — residential block in {o}", severity="critical",
                     description=f"Strong shaking has pancaked the lower floors of an older residential block in {o}. {trapped_base} residents are unaccounted for and one stairwell is partially standing. Aftershock risk is high.",
                     location_detail=f"Residential block, {o}", people_affected=int(90 + 110 * I), trapped=trapped_base, injuries=injured_base + 4,
                     water_depth_m=None, required_resources=["sar", "sar", "medical", "fire", "engineering"], minutes_ago=5),
                dict(title=f"Partially collapsed school — children trapped in {s}", severity="critical" if I >= 0.6 else "high",
                     description=f"A primary school building in {s} has partially collapsed during the earthquake. Several children and two teachers are trapped under a fallen roof slab; parents are gathering at the gate.",
                     location_detail=f"Municipal school, {s}", people_affected=int(60 + 80 * I), trapped=max(2, int(1 + 7 * I)), injuries=max(2, int(2 + 8 * I)),
                     water_depth_m=None, required_resources=["sar", "medical", "medical", "fire"], minutes_ago=9),
                dict(title=f"Gas main rupture near shelter in {o}", severity="high",
                     description=f"A buried gas main has ruptured beside a school being used as a muster point in {o}. The smell of gas is strong within 100 m and crowds are moving toward the leak.",
                     location_detail=f"Gas main, {o}", people_affected=int(120 + 100 * I), trapped=0, injuries=3,
                     water_depth_m=None, required_resources=["hazmat", "fire", "police", "engineering"], minutes_ago=13),
            ]
        elif hazard == "landslide":
            raw = [
                dict(title=f"Slope failure buries homes in {o}", severity="critical",
                     description=f"Saturated hillside soil has collapsed onto a row of homes in {o}. {trapped_base} residents are trapped in two structures and the slope scarp is still moving. Access is limited to a single narrow lane.",
                     location_detail=f"Hillside settlement, {o}", people_affected=int(55 + 70 * I), trapped=trapped_base, injuries=max(3, int(3 + 8 * I)),
                     water_depth_m=None, required_resources=["sar", "sar", "medical", "engineering"], minutes_ago=6),
                dict(title=f"Vehicles buried on ghat road near {s}", severity="high",
                     description=f"A debris flow has swept across the main road near {s}, burying two vehicles and blocking the only direct link to the hillside wards.",
                     location_detail=f"Hillside artery, {s}", people_affected=30, trapped=max(2, int(2 + 4 * I)), injuries=max(1, int(2 + 4 * I)),
                     water_depth_m=None, required_resources=["sar", "engineering", "police", "medical"], minutes_ago=12),
                dict(title=f"Primary school cut off in {o}", severity="high",
                     description=f"Debris has isolated a primary school in {o}. Children are safe on higher ground but cannot be moved without a cleared footpath and guided evacuation.",
                     location_detail=f"School access lane, {o}", people_affected=int(70 + 60 * I), trapped=0, injuries=0,
                     water_depth_m=None, required_resources=["sar", "logistics", "police"], minutes_ago=16),
            ]
        elif hazard == "wildfire":
            raw = [
                dict(title=f"Wildfire front entering {o} interface", severity="critical",
                     description=f"A wind-driven wildfire has crossed the forest boundary into the residential interface in {o}. Spot fires are igniting roofs downwind and the main access road is threatened.",
                     location_detail=f"Wildland interface, {o}", people_affected=int(260 + 350 * I), trapped=max(2, int(2 + 5 * I)), injuries=max(3, int(3 + 8 * I)),
                     water_depth_m=None, required_resources=["fire", "fire", "medical", "police"], minutes_ago=5),
                dict(title=f"Smoke inhalation cluster at {s}", severity="high",
                     description=f"Thick smoke has drifted over a residential cluster in {s}. At least eight people, including two children, show signs of respiratory distress.",
                     location_detail=f"Residential cluster, {s}", people_affected=int(30 + 40 * I), trapped=0, injuries=max(5, int(5 + 6 * I)),
                     water_depth_m=None, required_resources=["medical", "medical", "logistics"], minutes_ago=10),
                dict(title=f"Fallen trees block evacuation corridor in {o}", severity="high",
                     description=f"Burning trees have fallen across the designated evacuation corridor in {o}. Crews must clear the carriageway while protecting firefighters from radiant heat.",
                     location_detail=f"Evacuation corridor, {o}", people_affected=60, trapped=0, injuries=1,
                     water_depth_m=None, required_resources=["engineering", "fire", "police"], minutes_ago=14),
            ]
        else:  # industrial
            raw = [
                dict(title=f"Toxic chemical release — containment failure in {o}", severity="critical",
                     description=f"A solvent storage tank has ruptured at an industrial facility in {o}. A visible vapour plume is drifting downwind toward densely occupied housing. {trapped_base} workers are unaccounted for inside the bund.",
                     location_detail=f"Chemical estate, {o}", people_affected=int(180 + 260 * I), trapped=max(2, int(2 + 5 * I)), injuries=max(5, int(5 + 12 * I)),
                     water_depth_m=None, required_resources=["hazmat", "fire", "medical", "medical", "police"], minutes_ago=5),
                dict(title=f"Contaminated runoff entering {s} water drain", severity="high",
                     description=f"Runoff from the incident is flowing along stormwater drains toward {s}. A sheen and pungent odour have been reported near a residential water intake.",
                     location_detail=f"Stormwater outfall toward {s}", people_affected=int(220 + 180 * I), trapped=0, injuries=2,
                     water_depth_m=None, required_resources=["hazmat", "engineering", "police", "medical"], minutes_ago=11),
                dict(title=f"Workers overcome by fumes at {o} tank farm", severity="high",
                     description=f"Three contract workers have collapsed near a tank farm in {o}. Crews need self-contained breathing apparatus to reach them; the wind is shifting the plume toward a bus depot.",
                     location_detail=f"Tank farm, {o}", people_affected=int(20 + 20 * I), trapped=0, injuries=max(4, int(4 + 4 * I)),
                     water_depth_m=None, required_resources=["hazmat", "fire", "medical", "sar"], minutes_ago=15),
            ]
        incidents: list[dict[str, Any]] = []
        base_num = 3000
        now = iso()
        for idx, item in enumerate(raw):
            if idx == 2 and intensity < 55:
                continue
            target = origin if (idx != 1) else second
            minutes_ago = item.pop("minutes_ago")
            reported_at = iso(utcnow() - timedelta(minutes=minutes_ago))
            incidents.append({
                "id": f"INC-{base_num + idx + 1}", **item, "hazard": hazard, "zone_id": target["id"],
                "status": "open", "source": "simulation", "reported_at": reported_at,
                "created_at": reported_at, "updated_at": now, "resolved_at": None, "assigned_units": [],
                "ai_analysis": None,
                "timeline": [{"at": reported_at, "event": "Injected by scenario simulator", "actor": "Simulation Engine"}],
                "priority_score": 0.0, "priority_tier": "P3", "priority_label": "Priority", "sla_minutes": 60,
            })
        return incidents

    def simulate(self, hazard: str, zone_id: str, intensity: float) -> dict[str, Any]:
        if hazard not in HAZARDS:
            raise ServiceError("Unknown hazard type", 422)
        if not (5 <= intensity <= 100):
            raise ServiceError("intensity must be between 5 and 100", 422)
        with self._lock:
            base = build_base_state()
            origin = next((z for z in base["zones"] if z["id"] == zone_id), None)
            if not origin:
                raise ServiceError("Unknown origin zone", 422)
            second = min((z for z in base["zones"] if z["id"] != zone_id),
                         key=lambda z: haversine_km(origin["lat"], origin["lng"], z["lat"], z["lng"]))
            intensity = float(intensity)
            I = intensity / 100.0
            band = "Minor" if intensity < 35 else "Moderate" if intensity < 55 else "Significant" if intensity < 70 else "Severe" if intensity < 85 else "Extreme"
            base = self._apply_hazard_event(base, hazard, origin, intensity)
            state = base

            # Scenario metadata
            names = {
                "flood": f"{band} Flash Flood — {origin['name']} Cloudburst",
                "cyclone": f"{band} Cyclone — {origin['name']} Landfall",
                "earthquake": f"M{5.0 + 2.9 * I:.1f} Earthquake — {origin['name']} Epicentre",
                "landslide": f"{band} Landslide — {origin['name']} Hillslope Failure",
                "wildfire": f"{band} Wildfire — {origin['name']} Interface Front",
                "industrial": f"{band} Industrial Release — {origin['name']} Hazmat Emergency",
            }
            descriptions = {
                "flood": f"A simulated cloudburst of intensity {intensity:.0f}/100 is centred on {origin['name']}. Rainfall and tide are propagated across wards with a distance-decay kernel on top of already saturated catchments, overwhelming drainage and stranding residents in low-lying pockets.",
                "cyclone": f"A simulated cyclonic system of intensity {intensity:.0f}/100 is making landfall at {origin['name']}. Wind, surge and rainfall fields decay with distance from the eye; coastal and informal structures are most exposed.",
                "earthquake": f"A simulated shallow earthquake of intensity {intensity:.0f}/100 (approx. M{5.0 + 2.9 * I:.1f}) is centred beneath {origin['name']}. Ground shaking attenuates with distance; older and informal buildings carry the highest collapse risk.",
                "landslide": f"A simulated slope failure of intensity {intensity:.0f}/100 is triggered in the hills around {origin['name']}. Intense rainfall and saturated soil destabilise steep terrain, with debris threatening downslope settlements and access roads.",
                "wildfire": f"A simulated wind-driven wildfire of intensity {intensity:.0f}/100 is spreading from the wildland fringe near {origin['name']}. Extreme heat, low humidity, dry fuel and strong wind drive rapid spread toward the interface.",
                "industrial": f"A simulated containment failure of intensity {intensity:.0f}/100 has released toxic material at {origin['name']}. A wind-borne plume and contaminated runoff threaten workers, nearby wards and downstream drains.",
            }
            alert_level = "red" if intensity >= 55 else "orange"
            base["scenario"] = {
                "id": f"sim-{hazard}-{zone_id}",
                "name": names[hazard],
                "hazard": hazard,
                "hazard_label": HAZARD_LABELS[hazard],
                "severity": alert_level,
                "alert_level": alert_level,
                "description": descriptions[hazard],
                "started_at": ago(22),
                "simulated": True,
                "intensity": intensity,
                "band": band,
                "origin_zone_id": origin["id"],
                "origin_zone_name": origin["name"],
                "parameters": {
                    "intensity": intensity, "band": band, "origin": origin["name"],
                    "decay_scale_km": {
                        "flood": 10.0, "cyclone": 18.0, "earthquake": 14.0, "landslide": 8.0, "wildfire": 9.0, "industrial": 8.0,
                    }[hazard],
                    "source": "Scenario simulator v1", "injected_incidents": 0, "closed_roads": [],
                },
            }

            # Reset resource posture for simulation: no legacy deployments from the flood baseline.
            for resource in state["resources"]:
                if resource["id"] in MAINTENANCE_AT_BASELINE:
                    resource["status"] = "maintenance"
                    resource["assigned_incident"] = None
                else:
                    resource["status"] = "available"
                    resource["assigned_incident"] = None

            # Sensor-derived risk
            score_zones(hazard, state["zones"], previous=None)

            # Simulated incidents
            incidents = self._sim_incidents(hazard, origin, second, intensity)
            state["incidents"] = incidents
            self._set_incident_coords(state)

            # Hospital load pressure near the event
            for hospital in state["hospitals"]:
                dist = haversine_km(origin["lat"], origin["lng"], hospital["lat"], hospital["lng"])
                falloff = math.exp(-((dist / 12.0) ** 2))
                hospital["load"] = round(min(0.99, float(hospital["load"]) + (0.10 + 0.16 * I) * falloff), 2)
                hospital["status"] = "critical" if hospital["load"] >= 0.88 else "strained" if hospital["load"] >= 0.78 else "operational"

            # Shelter pressure: a share of nearby residents begin moving to shelters.
            for shelter in state["shelters"]:
                dist = haversine_km(origin["lat"], origin["lng"], shelter["lat"], shelter["lng"])
                falloff = math.exp(-((dist / 14.0) ** 2))
                inflow = int(shelter["capacity"] * (0.08 + 0.24 * I) * falloff)
                shelter["occupancy"] = min(int(shelter["capacity"] * 0.97), int(shelter["occupancy"]) + inflow)
                shelter["occupancy_pct"] = round(100.0 * shelter["occupancy"] / shelter["capacity"], 1)
                shelter["available"] = shelter["capacity"] - shelter["occupancy"]

            # Safe road closures: close high-hazard arterial links while preserving access to a shelter from every ward.
            zone_map = {z["id"]: z for z in state["zones"]}
            arterial = [e for e in state["edges"] if e["kind"] == "arterial"]
            if hazard == "industrial":
                arterial.sort(key=lambda e: (e["from"] == origin["id"] or e["to"] == origin["id"]), reverse=True)
            else:
                arterial.sort(key=lambda e: (zone_map[e["from"]]["risk_score"] + zone_map[e["to"]]["risk_score"]) / 2.0, reverse=True)
            max_closures = 0 if intensity < 50 else 1 if intensity < 80 else 2
            if hazard == "earthquake":
                max_closures = 0 if intensity < 65 else 1
            closed_names: list[str] = []
            graph = build_graph(state["zones"], state["shelters"], state["edges"])
            for edge in arterial:
                if len(closed_names) >= max_closures:
                    break
                if hazard == "industrial" and not (edge["from"] == origin["id"] or edge["to"] == origin["id"]):
                    continue
                edge["status"] = "closed"
                graph = build_graph(state["zones"], state["shelters"], state["edges"])
                reachable = all(
                    any(graph.astar_route(z["id"], sh["id"]).get("found") for sh in state["shelters"])
                    for z in state["zones"]
                )
                if reachable:
                    closed_names.append(f"{edge['name']} ({zone_map[edge['from']]['name']}–{zone_map[edge['to']]['name']})")
                else:
                    edge["status"] = "open"
            state["scenario"]["parameters"]["closed_roads"] = closed_names
            state["scenario"]["parameters"]["injected_incidents"] = len(incidents)

            # Alerts
            top_zones = sorted(state["zones"], key=lambda z: z["risk_score"], reverse=True)[:4]
            alert_messages = {
                "flood": f"Simulated cloudburst at {origin['name']} has produced {origin['rainfall_mm']:.0f} mm/h rainfall with a {origin['tide_m']:.2f} m tide. Flash flooding is occurring across low-lying wards; avoid underpasses and move to higher ground.",
                "cyclone": f"Simulated cyclonic winds of {origin['wind_kph']:.0f} km/h and a {origin['tide_m']:.2f} m surge are affecting {origin['name']}. Suspend coastal activity, evacuate fragile structures and shelter inland.",
                "earthquake": f"Simulated ground shaking of MMI {origin['shaking_intensity']:.1f} is centred at {origin['name']}. Expect structural damage, gas leaks and aftershocks. Avoid damaged buildings and keep roads clear for rescue.",
                "landslide": f"Simulated slope failure at {origin['name']} follows {origin['rainfall_mm']:.0f} mm/h rainfall. Cordon hillside roads and evacuate downslope homes.",
                "wildfire": f"Simulated wildfire is spreading from the {origin['name']} interface under {origin['temperature_c']:.0f}°C heat, {origin['humidity_pct']:.0f}% humidity and {origin['wind_kph']:.0f} km/h wind. Evacuate the interface fringe now.",
                "industrial": f"Simulated chemical release at {origin['name']} is producing a downwind plume. Avoid the area, shelter in place upwind, and expect contaminated runoff in downstream drains.",
            }
            alert_titles = {
                "flood": f"Flash flood emergency — {origin['name']} cloudburst",
                "cyclone": f"Cyclone emergency — {origin['name']} landfall",
                "earthquake": f"Earthquake emergency — {origin['name']} epicentre",
                "landslide": f"Landslide emergency — {origin['name']} hillslope",
                "wildfire": f"Wildfire emergency — {origin['name']} interface",
                "industrial": f"Hazmat emergency — {origin['name']} chemical release",
            }
            state["alerts"] = [
                {
                    "id": "SIM-AL-01", "level": "red" if intensity >= 55 else "orange", "hazard": hazard,
                    "title": alert_titles[hazard], "message": alert_messages[hazard],
                    "zone_ids": [z["id"] for z in top_zones if z["risk_score"] >= 45] or [origin["id"]],
                    "issued_at": ago(8), "source": "Scenario simulator + IMD feed", "status": "active",
                },
                {
                    "id": "SIM-AL-02", "level": "orange", "hazard": hazard,
                    "title": f"Hospital surge posture — {HAZARDS[hazard]['label']}",
                    "message": f"Trauma units near {origin['name']} are preparing for a surge of casualties. Keep 20% bed reserve and stage field triage.",
                    "zone_ids": [origin["id"]], "issued_at": ago(4),
                    "source": "Public Health Department", "status": "active",
                },
            ]
            if len(closed_names) > 0:
                state["alerts"].append({
                    "id": "SIM-AL-03", "level": "yellow", "hazard": hazard,
                    "title": "Road closures in effect",
                    "message": "Closed links: " + "; ".join(closed_names) + ". Hazard-aware A* is rerouting all dispatch and evacuation traffic.",
                    "zone_ids": [z["id"] for z in top_zones[:2]], "issued_at": ago(3),
                    "source": "Traffic Control", "status": "active",
                })
            state["activity"] = [
                {"id": "sim-act-01", "ts": ago(14), "type": "simulation", "severity": "critical",
                 "title": f"Scenario injected: {base['scenario']['name']}",
                 "description": f"{hazard.title()} event centred on {origin['name']} at intensity {intensity:.0f}/100."},
                {"id": "sim-act-02", "ts": ago(12), "type": "sensor", "severity": "warning",
                 "title": "Sensor fields perturbed with distance decay",
                 "description": f"{len(state['zones'])} wards updated; {origin['name']} has the strongest signal."},
                {"id": "sim-act-03", "ts": ago(10), "type": "incident", "severity": "critical",
                 "title": f"{len(incidents)} incidents injected into the queue",
                 "description": f"AI triage and dispatch optimisation running for {HAZARDS[hazard]['short'].lower()} scenario."},
            ]
            state["risk_history"] = []
            self._refresh_dynamic(state)
            state["risk_history"] = self._generate_risk_history(state)
            state["allocation"] = optimize_allocation(state)
            state["dispatches"] = []
            state["agent_runs_count"] = 0
            run = run_agent_workflow(state, use_llm=False)
            if run.get("allocation"):
                state["allocation"] = run["allocation"]
            state["agent_run"] = run
            state["agent_runs_count"] = 1
            self.state = state
            self.store.save(state)
            summary = {
                "hazard": hazard, "zone_id": zone_id, "zone_name": origin["name"],
                "intensity": intensity, "band": band, "scenario_name": state["scenario"]["name"],
                "closed_roads": closed_names, "incidents_created": len(incidents),
                "top_risk_zone": top_zones[0]["name"], "top_risk_score": top_zones[0]["risk_score"],
            }
            return {"state": self._payload(), "simulation": summary}

    # ------------------------------------------------------------ sensor ingest
    def ingest_sensor(self, zone_id: str, readings: dict[str, float]) -> dict[str, Any]:
        with self._lock:
            state = self.state
            zone = next((z for z in state["zones"] if z["id"] == zone_id), None)
            if not zone:
                raise ServiceError("Unknown zone_id", 404)
            updated: dict[str, float] = {}
            for key, value in readings.items():
                if key in ALLOWED_SENSOR_FIELDS and value is not None:
                    zone[key] = round(float(value), 3)
                    updated[key] = zone[key]
            if not updated:
                raise ServiceError("No supported sensor fields supplied", 422)
            zone["sensors_updated_at"] = iso()
            hazard = state["scenario"]["hazard"]
            previous = {z["id"]: z["risk_score"] for z in state["zones"]}
            old_score = previous.get(zone_id)
            score_zones(hazard, state["zones"], previous=previous)
            zone["risk_delta"] = round(zone["risk_score"] - (old_score or 0.0), 1)
            self._refresh_dynamic(state)
            state["allocation"] = optimize_allocation(state)
            state["risk_history"] = self._generate_risk_history(state)
            self._add_activity(
                state, "sensor", "info", f"Sensor ingest: {zone['name']}",
                ", ".join(f"{k}={v}" for k, v in updated.items()) + f" → risk {zone['risk_score']:.0f}/100 ({zone['risk_label']}).",
            )
            self._save(state)
            return {"state": self._payload(), "zone": copy.deepcopy(zone), "updated": updated}
