from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field


HazardType = Literal["flood", "cyclone", "earthquake", "landslide", "wildfire", "industrial"]
SeverityType = Literal["critical", "high", "medium", "low"]
IncidentStatus = Literal["open", "assigned", "in_progress", "resolved"]


class IncidentCreate(BaseModel):
    title: str = Field(min_length=3, max_length=140)
    description: str = Field(default="", max_length=2000)
    zone_id: str
    hazard: HazardType | None = None
    severity: SeverityType = "medium"
    people_affected: int = Field(default=0, ge=0, le=5_000_000)
    trapped: int = Field(default=0, ge=0, le=10_000)
    injuries: int = Field(default=0, ge=0, le=10_000)
    water_depth_m: float | None = Field(default=None, ge=0, le=15)
    location_detail: str | None = Field(default=None, max_length=240)
    source: str | None = Field(default="operator_entry", max_length=60)
    required_resources: list[str] = Field(default_factory=list, max_length=10)


class IncidentStatusUpdate(BaseModel):
    status: IncidentStatus
    note: str | None = Field(default=None, max_length=400)


class SimulationRequest(BaseModel):
    hazard: HazardType
    zone_id: str
    intensity: int = Field(ge=5, le=100)


class RoutePlanRequest(BaseModel):
    origin_zone_id: str
    destination_shelter_id: str | None = None


class ChatRequest(BaseModel):
    message: str = Field(min_length=1, max_length=1500)


class SensorIngestRequest(BaseModel):
    zone_id: str
    readings: dict[str, float] = Field(default_factory=dict)
