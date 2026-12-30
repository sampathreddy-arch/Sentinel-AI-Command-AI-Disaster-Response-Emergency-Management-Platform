"""Multi-hazard zone risk engine.

Combines:
  * hazard-specific soft evidence extracted from live sensors and static exposure,
  * exact Bayesian inference in HazardImpactNet,
  * a supervised flood-risk ML ensemble member,
  * Shapley-value attribution of each evidence node.
"""
from __future__ import annotations

import math
from typing import Any

from .bayesian import enumerate_network, shapley_contributions
from .ml_model import get_flood_model

HAZARD_LABELS: dict[str, str] = {
    "flood": "Urban flood",
    "cyclone": "Cyclone",
    "earthquake": "Earthquake",
    "landslide": "Landslide",
    "wildfire": "Wildfire",
    "industrial": "Industrial accident",
}

FACTOR_LABELS: dict[str, str] = {
    "T": "Hazard trigger",
    "V": "Vulnerability",
    "E": "Population exposure",
    "C": "Low coping capacity",
}

FLOOD_ML_WEIGHT = 0.32
FLOOD_BN_WEIGHT = 0.68


def clip(value: float, low: float, high: float) -> float:
    return max(low, min(high, value))


def sigmoid(value: float) -> float:
    if value >= 0:
        z = math.exp(-min(value, 60))
        return 1.0 / (1.0 + z)
    z = math.exp(max(value, -60))
    return z / (1.0 + z)


def risk_band(prob: float) -> tuple[str, str]:
    if prob >= 0.65:
        return "severe", "Severe"
    if prob >= 0.45:
        return "high", "High"
    if prob >= 0.25:
        return "moderate", "Moderate"
    return "low", "Low"


# ---------------------------------------------------------------------------
# Hazard-specific soft evidence
# ---------------------------------------------------------------------------
def trigger_evidence(hazard: str, zone: dict[str, Any]) -> tuple[float, str]:
    rain = float(zone["rainfall_mm"])
    tide = float(zone["tide_m"])
    wind = float(zone["wind_kph"])
    temp = float(zone["temperature_c"])
    humidity = float(zone["humidity_pct"])
    soil = float(zone["soil_moisture"])
    dryness = float(zone["dryness"])
    shaking = float(zone["shaking_intensity"])
    plume = float(zone["hazmat_plume"])
    slope = float(zone["slope_deg"])

    if hazard == "flood":
        p = sigmoid(-4.6 + 0.070 * rain + 0.50 * tide)
        label = f"Rainfall {rain:.0f} mm/h · tide {tide:.2f} m"
    elif hazard == "cyclone":
        p = sigmoid((wind - 85.0) / 18.0 + (tide - 3.4) * 0.35)
        label = f"Wind {wind:.0f} km/h · tide {tide:.2f} m"
    elif hazard == "earthquake":
        p = sigmoid((shaking - 6.0) * 1.35)
        label = f"Ground shaking MMI {shaking:.1f}"
    elif hazard == "landslide":
        p = sigmoid(-6.5 + 0.045 * rain + 0.055 * slope + 3.0 * soil)
        label = f"Rainfall {rain:.0f} mm/h · slope {slope:.1f}° · soil saturation {soil * 100:.0f}%"
    elif hazard == "wildfire":
        p = sigmoid(
            -5.8
            + 0.09 * (temp - 28.0)
            + 0.035 * wind
            + 5.2 * dryness
            - 0.045 * (humidity - 60.0)
            + 1.8 * float(zone["wildland_interface"])
            - 1.5 * (soil - 0.5)
        )
        label = f"{temp:.0f}°C · humidity {humidity:.0f}% · wind {wind:.0f} km/h · dryness {dryness:.2f}"
    else:  # industrial
        p = sigmoid(-5.0 + 4.8 * plume + 2.4 * float(zone["industrial_exposure"]) + 0.012 * wind)
        label = f"Containment plume {plume:.2f} · industrial exposure {float(zone['industrial_exposure']):.2f}"
    return clip(p, 0.001, 0.999), label


