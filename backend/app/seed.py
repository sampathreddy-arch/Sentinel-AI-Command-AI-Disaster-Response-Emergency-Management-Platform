"""Seed data for the Mumbai Metropolitan Region command theatre.

All data is synthetic and built for demonstration / research purposes. Geographic
coordinates are approximate and used only for map visualisation and routing.
"""
from __future__ import annotations

import copy
from datetime import datetime, timedelta, timezone
from typing import Any


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


def iso(dt: datetime | None = None) -> str:
    return (dt or utcnow()).isoformat()


def ago(minutes: float) -> str:
    return iso(utcnow() - timedelta(minutes=minutes))


HAZARDS: dict[str, dict[str, Any]] = {
    "flood": {
        "label": "Urban Flood",
        "short": "Flood",
        "color": "#38bdf8",
        "description": "Pluvial, fluvial and tidal flooding across low-lying wards.",
    },
    "cyclone": {
        "label": "Cyclone",
        "short": "Cyclone",
        "color": "#a78bfa",
        "description": "High wind, storm surge and structural damage along the coast.",
    },
    "earthquake": {
        "label": "Earthquake",
        "short": "Earthquake",
        "color": "#fb923c",
        "description": "Ground shaking, structural collapse and utility rupture.",
    },
    "landslide": {
        "label": "Landslide",
        "short": "Landslide",
        "color": "#d6a354",
        "description": "Slope failure triggered by saturated soil on elevated terrain.",
    },
    "wildfire": {
        "label": "Wildfire",
        "short": "Wildfire",
        "color": "#f87171",
        "description": "Uncontrolled fire at the wildland-urban interface.",
    },
    "industrial": {
        "label": "Industrial Accident",
        "short": "Hazmat",
        "color": "#facc15",
        "description": "Chemical release or containment failure in an industrial belt.",
    },
}

RESOURCE_TYPES: dict[str, dict[str, str]] = {
    "boat": {"label": "Rescue Boats", "short": "Boat", "icon": "Ship"},
    "medical": {"label": "Medical Teams", "short": "Medical", "icon": "Cross"},
    "sar": {"label": "Search & Rescue", "short": "SAR", "icon": "LifeBuoy"},
    "engineering": {"label": "Engineering & Pumps", "short": "Engineering", "icon": "Wrench"},
    "fire": {"label": "Fire & Rescue", "short": "Fire", "icon": "Flame"},
    "hazmat": {"label": "Hazmat Units", "short": "Hazmat", "icon": "Biohazard"},
    "police": {"label": "Police & Traffic", "short": "Police", "icon": "Shield"},
    "logistics": {"label": "Relief Logistics", "short": "Logistics", "icon": "Truck"},
    "drone": {"label": "Drone Recon", "short": "Drone", "icon": "Radar"},
}

SEVERITY_WEIGHT = {"critical": 4, "high": 3, "medium": 2, "low": 1}


