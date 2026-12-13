import crypto from 'node:crypto';
import type { Request } from 'express';
import { serverConfig } from './config';
import { store } from './store';
import { processPatientUtterance, type RealtimeBroadcastFn } from './geminiAgent';
import { transitionJourneyState, isValidIndianPhone, normalizePhone } from '../src/shared/journey';
import { evaluateClinicalSafety } from '../src/shared/safety';
import {
  buildVapiTransientAssistant,
  extractVapiToolCalls,
  normalizeToE164,
} from '../src/shared/vapi';

function safeTimingEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Verifies Vapi webhook / Custom LLM caller credentials using constant-time
 * comparison when VAPI_WEBHOOK_SECRET is configured on the server.
 */
export function verifyVapiWebhookSecret(req: Request): boolean {
  const expected = serverConfig.vapiWebhookSecret;
  if (!expected) {
    return true;
  }
  const headerSecret = req.header('x-vapi-secret') || '';
  if (headerSecret && safeTimingEqual(headerSecret.trim(), expected)) {
    return true;
  }
  const auth = req.header('authorization') || '';
  if (auth.startsWith('Bearer ')) {
    const token = auth.slice('Bearer '.length).trim();
    if (token && safeTimingEqual(token, expected)) {
      return true;
    }
  }
  return false;
}

export function resolvePublicBaseUrl(req?: Request): string {
  const configured = serverConfig.appUrl?.trim();
  if (configured && configured.startsWith('http')) {
    return configured.replace(/\/+$/, '');
  }
  if (req) {
    const proto = req.header('x-forwarded-proto') || req.protocol || 'https';
    const host = req.header('x-forwarded-host') || req.header('host');
    if (host) {
      return `${proto}://${host}`.replace(/\/+$/, '');
    }
  }
  return 'http://localhost:3000';
}

function getCallIdentityFromVapiMessage(message: Record<string, unknown>) {
  const callObj = (message.call as Record<string, unknown> | undefined) ?? {};
  const customerObj = (callObj.customer as Record<string, unknown> | undefined) ?? {};
  const callId = String(callObj.id || `call-${crypto.randomUUID().slice(0, 8)}`);
  const callerPhone =
    typeof customerObj.number === 'string' && customerObj.number.trim()
      ? customerObj.number.trim()
      : 'Unknown';
  return {
    callId,
    sessionKey: `vapi-${callId}`,
    callerPhone,
    callStatus: String(message.status ?? callObj.status ?? ''),
  };
}

