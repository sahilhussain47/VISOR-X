import express from 'express';
import http from 'node:http';
import path from 'node:path';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { WebSocketServer, WebSocket } from 'ws';
import { createServer as createViteServer } from 'vite';
import { GoogleGenAI } from '@google/genai';
import { getIntegrationHealth, serverConfig } from './server/config';
import { store } from './server/store';
import { processPatientUtterance } from './server/geminiAgent';
import {
  isGeminiTtsCooldownActive,
  streamReceptionistSpeech,
  synthesizeReceptionistSpeech,
  transcribePatientAudio,
} from './server/voiceService';
import { runAutomatedEvaluations } from './server/evaluationRunner';
import {
  handleVapiWebhookEvent,
  initiateVapiOutboundCall,
  resolvePublicBaseUrl,
  verifyVapiWebhookSecret,
} from './server/vapiService';
import {
  extractLatestUserUtteranceFromChatMessages,
  formatOpenAiChatCompletionResponse,
  formatOpenAiSseChunks,
} from './src/shared/vapi';
import {
  claimStaffPasscode,
  getAuthBootstrapStatus,
  getOptionalStaffClaims,
  getVerifiedPatientFromHeader,
  loginStaff,
  requireStaffAuth,
  signPatientToken,
  verifyStaffToken,
  type StaffSessionClaims,
} from './server/auth';
import {
  isValidIndianPhone,
  normalizePhone,
  summarizeEvaluationResults,
} from './src/shared/journey';
import type {
  AIInstructionVersion,
  AppointmentType,
  ClinicalSafetyRule,
  HospitalKnowledgeDoc,
  StaffFeedback,
} from './src/shared/types';