# ---------------------------------------------------------------------------
# Zones — static exposure / vulnerability profile + live sensor snapshot
# ---------------------------------------------------------------------------
ZONE_SEEDS: list[dict[str, Any]] = [
    {
        "id": "colaba", "name": "Colaba", "ward": "A", "lat": 18.9067, "lng": 72.8147,
        "population": 185000, "density": 22.4, "elevation_m": 2.1, "drainage_index": 0.58,
        "vulnerability_index": 0.42, "coping_capacity": 0.72, "critical_infra": 0.70,
        "housing_fragility": 0.45, "industrial_exposure": 0.05, "wildland_interface": 0.05,
        "slope_deg": 0.5, "sensor_quality": 0.92,
        "rainfall_mm": 25.0, "tide_m": 4.05, "wind_kph": 62.0, "temperature_c": 29.2,
        "humidity_pct": 87.0, "soil_moisture": 0.84, "dryness": 0.12,
        "shaking_intensity": 1.4, "hazmat_plume": 0.0,
    },
    {
        "id": "worli", "name": "Worli", "ward": "G-South", "lat": 19.0176, "lng": 72.8150,
        "population": 210000, "density": 26.5, "elevation_m": 2.8, "drainage_index": 0.60,
        "vulnerability_index": 0.46, "coping_capacity": 0.68, "critical_infra": 0.65,
        "housing_fragility": 0.50, "industrial_exposure": 0.05, "wildland_interface": 0.05,
        "slope_deg": 0.8, "sensor_quality": 0.90,
        "rainfall_mm": 40.0, "tide_m": 4.15, "wind_kph": 64.0, "temperature_c": 29.4,
        "humidity_pct": 87.0, "soil_moisture": 0.85, "dryness": 0.12,
        "shaking_intensity": 1.4, "hazmat_plume": 0.0,
    },
    {
        "id": "dharavi", "name": "Dharavi", "ward": "G-North", "lat": 19.0380, "lng": 72.8538,
        "population": 650000, "density": 52.0, "elevation_m": 3.2, "drainage_index": 0.32,
        "vulnerability_index": 0.82, "coping_capacity": 0.35, "critical_infra": 0.35,
        "housing_fragility": 0.86, "industrial_exposure": 0.28, "wildland_interface": 0.05,
        "slope_deg": 1.0, "sensor_quality": 0.78,
        "rainfall_mm": 55.0, "tide_m": 3.70, "wind_kph": 58.0, "temperature_c": 29.6,
        "humidity_pct": 89.0, "soil_moisture": 0.88, "dryness": 0.12,
        "shaking_intensity": 1.4, "hazmat_plume": 0.02,
    },
    {
        "id": "bandra", "name": "Bandra", "ward": "H-West", "lat": 19.0596, "lng": 72.8295,
        "population": 340000, "density": 24.0, "elevation_m": 4.6, "drainage_index": 0.68,
        "vulnerability_index": 0.38, "coping_capacity": 0.74, "critical_infra": 0.55,
        "housing_fragility": 0.40, "industrial_exposure": 0.05, "wildland_interface": 0.10,
        "slope_deg": 2.0, "sensor_quality": 0.93,
        "rainfall_mm": 44.0, "tide_m": 3.95, "wind_kph": 65.0, "temperature_c": 29.4,
        "humidity_pct": 86.0, "soil_moisture": 0.84, "dryness": 0.14,
        "shaking_intensity": 1.3, "hazmat_plume": 0.0,
    },
    {
        "id": "kurla", "name": "Kurla", "ward": "L", "lat": 19.0726, "lng": 72.8845,
        "population": 420000, "density": 38.0, "elevation_m": 2.9, "drainage_index": 0.36,
        "vulnerability_index": 0.68, "coping_capacity": 0.46, "critical_infra": 0.60,
        "housing_fragility": 0.66, "industrial_exposure": 0.35, "wildland_interface": 0.05,
        "slope_deg": 1.0, "sensor_quality": 0.88,
        "rainfall_mm": 53.0, "tide_m": 3.55, "wind_kph": 54.0, "temperature_c": 29.5,
        "humidity_pct": 89.0, "soil_moisture": 0.89, "dryness": 0.11,
        "shaking_intensity": 1.3, "hazmat_plume": 0.05,
    },
    {
        "id": "andheri", "name": "Andheri", "ward": "K-West", "lat": 19.1136, "lng": 72.8697,
        "population": 520000, "density": 27.0, "elevation_m": 6.8, "drainage_index": 0.64,
        "vulnerability_index": 0.43, "coping_capacity": 0.70, "critical_infra": 0.70,
        "housing_fragility": 0.46, "industrial_exposure": 0.15, "wildland_interface": 0.10,
        "slope_deg": 2.0, "sensor_quality": 0.91,
        "rainfall_mm": 42.0, "tide_m": 2.70, "wind_kph": 55.0, "temperature_c": 29.0,
        "humidity_pct": 87.0, "soil_moisture": 0.84, "dryness": 0.14,
        "shaking_intensity": 1.2, "hazmat_plume": 0.02,
    },
    {
        "id": "chembur", "name": "Chembur", "ward": "M-West", "lat": 19.0522, "lng": 72.9005,
        "population": 390000, "density": 22.0, "elevation_m": 6.0, "drainage_index": 0.42,
        "vulnerability_index": 0.52, "coping_capacity": 0.60, "critical_infra": 0.76,
        "housing_fragility": 0.52, "industrial_exposure": 0.82, "wildland_interface": 0.10,
        "slope_deg": 3.5, "sensor_quality": 0.86,
        "rainfall_mm": 62.0, "tide_m": 3.30, "wind_kph": 48.0, "temperature_c": 29.3,
        "humidity_pct": 88.0, "soil_moisture": 0.86, "dryness": 0.15,
        "shaking_intensity": 1.4, "hazmat_plume": 0.08,
    },
    {
        "id": "mulund", "name": "Mulund", "ward": "T", "lat": 19.1726, "lng": 72.9425,
        "population": 330000, "density": 18.0, "elevation_m": 12.4, "drainage_index": 0.70,
        "vulnerability_index": 0.36, "coping_capacity": 0.75, "critical_infra": 0.55,
        "housing_fragility": 0.40, "industrial_exposure": 0.22, "wildland_interface": 0.35,
        "slope_deg": 5.0, "sensor_quality": 0.90,
        "rainfall_mm": 44.0, "tide_m": 2.50, "wind_kph": 50.0, "temperature_c": 28.8,
        "humidity_pct": 87.0, "soil_moisture": 0.82, "dryness": 0.16,
        "shaking_intensity": 1.2, "hazmat_plume": 0.02,
    },
    {
        "id": "borivali", "name": "Borivali", "ward": "R-Central", "lat": 19.2307, "lng": 72.8567,
        "population": 480000, "density": 17.0, "elevation_m": 14.2, "drainage_index": 0.72,
        "vulnerability_index": 0.37, "coping_capacity": 0.77, "critical_infra": 0.50,
        "housing_fragility": 0.42, "industrial_exposure": 0.10, "wildland_interface": 0.78,
        "slope_deg": 8.0, "sensor_quality": 0.89,
        "rainfall_mm": 37.0, "tide_m": 2.30, "wind_kph": 58.0, "temperature_c": 28.9,
        "humidity_pct": 86.0, "soil_moisture": 0.80, "dryness": 0.18,
        "shaking_intensity": 1.2, "hazmat_plume": 0.0,
    },
    {
        "id": "malad", "name": "Malad", "ward": "P-North", "lat": 19.1874, "lng": 72.8484,
        "population": 450000, "density": 25.5, "elevation_m": 8.6, "drainage_index": 0.50,
        "vulnerability_index": 0.49, "coping_capacity": 0.63, "critical_infra": 0.50,
        "housing_fragility": 0.54, "industrial_exposure": 0.14, "wildland_interface": 0.25,
        "slope_deg": 3.0, "sensor_quality": 0.87,
        "rainfall_mm": 41.0, "tide_m": 2.60, "wind_kph": 56.0, "temperature_c": 29.0,
        "humidity_pct": 87.0, "soil_moisture": 0.84, "dryness": 0.17,
        "shaking_intensity": 1.2, "hazmat_plume": 0.02,
    },
    {
        "id": "thane", "name": "Thane", "ward": "Thane MC", "lat": 19.2183, "lng": 72.9781,
        "population": 560000, "density": 21.0, "elevation_m": 9.8, "drainage_index": 0.48,
        "vulnerability_index": 0.53, "coping_capacity": 0.57, "critical_infra": 0.65,
        "housing_fragility": 0.60, "industrial_exposure": 0.48, "wildland_interface": 0.30,
        "slope_deg": 2.5, "sensor_quality": 0.85,
        "rainfall_mm": 50.0, "tide_m": 2.80, "wind_kph": 52.0, "temperature_c": 29.1,
        "humidity_pct": 88.0, "soil_moisture": 0.86, "dryness": 0.16,
        "shaking_intensity": 1.3, "hazmat_plume": 0.10,
    },
    {
        "id": "navi_mumbai", "name": "Navi Mumbai", "ward": "NMMC", "lat": 19.0330, "lng": 73.0297,
        "population": 430000, "density": 14.5, "elevation_m": 5.6, "drainage_index": 0.78,
        "vulnerability_index": 0.30, "coping_capacity": 0.82, "critical_infra": 0.72,
        "housing_fragility": 0.32, "industrial_exposure": 0.32, "wildland_interface": 0.15,
        "slope_deg": 1.0, "sensor_quality": 0.93,
        "rainfall_mm": 34.0, "tide_m": 3.70, "wind_kph": 60.0, "temperature_c": 29.2,
        "humidity_pct": 86.0, "soil_moisture": 0.82, "dryness": 0.15,
        "shaking_intensity": 1.2, "hazmat_plume": 0.08,
    },
]


