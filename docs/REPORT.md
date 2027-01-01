# Data Leakage Detection Lab: report

This report covers the case study that is built into LeakGuard. The same checks run on any dataset a user uploads.

## 1. Problem

Data leakage means that a model learns from information it will not have in real use. Its test score looks excellent, and the model then fails after release.

**Data:** 150,000 US banking complaints (January 2018 to October 2026) with timestamps, two target labels and engineered features.

**Prediction time:** the moment a complaint is sent to the company. This choice decides what counts as a leak.

**Targets:** the customer receives money (11.8%), and the company replies late (1.3%). Sections 2 to 4 use the first target unless stated otherwise.

## 2. Sources of leakage

| Source | Columns | Why it leaks |
|---|---|---|
| The answer in the inputs | `company_response` | It is written when the case closes and contains the outcome |
| Known too late | `timely_response`, `company_public_response`, `has_narrative`, `narrative_words` | They are filled in after the reply or after publication |
| Computed with the future | `company_target_rate_alltime`, `company_volume_alltime` | They use every row, including the row itself and later ones |
| Identifier | `complaint_id` | It only grows with time. It is removed but not counted as a leak |
| Shuffled split | The split itself | The model trains on complaints that are newer than those it is tested on |
| Copied texts | 2,295 test rows (3.8%) | Their text template is also in the training data |

For the late-reply target, `timely_response` is the answer and `company_response` is only known too late.

The two all-time averages were added on purpose, because this is a common mistake in feature engineering.

## 3. Programmatic checks

| Check | Method | Fails at |
|---|---|---|
| Known in time | A written rule for each column | Known after the prediction |
| Too good alone | AUC of one column on held-out folds | 0.95 (0.80: needs a look) |
| Gives the answer away | Share of rare outcomes in values that are at least 99% pure | 50% (10%: needs a look) |
| Telling gaps | AUC from empty or filled alone | 0.90 (0.70: needs a look) |
| Average from the future | Correlation with the full-data group statistic, when the value never changes inside a group | 0.98 (0.50: needs a look) |
| Dated later | Share of rows with a date after the prediction | 50% (1%: needs a look) |
| Hidden row number | At least 99% unique values | Needs a look only |

**Main finding:** the statistical checks caught 3 of 7 leaks. The other 4 are weak predictors, so nothing looks unusual. Only the written rule catches them.

The reverse also happens. For the late-reply target, `company_hist_untimely_rate` has an AUC above 0.80 alone, but it uses only past outcomes. A strong column is not a leak by itself.

## 4. The rebuilt pipeline

1. **Inputs:** 13 columns that are known at prediction time. `check_features` stops training if any other column is added.
2. **Company history:** computed from complaints that are 60 to 424 days old, so their outcomes were final.
3. **Split by time:** training ends on 1 November 2024 and testing starts on 1 January 2025.
4. **Waiting period:** 3,541 rows from the 60 days before the test are removed, because their outcome could still change.
5. **Copied texts:** 33 training rows that share a template with the test are removed. The overlap is then 0.
6. **Encoding:** inside a scikit-learn `Pipeline`, so it learns from training rows only.

Training: 86,412 rows. Testing: 60,014 rows. Model: histogram gradient boosting, with the same settings in every step.

## 5. Before and after

### Customer receives money

| Step | AUC | PR-AUC | Brier |
|---|---|---|---|
| First version, as reported | 1.000 | 1.000 | 0.0000 |
| First version, in real use | 0.500 | 0.101 | 0.1013 |
| Late columns removed | 0.838 | 0.387 | 0.0855 |
| Look-back averages | 0.832 | 0.376 | 0.0864 |
| Split by time (fixed) | 0.827 | 0.324 | 0.0783 |

### Company replies late

| Step | AUC | PR-AUC | Brier |
|---|---|---|---|
| First version, as reported | 1.000 | 1.000 | 0.0000 |
| First version, in real use | 0.515 | 0.016 | 0.0136 |
| Late columns removed | 0.965 | 0.524 | 0.0087 |
| Look-back averages | 0.952 | 0.374 | 0.0100 |
| Split by time (fixed) | 0.901 | 0.238 | 0.0116 |

"In real use" trains the first version on everything before 2025, then tests it on 2025 and later with the late columns empty, as they would be. The model had learned to read one column. Without it, nothing is left.

The last step changes two things: it stops the leak and it moves the test to newer complaints. The share of positive cases also changes, from 11.8% to 10.1% for the first target. PR-AUC and Brier depend on this share, so compare them with care across the last two rows.

## 6. Conclusion

- The reported score was too high by 0.173 AUC for the first target and 0.099 for the second.
- The leaky model is not a slightly worse model. In real use it has almost no skill.
- Write down when each column becomes known **before** training. It is the cheapest check and it found the leaks that statistics missed.

## 7. Limits

- Only one type of model was tested.
- The availability rules come from the CFPB's description of the process and from reasoning about it. The data has no timestamp for each cell.
- Complaints do not represent all bank customers.

To repeat the study: `cd backend && python -m leakguard.case_study.run`
