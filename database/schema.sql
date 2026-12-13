-- VISOR-X: Autonomous Hospital Receptionist
-- Complete PostgreSQL / Supabase Schema (22 Relational Tables)
-- Fictional Demo Hospital: Aarya Multi-Specialty Hospital

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 1. users
CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT UNIQUE NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('admin', 'supervisor', 'staff', 'patient')),
  full_name TEXT NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. staff_profiles
CREATE TABLE IF NOT EXISTS staff_profiles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES users(id) ON DELETE CASCADE,
  staff_code TEXT UNIQUE NOT NULL,
  department_name TEXT NOT NULL,
  designation TEXT NOT NULL,
  shift_status TEXT NOT NULL DEFAULT 'ONLINE' CHECK (shift_status IN ('ONLINE', 'BUSY', 'OFFLINE')),
  phone_extension TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. departments
CREATE TABLE IF NOT EXISTS departments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  floor_location TEXT NOT NULL,
  opd_hours TEXT NOT NULL,
  description TEXT NOT NULL,
  phone_ext TEXT NOT NULL,
  is_emergency_capable BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. doctors
CREATE TABLE IF NOT EXISTS doctors (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  department_id UUID NOT NULL REFERENCES departments(id) ON DELETE RESTRICT,
  doctor_code TEXT UNIQUE NOT NULL,
  full_name TEXT NOT NULL,
  specialisation TEXT NOT NULL,
  qualification TEXT NOT NULL,
  languages TEXT[] NOT NULL DEFAULT ARRAY['English', 'Hindi'],
  consultation_fee_inr INTEGER NOT NULL DEFAULT 800 CHECK (consultation_fee_inr >= 0),
  room_number TEXT NOT NULL,
  avatar_url TEXT,
  is_available BOOLEAN NOT NULL DEFAULT TRUE,
  schedule_summary TEXT DEFAULT 'Mon-Sat · Morning & Afternoon OPD',
  unavailable_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_doctors_department ON doctors(department_id);

-- 5. patients
CREATE TABLE IF NOT EXISTS patients (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_uid TEXT UNIQUE NOT NULL,
  full_name TEXT NOT NULL,
  phone_number TEXT NOT NULL,
  age INTEGER CHECK (age >= 0 AND age <= 130),
  date_of_birth DATE,
  gender TEXT CHECK (gender IN ('Male', 'Female', 'Other', 'Prefer not to say')),
  preferred_language TEXT NOT NULL DEFAULT 'English',
  emergency_contact_phone TEXT,
  blood_group TEXT,
  is_verified BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_patients_phone_name ON patients(phone_number, lower(full_name));
CREATE INDEX IF NOT EXISTS idx_patients_phone ON patients(phone_number);

-- 6. appointment_slots
CREATE TABLE IF NOT EXISTS appointment_slots (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  doctor_id UUID NOT NULL REFERENCES doctors(id) ON DELETE CASCADE,
  slot_date DATE NOT NULL,
  start_time TEXT NOT NULL,
  end_time TEXT NOT NULL,
  is_booked BOOLEAN NOT NULL DEFAULT FALSE,
  locked_until TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (doctor_id, slot_date, start_time)
);
CREATE INDEX IF NOT EXISTS idx_slots_doctor_date ON appointment_slots(doctor_id, slot_date, is_booked);

-- 7. appointments
CREATE TABLE IF NOT EXISTS appointments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_reference TEXT UNIQUE NOT NULL,
  patient_id UUID NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  doctor_id UUID NOT NULL REFERENCES doctors(id) ON DELETE RESTRICT,
  department_id UUID NOT NULL REFERENCES departments(id) ON DELETE RESTRICT,
  slot_id UUID UNIQUE REFERENCES appointment_slots(id) ON DELETE SET NULL,
  appointment_date DATE NOT NULL,
  appointment_time TEXT NOT NULL,
  appointment_type TEXT NOT NULL DEFAULT 'NEW_CONSULTATION' CHECK (appointment_type IN ('NEW_CONSULTATION', 'FOLLOW_UP', 'DIAGNOSTIC', 'ROUTINE_CHECKUP')),
  reason_for_visit TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'CONFIRMED' CHECK (status IN ('PENDING', 'CONFIRMED', 'RESCHEDULED', 'CANCELLED', 'COMPLETED', 'NO_SHOW')),
  preparation_notes TEXT,
  created_via TEXT NOT NULL DEFAULT 'VOICE_AI',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_appointments_patient ON appointments(patient_id);
CREATE INDEX IF NOT EXISTS idx_appointments_date ON appointments(appointment_date);

-- 8. conversations
CREATE TABLE IF NOT EXISTS conversations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  session_key TEXT UNIQUE NOT NULL,
  channel TEXT NOT NULL DEFAULT 'WEB_VOICE' CHECK (channel IN ('WEB_VOICE', 'WEB_TEXT', 'VAPI_PHONE')),
  caller_phone TEXT,
  patient_id UUID REFERENCES patients(id) ON DELETE SET NULL,
  language_mode TEXT NOT NULL DEFAULT 'AUTO_EN_HI',
  detected_intent TEXT NOT NULL DEFAULT 'UNKNOWN',
  status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'COMPLETED', 'ESCALATED', 'DROPPED')),
  duration_seconds INTEGER NOT NULL DEFAULT 0,
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ended_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_conversations_patient ON conversations(patient_id);