def evidence_probabilities(hazard: str, zone: dict[str, Any]) -> dict[str, Any]:
    vuln = float(zone["vulnerability_index"])
    drain = float(zone["drainage_index"])
    elev = float(zone["elevation_m"])
    density = float(zone["density"])
    coping = float(zone["coping_capacity"])
    critical = float(zone["critical_infra"])
    housing = float(zone["housing_fragility"])
    wildland = float(zone["wildland_interface"])
    slope = float(zone["slope_deg"])

    low_elev = clip((7.0 - elev) / 6.0, 0.0, 1.0)
    dens50 = clip(density / 50.0, 0.0, 1.0)
    slope_norm = clip(slope / 10.0, 0.0, 1.0)

    if hazard == "flood":
        v_raw = 0.55 * vuln + 0.27 * (1.0 - drain) + 0.18 * low_elev
        e_raw = 0.08 + 0.80 * dens50 + 0.12 * critical
        v_text = f"Vulnerability {vuln:.2f} · drainage {drain:.2f} · elevation {elev:.1f} m"
    elif hazard == "cyclone":
        v_raw = 0.46 * vuln + 0.32 * housing + 0.22 * (1.0 - drain)
        e_raw = 0.06 + 0.80 * dens50 + 0.14 * critical
        v_text = f"Vulnerability {vuln:.2f} · housing fragility {housing:.2f} · drainage {drain:.2f}"
    elif hazard == "earthquake":
        v_raw = 0.50 * vuln + 0.38 * housing + 0.12 * (1.0 - drain)
        e_raw = 0.06 + 0.82 * dens50 + 0.12 * critical
        v_text = f"Vulnerability {vuln:.2f} · building fragility {housing:.2f}"
    elif hazard == "landslide":
        v_raw = 0.42 * vuln + 0.38 * slope_norm + 0.20 * housing
        e_raw = 0.06 + 0.82 * dens50 + 0.12 * wildland
        v_text = f"Vulnerability {vuln:.2f} · slope {slope:.1f}° · housing fragility {housing:.2f}"
    elif hazard == "wildfire":
        v_raw = 0.54 * vuln + 0.32 * wildland + 0.14 * housing
        e_raw = 0.06 + 0.64 * dens50 + 0.30 * wildland
        v_text = f"Vulnerability {vuln:.2f} · wildland interface {wildland:.2f} · housing fragility {housing:.2f}"
    else:  # industrial
        v_raw = 0.62 * vuln + 0.24 * critical + 0.14 * housing
        e_raw = 0.10 + 0.72 * dens50 + 0.18 * critical
        v_text = f"Vulnerability {vuln:.2f} · critical infrastructure {critical:.2f} · housing fragility {housing:.2f}"

    p_v = clip(0.06 + 0.90 * v_raw, 0.05, 0.95)
    p_e = clip(e_raw, 0.05, 0.95)
    p_c = clip(1.02 - coping, 0.08, 0.95)
    return {
        "pV": p_v, "pE": p_e, "pC": p_c,
        "v_text": v_text,
        "e_text": f"{density:.1f}k people/km² · critical infrastructure {critical:.2f}",
        "c_text": f"Coping capacity {coping:.2f} ({'limited' if coping < 0.5 else 'moderate' if coping < 0.7 else 'strong'})",
    }


def driver_tags(hazard: str, zone: dict[str, Any], p_t: float) -> list[str]:
    if hazard == "flood":
        return [
            f"Rain {float(zone['rainfall_mm']):.0f} mm/h",
            f"Tide {float(zone['tide_m']):.2f} m",
            f"Elevation {float(zone['elevation_m']):.1f} m",
            f"Drainage {float(zone['drainage_index']) * 100:.0f}%",
        ]
    if hazard == "cyclone":
        return [f"Wind {float(zone['wind_kph']):.0f} km/h", f"Tide {float(zone['tide_m']):.2f} m",
                f"Housing fragility {float(zone['housing_fragility']) * 100:.0f}%"]
    if hazard == "earthquake":
        return [f"Shaking MMI {float(zone['shaking_intensity']):.1f}", f"Building fragility {float(zone['housing_fragility']) * 100:.0f}%",
                f"Density {float(zone['density']):.1f}k/km²"]
    if hazard == "landslide":
        return [f"Rain {float(zone['rainfall_mm']):.0f} mm/h", f"Slope {float(zone['slope_deg']):.1f}°",
                f"Soil moisture {float(zone['soil_moisture']) * 100:.0f}%"]
    if hazard == "wildfire":
        return [f"{float(zone['temperature_c']):.0f}°C", f"Humidity {float(zone['humidity_pct']):.0f}%",
                f"Dryness {float(zone['dryness']) * 100:.0f}%", f"Wind {float(zone['wind_kph']):.0f} km/h"]
    return [f"Plume {float(zone['hazmat_plume']) * 100:.0f}%", f"Industrial exposure {float(zone['industrial_exposure']) * 100:.0f}%",
            f"Wind {float(zone['wind_kph']):.0f} km/h"]


