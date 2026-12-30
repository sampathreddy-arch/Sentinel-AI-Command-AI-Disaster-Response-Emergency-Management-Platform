"""Mamdani fuzzy inference system for incident triage.

Inputs (crisp → fuzzified):
  * Life threat (0–10)
  * Population impact (0–10)
  * Time pressure (0–10)

Output: urgency on a 0–100 universe with four linguistic sets
(low, moderate, high, critical). A 27-rule Mamdani rule base is evaluated with
min-implication and max-aggregation, then defuzzified by centroid.
Zone social vulnerability applies a small, bounded equity adjustment.
"""
from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

GRID = list(range(0, 101))
LEVELS = ("low", "medium", "high")


def _trimf(x: float, a: float, b: float, c: float) -> float:
    if x <= a or x >= c:
        return 0.0
    if x <= b:
        return (x - a) / (b - a) if b > a else 1.0
    return (c - x) / (c - b) if c > b else 1.0


def _trapmf(x: float, a: float, b: float, c: float, d: float) -> float:
    # Tolerate degenerate shoulders: a == b is a left shoulder (μ = 1 at x = 0),
    # c == d is a right shoulder (μ = 1 at x = 10 / 100).
    if a == b and x <= c:
        return 1.0
    if c == d and x >= b:
        return 1.0
    if x <= a or x >= d:
        return 0.0
    if x < b:
        return (x - a) / (b - a) if b > a else 1.0
    if x <= c:
        return 1.0
    return (d - x) / (d - c) if d > c else 1.0


def _mu_kind(x: float, kind: str) -> dict[str, float]:
    """Membership for the shared low / medium / high vocabulary."""
    if kind == "standard":
        return {
            "low": _trapmf(x, 0, 0, 3.0, 5.0),
            "medium": _trimf(x, 3.0, 5.5, 8.0),
            "high": _trapmf(x, 5.5, 7.5, 10, 10),
        }
    if kind == "population":
        return {
            "low": _trapmf(x, 0, 0, 2.4, 4.4),
            "medium": _trimf(x, 2.4, 4.6, 6.8),
            "high": _trapmf(x, 5.2, 7.2, 10, 10),
        }
    # time pressure: slightly more eager to classify as high
    return {
        "low": _trapmf(x, 0, 0, 2.2, 4.2),
        "medium": _trimf(x, 2.4, 4.8, 7.2),
        "high": _trapmf(x, 5.2, 7.0, 10, 10),
    }


def _out_set(idx: int, x: float) -> float:
    if idx == 0:  # low
        return _trimf(x, 0, 14, 34)
    if idx == 1:  # moderate
        return _trimf(x, 24, 41, 58)
    if idx == 2:  # high
        return _trimf(x, 52, 68, 83)
    return _trapmf(x, 78, 89, 100, 100)  # critical


# RULE_TABLE[(life, population, time)] -> output set index
# (0 low, 1 moderate, 2 high, 3 critical) for all 27 rules.
RULE_TABLE: dict[tuple[str, str, str], int] = {
    # life = high
    ("high", "low", "low"): 2, ("high", "low", "medium"): 2, ("high", "low", "high"): 2,
    ("high", "medium", "low"): 2, ("high", "medium", "medium"): 3, ("high", "medium", "high"): 3,
    ("high", "high", "low"): 3, ("high", "high", "medium"): 3, ("high", "high", "high"): 3,
    # life = medium
    ("medium", "low", "low"): 1, ("medium", "low", "medium"): 1, ("medium", "low", "high"): 2,
    ("medium", "medium", "low"): 1, ("medium", "medium", "medium"): 2, ("medium", "medium", "high"): 3,
    ("medium", "high", "low"): 2, ("medium", "high", "medium"): 3, ("medium", "high", "high"): 3,
    # life = low
    ("low", "low", "low"): 0, ("low", "low", "medium"): 0, ("low", "low", "high"): 1,
    ("low", "medium", "low"): 0, ("low", "medium", "medium"): 1, ("low", "medium", "high"): 2,
    ("low", "high", "low"): 1, ("low", "high", "medium"): 2, ("low", "high", "high"): 3,
}

OUTPUT_LABELS = ("Low", "Moderate", "High", "Critical")
TIER_LABELS = {"P1": "Critical", "P2": "Urgent", "P3": "Priority", "P4": "Routine"}
TIER_SLA = {"P1": 15, "P2": 30, "P3": 60, "P4": 120}

SEVERITY_LIFE = {"critical": 5.0, "high": 3.9, "medium": 2.1, "low": 0.8}
SEVERITY_TIME = {"critical": 3.2, "high": 2.2, "medium": 0.8, "low": 0.2}


def _elapsed_minutes(reported_at: str | None, now: datetime | None = None) -> float:
    if not reported_at:
        return 0.0
    now = now or datetime.now(timezone.utc)
    try:
        reported = datetime.fromisoformat(reported_at.replace("Z", "+00:00"))
    except ValueError:
        return 0.0
    if reported.tzinfo is None:
        reported = reported.replace(tzinfo=timezone.utc)
    return max(0.0, (now - reported).total_seconds() / 60.0)


