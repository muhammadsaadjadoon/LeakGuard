"""Settings of the bank complaints case study."""
from ..config import ROOT

DATA_FILE = ROOT / "data" / "complaints.parquet"
TIME_COL, COMPANY, TEMPLATE = "date_received", "company", "narrative_group"

# Testing starts here. A company has up to 60 days for its final answer, so the last 60 days
# before this date are left out of training: those outcomes were not known yet.
TEST_START, EMBARGO_DAYS = "2025-01-01", 60

TARGETS = {
    "target_monetary_relief": {"label": "Customer gets money back", "question": "Will the bank pay this customer?"},
    "target_untimely": {"label": "Company replies late", "question": "Will the company miss its reply deadline?"},
}