# ---------------------------------------------------------------------------
# Shelters / hospitals
# ---------------------------------------------------------------------------
SHELTER_SEEDS: list[dict[str, Any]] = [
    {"id": "sh-bkc", "name": "MMRDA Grounds, BKC", "zone_id": "bandra", "lat": 19.0665, "lng": 72.8685,
     "capacity": 4500, "occupancy": 1680, "facilities": ["Medical post", "Potable water", "Generator", "Accessible"], "status": "open"},
    {"id": "sh-nsci", "name": "NSCI Dome, Worli", "zone_id": "worli", "lat": 19.0145, "lng": 72.8175,
     "capacity": 2800, "occupancy": 920, "facilities": ["Medical post", "Kitchen", "Generator", "Child care"], "status": "open"},
    {"id": "sh-kalina", "name": "Kalina Campus Grounds", "zone_id": "kurla", "lat": 19.0760, "lng": 72.8580,
     "capacity": 3200, "occupancy": 2380, "facilities": ["Medical post", "Pet relief", "Generator"], "status": "open"},
    {"id": "sh-andheri-sports", "name": "Andheri Sports Complex", "zone_id": "andheri", "lat": 19.1160, "lng": 72.8460,
     "capacity": 3600, "occupancy": 1450, "facilities": ["Medical post", "Kitchen", "Generator", "Accessible"], "status": "open"},
    {"id": "sh-thane-maidan", "name": "Thane Central Maidan", "zone_id": "thane", "lat": 19.2110, "lng": 72.9720,
     "capacity": 3800, "occupancy": 880, "facilities": ["Medical post", "Potable water", "Generator"], "status": "open"},
    {"id": "sh-vashi", "name": "CIDCO Grounds, Vashi", "zone_id": "navi_mumbai", "lat": 19.0430, "lng": 73.0120,
     "capacity": 3300, "occupancy": 1040, "facilities": ["Medical post", "Kitchen", "Generator", "Accessible"], "status": "open"},
    {"id": "sh-chembur-garden", "name": "Chembur Diamond Garden", "zone_id": "chembur", "lat": 19.0490, "lng": 72.8940,
     "capacity": 1800, "occupancy": 540, "facilities": ["First aid", "Potable water"], "status": "open"},
    {"id": "sh-borivali-ground", "name": "Borivali Municipal Ground", "zone_id": "borivali", "lat": 19.2280, "lng": 72.8550,
     "capacity": 2600, "occupancy": 420, "facilities": ["Medical post", "Kitchen", "Generator", "Accessible"], "status": "open"},
]