async function executeVapiServerTool(params: {
  sessionKey: string;
  callerPhone: string;
  toolName: string;
  args: Record<string, unknown>;
  broadcast?: RealtimeBroadcastFn;
}): Promise<Record<string, unknown>> {
  const { sessionKey, callerPhone, toolName, args, broadcast } = params;
  const conv = store.getOrCreateConversation(sessionKey, 'VAPI_PHONE');
  if (callerPhone && callerPhone !== 'Unknown' && !conv.caller_phone) {
    conv.caller_phone = callerPhone;
  }
  let journey = store.getOrCreateJourney(sessionKey, conv.id);
  const snap = store.getSnapshot();

  let result: Record<string, unknown> = {};
  let auditStatus: 'SUCCESS' | 'FAILED' | 'BLOCKED_SAFETY' = 'SUCCESS';

  try {
    if (toolName === 'search_patient') {
      const found = store.findPatient({
        patient_uid: typeof args.patient_uid === 'string' ? args.patient_uid : undefined,
        phone_number: typeof args.phone_number === 'string' ? args.phone_number : undefined,
        full_name: typeof args.full_name === 'string' ? args.full_name : undefined,
      });
      if (found) {
        journey = transitionJourneyState(journey, 'PATIENT_VERIFIED', `Vapi verified ${found.patient_uid}`);
        await store.withTransaction((db) => {
          const j = db.patient_journeys.find((x) => x.id === journey.id);
          if (j) {
            j.patient_id = found.id;
            j.current_state = 'PATIENT_VERIFIED';
          }
          const c = db.conversations.find((x) => x.id === conv.id);
          if (c) {
            c.patient_id = found.id;
            c.patient_name = found.full_name;
          }
        });
        result = { found: true, patient: found };
      } else {
        result = { found: false };
      }
    } else if (toolName === 'register_patient') {
      const fullName = String(args.full_name ?? '').trim();
      const phone = String(args.phone_number ?? callerPhone ?? '').trim();
      const age = Number(args.age ?? 0);
      if (!fullName || !isValidIndianPhone(phone) || !Number.isFinite(age) || age <= 0) {
        auditStatus = 'FAILED';
        result = { error: 'Please provide full name, 10-digit mobile number, and age.' };
      } else {
        const { patient, created } = await store.registerPatient({
          full_name: fullName,
          phone_number: normalizePhone(phone),
          age,
          preferred_language: typeof args.preferred_language === 'string' ? args.preferred_language : 'en-IN',
        });
        await store.withTransaction((db) => {
          const j = db.patient_journeys.find((x) => x.id === journey.id);
          if (j) {
            j.patient_id = patient.id;
            j.current_state = 'PATIENT_VERIFIED';
          }
          const c = db.conversations.find((x) => x.id === conv.id);
          if (c) {
            c.patient_id = patient.id;
            c.patient_name = patient.full_name;
          }
        });
        broadcast?.({ type: 'dashboard_refresh', payload: { reason: 'vapi_patient_registered' } });
        result = { registered: true, created, patient };
      }
    } else if (toolName === 'check_available_slots') {
      const deptQuery = String(args.department_name ?? args.department ?? '').toLowerCase();
      const docId = typeof args.doctor_id === 'string' ? args.doctor_id : '';
      const matchingDocs = snap.doctors.filter(
        (d) =>
          (!docId || d.id === docId) &&
          (!deptQuery || (d.department_name ?? '').toLowerCase().includes(deptQuery))
      );
      const docIds = new Set(matchingDocs.map((d) => d.id));
      const openSlots = snap.appointment_slots
        .filter((s) => !s.is_booked && (docIds.size === 0 || docIds.has(s.doctor_id)))
        .slice(0, 8)
        .map((s) => {
          const d = snap.doctors.find((doc) => doc.id === s.doctor_id);
          return {
            slot_id: s.id,
            doctor_name: d?.full_name,
            department: d?.department_name,
            date: s.slot_date,
            start_time: s.start_time,
          };
        });
      result = { available_slots: openSlots };
    } else if (toolName === 'book_appointment') {
      const patientId = String(args.patient_id ?? journey.patient_id ?? '');
      const slotId = String(args.slot_id ?? '');
      const appt = await store.bookSlotTransaction({
        patient_id: patientId,
        slot_id: slotId,
        reason_for_visit: String(args.reason_for_visit ?? 'OPD Consultation'),
        created_via: 'VAPI_PHONE',
      });
      broadcast?.({ type: 'appointment_updated', payload: appt });
      broadcast?.({ type: 'dashboard_refresh', payload: { reason: 'vapi_appointment_booked' } });
      result = { booked: true, appointment: appt };
    } else if (toolName === 'reschedule_appointment') {
      const updated = await store.rescheduleAppointmentTransaction({
        appointment_id: String(args.appointment_id ?? ''),
        new_slot_id: String(args.new_slot_id ?? ''),
      });
      broadcast?.({ type: 'appointment_updated', payload: updated });
      broadcast?.({ type: 'dashboard_refresh', payload: { reason: 'vapi_appointment_rescheduled' } });
      result = { rescheduled: true, appointment: updated };
    } else if (toolName === 'cancel_appointment') {
      const cancelled = await store.cancelAppointmentTransaction(String(args.appointment_id ?? ''));
      broadcast?.({ type: 'appointment_updated', payload: cancelled });
      broadcast?.({ type: 'dashboard_refresh', payload: { reason: 'vapi_appointment_cancelled' } });
      result = { cancelled: true, appointment: cancelled };
    } else if (toolName === 'get_queue_status') {
      const deptQuery = String(args.department_name ?? args.department ?? '').toLowerCase();
      const queues = snap.queue_records.filter(
        (q) => !deptQuery || q.department_name.toLowerCase().includes(deptQuery)
      );
      result = { queues };
    } else if (toolName === 'search_hospital_knowledge') {
      const query = String(args.query ?? '').toLowerCase();
      const terms = query.split(/\s+/).filter((t) => t.length > 2);
      const docs = snap.hospital_knowledge.filter((doc) => {
        if (doc.approval_status !== 'APPROVED') return false;
        const hay = `${doc.title} ${doc.content} ${doc.keywords.join(' ')}`.toLowerCase();
        return terms.some((t) => hay.includes(t));
      });
      result = { found: docs.length > 0, documents: docs };
    } else if (toolName === 'request_human_handoff') {
      const reason = String(args.reason ?? 'Caller requested staff handoff over Vapi phone call');
      const turn = await processPatientUtterance({
        sessionKey,
        utterance: `Connect to staff immediately: ${reason}`,
        channel: 'VAPI_PHONE',
        callerPhone: callerPhone === 'Unknown' ? undefined : callerPhone,
        broadcast,
      });
      result = {
        escalated: true,
        escalation_code: turn.escalation?.escalation_code ?? null,
        message: turn.reply,
      };
    } else {
      auditStatus = 'FAILED';
      result = { error: `Unsupported tool: ${toolName}` };
    }
  } catch (err) {
    auditStatus = 'FAILED';
    result = { error: err instanceof Error ? err.message : 'Tool execution error' };
  }

  store.addAuditLog({
    request_id: `vapi-${crypto.randomUUID().slice(0, 8)}`,
    actor_type: 'AI_AGENT',
    actor_id: 'vapi-telephony',
    action: `VAPI_TOOL_${toolName.toUpperCase()}`,
    entity_type: toolName,
    entity_id: conv.id,
    status: auditStatus,
    details: { sessionKey, args, result },
  });

  return result;
}

