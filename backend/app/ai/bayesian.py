"""Exact inference in the HazardImpactNet Bayesian belief network.

Graph (binary states: 0 = low / absent, 1 = high / present)

    Trigger (T) ─┐
                 ├──► Hazard impact (H) ──► Casualty risk (K)   ◄── Exposure (E)
    Vulnerability┘                       └──► Infra failure (I)  ◄── Low coping (C)
          (V)

T, V, E and C are soft evidence nodes (their probability of being "high" can be
any value in [0, 1]).  H, K and I are latent.  Conditional probability tables are
noisy-OR, so every cause contributes independently and transparently.

Because the latent tree has only seven binary variables, we perform exact
enumeration over four independent evidence variables and marginalise the three
latent variables analytically.  No sampling approximation is used.
"""
from __future__ import annotations

from itertools import combinations
from math import factorial
from typing import Any


# (leak probability, [(parent, causal weight), ...]) for each latent variable
CPTS: dict[str, dict[str, Any]] = {
    "H": {"leak": 0.035, "parents": [("T", 0.80), ("V", 0.26)]},
    "K": {"leak": 0.015, "parents": [("H", 0.64), ("E", 0.25)]},
    "I": {"leak": 0.030, "parents": [("H", 0.70), ("C", 0.30)]},
}

NETWORK_INFO: dict[str, Any] = {
    "name": "HazardImpactNet",
    "inference": "Exact enumeration (no sampling)",
    "description": "A causal belief network linking hazard trigger, vulnerability, exposure and coping capacity to impact, casualty and infrastructure-failure risk.",
    "nodes": [
        {"id": "T", "label": "Hazard trigger", "kind": "evidence", "states": ["contained", "triggered"]},
        {"id": "V", "label": "Vulnerability", "kind": "evidence", "states": ["low", "high"]},
        {"id": "E", "label": "Exposure", "kind": "evidence", "states": ["low", "high"]},
        {"id": "C", "label": "Low coping capacity", "kind": "evidence", "states": ["adequate", "limited"]},
        {"id": "H", "label": "Hazard impact", "kind": "latent", "states": ["limited", "severe"]},
        {"id": "K", "label": "Casualty risk", "kind": "latent", "states": ["low", "high"]},
        {"id": "I", "label": "Infrastructure failure", "kind": "latent", "states": ["low", "high"]},
    ],
    "edges": [
        {"source": "T", "target": "H", "mechanism": "Noisy-OR"},
        {"source": "V", "target": "H", "mechanism": "Noisy-OR"},
        {"source": "H", "target": "K", "mechanism": "Noisy-OR"},
        {"source": "E", "target": "K", "mechanism": "Noisy-OR"},
        {"source": "H", "target": "I", "mechanism": "Noisy-OR"},
        {"source": "C", "target": "I", "mechanism": "Noisy-OR"},
    ],
    "cpts": [
        {
            "node": node,
            "leak": cfg["leak"],
            "weights": [{"parent": p, "weight": w} for p, w in cfg["parents"]],
            "formula": "P(node=1 | parents) = 1 − (1 − leak) · Π(1 − wᵢ · parentᵢ)",
        }
        for node, cfg in CPTS.items()
    ],
    "risk_aggregation": "risk = 0.65·P(H) + 0.20·P(K) + 0.15·P(I)",
}


def _noisy_or(active_parents: dict[str, int], leak: float, parents: list[tuple[str, float]]) -> float:
    remaining = 1.0 - leak
    for name, weight in parents:
        if active_parents.get(name, 0):
            remaining *= 1.0 - weight
    return 1.0 - remaining


def enumerate_network(p_t: float, p_v: float, p_e: float, p_c: float) -> dict[str, float]:
    """Exact posterior marginals for soft evidence on T, V, E and C."""
    p_t = min(max(float(p_t), 0.0), 1.0)
    p_v = min(max(float(p_v), 0.0), 1.0)
    p_e = min(max(float(p_e), 0.0), 1.0)
    p_c = min(max(float(p_c), 0.0), 1.0)

    p_h = p_k = p_i = 0.0
    h_cfg, k_cfg, i_cfg = CPTS["H"], CPTS["K"], CPTS["I"]

    for t in (0, 1):
        wt = p_t if t else 1.0 - p_t
        for v in (0, 1):
            wv = p_v if v else 1.0 - p_v
            for e in (0, 1):
                we = p_e if e else 1.0 - p_e
                for c in (0, 1):
                    wc = p_c if c else 1.0 - p_c
                    w = wt * wv * we * wc
                    if w == 0.0:
                        continue
                    ph1 = _noisy_or({"T": t, "V": v}, h_cfg["leak"], h_cfg["parents"])
                    ph0 = 1.0 - ph1
                    pk1 = ph1 * _noisy_or({"H": 1, "E": e}, k_cfg["leak"], k_cfg["parents"]) + ph0 * _noisy_or(
                        {"H": 0, "E": e}, k_cfg["leak"], k_cfg["parents"]
                    )
                    pi1 = ph1 * _noisy_or({"H": 1, "C": c}, i_cfg["leak"], i_cfg["parents"]) + ph0 * _noisy_or(
                        {"H": 0, "C": c}, i_cfg["leak"], i_cfg["parents"]
                    )
                    p_h += w * ph1
                    p_k += w * pk1
                    p_i += w * pi1

    risk = 0.65 * p_h + 0.20 * p_k + 0.15 * p_i
    return {"pH": p_h, "pK": p_k, "pI": p_i, "risk": risk}


def risk_from_evidence(p_t: float, p_v: float, p_e: float, p_c: float) -> float:
    return enumerate_network(p_t, p_v, p_e, p_c)["risk"]


def shapley_contributions(p_t: float, p_v: float, p_e: float, p_c: float) -> dict[str, float]:
    """Exact Shapley decomposition of composite risk across the four evidence nodes.

    The values sum to risk(evidence) − risk(no evidence) and therefore explain
    exactly how much each factor contributed to the current risk score.
    """
    evidence = {"T": min(max(float(p_t), 0.0), 1.0), "V": min(max(float(p_v), 0.0), 1.0),
                "E": min(max(float(p_e), 0.0), 1.0), "C": min(max(float(p_c), 0.0), 1.0)}
    keys = ["T", "V", "E", "C"]
    n = len(keys)
    cache: dict[tuple[str, ...], float] = {}

    def value(active: tuple[str, ...]) -> float:
        active_set = set(active)
        key = tuple(k for k in keys if k in active_set)
        if key not in cache:
            cache[key] = risk_from_evidence(
                evidence["T"] if "T" in key else 0.0,
                evidence["V"] if "V" in key else 0.0,
                evidence["E"] if "E" in key else 0.0,
                evidence["C"] if "C" in key else 0.0,
            )
        return cache[key]

    result: dict[str, float] = {}
    fact_n = factorial(n)
    for key in keys:
        others = [k for k in keys if k != key]
        shap = 0.0
        for size in range(n):
            weight = factorial(size) * factorial(n - size - 1) / fact_n
            for subset in combinations(others, size):
                base = value(tuple(subset))
                with_key = value(tuple(subset) + (key,))
                shap += weight * (with_key - base)
        result[key] = shap
    return result
