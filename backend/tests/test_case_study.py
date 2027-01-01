import pandas as pd
import pytest

from leakguard.case_study.constants import EMBARGO_DAYS, TEMPLATE, TEST_START, TIME_COL
from leakguard.case_study.contract import ALL_TIME, ANSWERS, SAFE, check_features
from leakguard.case_study.pipeline import honest_split, load_data, make_model


def test_split_is_honest():
    train, test, _ = honest_split(load_data())
    assert test[TIME_COL].min() >= pd.Timestamp(TEST_START)
    assert test[TIME_COL].min() - train[TIME_COL].max() >= pd.Timedelta(days=EMBARGO_DAYS)
    assert not set(train[TEMPLATE].dropna()) & set(test[TEMPLATE].dropna())


def test_guard_refuses_leaks():
    check_features(SAFE)
    for c in [*ANSWERS, *ALL_TIME, "a_new_column"]:
        with pytest.raises(ValueError, match="Leakage guard"):
            check_features([*SAFE, c])
    with pytest.raises(ValueError, match="Leakage guard"):
        make_model(load_data().head(50), [*SAFE, "company_response"])
