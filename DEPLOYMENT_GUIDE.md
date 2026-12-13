# VISOR-X Deployment Guide (Supabase + Google Cloud Run)

## 1. Supabase Database Setup

1. Create a new Supabase project.
2. Open the Supabase SQL Editor and run `/database/schema.sql`.
3. Run `/database/seed.sql` to load Aarya Multi-Specialty Hospital demo departments, doctors, patients, and approved knowledge documents.
4. Copy `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY` into your Cloud Run environment secrets. Never expose `SUPABASE_SERVICE_ROLE_KEY` to the React frontend.

## 2. Deploy Standalone Python FastAPI Backend to Cloud Run

*Note: Google Cloud Run, Cloud Speech-to-Text, and Cloud Text-to-Speech require an active Google Cloud billing account beyond free-tier limits.*

```bash
cd backend
gcloud run deploy visorx-api \
  --source . \
  --region asia-south1 \
  --allow-unauthenticated \
  --set-env-vars "GEMINI_MODEL=gemini-3.5-flash-lite,FRONTEND_URL=https://your-frontend-url" \
  --set-secrets "GEMINI_API_KEY=GEMINI_API_KEY:latest,SUPABASE_URL=SUPABASE_URL:latest,SUPABASE_SERVICE_ROLE_KEY=SUPABASE_SERVICE_ROLE_KEY:latest"
```

Verify Swagger API docs at `https://<your-cloud-run-url>/docs`.

## 3. Deploy React Frontend

```bash
npm run build
```

Serve `dist/` via Cloud Run, Firebase Hosting, or Cloud Storage + Load Balancer, configuring API reverse proxy or `BACKEND_URL` to point to `visorx-api`.

## 4. Vapi AI Telephony Setup

1. Create an account in the Vapi Dashboard and provision or import a phone number.
2. Add `VAPI_API_KEY`, `VAPI_PHONE_NUMBER_ID`, optional `VAPI_ASSISTANT_ID`, and `VAPI_WEBHOOK_SECRET` to your server environment secrets.
3. Configure your Vapi Assistant **Server URL** (`POST`) to:
   `https://<your-backend-url>/api/telephony/vapi/webhook`
4. Set your Vapi Assistant **Custom LLM URL** to:
   `https://<your-backend-url>/api/telephony/vapi` (Vapi automatically calls `/chat/completions` with OpenAI SSE streaming).
5. Configure your `X-Vapi-Secret` credential header in Vapi Integrations / Server Configuration to match `VAPI_WEBHOOK_SECRET`.
