"""pytest setup, makes the ml-service modules importable."""

import os
import sys

# add ml-service to the import path so tests work from anywhere
ML_SERVICE_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
if ML_SERVICE_ROOT not in sys.path:
    sys.path.insert(0, ML_SERVICE_ROOT)
