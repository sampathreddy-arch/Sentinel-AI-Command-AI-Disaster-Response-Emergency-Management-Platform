# Sentinel AI Command — AI Disaster Response & Emergency Management Platform

A full-stack, decision-intelligence command centre for multi-hazard disaster response. Sentinel ingests
disaster telemetry and field reports, reasons over risk with Bayesian networks and supervised ML, triages
incidents with fuzzy logic, fires production rules over a knowledge base, allocates rescue resources with
exact optimisation, plans hazard-aware evacuation routes, and orchestrates the whole assessment through a
LangGraph multi-agent workflow with an LLM-grounded copilot.

The demo theatre is the **Mumbai Metropolitan Region** with a baseline **Monsoon Flood — Red Alert** scenario
and six simulatable hazards: flood, cyclone, earthquake, landslide, wildfire and industrial accident.

> All data is synthetic and generated deterministically for demonstration and research.

---

## Highlights

| Workspace | What it does |
|---|---|
| **Command Center** `/` | Live operational picture: alert banner, population-at-risk KPIs, composite risk trend, prioritised incident queue, high-risk ward table with Shapley drivers, commander's brief, top evacuation plans and an activity feed. |
| **Live Map** `/map` | Leaflet map with OpenStreetMap tiles styled as a dark operations basemap. Toggle ward risk halos, incidents, shelters, hospitals, field units and evacuation routes. Select any ward to inspect its risk decomposition, ML/Bayesian probabilities and live sensor telemetry, then preview an evacuation route. |
| **Incidents** `/incidents` | Searchable, filterable queue ranked by fuzzy urgency. Detail view shows Mamdani triage, AI analysis (contributing factors, needs, capability gaps, rules fired, actions), assigned units, timeline and status transitions. Report new incidents directly from the field. |
| **AI Agents** `/agents` | LangGraph `StateGraph` of six specialist agents with conditional escalation gate. Full execution trace, per-agent evidence renderers, commander's narrative, forward-chaining inferences and knowledge graph. |
| **Resource Planner** `/resources` | Exact Hungarian assignment of 27 units to capability slots under ETA cost, priority weighting and capability eligibility. Review assignments, gaps, dispatch log and roster; **Approve & dispatch** commits tasking to units and incidents. |
| **Evacuation** `/evacuation` | Hazard-aware A* against a time-only Dijkstra baseline, shelter suitability ranking, turn-by-turn road legs with per-edge hazard exposure, facilities and alternative shelter comparison. |
| **Analytics** `/analytics` | Model observatory: risk trend, ward posture, vulnerability scatter, ML classifier metrics + feature importance + calibration curve, Bayesian network topology/CPTs, rule engine and SOP corpus statistics, fleet readiness, shelter utilisation and incident mix. |
| **Copilot** (global) | Grounded natural-language assistant with BM25 SOP retrieval, intent routing, inline SOP citations, suggested follow-ups and one-click actions. Uses Gemini/LLM when configured, deterministic grounded reasoning otherwise. |
| **Scenario Simulator** (global) | Injects a hazard at a chosen ward and intensity, regenerates incidents, risk, allocation, shelters and agent assessment, and resets cleanly to baseline. |

---

## Architecture

```
React + Vite + Tailwind v4 + Recharts + Leaflet (single-page app)
        │  /api  (JSON; proxied by Vite in dev, served by FastAPI in production)
        ▼
FastAPI REST API  ──  DisasterService (orchestration, persistence, simulation)
        │
        ├── SQLite state store (single JSON snapshot, atomic writes)
        ├── AI engines
        │     ├── Bayesian HazardImpactNet + Shapley factor attribution
        │     ├── NumPy logistic flood-occurrence ML ensemble
        │     ├── Mamdani fuzzy incident triage (P1–P4)
        │     ├── Forward-chaining production rules R01–R15 + knowledge graph
        │     ├── BM25 SOP retrieval over 11 emergency SOPs
        │     ├── Hungarian algorithm resource allocation
        │     ├── Hazard-aware A* vs. Dijkstra evacuation routing
        │     └── Structured agent planning (resource packages, evac routing, brief synthesis)
        └── LangGraph multi-agent workflow + LangChain LCEL LLM layer
              ├── Perception → Risk Analyst → Knowledge Reasoner
              ├── conditional gate → Resource Planner → Evacuation Router → Commander
              └── or → Monitoring Brief (when escalation is not required)
```

