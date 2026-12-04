# Shared pytest setup: make the backend modules importable (analytics, profiling, data_utils, ...).
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