# ---------------------------------------------------------------------------
# Main zone scoring function
# ---------------------------------------------------------------------------
def score_zone(hazard: str, zone: dict[str, Any], previous_score: float | None = None) -> dict[str, Any]:
    model = get_flood_model()
    p_t, trigger_text = trigger_evidence(hazard, zone)
    ev = evidence_probabilities(hazard, zone)

    posterior = enumerate_network(p_t, ev["pV"], ev["pE"], ev["pC"])
    ml_flood = model.predict_proba(zone)

    if hazard == "flood":
        final_prob = FLOOD_BN_WEIGHT * posterior["risk"] + FLOOD_ML_WEIGHT * ml_flood
        bn_weight = FLOOD_BN_WEIGHT
    else:
        final_prob = posterior["risk"]
        bn_weight = 1.0

    level, label = risk_band(final_prob)
    shap = shapley_contributions(p_t, ev["pV"], ev["pE"], ev["pC"])
    evidence_text = {
        "T": trigger_text,
        "V": ev["v_text"],
        "E": ev["e_text"],
        "C": ev["c_text"],
    }
    raw_probs = {"T": p_t, "V": ev["pV"], "E": ev["pE"], "C": ev["pC"]}
    factors: list[dict[str, Any]] = []
    for key in ("T", "V", "E", "C"):
        points = round(100.0 * bn_weight * shap[key], 1)
        factors.append({
            "key": key,
            "label": FACTOR_LABELS[key],
            "evidence": evidence_text[key],
            "impact_points": points,
            "direction": "risk" if points >= 0 else "protective",
            "evidence_probability": round(raw_probs[key], 3),
        })
    factors.sort(key=lambda item: item["impact_points"], reverse=True)

    agreement = 1.0 - abs(posterior["risk"] - ml_flood)
    confidence = clip(0.58 + 0.25 * float(zone["sensor_quality"]) + 0.22 * agreement, 0.55, 0.97)

    delta = 0.0
    if previous_score is not None:
        delta = round(final_prob * 100.0 - float(previous_score), 1)

    return {
        "hazard": hazard,
        "trigger_prob": round(p_t, 4),
        "bn_prob": round(posterior["risk"], 4),  # exact Bayesian posterior
        "hazard_prob": round(posterior["pH"], 4),
        "casualty_prob": round(posterior["pK"], 4),
        "infra_prob": round(posterior["pI"], 4),
        "ml_flood_prob": round(ml_flood, 4),
        "risk_prob": round(final_prob, 4),
        "risk_score": round(final_prob * 100.0, 1),
        "risk_level": level,
        "risk_label": label,
        "risk_delta": delta,
        "confidence": round(confidence, 3),
        "evacuation_recommended": final_prob >= 0.65,
        "factor_contributions": factors,
        "drivers": driver_tags(hazard, zone, p_t),
        "bn_weight": bn_weight,
        "ml_weight": 1.0 - bn_weight if hazard == "flood" else 0.0,
        "evidence": {k: round(v, 4) for k, v in raw_probs.items()},
        "evidence_text": evidence_text,
    }


def apply_risk_to_zone(hazard: str, zone: dict[str, Any], previous_score: float | None = None) -> dict[str, Any]:
    """Compute scores and merge them into a zone dict (mutates and returns it)."""
    scored = score_zone(hazard, zone, previous_score=previous_score)
    for key in (
        "trigger_prob", "bn_prob", "hazard_prob", "casualty_prob", "infra_prob",
        "ml_flood_prob", "risk_prob", "risk_score", "risk_level", "risk_label", "risk_delta",
        "confidence", "evacuation_recommended", "factor_contributions", "drivers",
        "bn_weight", "ml_weight", "evidence", "evidence_text",
    ):
        zone[key] = scored[key]
    return zone


def score_zones(hazard: str, zones: list[dict[str, Any]], previous: dict[str, float] | None = None) -> list[dict[str, Any]]:
    previous = previous or {}
    for zone in zones:
        apply_risk_to_zone(hazard, zone, previous_score=previous.get(zone["id"]))
    zones.sort(key=lambda z: z["risk_score"], reverse=True)
    return zones