The **LLM layer is optional and grounded**: every prompt injects live operational state and verified
model outputs; if no key is configured, the quota is exhausted, or the provider fails/times out, the
platform degrades to its deterministic local reasoning engine without breaking any feature.

---

## AI & decision engines

| Module | File | Method |
|---|---|---|
| Bayesian impact network | `backend/app/ai/bayesian.py` | 7-node noisy-OR `HazardImpactNet` (`pH` hazard trigger, `pK` physical susceptibility, `pI` exposure/vulnerability) with exact enumeration; `Shapley` factor attributions satisfy the efficiency axiom. |
| Flood ML classifier | `backend/app/ai/ml_model.py` | Standardised NumPy logistic regression trained on synthetic hydrology data (603 samples), calibrated probabilities, held-out ROC-AUC/Brier, permutation-style feature importance. Blended with Bayesian posterior for the flood ensemble member. |
| Risk scoring | `backend/app/ai/risk.py` | Hazard-specific factors for all six hazards, log-odds impact, composite 0–100 score, risk levels `low/moderate/high/severe`, evacuation flag, hazard-aware edge weights. |
| Fuzzy triage | `backend/app/ai/fuzzy.py` | Mamdani inference: trapezoidal/triangular membership functions over life threat, vulnerability, scale, time decay and hazard modifiers; centroid defuzzification → P1–P4, SLA and equity adjustment. |
| Resource allocation | `backend/app/ai/allocation.py` | Capability-slot definitions per incident tier/hazard, Hungarian (linear sum assignment) with dummy rows for unmatched slots, ETA-penalised priority cost, coverage/gaps summary. |
| Knowledge & rules | `backend/app/ai/knowledge.py` | Forward-chaining Rete-style rule engine (R01–R15) across risk, incidents, allocation and evacuation, confidence scores, and a Knowledge Graph of entities/relations. |
| SOP retrieval | `backend/app/ai/retrieval.py` | BM25 over 11 standard operating procedures covering flood, cyclone, earthquake, landslide, wildfire, industrial, triage, evacuation, comms, logistics and shelter management. |
| Evacuation routing | `backend/app/ai/routing.py` | Hazard-aware A* (travel time + hazard exposure penalty, closed-road avoidance) vs. time-only Dijkstra baseline, shelter suitability score, road legs, assumptions. |
| Multi-agent orchestration | `backend/app/ai/agents.py` | LangGraph `StateGraph` with six agents, conditional escalation gate after Knowledge Reasoner, shared typed state, trace and confidence calibration. |
| Grounded copilot | `backend/app/ai/copilot.py` | Intent classification → grounded deterministic draft from live state + BM25 SOP sources → optional LLM refinement preserving every numerical value. |
| LLM integration | `backend/app/ai/llm.py` | LangChain LCEL (`ChatPromptTemplate | ChatOpenAI | StrOutputParser`), Google Gemini via its OpenAI-compatible endpoint (`GEMINI_API_KEY`) or any OpenAI-compatible provider (`OPENAI_API_KEY`). |

---

## Technology stack

- **Frontend:** React 19, Vite 8, Tailwind CSS v4 (`@tailwindcss/vite`), Recharts, Leaflet + react-leaflet, react-router-dom, lucide-react, react-markdown, `@fontsource-variable/manrope`, `@fontsource/ibm-plex-mono`
- **Backend:** Python 3.13, FastAPI, Uvicorn, Pydantic v2 + pydantic-settings, NumPy, LangChain, LangGraph, SQLite (stdlib), httpx
- **AI:** Google Gemini (optional) or any OpenAI-compatible model; fully offline deterministic engine otherwise
- **Tests:** pytest + FastAPI TestClient

---

## Quick start (Windows / PowerShell)

Prerequisites: Python 3.11+ (3.13 recommended), Node.js 20+.

### 1. Backend dependencies

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r backend\requirements.txt
```

### 2. Frontend dependencies and build

```powershell
cd frontend
npm install
npm run build
cd ..
```

### 3. Environment (optional LLM)

Copy `.env.example` to `.env` and add a key. Without a key the app runs normally in local-reasoning mode.

```dotenv
# Option A — Google Gemini (what this install uses)
GEMINI_API_KEY=your-gemini-api-key
LLM_MODEL=gemini-3.5-flash-lite

