import { useEffect, useState, type FormEvent } from 'react';
import { Bell, Calendar, CheckCircle2, Lock, RefreshCw, Stethoscope } from 'lucide-react';
import { apiFetch } from '../lib/api';
import type {
  Appointment,
  AppointmentReminder,
  AppointmentType,
  Department,
  Doctor,
  Patient,
} from '../shared/types';

interface AvailableSlotItem {
  id: string;
  doctor_id: string;
  doctor_name?: string;
  department_name?: string;
  consultation_fee_inr?: number;
  room_number?: string;
  slot_date: string;
  start_time: string;
  end_time: string;
}

interface AppointmentsViewProps {
  isStaffAuthenticated: boolean;
  onRequestStaffAuth: () => void;
}

const APPOINTMENT_TYPES: { value: AppointmentType; label: string }[] = [
  { value: 'NEW_CONSULTATION', label: 'New Consultation' },
  { value: 'FOLLOW_UP', label: 'Follow-up Visit' },
  { value: 'DIAGNOSTIC', label: 'Diagnostic Evaluation' },
  { value: 'ROUTINE_CHECKUP', label: 'Routine Checkup' },
];

export function AppointmentsView({
  isStaffAuthenticated,
  onRequestStaffAuth,
}: AppointmentsViewProps) {
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [slots, setSlots] = useState<AvailableSlotItem[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [doctors, setDoctors] = useState<Doctor[]>([]);
  const [patients, setPatients] = useState<Patient[]>([]);
  const [reminders, setReminders] = useState<AppointmentReminder[]>([]);

  const [deptFilter, setDeptFilter] = useState('');
  const [doctorFilter, setDoctorFilter] = useState('');
  const [selectedPatientId, setSelectedPatientId] = useState('');
  const [appointmentType, setAppointmentType] = useState<AppointmentType>('NEW_CONSULTATION');
  const [reasonForVisit, setReasonForVisit] = useState('');
  const [reschedulingApptId, setReschedulingApptId] = useState<string | null>(null);

  const [editingDoctorId, setEditingDoctorId] = useState<string | null>(null);
  const [docScheduleDraft, setDocScheduleDraft] = useState('');
  const [docReasonDraft, setDocReasonDraft] = useState('');

  const [reminderApptId, setReminderApptId] = useState('');
  const [reminderMsg, setReminderMsg] = useState('');

  const [banner, setBanner] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  async function loadAll(dept = deptFilter, docId = doctorFilter) {
    try {
      setErrorMsg(null);
      const slotParams = new URLSearchParams();
      if (dept) slotParams.set('department', dept);
      if (docId) slotParams.set('doctor_id', docId);

      const publicReqs = await Promise.all([
        apiFetch<{ slots: AvailableSlotItem[] }>(
          `/api/appointments/available-slots${slotParams.toString() ? `?${slotParams.toString()}` : ''}`
        ),
        apiFetch<{ departments: Department[] }>('/api/departments'),
        apiFetch<{ doctors: Doctor[] }>('/api/doctors'),
      ]);
      setSlots(publicReqs[0].slots);
      setDepartments(publicReqs[1].departments);
      setDoctors(publicReqs[2].doctors);

      if (isStaffAuthenticated) {
        const [aRes, pRes, rRes] = await Promise.all([
          apiFetch<{ appointments: Appointment[] }>('/api/appointments'),
          apiFetch<{ patients: Patient[] }>('/api/patients'),
          apiFetch<{ reminders: AppointmentReminder[] }>('/api/reminders'),
        ]);
        setAppointments(aRes.appointments);
        setPatients(pRes.patients);
        setReminders(rRes.reminders);
        if (!selectedPatientId && pRes.patients.length > 0) {
          setSelectedPatientId(pRes.patients[0].id);
        }
        if (!reminderApptId) {
          const activeAppt = aRes.appointments.find(
            (a) => a.status === 'CONFIRMED' || a.status === 'RESCHEDULED'
          );
          if (activeAppt) setReminderApptId(activeAppt.id);
        }
      } else {
        setAppointments([]);
        setPatients([]);
        setReminders([]);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load appointments or slots');
    }
  }

  useEffect(() => {
    void loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deptFilter, doctorFilter, isStaffAuthenticated]);

  async function handleBookOrRescheduleSlot(slotId: string) {
    if (!isStaffAuthenticated) {
      onRequestStaffAuth();
      return;
    }
    setBanner(null);
    setErrorMsg(null);
    try {
      if (reschedulingApptId) {
        const res = await apiFetch<{ appointment: Appointment }>(
          `/api/appointments/${reschedulingApptId}`,
          {
            method: 'PUT',
            body: JSON.stringify({ new_slot_id: slotId }),
          }
        );
        setBanner(
          `Rescheduled ${res.appointment.booking_reference} to ${res.appointment.appointment_date} ${res.appointment.appointment_time}.`
        );
        setReschedulingApptId(null);
      } else {
        if (!selectedPatientId) {
          setErrorMsg('Select a patient before booking a slot.');
          return;
        }
        const res = await apiFetch<{ appointment: Appointment }>('/api/appointments', {
          method: 'POST',
          body: JSON.stringify({
            patient_id: selectedPatientId,
            slot_id: slotId,
            appointment_type: appointmentType,
            reason_for_visit:
              reasonForVisit.trim() ||
              `${APPOINTMENT_TYPES.find((t) => t.value === appointmentType)?.label || 'OPD'} scheduled at desk`,
          }),
        });
        setReasonForVisit('');
        setBanner(
          `Confirmed ${res.appointment.booking_reference} for ${res.appointment.patient_name} with ${res.appointment.doctor_name} (In-app reminder scheduled).`
        );
      }
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Operation failed');
    }
  }

  async function handleCancel(apptId: string) {
    if (!isStaffAuthenticated) {
      onRequestStaffAuth();
      return;
    }
    setBanner(null);
    setErrorMsg(null);
    try {
      const res = await apiFetch<{ appointment: Appointment }>(`/api/appointments/${apptId}`, {
        method: 'DELETE',
      });
      setBanner(`Cancelled booking ${res.appointment.booking_reference} and released slot.`);
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Cancellation failed');
    }
  }

  async function handleToggleDoctorAvailability(doc: Doctor, nextAvailable: boolean) {
    if (!isStaffAuthenticated) {
      onRequestStaffAuth();
      return;
    }
    setBanner(null);
    setErrorMsg(null);
    try {
      const res = await apiFetch<{ doctor: Doctor }>(`/api/doctors/${doc.id}/availability`, {
        method: 'PUT',
        body: JSON.stringify({
          is_available: nextAvailable,
          schedule_summary: docScheduleDraft.trim() || doc.schedule_summary,
          unavailable_reason: nextAvailable
            ? null
            : docReasonDraft.trim() || 'Doctor temporarily unavailable for OPD slots',
        }),
      });
      setEditingDoctorId(null);
      setDocReasonDraft('');
      setDocScheduleDraft('');
      setBanner(
        `${res.doctor.full_name} marked ${res.doctor.is_available ? 'Available' : 'Unavailable'}. Open slots updated immediately.`
      );
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to update doctor schedule');
    }
  }

  async function handleIssueReminder(e: FormEvent) {
    e.preventDefault();
    if (!isStaffAuthenticated) {
      onRequestStaffAuth();
      return;
    }
    if (!reminderApptId) return;
    setBanner(null);
    setErrorMsg(null);
    try {
      const res = await apiFetch<{ reminder: AppointmentReminder }>('/api/reminders', {
        method: 'POST',
        body: JSON.stringify({
          appointment_id: reminderApptId,
          message: reminderMsg.trim() || undefined,
        }),
      });
      setReminderMsg('');
      setBanner(
        `In-app reminder issued for ${res.reminder.booking_reference} (External SMS/WhatsApp not configured).`
      );
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to issue reminder');
    }
  }

  async function handleAcknowledgeReminder(reminderId: string) {
    if (!isStaffAuthenticated) {
      onRequestStaffAuth();
      return;
    }
    setBanner(null);
    setErrorMsg(null);
    try {
      await apiFetch(`/api/reminders/${reminderId}/acknowledge`, { method: 'POST' });
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to acknowledge reminder');
    }
  }

  const activeBookableAppointments = appointments.filter(
    (a) => a.status === 'CONFIRMED' || a.status === 'RESCHEDULED'
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white">
            Appointments, Doctor Schedules &amp; Reminders
          </h1>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Live OPD slot inventory synced with doctor availability, zero double-booking, and in-app reminders.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={deptFilter}
            onChange={(e) => {
              setDeptFilter(e.target.value);
              setDoctorFilter('');
            }}
            aria-label="Filter by Department"
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
          >
            <option value="">All Departments</option>
            {departments.map((d) => (
              <option key={d.id} value={d.name}>
                {d.name}
              </option>
            ))}
          </select>
          <select
            value={doctorFilter}
            onChange={(e) => setDoctorFilter(e.target.value)}
            aria-label="Filter by Doctor"
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
          >
            <option value="">All Specialists</option>
            {doctors
              .filter((d) => !deptFilter || d.department_name === deptFilter)
              .map((d) => (
                <option key={d.id} value={d.id}>
                  {d.full_name}
                </option>
              ))}
          </select>
          <button
            type="button"
            onClick={() => void loadAll()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 whitespace-nowrap shrink-0"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-900 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-200">
          {errorMsg}
        </div>
      )}

      {banner && (
        <div className="rounded-lg border border-teal-200 bg-teal-50 px-4 py-2.5 text-xs text-teal-900 dark:border-teal-800/60 dark:bg-teal-950/40 dark:text-teal-200">
          {banner}
        </div>
      )}

      {reschedulingApptId && (() => {
        const reschedulingAppt = appointments.find((a) => a.id === reschedulingApptId);
        return (
          <div className="flex items-center justify-between rounded-lg border border-amber-300 bg-amber-50 px-4 py-2.5 text-xs text-amber-900 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-200">
            <span>
              Rescheduling mode active: click any available slot below to move appointment{' '}
              <strong className="font-mono">
                {reschedulingAppt?.booking_reference || reschedulingApptId}
              </strong>{' '}
              (previous slot releases automatically).
            </span>
            <button
              type="button"
              onClick={() => setReschedulingApptId(null)}
              className="font-semibold underline whitespace-nowrap"
            >
              Cancel Reschedule
            </button>
          </div>
        );
      })()}

      {/* Main Ledger + Slot Picker Grid */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="rounded-xl border border-slate-200/80 bg-white p-5 shadow-xs dark:border-slate-800/90 dark:bg-[#0f1623] dark:shadow-none lg:col-span-7">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3 dark:border-slate-800">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              Appointments Ledger {isStaffAuthenticated ? `(${appointments.length})` : ''}
            </h2>
            {!isStaffAuthenticated && (
              <button
                type="button"
                onClick={onRequestStaffAuth}
                className="inline-flex items-center gap-1 text-xs font-semibold text-teal-700 hover:underline dark:text-teal-400"
              >
                <Lock className="h-3.5 w-3.5" />
                Staff Sign In
              </button>
            )}
          </div>

          {!isStaffAuthenticated ? (
            <div className="py-12 text-center text-xs text-slate-500 dark:text-slate-400">
              <p className="mx-auto max-w-md leading-relaxed">
                Patient names and booked schedules are hidden until Staff Desk sign-in. You can still browse open OPD slots on the right, or verify your own appointments inside the Public Patient Portal.
              </p>
              <button
                type="button"
                onClick={onRequestStaffAuth}
                className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-teal-600 dark:hover:bg-teal-500"
              >
                <Lock className="h-3.5 w-3.5" />
                Sign In to Manage Appointments
              </button>
            </div>
          ) : appointments.length === 0 ? (
            <p className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
              No appointments recorded yet.
            </p>
          ) : (
            <div className="mt-3 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-100 text-slate-500 dark:border-slate-800 dark:text-slate-400">
                    <th className="py-2 pr-3 font-medium">Reference</th>
                    <th className="py-2 pr-3 font-medium">Patient</th>
                    <th className="py-2 pr-3 font-medium">Doctor &amp; Type</th>
                    <th className="py-2 pr-3 font-medium">Date &amp; Time</th>
                    <th className="py-2 pr-3 font-medium">Status</th>
                    <th className="py-2 text-right font-medium">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {appointments.map((a) => (
                    <tr
                      key={a.id}
                      className="transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/50"
                    >
                      <td className="py-2.5 pr-3 font-mono font-semibold text-slate-900 dark:text-white">
                        {a.booking_reference}
                      </td>
                      <td className="py-2.5 pr-3 text-slate-800 dark:text-slate-200">
                        {a.patient_name}
                      </td>
                      <td className="py-2.5 pr-3">
                        <div className="text-slate-900 dark:text-slate-100">{a.doctor_name}</div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          {a.department_name} · {(a.appointment_type || 'NEW_CONSULTATION').replace('_', ' ')}
                        </div>
                      </td>
                      <td className="py-2.5 pr-3 font-mono tabular-nums text-slate-700 dark:text-slate-300">
                        {a.appointment_date} {a.appointment_time}
                      </td>
                      <td className="py-2.5 pr-3">
                        <span
                          className={`font-medium ${
                            a.status === 'CONFIRMED'
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : a.status === 'RESCHEDULED'
                              ? 'text-amber-700 dark:text-amber-400'
                              : 'text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          {a.status}
                        </span>
                      </td>
                      <td className="py-2.5 text-right whitespace-nowrap">
                        {a.status !== 'CANCELLED' && (
                          <div className="inline-flex gap-1.5">
                            <button
                              type="button"
                              onClick={() => setReschedulingApptId(a.id)}
                              className="rounded border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                            >
                              Move
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleCancel(a.id)}
                              className="rounded border border-red-200 bg-white px-2 py-1 text-[11px] font-medium text-red-700 transition-colors hover:bg-red-50 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-300 dark:hover:bg-red-950/60"
                            >
                              Cancel
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Available Slots Picker */}
        <div className="rounded-xl border border-slate-200/80 bg-white p-5 shadow-xs dark:border-slate-800/90 dark:bg-[#0f1623] dark:shadow-none lg:col-span-5">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3 dark:border-slate-800">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              Open OPD Slots ({slots.length})
            </h2>
            <Calendar className="h-4 w-4 text-slate-400 dark:text-slate-500" />
          </div>

          {!reschedulingApptId && isStaffAuthenticated && (
            <div className="mt-3 space-y-2.5">
              <div>
                <label
                  htmlFor="book-patient-select"
                  className="block text-[11px] font-medium text-slate-600 dark:text-slate-400"
                >
                  Book For Patient
                </label>
                <select
                  id="book-patient-select"
                  value={selectedPatientId}
                  onChange={(e) => setSelectedPatientId(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                >
                  {patients.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.patient_uid} — {p.full_name} ({p.phone_number})
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="book-appt-type"
                    className="block text-[11px] font-medium text-slate-600 dark:text-slate-400"
                  >
                    Appointment Type
                  </label>
                  <select
                    id="book-appt-type"
                    value={appointmentType}
                    onChange={(e) => setAppointmentType(e.target.value as AppointmentType)}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  >
                    {APPOINTMENT_TYPES.map((t) => (
                      <option key={t.value} value={t.value}>
                        {t.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label
                    htmlFor="book-reason"
                    className="block text-[11px] font-medium text-slate-600 dark:text-slate-400"
                  >
                    Visit Reason
                  </label>
                  <input
                    id="book-reason"
                    type="text"
                    placeholder="e.g. BP follow-up"
                    value={reasonForVisit}
                    onChange={(e) => setReasonForVisit(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </div>
              </div>
            </div>
          )}

          <div className="mt-3 max-h-[390px] space-y-2 overflow-y-auto pr-1">
            {slots.length === 0 ? (
              <p className="py-8 text-center text-xs text-slate-500 dark:text-slate-400">
                No open slots match your current department/doctor filter or doctor availability.
              </p>
            ) : (
              slots.map((s) => (
                <div
                  key={s.id}
                  className="flex items-center justify-between gap-2 rounded-lg border border-slate-200/90 bg-slate-50/70 px-3 py-2.5 text-xs dark:border-slate-800 dark:bg-slate-800/50"
                >
                  <div className="min-w-0">
                    <div className="truncate font-semibold text-slate-900 dark:text-slate-100">
                      {s.doctor_name}
                    </div>
                    <div className="text-slate-500 dark:text-slate-400">
                      {s.department_name} ·{' '}
                      <span className="font-mono tabular-nums">{s.slot_date}</span> ·{' '}
                      <span className="font-mono tabular-nums">{s.start_time}</span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleBookOrRescheduleSlot(s.id)}
                    className="rounded-md bg-slate-900 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-slate-800 dark:bg-teal-600 dark:hover:bg-teal-500 whitespace-nowrap shrink-0"
                  >
                    {reschedulingApptId ? 'Move Here' : isStaffAuthenticated ? 'Book' : 'Staff Book'}
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Doctor Availability & Schedule Manager */}
      <section className="rounded-xl border border-slate-200/80 bg-white p-5 shadow-xs dark:border-slate-800/90 dark:bg-[#0f1623] dark:shadow-none">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <Stethoscope className="h-4 w-4 text-teal-700 dark:text-teal-400" />
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              Specialist Availability &amp; Schedule Control
            </h2>
          </div>
          <span className="text-xs text-slate-500 dark:text-slate-400">
            Toggling a doctor offline immediately hides their slots from booking &amp; AI receptionist.
          </span>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
          {doctors.map((doc) => {
            const isEditing = editingDoctorId === doc.id;
            return (
              <div
                key={doc.id}
                className="flex flex-col justify-between rounded-lg border border-slate-200/90 bg-slate-50/50 p-3.5 text-xs dark:border-slate-800 dark:bg-slate-800/30"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="font-semibold text-slate-900 dark:text-slate-100">
                        {doc.full_name}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        {doc.department_name} · {doc.room_number} · ₹{doc.consultation_fee_inr}
                      </div>
                    </div>
                    <span
                      className={`font-mono text-[11px] font-semibold whitespace-nowrap ${
                        doc.is_available
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-amber-700 dark:text-amber-400'
                      }`}
                    >
                      {doc.is_available ? 'AVAILABLE' : 'UNAVAILABLE'}
                    </span>
                  </div>
                  <div className="mt-1.5 text-[11px] text-slate-600 dark:text-slate-300">
                    {doc.schedule_summary || 'Mon–Sat · OPD Hours'}
                  </div>
                  {!doc.is_available && doc.unavailable_reason && (
                    <div className="mt-1 text-[11px] text-amber-800 dark:text-amber-300">
                      Note: {doc.unavailable_reason}
                    </div>
                  )}
                </div>

                {isStaffAuthenticated && (
                  <div className="mt-3 border-t border-slate-200/70 pt-2.5 dark:border-slate-700/70">
                    {isEditing ? (
                      <div className="space-y-2">
                        <input
                          type="text"
                          placeholder="Schedule summary (e.g. Mon–Sat · 09:30–18:00)"
                          value={docScheduleDraft}
                          onChange={(e) => setDocScheduleDraft(e.target.value)}
                          className="w-full rounded border border-slate-300 bg-white px-2 py-1 text-[11px] text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                        />
                        {doc.is_available && (
                          <input
                            type="text"
                            placeholder="Optional unavailability reason (e.g. In OT / Leave)"
                            value={docReasonDraft}
                            onChange={(e) => setDocReasonDraft(e.target.value)}
                            className="w-full rounded border border-slate-300 bg-white px-2 py-1 text-[11px] text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                          />
                        )}
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => setEditingDoctorId(null)}
                            className="rounded border border-slate-300 px-2 py-1 text-[11px] text-slate-600 dark:border-slate-700 dark:text-slate-300"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleToggleDoctorAvailability(doc, !doc.is_available)}
                            className="rounded bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-white dark:bg-teal-600"
                          >
                            {doc.is_available ? 'Confirm Unavailable' : 'Set Available'}
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingDoctorId(doc.id);
                            setDocScheduleDraft(doc.schedule_summary || '');
                            setDocReasonDraft(doc.unavailable_reason || '');
                          }}
                          className="text-[11px] font-medium text-teal-700 hover:underline dark:text-teal-400"
                        >
                          Edit Schedule / Reason
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleToggleDoctorAvailability(doc, !doc.is_available)}
                          className={`rounded border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                            doc.is_available
                              ? 'border-amber-200 bg-amber-50 text-amber-900 hover:bg-amber-100 dark:border-amber-800/60 dark:bg-amber-950/30 dark:text-amber-300'
                              : 'border-emerald-200 bg-emerald-50 text-emerald-900 hover:bg-emerald-100 dark:border-emerald-800/60 dark:bg-emerald-950/30 dark:text-emerald-300'
                          }`}
                        >
                          {doc.is_available ? 'Mark Unavailable' : 'Mark Available'}
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* In-App Appointment Reminders */}
      <section className="rounded-xl border border-slate-200/80 bg-white p-5 shadow-xs dark:border-slate-800/90 dark:bg-[#0f1623] dark:shadow-none">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <Bell className="h-4 w-4 text-teal-700 dark:text-teal-400" />
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              In-App Appointment Reminders ({isStaffAuthenticated ? reminders.length : 'Locked'})
            </h2>
          </div>
          <span className="text-xs text-slate-500 dark:text-slate-400">
            In-App Delivery Only · External SMS / WhatsApp / Email providers are not configured
          </span>
        </div>

        {!isStaffAuthenticated ? (
          <div className="py-8 text-center text-xs text-slate-500 dark:text-slate-400">
            Sign in as Staff to issue or audit appointment reminders, or verify your Patient ID in the Public Patient Portal to see your personal reminders.
          </div>
        ) : (
          <div className="mt-4 grid grid-cols-1 gap-6 lg:grid-cols-12">
            <form onSubmit={handleIssueReminder} className="space-y-3 lg:col-span-4">
              <div>
                <label htmlFor="rem-appt-select" className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                  Target Appointment
                </label>
                <select
                  id="rem-appt-select"
                  value={reminderApptId}
                  onChange={(e) => setReminderApptId(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                >
                  {activeBookableAppointments.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.booking_reference} · {a.patient_name} ({a.appointment_date})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="rem-custom-msg" className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                  Reminder Message (Optional)
                </label>
                <textarea
                  id="rem-custom-msg"
                  rows={2}
                  placeholder="Leave blank to use default arrival & preparation reminder..."
                  value={reminderMsg}
                  onChange={(e) => setReminderMsg(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </div>
              <button
                type="submit"
                disabled={activeBookableAppointments.length === 0}
                className="w-full rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-slate-800 disabled:opacity-50 dark:bg-teal-600 dark:hover:bg-teal-500"
              >
                Send In-App Reminder
              </button>
            </form>

            <div className="space-y-2 lg:col-span-8">
              {reminders.length === 0 ? (
                <p className="py-6 text-center text-xs text-slate-500 dark:text-slate-400">
                  No reminders scheduled yet.
                </p>
              ) : (
                reminders.map((rem) => (
                  <div
                    key={rem.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200/80 bg-slate-50/60 px-3.5 py-2.5 text-xs dark:border-slate-800 dark:bg-slate-800/40"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-x-2 font-mono text-[11px] font-semibold text-slate-900 dark:text-white">
                        <span>{rem.booking_reference}</span>
                        <span className="text-slate-400">·</span>
                        <span className="font-sans">{rem.patient_name}</span>
                        <span className="text-slate-400">·</span>
                        <span
                          className={
                            rem.status === 'ACKNOWLEDGED'
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-teal-700 dark:text-teal-400'
                          }
                        >
                          {rem.status}
                        </span>
                      </div>
                      <p className="mt-0.5 text-slate-600 dark:text-slate-300">{rem.message}</p>
                    </div>
                    {rem.status !== 'ACKNOWLEDGED' ? (
                      <button
                        type="button"
                        onClick={() => void handleAcknowledgeReminder(rem.id)}
                        className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                      >
                        <CheckCircle2 className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />
                        Acknowledge
                      </button>
                    ) : (
                      <span className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
                        Confirmed
                      </span>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
