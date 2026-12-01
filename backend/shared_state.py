# backend/shared_state.py
import pandas as pd

# Global shared dataframe
global_df = None

# Cached models and data profiles for real-time predictor simulations
active_models = {}
active_features = []
active_target = None
active_task = "regression"
feature_specs = {}