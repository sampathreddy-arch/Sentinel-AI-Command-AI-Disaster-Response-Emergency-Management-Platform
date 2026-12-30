"""API integration tests against an isolated SQLite database."""
from __future__ import annotations

import os
import tempfile
from pathlib import Path

import pytest

_TMP = Path(tempfile.gettempdir()) / "sentinel_pytest.db"
for suffix in ("", "-wal", "-shm"):
    try:
        os.remove(str(_TMP) + suffix)
    except FileNotFoundError:
        pass
os.environ["DATABASE_PATH"] = str(_TMP)

from fastapi.testclient import TestClient  # noqa: E402

from app import main  # noqa: E402
from app.config import get_settings  # noqa: E402

get_settings.cache_clear()
main.settings = get_settings()
main._service = None  # noqa: SLF001
client = TestClient(main.app)


@pytest.fixture(autouse=True)
def _reset_state():
    client.post("/api/reset")
    yield


def test_health_and_state_shape():
    health = client.get("/api/health")
    assert health.status_code == 200
    assert health.json()["status"] == "ok"
    state = client.get("/api/state").json()
    assert len(state["zones"]) == 12
    assert len(state["resources"]) == 27
    assert len(state["shelters"]) == 8
    assert state["kpis"]["top_risk_zone"]["id"] == "dharavi"
    assert state["allocation"]["status"] == "recommended"
    assert state["agent_run"]["mode"] == "full"
    assert state["kpis"]["critical_incidents"] == 1
    assert len(state["risk_history"]) == 24


def test_agent_workflow_uses_full_path_and_records_trace():
    res = client.post("/api/agents/run")
    assert res.status_code == 200
    run = res.json()["agent_run"]
    assert run["path"] == ["perception", "risk_analyst", "knowledge_reasoner", "resource_planner", "evacuation_router", "commander"]
    assert run["llm_mode"] in ("local-reasoning", "llm")
    assert len(run["trace"]) == 6
    assert run["brief"]["priority_actions"]
    assert run["evacuation_plan"]["count"] == 3
    assert run["status"] == "complete"


def test_create_analyze_and_resolve_incident_flow():
    created = client.post("/api/incidents", json={
        "title": "Test collapse in Andheri", "zone_id": "andheri", "hazard": "earthquake",
        "severity": "critical", "people_affected": 40, "trapped": 5, "injuries": 2,
    })
    assert created.status_code == 201
    inc = created.json()["incident"]
    assert inc["id"] == "INC-2409"
    assert inc["priority_tier"] == "P1"
    assert inc["required_resources"]

    analyzed = client.post(f"/api/incidents/{inc['id']}/analyze")
    assert analyzed.status_code == 200
    analysis = analyzed.json()["analysis"]
    assert analysis["priority_tier"] == "P1"
    assert analysis["recommended_actions"]
    assert analysis["resource_needs"]

    assigned = client.patch(f"/api/incidents/{inc['id']}/status", json={"status": "assigned", "note": "units rolling"})
    assert assigned.status_code == 200
    resolved = client.patch(f"/api/incidents/{inc['id']}/status", json={"status": "resolved"})
    assert resolved.status_code == 200
    assert resolved.json()["incident"]["status"] == "resolved"
    assert resolved.json()["incident"]["resolved_at"]


def test_incident_validation_and_not_found():
    assert client.post("/api/incidents", json={"title": "x", "zone_id": "andheri"}).status_code == 422
    assert client.post("/api/incidents", json={"title": "Valid title", "zone_id": "nowhere"}).status_code == 422
    assert client.post("/api/incidents/INC-9999/analyze").status_code == 404
    assert client.patch("/api/incidents/INC-2401/status", json={"status": "bogus"}).status_code == 422


def test_allocation_approve_dispatches_and_blocks_double_approval():
    approved = client.post("/api/allocation/approve")
    assert approved.status_code == 200
    body = approved.json()
    assert body["allocation"]["status"] == "approved"
    assert len(body["dispatched"]) == 11
    state = body["state"]
    for record in body["dispatched"]:
        res = next(r for r in state["resources"] if r["id"] == record["resource_id"])
        assert res["status"] == "deployed"
        assert res["assigned_incident"] == record["incident_id"]
    assert client.post("/api/allocation/approve").status_code == 409
    reopt = client.post("/api/allocation/optimize")
    assert reopt.status_code == 200
    assert reopt.json()["allocation"]["status"] == "recommended"