# Option B — OpenAI-compatible provider (takes precedence if both are set)
# OPENAI_API_KEY=sk-...
# OPENAI_BASE_URL=https://api.openai.com/v1
# LLM_MODEL=gpt-4o-mini
```

`.env` is git-ignored. Use `LLM_ENABLED=false` to force the deterministic local engine even when a key is present.

### 4. Run

**Single-port production mode** (FastAPI serves `frontend/dist` and the API):

```powershell
.\run_backend.ps1
# open http://127.0.0.1:8000
```

**Split dev mode** (hot-reloading Vite UI on 5173, proxying `/api` to 8000):

```powershell
# terminal 1
.\run_backend.ps1

# terminal 2
.\run_frontend.ps1
# open http://127.0.0.1:5173
```

Interactive OpenAPI docs: <http://127.0.0.1:8000/docs>.

---

## Configuration

| Variable | Default | Purpose |
|---|---|---|
| `GEMINI_API_KEY` | — | Google Gemini key. Enables LLM narrative synthesis and Copilot refinement through Gemini's OpenAI-compatible endpoint. |
| `LLM_MODEL` | `gemini-3.5-flash-lite` (Gemini) / `gpt-4o-mini` (OpenAI) | Chat model. `gemini-3.5-flash-lite` keeps live-command latency low; heavier Gemini models can be selected if latency allows. |
| `GEMINI_BASE_URL` | `https://generativelanguage.googleapis.com/v1beta/openai/` | Override Gemini's OpenAI-compatible base URL. |
| `OPENAI_API_KEY` | — | OpenAI or any OpenAI-compatible key. Takes precedence over `GEMINI_API_KEY` if both are set. |
| `OPENAI_BASE_URL` | — | Base URL for an OpenAI-compatible provider. |
| `LLM_TEMPERATURE` | `0.15` | Sampling temperature. |
| `LLM_ENABLED` | `true` | Set `false` to disable LLM calls while keeping the key in place. |
| `DATABASE_PATH` | `backend/data/sentinel.db` | SQLite snapshot location. Delete the DB (or call `POST /api/reset`) to reseed. |
| `FRONTEND_ORIGINS` | `http://localhost:5173,http://127.0.0.1:5173` | Extra allowed CORS origins (localhost/127.0.0.1 regex is always allowed). |

LLM status is exposed at `GET /api/health` (`llm.configured`, `llm.mode`, `llm.provider`, `llm.model`) and on
the Agents page. Narrative modes reported by the API: `llm`, `local-reasoning`, `local-reasoning-fallback`.

---

## REST API

| Method | Endpoint | Description |
|---|---|---|
| GET | `/api/health` | Service health, LLM status, database status |
| GET | `/api/state` | Full operational snapshot consumed by the SPA |
| GET | `/api/analytics` | Model observatory payload (trend, rankings, ML, Bayesian network, rules, corpus, readiness) |
| GET | `/api/zones` | Ward list with live risk and explanations |
| GET | `/api/incidents?status=` | Incident queue, optionally filtered by status |
| POST | `/api/incidents` | Report a new incident (auto triaged + added to queue) |
| POST | `/api/incidents/{id}/analyze` | Full AI analysis for an incident |
| PATCH | `/api/incidents/{id}/status` | Update workflow status (`open`, `assigned`, `in_progress`, `resolved`) |
| GET | `/api/resources` | Resource roster with status/capability |
| GET | `/api/agents/latest` | Latest LangGraph run (trace, brief, state) |
| POST | `/api/agents/run` | Execute the multi-agent workflow (uses LLM if configured) |
| GET | `/api/knowledge/inferences` | Live forward-chaining inference list |
| POST | `/api/allocation/optimize` | Recompute the optimal resource allocation |
| POST | `/api/allocation/approve` | Approve allocation and dispatch units (409 if already approved) |
| POST | `/api/routes/plan` | Hazard-aware evacuation plan from origin ward (optional destination shelter) |
| POST | `/api/copilot/chat` | Grounded copilot answer with intent, citations, sources and actions |
| POST | `/api/simulate` | Launch hazard scenario (`hazard`, `zone_id`, `intensity` 20–100) |
| POST | `/api/reset` | Reset the theatre to the baseline Monsoon Flood scenario |
| POST | `/api/sensors/ingest` | Update rain/tide sensors for a ward and rescore risk |

---

## AI agents

