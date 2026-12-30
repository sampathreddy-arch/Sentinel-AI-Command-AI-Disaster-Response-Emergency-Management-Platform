"""Explainable flood-risk machine learning model.

A regularised logistic regression classifier trained from scratch with NumPy on a
reproducible synthetic historical dataset. No opaque third-party model artefact is
required, which keeps the research demo portable and fully inspectable.
"""
from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Any

import numpy as np


FEATURES: list[dict[str, Any]] = [
    {
        "key": "rainfall_mm",
        "label": "Rainfall intensity",
        "unit": "mm/h",
        "effect": "increases risk",
        "description": "Short-duration rainfall intensity over the ward.",
    },
    {
        "key": "tide_m",
        "label": "Tide / surge level",
        "unit": "m",
        "effect": "increases risk",
        "description": "Coastal water level reducing gravity drainage.",
    },
    {
        "key": "elevation_m",
        "label": "Ground elevation",
        "unit": "m",
        "effect": "reduces risk",
        "description": "Higher ground drains faster and floods less often.",
    },
    {
        "key": "drainage_index",
        "label": "Drainage capacity",
        "unit": "0–1",
        "effect": "reduces risk",
        "description": "Composite condition of stormwater drains and pumping stations.",
    },
    {
        "key": "density",
        "label": "Population density",
        "unit": "k/km²",
        "effect": "increases risk",
        "description": "Exposure multiplier for flood consequences.",
    },
    {
        "key": "vulnerability_index",
        "label": "Social vulnerability",
        "unit": "0–1",
        "effect": "increases risk",
        "description": "Share of informal housing, elderly and low-income households.",
    },
]


def _sigmoid(x: np.ndarray | float) -> np.ndarray | float:
    arr = np.asarray(x, dtype=float)
    return 1.0 / (1.0 + np.exp(-np.clip(arr, -40, 40)))


