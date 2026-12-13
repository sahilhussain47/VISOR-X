import test from 'node:test';
import assert from 'node:assert/strict';
import { VisorXStore } from './store';
import {
  signPatientToken,
  signStaffToken,
  verifyPatientToken,
  verifyStaffToken,
} from './auth';

test('patient registration computes age from DOB, assigns unique PAT-ID, and prevents duplicates', async () => {
  const testStore = new VisorXStore({ inMemoryOnly: true });

  const first = await testStore.registerPatient({
    full_name: 'Aarav Kulkarni',
    phone_number: '+91 98111 22334',
    age: null,
    date_of_birth: '1992-01-10',
    gender: 'Male',
    preferred_language: 'Hinglish',
    blood_group: 'B+',
    emergency_contact_phone: '9811122335',
  });

  assert.equal(first.created, true);
  assert.match(first.patient.patient_uid, /^PAT-\d+$/);
  assert.equal(first.patient.phone_number, '9811122334');
  assert.equal(first.patient.blood_group, 'B+');
  assert.equal(typeof first.patient.age, 'number');
  assert.ok((first.patient.age ?? 0) >= 33);

  const duplicate = await testStore.registerPatient({
    full_name: 'aarav kulkarni',
    phone_number: '9811122334',
    age: 34,
  });

  assert.equal(duplicate.created, false);
  assert.equal(duplicate.patient.id, first.patient.id);
  assert.equal(duplicate.patient.patient_uid, first.patient.patient_uid);
});

test('doctor availability, slot double-booking prevention, rescheduling, cancellation, and reminders work atomically', async () => {
  const testStore = new VisorXStore({ inMemoryOnly: true });
  const snap = testStore.getSnapshot();
  const patient = snap.patients[0];
  assert.ok(patient);

  const openCardSlots = snap.appointment_slots.filter(
    (s) => s.doctor_id === 'doc-card-1' && !s.is_booked
  );
  assert.ok(openCardSlots.length >= 2);
  const slotA = openCardSlots[0];
  const slotB = openCardSlots[1];

  // Mark Dr. Rajesh Sharma unavailable -> booking must fail cleanly
  await testStore.updateDoctorAvailability({
    doctor_id: 'doc-card-1',
    is_available: false,
    unavailable_reason: 'Cath lab emergency duty',
  });

  await assert.rejects(
    () =>
      testStore.bookSlotTransaction({
        patient_id: patient.id,
        slot_id: slotA.id,
        reason_for_visit: 'Follow-up ECG review',
        appointment_type: 'FOLLOW_UP',
      }),
    /DOCTOR_UNAVAILABLE/
  );
  assert.equal(slotA.is_booked, false);

  // Restore availability -> booking succeeds with IN_APP reminder
  await testStore.updateDoctorAvailability({
    doctor_id: 'doc-card-1',
    is_available: true,
    schedule_summary: 'Mon–Sat · 10:00 AM – 05:00 PM',
  });

  const booked = await testStore.bookSlotTransaction({
    patient_id: patient.id,
    slot_id: slotA.id,
    reason_for_visit: 'Follow-up ECG review',
    appointment_type: 'FOLLOW_UP',
    created_via: 'STAFF_DESK',
  });

  assert.match(booked.booking_reference, /^VX-\d{6}$/);
  assert.equal(booked.appointment_type, 'FOLLOW_UP');
  assert.equal(booked.status, 'CONFIRMED');
  assert.equal(slotA.is_booked, true);

  const createdReminder = testStore
    .getSnapshot()
    .appointment_reminders.find((r) => r.appointment_id === booked.id);
  assert.ok(createdReminder);
  assert.equal(createdReminder.channel, 'IN_APP');
  assert.equal(createdReminder.status, 'SENT_IN_APP');
  assert.equal(createdReminder.external_provider_status, 'NOT_CONFIGURED');

  // Double-booking slotA by another patient must be rejected
  const otherPatient = snap.patients[1] ?? patient;
  if (otherPatient.id !== patient.id) {
    await assert.rejects(
      () =>
        testStore.bookSlotTransaction({
          patient_id: otherPatient.id,
          slot_id: slotA.id,
          reason_for_visit: 'Checkup',
        }),
      /SLOT_ALREADY_BOOKED/
    );
  }

  // Rescheduling moves booking to slotB and frees slotA atomically
  const rescheduled = await testStore.rescheduleAppointmentTransaction({
    appointment_id: booked.id,
    new_slot_id: slotB.id,
  });
  assert.equal(rescheduled.status, 'RESCHEDULED');
  assert.equal(rescheduled.slot_id, slotB.id);
  assert.equal(slotA.is_booked, false);
  assert.equal(slotB.is_booked, true);

  // Cross-patient reminder acknowledgement is blocked; owner acknowledgement succeeds
  await assert.rejects(
    () => testStore.acknowledgeReminder(createdReminder.id, 'pat-unauthorized'),
    /Forbidden/
  );
  const acked = await testStore.acknowledgeReminder(createdReminder.id, patient.id);
  assert.equal(acked.status, 'ACKNOWLEDGED');
  assert.ok(acked.acknowledged_at);

  // Cancelling frees slotB and cleans up reminder
  const cancelled = await testStore.cancelAppointmentTransaction(booked.id);
  assert.equal(cancelled.status, 'CANCELLED');
  assert.equal(slotB.is_booked, false);
});

test('patient and staff HMAC tokens verify valid scopes and reject tampered signatures', () => {
  const patToken = signPatientToken('pat-1', 'PAT-1001');
  const verifiedPat = verifyPatientToken(patToken);
  assert.equal(verifiedPat?.patientId, 'pat-1');
  assert.equal(verifiedPat?.patientUid, 'PAT-1001');
  assert.equal(verifyPatientToken(`${patToken}tamper`), null);

  const staffToken = signStaffToken({
    staffName: 'Nurse Kavya Menon',
    role: 'admin',
    exp: Date.now() + 60_000,
  });
  const verifiedStaff = verifyStaffToken(staffToken);
  assert.equal(verifiedStaff?.staffName, 'Nurse Kavya Menon');
  assert.equal(verifiedStaff?.role, 'admin');
  assert.equal(verifyStaffToken(`${staffToken}x`), null);
});