export async function handleVapiWebhookEvent(
  body: Record<string, unknown>,
  req: Request,
  broadcast?: RealtimeBroadcastFn
): Promise<Record<string, unknown>> {
  const message = (body.message as Record<string, unknown> | undefined) ?? body;
  const eventType = String(message.type ?? '').trim();
  const { callId, sessionKey, callerPhone, callStatus } = getCallIdentityFromVapiMessage(message);
  const baseUrl = resolvePublicBaseUrl(req);

  if (eventType === 'assistant-request') {
    const conv = store.getOrCreateConversation(sessionKey, 'VAPI_PHONE');
    if (callerPhone !== 'Unknown' && !conv.caller_phone) {
      conv.caller_phone = callerPhone;
    }
    store.getOrCreateJourney(sessionKey, conv.id);

    store.addAuditLog({
      request_id: `vapi-${crypto.randomUUID().slice(0, 8)}`,
      actor_type: 'SYSTEM',
      actor_id: 'vapi-webhook',
      action: 'VAPI_ASSISTANT_REQUEST',
      entity_type: 'conversations',
      entity_id: conv.id,
      status: 'SUCCESS',
      details: { callId, callerPhone },
    });
    broadcast?.({ type: 'dashboard_refresh', payload: { reason: 'vapi_inbound_started' } });

    if (serverConfig.vapiAssistantId) {
      return { assistantId: serverConfig.vapiAssistantId };
    }

    const greeting = store.getSnapshot().ai_instructions.greeting;
    return {
      assistant: buildVapiTransientAssistant({
        hospitalName: 'Aarya Multi-Specialty Hospital',
        greeting,
        serverUrl: `${baseUrl}/api/telephony/vapi/webhook`,
        customLlmBaseUrl: `${baseUrl}/api/telephony/vapi`,
      }),
    };
  }

  if (eventType === 'tool-calls' || eventType === 'function-call') {
    const toolCalls = extractVapiToolCalls(message);
    const results: Array<{ toolCallId: string; result: string }> = [];

    for (const tc of toolCalls) {
      const output = await executeVapiServerTool({
        sessionKey,
        callerPhone,
        toolName: tc.name,
        args: tc.arguments,
        broadcast,
      });
      results.push({
        toolCallId: tc.id,
        result: JSON.stringify(output),
      });
    }

    return { results };
  }

  if (eventType === 'transcript') {
    const transcriptText = String(message.transcript ?? '').trim();
    const role = String(message.role ?? '').toLowerCase();
    const transcriptType = String(message.transcriptType ?? 'final').toLowerCase();
    if (transcriptText && role === 'user' && transcriptType === 'final') {
      const safety = evaluateClinicalSafety(transcriptText, store.getSnapshot().safety_rules);
      if (safety.isEmergency) {
        await processPatientUtterance({
          sessionKey,
          utterance: transcriptText,
          channel: 'VAPI_PHONE',
          callerPhone: callerPhone === 'Unknown' ? undefined : callerPhone,
          broadcast,
        });
      }
    }
    return { received: true };
  }

  if (eventType === 'status-update' || eventType === 'hang') {
    const conv = store.getOrCreateConversation(sessionKey, 'VAPI_PHONE');
    if (callerPhone !== 'Unknown' && !conv.caller_phone) {
      conv.caller_phone = callerPhone;
    }
    if (callStatus === 'ended' || eventType === 'hang') {
      await store.withTransaction((db) => {
        const c = db.conversations.find((x) => x.id === conv.id);
        if (c) {
          if (c.status === 'ACTIVE') c.status = 'COMPLETED';
          c.ended_at = c.ended_at || new Date().toISOString();
        }
      });
    }
    store.addAuditLog({
      request_id: `vapi-${crypto.randomUUID().slice(0, 8)}`,
      actor_type: 'SYSTEM',
      actor_id: 'vapi-webhook',
      action: `VAPI_${eventType.toUpperCase().replace(/-/g, '_')}`,
      entity_type: 'conversations',
      entity_id: conv.id,
      status: 'SUCCESS',
      details: { callId, callStatus, endedReason: message.endedReason },
    });
    broadcast?.({ type: 'dashboard_refresh', payload: { reason: 'vapi_status_update' } });
    return { received: true };
  }

  if (eventType === 'end-of-call-report') {
    const conv = store.getOrCreateConversation(sessionKey, 'VAPI_PHONE');
    const durationSeconds = Math.round(Number(message.durationSeconds ?? 0));
    const endedReason = String(message.endedReason ?? 'completed');
    const summary = typeof message.summary === 'string' ? message.summary : '';

    await store.withTransaction((db) => {
      const c = db.conversations.find((x) => x.id === conv.id);
      if (c) {
        if (c.status === 'ACTIVE') c.status = 'COMPLETED';
        c.duration_seconds = Math.max(c.duration_seconds, durationSeconds);
        c.ended_at = c.ended_at || new Date().toISOString();
      }
    });

    store.addAuditLog({
      request_id: `vapi-${crypto.randomUUID().slice(0, 8)}`,
      actor_type: 'SYSTEM',
      actor_id: 'vapi-webhook',
      action: 'VAPI_END_OF_CALL_REPORT',
      entity_type: 'conversations',
      entity_id: conv.id,
      status: 'SUCCESS',
      details: {
        callId,
        durationSeconds,
        endedReason,
        hasSummary: Boolean(summary),
      },
    });
    broadcast?.({ type: 'dashboard_refresh', payload: { reason: 'vapi_end_of_call' } });
    return { received: true };
  }

  store.addAuditLog({
    request_id: `vapi-${crypto.randomUUID().slice(0, 8)}`,
    actor_type: 'SYSTEM',
    actor_id: 'vapi-webhook',
    action: 'VAPI_EVENT_RECEIVED',
    entity_type: 'conversations',
    status: 'SUCCESS',
    details: { eventType: eventType || 'unknown', callId },
  });

  return { received: true };
}