HOSPITAL_SEEDS: list[dict[str, Any]] = [
    {"id": "hos-kem", "name": "KEM Hospital", "zone_id": "worli", "lat": 19.0043, "lng": 72.8412,
     "beds": 1800, "icu_beds": 120, "load": 0.78, "status": "strained", "trauma_level": 1},
    {"id": "hos-sion", "name": "Sion Hospital", "zone_id": "dharavi", "lat": 19.0410, "lng": 72.8630,
     "beds": 1500, "icu_beds": 90, "load": 0.91, "status": "critical", "trauma_level": 1},
    {"id": "hos-lilavati", "name": "Lilavati Hospital", "zone_id": "bandra", "lat": 19.0505, "lng": 72.8350,
     "beds": 320, "icu_beds": 45, "load": 0.62, "status": "operational", "trauma_level": 2},
    {"id": "hos-cooper", "name": "Cooper Hospital", "zone_id": "andheri", "lat": 19.1070, "lng": 72.8650,
     "beds": 700, "icu_beds": 60, "load": 0.70, "status": "operational", "trauma_level": 2},
    {"id": "hos-thane-civil", "name": "Thane Civil Hospital", "zone_id": "thane", "lat": 19.1950, "lng": 72.9720,
     "beds": 600, "icu_beds": 50, "load": 0.65, "status": "operational", "trauma_level": 2},
]


# ---------------------------------------------------------------------------
# Resources
# ---------------------------------------------------------------------------
RESOURCE_SEEDS: list[dict[str, Any]] = [
    {"id": "BOAT-01", "name": "Boat Team Alpha", "type": "boat", "base_zone_id": "worli", "crew": 6, "capacity": 24, "readiness": 0.95},
    {"id": "BOAT-02", "name": "Boat Team Bravo", "type": "boat", "base_zone_id": "dharavi", "crew": 6, "capacity": 24, "readiness": 0.90},
    {"id": "BOAT-03", "name": "Boat Team Charlie", "type": "boat", "base_zone_id": "kurla", "crew": 5, "capacity": 20, "readiness": 0.86},
    {"id": "BOAT-04", "name": "Boat Team Delta", "type": "boat", "base_zone_id": "navi_mumbai", "crew": 5, "capacity": 20, "readiness": 0.88},
    {"id": "MED-01", "name": "Medical Strike Team 1", "type": "medical", "base_zone_id": "dharavi", "crew": 8, "capacity": 40, "readiness": 0.92},
    {"id": "MED-02", "name": "Medical Strike Team 2", "type": "medical", "base_zone_id": "bandra", "crew": 8, "capacity": 40, "readiness": 0.94},
    {"id": "MED-03", "name": "Medical Strike Team 3", "type": "medical", "base_zone_id": "andheri", "crew": 8, "capacity": 36, "readiness": 0.89},
    {"id": "MED-04", "name": "Rapid Triage Unit 4", "type": "medical", "base_zone_id": "borivali", "crew": 6, "capacity": 30, "readiness": 0.87},
    {"id": "SAR-01", "name": "Search & Rescue 1", "type": "sar", "base_zone_id": "kurla", "crew": 12, "capacity": 16, "readiness": 0.90},
    {"id": "SAR-02", "name": "Search & Rescue 2", "type": "sar", "base_zone_id": "bandra", "crew": 12, "capacity": 16, "readiness": 0.91},
    {"id": "SAR-03", "name": "Search & Rescue 3", "type": "sar", "base_zone_id": "chembur", "crew": 10, "capacity": 14, "readiness": 0.62},
    {"id": "SAR-04", "name": "Search & Rescue 4", "type": "sar", "base_zone_id": "thane", "crew": 11, "capacity": 16, "readiness": 0.86},
    {"id": "ENG-01", "name": "Pump & Drainage Unit 1", "type": "engineering", "base_zone_id": "kurla", "crew": 6, "capacity": 8, "readiness": 0.93},
    {"id": "ENG-02", "name": "Pump & Drainage Unit 2", "type": "engineering", "base_zone_id": "chembur", "crew": 6, "capacity": 8, "readiness": 0.88},
    {"id": "ENG-03", "name": "Heavy Engineering Unit 3", "type": "engineering", "base_zone_id": "andheri", "crew": 9, "capacity": 10, "readiness": 0.85},
    {"id": "FIRE-01", "name": "Fire & Rescue 1", "type": "fire", "base_zone_id": "chembur", "crew": 10, "capacity": 12, "readiness": 0.93},
    {"id": "FIRE-02", "name": "Fire & Rescue 2", "type": "fire", "base_zone_id": "borivali", "crew": 10, "capacity": 12, "readiness": 0.90},
    {"id": "FIRE-03", "name": "Fire & Rescue 3", "type": "fire", "base_zone_id": "thane", "crew": 9, "capacity": 12, "readiness": 0.64},
    {"id": "HAZ-01", "name": "Hazmat Response 1", "type": "hazmat", "base_zone_id": "chembur", "crew": 9, "capacity": 6, "readiness": 0.92},
    {"id": "HAZ-02", "name": "Hazmat Response 2", "type": "hazmat", "base_zone_id": "thane", "crew": 8, "capacity": 6, "readiness": 0.60},
    {"id": "POL-01", "name": "Police Coordination 1", "type": "police", "base_zone_id": "dharavi", "crew": 14, "capacity": 60, "readiness": 0.88},
    {"id": "POL-02", "name": "Police Coordination 2", "type": "police", "base_zone_id": "bandra", "crew": 14, "capacity": 60, "readiness": 0.90},
    {"id": "POL-03", "name": "Traffic & Perimeter 3", "type": "police", "base_zone_id": "thane", "crew": 12, "capacity": 50, "readiness": 0.86},
    {"id": "LOG-01", "name": "Relief Convoy 1", "type": "logistics", "base_zone_id": "kurla", "crew": 10, "capacity": 500, "readiness": 0.91},
    {"id": "LOG-02", "name": "Relief Convoy 2", "type": "logistics", "base_zone_id": "thane", "crew": 10, "capacity": 500, "readiness": 0.89},
    {"id": "UAV-01", "name": "Recon Drone Wing 1", "type": "drone", "base_zone_id": "andheri", "crew": 3, "capacity": 4, "readiness": 0.94},
    {"id": "UAV-02", "name": "Recon Drone Wing 2", "type": "drone", "base_zone_id": "navi_mumbai", "crew": 3, "capacity": 4, "readiness": 0.92},
]