def test_route_planning_and_validation():
    res = client.post("/api/routes/plan", json={"origin_zone_id": "chembur"})
    assert res.status_code == 200
    body = res.json()
    assert body["selected"]["shelter"]["name"]
    assert body["selected"]["recommended_route"]["legs"]
    assert len(body["alternatives"]) >= 1
    assert client.post("/api/routes/plan", json={"origin_zone_id": "atlantis"}).status_code == 422


@pytest.mark.parametrize(
    "hazard,zone,expected_top",
    [
        ("flood", "dharavi", "dharavi"),
        ("earthquake", "andheri", "andheri"),
        ("landslide", "borivali", "borivali"),
        ("wildfire", "borivali", "borivali"),
        ("industrial", "chembur", "chembur"),
        ("cyclone", "worli", "dharavi"),
    ],
)
def test_simulation_all_hazards(hazard, zone, expected_top):
    res = client.post("/api/simulate", json={"hazard": hazard, "zone_id": zone, "intensity": 80})
    assert res.status_code == 200
    body = res.json()
    state = body["state"]
    assert state["scenario"]["simulated"] is True
    assert state["scenario"]["hazard"] == hazard
    assert state["zones"][0]["id"] == expected_top
    assert state["zones"][0]["risk_level"] == "severe"
    assert 2 <= len(state["incidents"]) <= 3
    assert state["agent_run"]["mode"] == "full"
    assert state["allocation"]["summary"]["units_assigned"] > 0
    # Every ward must still be able to reach at least one shelter after closures.
    for z in state["zones"]:
        route = client.post("/api/routes/plan", json={"origin_zone_id": z["id"]}).json()
        assert "selected" in route


def test_reset_restores_baseline_and_sensor_ingest_moves_risk():
    before = client.get("/api/state").json()
    res = client.post("/api/sensors/ingest", json={"zone_id": "borivali", "readings": {"rainfall_mm": 95, "tide_m": 4.6}})
    assert res.status_code == 200
    zone = res.json()["zone"]
    assert zone["risk_score"] > next(z for z in before["zones"] if z["id"] == "borivali")["risk_score"]
    assert res.json()["updated"] == {"rainfall_mm": 95.0, "tide_m": 4.6}
    reset = client.post("/api/reset").json()["state"]
    assert reset["scenario"]["name"] == before["scenario"]["name"]
    assert reset["zones"][0]["id"] == "dharavi"
    assert reset["allocation"]["status"] == "recommended"


@pytest.mark.parametrize(
    "question,intent,needle",
    [
        ("Summarise the current situation", "situation", "Dharavi"),
        ("Where should we evacuate Dharavi and how?", "evacuation", "NSCI Dome"),
        ("Why is Dharavi rated severe?", "risk", "Shapley"),
        ("Compare Dharavi and Navi Mumbai", "compare", "Risk comparison"),
        ("What resources are most constrained?", "resource", "coverage"),
        ("Brief me on INC-2401", "incident", "INC-2401"),
        ("What should we do in Chembur right now?", "zone_action", "Chembur"),
        ("What does the SOP say about cyclone evacuation?", "policy", "Cyclone"),
    ],
)
def test_copilot_intents(question, intent, needle):
    res = client.post("/api/copilot/chat", json={"message": question})
    assert res.status_code == 200
    body = res.json()
    assert body["intent"] == intent
    assert needle.lower() in body["answer"].lower() or needle.lower() in body["citations"][0].lower() if body["citations"] else needle.lower() in body["answer"].lower()
    assert body["mode"] in ("local-reasoning", "llm")
    assert body["confidence"] > 0.7


def test_analytics_payload():
    res = client.get("/api/analytics")
    assert res.status_code == 200
    body = res.json()
    assert len(body["zone_ranking"]) == 12
    assert body["ml_model"]["metrics"]["roc_auc"] > 0.7
    assert len(body["bayesian_network"]["nodes"]) == 7
    assert body["knowledge"]["rule_count"] == 15
    assert body["corpus"]["documents"] == 11
