"""The availability contract: when does each column become known?

The model predicts at ROUTING time, the moment a complaint is sent to the company.
Statistics can suggest that a column leaks. Only this contract can prove that it does not.
"""
from __future__ import annotations

from dataclasses import dataclass

STAGES = ["filing", "routing", "reply", "publication", "all_time"]
BEFORE = {"filing", "routing"}


@dataclass(frozen=True)
class Availability:
    stage: str
    why: str
    leak_type: str | None = None
    fix: str | None = None

    @property
    def is_safe(self) -> bool:
        return self.stage in BEFORE


def _safe(stage: str, why: str) -> Availability:
    return Availability(stage, why)


CONTRACT: dict[str, Availability] = {
    # Known when the customer files the complaint
    "product_group": _safe("filing", "Chosen by the customer on the form."),
    "sub_product": _safe("filing", "Chosen by the customer on the form."),
    "issue": _safe("filing", "Chosen by the customer on the form."),
    "sub_issue": _safe("filing", "Chosen by the customer on the form."),
    "state": _safe("filing", "Taken from the customer's address."),
    "submitted_via": _safe("filing", "The channel is known on arrival."),
    "month": _safe("filing", "Taken from the filing date."),
    "day_of_week": _safe("filing", "Taken from the filing date."),
    # Known when the complaint reaches the company
    "days_to_route": _safe("routing", "Filing date to routing date. Both are known at routing."),
    "company_complaints_30d": _safe("routing", "Counts only the 30 days before this complaint."),
    "company_hist_n_365d": _safe("routing", "Counts only complaints that are at least 60 days old."),
    "company_hist_untimely_rate": _safe("routing", "Uses only outcomes that are at least 60 days old."),
    "company_hist_relief_rate": _safe("routing", "Uses only outcomes that are at least 60 days old."),
    # Known only after the company answers
    "company_response": Availability(
        "reply", "Written when the company closes the complaint. It contains the outcome.",
        "Answer in the inputs", "Remove the column."),
    "timely_response": Availability(
        "reply", "Recorded only after the reply deadline has passed.",
        "Answer in the inputs", "Remove the column."),
    "company_public_response": Availability(
        "reply", "The company adds this statement after it has handled the case.",
        "Known too late", "Remove the column."),
    # Known only after publication
    "has_narrative": Availability(
        "publication", "The text appears only after the customer agrees and it is reviewed.",
        "Known too late", "Remove the column, or read the text directly when it is filed."),
    "narrative_words": Availability(
        "publication", "Missing until the text is published, so the gap itself carries later news.",
        "Known too late", "Remove the column, or count the words when the text is filed."),
    # Computed over the whole dataset, including the future and the row's own answer
    "company_target_rate_alltime": Availability(
        "all_time", "Average outcome per company over every row, including this row and later ones.",
        "Computed with the future", "Use the 365-day history rates, which only look back."),
    "company_volume_alltime": Availability(
        "all_time", "Counts complaints that had not been filed yet.",
        "Computed with the future", "Use company_complaints_30d, which only looks back."),
    # An identifier
    "complaint_id": Availability(
        "filing", "Known on arrival, but the numbers only grow with time. It has no real meaning.",
        "Identifier", "Remove the column."),
}

IDENTIFIERS = {"complaint_id"}

SAFE_CATEGORICAL = ["product_group", "sub_product", "issue", "sub_issue", "state", "submitted_via"]
SAFE_NUMERIC = ["month", "day_of_week", "days_to_route", "company_complaints_30d",
                "company_hist_n_365d", "company_hist_untimely_rate", "company_hist_relief_rate"]
SAFE = SAFE_NUMERIC + SAFE_CATEGORICAL

ANSWERS = ["company_response", "timely_response", "company_public_response", "has_narrative",
           "narrative_words", "complaint_id"]
ALL_TIME = ["company_target_rate_alltime", "company_volume_alltime"]


def check_features(columns: list[str]) -> None:
    """Guard for training code: refuse any column that is unsafe or missing from the contract."""
    unknown = [c for c in columns if c not in CONTRACT]
    unsafe = [c for c in columns if c in CONTRACT and (not CONTRACT[c].is_safe or c in IDENTIFIERS)]
    if unknown or unsafe:
        raise ValueError(f"Leakage guard: unsafe columns {unsafe}, columns without a contract {unknown}")
