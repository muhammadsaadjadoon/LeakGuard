<div align="center">

<img src="frontend/public/logo.svg" alt="LeakGuard logo" width="104">

# LeakGuard

### Catch your model cheating

**Upload a dataset, find the columns that give the answer away, and see the score your model would get in real life.**

<p>
  <a href="https://github.com/muhammadsaadjadoon/LeakGuard/actions/workflows/ci.yml"><img src="https://github.com/muhammadsaadjadoon/LeakGuard/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <img src="https://img.shields.io/badge/Python-3.11%2B-3776AB?style=flat-square&logo=python&logoColor=white" alt="Python 3.11 or newer">
  <img src="https://img.shields.io/badge/FastAPI-Backend-009688?style=flat-square&logo=fastapi&logoColor=white" alt="FastAPI">
  <img src="https://img.shields.io/badge/scikit--learn-Machine%20Learning-F7931E?style=flat-square&logo=scikitlearn&logoColor=white" alt="scikit-learn">
  <img src="https://img.shields.io/badge/React-19-61DAFB?style=flat-square&logo=react&logoColor=111" alt="React 19">
  <img src="https://img.shields.io/badge/TypeScript-Web%20App-3178C6?style=flat-square&logo=typescript&logoColor=white" alt="TypeScript">
</p>