# Pre-deployed resources at baseline (create a believable in-progress picture).
DEPLOYED_AT_BASELINE = {
    "SAR-02": "INC-2403",
    "MED-02": "INC-2403",
    "POL-02": "INC-2406",
}
MAINTENANCE_AT_BASELINE = {"SAR-03", "FIRE-03", "HAZ-02"}


# ---------------------------------------------------------------------------
# Road network — zones and shelters are graph nodes
# ---------------------------------------------------------------------------
ZONE_EDGE_SEEDS: list[tuple[str, str, str, float, float]] = [
    ("colaba", "worli", "Western Express corridor", 14, 5.2),
    ("colaba", "dharavi", "Dr. Annie Besant Road", 24, 9.5),
    ("worli", "dharavi", "Elphinstone Bridge Road", 12, 5.0),
    ("worli", "bandra", "Bandra–Worli Sea Link", 16, 7.5),
    ("dharavi", "bandra", "Mahim Causeway", 14, 6.2),
    ("dharavi", "kurla", "Sion–Dharavi Road", 11, 4.6),
    ("bandra", "kurla", "BKC Connector", 15, 6.5),
    ("bandra", "andheri", "Western Express Highway (South)", 19, 9.8),
    ("kurla", "andheri", "Andheri–Kurla Road", 13, 5.8),
    ("kurla", "chembur", "Kurla–Chembur Road", 9, 4.0),
    ("kurla", "mulund", "LBS Marg", 18, 8.8),
    ("andheri", "malad", "Western Express Highway (North)", 15, 7.2),
    ("andheri", "mulund", "Jogeshwari–Vikhroli Link Road", 20, 9.6),
    ("chembur", "navi_mumbai", "Sion–Panvel Expressway", 22, 12.5),
    ("chembur", "mulund", "Eastern Express Highway (South)", 12, 5.5),
    ("malad", "borivali", "S.V. Road (North)", 10, 4.8),
    ("malad", "mulund", "Goregaon–Mulund Link Road", 22, 11.0),
    ("borivali", "thane", "Ghodbunder Road", 22, 11.6),
    ("mulund", "thane", "Eastern Express Highway (North)", 10, 5.0),
    ("navi_mumbai", "thane", "Thane–Belapur Road", 24, 12.8),
    ("navi_mumbai", "mulund", "Vashi–Airoli Bridge", 20, 10.4),
]

SHELTER_EDGE_SEEDS: list[tuple[str, str, float, float]] = [
    ("sh-bkc", "bandra", 4, 1.6), ("sh-bkc", "kurla", 12, 5.6), ("sh-bkc", "dharavi", 12, 5.8), ("sh-bkc", "andheri", 17, 8.2),
    ("sh-nsci", "worli", 4, 1.5), ("sh-nsci", "colaba", 11, 4.8), ("sh-nsci", "dharavi", 10, 4.4), ("sh-nsci", "bandra", 16, 6.8),
    ("sh-kalina", "kurla", 4, 1.7), ("sh-kalina", "dharavi", 9, 3.8), ("sh-kalina", "bandra", 12, 5.2), ("sh-kalina", "chembur", 9, 3.9), ("sh-kalina", "andheri", 12, 5.3),
    ("sh-andheri-sports", "andheri", 4, 1.8), ("sh-andheri-sports", "kurla", 11, 4.9), ("sh-andheri-sports", "malad", 11, 5.0), ("sh-andheri-sports", "bandra", 15, 6.9),
    ("sh-thane-maidan", "thane", 4, 1.9), ("sh-thane-maidan", "mulund", 9, 4.2), ("sh-thane-maidan", "borivali", 17, 8.9), ("sh-thane-maidan", "navi_mumbai", 20, 10.5),
    ("sh-vashi", "navi_mumbai", 4, 2.0), ("sh-vashi", "chembur", 18, 9.8), ("sh-vashi", "thane", 20, 10.2),
    ("sh-chembur-garden", "chembur", 4, 1.6), ("sh-chembur-garden", "kurla", 8, 3.5), ("sh-chembur-garden", "navi_mumbai", 16, 8.6), ("sh-chembur-garden", "mulund", 10, 4.8),
    ("sh-borivali-ground", "borivali", 4, 1.8), ("sh-borivali-ground", "malad", 8, 3.7), ("sh-borivali-ground", "thane", 16, 8.2),
]


