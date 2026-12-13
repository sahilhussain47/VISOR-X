import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { serverConfig } from './config';
import { DEFAULT_SAFETY_RULES } from '../src/shared/safety';
import { computeAgeFromDob, normalizePhone } from '../src/shared/journey';
import {
  buildHelplineKnowledgeDoc,
  HOSPITAL_HELPLINE_KB_CODE,
  HOSPITAL_HELPLINE_KB_DOC_ID,
} from '../src/shared/hospital';
import type {
  AIInstructionProfile,
  AIInstructionVersion,
  Appointment,
  AppointmentReminder,
  AppointmentSlot,
  AppointmentType,
  AuditLog,
  BillingRecord,
  ClinicalSafetyRule,
  Conversation,
  ConversationMessage,
  Department,
  Doctor,
  Escalation,
  EvaluationResultRecord,
  HospitalKnowledgeDoc,
  LabReport,
  Patient,
  PatientJourney,
  QueueRecord,
  StaffFeedback,
  StaffProfile,
} from '../src/shared/types';

export interface VisorXStoreData {
  departments: Department[];
  doctors: Doctor[];
  appointment_slots: AppointmentSlot[];
  patients: Patient[];
  appointments: Appointment[];
  appointment_reminders: AppointmentReminder[];
  conversations: Conversation[];
  conversation_messages: ConversationMessage[];
  patient_journeys: PatientJourney[];
  escalations: Escalation[];
  hospital_knowledge: HospitalKnowledgeDoc[];
  ai_instructions: AIInstructionProfile;
  ai_instruction_versions: AIInstructionVersion[];
  staff_feedback: StaffFeedback[];
  audit_logs: AuditLog[];
  billing_records: BillingRecord[];
  reports: LabReport[];
  queue_records: QueueRecord[];
  evaluation_results: EvaluationResultRecord[];
  staff_profiles: StaffProfile[];
  safety_rules: ClinicalSafetyRule[];
  staff_auth_hash: string | null;
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DATA_FILE = path.join(DATA_DIR, 'visorx-store.json');

function getDateOffset(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

function buildSeedData(): VisorXStoreData {
  const today = getDateOffset(0);
  const tomorrow = getDateOffset(1);
  const dayAfter = getDateOffset(2);
  const nowIso = new Date().toISOString();

  const departments: Department[] = [
    {
      id: 'dept-card',
      code: 'CARD',
      name: 'Cardiology',
      floor_location: '2nd Floor, East Wing',
      opd_hours: '09:00 AM - 06:00 PM (Mon-Sat)',
      description:
        'Non-invasive cardiology, ECG, echocardiography, hypertension and preventive heart care.',
      phone_ext: '201',
      is_emergency_capable: true,
    },
    {
      id: 'dept-neur',
      code: 'NEUR',
      name: 'Neurology',
      floor_location: '3rd Floor, East Wing',
      opd_hours: '09:30 AM - 05:30 PM (Mon-Sat)',
      description:
        'Stroke care, migraine clinic, epilepsy management, and nerve conduction diagnostics.',
      phone_ext: '301',
      is_emergency_capable: true,
    },
    {
      id: 'dept-orth',
      code: 'ORTH',
      name: 'Orthopaedics',
      floor_location: '1st Floor, West Wing',
      opd_hours: '09:00 AM - 07:00 PM (Mon-Sat)',
      description:
        'Joint care, sports injuries, fracture management, and physiotherapy coordination.',
      phone_ext: '104',
      is_emergency_capable: false,
    },
    {
      id: 'dept-derm',
      code: 'DERM',
      name: 'Dermatology',
      floor_location: '1st Floor, North Wing',
      opd_hours: '10:00 AM - 06:00 PM (Mon-Sat)',
      description:
        'Clinical dermatology, allergy testing, and outpatient skin procedures.',
      phone_ext: '108',
      is_emergency_capable: false,
    },
    {
      id: 'dept-genm',
      code: 'GENM',
      name: 'General Medicine',
      floor_location: 'Ground Floor, Main Block',
      opd_hours: '08:00 AM - 08:00 PM (Mon-Sun)',
      description:
        'Primary outpatient consultations, fever clinic, diabetes and thyroid follow-up.',
      phone_ext: '101',
      is_emergency_capable: true,
    },
    {
      id: 'dept-paed',
      code: 'PAED',
      name: 'Paediatrics',
      floor_location: '2nd Floor, West Wing',
      opd_hours: '09:00 AM - 06:00 PM (Mon-Sat)',
      description:
        'Child wellness, immunisation schedule, and paediatric outpatient care.',
      phone_ext: '208',
      is_emergency_capable: false,
    },
  ];

  const doctors: Doctor[] = [
    {
      id: 'doc-card-1',
      department_id: 'dept-card',
      department_name: 'Cardiology',
      doctor_code: 'DOC-CARD-01',
      full_name: 'Dr. Rajesh Sharma',
      specialisation: 'Interventional & Preventive Cardiology',
      qualification: 'MD, DM (Cardiology)',
      languages: ['English', 'Hindi'],
      consultation_fee_inr: 1200,
      room_number: 'OPD-204',
      avatar_url: '/src/assets/images/doctor_cardiology_portrait_1796927006366.jpg',
      is_available: true,
      schedule_summary: 'Mon–Sat · 09:30 AM – 06:00 PM',
      unavailable_reason: null,
    },
    {
      id: 'doc-card-2',
      department_id: 'dept-card',
      department_name: 'Cardiology',
      doctor_code: 'DOC-CARD-02',
      full_name: 'Dr. Ananya Deshmukh',
      specialisation: 'Clinical Cardiology & Echocardiography',
      qualification: 'MD, DNB (Cardiology)',
      languages: ['English', 'Hindi', 'Marathi'],
      consultation_fee_inr: 1000,
      room_number: 'OPD-206',
      is_available: true,
      schedule_summary: 'Mon–Sat · 10:00 AM – 06:00 PM',
      unavailable_reason: null,
    },
    {
      id: 'doc-neur-1',
      department_id: 'dept-neur',
      department_name: 'Neurology',
      doctor_code: 'DOC-NEUR-01',
      full_name: 'Dr. Priya Sharma',
      specialisation: 'Neurology & Headache Disorders',
      qualification: 'MD, DM (Neurology)',
      languages: ['English', 'Hindi'],
      consultation_fee_inr: 1100,
      room_number: 'OPD-302',
      avatar_url: '/src/assets/images/doctor_neurology_portrait_1796927007664.jpg',
      is_available: true,
      schedule_summary: 'Mon–Sat · 09:30 AM – 05:30 PM',
      unavailable_reason: null,
    },
    {
      id: 'doc-orth-1',
      department_id: 'dept-orth',
      department_name: 'Orthopaedics',
      doctor_code: 'DOC-ORTH-01',
      full_name: 'Dr. Vikram Nair',
      specialisation: 'Orthopaedic & Joint Care',
      qualification: 'MS (Ortho)',
      languages: ['English', 'Hindi'],
      consultation_fee_inr: 900,
      room_number: 'OPD-112',
      is_available: true,
      schedule_summary: 'Mon–Sat · 09:00 AM – 06:30 PM',
      unavailable_reason: null,
    },
    {
      id: 'doc-derm-1',
      department_id: 'dept-derm',
      department_name: 'Dermatology',
      doctor_code: 'DOC-DERM-01',
      full_name: 'Dr. Kavita Iyer',
      specialisation: 'Clinical Dermatology',
      qualification: 'MD (Dermatology)',
      languages: ['English', 'Hindi'],
      consultation_fee_inr: 800,
      room_number: 'OPD-118',
      is_available: true,
      schedule_summary: 'Mon–Sat · 10:00 AM – 06:00 PM',
      unavailable_reason: null,
    },
    {
      id: 'doc-genm-1',
      department_id: 'dept-genm',
      department_name: 'General Medicine',
      doctor_code: 'DOC-GENM-01',
      full_name: 'Dr. Arvind Kulkarni',
      specialisation: 'Internal Medicine & Diabetology',
      qualification: 'MD (General Medicine)',
      languages: ['English', 'Hindi'],
      consultation_fee_inr: 700,
      room_number: 'OPD-005',
      is_available: true,
      schedule_summary: 'Mon–Sun · 09:00 AM – 06:00 PM',
      unavailable_reason: null,
    },
    {
      id: 'doc-paed-1',
      department_id: 'dept-paed',
      department_name: 'Paediatrics',
      doctor_code: 'DOC-PAED-01',
      full_name: 'Dr. Meera Krishnan',
      specialisation: 'Paediatrics & Immunisation',
      qualification: 'MD (Paediatrics)',
      languages: ['English', 'Hindi'],
      consultation_fee_inr: 750,
      room_number: 'OPD-214',
      is_available: true,
      schedule_summary: 'Mon–Sat · 09:30 AM – 05:30 PM',
      unavailable_reason: null,
    },
  ];

  const slotTimes = [
    ['09:30', '10:00'],
    ['10:00', '10:30'],
    ['11:00', '11:30'],
    ['14:30', '15:00'],
    ['16:00', '16:30'],
    ['17:30', '18:00'],
  ];

  const appointment_slots: AppointmentSlot[] = [];
  for (const doc of doctors) {
    for (const dateStr of [today, tomorrow, dayAfter]) {
      for (const [start, end] of slotTimes) {
        appointment_slots.push({
          id: `slot-${doc.id}-${dateStr}-${start.replace(':', '')}`,
          doctor_id: doc.id,
          slot_date: dateStr,
          start_time: start,
          end_time: end,
          is_booked: false,
        });
      }
    }
  }

  // Mark one tomorrow Cardiology slot booked for Rohan Verma (Demo 2 returning patient)
  const rohanSlotId = `slot-doc-card-1-${tomorrow}-1000`;
  const rohanSlot = appointment_slots.find((s) => s.id === rohanSlotId);
  if (rohanSlot) rohanSlot.is_booked = true;

  // Mark one today General Medicine slot booked for Aarav Mehta
  const aaravSlotId = `slot-doc-genm-1-${today}-1430`;
  const aaravSlot = appointment_slots.find((s) => s.id === aaravSlotId);
  if (aaravSlot) aaravSlot.is_booked = true;

  const patients: Patient[] = [
    {
      id: 'pat-1001',
      patient_uid: 'PAT-1001',
      full_name: 'Rohan Verma',
      phone_number: '9876543210',
      age: 42,
      gender: 'Male',
      preferred_language: 'Hinglish',
      blood_group: 'B+',
      is_verified: true,
      created_at: nowIso,
      updated_at: nowIso,
    },
    {
      id: 'pat-1002',
      patient_uid: 'PAT-1002',
      full_name: 'Sunita Kapoor',
      phone_number: '9811223344',
      age: 56,
      gender: 'Female',
      preferred_language: 'Hindi',
      blood_group: 'O+',
      is_verified: true,
      created_at: nowIso,
      updated_at: nowIso,
    },
    {
      id: 'pat-1003',
      patient_uid: 'PAT-1003',
      full_name: 'Aarav Mehta',
      phone_number: '9820112233',
      age: 29,
      gender: 'Male',
      preferred_language: 'English',
      blood_group: 'A+',
      is_verified: true,
      created_at: nowIso,
      updated_at: nowIso,
    },
  ];

  const appointments: Appointment[] = [
    {
      id: 'appt-1001',
      booking_reference: 'VX-842109',
      patient_id: 'pat-1001',
      patient_name: 'Rohan Verma',
      doctor_id: 'doc-card-1',
      doctor_name: 'Dr. Rajesh Sharma',
      department_id: 'dept-card',
      department_name: 'Cardiology',
      slot_id: rohanSlotId,
      appointment_date: tomorrow,
      appointment_time: '10:00',
      appointment_type: 'ROUTINE_CHECKUP',
      reason_for_visit: 'Routine annual cardiac checkup and BP review',
      status: 'CONFIRMED',
      preparation_notes:
        'Carry previous ECG reports and current medication list; arrive 15 minutes early.',
      created_via: 'PORTAL_SEED',
      created_at: nowIso,
      updated_at: nowIso,
    },
    {
      id: 'appt-1002',
      booking_reference: 'VX-842115',
      patient_id: 'pat-1003',
      patient_name: 'Aarav Mehta',
      doctor_id: 'doc-genm-1',
      doctor_name: 'Dr. Arvind Kulkarni',
      department_id: 'dept-genm',
      department_name: 'General Medicine',
      slot_id: aaravSlotId,
      appointment_date: today,
      appointment_time: '14:30',
      appointment_type: 'FOLLOW_UP',
      reason_for_visit: 'Seasonal viral fever follow-up',
      status: 'CONFIRMED',
      preparation_notes: 'Bring temperature log and CBC lab report.',
      created_via: 'VOICE_AI',
      created_at: nowIso,
      updated_at: nowIso,
    },
  ];

  const appointment_reminders: AppointmentReminder[] = appointments.map((appt, idx) => ({
    id: `rem-${1001 + idx}`,
    appointment_id: appt.id,
    booking_reference: appt.booking_reference,
    patient_id: appt.patient_id,
    patient_name: appt.patient_name,
    doctor_name: appt.doctor_name,
    department_name: appt.department_name,
    appointment_date: appt.appointment_date,
    appointment_time: appt.appointment_time,
    channel: 'IN_APP',
    status: 'SENT_IN_APP',
    external_provider_status: 'NOT_CONFIGURED',
    message: `Upcoming visit (${appt.booking_reference}) with ${appt.doctor_name} (${appt.department_name}) on ${appt.appointment_date} at ${appt.appointment_time}. ${appt.preparation_notes || ''}`.trim(),
    scheduled_for: `${appt.appointment_date}T${appt.appointment_time}:00`,
    acknowledged_at: null,
    created_at: nowIso,
  }));

  const hospital_knowledge: HospitalKnowledgeDoc[] = [
    buildHelplineKnowledgeDoc(nowIso),
    {
      id: 'kb-1',
      doc_code: 'KB-PREP-CARD',
      category: 'PREPARATION',
      title: 'Cardiology Consultation & ECG Preparation',
      content:
        'For Cardiology consultations and routine ECG or 2D Echo at Aarya Multi-Specialty Hospital, carry all previous heart reports and your current medication list, and arrive 15 minutes before your scheduled slot. Fast for 4 hours only if a lipid profile blood test was specifically advised; take normal prescribed blood pressure medicines with water unless instructed otherwise by your doctor.',
      keywords: ['cardiology', 'ecg', 'echo', 'preparation', 'fasting', 'heart'],
      approval_status: 'APPROVED',
      approved_by: 'Dr. Rajesh Sharma',
      version: 1,
      updated_at: nowIso,
    },
    {
      id: 'kb-2',
      doc_code: 'KB-PREP-LAB',
      category: 'PREPARATION',
      title: 'Fasting Blood Test Guidelines',
      content:
        'Fasting lipid profile and fasting blood glucose tests require 8 to 10 hours of overnight fasting. Plain drinking water is allowed. The Ground Floor sample collection counter opens at 07:00 AM Monday through Sunday.',
      keywords: ['blood test', 'fasting', 'lab', 'glucose', 'lipid', 'report'],
      approval_status: 'APPROVED',
      approved_by: 'Medical Superintendent',
      version: 1,
      updated_at: nowIso,
    },
    {
      id: 'kb-3',
      doc_code: 'KB-VISITING',
      category: 'VISITING_HOURS',
      title: 'OPD Timings & Inpatient Visiting Hours',
      content:
        'Outpatient clinics operate 08:00 AM to 08:00 PM Monday to Saturday (General Medicine is also open on Sundays from 09:00 AM to 02:00 PM). Inpatient ward visiting hours are 04:00 PM to 07:00 PM daily with a limit of 2 visitors per patient.',
      keywords: ['visiting', 'hours', 'timing', 'sunday', 'opd', 'schedule'],
      approval_status: 'APPROVED',
      approved_by: 'Hospital Admin',
      version: 1,
      updated_at: nowIso,
    },
    {
      id: 'kb-4',
      doc_code: 'KB-FACILITIES',
      category: 'FACILITIES',
      title: 'Parking, 24x7 Pharmacy & Cashless TPA Desk',
      content:
        'Aarya Multi-Specialty Hospital provides a 24x7 Pharmacy and Emergency Trauma Desk on the Ground Floor near Gate 1. Basement B1/B2 valet parking is available for patients and visitors. The Insurance & Cashless TPA desk operates 09:00 AM to 06:00 PM Monday to Saturday on the Ground Floor.',
      keywords: ['parking', 'pharmacy', 'insurance', 'cashless', 'tpa', 'billing'],
      approval_status: 'APPROVED',
      approved_by: 'Hospital Admin',
      version: 1,
      updated_at: nowIso,
    },
    {
      id: 'kb-5',
      doc_code: 'KB-PREP-NEUR',
      category: 'PREPARATION',
      title: 'Neurology & EEG Consultation Preparation',
      content:
        'For Neurology visits or EEG evaluations, wash hair cleanly the night before without applying oil or hair gel, bring prior MRI/CT films or CDs, and carry a list of current headache or nerve medications.',
      keywords: ['neurology', 'eeg', 'mri', 'headache', 'migraine', 'preparation'],
      approval_status: 'APPROVED',
      approved_by: 'Dr. Priya Sharma',
      version: 1,
      updated_at: nowIso,
    },
  ];

  const baseInstructionSnapshot = {
    profile_name: 'Aarya Front Desk Standard v1',
    personality:
      'Calm, empathetic, efficient, and courteous hospital operations coordinator at Aarya Multi-Specialty Hospital.',
    greeting:
      'Namaste and welcome to Aarya Multi-Specialty Hospital reception. How may I assist you with an appointment, hospital information, or existing visit today?',
    conversation_style:
      'Concise, clear spoken-friendly responses under 3 sentences per turn. Mirror the caller language seamlessly across English, Hindi, or Hinglish code-switching without forcing a language selection.',
    language_policy:
      'Support English (en-IN), Hindi (hi-IN), and natural Hindi-English Hinglish code-switching in the same sentence.',
    operating_policies:
      'Always verify existing patients by Patient UID or registered phone number before sharing appointments, billing, or reports. Never confirm a booking without calling book_appointment and receiving a booking_reference. Ground hospital facility/prep answers strictly in search_hospital_knowledge.',
    escalation_instructions:
      'Never diagnose, prescribe, or provide medical treatment advice. Immediately escalate potential emergencies or explicit requests for human staff via request_human_handoff.',
    administrative_rules:
      'Collect Full Name, 10-digit Phone Number, Age, Department, and Reason for Visit before registering a new patient. Confirm date and slot time clearly before booking.',
    updated_by: 'Chief Medical Coordinator',
    updated_at: nowIso,
  };

  const ai_instructions: AIInstructionProfile = {
    id: 'ai-instr-1',
    active_version_id: 'ver-1',
    ...baseInstructionSnapshot,
  };

  const ai_instruction_versions: AIInstructionVersion[] = [
    {
      id: 'ver-1',
      instruction_id: 'ai-instr-1',
      version_number: 1,
      snapshot: baseInstructionSnapshot,
      change_summary: 'Initial production safety-first bilingual reception instructions',
      edited_by: 'Chief Medical Coordinator',
      approval_status: 'APPROVED',
      approved_by: 'Medical Superintendent',
      created_at: nowIso,
    },
  ];

  const billing_records: BillingRecord[] = [
    {
      id: 'bill-1',
      invoice_number: 'INV-2026-0412',
      patient_id: 'pat-1001',
      appointment_id: 'appt-1001',
      description: 'Cardiology OPD Consultation & Preventive ECG Package',
      amount_inr: 1650,
      payment_status: 'PENDING',
      issued_at: nowIso,
    },
    {
      id: 'bill-2',
      invoice_number: 'INV-2026-0398',
      patient_id: 'pat-1003',
      appointment_id: 'appt-1002',
      description: 'General Medicine Consultation + CBC Panel',
      amount_inr: 1150,
      payment_status: 'PAID',
      issued_at: nowIso,
    },
  ];

  const reports: LabReport[] = [
    {
      id: 'rep-1',
      report_code: 'LAB-8821',
      patient_id: 'pat-1001',
      test_name: 'Fasting Lipid Profile & HbA1c',
      department_name: 'Cardiology Diagnostics',
      status: 'READY_FOR_COLLECTION',
      ready_eta: 'Available now at Ground Floor Dispatch & Portal',
      updated_at: nowIso,
    },
    {
      id: 'rep-2',
      report_code: 'LAB-8840',
      patient_id: 'pat-1002',
      test_name: 'MRI Brain Screening Report',
      department_name: 'Neurology Diagnostics',
      status: 'PROCESSING',
      ready_eta: 'Expected today by 05:30 PM',
      updated_at: nowIso,
    },
  ];

  const queue_records: QueueRecord[] = [
    {
      id: 'q-card',
      department_id: 'dept-card',
      department_name: 'Cardiology',
      current_token: 'CARD-14',
      waiting_count: 4,
      estimated_wait_minutes: 18,
      updated_at: nowIso,
    },
    {
      id: 'q-neur',
      department_id: 'dept-neur',
      department_name: 'Neurology',
      current_token: 'NEUR-08',
      waiting_count: 2,
      estimated_wait_minutes: 12,
      updated_at: nowIso,
    },
    {
      id: 'q-orth',
      department_id: 'dept-orth',
      department_name: 'Orthopaedics',
      current_token: 'ORTH-21',
      waiting_count: 5,
      estimated_wait_minutes: 25,
      updated_at: nowIso,
    },
    {
      id: 'q-genm',
      department_id: 'dept-genm',
      department_name: 'General Medicine',
      current_token: 'GENM-32',
      waiting_count: 6,
      estimated_wait_minutes: 20,
      updated_at: nowIso,
    },
  ];

  const staff_profiles: StaffProfile[] = [
    {
      id: 'staff-1',
      staff_code: 'STF-DESK-01',
      full_name: 'Nurse Kavya Menon',
      department_name: 'Front Desk & Triage',
      designation: 'Senior Reception Coordinator',
      shift_status: 'ONLINE',
    },
    {
      id: 'staff-2',
      staff_code: 'STF-DESK-02',
      full_name: 'Rahul Deshpande',
      department_name: 'Emergency Operations',
      designation: 'Duty Supervisor',
      shift_status: 'ONLINE',
    },
  ];

  const audit_logs: AuditLog[] = [
    {
      id: 'aud-seed-1',
      request_id: 'req-init-001',
      actor_type: 'SYSTEM',
      actor_id: 'visorx-bootstrap',
      action: 'INITIALIZE_HOSPITAL_CATALOG',
      entity_type: 'departments',
      status: 'SUCCESS',
      details: {
        departments: departments.length,
        doctors: doctors.length,
        slots: appointment_slots.length,
        note: 'Demo hospital data initialized for Aarya Multi-Specialty Hospital',
      },
      created_at: nowIso,
    },
  ];

  return {
    departments,
    doctors,
    appointment_slots,
    patients,
    appointments,
    appointment_reminders,
    conversations: [],
    conversation_messages: [],
    patient_journeys: [],
    escalations: [],
    hospital_knowledge,
    ai_instructions,
    ai_instruction_versions,
    staff_feedback: [],
    audit_logs,
    billing_records,
    reports,
    queue_records,
    evaluation_results: [],
    staff_profiles,
    safety_rules: DEFAULT_SAFETY_RULES,
    staff_auth_hash: null,
  };
}

export class VisorXStore {
  private data: VisorXStoreData;
  private supabase: SupabaseClient | null = null;
  private supabaseSchemaReady = false;
  private writeQueue: Promise<void> = Promise.resolve();
  private persistTimer: ReturnType<typeof setTimeout> | null = null;
  private persistPending = false;
  private persistInFlight: Promise<void> = Promise.resolve();
  private readonly inMemoryOnly: boolean;

  constructor(options?: { inMemoryOnly?: boolean }) {
    this.inMemoryOnly = Boolean(options?.inMemoryOnly);
    if (this.inMemoryOnly) {
      this.data = buildSeedData();
      return;
    }

    if (serverConfig.supabaseUrl && serverConfig.supabaseServiceRoleKey) {
      this.supabase = createClient(
        serverConfig.supabaseUrl,
        serverConfig.supabaseServiceRoleKey
      );
      void this.probeSupabaseSchema();
    }

    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }

    if (fs.existsSync(DATA_FILE)) {
      try {
        const raw = fs.readFileSync(DATA_FILE, 'utf-8');
        this.data = JSON.parse(raw) as VisorXStoreData;
        for (const conv of this.data.conversations || []) {
          if ((conv.channel as string) === 'TWILIO_PHONE') {
            conv.channel = 'VAPI_PHONE';
          }
        }
        const enabledById = new Map(
          (this.data.safety_rules || []).map((r) => [r.id, r.enabled])
        );
        this.data.safety_rules = DEFAULT_SAFETY_RULES.map((def) => ({
          ...def,
          enabled: enabledById.has(def.id) ? Boolean(enabledById.get(def.id)) : def.enabled,
        }));
        const nowIso = new Date().toISOString();
        for (const doc of this.data.doctors || []) {
          if (!doc.schedule_summary) {
            doc.schedule_summary = 'Mon–Sat · 09:30 AM – 06:00 PM';
          }
          if (doc.unavailable_reason === undefined) {
            doc.unavailable_reason = null;
          }
        }
        for (const appt of this.data.appointments || []) {
          if (!appt.appointment_type) {
            appt.appointment_type = 'NEW_CONSULTATION';
          }
        }
        if (!Array.isArray(this.data.appointment_reminders)) {
          this.data.appointment_reminders = (this.data.appointments || [])
            .filter((a) => a.status !== 'CANCELLED')
            .map((appt) => ({
              id: `rem-${crypto.randomUUID().slice(0, 8)}`,
              appointment_id: appt.id,
              booking_reference: appt.booking_reference,
              patient_id: appt.patient_id,
              patient_name: appt.patient_name,
              doctor_name: appt.doctor_name,
              department_name: appt.department_name,
              appointment_date: appt.appointment_date,
              appointment_time: appt.appointment_time,
              channel: 'IN_APP' as const,
              status: 'SENT_IN_APP' as const,
              external_provider_status: 'NOT_CONFIGURED' as const,
              message: `Upcoming visit (${appt.booking_reference}) with ${appt.doctor_name} (${appt.department_name}) on ${appt.appointment_date} at ${appt.appointment_time}. ${appt.preparation_notes || ''}`.trim(),
              scheduled_for: `${appt.appointment_date}T${appt.appointment_time}:00`,
              acknowledged_at: null,
              created_at: nowIso,
            }));
        }
        const helplineDoc = buildHelplineKnowledgeDoc(nowIso);
        if (!Array.isArray(this.data.hospital_knowledge)) {
          this.data.hospital_knowledge = [helplineDoc];
        } else {
          const existingHelplineIdx = this.data.hospital_knowledge.findIndex(
            (doc) =>
              doc.id === HOSPITAL_HELPLINE_KB_DOC_ID ||
              doc.doc_code === HOSPITAL_HELPLINE_KB_CODE
          );
          if (existingHelplineIdx >= 0) {
            this.data.hospital_knowledge[existingHelplineIdx] = {
              ...this.data.hospital_knowledge[existingHelplineIdx],
              ...helplineDoc,
              version: Math.max(
                1,
                this.data.hospital_knowledge[existingHelplineIdx].version || 1
              ),
            };
          } else {
            this.data.hospital_knowledge.unshift(helplineDoc);
          }
        }
        this.persistSync();
      } catch {
        this.data = buildSeedData();
        this.persistSync();
      }
    } else {
      this.data = buildSeedData();
      this.persistSync();
    }
  }

  private async probeSupabaseSchema(): Promise<void> {
    if (!this.supabase) return;
    try {
      const { error } = await this.supabase
        .from('patients')
        .select('id', { count: 'exact', head: true });
      this.supabaseSchemaReady = !error;
    } catch {
      this.supabaseSchemaReady = false;
    }
  }

  public isSupabaseConnected(): boolean {
    return this.supabase !== null && this.supabaseSchemaReady;
  }

  public getDatabaseStatusLabel(): string {
    if (!this.supabase) return 'Local Persistent Store';
    return this.supabaseSchemaReady
      ? 'Supabase PostgreSQL (Live Sync)'
      : 'Local Persistent Store (Supabase configured — run /database/schema.sql to enable table sync)';
  }

  public getSnapshot(): VisorXStoreData {
    return this.data;
  }

  private persistSync(): void {
    if (this.inMemoryOnly) return;
    const tmp = `${DATA_FILE}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.data), 'utf-8');
    fs.renameSync(tmp, DATA_FILE);
  }

  private schedulePersist(): void {
    if (this.inMemoryOnly) return;
    this.persistPending = true;
    if (this.persistTimer) return;
    this.persistTimer = setTimeout(() => {
      this.persistTimer = null;
      void this.flushAsync();
    }, 35);
  }

  private flushAsync(): Promise<void> {
    if (!this.persistPending) return this.persistInFlight;
    this.persistPending = false;
    const snapshotJson = JSON.stringify(this.data);
    this.persistInFlight = this.persistInFlight
      .then(async () => {
        const tmp = `${DATA_FILE}.tmp`;
        await fs.promises.writeFile(tmp, snapshotJson, 'utf-8');
        await fs.promises.rename(tmp, DATA_FILE);
      })
      .catch(() => {
        // Fallback to sync write only if async rename encountered a transient issue
        try {
          this.persistSync();
        } catch {
          // ignore
        }
      });
    return this.persistInFlight;
  }

  public async withTransaction<T>(fn: (db: VisorXStoreData) => T | Promise<T>): Promise<T> {
    let result!: T;
    const next = this.writeQueue.then(async () => {
      result = await fn(this.data);
      this.schedulePersist();
    });
    this.writeQueue = next.catch(() => {});
    await next;
    return result;
  }

  private safeSupabaseInsert(table: string, row: Record<string, unknown>): void {
    if (!this.supabase || !this.supabaseSchemaReady) return;
    void Promise.resolve(this.supabase.from(table).insert(row))
      .then(({ error }) => {
        if (error && process.env.NODE_ENV !== 'test') {
          console.warn(`Supabase background sync (${table}): ${error.message}`);
        }
      })
      .catch(() => {
        // Ignore transient network errors during background Supabase sync
      });
  }

  public addAuditLog(entry: Omit<AuditLog, 'id' | 'created_at'>): AuditLog {
    const log: AuditLog = {
      id: `aud-${crypto.randomUUID().slice(0, 8)}`,
      created_at: new Date().toISOString(),
      ...entry,
    };
    this.data.audit_logs.unshift(log);
    if (this.data.audit_logs.length > 500) {
      this.data.audit_logs = this.data.audit_logs.slice(0, 500);
    }
    this.schedulePersist();

    this.safeSupabaseInsert('audit_logs', {
      request_id: log.request_id,
      actor_type: log.actor_type,
      actor_id: log.actor_id,
      action: log.action,
      entity_type: log.entity_type,
      entity_id: log.entity_id,
      status: log.status,
      details: log.details,
    });
    return log;
  }

  public findPatient(query: {
    patient_uid?: string;
    phone_number?: string;
    full_name?: string;
    patient_id?: string;
  }): Patient | undefined {
    const normPhone = query.phone_number ? normalizePhone(query.phone_number) : '';
    return this.data.patients.find((p) => {
      if (query.patient_id && p.id === query.patient_id) return true;
      if (
        query.patient_uid &&
        p.patient_uid.toLowerCase() === query.patient_uid.trim().toLowerCase()
      ) {
        return true;
      }
      if (normPhone && normalizePhone(p.phone_number) === normPhone) {
        if (query.full_name) {
          return (
            p.full_name.toLowerCase().includes(query.full_name.trim().toLowerCase()) ||
            query.full_name.trim().toLowerCase().includes(p.full_name.toLowerCase())
          );
        }
        return true;
      }
      return false;
    });
  }

  public async registerPatient(input: {
    full_name: string;
    phone_number: string;
    age: number | null;
    date_of_birth?: string | null;
    gender?: Patient['gender'];
    preferred_language?: string;
    emergency_contact_phone?: string | null;
    blood_group?: string | null;
  }): Promise<{ patient: Patient; created: boolean }> {
    return this.withTransaction((db) => {
      const normPhone = normalizePhone(input.phone_number);
      const existing = db.patients.find(
        (p) =>
          normalizePhone(p.phone_number) === normPhone &&
          p.full_name.trim().toLowerCase() === input.full_name.trim().toLowerCase()
      );

      let computedAge = input.age;
      if (computedAge === null || computedAge === undefined || !Number.isFinite(computedAge)) {
        computedAge = computeAgeFromDob(input.date_of_birth);
      }

      if (existing) {
        let changed = false;
        if (input.date_of_birth && !existing.date_of_birth) {
          existing.date_of_birth = input.date_of_birth;
          changed = true;
        }
        if (computedAge !== null && computedAge !== undefined && existing.age === null) {
          existing.age = computedAge;
          changed = true;
        }
        if (input.blood_group && !existing.blood_group) {
          existing.blood_group = input.blood_group;
          changed = true;
        }
        if (input.emergency_contact_phone && !existing.emergency_contact_phone) {
          existing.emergency_contact_phone = normalizePhone(input.emergency_contact_phone);
          changed = true;
        }
        if (changed) existing.updated_at = new Date().toISOString();
        return { patient: existing, created: false };
      }

      const maxExistingNum = db.patients.reduce((max, p) => {
        const match = /^PAT-(\d+)$/i.exec(p.patient_uid);
        return match ? Math.max(max, Number(match[1])) : max;
      }, 1000);
      const nextNum = Math.max(1001 + db.patients.length, maxExistingNum + 1);
      const now = new Date().toISOString();
      const patient: Patient = {
        id: `pat-${crypto.randomUUID().slice(0, 8)}`,
        patient_uid: `PAT-${nextNum}`,
        full_name: input.full_name.trim(),
        phone_number: normPhone,
        age: computedAge ?? null,
        date_of_birth: input.date_of_birth || null,
        gender: input.gender ?? 'Prefer not to say',
        preferred_language: input.preferred_language ?? 'English',
        emergency_contact_phone: input.emergency_contact_phone
          ? normalizePhone(input.emergency_contact_phone)
          : null,
        blood_group: input.blood_group?.trim() || null,
        is_verified: true,
        created_at: now,
        updated_at: now,
      };
      db.patients.push(patient);

      this.safeSupabaseInsert('patients', {
        patient_uid: patient.patient_uid,
        full_name: patient.full_name,
        phone_number: patient.phone_number,
        age: patient.age,
        date_of_birth: patient.date_of_birth,
        gender: patient.gender,
        preferred_language: patient.preferred_language,
        emergency_contact_phone: patient.emergency_contact_phone,
        blood_group: patient.blood_group,
        is_verified: true,
      });

      return { patient, created: true };
    });
  }

  public async updateDoctorAvailability(input: {
    doctor_id: string;
    is_available: boolean;
    schedule_summary?: string;
    unavailable_reason?: string | null;
  }): Promise<Doctor> {
    return this.withTransaction((db) => {
      const doc = db.doctors.find((d) => d.id === input.doctor_id);
      if (!doc) throw new Error('Doctor record not found');
      doc.is_available = input.is_available;
      if (input.schedule_summary !== undefined) {
        doc.schedule_summary = input.schedule_summary.trim() || doc.schedule_summary;
      }
      doc.unavailable_reason = input.is_available
        ? null
        : input.unavailable_reason?.trim() || 'Temporarily unavailable / on leave';
      return doc;
    });
  }

  public async bookSlotTransaction(input: {
    patient_id: string;
    slot_id: string;
    reason_for_visit: string;
    appointment_type?: AppointmentType;
    created_via?: string;
  }): Promise<Appointment> {
    return this.withTransaction((db) => {
      const patient = db.patients.find((p) => p.id === input.patient_id);
      if (!patient) throw new Error('Patient record not found');

      const slot = db.appointment_slots.find((s) => s.id === input.slot_id);
      if (!slot) throw new Error('Selected slot does not exist');
      if (slot.is_booked) {
        throw new Error('SLOT_ALREADY_BOOKED: That time slot was just reserved. Please pick another slot.');
      }

      const doctor = db.doctors.find((d) => d.id === slot.doctor_id);
      if (!doctor) throw new Error('Doctor record not found');
      if (!doctor.is_available) {
        throw new Error(
          `DOCTOR_UNAVAILABLE: ${doctor.full_name} is currently unavailable (${doctor.unavailable_reason || 'schedule paused'}). Please choose another available doctor.`
        );
      }
      const dept = db.departments.find((dp) => dp.id === doctor.department_id);

      // Prevent duplicate active booking for same patient + doctor + date + time
      const dup = db.appointments.find(
        (a) =>
          a.patient_id === patient.id &&
          a.doctor_id === doctor.id &&
          a.appointment_date === slot.slot_date &&
          a.appointment_time === slot.start_time &&
          a.status !== 'CANCELLED'
      );
      if (dup) {
        return dup;
      }

      slot.is_booked = true;
      const now = new Date().toISOString();
      const refCode = `VX-${Math.floor(100000 + Math.random() * 900000)}`;

      const prepDoc = db.hospital_knowledge.find(
        (k) =>
          k.approval_status === 'APPROVED' &&
          k.category === 'PREPARATION' &&
          k.keywords.some((kw) =>
            (dept?.name ?? '').toLowerCase().includes(kw.toLowerCase())
          )
      );

      const appt: Appointment = {
        id: `appt-${crypto.randomUUID().slice(0, 8)}`,
        booking_reference: refCode,
        patient_id: patient.id,
        patient_name: patient.full_name,
        doctor_id: doctor.id,
        doctor_name: doctor.full_name,
        department_id: doctor.department_id,
        department_name: dept?.name ?? doctor.department_name,
        slot_id: slot.id,
        appointment_date: slot.slot_date,
        appointment_time: slot.start_time,
        appointment_type: input.appointment_type ?? 'NEW_CONSULTATION',
        reason_for_visit: input.reason_for_visit || 'OPD Consultation',
        status: 'CONFIRMED',
        preparation_notes:
          prepDoc?.content ??
          'Please arrive 15 minutes early with valid ID and prior medical reports.',
        created_via: input.created_via ?? 'VOICE_AI',
        created_at: now,
        updated_at: now,
      };
      db.appointments.unshift(appt);

      const reminder: AppointmentReminder = {
        id: `rem-${crypto.randomUUID().slice(0, 8)}`,
        appointment_id: appt.id,
        booking_reference: appt.booking_reference,
        patient_id: patient.id,
        patient_name: patient.full_name,
        doctor_name: appt.doctor_name,
        department_name: appt.department_name,
        appointment_date: appt.appointment_date,
        appointment_time: appt.appointment_time,
        channel: 'IN_APP',
        status: 'SENT_IN_APP',
        external_provider_status: 'NOT_CONFIGURED',
        message: `Appointment ${appt.booking_reference} confirmed with ${appt.doctor_name} (${appt.department_name}) on ${appt.appointment_date} at ${appt.appointment_time}. ${appt.preparation_notes || ''}`.trim(),
        scheduled_for: `${appt.appointment_date}T${appt.appointment_time}:00`,
        acknowledged_at: null,
        created_at: now,
      };
      db.appointment_reminders.unshift(reminder);

      return appt;
    });
  }

  public async rescheduleAppointmentTransaction(input: {
    appointment_id: string;
    new_slot_id: string;
  }): Promise<Appointment> {
    return this.withTransaction((db) => {
      const appt = db.appointments.find(
        (a) =>
          a.id === input.appointment_id ||
          a.booking_reference.toLowerCase() === input.appointment_id.toLowerCase()
      );
      if (!appt) throw new Error('Appointment not found');
      if (appt.status === 'CANCELLED') {
        throw new Error('Cannot reschedule a cancelled appointment');
      }

      const newSlot = db.appointment_slots.find((s) => s.id === input.new_slot_id);
      if (!newSlot) throw new Error('Target slot not found');
      if (newSlot.is_booked) {
        throw new Error('SLOT_ALREADY_BOOKED: Selected new slot is no longer available');
      }

      const newDoc = db.doctors.find((d) => d.id === newSlot.doctor_id);
      if (!newDoc) throw new Error('Target doctor not found');
      if (!newDoc.is_available) {
        throw new Error(
          `DOCTOR_UNAVAILABLE: ${newDoc.full_name} is currently unavailable (${newDoc.unavailable_reason || 'schedule paused'}). Please choose another slot.`
        );
      }
      const newDept = db.departments.find((dp) => dp.id === newDoc.department_id);

      // Release old slot atomically
      if (appt.slot_id) {
        const oldSlot = db.appointment_slots.find((s) => s.id === appt.slot_id);
        if (oldSlot) oldSlot.is_booked = false;
      }

      newSlot.is_booked = true;
      const now = new Date().toISOString();

      appt.slot_id = newSlot.id;
      appt.doctor_id = newSlot.doctor_id;
      appt.doctor_name = newDoc.full_name;
      appt.department_id = newDoc.department_id;
      appt.department_name = newDept?.name ?? appt.department_name;
      appt.appointment_date = newSlot.slot_date;
      appt.appointment_time = newSlot.start_time;
      appt.status = 'RESCHEDULED';
      appt.updated_at = now;

      const existingReminder = db.appointment_reminders.find(
        (r) => r.appointment_id === appt.id
      );
      const updatedMessage = `Rescheduled appointment ${appt.booking_reference} with ${appt.doctor_name} (${appt.department_name}) is now on ${appt.appointment_date} at ${appt.appointment_time}.`.trim();
      if (existingReminder) {
        existingReminder.doctor_name = appt.doctor_name;
        existingReminder.department_name = appt.department_name;
        existingReminder.appointment_date = appt.appointment_date;
        existingReminder.appointment_time = appt.appointment_time;
        existingReminder.scheduled_for = `${appt.appointment_date}T${appt.appointment_time}:00`;
        existingReminder.status = 'SENT_IN_APP';
        existingReminder.acknowledged_at = null;
        existingReminder.message = updatedMessage;
      } else {
        db.appointment_reminders.unshift({
          id: `rem-${crypto.randomUUID().slice(0, 8)}`,
          appointment_id: appt.id,
          booking_reference: appt.booking_reference,
          patient_id: appt.patient_id,
          patient_name: appt.patient_name,
          doctor_name: appt.doctor_name,
          department_name: appt.department_name,
          appointment_date: appt.appointment_date,
          appointment_time: appt.appointment_time,
          channel: 'IN_APP',
          status: 'SENT_IN_APP',
          external_provider_status: 'NOT_CONFIGURED',
          message: updatedMessage,
          scheduled_for: `${appt.appointment_date}T${appt.appointment_time}:00`,
          acknowledged_at: null,
          created_at: now,
        });
      }

      return appt;
    });
  }

  public async cancelAppointmentTransaction(appointmentId: string): Promise<Appointment> {
    return this.withTransaction((db) => {
      const appt = db.appointments.find(
        (a) =>
          a.id === appointmentId ||
          a.booking_reference.toLowerCase() === appointmentId.toLowerCase()
      );
      if (!appt) throw new Error('Appointment not found');
      if (appt.slot_id) {
        const slot = db.appointment_slots.find((s) => s.id === appt.slot_id);
        if (slot) slot.is_booked = false;
      }
      appt.status = 'CANCELLED';
      appt.updated_at = new Date().toISOString();
      db.appointment_reminders = db.appointment_reminders.filter(
        (r) => r.appointment_id !== appt.id
      );
      return appt;
    });
  }

  public async createInAppReminder(input: {
    appointment_id: string;
    message?: string;
  }): Promise<AppointmentReminder> {
    return this.withTransaction((db) => {
      const appt = db.appointments.find(
        (a) =>
          a.id === input.appointment_id ||
          a.booking_reference.toLowerCase() === input.appointment_id.toLowerCase()
      );
      if (!appt) throw new Error('Appointment not found');
      if (appt.status === 'CANCELLED') {
        throw new Error('Cannot issue a reminder for a cancelled appointment.');
      }
      const now = new Date().toISOString();
      const reminder: AppointmentReminder = {
        id: `rem-${crypto.randomUUID().slice(0, 8)}`,
        appointment_id: appt.id,
        booking_reference: appt.booking_reference,
        patient_id: appt.patient_id,
        patient_name: appt.patient_name,
        doctor_name: appt.doctor_name,
        department_name: appt.department_name,
        appointment_date: appt.appointment_date,
        appointment_time: appt.appointment_time,
        channel: 'IN_APP',
        status: 'SENT_IN_APP',
        external_provider_status: 'NOT_CONFIGURED',
        message:
          input.message?.trim() ||
          `Reminder: Please arrive 15 minutes before your ${appt.appointment_time} consultation on ${appt.appointment_date} with ${appt.doctor_name} (${appt.booking_reference}).`,
        scheduled_for: `${appt.appointment_date}T${appt.appointment_time}:00`,
        acknowledged_at: null,
        created_at: now,
      };
      db.appointment_reminders.unshift(reminder);
      return reminder;
    });
  }

  public async acknowledgeReminder(
    reminderId: string,
    restrictPatientId?: string
  ): Promise<AppointmentReminder> {
    return this.withTransaction((db) => {
      const reminder = db.appointment_reminders.find((r) => r.id === reminderId);
      if (!reminder) throw new Error('Reminder not found');
      if (restrictPatientId && reminder.patient_id !== restrictPatientId) {
        throw new Error('Forbidden: Cannot acknowledge another patient reminder.');
      }
      reminder.status = 'ACKNOWLEDGED';
      reminder.acknowledged_at = new Date().toISOString();
      return reminder;
    });
  }

  public hasOnlineStaff(): boolean {
    return this.data.staff_profiles.some((s) => s.shift_status === 'ONLINE');
  }

  public getOrCreateJourney(sessionKey: string, conversationId?: string): PatientJourney {
    let journey = this.data.patient_journeys.find((j) => j.session_key === sessionKey);
    if (!journey) {
      const now = new Date().toISOString();
      journey = {
        id: `jrn-${crypto.randomUUID().slice(0, 8)}`,
        session_key: sessionKey,
        conversation_id: conversationId ?? null,
        patient_id: null,
        current_state: 'CALL_STARTED',
        collected_data: {},
        completed_actions: [],
        pending_actions: ['Identify caller or register new patient'],
        previous_references: [],
        escalation_history: [],
        last_interaction_at: now,
        created_at: now,
      };
      this.data.patient_journeys.unshift(journey);
      this.schedulePersist();
    }
    return journey;
  }

  public getOrCreateConversation(
    sessionKey: string,
    channel: Conversation['channel'] = 'WEB_VOICE'
  ): Conversation {
    let conv = this.data.conversations.find((c) => c.session_key === sessionKey);
    if (!conv) {
      conv = {
        id: `conv-${crypto.randomUUID().slice(0, 8)}`,
        session_key: sessionKey,
        channel,
        language_mode: 'AUTO_EN_HI',
        detected_intent: 'UNKNOWN',
        status: 'ACTIVE',
        duration_seconds: 0,
        started_at: new Date().toISOString(),
      };
      this.data.conversations.unshift(conv);
      this.schedulePersist();
    }
    return conv;
  }
}

export const store = new VisorXStore();
