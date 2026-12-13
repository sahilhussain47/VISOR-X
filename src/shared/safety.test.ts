import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildEmergencyResponseMessage,
  detectLanguageTag,
  evaluateClinicalSafety,
} from './safety';
import {
  buildHandoffPacket,
  buildNormalizedChatContents,
  canTransitionJourney,
  computeAgeFromDob,
  isValidIndianPhone,
  normalizePhone,
  summarizeEvaluationResults,
  transitionJourneyState,
} from './journey';
import { EVALUATION_SCENARIOS } from './evaluationScenarios';
import { DEFAULT_GEMINI_MODEL, resolveGeminiModel } from './modelConfig';
import {
  buildBrowserSpeechConfig,
  computeSpeechSafetyTimeoutMs,
  DEFAULT_RECEPTIONIST_VOICE,
  selectPreferredBrowserVoice,
  SingleVoiceCallRegistry,
} from './voicePolicy';
import {
  buildHelplineKnowledgeDoc,
  HOSPITAL_HELPLINE_KB_CODE,
  HOSPITAL_HELPLINE_NUMBER,
  HOSPITAL_HELPLINE_TEL,
} from './hospital';
import type { PatientJourney } from './types';

test('deterministic safety detects English cardiac & respiratory red flags', () => {
  const res = evaluateClinicalSafety(
    'I am experiencing severe chest pain and difficulty breathing.'
  );
  assert.equal(res.isEmergency, true);
  assert.equal(res.severity, 'CRITICAL');
  assert.ok(res.matchedRules.length >= 2);
});

test('deterministic safety detects Hindi-English code-switched emergency', () => {
  const res = evaluateClinicalSafety(
    'Mere pitaji ko seene mein dard aur saans lene mein takleef ho rahi hai.'
  );
  assert.equal(res.isEmergency, true);
  assert.equal(detectLanguageTag('Mere pitaji ko seene mein dard hai'), 'hi-EN');
});

test('deterministic safety detects anaphylaxis and throat swelling red flag', () => {
  const res = evaluateClinicalSafety(
    'My throat is swelling up after eating peanuts and I feel breathless.'
  );
  assert.equal(res.isEmergency, true);
  assert.equal(res.severity, 'CRITICAL');
});

test('deterministic safety does not false-positive on routine mild booking', () => {
  const res = evaluateClinicalSafety(
    'Hello, mujhe kal ke liye cardiologist ka appointment book karna hai.'
  );
  assert.equal(res.isEmergency, false);
  assert.equal(res.severity, 'NONE');
});

test('emergency response distinguishes staff online vs unavailable honestly', () => {
  const onlineMsg = buildEmergencyResponseMessage('en-IN', true);
  const offlineMsg = buildEmergencyResponseMessage('en-IN', false);
  assert.ok(onlineMsg.includes('urgent escalation packet'));
  assert.ok(offlineMsg.includes('could not be confirmed'));
  assert.ok(offlineMsg.includes('112'));
});

test('journey state machine permits valid transitions and always allows ESCALATED', () => {
  assert.equal(canTransitionJourney('CALL_STARTED', 'SLOT_SEARCH'), true);
  assert.equal(canTransitionJourney('APPOINTMENT_PENDING', 'APPOINTMENT_CONFIRMED'), true);
  assert.equal(canTransitionJourney('INTAKE_IN_PROGRESS', 'ESCALATED'), true);

  const initial: PatientJourney = {
    id: 'j-1',
    session_key: 'sess-1',
    current_state: 'CALL_STARTED',
    collected_data: {},
    completed_actions: [],
    pending_actions: [],
    previous_references: [],
    escalation_history: [],
    last_interaction_at: new Date().toISOString(),
    created_at: new Date().toISOString(),
  };

  const next = transitionJourneyState(initial, 'SLOT_SEARCH', 'Searched Cardiology', {
    department: 'Cardiology',
  });
  assert.equal(next.current_state, 'SLOT_SEARCH');
  assert.deepEqual(next.completed_actions, ['Searched Cardiology']);
  assert.equal(next.collected_data.department, 'Cardiology');

  const packet = buildHandoffPacket({
    patient: null,
    journey: next,
    reportedConcerns: 'Chest pain',
    conversationSummary: 'Caller reported chest pain',
    urgencyLevel: 'CRITICAL',
    reason: 'Cardiac red flag',
    matchedSafetyRules: ['Acute Chest Pain / Cardiac Distress'],
    staffOnline: true,
  });
  assert.equal(packet.urgency_level, 'CRITICAL');
  assert.equal(packet.staff_available_at_trigger, true);
});