def _haversine_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    import math

    radius = 6371.0088
    p1, p2 = math.radians(lat1), math.radians(lat2)
    d_phi = math.radians(lat2 - lat1)
    d_lambda = math.radians(lon2 - lon1)
    a = math.sin(d_phi / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(d_lambda / 2) ** 2
    return 2 * radius * math.asin(min(1.0, math.sqrt(a)))


def build_edges() -> list[dict[str, Any]]:
    """Create the route graph. Distance is derived from node coordinates; base
    travel times are calibrated to typical Mumbai arterial speeds."""
    coords: dict[str, tuple[float, float]] = {}
    for zone in ZONE_SEEDS:
        coords[zone["id"]] = (zone["lat"], zone["lng"])
    for shelter in SHELTER_SEEDS:
        coords[shelter["id"]] = (shelter["lat"], shelter["lng"])

    def road_distance(u: str, v: str) -> float:
        a, b = coords[u], coords[v]
        return round(_haversine_km(a[0], a[1], b[0], b[1]) * 1.18, 1)

    edges: list[dict[str, Any]] = []
    for idx, (u, v, name, minutes, _dist) in enumerate(ZONE_EDGE_SEEDS, start=1):
        edges.append({
            "id": f"E-Z{idx:02d}", "from": u, "to": v, "name": name,
            "base_time_min": float(minutes), "distance_km": road_distance(u, v),
            "status": "open", "kind": "arterial",
        })
    for idx, (u, v, minutes, _dist) in enumerate(SHELTER_EDGE_SEEDS, start=1):
        edges.append({
            "id": f"E-S{idx:02d}", "from": u, "to": v, "name": "Shelter access road",
            "base_time_min": float(minutes), "distance_km": road_distance(u, v),
            "status": "open", "kind": "access",
        })
    return edges


# ---------------------------------------------------------------------------
# Baseline incidents — Monsoon flood scenario
# ---------------------------------------------------------------------------
INCIDENT_SEEDS: list[dict[str, Any]] = [
    {
        "id": "INC-2401", "title": "Chawl collapse risk — trapped residents in Dharavi",
        "description": "Three ground-floor chawls are under 1.4 m of water near the 90 Feet Road junction. Fourteen residents, including children, are stranded on rooftops. Approach from the north; the southern lane is impassable.",
        "hazard": "flood", "zone_id": "dharavi", "location_detail": "90 Feet Road, Dharavi",
        "severity": "critical", "status": "open", "people_affected": 120, "trapped": 14, "injuries": 4,
        "water_depth_m": 1.4, "source": "citizen_app", "reported_minutes_ago": 12,
        "required_resources": ["boat", "medical", "sar"],
    },
    {
        "id": "INC-2402", "title": "BEST buses stranded in flooded Kurla subway",
        "description": "Two buses and an auto-rickshaw are stuck in the Kurla subway with about 65 passengers on board. Water is rising toward window level. Traffic police have closed the inbound arm.",
        "hazard": "flood", "zone_id": "kurla", "location_detail": "Kurla Subway, LBS Marg",
        "severity": "high", "status": "open", "people_affected": 65, "trapped": 0, "injuries": 1,
        "water_depth_m": 1.1, "source": "traffic_control", "reported_minutes_ago": 18,
        "required_resources": ["boat", "police", "engineering"],
    },
    {
        "id": "INC-2403", "title": "Retaining wall collapse near Bandra station",
        "description": "A 12 m retaining wall has partially collapsed onto a pedestrian lane. Two people are feared trapped under debris and three have been injured. SAR-02 and MED-02 are on scene.",
        "hazard": "flood", "zone_id": "bandra", "location_detail": "Station Road, Bandra West",
        "severity": "high", "status": "in_progress", "people_affected": 12, "trapped": 2, "injuries": 3,
        "water_depth_m": 0.2, "source": "field_team", "reported_minutes_ago": 31,
        "required_resources": ["sar", "medical", "fire"],
        "assigned_units": [
            {"resource_id": "SAR-02", "name": "Search & Rescue 2", "type": "sar", "eta_min": 4},
            {"resource_id": "MED-02", "name": "Medical Strike Team 2", "type": "medical", "eta_min": 6},
        ],
    },
    {
        "id": "INC-2404", "title": "Chemical runoff entering Chembur nullah",
        "description": "Floodwater has overtopped a solvent storage bund in the Chembur industrial belt. A visible sheen is spreading toward the residential drain. Two workers report eye and throat irritation.",
        "hazard": "industrial", "zone_id": "chembur", "location_detail": "Chembur MIDC belt",
        "severity": "high", "status": "open", "people_affected": 40, "trapped": 0, "injuries": 2,
        "water_depth_m": 0.6, "source": "sensor_alert", "reported_minutes_ago": 24,
        "required_resources": ["hazmat", "engineering", "medical"],
    },
    {
        "id": "INC-2405", "title": "Andheri subway waterlogging halts traffic",
        "description": "The Andheri subway is under 0.8 m of water. Six vehicles are stalled and traffic is backing up on both approaches. No trapped passengers reported.",
        "hazard": "flood", "zone_id": "andheri", "location_detail": "Andheri Subway, SV Road",
        "severity": "medium", "status": "open", "people_affected": 30, "trapped": 0, "injuries": 0,
        "water_depth_m": 0.8, "source": "traffic_control", "reported_minutes_ago": 36,
        "required_resources": ["engineering", "police"],
    },
    {
        "id": "INC-2406", "title": "Wave overtopping at Worli sea face",
        "description": "High-tide waves are overtopping the sea wall and flooding the promenade. Police have cordoned the southern stretch. Three fishermen are unaccounted for near the rocks.",
        "hazard": "flood", "zone_id": "worli", "location_detail": "Worli Sea Face promenade",
        "severity": "medium", "status": "in_progress", "people_affected": 20, "trapped": 0, "injuries": 1,
        "water_depth_m": 0.5, "source": "field_team", "reported_minutes_ago": 44,
        "required_resources": ["police", "boat"],
        "assigned_units": [
            {"resource_id": "POL-02", "name": "Police Coordination 2", "type": "police", "eta_min": 5},
        ],
    },
    {
        "id": "INC-2407", "title": "Creek road inundation in Navi Mumbai",
        "description": "The service road along the Thane creek is flooded to 0.7 m near the holding pond. Around 55 commuters are sheltering in a nearby commercial block. One lane is blocked.",
        "hazard": "flood", "zone_id": "navi_mumbai", "location_detail": "Creek service road, Vashi",
        "severity": "medium", "status": "open", "people_affected": 55, "trapped": 0, "injuries": 0,
        "water_depth_m": 0.7, "source": "citizen_app", "reported_minutes_ago": 52,
        "required_resources": ["engineering", "police"],
    },
    {
        "id": "INC-2408", "title": "Nullah overflow threatening Borivali homes",
        "description": "The Dahisar nullah has breached its bank and water is entering 10 ground-floor homes. Residents have moved to the first floor. No injuries reported so far.",
        "hazard": "flood", "zone_id": "borivali", "location_detail": "Dahisar East, Borivali",
        "severity": "low", "status": "open", "people_affected": 45, "trapped": 0, "injuries": 0,
        "water_depth_m": 0.4, "source": "ward_control_room", "reported_minutes_ago": 64,
        "required_resources": ["engineering"],
    },
]

ALERT_SEEDS: list[dict[str, Any]] = [
    {"id": "AL-01", "level": "red", "hazard": "flood", "title": "Flash flood emergency — Mithi river catchment",
     "message": "Mithi river is flowing above the danger mark at Kurla. Low-lying areas in Dharavi, Kurla and Chembur are at severe flood risk. Avoid underpasses and creek-side roads.",
     "zone_ids": ["dharavi", "kurla", "chembur"], "issued_minutes_ago": 22, "source": "IMD + MCGM control room", "status": "active"},
    {"id": "AL-02", "level": "orange", "hazard": "flood", "title": "High tide + storm surge advisory",
     "message": "Tide of 4.15 m expected at 19:40 with onshore winds. Overtopping likely along Colaba, Worli, Bandra and Navi Mumbai sea fronts.",
     "zone_ids": ["colaba", "worli", "bandra", "navi_mumbai"], "issued_minutes_ago": 48, "source": "Indian National Centre for Ocean Information Services", "status": "active"},
    {"id": "AL-03", "level": "orange", "hazard": "industrial", "title": "Industrial runoff watch — Chembur belt",
     "message": "Floodwater is overwhelming stormwater bunds around the Chembur industrial estate. Elevated contamination risk in downstream drains.",
     "zone_ids": ["chembur", "thane"], "issued_minutes_ago": 26, "source": "MPCB sensor network", "status": "active"},
    {"id": "AL-04", "level": "yellow", "hazard": "flood", "title": "Hospital surge posture activated",
     "message": "Sion Hospital is at 91% load. All trauma units to keep 20% bed reserve and prepare field triage capacity.",
     "zone_ids": ["dharavi", "kurla"], "issued_minutes_ago": 15, "source": "Public Health Department", "status": "active"},
]

SCENARIO_SEED: dict[str, Any] = {
    "id": "monsoon-flood-2026",
    "name": "Monsoon Flood — Red Alert",
    "hazard": "flood",
    "hazard_label": "Urban Flood",
    "severity": "red",
    "alert_level": "red",
    "description": "An intense southwest monsoon spell has stalled over the Mumbai Metropolitan Region. A 4.15 m high tide is coinciding with 40–55 mm/h rainfall and a Mithi river above danger level.",
    "started_at": ago(210),
    "simulated": False,
    "intensity": 74,
    "origin_zone_id": None,
    "parameters": {
        "rainfall_band": "40–55 mm/h",
        "tide_peak_m": 4.15,
        "river_status": "Mithi above danger mark",
        "source": "Live baseline",
    },
}


def resource_status_seed() -> dict[str, dict[str, Any]]:
    statuses: dict[str, dict[str, Any]] = {}
    for res in RESOURCE_SEEDS:
        if res["id"] in MAINTENANCE_AT_BASELINE:
            statuses[res["id"]] = {"status": "maintenance", "assigned_incident": None}
        elif res["id"] in DEPLOYED_AT_BASELINE:
            statuses[res["id"]] = {"status": "deployed", "assigned_incident": DEPLOYED_AT_BASELINE[res["id"]]}
        else:
            statuses[res["id"]] = {"status": "available", "assigned_incident": None}
    return statuses


def build_base_state() -> dict[str, Any]:
    """Return a fresh, JSON-serialisable baseline state."""
    now = iso()
    zones: list[dict[str, Any]] = []
    for z in ZONE_SEEDS:
        zone = copy.deepcopy(z)
        zone["sensors_updated_at"] = now
        # risk fields are populated by the risk engine
        zone.update({
            "risk_score": 0.0, "risk_level": "low", "risk_delta": 0.0,
            "bn_prob": 0.0, "hazard_prob": 0.0, "casualty_prob": 0.0, "infra_prob": 0.0,
            "ml_flood_prob": 0.0, "confidence": 0.0, "evacuation_recommended": False,
            "factor_contributions": [], "drivers": [], "trigger_prob": 0.0,
        })
        zones.append(zone)

    incidents: list[dict[str, Any]] = []
    for seed in INCIDENT_SEEDS:
        item = copy.deepcopy(seed)
        minutes_ago = item.pop("reported_minutes_ago")
        reported_at = iso(utcnow() - timedelta(minutes=minutes_ago))
        item.setdefault("assigned_units", [])
        item.update({
            "created_at": reported_at, "updated_at": now, "reported_at": reported_at,
            "lat": 0.0, "lng": 0.0, "priority_score": 0.0, "priority_tier": "P3",
            "sla_minutes": 60, "ai_analysis": None,
            "timeline": [
                {"at": reported_at, "event": "Incident reported", "actor": item.get("source", "control_room").replace("_", " ").title()},
            ],
            "resolved_at": None,
        })
        incidents.append(item)

    resources: list[dict[str, Any]] = []
    status_map = resource_status_seed()
    for res in RESOURCE_SEEDS:
        item = copy.deepcopy(res)
        item.update(status_map[res["id"]])
        item["type_label"] = RESOURCE_TYPES[res["type"]]["label"]
        resources.append(item)

    shelters: list[dict[str, Any]] = []
    for sh in SHELTER_SEEDS:
        item = copy.deepcopy(sh)
        item["occupancy_pct"] = round(100.0 * item["occupancy"] / item["capacity"], 1)
        item["available"] = item["capacity"] - item["occupancy"]
        shelters.append(item)

    edges = build_edges()
    now_dt = utcnow()
    alerts: list[dict[str, Any]] = []
    for a in ALERT_SEEDS:
        item = copy.deepcopy(a)
        mins = item.pop("issued_minutes_ago")
        item["issued_at"] = iso(now_dt - timedelta(minutes=mins))
        alerts.append(item)

    activity = [
        {"id": "act-01", "ts": ago(12), "type": "incident", "severity": "critical", "title": "Critical rescue reported in Dharavi",
         "description": "14 residents trapped on rooftops near 90 Feet Road."},
        {"id": "act-02", "ts": ago(15), "type": "alert", "severity": "warning", "title": "Sion Hospital crosses 90% load",
         "description": "Public Health Department activated surge posture."},
        {"id": "act-03", "ts": ago(18), "type": "incident", "severity": "high", "title": "Buses stranded in Kurla subway",
         "description": "65 passengers on board; traffic control has closed the inbound arm."},
        {"id": "act-04", "ts": ago(22), "type": "sensor", "severity": "critical", "title": "Mithi river crosses danger mark",
         "description": "River gauge at Kurla reads 3.42 m and rising."},
        {"id": "act-05", "ts": ago(24), "type": "incident", "severity": "high", "title": "Chemical sheen detected in Chembur nullah",
         "description": "Solvent storage bund overtopped by floodwater."},
        {"id": "act-06", "ts": ago(31), "type": "dispatch", "severity": "info", "title": "SAR-02 and MED-02 on scene at Bandra",
         "description": "Retaining wall collapse response in progress."},
    ]

    return {
        "version": 1,
        "created_at": now,
        "updated_at": now,
        "scenario": copy.deepcopy(SCENARIO_SEED) | {"started_at": iso(now_dt - timedelta(minutes=210))},
        "zones": zones,
        "incidents": incidents,
        "resources": resources,
        "shelters": shelters,
        "hospitals": copy.deepcopy(HOSPITAL_SEEDS),
        "edges": edges,
        "alerts": alerts,
        "activity": activity,
        "risk_history": [],
        "allocation": None,
        "agent_run": None,
        "agent_runs_count": 0,
        "dispatches": [],
    }
