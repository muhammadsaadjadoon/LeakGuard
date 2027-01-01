# Data

`complaints.parquet`: 150,000 real US banking complaints, January 2018 to October 2026.

**Source:** Consumer Financial Protection Bureau (CFPB), [Consumer Complaint Database](https://www.consumerfinance.gov/data-research/consumer-complaints/), file dated 31 December 2026, with text facts taken from the CFPB [narratives archive](https://www.consumerfinance.gov/foia-requests/foia-electronic-reading-room/cfpb-consumer-complaint-database-narratives-archive/).

It is a random sample of 1,298,803 complaints about cards, bank accounts, mortgages and money transfers. The long complaint text is left out because this project does not use it. Every row is kept. `scripts/prepare_data.py` creates this file from the full BankPulse dataset.

## Two targets

| Column | Meaning | Share |
|---|---|---|
| `target_monetary_relief` | The customer received money | 11.8% |
| `target_untimely` | The company replied late | 1.3% |

## Limits

- Complaints are not a random sample of bank customers. A bank with more complaints may simply be larger.
- What customers write is not verified.
- `company_target_rate_alltime` and `company_volume_alltime` are **not** in this file. The code adds them on purpose, to study what that mistake costs.