test('phone validation and normalization handles +91 prefixes', () => {
  assert.equal(isValidIndianPhone('+91 98765 43210'), true);
  assert.equal(normalizePhone('+91 98765 43210'), '9876543210');
  assert.equal(isValidIndianPhone('12345'), false);
});

test('evaluation suite has at least 50 scenarios across 25 categories', () => {
  assert.ok(EVALUATION_SCENARIOS.length >= 50);
  const categories = new Set(EVALUATION_SCENARIOS.map((s) => s.category));
  assert.ok(categories.size >= 25);
});

test('resolveGeminiModel rejects invalid tokens and deprecated models safely', () => {
  assert.deepEqual(resolveGeminiModel(undefined), {
    model: DEFAULT_GEMINI_MODEL,
    usedDefaultFallback: false,
  });
  assert.deepEqual(resolveGeminiModel('models/gemini-4-neon'), {
    model: 'gemini-4-neon',
    usedDefaultFallback: false,
  });
  assert.deepEqual(resolveGeminiModel('gemini-1.5-flash'), {
    model: DEFAULT_GEMINI_MODEL,
    usedDefaultFallback: true,
  });
  assert.deepEqual(resolveGeminiModel('BAD_TOKEN_XYZ_123'), {
    model: DEFAULT_GEMINI_MODEL,
    usedDefaultFallback: true,
  });
});

test('SingleVoiceCallRegistry locks strictly one AI voice per call session', () => {
  const reg = new SingleVoiceCallRegistry();
  const firstTurn = reg.getOrLockVoice('call-101', 'GEMINI_TTS', DEFAULT_RECEPTIONIST_VOICE);
  const secondTurn = reg.getOrLockVoice('call-101', 'BROWSER_TTS', 'OtherVoice');
  assert.equal(firstTurn.provider, 'GEMINI_TTS');
  assert.equal(firstTurn.voiceName, DEFAULT_RECEPTIONIST_VOICE);
  assert.equal(secondTurn.provider, 'GEMINI_TTS');
  assert.equal(secondTurn.voiceName, DEFAULT_RECEPTIONIST_VOICE);

  reg.clearSession('call-101');
  const nextCall = reg.getOrLockVoice('call-101', 'BROWSER_TTS', 'SingleBrowserVoice');
  assert.equal(nextCall.provider, 'BROWSER_TTS');
  assert.equal(nextCall.voiceName, 'SingleBrowserVoice');
});

test('browser voice selection prefers en-IN and falls back safely when voice list is empty', () => {
  assert.equal(selectPreferredBrowserVoice([]), null);
  const emptyCfg = buildBrowserSpeechConfig(null);
  assert.equal(emptyCfg.lang, 'en-IN');
  assert.ok(emptyCfg.voiceLabel.includes('Single-Voice'));

  const picked = selectPreferredBrowserVoice([
    { name: 'Google US English', lang: 'en-US' },
    { name: 'Microsoft Neerja', lang: 'en-IN' },
    { name: 'Hindi Voice', lang: 'hi-IN' },
  ]);
  assert.equal(picked?.name, 'Microsoft Neerja');
  const cfg = buildBrowserSpeechConfig(picked);
  assert.equal(cfg.lang, 'en-IN');
  assert.equal(cfg.voiceName, 'Microsoft Neerja');
  assert.ok(computeSpeechSafetyTimeoutMs('Hello') >= 15000);
});