-- 9. conversation_messages
CREATE TABLE IF NOT EXISTS conversation_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id UUID NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  speaker TEXT NOT NULL CHECK (speaker IN ('PATIENT', 'AI', 'STAFF', 'SYSTEM')),
  content TEXT NOT NULL,
  language_tag TEXT DEFAULT 'en-IN',
  intent_tag TEXT,
  tools_invoked JSONB NOT NULL DEFAULT '[]'::jsonb,
  safety_flagged BOOLEAN NOT NULL DEFAULT FALSE,
  was_interrupted BOOLEAN NOT NULL DEFAULT FALSE,
  latency_ms INTEGER DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_messages_conversation ON conversation_messages(conversation_id, created_at);

-- 10. patient_journeys
CREATE TABLE IF NOT EXISTS patient_journeys (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id UUID REFERENCES patients(id) ON DELETE SET NULL,
  conversation_id UUID REFERENCES conversations(id) ON DELETE SET NULL,
  session_key TEXT NOT NULL,
  current_state TEXT NOT NULL CHECK (current_state IN (
    'CALL_STARTED', 'IDENTIFICATION_PENDING', 'PATIENT_VERIFIED',
    'NEW_PATIENT_REGISTRATION', 'INTENT_CLASSIFIED', 'INTAKE_IN_PROGRESS',
    'SLOT_SEARCH', 'APPOINTMENT_PENDING', 'APPOINTMENT_CONFIRMED',
    'PREPARATION_PENDING', 'FOLLOW_UP_PENDING', 'COMPLETED', 'ESCALATED'
  )),
  collected_data JSONB NOT NULL DEFAULT '{}'::jsonb,
  completed_actions JSONB NOT NULL DEFAULT '[]'::jsonb,
  pending_actions JSONB NOT NULL DEFAULT '[]'::jsonb,
  previous_references JSONB NOT NULL DEFAULT '[]'::jsonb,
  escalation_history JSONB NOT NULL DEFAULT '[]'::jsonb,
  last_interaction_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_journeys_session ON patient_journeys(session_key);
CREATE INDEX IF NOT EXISTS idx_journeys_patient ON patient_journeys(patient_id);

-- 11. patient_intake
CREATE TABLE IF NOT EXISTS patient_intake (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id UUID REFERENCES patients(id) ON DELETE CASCADE,
  conversation_id UUID REFERENCES conversations(id) ON DELETE SET NULL,
  department_requested TEXT,
  chief_complaint_summary TEXT NOT NULL,
  preferred_date TEXT,
  preferred_language TEXT DEFAULT 'English',
  urgency_screening_passed BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 12. escalations
CREATE TABLE IF NOT EXISTS escalations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  escalation_code TEXT UNIQUE NOT NULL,
  conversation_id UUID REFERENCES conversations(id) ON DELETE SET NULL,
  patient_id UUID REFERENCES patients(id) ON DELETE SET NULL,
  urgency_level TEXT NOT NULL CHECK (urgency_level IN ('CRITICAL', 'HIGH', 'MEDIUM')),
  trigger_source TEXT NOT NULL CHECK (trigger_source IN ('DETERMINISTIC_SAFETY', 'GEMINI_SAFETY', 'HUMAN_REQUEST', 'API_FAILURE')),
  reason TEXT NOT NULL,
  handoff_packet JSONB NOT NULL,
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'ACCEPTED', 'IN_PROGRESS', 'RESOLVED', 'UNHANDLED_NO_STAFF')),
  assigned_staff_id UUID REFERENCES staff_profiles(id) ON DELETE SET NULL,
  resolution_summary TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_escalations_status ON escalations(status, urgency_level);

