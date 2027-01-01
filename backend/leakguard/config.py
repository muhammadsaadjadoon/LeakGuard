"""Paths and limits. Every value can be changed with an environment variable."""
import os
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
BACKEND = ROOT / "backend"
STORAGE = Path(os.getenv("LEAKGUARD_STORAGE", BACKEND / "storage"))
SAMPLES = BACKEND / "samples"
CASE_STUDY_FILE = BACKEND / "leakguard" / "case_study" / "results.json"
FRONTEND_DIST = ROOT / "frontend" / "dist"

MAX_UPLOAD_MB = int(os.getenv("LEAKGUARD_MAX_UPLOAD_MB", "100"))
MAX_COLUMNS = 300
SCAN_ROWS = 60_000   # rows used by the checks
MODEL_ROWS = 20_000  # rows used to train the comparison models
SESSION_DAYS = 14
GUEST_DAYS = 3
SECURE_COOKIE = os.getenv("LEAKGUARD_SECURE_COOKIE", "0") == "1"  # set to 1 behind HTTPS
SEED = 42
