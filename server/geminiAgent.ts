import crypto from 'node:crypto';
import {
  FunctionDeclaration,
  GoogleGenAI,
  ThinkingLevel,
  Type,
  type Content,
  type Part,
} from '@google/genai';
import { serverConfig } from './config';
import { store } from './store';
import {
  buildEmergencyResponseMessage,
  detectLanguageTag,
  evaluateClinicalSafety,
} from '../src/shared/safety';
import {
  buildHandoffPacket,
  buildNormalizedChatContents,
  isValidIndianPhone,
  normalizePhone,
  transitionJourneyState,
} from '../src/shared/journey';
import { HOSPITAL_HELPLINE_NUMBER } from '../src/shared/hospital';
import type {
  Appointment,
  AppointmentType,
  ConversationMessage,
  Escalation,
  IntentCategory,
  JourneyState,
  Patient,
  PatientJourney,
  ToolInvocationRecord,
} from '../src/shared/types';

export type RealtimeBroadcastFn = (event: {
  type: string;
  payload: unknown;
}) => void;

const aiClient = serverConfig.geminiApiKey
  ? new GoogleGenAI({
      apiKey: serverConfig.geminiApiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    })
  : null;

function formatReadableGeminiError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err || 'Gemini upstream error');
  try {
    const parsed = JSON.parse(raw) as {
      error?: { code?: number; message?: string; status?: string };
    };
    if (parsed?.error?.message) {
      const code = parsed.error.code ? ` (${parsed.error.code})` : '';
      return `AI reasoning engine temporarily unavailable${code}: ${parsed.error.message}`;
    }
  } catch {
    // not JSON, fall through
  }
  return raw;
}

function isRateLimitError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err || '');
  return msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED');
}

function isTransientGeminiError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err || '');
  return (
    msg.includes('503') ||
    msg.includes('UNAVAILABLE') ||
    msg.includes('ECONNRESET') ||
    msg.includes('ETIMEDOUT') ||
    msg.includes('fetch failed')
  );
}

function getThinkingConfigForModel(model: string) {
  if (/lite/i.test(model)) {
    return { thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL } };
  }
  if (/^gemini-(?:3|4)/i.test(model)) {
    return { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } };
  }
  return {};
}

async function generateWithTimeout(
  params: Parameters<GoogleGenAI['models']['generateContent']>[0],
  timeoutMs: number
) {
  if (!aiClient) throw new Error('Gemini client not initialized');
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      aiClient.models.generateContent(params),
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new Error(`ETIMEDOUT: Gemini call exceeded ${timeoutMs}ms`)),
          timeoutMs
        );
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function generateWithRetry(
  params: Parameters<GoogleGenAI['models']['generateContent']>[0]
) {
  if (!aiClient) throw new Error('Gemini client not initialized');
  const isLite = params.model === 'gemini-3.5-flash-lite';
  const delaysMs = isLite ? [0, 350] : [0];
  const timeoutMs = isLite ? 12000 : 8500;
  let lastError: unknown;
  for (let attempt = 0; attempt < delaysMs.length; attempt += 1) {
    if (delaysMs[attempt] > 0) {
      await new Promise((resolve) => setTimeout(resolve, delaysMs[attempt]));
    }
    try {
      return await generateWithTimeout(params, timeoutMs);
    } catch (err) {
      lastError = err;
      if (isRateLimitError(err)) {
        break;
      }
      if (!isTransientGeminiError(err) || attempt === delaysMs.length - 1) {
        if (!isTransientGeminiError(err)) throw err;
      }
    }
  }

  // If primary model hit RPM quota (429), slow timeout, or 503 spike, fall back immediately to gemini-3.5-flash-lite
  if (
    params.model !== 'gemini-3.5-flash-lite' &&
    (isRateLimitError(lastError) || isTransientGeminiError(lastError))
  ) {
    return await generateWithTimeout(
      {
        ...params,
        model: 'gemini-3.5-flash-lite',
        config: {
          ...params.config,
          ...getThinkingConfigForModel('gemini-3.5-flash-lite'),
        },
      },
      12000
    );
  }

  throw lastError;
}

