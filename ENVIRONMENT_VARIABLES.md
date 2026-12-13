# Environment Variables Reference

| Variable | Required | Scope | Purpose |
|---|---|---|---|
| `GEMINI_API_KEY` | Required for live AI | Server-only | Authenticates `@google/genai` / `google-genai` SDK calls |
| `GEMINI_MODEL` | Optional (default `gemini-3.5-flash-lite`) | Server-only | Configurable Gemini model alias |
| `SUPABASE_URL` | Optional in preview; Required in prod | Server-only | Supabase PostgreSQL project URL |
| `SUPABASE_ANON_KEY` | Optional | Client/Server | Public anon key when using client auth |
| `SUPABASE_SERVICE_ROLE_KEY` | Optional in preview; Required in prod | Server-only | Privileged backend database key (NEVER expose in frontend) |
| `GOOGLE_CLOUD_PROJECT` | Optional (Cloud Run Speech) | Server-only | GCP project ID for Cloud STT/TTS |
| `GOOGLE_APPLICATION_CREDENTIALS` | Optional (Cloud Run Speech) | Server-only | Service account path for Google Cloud STT/TTS |
| `VAPI_API_KEY` | Optional (Telephony) | Server-only | Vapi AI Private API Key for outbound calls & assistant management |
| `VAPI_PHONE_NUMBER_ID` | Optional (Telephony) | Server-only | Vapi imported/provisioned phone number UUID |
| `VAPI_ASSISTANT_ID` | Optional (Telephony) | Server-only | Static Vapi Assistant ID (uses dynamic transient assistant if omitted) |
| `VAPI_WEBHOOK_SECRET` | Optional (Recommended in prod) | Server-only | Shared secret verified via `X-Vapi-Secret` / `Bearer` header |
| `STAFF_PASSCODE` | Optional | Server-only | Overrides first-run staff passcode claim |
| `APP_URL` / `FRONTEND_URL` / `BACKEND_URL` | Optional | Server-only | Host URLs for CORS and callbacks |
