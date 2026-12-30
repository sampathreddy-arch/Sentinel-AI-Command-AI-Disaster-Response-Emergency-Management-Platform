"""FastAPI application entrypoint for Sentinel AI Command."""
from __future__ import annotations

from contextlib import asynccontextmanager
from datetime import datetime, timezone
from typing import Any

from fastapi import FastAPI, HTTPException, Query, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from fastapi.responses import FileResponse

from .ai.knowledge import derive_inferences
from .config import ROOT_DIR, get_settings
from .schemas import (
    ChatRequest,
    IncidentCreate,
    IncidentStatusUpdate,
    RoutePlanRequest,
    SensorIngestRequest,
    SimulationRequest,
)
from .service import DisasterService, ServiceError

settings = get_settings()
_service: DisasterService | None = None


def get_service() -> DisasterService:
    global _service
    if _service is None:
        _service = DisasterService(settings=settings)
    return _service


@asynccontextmanager
async def lifespan(app: FastAPI):
    get_service()
    yield
    if _service is not None:
        _service.store.close()


app = FastAPI(
    title="Sentinel AI Command — Disaster Response API",
    description=(
        "Autonomous AI disaster response and emergency management platform. "
        "Combines exact Bayesian inference, supervised ML, fuzzy triage, forward-chaining rules, "
        "heuristic search, combinatorial optimisation and a LangGraph multi-agent workflow."
    ),
    version=settings.app_version,
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_origin_regex=r"https?://(localhost|127\.0\.0\.1)(:\d+)?",
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.exception_handler(ServiceError)
async def service_error_handler(_request: Request, exc: ServiceError) -> JSONResponse:
    return JSONResponse(status_code=exc.status_code, content={"detail": exc.detail})


@app.get("/api/health", tags=["system"])
def health() -> dict[str, Any]:
    service = get_service()
    db_ok = service.store.ping()
    return {
        "status": "ok" if db_ok else "degraded",
        "service": settings.app_name,
        "version": settings.app_version,
        "time": datetime.now(timezone.utc).isoformat(),
        "llm": service.llm.status(),
        "database": "connected" if db_ok else "disconnected",
        "database_backend": service.store.backend_name,
    }


@app.get("/api/state", tags=["state"])
def get_state() -> dict[str, Any]:
    """Full operational snapshot consumed by the command-centre frontend."""
    return get_service().get_state()


@app.get("/api/analytics", tags=["state"])
def get_analytics() -> dict[str, Any]:
    return get_service().analytics()


@app.get("/api/zones", tags=["resources"])
def get_zones() -> list[dict[str, Any]]:
    return get_service().get_state()["zones"]


@app.get("/api/incidents", tags=["incidents"])
def get_incidents(status: str | None = Query(default=None)) -> list[dict[str, Any]]:
    incidents = get_service().get_state()["incidents"]
    if status:
        incidents = [i for i in incidents if i["status"] == status]
    return incidents


@app.get("/api/resources", tags=["resources"])
def get_resources() -> list[dict[str, Any]]:
    return get_service().get_state()["resources"]


@app.get("/api/agents/latest", tags=["agents"])
def get_latest_agent_run() -> dict[str, Any]:
    return get_service().get_state()["agent_run"]


@app.get("/api/knowledge/inferences", tags=["agents"])
def get_knowledge_inferences() -> dict[str, Any]:
    service = get_service()
    with service._lock:  # noqa: SLF001 - snapshot consistency
        service._refresh_dynamic(service.state)  # noqa: SLF001
        return {"inferences": derive_inferences(service.state)}


@app.post("/api/incidents", tags=["incidents"], status_code=201)
def create_incident(payload: IncidentCreate) -> dict[str, Any]:
    return get_service().create_incident(payload.model_dump())


@app.post("/api/incidents/{incident_id}/analyze", tags=["incidents"])
def analyze_incident(incident_id: str) -> dict[str, Any]:
    return get_service().analyze_incident(incident_id)


@app.patch("/api/incidents/{incident_id}/status", tags=["incidents"])
def update_incident_status(incident_id: str, payload: IncidentStatusUpdate) -> dict[str, Any]:
    return get_service().update_incident_status(incident_id, payload.status, payload.note)


@app.post("/api/allocation/optimize", tags=["planner"])
def optimize_allocation() -> dict[str, Any]:
    return get_service().optimize()


@app.post("/api/allocation/approve", tags=["planner"])
def approve_allocation() -> dict[str, Any]:
    return get_service().approve_allocation()


@app.post("/api/routes/plan", tags=["routing"])
def plan_routes(payload: RoutePlanRequest) -> dict[str, Any]:
    return get_service().plan_routes(payload.origin_zone_id, payload.destination_shelter_id)


@app.post("/api/agents/run", tags=["agents"])
def run_agents() -> dict[str, Any]:
    return get_service().run_agents()


@app.post("/api/copilot/chat", tags=["copilot"])
def copilot_chat(payload: ChatRequest) -> dict[str, Any]:
    return get_service().chat(payload.message)


@app.post("/api/simulate", tags=["simulation"])
def simulate(payload: SimulationRequest) -> dict[str, Any]:
    return get_service().simulate(payload.hazard, payload.zone_id, payload.intensity)


@app.post("/api/reset", tags=["simulation"])
def reset_state() -> dict[str, Any]:
    return get_service().reset()


@app.post("/api/sensors/ingest", tags=["simulation"])
def ingest_sensor(payload: SensorIngestRequest) -> dict[str, Any]:
    return get_service().ingest_sensor(payload.zone_id, payload.readings)


# Serve the production frontend bundle when it exists (single-origin deployment).
# Static assets are mounted under /assets and every other non-API path falls back
# to index.html so client-side routes such as /map or /incidents survive a refresh.
_dist = ROOT_DIR / "frontend" / "dist"
if _dist.exists() and (_dist / "index.html").exists():

    @app.get("/{full_path:path}", include_in_schema=False)
    def serve_frontend(full_path: str) -> FileResponse:
        if full_path == "api" or full_path.startswith("api/"):
            raise HTTPException(status_code=404, detail="Not found")
        base = _dist.resolve()
        if full_path:
            candidate = (base / full_path).resolve()
            try:
                candidate.relative_to(base)
            except ValueError:
                candidate = None
            if candidate is not None and candidate.is_file():
                return FileResponse(candidate)
        return FileResponse(base / "index.html")