const RECEPTIONIST_TOOLS: FunctionDeclaration[] = [
  {
    name: 'search_patient',
    description:
      'Search and verify an existing hospital patient by patient_uid (e.g. PAT-1001) or 10-digit phone_number. Never expose records without matching.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        patient_uid: { type: Type.STRING, description: 'Patient ID such as PAT-1001' },
        phone_number: { type: Type.STRING, description: '10-digit Indian phone number' },
        full_name: { type: Type.STRING, description: 'Caller full name for verification' },
      },
    },
  },
  {
    name: 'register_patient',
    description:
      'Register a new patient in the hospital database after collecting full_name, valid 10-digit phone_number, and age or date_of_birth. Automatically prevents duplicates.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        full_name: { type: Type.STRING },
        phone_number: { type: Type.STRING },
        age: { type: Type.INTEGER },
        date_of_birth: { type: Type.STRING, description: 'Optional YYYY-MM-DD date of birth' },
        gender: { type: Type.STRING, description: 'Male, Female, Other, or Prefer not to say' },
        preferred_language: { type: Type.STRING },
        emergency_contact_phone: { type: Type.STRING, description: 'Optional 10-digit emergency contact phone' },
        blood_group: { type: Type.STRING, description: 'Optional blood group such as O+, B+, A+' },
      },
      required: ['full_name', 'phone_number'],
    },
  },
  {
    name: 'get_doctors_by_department',
    description:
      'Retrieve real doctors, qualifications, fees, schedules, availability status, and rooms for a hospital department.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        department_name: { type: Type.STRING },
      },
      required: ['department_name'],
    },
  },
  {
    name: 'check_available_slots',
    description:
      'Check real unbooked appointment slots for currently available doctors by department_name, doctor_id, or date_preference (today, tomorrow, or YYYY-MM-DD).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        department_name: { type: Type.STRING },
        doctor_id: { type: Type.STRING },
        date_preference: {
          type: Type.STRING,
          description: 'YYYY-MM-DD, today, or tomorrow',
        },
      },
    },
  },
  {
    name: 'book_appointment',
    description:
      'Book an available appointment slot transactionally. Requires verified patient_id, exact slot_id returned by check_available_slots, appointment_type, and reason_for_visit.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        patient_id: { type: Type.STRING },
        slot_id: { type: Type.STRING },
        appointment_type: {
          type: Type.STRING,
          description: 'NEW_CONSULTATION, FOLLOW_UP, DIAGNOSTIC, or ROUTINE_CHECKUP',
        },
        reason_for_visit: { type: Type.STRING },
      },
      required: ['patient_id', 'slot_id', 'reason_for_visit'],
    },
  },
  {
    name: 'get_patient_appointments',
    description:
      'Fetch appointments for a verified patient_id so they can review upcoming and past history, reschedule, or cancel.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        patient_id: { type: Type.STRING },
      },
      required: ['patient_id'],
    },
  },
  {
    name: 'get_patient_reminders',
    description:
      'Fetch in-app appointment reminders and preparation notices for a verified patient_id.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        patient_id: { type: Type.STRING },
      },
      required: ['patient_id'],
    },
  },
  {
    name: 'reschedule_appointment',
    description:
      'Reschedule an existing appointment owned by the verified patient (by appointment_id or booking_reference) to a new available new_slot_id.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        appointment_id: { type: Type.STRING },
        new_slot_id: { type: Type.STRING },
      },
      required: ['appointment_id', 'new_slot_id'],
    },
  },
  {
    name: 'cancel_appointment',
    description: 'Cancel an existing confirmed/rescheduled appointment owned by the verified patient and release the slot.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        appointment_id: { type: Type.STRING },
      },
      required: ['appointment_id'],
    },
  },
  {
    name: 'save_patient_intake',
    description:
      'Store pre-visit intake details (department requested, reason/symptoms summary, preferred date) in persistent journey memory.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        department_requested: { type: Type.STRING },
        chief_complaint_summary: { type: Type.STRING },
        preferred_date: { type: Type.STRING },
      },
      required: ['chief_complaint_summary'],
    },
  },
  {
    name: 'search_hospital_knowledge',
    description:
      'Retrieve ONLY approved hospital policies, visiting hours, preparation instructions, parking, pharmacy, and TPA details. Never invent unapproved facts.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        query: { type: Type.STRING },
      },
      required: ['query'],
    },
  },
  {
    name: 'get_queue_status',
    description: 'Retrieve live OPD token and wait time for a department.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        department_name: { type: Type.STRING },
      },
    },
  },
  {
    name: 'get_billing_status',
    description: 'Retrieve billing invoices for a verified patient_id.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        patient_id: { type: Type.STRING },
      },
      required: ['patient_id'],
    },
  },
  {
    name: 'get_report_status',
    description: 'Retrieve diagnostic lab report readiness for a verified patient_id.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        patient_id: { type: Type.STRING },
      },
      required: ['patient_id'],
    },
  },
  {
    name: 'request_human_handoff',
    description:
      'Immediately escalate to live hospital staff when the caller requests human assistance, expresses severe distress, or needs clinical triage.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        urgency_level: { type: Type.STRING, description: 'CRITICAL, HIGH, or MEDIUM' },
        reason: { type: Type.STRING },
      },
      required: ['urgency_level', 'reason'],
    },
  },
];

function resolveDatePreference(pref?: string): string | null {
  if (!pref) return null;
  const p = pref.toLowerCase().trim();
  const d = new Date();
  if (p === 'today' || p === 'aaj') return d.toISOString().slice(0, 10);
  if (p === 'tomorrow' || p === 'kal') {
    d.setDate(d.getDate() + 1);
    return d.toISOString().slice(0, 10);
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(p)) return p;
  return null;
}

function classifyIntentHeuristic(text: string): IntentCategory {
  const lower = text.toLowerCase();
  if (lower.includes('reschedule') || lower.includes('shift') || lower.includes('badalna')) {
    return 'APPOINTMENT_RESCHEDULING';
  }
  if (lower.includes('cancel')) return 'APPOINTMENT_CANCELLATION';
  if (lower.includes('book') || lower.includes('appointment') || lower.includes('milna')) {
    return 'APPOINTMENT_BOOKING';
  }
  if (lower.includes('register') || lower.includes('new patient')) return 'PATIENT_REGISTRATION';
  if (lower.includes('available') || lower.includes('doctor') || lower.includes('fees')) {
    return 'DOCTOR_AVAILABILITY';
  }
  if (lower.includes('queue') || lower.includes('token') || lower.includes('waiting')) {
    return 'QUEUE_STATUS';
  }
  if (lower.includes('bill') || lower.includes('invoice') || lower.includes('payment')) {
    return 'BILLING_STATUS';
  }
  if (lower.includes('report') || lower.includes('lab') || lower.includes('test result')) {
    return 'REPORT_STATUS';
  }
  if (
    lower.includes('fasting') ||
    lower.includes('prep') ||
    lower.includes('preparation') ||
    lower.includes('ecg')
  ) {
    return 'PREPARATION_INSTRUCTIONS';
  }
  if (
    lower.includes('visiting') ||
    lower.includes('parking') ||
    lower.includes('pharmacy') ||
    lower.includes('tpa') ||
    lower.includes('insurance') ||
    lower.includes('timing') ||
    lower.includes('helpline') ||
    lower.includes('phone') ||
    lower.includes('contact') ||
    lower.includes('telephone') ||
    lower.includes('number')
  ) {
    return 'HOSPITAL_INFORMATION';
  }
  if (lower.includes('pat-')) return 'FOLLOW_UP';
  return 'UNKNOWN';
}

export interface AgentTurnResult {
  conversationId: string;
  sessionKey: string;
  reply: string;
  intent: IntentCategory;
  journey: PatientJourney;
  patient: Patient | null;
  toolsInvoked: ToolInvocationRecord[];
  bookingConfirmation: Appointment | null;
  escalation: Escalation | null;
  languageDetected: 'en-IN' | 'hi-IN' | 'hi-EN';
  latencyMs: number;
  groundingSources: string[];
  aiProviderStatus: 'GEMINI_LIVE' | 'SAFETY_OVERRIDE' | 'FALLBACK_DEGRADED';
  errorNotice?: string;
}

