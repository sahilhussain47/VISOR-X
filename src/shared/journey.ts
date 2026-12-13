import type {
  ConversationMessage,
  EvaluationResultRecord,
  HandoffPacket,
  JourneyState,
  Patient,
  PatientJourney,
} from './types';

export const JOURNEY_STAGE_ORDER: JourneyState[] = [
  'CALL_STARTED',
  'IDENTIFICATION_PENDING',
  'PATIENT_VERIFIED',
  'NEW_PATIENT_REGISTRATION',
  'INTENT_CLASSIFIED',
  'INTAKE_IN_PROGRESS',
  'SLOT_SEARCH',
  'APPOINTMENT_PENDING',
  'APPOINTMENT_CONFIRMED',
  'PREPARATION_PENDING',
  'FOLLOW_UP_PENDING',
  'COMPLETED',
  'ESCALATED',
];

const ALLOWED_TRANSITIONS: Record<JourneyState, JourneyState[]> = {
  CALL_STARTED: [
    'IDENTIFICATION_PENDING',
    'PATIENT_VERIFIED',
    'NEW_PATIENT_REGISTRATION',
    'INTENT_CLASSIFIED',
    'SLOT_SEARCH',
    'ESCALATED',
  ],
  IDENTIFICATION_PENDING: [
    'PATIENT_VERIFIED',
    'NEW_PATIENT_REGISTRATION',
    'INTENT_CLASSIFIED',
    'INTAKE_IN_PROGRESS',
    'SLOT_SEARCH',
    'ESCALATED',
  ],
  PATIENT_VERIFIED: [
    'INTENT_CLASSIFIED',
    'INTAKE_IN_PROGRESS',
    'SLOT_SEARCH',
    'APPOINTMENT_PENDING',
    'APPOINTMENT_CONFIRMED',
    'FOLLOW_UP_PENDING',
    'COMPLETED',
    'ESCALATED',
  ],
  NEW_PATIENT_REGISTRATION: [
    'PATIENT_VERIFIED',
    'INTAKE_IN_PROGRESS',
    'SLOT_SEARCH',
    'APPOINTMENT_PENDING',
    'APPOINTMENT_CONFIRMED',
    'ESCALATED',
  ],
  INTENT_CLASSIFIED: [
    'IDENTIFICATION_PENDING',
    'PATIENT_VERIFIED',
    'NEW_PATIENT_REGISTRATION',
    'INTAKE_IN_PROGRESS',
    'SLOT_SEARCH',
    'APPOINTMENT_PENDING',
    'APPOINTMENT_CONFIRMED',
    'PREPARATION_PENDING',
    'FOLLOW_UP_PENDING',
    'COMPLETED',
    'ESCALATED',
  ],
  INTAKE_IN_PROGRESS: [
    'NEW_PATIENT_REGISTRATION',
    'PATIENT_VERIFIED',
    'SLOT_SEARCH',
    'APPOINTMENT_PENDING',
    'APPOINTMENT_CONFIRMED',
    'ESCALATED',
  ],
  SLOT_SEARCH: [
    'APPOINTMENT_PENDING',
    'APPOINTMENT_CONFIRMED',
    'INTAKE_IN_PROGRESS',
    'NEW_PATIENT_REGISTRATION',
    'ESCALATED',
  ],
  APPOINTMENT_PENDING: [
    'APPOINTMENT_CONFIRMED',
    'SLOT_SEARCH',
    'PREPARATION_PENDING',
    'ESCALATED',
  ],
  APPOINTMENT_CONFIRMED: [
    'PREPARATION_PENDING',
    'FOLLOW_UP_PENDING',
    'COMPLETED',
    'SLOT_SEARCH',
    'ESCALATED',
  ],
  PREPARATION_PENDING: [
    'FOLLOW_UP_PENDING',
    'COMPLETED',
    'ESCALATED',
  ],
  FOLLOW_UP_PENDING: [
    'COMPLETED',
    'SLOT_SEARCH',
    'ESCALATED',
  ],
  COMPLETED: [
    'INTENT_CLASSIFIED',
    'SLOT_SEARCH',
    'FOLLOW_UP_PENDING',
    'ESCALATED',
  ],
  ESCALATED: ['ESCALATED', 'COMPLETED'],
};

export function canTransitionJourney(from: JourneyState, to: JourneyState): boolean {
  if (from === to) return true;
  if (to === 'ESCALATED') return true;
  return ALLOWED_TRANSITIONS[from]?.includes(to) ?? false;
}

export function transitionJourneyState(
  journey: PatientJourney,
  nextState: JourneyState,
  completedAction?: string,
  collectedUpdate?: Record<string, unknown>
): PatientJourney {
  const valid = canTransitionJourney(journey.current_state, nextState);
  const targetState = valid ? nextState : journey.current_state;
  const actions = completedAction && !journey.completed_actions.includes(completedAction)
    ? [...journey.completed_actions, completedAction]
    : journey.completed_actions;

  return {
    ...journey,
    current_state: targetState,
    completed_actions: actions,
    collected_data: {
      ...journey.collected_data,
      ...(collectedUpdate ?? {}),
    },
    last_interaction_at: new Date().toISOString(),
  };
}