def _clip(value: float, low: float, high: float) -> float:
    return max(low, min(high, value))


def incident_inputs(incident: dict[str, Any], vulnerability_index: float = 0.5,
                    reported_at: str | None = None, now: datetime | None = None) -> dict[str, float]:
    severity = incident.get("severity", "medium")
    hazard = incident.get("hazard", "flood")
    depth = float(incident.get("water_depth_m") or 0.0)
    trapped = int(incident.get("trapped") or 0)
    injuries = int(incident.get("injuries") or 0)
    affected = int(incident.get("people_affected") or 0)

    definition_boost = 0.0
    if hazard == "flood":
        definition_boost = 0.9 if depth >= 1.0 else 0.5 if depth >= 0.5 else 0.2 if depth >= 0.2 else 0.0
    elif hazard in ("industrial", "wildfire", "earthquake", "landslide", "cyclone"):
        definition_boost = 0.7

    life = (
        SEVERITY_LIFE.get(severity, 2.0)
        + min(4.8, trapped * 0.55)
        + min(2.4, injuries * 0.45)
        + definition_boost
    )
    life = _clip(life, 0.0, 10.0)

    population = 0.0 if affected == 0 and trapped == 0 else (1.2 + affected / 22.0 + trapped * 0.22 + injuries * 0.18)
    population = _clip(population, 0.0, 10.0)

    source_time = incident.get("reported_at") or reported_at
    elapsed = _elapsed_minutes(source_time, now)
    time_pressure = _clip(elapsed / 10.0 + SEVERITY_TIME.get(severity, 0.8) + definition_boost, 0.0, 10.0)

    return {
        "life_threat": round(life, 2),
        "population_impact": round(population, 2),
        "time_pressure": round(time_pressure, 2),
        "elapsed_minutes": round(elapsed, 1),
    }


def evaluate(incident: dict[str, Any], vulnerability_index: float = 0.5,
             reported_at: str | None = None, now: datetime | None = None) -> dict[str, Any]:
    """Run fuzzification, Mamdani inference and centroid defuzzification."""
    inputs = incident_inputs(incident, vulnerability_index, reported_at, now)
    life = inputs["life_threat"]
    population = inputs["population_impact"]
    time_pressure = inputs["time_pressure"]

    mu_life = _mu_kind(life, "standard")
    mu_pop = _mu_kind(population, "population")
    mu_time = _mu_kind(time_pressure, "time")

    aggregated = [0.0] * len(GRID)
    fired: list[dict[str, Any]] = []

    for life_level in LEVELS:
        for pop_level in LEVELS:
            for time_level in LEVELS:
                strength = min(mu_life[life_level], mu_pop[pop_level], mu_time[time_level])
                if strength <= 1e-6:
                    continue
                out_idx = RULE_TABLE[(life_level, pop_level, time_level)]
                fired.append({
                    "rule": f"IF life is {life_level} AND population is {pop_level} AND time is {time_level} THEN urgency is {OUTPUT_LABELS[out_idx].lower()}",
                    "strength": round(strength, 3),
                    "output": OUTPUT_LABELS[out_idx],
                })
                for idx, x in enumerate(GRID):
                    clipped = min(_out_set(out_idx, x), strength)
                    if clipped > aggregated[idx]:
                        aggregated[idx] = clipped

    area = sum(aggregated)
    crisp = sum(x * mu for x, mu in zip(GRID, aggregated)) / area if area > 0 else 20.0
    equity_adjustment = round(_clip((vulnerability_index - 0.45) * 8.0, -3.0, 4.5), 1)
    final_score = round(_clip(crisp + equity_adjustment, 0.0, 100.0), 1)

    if final_score >= 75:
        tier = "P1"
    elif final_score >= 55:
        tier = "P2"
    elif final_score >= 32:
        tier = "P3"
    else:
        tier = "P4"

    fired.sort(key=lambda item: item["strength"], reverse=True)
    return {
        "score": final_score,
        "crisp_score": round(crisp, 1),
        "equity_adjustment": equity_adjustment,
        "tier": tier,
        "tier_label": TIER_LABELS[tier],
        "sla_minutes": TIER_SLA[tier],
        "inputs": inputs,
        "memberships": {
            "life_threat": {k: round(v, 3) for k, v in mu_life.items()},
            "population_impact": {k: round(v, 3) for k, v in mu_pop.items()},
            "time_pressure": {k: round(v, 3) for k, v in mu_time.items()},
        },
        "triggered_rules": fired[:6],
        "rules_fired_count": len(fired),
        "method": "Mamdani (min–max) + centroid, 27 rules",
    }


def priority_band(score: float) -> tuple[str, str]:
    if score >= 75:
        return "P1", "Critical"
    if score >= 55:
        return "P2", "Urgent"
    if score >= 32:
        return "P3", "Priority"
    return "P4", "Routine"