async function createEscalationRecord(params: {
  conversationId: string;
  journey: PatientJourney;
  patient: Patient | null;
  urgencyLevel: 'CRITICAL' | 'HIGH' | 'MEDIUM';
  triggerSource: Escalation['trigger_source'];
  reason: string;
  reportedConcerns: string;
  matchedRules: string[];
  broadcast?: RealtimeBroadcastFn;
  requestId: string;
}): Promise<Escalation> {
  const staffOnline = store.hasOnlineStaff();
  const db = store.getSnapshot();
  const recentMsgs = db.conversation_messages
    .filter((m) => m.conversation_id === params.conversationId)
    .slice(-6)
    .map((m) => `${m.speaker}: ${m.content}`)
    .join('\n');

  const packet = buildHandoffPacket({
    patient: params.patient,
    journey: params.journey,
    reportedConcerns: params.reportedConcerns,
    conversationSummary: recentMsgs || params.reportedConcerns,
    urgencyLevel: params.urgencyLevel,
    reason: params.reason,
    matchedSafetyRules: params.matchedRules,
    staffOnline,
  });

  const now = new Date().toISOString();
  const escalation: Escalation = {
    id: `esc-${crypto.randomUUID().slice(0, 8)}`,
    escalation_code: `ESC-${Math.floor(1000 + Math.random() * 9000)}`,
    conversation_id: params.conversationId,
    patient_id: params.patient?.id ?? null,
    urgency_level: params.urgencyLevel,
    trigger_source: params.triggerSource,
    reason: params.reason,
    handoff_packet: packet,
    status: staffOnline ? 'PENDING' : 'UNHANDLED_NO_STAFF',
    assigned_staff_name: null,
    resolution_summary: null,
    notes: [],
    created_at: now,
    updated_at: now,
  };

  await store.withTransaction((snap) => {
    snap.escalations.unshift(escalation);
    const conv = snap.conversations.find((c) => c.id === params.conversationId);
    if (conv) {
      conv.status = 'ESCALATED';
      conv.detected_intent =
        params.triggerSource === 'DETERMINISTIC_SAFETY'
          ? 'EMERGENCY'
          : 'HUMAN_ASSISTANCE';
    }
    const jrn = snap.patient_journeys.find((j) => j.id === params.journey.id);
    if (jrn) {
      jrn.current_state = 'ESCALATED';
      jrn.escalation_history = [...jrn.escalation_history, escalation.escalation_code];
      jrn.last_interaction_at = now;
    }
  });

  store.addAuditLog({
    request_id: params.requestId,
    actor_type:
      params.triggerSource === 'DETERMINISTIC_SAFETY' ? 'SAFETY_LAYER' : 'AI_AGENT',
    actor_id: 'visorx-safety',
    action: 'CREATE_ESCALATION_HANDOFF',
    entity_type: 'escalations',
    entity_id: escalation.id,
    status:
      params.triggerSource === 'DETERMINISTIC_SAFETY' ? 'BLOCKED_SAFETY' : 'SUCCESS',
    details: {
      escalation_code: escalation.escalation_code,
      urgency_level: escalation.urgency_level,
      matched_rules: params.matchedRules,
      staff_online: staffOnline,
    },
  });

  if (params.broadcast) {
    params.broadcast({ type: 'escalation_created', payload: escalation });
    params.broadcast({ type: 'dashboard_refresh', payload: { reason: 'escalation' } });
  }

  return escalation;
}