```
                    ┌────────────────────┐
   START ──────────▶│ 1. Perception      │ fuses wards, incidents, shelters, units, hospitals
                    └─────────┬──────────┘
                              ▼
                    ┌────────────────────┐
                    │ 2. Risk Analyst    │ Bayesian HazardImpactNet + flood ML + Shapley attribution
                    └─────────┬──────────┘
                              ▼
                    ┌────────────────────┐
                    │ 3. Knowledge       │ forward-chaining rules R01–R15 over live facts
                    │    Reasoner        │
                    └─────────┬──────────┘
                 needs escalation? ├── no ──▶ 6b. Monitoring Brief ──▶ END
                              yes ▼
                    ┌────────────────────┐
                    │ 4. Resource Planner│ Hungarian allocation + gaps + relief units
                    └─────────┬──────────┘
                              ▼
                    ┌────────────────────┐
                    │ 5. Evacuation      │ hazard-aware A* routes for flagged wards
                    │    Router          │
                    └─────────┬──────────┘
                              ▼
                    ┌────────────────────┐
                    │ 6. Commander       │ grounded brief (+ optional Gemini/LLM narrative)
                    └─────────┬──────────┘
                              ▼
                             END
```

Every run stores its trace, timestamps, confidence, narrative mode and model used. The seed scenario runs the
workflow in local mode at startup; **Approve & dispatch** is always an explicit operator action.

---

## Testing

```powershell
cd backend
..\.venv\Scripts\python.exe -m pytest
```

30 tests cover: Bayesian exact inference and Shapley efficiency, ML calibration/separation, baseline risk
distribution, fuzzy triage tiers/equity, Hungarian optimality and capability constraints, rule firing, A* vs
Dijkstra hazard dominance, BM25 retrieval, every REST workflow, all six simulation hazards, sensor ingestion,
reset, nine copilot intents and analytics payload shape. Tests use an isolated temporary SQLite database and
force `LLM_ENABLED=false` so they never hit an external provider.

---

## Project structure

```
.
├── run_backend.ps1            # FastAPI + SPA launcher
├── run_frontend.ps1           # Vite dev server launcher
├── .env.example               # key/provider template
├── .env                       # local secrets (git-ignored)
├── backend/
│   ├── requirements.txt
│   ├── pytest.ini
│   ├── app/
│   │   ├── main.py            # FastAPI app + SPA catch-all
│   │   ├── config.py          # pydantic-settings, Gemini/OpenAI resolution
│   │   ├── schemas.py         # request validation
│   │   ├── seed.py            # MMR baseline dataset + 11 SOPs
│   │   ├── store.py           # SQLite JSON snapshot store
│   │   ├── service.py         # orchestration, simulation, copilot, approval
│   │   └── ai/                # bayesian, ml_model, risk, fuzzy, allocation,
│   │                          # knowledge, retrieval, routing, agents, copilot, llm
│   ├── data/sentinel.db       # runtime state (git-ignored)
│   └── tests/                 # test_ai.py, test_api.py, conftest.py
└── frontend/
    ├── src/
    │   ├── pages/             # CommandCenter, LiveMap, Incidents, Agents,
    │   │                      # Resources, Evacuation, Analytics
    │   ├── components/        # MapView, charts, Sidebar, Topbar, CopilotDrawer,
    │   │                      # SimulatorModal, Toasts, ui, icons
    │   ├── lib/               # api.js, store.jsx (context), format.js
    │   ├── App.jsx, main.jsx, index.css
    ├── package.json, vite.config.js, index.html
    └── dist/                  # production bundle served by FastAPI
```

---

## Notes

- Map tiles use OpenStreetMap (`tile.openstreetmap.org`) with a dark CSS filter and need internet access;
  risk halos, incidents and routes still render without tiles.
- State is persisted in SQLite as one JSON snapshot; the demo is designed for a single operator console.
- If the LLM call fails, times out (40 s) or returns nothing, the response automatically falls back to local
  reasoning and is labelled `local-reasoning-fallback`; no workflow is blocked.
- Gemini model availability depends on your API key/project; change `LLM_MODEL` in `.env` to any chat model
  enabled for that key. `gemini-3.5-flash-lite` is the low-latency default in this repository.
#   S e n t i n e l - A I - C o m m a n d - A I - D i s a s t e r - R e s p o n s e - E m e r g e n c y - M a n a g e m e n t - P l a t f o r m  
 