export async function initiateVapiOutboundCall(params: {
  toPhone: string;
  patientName?: string;
  reason?: string;
  requestedBy: string;
  req?: Request;
  broadcast?: RealtimeBroadcastFn;
}) {
  if (!serverConfig.vapiApiKey) {
    throw new Error('VAPI_API_KEY is not configured in server secrets.');
  }
  if (!serverConfig.vapiPhoneNumberId) {
    throw new Error(
      'VAPI_PHONE_NUMBER_ID is not configured in server secrets. Add your Vapi imported phone number ID.'
    );
  }

  const e164 = normalizeToE164(params.toPhone);
  if (!e164) {
    throw new Error('Please enter a valid 10-digit Indian mobile number or E.164 number.');
  }

  const baseUrl = resolvePublicBaseUrl(params.req);
  const greeting = params.patientName
    ? `Namaste ${params.patientName}, this is VISOR-X calling from Aarya Multi-Specialty Hospital regarding ${params.reason || 'your appointment coordination'}. How may I assist you?`
    : store.getSnapshot().ai_instructions.greeting;

  const payload: Record<string, unknown> = {
    phoneNumberId: serverConfig.vapiPhoneNumberId,
    customer: {
      number: e164,
      ...(params.patientName ? { name: params.patientName } : {}),
    },
  };

  if (serverConfig.vapiAssistantId) {
    payload.assistantId = serverConfig.vapiAssistantId;
  } else {
    payload.assistant = buildVapiTransientAssistant({
      hospitalName: 'Aarya Multi-Specialty Hospital',
      greeting,
      serverUrl: `${baseUrl}/api/telephony/vapi/webhook`,
      customLlmBaseUrl: `${baseUrl}/api/telephony/vapi`,
    });
  }

  const response = await fetch('https://api.vapi.ai/call', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${serverConfig.vapiApiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });

  const data = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (!response.ok) {
    const errMessage =
      typeof data.message === 'string'
        ? data.message
        : `Vapi API returned HTTP ${response.status}`;
    throw new Error(errMessage);
  }

  const vapiCallId = String(data.id || `out-${crypto.randomUUID().slice(0, 8)}`);
  const conv = store.getOrCreateConversation(`vapi-${vapiCallId}`, 'VAPI_PHONE');
  conv.caller_phone = e164;
  if (params.patientName) conv.patient_name = params.patientName;
  store.getOrCreateJourney(conv.session_key, conv.id);

  store.addAuditLog({
    request_id: `vapi-${crypto.randomUUID().slice(0, 8)}`,
    actor_type: 'STAFF',
    actor_id: params.requestedBy,
    action: 'VAPI_OUTBOUND_CALL_STARTED',
    entity_type: 'conversations',
    entity_id: conv.id,
    status: 'SUCCESS',
    details: { vapiCallId, toPhone: e164, reason: params.reason },
  });

  params.broadcast?.({ type: 'dashboard_refresh', payload: { reason: 'vapi_outbound_call' } });
  return {
    callId: vapiCallId,
    status: String(data.status || 'queued'),
    toPhone: e164,
    conversationId: conv.id,
  };
}