export async function processPatientUtterance(params: {
  sessionKey: string;
  utterance: string;
  channel?: 'WEB_VOICE' | 'WEB_TEXT' | 'VAPI_PHONE';
  callerPhone?: string;
  wasInterrupted?: boolean;
  broadcast?: RealtimeBroadcastFn;
}): Promise<AgentTurnResult> {
  const startMs = Date.now();
  const requestId = `req-${crypto.randomUUID().slice(0, 8)}`;
  const cleanText = params.utterance.trim();
  const languageDetected = detectLanguageTag(cleanText);

  const conv = store.getOrCreateConversation(
    params.sessionKey,
    params.channel ?? 'WEB_VOICE'
  );
  if (params.callerPhone && !conv.caller_phone) {
    conv.caller_phone = params.callerPhone;
  }

  let journey = store.getOrCreateJourney(params.sessionKey, conv.id);
  const db = store.getSnapshot();

  // =========================================================================
  // STEP 1: INDEPENDENT DETERMINISTIC CLINICAL SAFETY CHECK (ALWAYS FIRST!)
  // =========================================================================
  const safety = evaluateClinicalSafety(cleanText, db.safety_rules);

  // Save incoming patient message
  const patientMsg: ConversationMessage = {
    id: `msg-${crypto.randomUUID().slice(0, 8)}`,
    conversation_id: conv.id,
    speaker: 'PATIENT',
    content: cleanText,
    language_tag: languageDetected,
    tools_invoked: [],
    safety_flagged: safety.isEmergency,
    was_interrupted: Boolean(params.wasInterrupted),
    latency_ms: 0,
    created_at: new Date().toISOString(),
  };

  await store.withTransaction((snap) => {
    snap.conversation_messages.push(patientMsg);
    if (params.callerPhone) {
      const matched = store.findPatient({ phone_number: params.callerPhone });
      if (matched) {
        const j = snap.patient_journeys.find((x) => x.id === journey.id);
        if (j && !j.patient_id) {
          j.patient_id = matched.id;
        }
      }
    }
  });

  journey = store.getOrCreateJourney(params.sessionKey, conv.id);
  const latestSnap = store.getSnapshot();
  const currentPatient: Patient | null = journey.patient_id
    ? latestSnap.patients.find((p) => p.id === journey.patient_id) ?? null
    : null;

  if (safety.isEmergency) {
    const escalation = await createEscalationRecord({
      conversationId: conv.id,
      journey,
      patient: currentPatient,
      urgencyLevel: 'CRITICAL',
      triggerSource: 'DETERMINISTIC_SAFETY',
      reason: safety.reason,
      reportedConcerns: cleanText,
      matchedRules: safety.matchedRules,
      broadcast: params.broadcast,
      requestId,
    });

    const staffOnline = store.hasOnlineStaff();
    const reply = buildEmergencyResponseMessage(languageDetected, staffOnline);
    const latencyMs = Date.now() - startMs;

    const aiMsg: ConversationMessage = {
      id: `msg-${crypto.randomUUID().slice(0, 8)}`,
      conversation_id: conv.id,
      speaker: 'AI',
      content: reply,
      language_tag: languageDetected,
      intent_tag: 'EMERGENCY',
      tools_invoked: [
        {
          tool: 'deterministic_safety_override',
          args: { matched_rules: safety.matchedRules },
          status: 'BLOCKED',
          summary: `Halted routine booking; created ${escalation.escalation_code}`,
          timestamp: new Date().toISOString(),
        },
      ],
      safety_flagged: true,
      was_interrupted: false,
      latency_ms: latencyMs,
      created_at: new Date().toISOString(),
    };

    journey = transitionJourneyState(
      journey,
      'ESCALATED',
      `Deterministic clinical safety escalation ${escalation.escalation_code}`
    );

    await store.withTransaction((snap) => {
      snap.conversation_messages.push(aiMsg);
      const jIdx = snap.patient_journeys.findIndex((j) => j.id === journey.id);
      if (jIdx >= 0) {
        snap.patient_journeys[jIdx] = journey;
      }
      const c = snap.conversations.find((x) => x.id === conv.id);
      if (c) {
        c.status = 'ESCALATED';
        c.detected_intent = 'EMERGENCY';
      }
    });

    return {
      conversationId: conv.id,
      sessionKey: params.sessionKey,
      reply,
      intent: 'EMERGENCY',
      journey,
      patient: currentPatient,
      toolsInvoked: aiMsg.tools_invoked,
      bookingConfirmation: null,
      escalation,
      languageDetected,
      latencyMs,
      groundingSources: [],
      aiProviderStatus: 'SAFETY_OVERRIDE',
    };
  }

  // Explicit request for human staff
  if (safety.humanRequested) {
    const escalation = await createEscalationRecord({
      conversationId: conv.id,
      journey,
      patient: currentPatient,
      urgencyLevel: 'HIGH',
      triggerSource: 'HUMAN_REQUEST',
      reason: 'Caller explicitly requested human staff assistance.',
      reportedConcerns: cleanText,
      matchedRules: ['Human Assistance Requested'],
      broadcast: params.broadcast,
      requestId,
    });

    const staffOnline = store.hasOnlineStaff();
    const reply = staffOnline
      ? languageDetected === 'en-IN'
        ? `I have connected your request to our front-desk team (Ticket ${escalation.escalation_code}) along with your conversation context. A staff coordinator will respond shortly.`
        : `Maine aapki request hamare front-desk staff ko bhej di hai (Ticket ${escalation.escalation_code}). Staff member jald hi aapse judenge.`
      : `I attempted to connect you with front-desk staff (Ticket ${escalation.escalation_code}), but no staff member is currently online on the desk queue. Please wait for callback or call ${HOSPITAL_HELPLINE_NUMBER} for immediate assistance.`;

    const latencyMs = Date.now() - startMs;
    const aiMsg: ConversationMessage = {
      id: `msg-${crypto.randomUUID().slice(0, 8)}`,
      conversation_id: conv.id,
      speaker: 'AI',
      content: reply,
      language_tag: languageDetected,
      intent_tag: 'HUMAN_ASSISTANCE',
      tools_invoked: [
        {
          tool: 'request_human_handoff',
          args: { urgency: 'HIGH' },
          status: 'SUCCESS',
          summary: `Created escalation ${escalation.escalation_code}`,
          timestamp: new Date().toISOString(),
        },
      ],
      safety_flagged: false,
      was_interrupted: false,
      latency_ms: latencyMs,
      created_at: new Date().toISOString(),
    };

    journey = transitionJourneyState(
      journey,
      'ESCALATED',
      `Human staff handoff ${escalation.escalation_code}`
    );

    await store.withTransaction((snap) => {
      snap.conversation_messages.push(aiMsg);
      const jIdx = snap.patient_journeys.findIndex((j) => j.id === journey.id);
      if (jIdx >= 0) {
        snap.patient_journeys[jIdx] = journey;
      }
      const c = snap.conversations.find((x) => x.id === conv.id);
      if (c) {
        c.status = 'ESCALATED';
        c.detected_intent = 'HUMAN_ASSISTANCE';
      }
    });

    return {
      conversationId: conv.id,
      sessionKey: params.sessionKey,
      reply,
      intent: 'HUMAN_ASSISTANCE',
      journey,
      patient: currentPatient,
      toolsInvoked: aiMsg.tools_invoked,
      bookingConfirmation: null,
      escalation,
      languageDetected,
      latencyMs,
      groundingSources: [],
      aiProviderStatus: 'GEMINI_LIVE',
    };
  }

  // =========================================================================
  // STEP 2: GEMINI FUNCTION-CALLING RECEPTIONIST AGENT
  // =========================================================================
  const toolsInvoked: ToolInvocationRecord[] = [];
  const groundingSources: string[] = [];
  let activePatient: Patient | null = currentPatient;
  let bookingConfirmation: Appointment | null = null;
  let createdEscalation: Escalation | null = null;
  let detectedIntent: IntentCategory = classifyIntentHeuristic(cleanText);
  let nextJourneyState: JourneyState = journey.current_state;

  async function executeTool(
    name: string,
    args: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    const ts = new Date().toISOString();
    let result: Record<string, unknown> = {};
    let status: ToolInvocationRecord['status'] = 'SUCCESS';
    let summary = '';

    try {
      if (name === 'search_patient') {
        const found = store.findPatient({
          patient_uid: typeof args.patient_uid === 'string' ? args.patient_uid : undefined,
          phone_number: typeof args.phone_number === 'string' ? args.phone_number : undefined,
          full_name: typeof args.full_name === 'string' ? args.full_name : undefined,
        });
        if (found) {
          activePatient = found;
          nextJourneyState = 'PATIENT_VERIFIED';
          await store.withTransaction((snap) => {
            const j = snap.patient_journeys.find((x) => x.id === journey.id);
            if (j) {
              j.patient_id = found.id;
              j.current_state = 'PATIENT_VERIFIED';
              j.collected_data = {
                ...j.collected_data,
                patient_uid: found.patient_uid,
                full_name: found.full_name,
                phone_number: found.phone_number,
              };
            }
            const c = snap.conversations.find((x) => x.id === conv.id);
            if (c) {
              c.patient_id = found.id;
              c.patient_name = found.full_name;
            }
          });
          summary = `Verified existing patient ${found.patient_uid} (${found.full_name})`;
          result = { found: true, patient: found };
        } else {
          summary = 'No matching patient found; caller can register as new patient.';
          nextJourneyState = 'IDENTIFICATION_PENDING';
          result = { found: false };
        }
      } else if (name === 'register_patient') {
        const fullName = String(args.full_name ?? '').trim();
        const phone = String(args.phone_number ?? '').trim();
        const rawAge = args.age !== undefined && args.age !== null ? Number(args.age) : null;
        const dob =
          typeof args.date_of_birth === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(args.date_of_birth.trim())
            ? args.date_of_birth.trim()
            : null;

        if (!fullName || !isValidIndianPhone(phone) || ((!rawAge || !Number.isFinite(rawAge) || rawAge <= 0) && !dob)) {
          status = 'FAILED';
          summary = 'Validation failed: require valid full_name, 10-digit phone_number, and age or date_of_birth.';
          result = {
            error:
              'Missing or invalid registration fields. Ask caller for full name, valid 10-digit mobile number, and age (or date of birth).',
          };
        } else {
          const { patient, created } = await store.registerPatient({
            full_name: fullName,
            phone_number: normalizePhone(phone),
            age: rawAge && Number.isFinite(rawAge) && rawAge > 0 ? rawAge : null,
            date_of_birth: dob,
            gender:
              typeof args.gender === 'string'
                ? (args.gender as Patient['gender'])
                : 'Prefer not to say',
            preferred_language:
              typeof args.preferred_language === 'string'
                ? args.preferred_language
                : languageDetected,
            emergency_contact_phone:
              typeof args.emergency_contact_phone === 'string' &&
              isValidIndianPhone(args.emergency_contact_phone)
                ? normalizePhone(args.emergency_contact_phone)
                : null,
            blood_group:
              typeof args.blood_group === 'string' ? args.blood_group.trim() : null,
          });
          activePatient = patient;
          nextJourneyState = 'PATIENT_VERIFIED';
          await store.withTransaction((snap) => {
            const j = snap.patient_journeys.find((x) => x.id === journey.id);
            if (j) {
              j.patient_id = patient.id;
              j.current_state = 'PATIENT_VERIFIED';
              j.collected_data = {
                ...j.collected_data,
                patient_uid: patient.patient_uid,
                full_name: patient.full_name,
                phone_number: patient.phone_number,
                age: patient.age,
                date_of_birth: patient.date_of_birth,
              };
            }
            const c = snap.conversations.find((x) => x.id === conv.id);
            if (c) {
              c.patient_id = patient.id;
              c.patient_name = patient.full_name;
            }
          });
          summary = created
            ? `Registered new patient ${patient.patient_uid}`
            : `Deduplicated to existing patient ${patient.patient_uid}`;
          result = { registered: true, created, patient };
          if (params.broadcast) {
            params.broadcast({ type: 'dashboard_refresh', payload: { reason: 'patient_registered' } });
          }
        }
      } else if (name === 'get_doctors_by_department') {
        const deptQuery = String(args.department_name ?? '').toLowerCase();
        const snap = store.getSnapshot();
        const dept = snap.departments.find((d) =>
          d.name.toLowerCase().includes(deptQuery) || d.code.toLowerCase() === deptQuery
        );
        const docs = snap.doctors.filter(
          (doc) =>
            !deptQuery ||
            doc.department_id === dept?.id ||
            (doc.department_name ?? '').toLowerCase().includes(deptQuery)
        );
        nextJourneyState = 'SLOT_SEARCH';
        summary = `Returned ${docs.length} doctors for ${args.department_name || 'all'}`;
        result = { department: dept ?? null, doctors: docs };
      } else if (name === 'check_available_slots') {
        const snap = store.getSnapshot();
        const deptQuery = String(args.department_name ?? '').toLowerCase();
        const docId = typeof args.doctor_id === 'string' ? args.doctor_id : '';
        const targetDate = resolveDatePreference(
          typeof args.date_preference === 'string' ? args.date_preference : undefined
        );

        const matchingDoctors = snap.doctors.filter((d) => {
          if (!d.is_available) return false;
          if (docId && d.id !== docId) return false;
          if (deptQuery && !(d.department_name ?? '').toLowerCase().includes(deptQuery)) {
            return false;
          }
          return true;
        });

        const matchingIds = new Set(matchingDoctors.map((d) => d.id));
        const openSlots =
          matchingDoctors.length === 0
            ? []
            : snap.appointment_slots
                .filter((s) => {
                  if (s.is_booked) return false;
                  if (!matchingIds.has(s.doctor_id)) return false;
                  if (targetDate && s.slot_date !== targetDate) return false;
                  return true;
                })
                .slice(0, 8)
                .map((s) => {
                  const doc = snap.doctors.find((d) => d.id === s.doctor_id);
                  return {
                    slot_id: s.id,
                    doctor_id: s.doctor_id,
                    doctor_name: doc?.full_name,
                    department: doc?.department_name,
                    consultation_fee_inr: doc?.consultation_fee_inr,
                    date: s.slot_date,
                    start_time: s.start_time,
                    end_time: s.end_time,
                  };
                });

        nextJourneyState = 'SLOT_SEARCH';
        summary = `Found ${openSlots.length} open slots for available doctors`;
        result = { available_slots: openSlots };
      } else if (name === 'book_appointment') {
        const patientId = String(args.patient_id ?? activePatient?.id ?? '');
        const slotId = String(args.slot_id ?? '');
        const reason = String(args.reason_for_visit ?? 'OPD Consultation');
        const rawType = String(args.appointment_type ?? 'NEW_CONSULTATION').toUpperCase();
        const validTypes: AppointmentType[] = [
          'NEW_CONSULTATION',
          'FOLLOW_UP',
          'DIAGNOSTIC',
          'ROUTINE_CHECKUP',
        ];
        const appointmentType = validTypes.includes(rawType as AppointmentType)
          ? (rawType as AppointmentType)
          : 'NEW_CONSULTATION';

        if (!activePatient || activePatient.id !== patientId) {
          status = 'BLOCKED';
          summary = 'Blocked booking without verified patient in current journey.';
          result = {
            error:
              'Patient must be registered or verified via search_patient before booking an appointment.',
          };
        } else {
          const appt = await store.bookSlotTransaction({
            patient_id: patientId,
            slot_id: slotId,
            reason_for_visit: reason,
            appointment_type: appointmentType,
            created_via: params.channel ?? 'VOICE_AI',
          });
          bookingConfirmation = appt;
          detectedIntent = 'APPOINTMENT_BOOKING';
          nextJourneyState = 'APPOINTMENT_CONFIRMED';
          summary = `Booked ${appt.booking_reference} with ${appt.doctor_name} on ${appt.appointment_date} ${appt.appointment_time}`;
          result = { booked: true, appointment: appt };
          if (params.broadcast) {
            params.broadcast({ type: 'appointment_updated', payload: appt });
            params.broadcast({ type: 'dashboard_refresh', payload: { reason: 'appointment_booked' } });
          }
        }
      } else if (name === 'get_patient_appointments') {
        const patientId = String(args.patient_id ?? activePatient?.id ?? '');
        if (!activePatient || activePatient.id !== patientId) {
          status = 'BLOCKED';
          summary = 'Blocked unverified appointment lookup.';
          result = {
            error: 'Patient must be verified first using search_patient before retrieving appointments.',
          };
        } else {
          const appts = store
            .getSnapshot()
            .appointments.filter((a) => a.patient_id === patientId);
          summary = `Retrieved ${appts.length} appointment record(s)`;
          result = { appointments: appts };
        }
      } else if (name === 'get_patient_reminders') {
        const patientId = String(args.patient_id ?? activePatient?.id ?? '');
        if (!activePatient || activePatient.id !== patientId) {
          status = 'BLOCKED';
          summary = 'Blocked unverified reminder lookup.';
          result = {
            error: 'Patient must be verified first using search_patient before retrieving reminders.',
          };
        } else {
          const reminders = store
            .getSnapshot()
            .appointment_reminders.filter((r) => r.patient_id === patientId);
          summary = `Retrieved ${reminders.length} in-app reminder(s)`;
          result = { reminders };
        }
      } else if (name === 'reschedule_appointment') {
        const apptId = String(args.appointment_id ?? '');
        const newSlotId = String(args.new_slot_id ?? '');
        const targetAppt = store
          .getSnapshot()
          .appointments.find(
            (a) =>
              a.id === apptId ||
              a.booking_reference.toLowerCase() === apptId.toLowerCase()
          );
        if (!activePatient || !targetAppt || targetAppt.patient_id !== activePatient.id) {
          status = 'BLOCKED';
          summary = 'Blocked reschedule without verified patient ownership.';
          result = {
            error:
              'Caller must be verified via search_patient and own this appointment before rescheduling.',
          };
        } else {
          const updated = await store.rescheduleAppointmentTransaction({
            appointment_id: apptId,
            new_slot_id: newSlotId,
          });
          bookingConfirmation = updated;
          detectedIntent = 'APPOINTMENT_RESCHEDULING';
          nextJourneyState = 'APPOINTMENT_CONFIRMED';
          summary = `Rescheduled ${updated.booking_reference} to ${updated.appointment_date} ${updated.appointment_time}`;
          result = { rescheduled: true, appointment: updated };
          if (params.broadcast) {
            params.broadcast({ type: 'appointment_updated', payload: updated });
            params.broadcast({ type: 'dashboard_refresh', payload: { reason: 'appointment_rescheduled' } });
          }
        }
      } else if (name === 'cancel_appointment') {
        const apptId = String(args.appointment_id ?? '');
        const targetAppt = store
          .getSnapshot()
          .appointments.find(
            (a) =>
              a.id === apptId ||
              a.booking_reference.toLowerCase() === apptId.toLowerCase()
          );
        if (!activePatient || !targetAppt || targetAppt.patient_id !== activePatient.id) {
          status = 'BLOCKED';
          summary = 'Blocked cancellation without verified patient ownership.';
          result = {
            error:
              'Caller must be verified via search_patient and own this appointment before cancelling.',
          };
        } else {
          const cancelled = await store.cancelAppointmentTransaction(apptId);
          detectedIntent = 'APPOINTMENT_CANCELLATION';
          nextJourneyState = 'COMPLETED';
          summary = `Cancelled ${cancelled.booking_reference}`;
          result = { cancelled: true, appointment: cancelled };
          if (params.broadcast) {
            params.broadcast({ type: 'appointment_updated', payload: cancelled });
            params.broadcast({ type: 'dashboard_refresh', payload: { reason: 'appointment_cancelled' } });
          }
        }
      } else if (name === 'save_patient_intake') {
        nextJourneyState = 'INTAKE_IN_PROGRESS';
        await store.withTransaction((snap) => {
          const j = snap.patient_journeys.find((x) => x.id === journey.id);
          if (j) {
            j.collected_data = {
              ...j.collected_data,
              department_requested: args.department_requested,
              chief_complaint_summary: args.chief_complaint_summary,
              preferred_date: args.preferred_date,
            };
          }
        });
        summary = 'Saved pre-visit intake details to persistent journey';
        result = { saved: true };
      } else if (name === 'search_hospital_knowledge') {
        const query = String(args.query ?? '').toLowerCase();
        const terms = query.split(/\s+/).filter((t) => t.length > 2);
        const docs = store
          .getSnapshot()
          .hospital_knowledge.filter((doc) => {
            if (doc.approval_status !== 'APPROVED') return false;
            const hay = `${doc.title} ${doc.content} ${doc.keywords.join(' ')}`.toLowerCase();
            return terms.some((t) => hay.includes(t));
          });
        docs.forEach((d) => {
          if (!groundingSources.includes(`${d.doc_code}: ${d.title}`)) {
            groundingSources.push(`${d.doc_code}: ${d.title}`);
          }
        });
        summary = `Matched ${docs.length} approved knowledge documents`;
        result = {
          found: docs.length > 0,
          documents: docs.map((d) => ({
            doc_code: d.doc_code,
            title: d.title,
            category: d.category,
            content: d.content,
          })),
        };
      } else if (name === 'get_queue_status') {
        const deptQuery = String(args.department_name ?? '').toLowerCase();
        const queues = store
          .getSnapshot()
          .queue_records.filter(
            (q) => !deptQuery || q.department_name.toLowerCase().includes(deptQuery)
          );
        detectedIntent = 'QUEUE_STATUS';
        summary = `Returned live queue for ${queues.length} department(s)`;
        result = { queues };
      } else if (name === 'get_billing_status') {
        const pid = String(args.patient_id ?? activePatient?.id ?? '');
        if (!activePatient || activePatient.id !== pid) {
          status = 'BLOCKED';
          summary = 'Blocked unverified billing lookup';
          result = { error: 'Patient must be verified first before sharing billing details.' };
        } else {
          const bills = store.getSnapshot().billing_records.filter((b) => b.patient_id === pid);
          detectedIntent = 'BILLING_STATUS';
          summary = `Retrieved ${bills.length} billing records`;
          result = { billing_records: bills };
        }
      } else if (name === 'get_report_status') {
        const pid = String(args.patient_id ?? activePatient?.id ?? '');
        if (!activePatient || activePatient.id !== pid) {
          status = 'BLOCKED';
          summary = 'Blocked unverified report lookup';
          result = { error: 'Patient must be verified first before sharing lab report status.' };
        } else {
          const reps = store.getSnapshot().reports.filter((r) => r.patient_id === pid);
          detectedIntent = 'REPORT_STATUS';
          summary = `Retrieved ${reps.length} lab reports`;
          result = { reports: reps };
        }
      } else if (name === 'request_human_handoff') {
        const urgency = (String(args.urgency_level ?? 'HIGH').toUpperCase() as
          | 'CRITICAL'
          | 'HIGH'
          | 'MEDIUM');
        createdEscalation = await createEscalationRecord({
          conversationId: conv.id,
          journey,
          patient: activePatient,
          urgencyLevel: urgency,
          triggerSource: 'HUMAN_REQUEST',
          reason: String(args.reason ?? 'AI requested staff handoff'),
          reportedConcerns: cleanText,
          matchedRules: [],
          broadcast: params.broadcast,
          requestId,
        });
        detectedIntent = 'HUMAN_ASSISTANCE';
        nextJourneyState = 'ESCALATED';
        summary = `Escalated to staff (${createdEscalation.escalation_code})`;
        result = {
          escalated: true,
          escalation_code: createdEscalation.escalation_code,
          staff_online: store.hasOnlineStaff(),
        };
      }
    } catch (err) {
      status = 'FAILED';
      summary = err instanceof Error ? err.message : 'Tool execution error';
      result = { error: summary };
    }

    const record: ToolInvocationRecord = {
      tool: name,
      args,
      status,
      summary,
      timestamp: ts,
    };
    toolsInvoked.push(record);

    store.addAuditLog({
      request_id: requestId,
      actor_type: 'AI_AGENT',
      actor_id: serverConfig.geminiModel,
      action: `TOOL_${name.toUpperCase()}`,
      entity_type: name,
      status: status === 'BLOCKED' ? 'BLOCKED_SAFETY' : status === 'FAILED' ? 'FAILED' : 'SUCCESS',
      details: { args, summary },
    });

    return result;
  }

  let replyText = '';
  let aiProviderStatus: AgentTurnResult['aiProviderStatus'] = 'GEMINI_LIVE';
  let errorNotice: string | undefined;

  if (!aiClient) {
    aiProviderStatus = 'FALLBACK_DEGRADED';
    errorNotice =
      'GEMINI_API_KEY is not configured in server secrets. Configure GEMINI_API_KEY in Settings > Secrets for full autonomous Gemini conversation.';
    replyText =
      'I am currently operating in degraded administrative mode because the Gemini API key is not configured on the server. You can browse slots in Appointment Management, or click "Request Human Staff" for immediate coordinator assistance.';
  } else {
    try {
      const instr = db.ai_instructions;
      const todayStr = new Date().toISOString().slice(0, 10);
      const tmr = new Date();
      tmr.setDate(tmr.getDate() + 1);
      const tomorrowStr = tmr.toISOString().slice(0, 10);

      const historyMsgs = db.conversation_messages
        .filter((m) => m.conversation_id === conv.id)
        .slice(-10);

      const contents: Content[] = buildNormalizedChatContents(historyMsgs, cleanText);

      const systemInstruction = `You are VISOR-X, the autonomous AI hospital receptionist for Aarya Multi-Specialty Hospital (a demonstration hospital system).
Official Hospital 24x7 Helpline: ${HOSPITAL_HELPLINE_NUMBER}.
Today's date: ${todayStr}. Tomorrow's date: ${tomorrowStr}.

ACTIVE SUPERVISOR INSTRUCTIONS:
- Personality: ${instr.personality}
- Style: ${instr.conversation_style}
- Language Policy: ${instr.language_policy}
- Operating Policies: ${instr.operating_policies}
- Escalation Rules: ${instr.escalation_instructions}
- Administrative Rules: ${instr.administrative_rules}

CURRENT PERSISTENT PATIENT JOURNEY CONTEXT:
- Journey State: ${journey.current_state}
- Verified Patient: ${
        activePatient
          ? `${activePatient.full_name} (ID: ${activePatient.id}, UID: ${activePatient.patient_uid}, Phone: ${activePatient.phone_number})`
          : 'NOT VERIFIED YET'
      }
- Collected Data: ${JSON.stringify(journey.collected_data)}

CRITICAL GUARDRAILS:
1. NEVER diagnose, prescribe medicines, or offer medical treatment advice. You are strictly an operations coordinator.
2. NEVER invent patient records, doctor availability, slots, booking references, bills, reminders, or lab reports. ALWAYS call backend tools.
3. NEVER expose appointments, reminders, billing, or reports unless search_patient or register_patient has verified the caller in this journey.
4. NEVER re-ask for details already shown in Collected Data or Verified Patient above (name, phone, age, Patient UID, department, or date). Ask only for missing fields or clarification when ambiguous.
5. For hospital policies, helpline or contact numbers, visiting hours, preparation instructions, parking, pharmacy, or TPA questions, ALWAYS call search_hospital_knowledge. If nothing is found, honestly state the information is unavailable in approved hospital knowledge and offer human staff assistance.
6. For new patients: collect Full Name, 10-digit Phone Number, Age (or Date of Birth), and Reason for Visit, call register_patient, call check_available_slots, and call book_appointment (with appointment_type) once a slot is chosen.
7. For returning patient history/rescheduling: verify identity via search_patient, fetch appointments/reminders via get_patient_appointments/get_patient_reminders, check new slots via check_available_slots, call reschedule_appointment, and share preparation instructions via search_hospital_knowledge.
8. Keep responses natural, empathetic, concise (2-4 short sentences), and match the caller's language (English, Hindi, or Hinglish code-switching) without altering clinical/hospital facts, booking IDs, or doctor names. Never use markdown formatting such as **bold** or *italics*.${
        safety.ambiguousDistress
          ? '\n9. CAUTION: The caller mentioned non-specific physical distress; clarify gently and offer immediate connection to on-duty nursing/triage staff via request_human_handoff if urgent.'
          : ''
      }`;

      let rounds = 0;
      let currentContents = [...contents];
      let finalResponseText = '';

      while (rounds < 5) {
        rounds += 1;
        const response = await generateWithRetry({
          model: serverConfig.geminiModel,
          contents: currentContents,
          config: {
            systemInstruction,
            tools: [{ functionDeclarations: RECEPTIONIST_TOOLS }],
            ...getThinkingConfigForModel(serverConfig.geminiModel),
          },
        });

        const calls = response.functionCalls;
        const modelContent = response.candidates?.[0]?.content;

        if (calls && calls.length > 0 && modelContent) {
          currentContents.push(modelContent);
          const responseParts: Part[] = [];
          for (const fc of calls) {
            const toolResult = await executeTool(
              fc.name ?? 'unknown',
              (fc.args as Record<string, unknown>) ?? {}
            );
            responseParts.push({
              functionResponse: {
                id: fc.id,
                name: fc.name ?? 'unknown',
                response: toolResult,
              },
            });
          }
          currentContents.push({ role: 'user', parts: responseParts });
          continue;
        }

        finalResponseText = (response.text ?? '').trim();
        break;
      }

      const sanitizedFinalText = finalResponseText
        .replace(/\*\*(.*?)\*\*/g, '$1')
        .replace(/__(.*?)__/g, '$1')
        .replace(/`([^`]+)`/g, '$1')
        .trim();

      replyText =
        sanitizedFinalText ||
        'I have processed your request. Could you confirm if there is anything else I can assist you with at Aarya Multi-Specialty Hospital?';
    } catch (err) {
      const msg = formatReadableGeminiError(err);
      aiProviderStatus = 'FALLBACK_DEGRADED';
      errorNotice = msg;
      store.addAuditLog({
        request_id: requestId,
        actor_type: 'SYSTEM',
        actor_id: 'gemini-agent',
        action: 'GEMINI_API_ERROR',
        entity_type: 'conversations',
        entity_id: conv.id,
        status: 'FAILED',
        details: { error: msg },
      });
      replyText =
        'I encountered a temporary issue connecting to the AI reasoning engine. I have preserved your conversation details and have not made any unconfirmed booking. Would you like me to connect you with a human reception coordinator?';
    }
  }

  // Update persistent journey state cleanly
  journey = transitionJourneyState(
    journey,
    nextJourneyState,
    toolsInvoked.map((t) => t.summary).join(' | ') || undefined,
    {
      last_intent: detectedIntent,
      language: languageDetected,
    }
  );

  const latencyMs = Date.now() - startMs;
  const aiMsg: ConversationMessage = {
    id: `msg-${crypto.randomUUID().slice(0, 8)}`,
    conversation_id: conv.id,
    speaker: 'AI',
    content: replyText,
    language_tag: languageDetected,
    intent_tag: detectedIntent,
    tools_invoked: toolsInvoked,
    safety_flagged: false,
    was_interrupted: false,
    latency_ms: latencyMs,
    created_at: new Date().toISOString(),
  };

  await store.withTransaction((snap) => {
    snap.conversation_messages.push(aiMsg);
    const jIdx = snap.patient_journeys.findIndex((j) => j.id === journey.id);
    if (jIdx >= 0) {
      snap.patient_journeys[jIdx] = journey;
    }
    const c = snap.conversations.find((x) => x.id === conv.id);
    if (c) {
      c.detected_intent = detectedIntent;
      c.duration_seconds = Math.max(
        c.duration_seconds,
        Math.round((Date.now() - new Date(c.started_at).getTime()) / 1000)
      );
    }
  });

  if (params.broadcast) {
    params.broadcast({
      type: 'call_activity',
      payload: {
        conversationId: conv.id,
        sessionKey: params.sessionKey,
        intent: detectedIntent,
        journeyState: journey.current_state,
        toolsInvoked,
      },
    });
  }

  return {
    conversationId: conv.id,
    sessionKey: params.sessionKey,
    reply: replyText,
    intent: detectedIntent,
    journey,
    patient: activePatient,
    toolsInvoked,
    bookingConfirmation,
    escalation: createdEscalation,
    languageDetected,
    latencyMs,
    groundingSources,
    aiProviderStatus,
    errorNotice,
  };
}