**[Overview](#overview) · [Product Tour](#product-tour) · [How It Works](#how-it-works) · [Case Study](#case-study) · [Quick Start](#quick-start) · [Tests](#tests)**

<a href="docs/screenshots/readme-home.png">
  <img src="docs/screenshots/readme-home.png" alt="LeakGuard home screen with audit summary and recent audits" width="100%">
</a>

<p><sub><strong>LeakGuard home:</strong> audits, columns checked, leaks found and the average trust score in one place.</sub></p>

</div>

---

## Overview

A model that can see the future looks perfect in testing and fails in real life. That problem is called **data leakage**, and a high accuracy score alone does not reveal it.

LeakGuard checks a dataset before you train on it. You upload a table, choose the column you want to predict, and answer one simple question for the other columns: when is this information known? LeakGuard then tells you:

1. **Which columns leak**, with clear evidence for each one.
2. **What the honest score is** once those columns are removed.
3. **How to fix it**, with clean data, a ready to run Python script and a report.

It works with yes or no targets, classes and numbers. It reads CSV, Excel and Parquet files.

## What You Get

| Area | What it does |
|---|---|
| **Audit report** | Trust score from 0 to 100, leaking columns, evidence and next steps |
| **Honest scores** | Testing score, real use score and the score after the fix |
| **Fix studio** | Switch columns on or off and watch the honest score change |
| **Downloads** | Clean CSV, a scikit-learn training script and a printable report |
| **Split checker** | Compares train and test files for copies, shared IDs and overlapping dates |
| **Leak library** | Seven common kinds of leakage with an example, a fix and code |
| **Accounts** | Sign up, sign in, profile, password change and guest mode |
| **Themes** | Dark and light layouts for desktop and phone |

---

## Product Tour

### Your audits

<a href="docs/screenshots/readme-audits.png">
  <img src="docs/screenshots/readme-audits.png" alt="LeakGuard audits page" width="100%">
</a>

<p align="center"><sub>Every finished audit stays in your workspace. Pick two audits to compare them side by side.</sub></p>

### Learn the leak types

<a href="docs/screenshots/readme-leak-library.png">
  <img src="docs/screenshots/readme-leak-library.png" alt="LeakGuard leak library explaining answer columns" width="100%">
</a>

<p align="center"><sub>The leak library explains each problem in plain words, then shows the fix and the code.</sub></p>

### A real case study

<a href="docs/screenshots/readme-case-study.png">
  <img src="docs/screenshots/readme-case-study.png" alt="LeakGuard case study on 150,000 bank complaints" width="100%">
</a>

<p align="center"><sub>150,000 real bank complaints show how a perfect score can fall to a coin flip in real use.</sub></p>

### Profile and light theme

<a href="docs/screenshots/readme-profile-light.png">
  <img src="docs/screenshots/readme-profile-light.png" alt="LeakGuard profile page in light theme" width="100%">
</a>

<p align="center"><sub>Profile, picture, password and appearance controls, with a full light theme.</sub></p>

---

## How It Works

```mermaid
flowchart LR
  A[Your file] --> B[Choose the target]
  B --> C[Answer timing questions]
  C --> D[Seven checks per column]
  D --> E[Four comparison models]
  E --> F[Report and trust score]
  F --> G[Clean data and code]
```

### Seven checks

- **Known in time:** is the column known when the prediction is made?
- **Too good alone:** can one column predict the target almost perfectly?
- **Gives the answer away:** does one value always mean the same outcome?
- **Telling gaps:** does an empty cell reveal the answer?
- **Average from the future:** was a group average calculated using later rows?
- **Dated later:** is the date after the prediction time?
- **Hidden row number:** is the column only an identifier?

A strong leak cannot hide behind a wrong timing answer. If the evidence says a column is unsafe, LeakGuard leaves it out until you switch it back on in the fix studio.

### Four scores

| Score | Columns used | How rows are split |
|---|---|---|
| In testing | All columns | Shuffled |
| In real use | All columns, with leaking cells emptied | Honest split |
| Leaks removed | Trusted columns only | Shuffled |
| After the fix | Trusted columns only | Honest split |

The honest split trains on the past and tests on the future when a time column is available. Without one, it keeps groups and identical rows together.

---

## Case Study

LeakGuard includes a study of **150,000 real US banking complaints** from the Consumer Financial Protection Bureau. The prediction is made at the moment a complaint reaches the company.

| Version | Will the bank pay? AUC | Will it reply late? AUC |
|---|---:|---:|
| In testing | 1.000 | 1.000 |
| In real use | 0.500 | 0.515 |
| After the fix, split by time | **0.827** | **0.901** |

For the first question, four of the seven leaks passed every statistical check. Only the question "when is this filled in?" caught them. That is why LeakGuard asks it.

Read the full study in [docs/REPORT.md](docs/REPORT.md). Data notes are in [data/README.md](data/README.md).

## Technology Stack

| Layer | Tools |
|---|---|
| **Frontend** | React 19, TypeScript, Vite, Lucide icons |
| **Backend** | Python, FastAPI, Pydantic, Uvicorn |
| **Machine learning** | scikit-learn, pandas, NumPy, PyArrow |
| **Storage** | SQLite through SQLAlchemy |
| **Deployment** | Docker, or one local Python command |

---

## Quick Start

You need [Python 3.11 or newer](https://www.python.org/downloads/) and [Node.js LTS](https://nodejs.org) 22.22 or newer.

```bash
git clone https://github.com/muhammadsaadjadoon/LeakGuard.git
cd LeakGuard
python run.py
```

On Windows, you can also double-click `start_windows.bat`.

The first start creates its own Python environment, installs the packages and builds the web app. After that, LeakGuard opens at **http://localhost:8000**.

No dataset at hand? Choose **Try it without an account** and open one of the three samples. API documentation runs at http://localhost:8000/docs.

| Command | Purpose |
|---|---|
| `python run.py` | Start the app |
| `python run.py --port 8001` | Use another port |
| `python run.py --no-browser` | Start without opening the browser |
| `docker build -t leakguard .` | Build the Docker image |
| `docker run -p 8000:8000 -v leakguard:/data leakguard` | Run it in Docker |

## Project Structure

```text
LeakGuard/
├── run.py                  start everything with one command
├── backend/
│   ├── leakguard/
│   │   ├── engine/         leakage checks, models and code generation
│   │   ├── case_study/     bank complaints study
│   │   ├── api.py          FastAPI routes
│   │   ├── db.py           database tables
│   │   └── security.py     passwords and sessions
│   ├── samples/            three sample datasets
│   └── tests/
├── frontend/
│   └── src/                React pages, components and styles
├── data/                   case study dataset
├── docs/                   report and screenshots
└── scripts/                dataset preparation scripts
```

## Tests

```bash
cd backend && python -m pytest
cd frontend && npm test
```

The backend tests plant known leaks and check that LeakGuard finds them, leaves honest columns alone, and generates training scripts that run. The frontend tests cover the main screens and user flows. GitHub Actions runs the checks on Windows and Linux.

## Privacy and Limits

- Files, accounts and audits stay in `backend/storage` on your computer. Nothing is sent anywhere.
- LeakGuard cannot know when a column was recorded. A clean result is a good sign, not proof.
- The real use score is a simulation. It empties the leaking cells, as they would be at prediction time.
- Models use standard settings and at most 20,000 rows, so the scores are for comparison, not a tuned benchmark.
- There is no email check and no password reset. Read [SECURITY.md](SECURITY.md) before putting it online.

---

## Author

**Muhammad Saad Jadoon**

[GitHub](https://github.com/muhammadsaadjadoon) · [LinkedIn](https://www.linkedin.com/in/muhammad-saad-jadoon/) · [Portfolio](https://muhammadsaadjadoon.netlify.app)

## Rights

© 2027 Muhammad Saad Jadoon. All rights reserved. This project is not open source. The complaint data comes from the US Consumer Financial Protection Bureau.
