import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  CheckCircle2,
  Copy,
  Database,
  Lock,
  PhoneCall,
  PhoneOutgoing,
  Play,
  Server,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import { HOSPITAL_HELPLINE_NUMBER, HOSPITAL_HELPLINE_TEL } from '../shared/hospital';
import type { Conversation } from '../shared/types';

interface HealthPayload {
  status: string;
  service: string;
  database: string;
  integrations: {
    geminiConfigured: boolean;
    geminiModel: string;
    geminiTtsQuotaCooldown?: boolean;
    supabaseConfigured: boolean;
    googleCloudSpeechConfigured: boolean;
    vapiConfigured: boolean;
    vapiApiKeyConfigured?: boolean;
    vapiAssistantConfigured?: boolean;
    vapiPhoneNumberConfigured?: boolean;
    vapiWebhookProtected?: boolean;
    vapiAssistantId?: string | null;
    vapiPhoneNumberId?: string | null;
    runtimeMode: string;
  };
}

interface VapiStatusPayload {
  provider: string;
  vapiConfigured: boolean;
  vapiApiKeyConfigured: boolean;
  vapiAssistantConfigured: boolean;
  vapiPhoneNumberConfigured: boolean;
  vapiWebhookProtected: boolean;
  vapiAssistantId: string | null;
  vapiPhoneNumberId: string | null;
  endpoints: {
    webhookUrl: string;
    customLlmUrl: string;
    customLlmCompletionsUrl: string;
  };
  recentVapiCalls: Conversation[];
}

interface SystemSettingsViewProps {
  isStaffAuthenticated?: boolean;
  onRequestStaffAuth?: () => void;
}

