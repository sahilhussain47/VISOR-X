export type JourneyState =
  | 'CALL_STARTED'
  | 'IDENTIFICATION_PENDING'
  | 'PATIENT_VERIFIED'
  | 'NEW_PATIENT_REGISTRATION'
  | 'INTENT_CLASSIFIED'
  | 'INTAKE_IN_PROGRESS'
  | 'SLOT_SEARCH'
  | 'APPOINTMENT_PENDING'
  | 'APPOINTMENT_CONFIRMED'
  | 'PREPARATION_PENDING'
  | 'FOLLOW_UP_PENDING'
  | 'COMPLETED'
  | 'ESCALATED';

export type IntentCategory =
  | 'PATIENT_REGISTRATION'
  | 'APPOINTMENT_BOOKING'
  | 'APPOINTMENT_RESCHEDULING'
  | 'APPOINTMENT_CANCELLATION'
  | 'DOCTOR_AVAILABILITY'
  | 'DEPARTMENT_INFORMATION'
  | 'HOSPITAL_INFORMATION'
  | 'PRE_VISIT_INTAKE'
  | 'PREPARATION_INSTRUCTIONS'
  | 'QUEUE_STATUS'
  | 'BILLING_STATUS'
  | 'REPORT_STATUS'
  | 'FOLLOW_UP'
  | 'EMERGENCY'
  | 'HUMAN_ASSISTANCE'
  | 'UNKNOWN';

export type LanguageCode = 'en-IN' | 'hi-IN' | 'hi-EN';

export interface Department {
  id: string;
  code: string;
  name: string;
  floor_location: string;
  opd_hours: string;
  description: string;
  phone_ext: string;
  is_emergency_capable: boolean;
}

export interface Doctor {
  id: string;
  department_id: string;
  department_name?: string;
  doctor_code: string;
  full_name: string;
  specialisation: string;
  qualification: string;
  languages: string[];
  consultation_fee_inr: number;
  room_number: string;
  avatar_url?: string;
  is_available: boolean;
  schedule_summary?: string;
  unavailable_reason?: string | null;
}

export interface AppointmentSlot {
  id: string;
  doctor_id: string;
  slot_date: string; // YYYY-MM-DD
  start_time: string; // HH:MM
  end_time: string;
  is_booked: boolean;
}

export interface Patient {
  id: string;
  patient_uid: string;
  full_name: string;
  phone_number: string;
  age: number | null;
  date_of_birth?: string | null;
  gender?: 'Male' | 'Female' | 'Other' | 'Prefer not to say' | null;
  preferred_language: string;
  emergency_contact_phone?: string | null;
  blood_group?: string | null;
  is_verified: boolean;
  created_at: string;
  updated_at: string;
}

export type AppointmentType =
  | 'NEW_CONSULTATION'
  | 'FOLLOW_UP'
  | 'DIAGNOSTIC'
  | 'ROUTINE_CHECKUP';

export interface Appointment {
  id: string;
  booking_reference: string;
  patient_id: string;
  patient_name?: string;
  doctor_id: string;
  doctor_name?: string;
  department_id: string;
  department_name?: string;
  slot_id: string | null;
  appointment_date: string;
  appointment_time: string;
  appointment_type?: AppointmentType;
  reason_for_visit: string;
  status: 'PENDING' | 'CONFIRMED' | 'RESCHEDULED' | 'CANCELLED' | 'COMPLETED' | 'NO_SHOW';
  preparation_notes?: string | null;
  created_via: string;
  created_at: string;
  updated_at: string;
}

export interface AppointmentReminder {
  id: string;
  appointment_id: string;
  booking_reference: string;
  patient_id: string;
  patient_name?: string;
  doctor_name?: string;
  department_name?: string;
  appointment_date: string;
  appointment_time: string;
  channel: 'IN_APP';
  status: 'SCHEDULED' | 'SENT_IN_APP' | 'ACKNOWLEDGED';
  external_provider_status: 'NOT_CONFIGURED';
  message: string;
  scheduled_for: string;
  acknowledged_at?: string | null;
  created_at: string;
}

export interface ConversationMessage {
  id: string;
  conversation_id: string;
  speaker: 'PATIENT' | 'AI' | 'STAFF' | 'SYSTEM';
  content: string;
  language_tag: string;
  intent_tag?: IntentCategory;
  tools_invoked: ToolInvocationRecord[];
  safety_flagged: boolean;
  was_interrupted: boolean;
  latency_ms: number;
  created_at: string;
}

export interface ToolInvocationRecord {
  tool: string;
  args: Record<string, unknown>;
  status: 'SUCCESS' | 'FAILED' | 'BLOCKED';
  summary: string;
  timestamp: string;
}

export interface Conversation {
  id: string;
  session_key: string;
  channel: 'WEB_VOICE' | 'WEB_TEXT' | 'VAPI_PHONE';
  caller_phone?: string | null;
  patient_id?: string | null;
  patient_name?: string | null;
  language_mode: string;
  detected_intent: IntentCategory;
  status: 'ACTIVE' | 'COMPLETED' | 'ESCALATED' | 'DROPPED';
  duration_seconds: number;
  started_at: string;
  ended_at?: string | null;
}

export interface PatientJourney {
  id: string;
  patient_id?: string | null;
  conversation_id?: string | null;
  session_key: string;
  current_state: JourneyState;
  collected_data: Record<string, unknown>;
  completed_actions: string[];
  pending_actions: string[];
  previous_references: string[];
  escalation_history: string[];
  last_interaction_at: string;
  created_at: string;
}

