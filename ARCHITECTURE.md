# VISOR-X Architecture

## High-Level Flow

```
Patient (Browser Mic / Text / Vapi AI Phone)
   │
   ▼
Voice & Telephony Layer
   ├─ Browser Web Speech / MediaRecorder → /api/voice/transcribe (Gemini 3.5 Transcribe / Google STT)
   ├─ Interruptible Barge-In Audio Playback → /api/voice/tts/stream (Gemini 3.8 TTS / Google TTS)
   └─ Vapi AI Telephony → /api/telephony/vapi/webhook & /api/telephony/vapi/chat/completions
   │
   ▼
Independent Deterministic Clinical Safety Layer (src/shared/safety.ts & backend/app/safety.py)
   ├─ Runs BEFORE routine Gemini tools on every utterance
   └─ Red-flag match → Halt booking → Create Urgent Escalation + Handoff Packet → WebSocket push
   │
   ▼
Gemini Autonomous Operations Agent (gemini-3.5-flash-lite)
   ├─ Loaded with active versioned AI Supervisor instructions
   ├─ Grounded strictly in approved hospital_knowledge documents
   └─ Function Calling Tools (14 validated hospital endpoints)
   │
   ▼
Persistence & Operations Layer
   ├─ Supabase PostgreSQL (22 relational tables in /database/schema.sql)
   ├─ Atomic slot locking (prevents double-booking)
   ├─ Persistent patient_journeys state machine
   └─ Real-time WebSocket feed (/ws/live) → Staff Dashboard & Escalation Centre
```

## Patient Journey State Machine

`CALL_STARTED` → `IDENTIFICATION_PENDING` → `PATIENT_VERIFIED` / `NEW_PATIENT_REGISTRATION` → `INTENT_CLASSIFIED` → `INTAKE_IN_PROGRESS` → `SLOT_SEARCH` → `APPOINTMENT_PENDING` → `APPOINTMENT_CONFIRMED` → `PREPARATION_PENDING` → `FOLLOW_UP_PENDING` → `COMPLETED` (or `ESCALATED` at any point).