async function startServer() {
  const app = express();
  const httpServer = http.createServer(app);
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '12mb' }));
  app.use(express.urlencoded({ extended: true }));

  // WebSocket server for real-time Staff Operations Dashboard & Escalation Centre
  const wss = new WebSocketServer({ server: httpServer, path: '/ws/live' });
  const broadcast = (event: { type: string; payload: unknown }) => {
    const serialized = JSON.stringify({
      ...event,
      timestamp: new Date().toISOString(),
    });
    for (const client of wss.clients) {
      if (client.readyState === WebSocket.OPEN) {
        client.send(serialized);
      }
    }
  };

  wss.on('connection', (ws) => {
    ws.send(
      JSON.stringify({
        type: 'connected',
        payload: { message: 'VISOR-X Live Operations Feed Connected' },
        timestamp: new Date().toISOString(),
      })
    );
  });

  // =========================================================================
  // HEALTH & SYSTEM SETTINGS
  // =========================================================================
  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'VISOR-X Preview Adapter',
      database: store.getDatabaseStatusLabel(),
      integrations: {
        ...getIntegrationHealth(),
        geminiTtsQuotaCooldown: isGeminiTtsCooldownActive(),
      },
      timestamp: new Date().toISOString(),
    });
  });

  // =========================================================================
  // STAFF AUTHENTICATION
  // =========================================================================
  app.get('/api/auth/status', (req, res) => {
    const authHeader = req.headers.authorization;
    const token = authHeader?.startsWith('Bearer ')
      ? authHeader.slice('Bearer '.length).trim()
      : '';
    const claims = token ? verifyStaffToken(token) : null;
    res.json({
      ...getAuthBootstrapStatus(),
      authenticated: Boolean(claims),
      staff: claims ? { staffName: claims.staffName, role: claims.role } : null,
    });
  });

  app.post('/api/auth/claim', async (req, res) => {
    try {
      const { passcode, staffName } = req.body as {
        passcode?: string;
        staffName?: string;
      };
      const session = await claimStaffPasscode(
        String(passcode || ''),
        String(staffName || 'Duty Supervisor')
      );
      store.addAuditLog({
        request_id: `req-${crypto.randomUUID().slice(0, 8)}`,
        actor_type: 'STAFF',
        actor_id: session.staffName,
        action: 'STAFF_FIRST_RUN_CLAIM',
        entity_type: 'staff_auth',
        status: 'SUCCESS',
        details: { staffName: session.staffName },
      });
      res.status(201).json(session);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Unable to claim staff passcode',
      });
    }
  });

  app.post('/api/auth/login', (req, res) => {
    const { passcode, staffName } = req.body as {
      passcode?: string;
      staffName?: string;
    };
    const session = loginStaff(String(passcode || ''), staffName);
    if (!session) {
      res.status(401).json({ error: 'Invalid staff passcode.' });
      return;
    }
    store.addAuditLog({
      request_id: `req-${crypto.randomUUID().slice(0, 8)}`,
      actor_type: 'STAFF',
      actor_id: session.staffName,
      action: 'STAFF_LOGIN',
      entity_type: 'staff_auth',
      status: 'SUCCESS',
      details: { staffName: session.staffName },
    });
    res.json(session);
  });

  // =========================================================================
  // DASHBOARD SUMMARY & REAL-TIME METRICS (REAL DB QUERIES)
  // =========================================================================
  app.get('/api/dashboard/summary', (req, res) => {
    const staffClaims = getOptionalStaffClaims(req);
    const db = store.getSnapshot();
    const activeCalls = db.conversations.filter((c) => c.status === 'ACTIVE').length;
    const completedCalls = db.conversations.filter((c) => c.status === 'COMPLETED').length;
    const droppedCalls = db.conversations.filter((c) => c.status === 'DROPPED').length;
    const bookedCount = db.appointments.filter((a) => a.status === 'CONFIRMED').length;
    const rescheduledCount = db.appointments.filter((a) => a.status === 'RESCHEDULED').length;
    const openEscalations = db.escalations.filter(
      (e) =>
        e.status === 'PENDING' ||
        e.status === 'ACCEPTED' ||
        e.status === 'IN_PROGRESS' ||
        e.status === 'UNHANDLED_NO_STAFF'
    );
    const pendingEscalations = openEscalations.length;
    const resolvedEscalations = db.escalations.filter((e) => e.status === 'RESOLVED').length;

    const intentCounts: Record<string, number> = {};
    for (const c of db.conversations) {
      intentCounts[c.detected_intent] = (intentCounts[c.detected_intent] || 0) + 1;
    }

    const aiMessages = db.conversation_messages.filter((m) => m.speaker === 'AI' && m.latency_ms > 0);
    const avgLatencyMs = aiMessages.length
      ? Math.round(aiMessages.reduce((acc, m) => acc + m.latency_ms, 0) / aiMessages.length)
      : 0;

    res.json({
      metrics: {
        totalCalls: db.conversations.length,
        activeCalls,
        completedCalls,
        missedCalls: droppedCalls,
        totalPatients: db.patients.length,
        appointmentsBooked: bookedCount,
        appointmentsRescheduled: rescheduledCount,
        pendingEscalations,
        resolvedEscalations,
        averageLatencyMs: avgLatencyMs,
        pendingReminders: db.appointment_reminders.filter((r) => r.status !== 'ACKNOWLEDGED').length,
      },
      urgentEscalations: openEscalations.slice(0, 5).map((e) => ({
        id: e.id,
        escalation_code: e.escalation_code,
        urgency_level: e.urgency_level,
        status: e.status,
        reason: e.reason,
        created_at: e.created_at,
        caller_label: staffClaims
          ? String(e.handoff_packet?.caller_details?.name || 'Patient Caller')
          : 'Staff Sign-In Required for Caller Details',
      })),
      intentDistribution: Object.entries(intentCounts).map(([intent, count]) => ({
        intent,
        count,
      })),
      liveConversations: db.conversations.slice(0, 12).map((c) => {
        const journey = db.patient_journeys.find((j) => j.session_key === c.session_key);
        const lastAi = [...db.conversation_messages]
          .reverse()
          .find((m) => m.conversation_id === c.id && m.speaker === 'AI');
        return {
          ...c,
          patient_name: staffClaims ? c.patient_name : undefined,
          caller_phone: staffClaims ? c.caller_phone : undefined,
          journey_state: journey?.current_state ?? 'CALL_STARTED',
          collected_data: staffClaims ? journey?.collected_data ?? {} : {},
          last_tools: staffClaims ? lastAi?.tools_invoked ?? [] : [],
        };
      }),
      staffProfiles: db.staff_profiles,
      queueRecords: db.queue_records,
    });
  });

  // =========================================================================
  // DEPARTMENTS, DOCTORS, QUEUES, BILLING, REPORTS
  // =========================================================================
  app.get('/api/departments', (_req, res) => {
    res.json({ departments: store.getSnapshot().departments });
  });

  app.get('/api/doctors', (req, res) => {
    const dept = String(req.query.department || '').toLowerCase();
    const doctors = store
      .getSnapshot()
      .doctors.filter(
        (d) =>
          !dept ||
          d.department_id === dept ||
          (d.department_name || '').toLowerCase().includes(dept)
      );
    res.json({ doctors });
  });

  app.get('/api/doctors/:id', (req, res) => {
    const doc = store.getSnapshot().doctors.find((d) => d.id === req.params.id);
    if (!doc) {
      res.status(404).json({ error: 'Doctor not found' });
      return;
    }
    res.json({ doctor: doc });
  });

  app.put('/api/doctors/:id/availability', requireStaffAuth, async (req, res) => {
    try {
      const staffUser = (req as express.Request & { staffUser?: StaffSessionClaims }).staffUser;
      const { is_available, schedule_summary, unavailable_reason } = req.body as {
        is_available?: boolean;
        schedule_summary?: string;
        unavailable_reason?: string | null;
      };
      if (typeof is_available !== 'boolean') {
        res.status(400).json({ error: 'Boolean is_available is required.' });
        return;
      }
      const updated = await store.updateDoctorAvailability({
        doctor_id: req.params.id,
        is_available,
        schedule_summary,
        unavailable_reason,
      });
      store.addAuditLog({
        request_id: `req-${crypto.randomUUID().slice(0, 8)}`,
        actor_type: 'STAFF',
        actor_id: staffUser?.staffName,
        action: 'UPDATE_DOCTOR_AVAILABILITY',
        entity_type: 'doctors',
        entity_id: updated.id,
        status: 'SUCCESS',
        details: {
          doctor_name: updated.full_name,
          is_available: updated.is_available,
          unavailable_reason: updated.unavailable_reason,
        },
      });
      broadcast({ type: 'dashboard_refresh', payload: { reason: 'doctor_availability_updated' } });
      res.json({ doctor: updated });
    } catch (err) {
      res.status(404).json({
        error: err instanceof Error ? err.message : 'Unable to update doctor availability',
      });
    }
  });

  app.get('/api/queue/:department_id', (req, res) => {
    const param = req.params.department_id.toLowerCase();
    const records = store.getSnapshot().queue_records;
    if (param === 'all') {
      res.json({ queues: records });
      return;
    }
    const found = records.filter(
      (q) =>
        q.department_id.toLowerCase() === param ||
        q.department_name.toLowerCase().includes(param)
    );
    res.json({ queues: found });
  });

  app.get('/api/billing/:patient_id', (req, res) => {
    const staffClaims = getOptionalStaffClaims(req);
    const verifiedPatient = getVerifiedPatientFromHeader(req);
    const pid = req.params.patient_id;
    const patient = store.findPatient({ patient_id: pid, patient_uid: pid });
    if (!patient) {
      res.status(404).json({ error: 'Patient not found' });
      return;
    }
    if (!staffClaims && (!verifiedPatient || verifiedPatient.patientId !== patient.id)) {
      res.status(403).json({ error: 'Staff sign-in or patient identity verification required.' });
      return;
    }
    const records = store
      .getSnapshot()
      .billing_records.filter((b) => b.patient_id === patient.id);
    res.json({ patient_uid: patient.patient_uid, billing_records: records });
  });

  app.get('/api/reports/:patient_id', (req, res) => {
    const staffClaims = getOptionalStaffClaims(req);
    const verifiedPatient = getVerifiedPatientFromHeader(req);
    const pid = req.params.patient_id;
    const patient = store.findPatient({ patient_id: pid, patient_uid: pid });
    if (!patient) {
      res.status(404).json({ error: 'Patient not found' });
      return;
    }
    if (!staffClaims && (!verifiedPatient || verifiedPatient.patientId !== patient.id)) {
      res.status(403).json({ error: 'Staff sign-in or patient identity verification required.' });
      return;
    }
    const reports = store
      .getSnapshot()
      .reports.filter((r) => r.patient_id === patient.id);
    res.json({ patient_uid: patient.patient_uid, reports });
  });

  // =========================================================================
  // PATIENTS CRUD & VERIFIED SELF-LOOKUP
  // =========================================================================
  app.post('/api/patients/verify', (req, res) => {
    const { patient_uid, phone_number } = req.body as {
      patient_uid?: string;
      phone_number?: string;
    };
    const cleanUid = String(patient_uid || '').trim().toLowerCase();
    const cleanPhone = phone_number ? normalizePhone(phone_number) : '';
    if (!cleanUid || !isValidIndianPhone(cleanPhone)) {
      res.status(400).json({
        error: 'Provide both your Patient ID (e.g. PAT-1001) and registered 10-digit phone number.',
      });
      return;
    }

    const db = store.getSnapshot();
    const patient = db.patients.find(
      (p) =>
        p.patient_uid.toLowerCase() === cleanUid &&
        normalizePhone(p.phone_number) === cleanPhone
    );
    if (!patient) {
      res.status(401).json({
        error: 'Verification failed. Patient ID and registered phone number did not match.',
      });
      return;
    }

    const patientToken = signPatientToken(patient.id, patient.patient_uid);
    const appointments = db.appointments.filter((a) => a.patient_id === patient.id);
    const billing_records = db.billing_records.filter((b) => b.patient_id === patient.id);
    const reports = db.reports.filter((r) => r.patient_id === patient.id);
    const reminders = db.appointment_reminders.filter((r) => r.patient_id === patient.id);

    store.addAuditLog({
      request_id: `req-${crypto.randomUUID().slice(0, 8)}`,
      actor_type: 'PATIENT',
      actor_id: patient.patient_uid,
      action: 'PATIENT_SELF_VERIFY_HISTORY',
      entity_type: 'patients',
      entity_id: patient.id,
      status: 'SUCCESS',
      details: { patient_uid: patient.patient_uid },
    });

    res.json({
      patientToken,
      patient,
      appointments,
      billing_records,
      reports,
      reminders,
    });
  });

  app.get('/api/patients', requireStaffAuth, (req, res) => {
    const q = String(req.query.q || '').toLowerCase().trim();
    const db = store.getSnapshot();
    const patients = db.patients.filter(
      (p) =>
        !q ||
        p.full_name.toLowerCase().includes(q) ||
        p.patient_uid.toLowerCase().includes(q) ||
        p.phone_number.includes(q)
    );
    res.json({ patients });
  });

  app.get('/api/patients/:id', (req, res) => {
    const staffClaims = getOptionalStaffClaims(req);
    const verifiedPatient = getVerifiedPatientFromHeader(req);
    const patient = store.findPatient({
      patient_id: req.params.id,
      patient_uid: req.params.id,
    });
    if (!patient) {
      res.status(404).json({ error: 'Patient not found' });
      return;
    }
    if (!staffClaims && (!verifiedPatient || verifiedPatient.patientId !== patient.id)) {
      res.status(403).json({ error: 'Staff sign-in or patient identity verification required.' });
      return;
    }
    const db = store.getSnapshot();
    const appointments = db.appointments.filter((a) => a.patient_id === patient.id);
    const journeys = db.patient_journeys.filter((j) => j.patient_id === patient.id);
    const reminders = db.appointment_reminders.filter((r) => r.patient_id === patient.id);
    res.json({ patient, appointments, journeys, reminders });
  });

  app.post('/api/patients', async (req, res) => {
    try {
      const staffClaims = getOptionalStaffClaims(req);
      const {
        full_name,
        phone_number,
        age,
        date_of_birth,
        gender,
        preferred_language,
        emergency_contact_phone,
        blood_group,
      } = req.body as {
        full_name?: string;
        phone_number?: string;
        age?: number | null;
        date_of_birth?: string | null;
        gender?: 'Male' | 'Female' | 'Other' | 'Prefer not to say';
        preferred_language?: string;
        emergency_contact_phone?: string | null;
        blood_group?: string | null;
      };

      if (!full_name?.trim()) {
        res.status(400).json({ error: 'Full name is required.' });
        return;
      }
      if (!phone_number || !isValidIndianPhone(phone_number)) {
        res.status(400).json({ error: 'Valid 10-digit Indian phone number is required.' });
        return;
      }
      const parsedAge = age !== undefined && age !== null && String(age) !== '' ? Number(age) : null;
      const cleanDob = date_of_birth?.trim() || null;
      if (cleanDob && !/^\d{4}-\d{2}-\d{2}$/.test(cleanDob)) {
        res.status(400).json({ error: 'Date of birth must use YYYY-MM-DD format.' });
        return;
      }
      if ((parsedAge === null || !Number.isFinite(parsedAge) || parsedAge <= 0) && !cleanDob) {
        res.status(400).json({ error: 'Provide either patient age or date of birth.' });
        return;
      }
      if (emergency_contact_phone?.trim() && !isValidIndianPhone(emergency_contact_phone)) {
        res.status(400).json({ error: 'Emergency contact phone must be a valid 10-digit number.' });
        return;
      }

      const { patient, created } = await store.registerPatient({
        full_name: full_name.trim(),
        phone_number: normalizePhone(phone_number),
        age: parsedAge,
        date_of_birth: cleanDob,
        gender,
        preferred_language,
        emergency_contact_phone: emergency_contact_phone?.trim() || null,
        blood_group: blood_group?.trim() || null,
      });

      const patientToken = signPatientToken(patient.id, patient.patient_uid);

      store.addAuditLog({
        request_id: `req-${crypto.randomUUID().slice(0, 8)}`,
        actor_type: staffClaims ? 'STAFF' : 'PATIENT',
        actor_id: staffClaims?.staffName || patient.patient_uid,
        action: created ? 'CREATE_PATIENT' : 'DEDUPLICATE_PATIENT',
        entity_type: 'patients',
        entity_id: patient.id,
        status: 'SUCCESS',
        details: { patient_uid: patient.patient_uid },
      });

      broadcast({ type: 'dashboard_refresh', payload: { reason: 'patient_created' } });
      res.status(created ? 201 : 200).json({ patient, created, patientToken });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to register patient',
      });
    }
  });

  app.put('/api/patients/:id', requireStaffAuth, async (req, res) => {
    try {
      const staffUser = (req as express.Request & { staffUser?: StaffSessionClaims }).staffUser;
      const body = req.body as Partial<ReturnType<typeof store.getSnapshot>['patients'][number]>;
      if (body.phone_number && !isValidIndianPhone(body.phone_number)) {
        res.status(400).json({ error: 'Valid 10-digit Indian phone number is required.' });
        return;
      }
      if (body.emergency_contact_phone && !isValidIndianPhone(body.emergency_contact_phone)) {
        res.status(400).json({ error: 'Emergency contact must be a valid 10-digit number.' });
        return;
      }

      const updated = await store.withTransaction((db) => {
        const p = db.patients.find((x) => x.id === req.params.id);
        if (!p) return null;
        if (body.full_name?.trim()) p.full_name = body.full_name.trim();
        if (body.phone_number) p.phone_number = normalizePhone(body.phone_number);
        if (typeof body.age === 'number' && Number.isFinite(body.age)) p.age = body.age;
        if (body.date_of_birth !== undefined) p.date_of_birth = body.date_of_birth || null;
        if (body.gender) p.gender = body.gender;
        if (body.preferred_language) p.preferred_language = body.preferred_language;
        if (body.blood_group !== undefined) p.blood_group = body.blood_group?.trim() || null;
        if (body.emergency_contact_phone !== undefined) {
          p.emergency_contact_phone = body.emergency_contact_phone
            ? normalizePhone(body.emergency_contact_phone)
            : null;
        }
        p.updated_at = new Date().toISOString();
        return p;
      });
      if (!updated) {
        res.status(404).json({ error: 'Patient not found' });
        return;
      }
      store.addAuditLog({
        request_id: `req-${crypto.randomUUID().slice(0, 8)}`,
        actor_type: 'STAFF',
        actor_id: staffUser?.staffName,
        action: 'UPDATE_PATIENT',
        entity_type: 'patients',
        entity_id: updated.id,
        status: 'SUCCESS',
        details: { patient_uid: updated.patient_uid },
      });
      res.json({ patient: updated });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to update patient',
      });
    }
  });

  // =========================================================================
  // APPOINTMENTS, SLOTS & REMINDERS
  // =========================================================================
  app.get('/api/appointments/available-slots', (req, res) => {
    const dept = String(req.query.department || '').toLowerCase();
    const docId = String(req.query.doctor_id || '');
    const date = String(req.query.date || '');
    const db = store.getSnapshot();

    const slots = db.appointment_slots
      .filter((s) => {
        if (s.is_booked) return false;
        const doc = db.doctors.find((d) => d.id === s.doctor_id);
        if (!doc || !doc.is_available) return false;
        if (docId && s.doctor_id !== docId) return false;
        if (date && s.slot_date !== date) return false;
        if (dept && !(doc.department_name || '').toLowerCase().includes(dept)) {
          return false;
        }
        return true;
      })
      .map((s) => {
        const doc = db.doctors.find((d) => d.id === s.doctor_id);
        return {
          ...s,
          doctor_name: doc?.full_name,
          department_name: doc?.department_name,
          consultation_fee_inr: doc?.consultation_fee_inr,
          room_number: doc?.room_number,
        };
      });

    res.json({ slots });
  });

  app.get('/api/appointments', (req, res) => {
    const staffClaims = getOptionalStaffClaims(req);
    const verifiedPatient = getVerifiedPatientFromHeader(req);
    if (!staffClaims && !verifiedPatient) {
      res.status(401).json({
        error: 'Staff authentication or patient identity verification is required to view appointments.',
      });
      return;
    }
    const status = String(req.query.status || '').toUpperCase();
    const requestedPatientId = String(req.query.patient_id || '');
    const effectivePatientId = staffClaims
      ? requestedPatientId
      : verifiedPatient!.patientId;

    const appointments = store.getSnapshot().appointments.filter((a) => {
      if (status && a.status !== status) return false;
      if (effectivePatientId && a.patient_id !== effectivePatientId) return false;
      return true;
    });
    res.json({ appointments });
  });

  app.post('/api/appointments', async (req, res) => {
    try {
      const staffClaims = getOptionalStaffClaims(req);
      const verifiedPatient = getVerifiedPatientFromHeader(req);
      const { patient_id, slot_id, reason_for_visit, appointment_type } = req.body as {
        patient_id?: string;
        slot_id?: string;
        reason_for_visit?: string;
        appointment_type?: AppointmentType;
      };
      if (!patient_id || !slot_id) {
        res.status(400).json({ error: 'patient_id and slot_id are required.' });
        return;
      }
      if (!staffClaims && (!verifiedPatient || verifiedPatient.patientId !== patient_id)) {
        res.status(403).json({
          error: 'Please sign in as Staff or verify your Patient ID and phone before booking.',
        });
        return;
      }
      const appt = await store.bookSlotTransaction({
        patient_id,
        slot_id,
        reason_for_visit: reason_for_visit || 'OPD Consultation',
        appointment_type: appointment_type || 'NEW_CONSULTATION',
        created_via: staffClaims ? 'STAFF_DASHBOARD' : 'PATIENT_PORTAL',
      });
      store.addAuditLog({
        request_id: `req-${crypto.randomUUID().slice(0, 8)}`,
        actor_type: staffClaims ? 'STAFF' : 'PATIENT',
        actor_id: staffClaims?.staffName || patient_id,
        action: 'BOOK_APPOINTMENT',
        entity_type: 'appointments',
        entity_id: appt.id,
        status: 'SUCCESS',
        details: {
          booking_reference: appt.booking_reference,
          appointment_type: appt.appointment_type,
        },
      });
      broadcast({ type: 'appointment_updated', payload: appt });
      broadcast({ type: 'dashboard_refresh', payload: { reason: 'appointment_booked' } });
      res.status(201).json({ appointment: appt });
    } catch (err) {
      res.status(409).json({
        error: err instanceof Error ? err.message : 'Unable to book slot',
      });
    }
  });

  app.put('/api/appointments/:id', async (req, res) => {
    try {
      const staffClaims = getOptionalStaffClaims(req);
      const verifiedPatient = getVerifiedPatientFromHeader(req);
      const { new_slot_id } = req.body as { new_slot_id?: string };
      if (!new_slot_id) {
        res.status(400).json({ error: 'new_slot_id is required to reschedule.' });
        return;
      }
      const target = store
        .getSnapshot()
        .appointments.find(
          (a) =>
            a.id === req.params.id ||
            a.booking_reference.toLowerCase() === req.params.id.toLowerCase()
        );
      if (!target) {
        res.status(404).json({ error: 'Appointment not found' });
        return;
      }
      if (!staffClaims && (!verifiedPatient || verifiedPatient.patientId !== target.patient_id)) {
        res.status(403).json({
          error: 'Staff authentication or verified patient ownership required to reschedule.',
        });
        return;
      }
      const updated = await store.rescheduleAppointmentTransaction({
        appointment_id: req.params.id,
        new_slot_id,
      });
      store.addAuditLog({
        request_id: `req-${crypto.randomUUID().slice(0, 8)}`,
        actor_type: staffClaims ? 'STAFF' : 'PATIENT',
        actor_id: staffClaims?.staffName || verifiedPatient?.patientUid,
        action: 'RESCHEDULE_APPOINTMENT',
        entity_type: 'appointments',
        entity_id: updated.id,
        status: 'SUCCESS',
        details: { booking_reference: updated.booking_reference },
      });
      broadcast({ type: 'appointment_updated', payload: updated });
      broadcast({ type: 'dashboard_refresh', payload: { reason: 'appointment_rescheduled' } });
      res.json({ appointment: updated });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Unable to reschedule appointment',
      });
    }
  });

  app.delete('/api/appointments/:id', async (req, res) => {
    try {
      const staffClaims = getOptionalStaffClaims(req);
      const verifiedPatient = getVerifiedPatientFromHeader(req);
      const target = store
        .getSnapshot()
        .appointments.find(
          (a) =>
            a.id === req.params.id ||
            a.booking_reference.toLowerCase() === req.params.id.toLowerCase()
        );
      if (!target) {
        res.status(404).json({ error: 'Appointment not found' });
        return;
      }
      if (!staffClaims && (!verifiedPatient || verifiedPatient.patientId !== target.patient_id)) {
        res.status(403).json({
          error: 'Staff authentication or verified patient ownership required to cancel.',
        });
        return;
      }
      const cancelled = await store.cancelAppointmentTransaction(req.params.id);
      store.addAuditLog({
        request_id: `req-${crypto.randomUUID().slice(0, 8)}`,
        actor_type: staffClaims ? 'STAFF' : 'PATIENT',
        actor_id: staffClaims?.staffName || verifiedPatient?.patientUid,
        action: 'CANCEL_APPOINTMENT',
        entity_type: 'appointments',
        entity_id: cancelled.id,
        status: 'SUCCESS',
        details: { booking_reference: cancelled.booking_reference },
      });
      broadcast({ type: 'appointment_updated', payload: cancelled });
      broadcast({ type: 'dashboard_refresh', payload: { reason: 'appointment_cancelled' } });
      res.json({ appointment: cancelled });
    } catch (err) {
      res.status(404).json({
        error: err instanceof Error ? err.message : 'Appointment not found',
      });
    }
  });

  app.get('/api/reminders', (req, res) => {
    const staffClaims = getOptionalStaffClaims(req);
    const verifiedPatient = getVerifiedPatientFromHeader(req);
    if (!staffClaims && !verifiedPatient) {
      res.status(401).json({
        error: 'Staff sign-in or patient identity verification required to view reminders.',
      });
      return;
    }
    const reminders = store
      .getSnapshot()
      .appointment_reminders.filter(
        (r) => staffClaims || r.patient_id === verifiedPatient!.patientId
      );
    res.json({ reminders });
  });

  app.post('/api/reminders', requireStaffAuth, async (req, res) => {
    try {
      const staffUser = (req as express.Request & { staffUser?: StaffSessionClaims }).staffUser;
      const { appointment_id, message } = req.body as {
        appointment_id?: string;
        message?: string;
      };
      if (!appointment_id) {
        res.status(400).json({ error: 'appointment_id is required.' });
        return;
      }
      const reminder = await store.createInAppReminder({ appointment_id, message });
      store.addAuditLog({
        request_id: `req-${crypto.randomUUID().slice(0, 8)}`,
        actor_type: 'STAFF',
        actor_id: staffUser?.staffName,
        action: 'ISSUE_IN_APP_REMINDER',
        entity_type: 'appointment_reminders',
        entity_id: reminder.id,
        status: 'SUCCESS',
        details: { booking_reference: reminder.booking_reference, channel: reminder.channel },
      });
      broadcast({ type: 'dashboard_refresh', payload: { reason: 'reminder_created' } });
      res.status(201).json({ reminder });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Unable to issue reminder',
      });
    }
  });

  app.post('/api/reminders/:id/acknowledge', async (req, res) => {
    try {
      const staffClaims = getOptionalStaffClaims(req);
      const verifiedPatient = getVerifiedPatientFromHeader(req);
      if (!staffClaims && !verifiedPatient) {
        res.status(401).json({ error: 'Authentication required to acknowledge reminder.' });
        return;
      }
      const reminder = await store.acknowledgeReminder(
        req.params.id,
        staffClaims ? undefined : verifiedPatient!.patientId
      );
      broadcast({ type: 'dashboard_refresh', payload: { reason: 'reminder_acknowledged' } });
      res.json({ reminder });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to acknowledge reminder';
      res.status(msg.startsWith('Forbidden') ? 403 : 404).json({ error: msg });
    }
  });

  // =========================================================================
  // VOICE RECEPTIONIST & CONVERSATION MEMORY
  // =========================================================================
  app.post('/api/conversations', (req, res) => {
    const { session_key, channel } = req.body as {
      session_key?: string;
      channel?: 'WEB_VOICE' | 'WEB_TEXT' | 'VAPI_PHONE';
    };
    const key = session_key || `sess-${crypto.randomUUID().slice(0, 8)}`;
    const conv = store.getOrCreateConversation(key, channel || 'WEB_VOICE');
    const journey = store.getOrCreateJourney(key, conv.id);
    const messages = store
      .getSnapshot()
      .conversation_messages.filter((m) => m.conversation_id === conv.id);
    const patient = journey.patient_id
      ? store.getSnapshot().patients.find((p) => p.id === journey.patient_id) ?? null
      : null;

    res.status(201).json({
      conversation: conv,
      journey,
      messages,
      patient,
      greeting: store.getSnapshot().ai_instructions.greeting,
    });
  });

  app.get('/api/conversations', requireStaffAuth, (_req, res) => {
    const db = store.getSnapshot();
    const list = db.conversations.map((c) => {
      const msgs = db.conversation_messages.filter((m) => m.conversation_id === c.id);
      const journey = db.patient_journeys.find((j) => j.session_key === c.session_key);
      return {
        ...c,
        message_count: msgs.length,
        journey_state: journey?.current_state ?? 'CALL_STARTED',
      };
    });
    res.json({ conversations: list });
  });

  app.get('/api/conversations/:id', requireStaffAuth, (req, res) => {
    const db = store.getSnapshot();
    const conv = db.conversations.find(
      (c) => c.id === req.params.id || c.session_key === req.params.id
    );
    if (!conv) {
      res.status(404).json({ error: 'Conversation not found' });
      return;
    }
    const messages = db.conversation_messages.filter(
      (m) => m.conversation_id === conv.id
    );
    const journey = db.patient_journeys.find((j) => j.session_key === conv.session_key);
    const patient = journey?.patient_id
      ? db.patients.find((p) => p.id === journey.patient_id) ?? null
      : null;
    res.json({ conversation: conv, messages, journey, patient });
  });

  app.post('/api/voice/turn', async (req, res) => {
    try {
      const { session_key, utterance, channel, caller_phone, was_interrupted } =
        req.body as {
          session_key?: string;
          utterance?: string;
          channel?: 'WEB_VOICE' | 'WEB_TEXT' | 'VAPI_PHONE';
          caller_phone?: string;
          was_interrupted?: boolean;
        };

      if (!utterance || !utterance.trim()) {
        res.status(400).json({ error: 'Utterance text is required.' });
        return;
      }

      const key = session_key || `sess-${crypto.randomUUID().slice(0, 8)}`;
      const result = await processPatientUtterance({
        sessionKey: key,
        utterance,
        channel: channel || 'WEB_VOICE',
        callerPhone: caller_phone,
        wasInterrupted: was_interrupted,
        broadcast,
      });

      res.json(result);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to process voice turn',
      });
    }
  });

  app.post('/api/voice/transcribe', async (req, res) => {
    try {
      const { base64Audio, mimeType, languageHint } = req.body as {
        base64Audio?: string;
        mimeType?: string;
        languageHint?: string;
      };
      if (!base64Audio) {
        res.status(400).json({ error: 'base64Audio payload is required' });
        return;
      }
      const out = await transcribePatientAudio({
        base64Audio,
        mimeType: mimeType || 'audio/webm',
        languageHint,
      });
      res.json(out);
    } catch (err) {
      res.status(503).json({
        error:
          err instanceof Error
            ? err.message
            : 'Audio transcription service unavailable',
      });
    }
  });

  app.post('/api/voice/tts', async (req, res) => {
    try {
      const { text, language, session_key } = req.body as {
        text?: string;
        language?: string;
        session_key?: string;
      };
      if (!text?.trim()) {
        res.status(400).json({ error: 'Text is required for speech synthesis' });
        return;
      }
      const out = await synthesizeReceptionistSpeech({
        text,
        language,
        sessionKey: session_key,
      });
      res.json({ audioAvailable: true, ...out });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Text-to-Speech service unavailable';
      if (msg.includes('GEMINI_TTS_QUOTA_EXHAUSTED') || msg.includes('not configured')) {
        res.json({
          audioAvailable: false,
          fallbackProvider: 'BROWSER_TTS',
          reason: msg,
        });
        return;
      }
      res.status(503).json({ error: msg });
    }
  });

  app.post('/api/voice/tts/stream', async (req, res) => {
    const { text, language, session_key } = req.body as {
      text?: string;
      language?: string;
      session_key?: string;
    };
    if (!text?.trim()) {
      res.status(400).json({ error: 'Text is required for speech synthesis' });
      return;
    }

    const abortController = new AbortController();
    res.on('close', () => {
      if (!res.writableEnded) {
        abortController.abort();
      }
    });

    res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    await streamReceptionistSpeech(
      { text, language, sessionKey: session_key },
      (ev) => {
        if (!res.writableEnded) {
          res.write(`${JSON.stringify(ev)}\n`);
        }
      },
      abortController.signal
    );

    if (!res.writableEnded) {
      res.end();
    }
  });

  // =========================================================================
  // ESCALATION CENTRE
  // =========================================================================
  app.get('/api/escalations', requireStaffAuth, (_req, res) => {
    res.json({ escalations: store.getSnapshot().escalations });
  });

  app.post('/api/escalations', async (req, res) => {
    try {
      const { session_key, reason, urgency_level } = req.body as {
        session_key?: string;
        reason?: string;
        urgency_level?: 'CRITICAL' | 'HIGH' | 'MEDIUM';
      };
      const result = await processPatientUtterance({
        sessionKey: session_key || `sess-${crypto.randomUUID().slice(0, 8)}`,
        utterance: `Connect to staff immediately: ${reason || 'Manual escalation button pressed'}`,
        channel: 'WEB_VOICE',
        broadcast,
      });
      if (result.escalation && urgency_level) {
        await store.withTransaction((db) => {
          const e = db.escalations.find((x) => x.id === result.escalation!.id);
          if (e) e.urgency_level = urgency_level;
        });
      }
      res.status(201).json({ escalation: result.escalation, reply: result.reply });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to create escalation',
      });
    }
  });

  app.put('/api/escalations/:id', requireStaffAuth, async (req, res) => {
    try {
      const staffUser = (req as express.Request & { staffUser?: StaffSessionClaims })
        .staffUser;
      const { status, note, resolution_summary } = req.body as {
        status?: 'ACCEPTED' | 'IN_PROGRESS' | 'RESOLVED';
        note?: string;
        resolution_summary?: string;
      };

      const updated = await store.withTransaction((db) => {
        const esc = db.escalations.find((e) => e.id === req.params.id);
        if (!esc) return null;
        const now = new Date().toISOString();
        if (status) esc.status = status;
        if (staffUser?.staffName && !esc.assigned_staff_name) {
          esc.assigned_staff_name = staffUser.staffName;
        }
        if (resolution_summary) esc.resolution_summary = resolution_summary;
        if (note?.trim()) {
          esc.notes.push({
            id: `note-${crypto.randomUUID().slice(0, 8)}`,
            escalation_id: esc.id,
            author_name: staffUser?.staffName || 'Staff Coordinator',
            note: note.trim(),
            created_at: now,
          });
        }
        esc.updated_at = now;
        return esc;
      });

      if (!updated) {
        res.status(404).json({ error: 'Escalation not found' });
        return;
      }

      store.addAuditLog({
        request_id: `req-${crypto.randomUUID().slice(0, 8)}`,
        actor_type: 'STAFF',
        actor_id: staffUser?.staffName,
        action: `ESCALATION_${updated.status}`,
        entity_type: 'escalations',
        entity_id: updated.id,
        status: 'SUCCESS',
        details: { escalation_code: updated.escalation_code, note },
      });

      broadcast({ type: 'escalation_updated', payload: updated });
      broadcast({ type: 'dashboard_refresh', payload: { reason: 'escalation_updated' } });
      res.json({ escalation: updated });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to update escalation',
      });
    }
  });

  // =========================================================================
  // AUDIT TRAIL
  // =========================================================================
  app.get('/api/audit-logs', requireStaffAuth, (req, res) => {
    const actor = String(req.query.actor_type || '').toUpperCase();
    const logs = store
      .getSnapshot()
      .audit_logs.filter((l) => !actor || l.actor_type === actor);
    res.json({ audit_logs: logs });
  });

  // =========================================================================
  // AI SUPERVISOR, KNOWLEDGE BASE, FEEDBACK & IMPROVEMENT ENGINE
  // =========================================================================
  app.get('/api/supervisor', (req, res) => {
    const staffClaims = getOptionalStaffClaims(req);
    const db = store.getSnapshot();
    res.json({
      active_instructions: db.ai_instructions,
      versions: staffClaims ? db.ai_instruction_versions : [],
      knowledge: staffClaims
        ? db.hospital_knowledge
        : db.hospital_knowledge.filter((k) => k.approval_status === 'APPROVED'),
      feedback: staffClaims ? db.staff_feedback : [],
      safety_rules: db.safety_rules,
    });
  });

  app.post('/api/supervisor/instructions', requireStaffAuth, async (req, res) => {
    try {
      const staffUser = (req as express.Request & { staffUser?: StaffSessionClaims })
        .staffUser;
      const body = req.body as {
        personality?: string;
        greeting?: string;
        conversation_style?: string;
        language_policy?: string;
        operating_policies?: string;
        escalation_instructions?: string;
        administrative_rules?: string;
        change_summary?: string;
        activate_immediately?: boolean;
      };

      const result = await store.withTransaction((db) => {
        const nextVerNum = db.ai_instruction_versions.length + 1;
        const now = new Date().toISOString();
        const snapshot = {
          profile_name: db.ai_instructions.profile_name,
          personality: body.personality ?? db.ai_instructions.personality,
          greeting: body.greeting ?? db.ai_instructions.greeting,
          conversation_style:
            body.conversation_style ?? db.ai_instructions.conversation_style,
          language_policy: body.language_policy ?? db.ai_instructions.language_policy,
          operating_policies:
            body.operating_policies ?? db.ai_instructions.operating_policies,
          escalation_instructions:
            body.escalation_instructions ?? db.ai_instructions.escalation_instructions,
          administrative_rules:
            body.administrative_rules ?? db.ai_instructions.administrative_rules,
          updated_by: staffUser?.staffName || 'Supervisor',
          updated_at: now,
        };

        const version: AIInstructionVersion = {
          id: `ver-${nextVerNum}`,
          instruction_id: db.ai_instructions.id,
          version_number: nextVerNum,
          snapshot,
          change_summary:
            body.change_summary?.trim() || `Instruction update v${nextVerNum}`,
          edited_by: staffUser?.staffName || 'Supervisor',
          approval_status: body.activate_immediately ? 'APPROVED' : 'PENDING_APPROVAL',
          approved_by: body.activate_immediately
            ? staffUser?.staffName || 'Supervisor'
            : null,
          created_at: now,
        };

        db.ai_instruction_versions.unshift(version);
        if (body.activate_immediately) {
          db.ai_instructions = {
            id: db.ai_instructions.id,
            active_version_id: version.id,
            ...snapshot,
          };
        }
        return { active: db.ai_instructions, version };
      });

      store.addAuditLog({
        request_id: `req-${crypto.randomUUID().slice(0, 8)}`,
        actor_type: 'STAFF',
        actor_id: staffUser?.staffName,
        action: 'CREATE_INSTRUCTION_VERSION',
        entity_type: 'ai_instruction_versions',
        entity_id: result.version.id,
        status: 'SUCCESS',
        details: { version_number: result.version.version_number },
      });

      res.status(201).json(result);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to save instructions',
      });
    }
  });

  app.post(
    '/api/supervisor/instructions/:versionId/activate',
    requireStaffAuth,
    async (req, res) => {
      try {
        const staffUser = (req as express.Request & { staffUser?: StaffSessionClaims })
          .staffUser;
        const updated = await store.withTransaction((db) => {
          const ver = db.ai_instruction_versions.find(
            (v) => v.id === req.params.versionId
          );
          if (!ver) return null;
          ver.approval_status = 'APPROVED';
          ver.approved_by = staffUser?.staffName || 'Supervisor';
          db.ai_instructions = {
            id: db.ai_instructions.id,
            active_version_id: ver.id,
            ...ver.snapshot,
            updated_at: new Date().toISOString(),
          };
          return { active: db.ai_instructions, version: ver };
        });
        if (!updated) {
          res.status(404).json({ error: 'Instruction version not found' });
          return;
        }
        store.addAuditLog({
          request_id: `req-${crypto.randomUUID().slice(0, 8)}`,
          actor_type: 'STAFF',
          actor_id: staffUser?.staffName,
          action: 'ACTIVATE_OR_ROLLBACK_INSTRUCTIONS',
          entity_type: 'ai_instructions',
          entity_id: updated.version.id,
          status: 'SUCCESS',
          details: { version_number: updated.version.version_number },
        });
        res.json(updated);
      } catch (err) {
        res.status(500).json({
          error: err instanceof Error ? err.message : 'Unable to activate version',
        });
      }
    }
  );

  app.post('/api/supervisor/knowledge', requireStaffAuth, async (req, res) => {
    try {
      const staffUser = (req as express.Request & { staffUser?: StaffSessionClaims })
        .staffUser;
      const { title, category, content, keywords, approval_status } = req.body as {
        title?: string;
        category?: HospitalKnowledgeDoc['category'];
        content?: string;
        keywords?: string[];
        approval_status?: HospitalKnowledgeDoc['approval_status'];
      };

      if (!title?.trim() || !content?.trim()) {
        res.status(400).json({ error: 'Title and content are required.' });
        return;
      }

      const doc: HospitalKnowledgeDoc = {
        id: `kb-${crypto.randomUUID().slice(0, 8)}`,
        doc_code: `KB-${Math.floor(100 + Math.random() * 900)}`,
        category: category || 'POLICY',
        title: title.trim(),
        content: content.trim(),
        keywords: keywords && keywords.length > 0 ? keywords : title.toLowerCase().split(/\s+/),
        approval_status: approval_status || 'APPROVED',
        approved_by:
          (approval_status || 'APPROVED') === 'APPROVED'
            ? staffUser?.staffName || 'Supervisor'
            : null,
        version: 1,
        updated_at: new Date().toISOString(),
      };

      await store.withTransaction((db) => {
        db.hospital_knowledge.unshift(doc);
      });

      store.addAuditLog({
        request_id: `req-${crypto.randomUUID().slice(0, 8)}`,
        actor_type: 'STAFF',
        actor_id: staffUser?.staffName,
        action: 'ADD_HOSPITAL_KNOWLEDGE',
        entity_type: 'hospital_knowledge',
        entity_id: doc.id,
        status: 'SUCCESS',
        details: { doc_code: doc.doc_code, approval_status: doc.approval_status },
      });

      res.status(201).json({ document: doc });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to save knowledge document',
      });
    }
  });

  app.put('/api/supervisor/knowledge/:id', requireStaffAuth, async (req, res) => {
    try {
      const staffUser = (req as express.Request & { staffUser?: StaffSessionClaims })
        .staffUser;
      const updated = await store.withTransaction((db) => {
        const doc = db.hospital_knowledge.find((d) => d.id === req.params.id);
        if (!doc) return null;
        const body = req.body as Partial<HospitalKnowledgeDoc>;
        if (body.title) doc.title = body.title.trim();
        if (body.content) doc.content = body.content.trim();
        if (body.approval_status) {
          doc.approval_status = body.approval_status;
          if (body.approval_status === 'APPROVED') {
            doc.approved_by = staffUser?.staffName || 'Supervisor';
          }
        }
        doc.version += 1;
        doc.updated_at = new Date().toISOString();
        return doc;
      });
      if (!updated) {
        res.status(404).json({ error: 'Knowledge document not found' });
        return;
      }
      res.json({ document: updated });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to update knowledge document',
      });
    }
  });

  app.post('/api/supervisor/feedback', requireStaffAuth, async (req, res) => {
    try {
      const staffUser = (req as express.Request & { staffUser?: StaffSessionClaims })
        .staffUser;
      const body = req.body as Partial<StaffFeedback>;
      const fb: StaffFeedback = {
        id: `fb-${crypto.randomUUID().slice(0, 8)}`,
        conversation_id: body.conversation_id || 'general',
        reviewer_name: staffUser?.staffName || 'Staff Reviewer',
        correctness_score: Number(body.correctness_score ?? 4),
        quality_score: Number(body.quality_score ?? 4),
        completion_success: Boolean(body.completion_success ?? true),
        language_accuracy: Number(body.language_accuracy ?? 4),
        escalation_appropriate: Boolean(body.escalation_appropriate ?? true),
        comments: String(body.comments || '').trim(),
        suggested_improvement: body.suggested_improvement?.trim(),
        created_at: new Date().toISOString(),
      };

      await store.withTransaction((db) => {
        db.staff_feedback.unshift(fb);
      });

      res.status(201).json({ feedback: fb });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to submit feedback',
      });
    }
  });

  app.post('/api/supervisor/improve', requireStaffAuth, async (_req, res) => {
    try {
      const db = store.getSnapshot();
      const feedbackSummary = db.staff_feedback.slice(0, 10);
      const lowScores = feedbackSummary.filter(
        (f) => f.correctness_score <= 3 || f.language_accuracy <= 3 || !f.completion_success
      );

      let recommendations = [
        {
          title: 'Clarify Hinglish Date Extraction Before Slot Search',
          rationale:
            'Ensure "kal subah" and "parso shaam" explicitly confirm YYYY-MM-DD dates with the caller before booking.',
          suggested_rule_patch:
            'Always restate the resolved calendar date (e.g., "tomorrow, Friday") when confirming Hinglish slot preferences.',
          safety_impact: 'None — deterministic clinical red-flag rules remain locked.',
        },
        {
          title: 'Proactive Preparation Summary After Rescheduling',
          rationale:
            'Automatically read approved preparation instructions from search_hospital_knowledge right after reschedule_appointment succeeds.',
          suggested_rule_patch:
            'Immediately invoke search_hospital_knowledge for the target department after every confirmed booking or reschedule.',
          safety_impact: 'None — clinical safety policy cannot be weakened by supervisor suggestions.',
        },
      ];

      if (serverConfig.geminiApiKey && feedbackSummary.length > 0) {
        try {
          const ai = new GoogleGenAI({
            apiKey: serverConfig.geminiApiKey,
            httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
          });
          const resp = await ai.models.generateContent({
            model: serverConfig.geminiModel,
            contents: `Analyze these hospital staff feedback records and active AI instructions, and suggest 2 concrete non-safety administrative instruction improvements (NEVER weaken clinical safety rules). Return concise plain JSON array with fields: title, rationale, suggested_rule_patch.\n\nFeedback: ${JSON.stringify(
              feedbackSummary
            )}\nLow scores count: ${lowScores.length}`,
            config: { responseMimeType: 'application/json' },
          });
          const parsed = JSON.parse(resp.text || '[]');
          if (Array.isArray(parsed) && parsed.length > 0) {
            recommendations = parsed.map((item: Record<string, string>) => ({
              title: item.title || 'Instruction Refinement',
              rationale: item.rationale || '',
              suggested_rule_patch: item.suggested_rule_patch || '',
              safety_impact: 'Locked — clinical safety rules cannot be autonomously modified.',
            }));
          }
        } catch {
          // Keep deterministic grounded recommendations on upstream error
        }
      }

      res.json({
        analyzed_feedback_count: feedbackSummary.length,
        low_score_incidents: lowScores.length,
        recommendations,
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to generate improvement proposals',
      });
    }
  });

  app.put('/api/supervisor/safety-rules/:id', requireStaffAuth, async (req, res) => {
    try {
      const { enabled } = req.body as { enabled?: boolean };
      const updated = await store.withTransaction((db) => {
        const rule = db.safety_rules.find((r: ClinicalSafetyRule) => r.id === req.params.id);
        if (!rule) return null;
        if (typeof enabled === 'boolean') rule.enabled = enabled;
        return rule;
      });
      if (!updated) {
        res.status(404).json({ error: 'Safety rule not found' });
        return;
      }
      res.json({ rule: updated });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to toggle safety rule',
      });
    }
  });

  // =========================================================================
  // EVALUATION CENTRE (55 EXECUTABLE SCENARIOS)
  // =========================================================================
  app.get('/api/evaluations', (_req, res) => {
    const results = store.getSnapshot().evaluation_results;
    res.json({
      results,
      summary: results.length > 0 ? { ...summarizeEvaluationResults(results), results } : null,
    });
  });

  app.post('/api/evaluations/run', async (_req, res) => {
    try {
      const summary = await runAutomatedEvaluations();
      res.json(summary);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Automated evaluation run failed',
      });
    }
  });

  // =========================================================================
  // VAPI AI TELEPHONY (WEBHOOKS, CUSTOM LLM SSE, OUTBOUND CALLS)
  // =========================================================================
  app.get('/api/telephony/vapi/status', (req, res) => {
    const baseUrl = resolvePublicBaseUrl(req);
    const db = store.getSnapshot();
    const recentVapiCalls = db.conversations
      .filter((c) => c.channel === 'VAPI_PHONE')
      .slice(0, 10);

    res.json({
      provider: 'VAPI_AI',
      ...getIntegrationHealth(),
      endpoints: {
        webhookUrl: `${baseUrl}/api/telephony/vapi/webhook`,
        customLlmUrl: `${baseUrl}/api/telephony/vapi`,
        customLlmCompletionsUrl: `${baseUrl}/api/telephony/vapi/chat/completions`,
      },
      recentVapiCalls,
    });
  });

  app.post('/api/telephony/vapi/webhook', async (req, res) => {
    if (!verifyVapiWebhookSecret(req)) {
      res.status(401).json({ error: 'Invalid Vapi webhook secret.' });
      return;
    }
    try {
      const result = await handleVapiWebhookEvent(
        (req.body as Record<string, unknown>) || {},
        req,
        broadcast
      );
      res.json(result);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Vapi webhook processing failed',
      });
    }
  });

  app.post('/api/telephony/vapi/chat/completions', async (req, res) => {
    if (!verifyVapiWebhookSecret(req)) {
      res.status(401).json({ error: 'Invalid Vapi Custom LLM credential.' });
      return;
    }
    try {
      const body = (req.body as Record<string, unknown>) || {};
      const callObj = (body.call as Record<string, unknown> | undefined) ?? {};
      const customerObj = (callObj.customer as Record<string, unknown> | undefined) ?? {};
      const callId = String(callObj.id || `live-${crypto.randomUUID().slice(0, 8)}`);
      const callerPhone =
        typeof customerObj.number === 'string' && customerObj.number.trim()
          ? customerObj.number.trim()
          : undefined;
      const messages = Array.isArray(body.messages)
        ? (body.messages as Array<{ role?: string; content?: unknown }>)
        : [];
      const stream = body.stream !== false;
      const modelName = typeof body.model === 'string' ? body.model : 'visorx-gemini-receptionist';

      const utterance = extractLatestUserUtteranceFromChatMessages(messages);
      const replyText = utterance
        ? (
            await processPatientUtterance({
              sessionKey: `vapi-${callId}`,
              utterance,
              channel: 'VAPI_PHONE',
              callerPhone,
              broadcast,
            })
          ).reply
        : store.getSnapshot().ai_instructions.greeting;

      if (stream) {
        res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache, no-transform');
        res.setHeader('Connection', 'keep-alive');
        res.setHeader('X-Accel-Buffering', 'no');
        res.flushHeaders?.();
        for (const frame of formatOpenAiSseChunks(replyText, modelName)) {
          res.write(frame);
        }
        res.end();
        return;
      }

      res.json(formatOpenAiChatCompletionResponse(replyText, modelName));
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Vapi Custom LLM turn failed',
      });
    }
  });

  app.post('/api/telephony/vapi/outbound', requireStaffAuth, async (req, res) => {
    try {
      const staffUser = (req as express.Request & { staffUser?: StaffSessionClaims }).staffUser;
      const { toPhone, patientName, reason } = req.body as {
        toPhone?: string;
        patientName?: string;
        reason?: string;
      };
      if (!toPhone?.trim()) {
        res.status(400).json({ error: 'Destination phone number is required.' });
        return;
      }
      const out = await initiateVapiOutboundCall({
        toPhone: toPhone.trim(),
        patientName: patientName?.trim(),
        reason: reason?.trim(),
        requestedBy: staffUser?.staffName || 'Staff Coordinator',
        req,
        broadcast,
      });
      res.status(201).json(out);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Unable to start Vapi outbound call',
      });
    }
  });

  app.post('/api/telephony/vapi/simulate', async (req, res) => {
    try {
      const { callerPhone, utterance } = req.body as {
        callerPhone?: string;
        utterance?: string;
      };
      const cleanUtterance =
        utterance?.trim() ||
        'Hello, I am calling to check available Cardiology slots tomorrow.';
      const simCallId = `sim-${crypto.randomUUID().slice(0, 8)}`;

      const assistantResp = await handleVapiWebhookEvent(
        {
          message: {
            type: 'assistant-request',
            call: { id: simCallId, customer: { number: callerPhone || '+919876543210' } },
          },
        },
        req,
        broadcast
      );

      const turn = await processPatientUtterance({
        sessionKey: `vapi-${simCallId}`,
        utterance: cleanUtterance,
        channel: 'VAPI_PHONE',
        callerPhone: callerPhone || '+919876543210',
        broadcast,
      });

      await handleVapiWebhookEvent(
        {
          message: {
            type: 'end-of-call-report',
            call: { id: simCallId, customer: { number: callerPhone || '+919876543210' } },
            durationSeconds: Math.max(4, Math.round(turn.latencyMs / 1000) + 3),
            endedReason: 'customer-ended-call',
            summary: turn.reply,
          },
        },
        req,
        broadcast
      );

      res.json({
        simulatedCallId: simCallId,
        sessionKey: `vapi-${simCallId}`,
        assistantConfigured: Boolean(assistantResp.assistantId || assistantResp.assistant),
        reply: turn.reply,
        intent: turn.intent,
        latencyMs: turn.latencyMs,
        escalation: turn.escalation,
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Vapi simulation failed',
      });
    }
  });

  // Global JSON error middleware for API endpoints
  app.use(
    '/api',
    (
      err: unknown,
      _req: express.Request,
      res: express.Response,
      _next: express.NextFunction
    ) => {
      const message =
        err instanceof Error ? err.message : 'Unexpected server error occurred';
      res.status(500).json({ error: message });
    }
  );

  // =========================================================================
  // VITE / STATIC SPA SERVING
  // =========================================================================
  const distDir = path.resolve(process.cwd(), 'dist');
  const isProd = process.env.NODE_ENV === 'production' && fs.existsSync(distDir);

  if (isProd) {
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  httpServer.listen(serverConfig.port, '0.0.0.0', () => {
    console.log(
      `VISOR-X server listening on http://0.0.0.0:${serverConfig.port} (${
        store.isSupabaseConnected() ? 'Supabase Connected' : 'Local Persistent Store'
      })`
    );
  });
}

startServer().catch((err) => {
  console.error('Failed to start VISOR-X server:', err);
  process.exit(1);
});