@dataclass
class LogisticRiskModel:
    seed: int = 42
    n_samples: int = 1400
    iterations: int = 1800
    learning_rate: float = 0.2
    l2: float = 0.03

    def __post_init__(self) -> None:
        self.weights: np.ndarray | None = None
        self.bias: float = 0.0
        self.mean: np.ndarray | None = None
        self.std: np.ndarray | None = None
        self.metrics: dict[str, Any] = {}
        self.feature_importance: list[dict[str, Any]] = []
        self.calibration: list[dict[str, Any]] = []
        self.trained_at: str | None = None
        self.train_size = 0
        self.test_size = 0
        self.positive_rate = 0.0
        self.final_loss = 0.0

    # ------------------------------------------------------------------ data
    def _generate_dataset(self) -> tuple[np.ndarray, np.ndarray]:
        rng = np.random.default_rng(self.seed)
        n = self.n_samples
        rain = np.clip(rng.gamma(shape=2.2, scale=16.0, size=n), 0, 190)
        tide = np.clip(rng.normal(3.2, 0.75, size=n), 1.4, 6.0)
        elevation = np.clip(rng.lognormal(1.72, 0.55, size=n), 1.0, 25.0)
        drainage = np.clip(rng.normal(0.58, 0.16, size=n), 0.14, 0.95)
        density = np.clip(rng.normal(24.0, 10.0, size=n), 7.0, 65.0)
        vulnerability = np.clip(rng.normal(0.48, 0.17, size=n), 0.12, 0.95)

        logits = (
            -8.4
            + 0.052 * rain
            + 0.72 * tide
            - 0.065 * elevation
            + 4.6 * (1.0 - drainage)
            + 0.016 * density
            + 2.1 * vulnerability
        )
        # Unobserved heterogeneity makes the learning problem non-trivial.
        logits = logits + rng.normal(0.0, 0.35, size=n)
        probabilities = _sigmoid(logits)
        labels = rng.binomial(1, probabilities)
        X = np.column_stack([rain, tide, elevation, drainage, density, vulnerability])
        return X, labels.astype(float)

    # ----------------------------------------------------------------- train
    def fit(self) -> "LogisticRiskModel":
        X, y = self._generate_dataset()
        rng = np.random.default_rng(self.seed + 1)
        indices = rng.permutation(len(y))
        split = int(len(y) * 0.78)
        train_idx, test_idx = indices[:split], indices[split:]
        X_train, y_train = X[train_idx], y[train_idx]
        X_test, y_test = X[test_idx], y[test_idx]

        self.mean = X_train.mean(axis=0)
        self.std = X_train.std(axis=0)
        self.std[self.std == 0] = 1.0
        Xn_train = (X_train - self.mean) / self.std
        Xn_test = (X_test - self.mean) / self.std

        n, d = Xn_train.shape
        w = np.zeros(d)
        b = 0.0
        for _ in range(self.iterations):
            z = Xn_train @ w + b
            p = _sigmoid(z)
            error = p - y_train
            grad_w = (Xn_train.T @ error) / n + self.l2 * w / n
            grad_b = float(np.mean(error))
            w -= self.learning_rate * grad_w
            b -= self.learning_rate * grad_b

        self.weights = w
        self.bias = b
        self.train_size = int(len(y_train))
        self.test_size = int(len(y_test))
        self.positive_rate = float(np.mean(y))
        train_p = _sigmoid(Xn_train @ w + b)
        self.final_loss = float(
            -np.mean(y_train * np.log(train_p + 1e-9) + (1 - y_train) * np.log(1 - train_p + 1e-9))
        )

        p_test = _sigmoid(Xn_test @ w + b)
        self._build_metrics(y_test, p_test)
        self._build_feature_importance(w)
        self._build_calibration(y_test, p_test)
        self.trained_at = datetime.now(timezone.utc).isoformat()
        return self

    # --------------------------------------------------------------- metrics
    @staticmethod
    def _roc_auc(y_true: np.ndarray, scores: np.ndarray) -> float:
        positives = scores[y_true == 1]
        negatives = scores[y_true == 0]
        if len(positives) == 0 or len(negatives) == 0:
            return 0.5
        # Mann–Whitney U with tie handling
        order = np.argsort(scores)
        ranks = np.empty(len(scores), dtype=float)
        sorted_scores = scores[order]
        i = 0
        while i < len(scores):
            j = i
            while j + 1 < len(scores) and sorted_scores[j + 1] == sorted_scores[i]:
                j += 1
            avg_rank = (i + j) / 2.0 + 1.0
            ranks[order[i : j + 1]] = avg_rank
            i = j + 1
        rank_sum_pos = float(np.sum(ranks[y_true == 1]))
        n_pos, n_neg = len(positives), len(negatives)
        return (rank_sum_pos - n_pos * (n_pos + 1) / 2.0) / (n_pos * n_neg)

    def _build_metrics(self, y_true: np.ndarray, p: np.ndarray) -> None:
        pred = (p >= 0.5).astype(float)
        tp = float(np.sum((pred == 1) & (y_true == 1)))
        fp = float(np.sum((pred == 1) & (y_true == 0)))
        fn = float(np.sum((pred == 0) & (y_true == 1)))
        tn = float(np.sum((pred == 0) & (y_true == 0)))
        precision = tp / (tp + fp) if (tp + fp) else 0.0
        recall = tp / (tp + fn) if (tp + fn) else 0.0
        f1 = 2 * precision * recall / (precision + recall) if (precision + recall) else 0.0
        self.metrics = {
            "algorithm": "L2-regularised logistic regression (NumPy)",
            "task": "Probabilistic flood occurrence within a 6-hour horizon",
            "accuracy": round((tp + tn) / len(y_true), 4),
            "precision": round(precision, 4),
            "recall": round(recall, 4),
            "f1": round(f1, 4),
            "roc_auc": round(self._roc_auc(y_true, p), 4),
            "brier_score": round(float(np.mean((p - y_true) ** 2)), 4),
            "log_loss": round(
                float(-np.mean(y_true * np.log(p + 1e-9) + (1 - y_true) * np.log(1 - p + 1e-9))), 4
            ),
            "train_size": self.train_size,
            "test_size": self.test_size,
            "positive_rate": round(self.positive_rate, 4),
            "features": len(FEATURES),
            "epochs": self.iterations,
            "final_training_loss": round(self.final_loss, 4),
            "trained_at": datetime.now(timezone.utc).isoformat(),
        }

    def _build_feature_importance(self, w: np.ndarray) -> None:
        magnitudes = np.abs(w)
        total = float(np.sum(magnitudes)) or 1.0
        items: list[dict[str, Any]] = []
        for idx, feature in enumerate(FEATURES):
            items.append({
                **feature,
                "coefficient": round(float(w[idx]), 4),
                "importance_pct": round(float(100.0 * magnitudes[idx] / total), 1),
                "direction": "protective" if w[idx] < 0 else "risk-increasing",
            })
        items.sort(key=lambda item: item["importance_pct"], reverse=True)
        self.feature_importance = items

    def _build_calibration(self, y_true: np.ndarray, p: np.ndarray) -> None:
        edges = np.linspace(0.0, 1.0, 6)
        bins: list[dict[str, Any]] = []
        for i in range(5):
            lo, hi = edges[i], edges[i + 1]
            mask = (p >= lo) & (p < hi if i < 4 else p <= hi)
            count = int(np.sum(mask))
            if count == 0:
                continue
            bins.append({
                "label": f"{int(lo * 100)}–{int(hi * 100)}%",
                "predicted": round(float(np.mean(p[mask])), 3),
                "observed": round(float(np.mean(y_true[mask])), 3),
                "count": count,
            })
        self.calibration = bins

    # -------------------------------------------------------------- inference
    def predict_proba(self, zone: dict[str, Any]) -> float:
        if self.weights is None or self.mean is None or self.std is None:
            raise RuntimeError("Model has not been fitted")
        x = np.array([float(zone.get(f["key"], 0.0)) for f in FEATURES])
        xn = (x - self.mean) / self.std
        return float(_sigmoid(float(xn @ self.weights + self.bias)))

    def explain_zone(self, zone: dict[str, Any]) -> list[dict[str, Any]]:
        """Log-odds contribution of each feature relative to the training average."""
        if self.weights is None or self.mean is None or self.std is None:
            return []
        x = np.array([float(zone.get(f["key"], 0.0)) for f in FEATURES])
        xn = (x - self.mean) / self.std
        contrib = xn * self.weights
        items = []
        for idx, feature in enumerate(FEATURES):
            items.append({
                "key": feature["key"],
                "label": feature["label"],
                "log_odds": round(float(contrib[idx]), 3),
                "value": round(float(x[idx]), 2),
                "direction": "protective" if contrib[idx] < 0 else "risk-increasing",
            })
        items.sort(key=lambda item: abs(item["log_odds"]), reverse=True)
        return items

    def info(self) -> dict[str, Any]:
        return {
            "name": "FloodRisk-ML",
            "version": "1.4",
            "type": "Logistic regression classifier",
            "metrics": self.metrics,
            "feature_importance": self.feature_importance,
            "calibration": self.calibration,
            "weights": [round(float(w), 4) for w in (self.weights if self.weights is not None else [])],
            "bias": round(float(self.bias), 4),
            "trained_at": self.trained_at,
        }


_model_singleton: LogisticRiskModel | None = None


def get_flood_model() -> LogisticRiskModel:
    global _model_singleton
    if _model_singleton is None:
        _model_singleton = LogisticRiskModel().fit()
    return _model_singleton