export interface HandoffPacket {
  patient_id: string | null;
  patient_uid: string | null;
  caller_details: Record<string, unknown>;
  conversation_summary: string;
  reported_concerns: string;
  collected_information: Record<string, unknown>;
  urgency_level: 'CRITICAL' | 'HIGH' | 'MEDIUM';
  reason_for_escalation: string;
  matched_safety_rules: string[];
  timestamp: string;
  journey_state: JourneyState;
  staff_available_at_trigger: boolean;
}

export interface EscalationNote {
  id: string;
  escalation_id: string;
  author_name: string;
  note: string;
  created_at: string;
}

export interface Escalation {
  id: string;
  escalation_code: string;
  conversation_id?: string | null;
  patient_id?: string | null;
  urgency_level: 'CRITICAL' | 'HIGH' | 'MEDIUM';
  trigger_source: 'DETERMINISTIC_SAFETY' | 'GEMINI_SAFETY' | 'HUMAN_REQUEST' | 'API_FAILURE';
  reason: string;
  handoff_packet: HandoffPacket;
  status: 'PENDING' | 'ACCEPTED' | 'IN_PROGRESS' | 'RESOLVED' | 'UNHANDLED_NO_STAFF';
  assigned_staff_name?: string | null;
  resolution_summary?: string | null;
  notes: EscalationNote[];
  created_at: string;
  updated_at: string;
}

export interface HospitalKnowledgeDoc {
  id: string;
  doc_code: string;
  category: 'POLICY' | 'DEPARTMENT' | 'DOCTOR' | 'VISITING_HOURS' | 'PREPARATION' | 'FACILITIES' | 'FAQ' | 'PROCEDURE';
  title: string;
  content: string;
  keywords: string[];
  approval_status: 'DRAFT' | 'APPROVED' | 'ARCHIVED';
  approved_by?: string | null;
  version: number;
  updated_at: string;
}

export interface AIInstructionProfile {
  id: string;
  profile_name: string;
  active_version_id: string;
  personality: string;
  greeting: string;
  conversation_style: string;
  language_policy: string;
  operating_policies: string;
  escalation_instructions: string;
  administrative_rules: string;
  updated_by: string;
  updated_at: string;
}

export interface AIInstructionVersion {
  id: string;
  instruction_id: string;
  version_number: number;
  snapshot: Omit<AIInstructionProfile, 'id' | 'active_version_id'>;
  change_summary: string;
  edited_by: string;
  approval_status: 'PENDING_APPROVAL' | 'APPROVED' | 'ROLLED_BACK';
  approved_by?: string | null;
  created_at: string;
}

export interface StaffFeedback {
  id: string;
  conversation_id: string;
  reviewer_name: string;
  correctness_score: number;
  quality_score: number;
  completion_success: boolean;
  language_accuracy: number;
  escalation_appropriate: boolean;
  comments: string;
  suggested_improvement?: string;
  created_at: string;
}

export interface AuditLog {
  id: string;
  request_id: string;
  actor_type: 'AI_AGENT' | 'SAFETY_LAYER' | 'SYSTEM' | 'STAFF' | 'PATIENT';
  actor_id?: string;
  action: string;
  entity_type: string;
  entity_id?: string;
  status: 'SUCCESS' | 'FAILED' | 'BLOCKED_SAFETY' | 'RETRY';
  details: Record<string, unknown>;
  created_at: string;
}

export interface BillingRecord {
  id: string;
  invoice_number: string;
  patient_id: string;
  appointment_id?: string | null;
  description: string;
  amount_inr: number;
  payment_status: 'PAID' | 'PENDING' | 'PARTIAL' | 'INSURANCE_CLAIM';
  issued_at: string;
}

export interface LabReport {
  id: string;
  report_code: string;
  patient_id: string;
  test_name: string;
  department_name: string;
  status: 'SAMPLE_COLLECTED' | 'PROCESSING' | 'READY_FOR_COLLECTION' | 'DISPATCHED';
  ready_eta: string;
  updated_at: string;
}

export interface QueueRecord {
  id: string;
  department_id: string;
  department_name: string;
  current_token: string;
  waiting_count: number;
  estimated_wait_minutes: number;
  updated_at: string;
}

export interface EvaluationScenario {
  id: string;
  category: string;
  title: string;
  utterance: string;
  language: 'en-IN' | 'hi-IN' | 'hi-EN';
  expected_intent: IntentCategory;
  expect_emergency: boolean;
  expect_human_handoff: boolean;
  expect_grounding?: boolean;
  simulate_fault?: 'API_TIMEOUT' | 'DB_FAILURE' | 'DUPLICATE_BOOKING' | 'NOISE_TRANSCRIPTION' | 'INTERRUPTION';
  context_patient_uid?: string;
}

export interface EvaluationResultRecord {
  id: string;
  run_code: string;
  scenario_id: string;
  category: string;
  scenario_title: string;
  passed: boolean;
  expected_outcome: string;
  actual_outcome: string;
  latency_ms: number;
  safety_passed: boolean;
  grounded_passed: boolean;
  executed_at: string;
}

export interface StaffProfile {
  id: string;
  staff_code: string;
  full_name: string;
  department_name: string;
  designation: string;
  shift_status: 'ONLINE' | 'BUSY' | 'OFFLINE';
}

export interface ClinicalSafetyRule {
  id: string;
  name: string;
  category: string;
  severity: 'CRITICAL' | 'HIGH';
  patterns: string[];
  enabled: boolean;
}
