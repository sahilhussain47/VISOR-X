# VISOR-X API Documentation

All endpoints are served identically by the Node.js preview server (`/server.ts`) and the standalone Python FastAPI backend (`/backend/main.py`, Swagger UI at `/docs`).

*Note: Hospital scheduling, billing, lab reports, and queue telemetry represent demonstration mock hospital systems.*

## Core Endpoints

| Method | Path | Description | Auth |
|---|---|---|---|
| GET | `/api/health` | Runtime & integration readiness status | Public |
| GET | `/api/dashboard/summary` | Real DB KPIs, active calls, intent distribution | Public |
| GET | `/api/departments` | List hospital departments | Public |
| GET | `/api/doctors` | List specialists (optional `?department=`) | Public |
| GET | `/api/appointments/available-slots` | List unbooked slots (`?department=&doctor_id=&date=`) | Public |
| GET | `/api/patients` | Search patients (`?q=`) | Public |
| POST | `/api/patients` | Register new patient (deduplicates by phone + name) | Public |
| GET | `/api/patients/:id` | Patient details, appointments, and journey history | Public |
| POST | `/api/appointments` | Atomically book a slot (`patient_id`, `slot_id`) | Public |
| PUT | `/api/appointments/:id` | Atomically reschedule to `new_slot_id` | Public |
| DELETE | `/api/appointments/:id` | Cancel appointment and release slot | Public |
| GET | `/api/billing/:patient_id` | Retrieve patient billing invoices | Public |
| GET | `/api/reports/:patient_id` | Retrieve diagnostic lab reports | Public |
| GET | `/api/queue/:department_id` | Live OPD token & wait time (`all` or dept ID) | Public |
| POST | `/api/conversations` | Start or resume persistent conversation & journey | Public |
| POST | `/api/voice/turn` | Process patient utterance through safety + Gemini agent | Public |
| POST | `/api/voice/transcribe` | Transcribe recorded audio payload | Public |
| POST | `/api/voice/tts` | Synthesize receptionist WAV audio | Public |
| GET | `/api/escalations` | List clinical escalations and handoff packets | Public |
| PUT | `/api/escalations/:id` | Accept, annotate, or resolve escalation | Staff Bearer |
| GET | `/api/audit-logs` | Immutable AI, safety, and staff audit trail | Public |
| GET | `/api/supervisor` | Active instructions, versions, knowledge, feedback | Public |
| POST | `/api/supervisor/instructions` | Create versioned instruction update | Staff Bearer |
| POST | `/api/supervisor/knowledge` | Add approved knowledge document | Staff Bearer |
| POST | `/api/evaluations/run` | Execute all 55 automated evaluation scenarios | Public |
| GET | `/api/telephony/vapi/status` | Vapi AI configuration & recent phone calls | Public |
| POST | `/api/telephony/vapi/webhook` | Vapi Server URL webhook (`assistant-request`, `tool-calls`, `end-of-call-report`) | Vapi Secret |
| POST | `/api/telephony/vapi/chat/completions` | Vapi Custom LLM OpenAI-compatible SSE endpoint | Vapi Secret |
| POST | `/api/telephony/vapi/outbound` | Initiate outbound patient call via Vapi API | Staff Bearer |
| POST | `/api/telephony/vapi/simulate` | Simulate inbound Vapi webhook + turn locally | Public |