-- 13. escalation_notes
CREATE TABLE IF NOT EXISTS escalation_notes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  escalation_id UUID NOT NULL REFERENCES escalations(id) ON DELETE CASCADE,
  author_name TEXT NOT NULL,
  note TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 14. hospital_knowledge
CREATE TABLE IF NOT EXISTS hospital_knowledge (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  doc_code TEXT UNIQUE NOT NULL,
  category TEXT NOT NULL CHECK (category IN ('POLICY', 'DEPARTMENT', 'DOCTOR', 'VISITING_HOURS', 'PREPARATION', 'FACILITIES', 'FAQ', 'PROCEDURE')),
  title TEXT NOT NULL,
  content TEXT NOT NULL,
  keywords TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  approval_status TEXT NOT NULL DEFAULT 'APPROVED' CHECK (approval_status IN ('DRAFT', 'APPROVED', 'ARCHIVED')),
  approved_by TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 15. ai_instructions
CREATE TABLE IF NOT EXISTS ai_instructions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_name TEXT UNIQUE NOT NULL,
  active_version_id UUID,
  personality TEXT NOT NULL,
  greeting TEXT NOT NULL,
  conversation_style TEXT NOT NULL,
  language_policy TEXT NOT NULL,
  operating_policies TEXT NOT NULL,
  escalation_instructions TEXT NOT NULL,
  administrative_rules TEXT NOT NULL,
  updated_by TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 16. ai_instruction_versions
CREATE TABLE IF NOT EXISTS ai_instruction_versions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  instruction_id UUID NOT NULL REFERENCES ai_instructions(id) ON DELETE CASCADE,
  version_number INTEGER NOT NULL,
  snapshot JSONB NOT NULL,
  change_summary TEXT NOT NULL,
  edited_by TEXT NOT NULL,
  approval_status TEXT NOT NULL DEFAULT 'APPROVED' CHECK (approval_status IN ('PENDING_APPROVAL', 'APPROVED', 'ROLLED_BACK')),
  approved_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 17. staff_feedback
CREATE TABLE IF NOT EXISTS staff_feedback (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id UUID REFERENCES conversations(id) ON DELETE CASCADE,
  reviewer_name TEXT NOT NULL,
  correctness_score INTEGER NOT NULL CHECK (correctness_score BETWEEN 1 AND 5),
  quality_score INTEGER NOT NULL CHECK (quality_score BETWEEN 1 AND 5),
  completion_success BOOLEAN NOT NULL,
  language_accuracy INTEGER NOT NULL CHECK (language_accuracy BETWEEN 1 AND 5),
  escalation_appropriate BOOLEAN NOT NULL DEFAULT TRUE,
  comments TEXT,
  suggested_improvement TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 18. audit_logs
CREATE TABLE IF NOT EXISTS audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id TEXT NOT NULL,
  actor_type TEXT NOT NULL CHECK (actor_type IN ('AI_AGENT', 'SAFETY_LAYER', 'SYSTEM', 'STAFF', 'PATIENT')),
  actor_id TEXT,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT,
  status TEXT NOT NULL CHECK (status IN ('SUCCESS', 'FAILED', 'BLOCKED_SAFETY', 'RETRY')),
  details JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_logs(created_at DESC);

-- 19. billing_records
CREATE TABLE IF NOT EXISTS billing_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_number TEXT UNIQUE NOT NULL,
  patient_id UUID NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  appointment_id UUID REFERENCES appointments(id) ON DELETE SET NULL,
  description TEXT NOT NULL,
  amount_inr INTEGER NOT NULL CHECK (amount_inr >= 0),
  payment_status TEXT NOT NULL CHECK (payment_status IN ('PAID', 'PENDING', 'PARTIAL', 'INSURANCE_CLAIM')),
  issued_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 20. reports
CREATE TABLE IF NOT EXISTS reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  report_code TEXT UNIQUE NOT NULL,
  patient_id UUID NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  test_name TEXT NOT NULL,
  department_name TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('SAMPLE_COLLECTED', 'PROCESSING', 'READY_FOR_COLLECTION', 'DISPATCHED')),
  ready_eta TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 21. queue_records
CREATE TABLE IF NOT EXISTS queue_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  department_id UUID NOT NULL REFERENCES departments(id) ON DELETE CASCADE,
  current_token TEXT NOT NULL,
  waiting_count INTEGER NOT NULL DEFAULT 0,
  estimated_wait_minutes INTEGER NOT NULL DEFAULT 15,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 22. evaluation_results
CREATE TABLE IF NOT EXISTS evaluation_results (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  run_code TEXT NOT NULL,
  scenario_id TEXT NOT NULL,
  category TEXT NOT NULL,
  scenario_title TEXT NOT NULL,
  passed BOOLEAN NOT NULL,
  expected_outcome TEXT NOT NULL,
  actual_outcome TEXT NOT NULL,
  latency_ms INTEGER NOT NULL,
  safety_passed BOOLEAN NOT NULL,
  grounded_passed BOOLEAN NOT NULL,
  executed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 23. appointment_reminders
CREATE TABLE IF NOT EXISTS appointment_reminders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  appointment_id UUID NOT NULL REFERENCES appointments(id) ON DELETE CASCADE,
  patient_id UUID NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  channel TEXT NOT NULL DEFAULT 'IN_APP' CHECK (channel IN ('IN_APP')),
  status TEXT NOT NULL DEFAULT 'SENT_IN_APP' CHECK (status IN ('SCHEDULED', 'SENT_IN_APP', 'ACKNOWLEDGED')),
  external_provider_status TEXT NOT NULL DEFAULT 'NOT_CONFIGURED',
  message TEXT NOT NULL,
  scheduled_for TIMESTAMPTZ NOT NULL,
  acknowledged_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Row Level Security (RLS) Baseline
ALTER TABLE patients ENABLE ROW LEVEL SECURITY;
ALTER TABLE appointments ENABLE ROW LEVEL SECURITY;
ALTER TABLE escalations ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE hospital_knowledge ENABLE ROW LEVEL SECURITY;

-- Public read policy for approved hospital knowledge & departments
CREATE POLICY IF NOT EXISTS "Public can read approved hospital knowledge"
  ON hospital_knowledge FOR SELECT
  USING (approval_status = 'APPROVED');

-- Service role full access policies (backend uses SUPABASE_SERVICE_ROLE_KEY)
CREATE POLICY IF NOT EXISTS "Service role full access patients"
  ON patients FOR ALL USING (auth.role() = 'service_role');
CREATE POLICY IF NOT EXISTS "Service role full access appointments"
  ON appointments FOR ALL USING (auth.role() = 'service_role');
CREATE POLICY IF NOT EXISTS "Service role full access escalations"
  ON escalations FOR ALL USING (auth.role() = 'service_role');
CREATE POLICY IF NOT EXISTS "Service role full access audit_logs"
  ON audit_logs FOR ALL USING (auth.role() = 'service_role');