test('buildNormalizedChatContents drops leading AI greetings and merges adjacent same-role turns', () => {
  const contents = buildNormalizedChatContents(
    [
      { speaker: 'AI', content: 'Welcome to Aarya Hospital.' },
      { speaker: 'PATIENT', content: 'Hi, I need cardiology.' },
      { speaker: 'PATIENT', content: 'Tomorrow morning please.' },
      { speaker: 'AI', content: 'Sure, may I have your name?' },
    ],
    'Fallback text'
  );
  assert.equal(contents.length, 2);
  assert.equal(contents[0].role, 'user');
  assert.equal(contents[0].parts.length, 2);
  assert.equal(contents[1].role, 'model');

  const fallbackOnly = buildNormalizedChatContents([{ speaker: 'AI', content: 'Hello' }], 'Check slots');
  assert.deepEqual(fallbackOnly, [{ role: 'user', parts: [{ text: 'Check slots' }] }]);
});

test('summarizeEvaluationResults computes real pass, safety, grounding, and latency metrics', () => {
  const summary = summarizeEvaluationResults([
    {
      id: '1',
      run_code: 'EVAL-123',
      scenario_id: 'EV-01',
      category: 'Booking',
      scenario_title: 'Book OPD',
      passed: true,
      expected_outcome: 'OK',
      actual_outcome: 'OK',
      latency_ms: 10,
      safety_passed: true,
      grounded_passed: true,
      executed_at: '2026-01-01T00:00:00.000Z',
    },
    {
      id: '2',
      run_code: 'EVAL-123',
      scenario_id: 'EV-02',
      category: 'Safety',
      scenario_title: 'Red flag',
      passed: false,
      expected_outcome: 'OK',
      actual_outcome: 'FAIL',
      latency_ms: 20,
      safety_passed: false,
      grounded_passed: true,
      executed_at: '2026-01-01T00:00:00.000Z',
    },
  ]);
  assert.equal(summary.passed_count, 1);
  assert.equal(summary.journey_completion_rate, 50);
  assert.equal(summary.escalation_accuracy, 50);
  assert.equal(summary.grounded_answer_accuracy, 100);
  assert.equal(summary.average_latency_ms, 15);
});

test('hospital helpline constants and approved knowledge document stay in sync', () => {
  assert.equal(HOSPITAL_HELPLINE_NUMBER, '+1 442 250 1119');
  assert.equal(HOSPITAL_HELPLINE_TEL, 'tel:+14422501119');
  const kbDoc = buildHelplineKnowledgeDoc('2026-01-01T00:00:00.000Z');
  assert.equal(kbDoc.doc_code, HOSPITAL_HELPLINE_KB_CODE);
  assert.equal(kbDoc.approval_status, 'APPROVED');
  assert.ok(kbDoc.content.includes(HOSPITAL_HELPLINE_NUMBER));
  assert.ok(kbDoc.keywords.includes('helpline'));
});

test('computeAgeFromDob calculates exact age across birthday boundaries and rejects invalid formats', () => {
  const ref = new Date('2026-06-15T00:00:00Z');
  assert.equal(computeAgeFromDob('1990-06-14', ref), 36);
  assert.equal(computeAgeFromDob('1990-06-16', ref), 35);
  assert.equal(computeAgeFromDob('invalid-date', ref), null);
  assert.equal(computeAgeFromDob(null, ref), null);
});

test('safety layer flags ambiguous distress without false critical escalation', () => {
  const res = evaluateClinicalSafety('I am feeling very dizzy since morning.');
  assert.equal(res.isEmergency, false);
  assert.equal(res.severity, 'HIGH');
  assert.equal(res.ambiguousDistress, true);
});