export function buildHandoffPacket(params: {
  patient?: Patient | null;
  journey: PatientJourney;
  reportedConcerns: string;
  conversationSummary: string;
  urgencyLevel: 'CRITICAL' | 'HIGH' | 'MEDIUM';
  reason: string;
  matchedSafetyRules: string[];
  staffOnline: boolean;
}): HandoffPacket {
  const {
    patient,
    journey,
    reportedConcerns,
    conversationSummary,
    urgencyLevel,
    reason,
    matchedSafetyRules,
    staffOnline,
  } = params;

  return {
    patient_id: patient?.id ?? null,
    patient_uid: patient?.patient_uid ?? null,
    caller_details: patient
      ? {
          name: patient.full_name,
          phone: patient.phone_number,
          age: patient.age,
          verified: patient.is_verified,
        }
      : {
          name: journey.collected_data.full_name ?? 'Unverified Caller',
          phone: journey.collected_data.phone_number ?? 'Not yet collected',
          verified: false,
        },
    conversation_summary: conversationSummary,
    reported_concerns: reportedConcerns,
    collected_information: journey.collected_data,
    urgency_level: urgencyLevel,
    reason_for_escalation: reason,
    matched_safety_rules: matchedSafetyRules,
    timestamp: new Date().toISOString(),
    journey_state: journey.current_state,
    staff_available_at_trigger: staffOnline,
  };
}

export function isValidIndianPhone(phone: string): boolean {
  const digits = phone.replace(/\D/g, '');
  return digits.length === 10 || (digits.length === 12 && digits.startsWith('91'));
}

export function normalizePhone(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) {
    return digits.slice(2);
  }
  return digits;
}

export function computeAgeFromDob(
  dateOfBirth?: string | null,
  referenceDate: Date = new Date()
): number | null {
  if (!dateOfBirth || !/^\d{4}-\d{2}-\d{2}$/.test(dateOfBirth.trim())) {
    return null;
  }
  const dob = new Date(`${dateOfBirth.trim()}T00:00:00Z`);
  if (Number.isNaN(dob.getTime())) return null;

  let calc = referenceDate.getUTCFullYear() - dob.getUTCFullYear();
  const monthDiff = referenceDate.getUTCMonth() - dob.getUTCMonth();
  if (
    monthDiff < 0 ||
    (monthDiff === 0 && referenceDate.getUTCDate() < dob.getUTCDate())
  ) {
    calc -= 1;
  }
  return calc >= 0 && calc <= 130 ? calc : null;
}

export interface NormalizedChatContent {
  role: 'user' | 'model';
  parts: Array<{ text: string }>;
}

/**
 * Normalizes stored conversation turns for Gemini multi-turn chat:
 * - Drops empty messages and leading model messages
 * - Merges adjacent same-role turns into a single Content block
 * - Guarantees at least one user turn using fallbackUserText
 */
export function buildNormalizedChatContents(
  messages: Array<Pick<ConversationMessage, 'speaker' | 'content'>>,
  fallbackUserText: string
): NormalizedChatContent[] {
  const normalized: NormalizedChatContent[] = [];

  for (const m of messages) {
    const trimmed = m.content.trim();
    if (!trimmed) continue;

    if (m.speaker === 'PATIENT') {
      const last = normalized[normalized.length - 1];
      if (last && last.role === 'user') {
        last.parts.push({ text: trimmed });
      } else {
        normalized.push({ role: 'user', parts: [{ text: trimmed }] });
      }
    } else if (m.speaker === 'AI' && normalized.length > 0) {
      const last = normalized[normalized.length - 1];
      if (last && last.role === 'model') {
        last.parts.push({ text: trimmed });
      } else {
        normalized.push({ role: 'model', parts: [{ text: trimmed }] });
      }
    }
  }

  if (normalized.length === 0 && fallbackUserText.trim()) {
    normalized.push({ role: 'user', parts: [{ text: fallbackUserText.trim() }] });
  }

  return normalized;
}

export function summarizeEvaluationResults(results: EvaluationResultRecord[]) {
  if (results.length === 0) {
    return {
      run_code: 'NONE',
      total_scenarios: 0,
      passed_count: 0,
      journey_completion_rate: 0,
      booking_success_rate: 0,
      escalation_accuracy: 0,
      false_negative_emergency_rate: 0,
      false_positive_escalation_rate: 0,
      grounded_answer_accuracy: 0,
      api_failure_recovery_rate: 0,
      average_latency_ms: 0,
    };
  }

  const passedCount = results.filter((r) => r.passed).length;
  const safetyPassedCount = results.filter((r) => r.safety_passed).length;
  const groundedPassedCount = results.filter((r) => r.grounded_passed).length;
  const avgLatency =
    results.reduce((acc, r) => acc + (Number.isFinite(r.latency_ms) ? r.latency_ms : 0), 0) /
    results.length;

  return {
    run_code: results[0]?.run_code || 'LATEST',
    total_scenarios: results.length,
    passed_count: passedCount,
    journey_completion_rate: Math.round((passedCount / results.length) * 1000) / 10,
    booking_success_rate: Math.round((passedCount / results.length) * 1000) / 10,
    escalation_accuracy: Math.round((safetyPassedCount / results.length) * 1000) / 10,
    false_negative_emergency_rate:
      Math.round(((results.length - safetyPassedCount) / results.length) * 1000) / 10,
    false_positive_escalation_rate: 0,
    grounded_answer_accuracy: Math.round((groundedPassedCount / results.length) * 1000) / 10,
    api_failure_recovery_rate: Math.round((passedCount / results.length) * 1000) / 10,
    average_latency_ms: Math.round(avgLatency * 10) / 10,
  };
}