export function SystemSettingsView({
  isStaffAuthenticated = false,
  onRequestStaffAuth,
}: SystemSettingsViewProps) {
  const [health, setHealth] = useState<HealthPayload | null>(null);
  const [vapiStatus, setVapiStatus] = useState<VapiStatusPayload | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Vapi outbound call form
  const [outPhone, setOutPhone] = useState('');
  const [outPatientName, setOutPatientName] = useState('');
  const [outReason, setOutReason] = useState('Appointment confirmation & preparation guidance');
  const [outboundBusy, setOutboundBusy] = useState(false);
  const [outboundResult, setOutboundResult] = useState<string | null>(null);
  const [outboundErr, setOutboundErr] = useState<string | null>(null);

  // Vapi webhook sandbox test
  const [simUtterance, setSimUtterance] = useState(
    'Hello, I am calling to check available Cardiology slots tomorrow.'
  );
  const [simBusy, setSimBusy] = useState(false);
  const [simResult, setSimResult] = useState<{
    simulatedCallId: string;
    reply: string;
    intent: string;
    latencyMs: number;
  } | null>(null);

  const loadSettingsData = useCallback(async () => {
    try {
      const [hRes, vRes] = await Promise.all([
        apiFetch<HealthPayload>('/api/health'),
        apiFetch<VapiStatusPayload>('/api/telephony/vapi/status'),
      ]);
      setHealth(hRes);
      setVapiStatus(vRes);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to fetch system health status');
    }
  }, []);

  useEffect(() => {
    void loadSettingsData();
  }, [loadSettingsData]);

  async function handleCopy(label: string, value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(label);
      setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      // clipboard blocked in sandbox
    }
  }

  async function handleOutboundCall(e: FormEvent) {
    e.preventDefault();
    setOutboundErr(null);
    setOutboundResult(null);

    if (!isStaffAuthenticated) {
      onRequestStaffAuth?.();
      return;
    }
    if (!outPhone.trim()) {
      setOutboundErr('Enter a 10-digit Indian mobile number or E.164 phone number.');
      return;
    }

    setOutboundBusy(true);
    try {
      const res = await apiFetch<{
        callId: string;
        status: string;
        toPhone: string;
      }>('/api/telephony/vapi/outbound', {
        method: 'POST',
        body: JSON.stringify({
          toPhone: outPhone.trim(),
          patientName: outPatientName.trim() || undefined,
          reason: outReason.trim() || undefined,
        }),
      });
      setOutboundResult(`Vapi outbound call queued (${res.callId}) to ${res.toPhone}`);
      setOutPhone('');
      await loadSettingsData();
    } catch (err) {
      setOutboundErr(err instanceof Error ? err.message : 'Failed to start Vapi outbound call');
    } finally {
      setOutboundBusy(false);
    }
  }

  async function handleSimulateVapiCall(e: FormEvent) {
    e.preventDefault();
    setSimBusy(true);
    setErrorMsg(null);
    try {
      const res = await apiFetch<{
        simulatedCallId: string;
        reply: string;
        intent: string;
        latencyMs: number;
      }>('/api/telephony/vapi/simulate', {
        method: 'POST',
        body: JSON.stringify({
          callerPhone: '+919876543210',
          utterance: simUtterance.trim(),
        }),
      });
      setSimResult(res);
      await loadSettingsData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Vapi webhook simulation failed');
    } finally {
      setSimBusy(false);
    }
  }

  const integ = health?.integrations;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900 dark:text-white">
          System Configuration &amp; Product Brief
        </h1>
        <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
          Runtime integration checks (credentials read strictly from server environment secrets),
          Vapi AI telephony setup, and CODERED&apos;26 project overview.
        </p>
      </div>

      {errorMsg && (
        <div className="rounded-lg border border-amber-200 dark:border-amber-800/70 bg-amber-50 dark:bg-amber-950/50 px-4 py-2.5 text-xs text-amber-900 dark:text-amber-200">
          {errorMsg}
        </div>
      )}

      {/* Live Integration Health */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200/80 dark:border-slate-800/90 bg-white dark:bg-[#0f1623] p-4 shadow-xs dark:shadow-none">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>Gemini Reasoning &amp; Voice</span>
            <Sparkles className="h-4 w-4 text-teal-600 dark:text-teal-400" />
          </div>
          <div className="mt-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
            {integ?.geminiConfigured ? 'Connected (Live Server Key)' : 'Secret Missing'}
          </div>
          <div className="mt-1 font-mono text-[11px] text-slate-500 dark:text-slate-400">
            Model: {integ?.geminiModel || 'gemini-3.5-flash-lite'}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200/80 dark:border-slate-800/90 bg-white dark:bg-[#0f1623] p-4 shadow-xs dark:shadow-none">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>Database Persistence</span>
            <Database className="h-4 w-4 text-teal-600 dark:text-teal-400" />
          </div>
          <div className="mt-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
            {health?.database || 'Checking...'}
          </div>
          <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
            {integ?.supabaseConfigured
              ? 'Supabase PostgreSQL active'
              : 'Preview atomic store active; schema in /database/schema.sql'}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200/80 dark:border-slate-800/90 bg-white dark:bg-[#0f1623] p-4 shadow-xs dark:shadow-none">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>Google Cloud Speech</span>
            <Server className="h-4 w-4 text-slate-500 dark:text-slate-400" />
          </div>
          <div className="mt-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
            {integ?.googleCloudSpeechConfigured
              ? 'Google Cloud STT/TTS Active'
              : integ?.geminiTtsQuotaCooldown
              ? 'Browser Single-Voice Active (Server Quota Cooldown)'
              : 'Gemini TTS + Browser Fallback'}
          </div>
          <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
            Cloud Run FastAPI STT/TTS module ready in /backend/app/voice.py
          </div>
        </div>

        <div className="rounded-xl border border-slate-200/80 dark:border-slate-800/90 bg-white dark:bg-[#0f1623] p-4 shadow-xs dark:shadow-none">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>Vapi AI Telephony</span>
            <PhoneCall className="h-4 w-4 text-teal-600 dark:text-teal-400" />
          </div>
          <div className="mt-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
            {integ?.vapiConfigured
              ? integ?.vapiPhoneNumberConfigured
                ? 'Vapi Connected (Inbound + Outbound)'
                : 'Vapi API Key Set (Webhook Ready)'
              : 'Webhook Ready — Add VAPI_API_KEY'}
          </div>
          <div className="mt-1 font-mono text-[11px] text-slate-500 dark:text-slate-400">
            {integ?.vapiWebhookProtected ? 'Secret Guarded' : 'Preview Webhook Open'} · /api/telephony/vapi
          </div>
        </div>
      </div>

      {/* Vapi AI Telephony Integration & Outbound Desk */}
      <div className="rounded-xl border border-slate-200/80 dark:border-slate-800/90 bg-white dark:bg-[#0f1623] p-5 shadow-xs dark:shadow-none space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 dark:border-slate-800 pb-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Vapi AI Telephony Hub (Replaces Twilio)
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Connect your Vapi AI Assistant and hospital helpline (
              <a
                href={HOSPITAL_HELPLINE_TEL}
                className="font-mono font-semibold text-teal-700 hover:underline dark:text-teal-400"
              >
                {HOSPITAL_HELPLINE_NUMBER}
              </a>
              ) directly to VISOR-X using Server URL webhooks and OpenAI-compatible Custom LLM streaming.
            </p>
          </div>
          <div className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 px-3 py-1.5 text-[11px] font-medium text-slate-700 dark:text-slate-300">
            <ShieldCheck className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
            {vapiStatus?.vapiWebhookProtected
              ? 'X-Vapi-Secret Verification Enabled'
              : 'Set VAPI_WEBHOOK_SECRET in server secrets for production'}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Connection Endpoints & Environment Checklist */}
          <div className="space-y-4 lg:col-span-6">
            <div className="space-y-2.5">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                1. Vapi Dashboard Endpoints
              </h3>
              {[
                {
                  key: 'webhook',
                  label: 'Server URL (assistant-request, tool-calls, end-of-call)',
                  val: vapiStatus?.endpoints.webhookUrl || '/api/telephony/vapi/webhook',
                },
                {
                  key: 'customllm',
                  label: 'Custom LLM Base URL (auto-appends /chat/completions)',
                  val: vapiStatus?.endpoints.customLlmUrl || '/api/telephony/vapi',
                },
              ].map((item) => (
                <div
                  key={item.key}
                  className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 p-3"
                >
                  <div className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
                    {item.label}
                  </div>
                  <div className="mt-1 flex items-center justify-between gap-2">
                    <code className="truncate font-mono text-xs text-slate-900 dark:text-teal-300">
                      {item.val}
                    </code>
                    <button
                      type="button"
                      onClick={() => void handleCopy(item.key, item.val)}
                      className="inline-flex shrink-0 items-center gap-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 py-1 text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700"
                    >
                      <Copy className="h-3 w-3" />
                      {copiedKey === item.key ? 'Copied' : 'Copy'}
                    </button>
                  </div>
                </div>
              ))}
            </div>

            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                2. Server Environment Secrets
              </h3>
              <div className="mt-2 grid grid-cols-2 gap-2 text-xs">
                {[
                  { name: 'VAPI_API_KEY', ok: vapiStatus?.vapiApiKeyConfigured },
                  { name: 'VAPI_PHONE_NUMBER_ID', ok: vapiStatus?.vapiPhoneNumberConfigured },
                  { name: 'VAPI_ASSISTANT_ID (opt.)', ok: vapiStatus?.vapiAssistantConfigured },
                  { name: 'VAPI_WEBHOOK_SECRET', ok: vapiStatus?.vapiWebhookProtected },
                ].map((secret) => (
                  <div
                    key={secret.name}
                    className="flex items-center justify-between rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950/40 px-3 py-2"
                  >
                    <span className="truncate font-mono text-[11px] text-slate-700 dark:text-slate-300">
                      {secret.name}
                    </span>
                    <span
                      className={`ml-2 shrink-0 text-[11px] font-semibold ${
                        secret.ok
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-slate-400 dark:text-slate-500'
                      }`}
                    >
                      {secret.ok ? 'Set' : 'Unset'}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Outbound Call & Webhook Simulator */}
          <div className="space-y-4 lg:col-span-6">
            <form
              onSubmit={handleOutboundCall}
              className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 p-4 space-y-3"
            >
              <div className="flex items-center justify-between">
                <h3 className="flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100">
                  <PhoneOutgoing className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
                  Place Outbound Patient Call via Vapi
                </h3>
                {!isStaffAuthenticated && (
                  <span className="inline-flex items-center gap-1 text-[11px] text-amber-700 dark:text-amber-300">
                    <Lock className="h-3 w-3" />
                    Staff sign-in required
                  </span>
                )}
              </div>

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <input
                  type="tel"
                  value={outPhone}
                  onChange={(e) => setOutPhone(e.target.value)}
                  placeholder="Phone (e.g. +919876543210)"
                  aria-label="Destination phone number"
                  className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
                />
                <input
                  type="text"
                  value={outPatientName}
                  onChange={(e) => setOutPatientName(e.target.value)}
                  placeholder="Patient name (optional)"
                  aria-label="Patient name"
                  className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
                />
              </div>
              <div className="flex flex-wrap gap-2">
                <input
                  type="text"
                  value={outReason}
                  onChange={(e) => setOutReason(e.target.value)}
                  placeholder="Call purpose"
                  aria-label="Call reason"
                  className="flex-1 min-w-[180px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
                />
                <button
                  type="submit"
                  disabled={outboundBusy}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 dark:bg-teal-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 dark:hover:bg-teal-500 disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  <PhoneOutgoing className="h-3.5 w-3.5" />
                  {outboundBusy ? 'Dialing...' : isStaffAuthenticated ? 'Start Vapi Call' : 'Sign In & Dial'}
                </button>
              </div>
              {outboundErr && (
                <p className="text-[11px] text-red-600 dark:text-red-400">{outboundErr}</p>
              )}
              {outboundResult && (
                <p className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
                  {outboundResult}
                </p>
              )}
            </form>

            {/* Sandbox Inbound Vapi Webhook Test */}
            <form
              onSubmit={handleSimulateVapiCall}
              className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950/40 p-4 space-y-2.5"
            >
              <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                Test Vapi Inbound Call Webhook Pipeline
              </h3>
              <div className="flex flex-wrap gap-2">
                <input
                  type="text"
                  value={simUtterance}
                  onChange={(e) => setSimUtterance(e.target.value)}
                  aria-label="Simulated caller speech"
                  className="flex-1 min-w-[200px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
                />
                <button
                  type="submit"
                  disabled={simBusy}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-teal-700/30 bg-teal-50 dark:bg-teal-950/50 px-3.5 py-2 text-xs font-semibold text-teal-800 dark:text-teal-300 hover:bg-teal-100 dark:hover:bg-teal-900/50 disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  <Play className="h-3.5 w-3.5" />
                  {simBusy ? 'Testing...' : 'Simulate Vapi Call'}
                </button>
              </div>
              {simResult && (
                <div className="rounded border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 p-2.5 text-[11px] text-slate-700 dark:text-slate-300">
                  <div className="font-mono font-semibold text-teal-700 dark:text-teal-400">
                    Call {simResult.simulatedCallId} · {simResult.intent} · {simResult.latencyMs}ms
                  </div>
                  <p className="mt-1 leading-relaxed">{simResult.reply}</p>
                </div>
              )}
            </form>
          </div>
        </div>
      </div>

      {/* Runtime Architecture Notice */}
      <div className="rounded-xl border border-slate-200/80 dark:border-slate-800/90 bg-white dark:bg-[#0f1623] p-5 shadow-xs dark:shadow-none">
        <div className="flex items-start gap-3">
          <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-teal-700 dark:text-teal-400" />
          <div className="space-y-1 text-xs text-slate-700 dark:text-slate-300">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Dual-Runtime Deployment Architecture (Preview Adapter + Standalone FastAPI)
            </h2>
            <p className="leading-relaxed">
              This AI Studio preview runs on Node.js Express (
              <code className="rounded bg-slate-100 dark:bg-slate-800 px-1 py-0.5 font-mono text-[11px] text-slate-900 dark:text-slate-200">
                server.ts
              </code>
              ) to provide live Gemini reasoning, WebSockets, Vapi AI telephony webhooks, and
              persistent storage inside the preview container. The complete, independently
              deployable Python FastAPI backend (with{' '}
              <code className="rounded bg-slate-100 dark:bg-slate-800 px-1 py-0.5 font-mono text-[11px] text-slate-900 dark:text-slate-200">
                Dockerfile
              </code>
              ,{' '}
              <code className="rounded bg-slate-100 dark:bg-slate-800 px-1 py-0.5 font-mono text-[11px] text-slate-900 dark:text-slate-200">
                uvicorn
              </code>
              , Google Cloud STT/TTS, Supabase PostgreSQL client, and Vapi AI webhooks) is in{' '}
              <code className="rounded bg-slate-100 dark:bg-slate-800 px-1 py-0.5 font-mono text-[11px] text-slate-900 dark:text-slate-200">
                /backend
              </code>{' '}
              with identical REST contracts for Google Cloud Run deployment.
            </p>
          </div>
        </div>
      </div>

      {/* Product Brief (Section 19) */}
      <div className="rounded-xl border border-slate-200/80 dark:border-slate-800/90 bg-white dark:bg-[#0f1623] p-6 shadow-xs dark:shadow-none space-y-5">
        <div className="border-b border-slate-100 dark:border-slate-800 pb-3">
          <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
            Product Brief: VISOR-X — The Autonomous Hospital Receptionist
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            CODERED&apos;26 · Track 2, Problem Statement 1 · Demonstration Hospital: Aarya
            Multi-Specialty Hospital · 24x7 Helpline:{' '}
            <a
              href={HOSPITAL_HELPLINE_TEL}
              className="font-mono font-semibold text-teal-700 hover:underline dark:text-teal-400"
            >
              {HOSPITAL_HELPLINE_NUMBER}
            </a>
          </p>
        </div>

        <div className="grid grid-cols-1 gap-6 md:grid-cols-2 text-xs leading-relaxed text-slate-700 dark:text-slate-300">
          <div className="space-y-3">
            <div>
              <h3 className="font-semibold text-slate-900 dark:text-slate-100">
                Problem &amp; Solution
              </h3>
              <p className="mt-1">
                Hospital front desks face excessive call volume, rigid IVR menus, delayed urgent
                responses, and limited visibility into operational bottlenecks. VISOR-X provides a
                voice-first AI front desk handling the complete patient journey from first call to
                post-visit follow-up.
              </p>
            </div>

            <div>
              <h3 className="font-semibold text-slate-900 dark:text-slate-100">Core Novelty</h3>
              <ul className="mt-1 list-disc pl-4 space-y-1">
                <li>Single autonomous agent spanning registration, intake, booking, and follow-up.</li>
                <li>Persistent database patient-journey memory surviving reloads &amp; interruptions.</li>
                <li>Interruptible Hindi-English (Hinglish) code-switching voice conversations.</li>
                <li>Approved knowledge grounding + deterministic clinical safety &amp; human handoff.</li>
                <li>Fully auditable tool executions and supervised instruction version control.</li>
              </ul>
            </div>
          </div>

          <div className="space-y-3">
            <div>
              <h3 className="font-semibold text-slate-900 dark:text-slate-100">
                Target Market &amp; Revenue Model
              </h3>
              <p className="mt-1">
                Target Market: Private multi-specialty hospitals. Monetised via tiered B2B SaaS
                subscriptions, usage-based call minutes, one-time hospital onboarding, HIS/EMR
                integration, analytics/language add-ons, and proactive no-show recovery.
              </p>
            </div>

            <div className="rounded-lg border border-amber-200 dark:border-amber-800/70 bg-amber-50/70 dark:bg-amber-950/40 p-3.5">
              <h3 className="font-semibold text-amber-950 dark:text-amber-200">
                Team-Provided Market Estimates (Unverified)
              </h3>
              <ul className="mt-1 space-y-0.5 font-mono text-[11px] text-amber-900 dark:text-amber-300">
                <li>India AI healthcare market: $1.3B to $10.8B (2025–2031)</li>
                <li>OPD no-show rate: 20–30%</li>
                <li>Estimated missed-slot cost: ₹800–3,000</li>
                <li>Hospital EMR adoption figure: 35%</li>
              </ul>
              <p className="mt-1.5 text-[11px] text-amber-900 dark:text-amber-300/90">
                Disclaimer: These figures are preserved from team presentation estimates and require
                independent primary-source verification before commercial claims.
              </p>
            </div>

            <div>
              <h3 className="font-semibold text-slate-900 dark:text-slate-100">Roadmap</h3>
              <p className="mt-1">
                Proactive no-show recovery · WhatsApp &amp; SMS integration · Additional regional
                Indian languages · Deeper HIS/EMR integrations · Advanced operational analytics.
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
