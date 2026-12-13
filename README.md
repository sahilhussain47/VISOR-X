# VISOR-X — The Autonomous Hospital Receptionist

CODERED'26 Hackathon Prototype · Track 2, Problem Statement 1

VISOR-X is a voice-first autonomous AI hospital receptionist and live clinical operations platform built for **Aarya Multi-Specialty Hospital** (fictional demonstration hospital). It handles the full patient journey—from initial call, bilingual English/Hindi/Hinglish recognition, patient verification/registration, pre-visit intake, concurrency-safe appointment booking/rescheduling, grounded hospital knowledge retrieval, to deterministic clinical red-flag escalation and live staff handoff.

## Runtime Architecture Note

Google AI Studio Build executes a **Node.js + Express + Vite** runtime (`server.ts`) for live development preview. To satisfy both the live preview environment and the required production backend stack:

1. **Preview Runtime (`/server.ts` + `/server/`)**: Runs the full REST API, WebSocket live dashboard feed, `@google/genai` function-calling agent, deterministic clinical safety layer, and persistent store on port `3000`.
2. **Standalone Production Backend (`/backend/`)**: Contains the complete Python FastAPI service (`main.py`, `requirements.txt`, `Dockerfile`, Supabase PostgreSQL client, Google Cloud Speech-to-Text / Text-to-Speech, and Vapi AI telephony webhooks) ready for independent Google Cloud Run deployment.
3. **Database (`/database/`)**: Full 22-table PostgreSQL schema (`schema.sql`), migrations, and demo seed data (`seed.sql`) for Supabase.

## Quick Start (Local / Preview)

```bash
npm install
npm run dev
```

Open `http://localhost:3000`.

## Running Tests

```bash
npx --yes tsx --test src/shared/safety.test.ts src/shared/vapi.test.ts
```

## Documentation Index

- `ARCHITECTURE.md` — System components, data flow, and state machine diagram
- `API_DOCUMENTATION.md` — REST, WebSocket, and Vapi AI telephony contracts
- `DEPLOYMENT_GUIDE.md` — Google Cloud Run (React + FastAPI) & Supabase setup
- `ENVIRONMENT_VARIABLES.md` — Required and optional environment secrets
- `TESTING_GUIDE.md` — Unit tests, 55-scenario evaluation suite, and Demo 1/2/3 verification
- `SAFETY_POLICY.md` — Deterministic red-flag clinical safety rules and non-diagnostic boundaries
- `EVALUATION_REPORT.md` — Evaluation methodology and metrics schema
- `PRODUCT_BRIEF.md` — Hackathon product brief, market estimates, and roadmap
