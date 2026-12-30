"""Unit tests for the AI decision engines."""
from __future__ import annotations

import copy

from app.ai.allocation import optimize_allocation
from app.ai.bayesian import enumerate_network, shapley_contributions
from app.ai.fuzzy import evaluate as fuzzy_evaluate
from app.ai.knowledge import derive_inferences
from app.ai.ml_model import get_flood_model
from app.ai.retrieval import bm25_search
from app.ai.risk import score_zones
from app.ai.routing import plan_evacuation
from app.seed import ZONE_SEEDS, build_base_state


def _base_state():
    from app.ai.fuzzy import evaluate as _fuzzy

    state = build_base_state()
    score_zones("flood", state["zones"])
    zones = {z["id"]: z for z in state["zones"]}
    for inc in state["incidents"]:
        result = _fuzzy(inc, vulnerability_index=zones[inc["zone_id"]]["vulnerability_index"])
        inc["priority_tier"] = result["tier"]
        inc["priority_score"] = result["score"]
    return state


def test_bayesian_inference_probabilities_and_shapley_sum():
    posterior = enumerate_network(0.7, 0.6, 0.5, 0.55)
    for key in ("pH", "pK", "pI", "risk"):
        assert 0.0 <= posterior[key] <= 1.0
    shap = shapley_contributions(0.7, 0.6, 0.5, 0.55)
    # Efficiency axiom: efficiency — the Shapley values sum to the gap between the
    # full-evidence posterior and the all-evidence-absent baseline.
    assert abs(sum(shap.values()) - (posterior["risk"] - enumerate_network(0.0, 0.0, 0.0, 0.0)["risk"])) < 1e-6
    assert all(v > 0 for v in shap.values())
    # Risk must be monotone in the hazard trigger.
    assert enumerate_network(0.9, 0.6, 0.5, 0.55)["risk"] >= enumerate_network(0.3, 0.6, 0.5, 0.55)["risk"]


def test_flood_ml_model_is_trained_and_separates_risk():
    model = get_flood_model()
    info = model.info()
    assert info["metrics"]["roc_auc"] > 0.7
    low = {"rainfall_mm": 10, "tide_m": 2.0, "elevation_m": 14, "drainage_index": 0.85, "density": 15, "vulnerability_index": 0.2}
    high = {"rainfall_mm": 75, "tide_m": 4.2, "elevation_m": 2.0, "drainage_index": 0.3, "density": 50, "vulnerability_index": 0.85}
    assert model.predict_proba(high) > model.predict_proba(low) + 0.4


def test_baseline_risk_distribution():
    zones = sorted(copy.deepcopy(ZONE_SEEDS), key=lambda z: z["id"])
    score_zones("flood", zones)
    by_id = {z["id"]: z for z in zones}
    assert by_id["dharavi"]["risk_score"] == max(z["risk_score"] for z in zones)
    assert by_id["dharavi"]["risk_level"] == "severe"
    assert by_id["kurla"]["risk_level"] == "severe"
    assert by_id["chembur"]["risk_level"] == "severe"
    assert by_id["dharavi"]["evacuation_recommended"] is True
    assert by_id["navi_mumbai"]["risk_level"] in ("low", "moderate")
    assert by_id["colaba"]["risk_score"] < by_id["worli"]["risk_score"]


def test_fuzzy_triage_tiers_and_equity_adjustment():
    critical = {
        "hazard": "flood", "severity": "critical", "people_affected": 120, "trapped": 14, "injuries": 4,
        "water_depth_m": 1.4, "reported_at": None,
    }
    result = fuzzy_evaluate(critical, vulnerability_index=0.82)
    assert result["tier"] == "P1"
    assert result["score"] >= 75
    assert result["sla_minutes"] == 15
    assert result["rules_fired_count"] > 0
    assert result["inputs"]["life_threat"] == 10.0
    assert result["equity_adjustment"] > 0

    minor = {
        "hazard": "flood", "severity": "low", "people_affected": 5, "trapped": 0, "injuries": 0,
        "water_depth_m": 0.1, "reported_at": None,
    }
    low = fuzzy_evaluate(minor, vulnerability_index=0.3)
    assert low["tier"] == "P4"
    assert low["score"] < 32
    assert critical["trapped"]  # unchanged by evaluation


def test_hungarian_allocation_is_capacity_respecting_and_optimal_shape():
    state = _base_state()
    allocation = optimize_allocation(state)
    assert allocation["summary"]["units_assigned"] == len(allocation["assignments"])
    used_resources = [a["resource_id"] for a in allocation["assignments"]]
    assert len(used_resources) == len(set(used_resources))
    resource_by_id = {r["id"]: r for r in state["resources"]}
    for a in allocation["assignments"]:
        resource = resource_by_id[a["resource_id"]]
        assert resource["status"] == "available"
        assert resource["type"] == a["required_type"]
    # P1 incident must be fully covered before lower-priority demand.
    top = next(b for b in allocation["by_incident"] if b["incident_tier"] == "P1")
    assert top["coverage_pct"] == 100.0
    # Every available resource is assigned at most once even with surplus demand.
    assert allocation["summary"]["available_resources"] >= allocation["summary"]["units_assigned"]


def test_forward_chaining_rules_fire_on_baseline():
    state = _base_state()
    inferences = derive_inferences(state)
    ids = {i["rule_id"] for i in inferences}
    assert "R01" in ids  # severe ward evacuation
    assert "R02" in ids  # P1 rescue-first
    assert all(0 < i["confidence"] <= 1 for i in inferences)
    assert all(i["action"] for i in inferences)


def test_routing_astar_vs_dijkstra_and_shelter_safety():
    state = _base_state()
    # Close one access road to Dharavi's nearest shelter; hazard-aware routing should still reach another safe shelter.
    for edge in state["edges"]:
        if edge["to"] == "SH-02" and edge["from"] == "dharavi":
            edge["status"] = "closed"
    result = plan_evacuation(state["zones"], state["shelters"], state["edges"], "dharavi")
    selected = result["selected"]
    assert selected["shelter"]["id"] != "SH-02"
    assert selected["recommended_route"]["found"]
    assert 0.0 <= selected["recommended_route"]["hazard_exposure"] <= 1.0
    assert result["alternatives"]
    # Hazard-aware A* never yields more hazard exposure than the time-only baseline for the same shelter.
    for option in [selected] + result["alternatives"]:
        base = option["baseline_route"]
        rec = option["recommended_route"]
        if base.get("found") and rec.get("found"):
            assert rec["hazard_exposure"] <= base["hazard_exposure"] + 1e-9


def test_bm25_retrieval_returns_relevant_sops():
    docs = bm25_search("cyclone landfall evacuation shelter wind", k=3)
    assert docs and docs[0]["id"] == "SOP-CYCLONE"
    flood = bm25_search("flood water rescue boat trapped", k=2)
    assert any(d["id"] == "SOP-FLOOD" for d in flood)
