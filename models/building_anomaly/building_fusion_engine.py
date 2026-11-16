#!/usr/bin/env python3
"""
Resonance 2.0 - Building-Level Anomaly Detection & Sensor Fusion Engine
=======================================================================
Implements Level 2 Multi-Node Intelligence:
1. PCA Residual Subspace Projection (SPE / Q-statistic)
2. Isolation Forest Multi-Floor Anomaly Scoring
3. Spatial Classification: Local Room Disturbance vs Structural Stiffness Loss
"""

import os
import json
import joblib
import numpy as np
import pandas as pd
from sklearn.decomposition import PCA
from sklearn.ensemble import IsolationForest
from sklearn.metrics import classification_report, roc_auc_score

class BuildingFusionEngine:
    def __init__(self, n_components=3, contamination=0.05):
        self.n_components = n_components
        self.contamination = contamination
        self.pca = PCA(n_components=n_components)
        self.iso_forest = IsolationForest(contamination=contamination, random_state=42)
        self.mean_vector = None
        self.std_vector = None
        self.q_threshold = None
        self.feature_columns = None

    def fit(self, df_healthy):
        """Fits PCA and Isolation Forest models on baseline healthy building data."""
        self.feature_columns = [c for c in df_healthy.columns if any(c.startswith(f"fl{i}_") for i in [1, 2, 3])]
        X = df_healthy[self.feature_columns].values

        # Normalize features
        self.mean_vector = np.mean(X, axis=0)
        self.std_vector = np.std(X, axis=0) + 1e-12
        X_norm = (X - self.mean_vector) / self.std_vector

        # 1. Fit PCA Subspace
        self.pca.fit(X_norm)
        # Compute Q-statistic (Squared Prediction Error) on training data: SPE = ||X - X_hat||^2
        X_projected = self.pca.inverse_transform(self.pca.transform(X_norm))
        spe = np.sum((X_norm - X_projected)**2, axis=1)
        # Set 99th percentile as statistical control limit
        self.q_threshold = float(np.percentile(spe, 99.0))

        # 2. Fit Isolation Forest
        self.iso_forest.fit(X_norm)

        print(f"[+] Fusion Engine fitted on {len(X)} healthy windows across {len(self.feature_columns)} features.")
        print(f"[+] PCA Explained Variance Ratio: {np.round(self.pca.explained_variance_ratio_, 4)}")
        print(f"[+] Q-statistic 99% Threshold: {self.q_threshold:.4f}")

    def score_window(self, feature_dict):
        """
        Evaluates a single multi-floor synchronized window feature dictionary.
        Returns:
            - q_stat: SPE error
            - is_anomaly_q: Boolean flag
            - iso_score: Isolation Forest score
            - diagnosis: "NORMAL", "LOCAL_DISTURBANCE", "STRUCTURAL_ANOMALY"
        """
        x_raw = np.array([feature_dict[col] for col in self.feature_columns]).reshape(1, -1)
        x_norm = (x_raw - self.mean_vector) / self.std_vector

        x_hat = self.pca.inverse_transform(self.pca.transform(x_norm))
        q_stat = float(np.sum((x_norm - x_hat)**2))
        iso_score = float(self.iso_forest.decision_function(x_norm)[0])

        is_anomaly_q = (q_stat > self.q_threshold)
        is_anomaly_iso = (iso_score < 0.0)

        # Spatial diagnosis logic
        # Check individual floor frequency drops
        f1_dom = feature_dict.get("fl1_domfreq", 0)
        f2_dom = feature_dict.get("fl2_domfreq", 0)
        f3_dom = feature_dict.get("fl3_domfreq", 0)

        if not is_anomaly_q and not is_anomaly_iso:
            diagnosis = "NORMAL"
        elif is_anomaly_q and (f1_dom < 3.0 or f2_dom < 3.0 or f3_dom < 3.0):
            diagnosis = "STRUCTURAL_STIFFNESS_LOSS"
        elif is_anomaly_iso and not is_anomaly_q:
            diagnosis = "LOCAL_DISTURBANCE"
        else:
            diagnosis = "STRUCTURAL_ANOMALY"

        return {
            "q_stat": round(q_stat, 4),
            "q_threshold": round(self.q_threshold, 4),
            "is_anomaly_q": is_anomaly_q,
            "iso_score": round(iso_score, 4),
            "diagnosis": diagnosis
        }

    def evaluate_dataset(self, df):
        """Evaluates complete dataset and outputs performance metrics."""
        X = df[self.feature_columns].values
        X_norm = (X - self.mean_vector) / self.std_vector

        X_hat = self.pca.inverse_transform(self.pca.transform(X_norm))
        spe = np.sum((X_norm - X_hat)**2, axis=1)
        preds_q = (spe > self.q_threshold).astype(int)

        iso_preds = self.iso_forest.predict(X_norm)
        preds_iso = (iso_preds == -1).astype(int)

        y_true = df["is_damaged"].values
        auc_q = roc_auc_score(y_true, spe)

        report = classification_report(y_true, preds_q, target_names=["healthy", "damaged"], output_dict=True)
        return {
            "roc_auc_spe": round(auc_q, 4),
            "classification_report_spe": report
        }

    def save(self, filepath):
        os.makedirs(os.path.dirname(filepath), exist_ok=True)
        meta = {
            "n_components": self.n_components,
            "contamination": self.contamination,
            "pca": self.pca,
            "iso_forest": self.iso_forest,
            "mean_vector": self.mean_vector,
            "std_vector": self.std_vector,
            "q_threshold": self.q_threshold,
            "feature_columns": self.feature_columns
        }
        joblib.dump(meta, filepath)
        print(f"[+] Building Fusion Model saved to: {filepath}")

    @classmethod
    def load(cls, filepath):
        meta = joblib.load(filepath)
        engine = cls(n_components=meta["n_components"], contamination=meta["contamination"])
        engine.pca = meta["pca"]
        engine.iso_forest = meta["iso_forest"]
        engine.mean_vector = meta["mean_vector"]
        engine.std_vector = meta["std_vector"]
        engine.q_threshold = meta["q_threshold"]
        engine.feature_columns = meta["feature_columns"]
        return engine

