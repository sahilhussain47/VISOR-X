import { useEffect, useState, type FormEvent } from 'react';
import {
  ArrowRight,
  Bell,
  Calendar,
  CheckCircle2,
  MapPin,
  Mic,
  PhoneCall,
  ShieldAlert,
  ShieldCheck,
  Stethoscope,
} from 'lucide-react';
import {
  apiFetch,
  setInMemoryPatientToken,
  type PatientVerifyResponse,
} from '../lib/api';
import { HOSPITAL_HELPLINE_NUMBER, HOSPITAL_HELPLINE_TEL } from '../shared/hospital';
import type {
  Appointment,
  Department,
  Doctor,
  HospitalKnowledgeDoc,
  QueueRecord,
} from '../shared/types';

interface PublicPortalViewProps {
  onLaunchVoice: (initialPrompt?: string) => void;
  onNavigateTab: (tab: string) => void;
}

interface AvailableSlotItem {
  id: string;
  doctor_id: string;
  doctor_name?: string;
  department_name?: string;
  slot_date: string;
  start_time: string;
}

export function PublicPortalView({ onLaunchVoice, onNavigateTab }: PublicPortalViewProps) {
  const [departments, setDepartments] = useState<Department[]>([]);
  const [doctors, setDoctors] = useState<Doctor[]>([]);
  const [queues, setQueues] = useState<QueueRecord[]>([]);
  const [knowledge, setKnowledge] = useState<HospitalKnowledgeDoc[]>([]);
  const [selectedDept, setSelectedDept] = useState<string>('ALL');
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Patient self-verification & private portal state
  const [verifyUid, setVerifyUid] = useState('');
  const [verifyPhone, setVerifyPhone] = useState('');
  const [verifying, setVerifying] = useState(false);
  const [verifyError, setVerifyError] = useState<string | null>(null);
  const [verifyBanner, setVerifyBanner] = useState<string | null>(null);
  const [verifiedData, setVerifiedData] = useState<PatientVerifyResponse | null>(null);
  const [rescheduleApptId, setRescheduleApptId] = useState<string | null>(null);
  const [openSlots, setOpenSlots] = useState<AvailableSlotItem[]>([]);

  useEffect(() => {
    let active = true;
    Promise.all([
      apiFetch<{ departments: Department[] }>('/api/departments'),
      apiFetch<{ doctors: Doctor[] }>('/api/doctors'),
      apiFetch<{ queues: QueueRecord[] }>('/api/queue/all'),
      apiFetch<{ knowledge: HospitalKnowledgeDoc[] }>('/api/supervisor'),
    ])
      .then(([dRes, docRes, qRes, supRes]) => {
        if (!active) return;
        setDepartments(dRes.departments);
        setDoctors(docRes.doctors);
        setQueues(qRes.queues);
        setKnowledge(supRes.knowledge.filter((k) => k.approval_status === 'APPROVED'));
      })
      .catch((err) => {
        if (active) {
          setErrorMsg(err instanceof Error ? err.message : 'Unable to load hospital portal data');
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  async function refreshVerifiedSession(uid: string, phone: string) {
    const res = await apiFetch<PatientVerifyResponse>('/api/patients/verify', {
      method: 'POST',
      body: JSON.stringify({ patient_uid: uid, phone_number: phone }),
    });
    setInMemoryPatientToken(res.patientToken);
    setVerifiedData(res);
  }

  async function handleVerifyPatient(e: FormEvent) {
    e.preventDefault();
    setVerifyError(null);
    setVerifyBanner(null);
    setVerifying(true);
    try {
      await refreshVerifiedSession(verifyUid.trim(), verifyPhone.trim());
    } catch (err) {
      setVerifyError(err instanceof Error ? err.message : 'Unable to verify patient record');
    } finally {
      setVerifying(false);
    }
  }

  async function handleOpenSelfReschedule(appt: Appointment) {
    setVerifyError(null);
    setVerifyBanner(null);
    setRescheduleApptId(appt.id);
    try {
      const dept = appt.department_name ? `?department=${encodeURIComponent(appt.department_name)}` : '';
      const res = await apiFetch<{ slots: AvailableSlotItem[] }>(
        `/api/appointments/available-slots${dept}`
      );
      setOpenSlots(res.slots);
    } catch (err) {
      setVerifyError(err instanceof Error ? err.message : 'Unable to load alternative slots');
    }
  }

  async function handleSelfRescheduleSlot(slotId: string) {
    if (!rescheduleApptId || !verifiedData) return;
    setVerifyError(null);
    setVerifyBanner(null);
    try {
      const res = await apiFetch<{ appointment: Appointment }>(
        `/api/appointments/${rescheduleApptId}`,
        {
          method: 'PUT',
          body: JSON.stringify({ new_slot_id: slotId }),
        }
      );
      setRescheduleApptId(null);
      setOpenSlots([]);
      setVerifyBanner(
        `Updated appointment ${res.appointment.booking_reference} to ${res.appointment.appointment_date} at ${res.appointment.appointment_time}.`
      );
      await refreshVerifiedSession(verifiedData.patient.patient_uid, verifiedData.patient.phone_number);
    } catch (err) {
      setVerifyError(err instanceof Error ? err.message : 'Unable to reschedule appointment');
    }
  }

  async function handleSelfAckReminder(reminderId: string) {
    if (!verifiedData) return;
    setVerifyError(null);
    try {
      await apiFetch(`/api/reminders/${reminderId}/acknowledge`, { method: 'POST' });
      await refreshVerifiedSession(verifiedData.patient.patient_uid, verifiedData.patient.phone_number);
    } catch (err) {
      setVerifyError(err instanceof Error ? err.message : 'Unable to acknowledge reminder');
    }
  }

  function handleSignOutPatient() {
    setInMemoryPatientToken(null);
    setVerifiedData(null);
    setRescheduleApptId(null);
    setOpenSlots([]);
    setVerifyBanner(null);
    setVerifyError(null);
  }

  const filteredDoctors =
    selectedDept === 'ALL'
      ? doctors
      : doctors.filter((d) => d.department_id === selectedDept);

  return (
    <div className="space-y-9">
      {errorMsg && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-900 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-200">
          {errorMsg}
        </div>
      )}

      {/* Hero Split */}
      <section className="grid grid-cols-1 items-stretch gap-7 rounded-2xl border border-slate-200/80 bg-gradient-to-br from-white via-white to-teal-50/40 p-6 shadow-xs dark:border-slate-800/90 dark:from-[#0f1623] dark:via-[#0f1623] dark:to-teal-950/20 dark:shadow-none lg:grid-cols-12 lg:p-8">
        <div className="flex flex-col justify-between gap-6 lg:col-span-7">
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs font-medium text-slate-500 dark:text-slate-400">
              <span className="whitespace-nowrap">Aarya Multi-Specialty Hospital</span>
              <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">/</span>
              <span className="whitespace-nowrap">24x7 Autonomous Voice Desk</span>
              <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">/</span>
              <a
                href={HOSPITAL_HELPLINE_TEL}
                className="inline-flex items-center gap-1 font-mono font-semibold text-teal-700 hover:underline dark:text-teal-400 whitespace-nowrap"
              >
                <PhoneCall className="h-3 w-3" />
                Helpline {HOSPITAL_HELPLINE_NUMBER}
              </a>
            </div>

            <h1 className="max-w-2xl text-3xl font-bold leading-[1.12] text-slate-900 dark:text-white sm:text-[2.35rem] [text-wrap:balance]">
              Autonomous Voice Front Desk for Every Step of the Patient Journey
            </h1>

            <p className="max-w-xl text-[15px] leading-relaxed text-slate-600 dark:text-slate-300">
              Speak naturally in English, Hindi, or mixed Hinglish to register as a new patient,
              verify an existing visit, check live OPD queues, reschedule slots, or escalate urgent
              symptoms directly to on-duty clinical staff.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => onLaunchVoice()}
              className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-4 py-2.5 text-[13px] font-semibold text-white shadow-xs transition-colors hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 whitespace-nowrap shrink-0"
            >
              <Mic className="h-4 w-4 text-teal-100" />
              Speak to AI Receptionist
            </button>
            <button
              type="button"
              onClick={() =>
                onLaunchVoice('Hello, I am a new patient. I want to book an appointment with a cardiologist.')
              }
              className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-[13px] font-medium text-slate-800 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
            >
              Try Cardiology Demo
              <ArrowRight className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" />
            </button>
            <button
              type="button"
              onClick={() => onNavigateTab('appointments')}
              className="inline-flex items-center gap-1.5 rounded-lg px-3 py-2.5 text-[13px] font-semibold text-teal-700 transition-colors hover:bg-teal-50 dark:text-teal-300 dark:hover:bg-teal-950/50 whitespace-nowrap shrink-0"
            >
              Slot Calendar
            </button>
          </div>

          <div className="flex items-start gap-2.5 rounded-lg border border-amber-200/80 bg-amber-50/60 px-3.5 py-2.5 text-xs leading-relaxed text-amber-900 dark:border-amber-800/60 dark:bg-amber-950/30 dark:text-amber-200">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-700 dark:text-amber-400" />
            <p>
              VISOR-X is an administrative operations coordinator and never diagnoses or prescribes
              medication. For medical emergencies, call 112 / 108 or visit Gate 1 Emergency Desk
              immediately.
            </p>
          </div>
        </div>

        <div className="lg:col-span-5">
          <div className="relative h-64 w-full overflow-hidden rounded-xl border border-slate-200/90 bg-slate-100 dark:border-slate-800 dark:bg-slate-800 lg:h-full lg:min-h-[330px]">
            <img
              src="/src/assets/images/hospital_atrium_hero_1796927007077.jpg"
              alt="Aarya Multi-Specialty Hospital reception atrium"
              referrerPolicy="no-referrer"
              className="h-full w-full object-cover"
            />
            <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-slate-950/90 via-slate-950/50 to-transparent p-5 text-white">
              <p className="font-mono text-[11px] font-semibold uppercase tracking-wider text-teal-300">
                24x7 Automated &amp; Staffed Triage
              </p>
              <p className="mt-0.5 font-display text-sm font-semibold">
                Gate 1 Reception Atrium · Ground Floor OPD Block
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Verified Patient Self-Service Lookup */}
      <section className="rounded-xl border border-slate-200/80 bg-white p-6 shadow-xs dark:border-slate-800/90 dark:bg-[#0f1623] dark:shadow-none">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-4 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <ShieldCheck className="h-5 w-5 text-teal-700 dark:text-teal-400" />
            <div>
              <h2 className="text-lg font-semibold text-slate-900 dark:text-white">
                Verified Patient Access — My Appointments, History &amp; Reminders
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Enter your Patient ID and registered phone number to view only your records, reschedule visits, or acknowledge in-app reminders.
              </p>
            </div>
          </div>
          {verifiedData && (
            <button
              type="button"
              onClick={handleSignOutPatient}
              className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              Sign Out Patient View
            </button>
          )}
        </div>

        {!verifiedData ? (
          <form onSubmit={handleVerifyPatient} className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-12">
            <div className="sm:col-span-4">
              <label htmlFor="portal-verify-uid" className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                Patient ID
              </label>
              <input
                id="portal-verify-uid"
                type="text"
                required
                placeholder="e.g. PAT-1001"
                value={verifyUid}
                onChange={(e) => setVerifyUid(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>
            <div className="sm:col-span-5">
              <label htmlFor="portal-verify-phone" className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                Registered 10-Digit Phone
              </label>
              <input
                id="portal-verify-phone"
                type="text"
                required
                placeholder="e.g. 9876543210"
                value={verifyPhone}
                onChange={(e) => setVerifyPhone(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>
            <div className="flex items-end sm:col-span-3">
              <button
                type="submit"
                disabled={verifying}
                className="w-full rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-slate-800 disabled:opacity-60 dark:bg-teal-600 dark:hover:bg-teal-500"
              >
                {verifying ? 'Verifying...' : 'Verify & View My Records'}
              </button>
            </div>
          </form>
        ) : (
          <div className="mt-4 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-teal-200/80 bg-teal-50/50 px-4 py-3 text-xs dark:border-teal-800/60 dark:bg-teal-950/30">
              <div>
                <span className="font-mono font-bold text-teal-800 dark:text-teal-300">
                  {verifiedData.patient.patient_uid}
                </span>{' '}
                ·{' '}
                <span className="font-semibold text-slate-900 dark:text-white">
                  {verifiedData.patient.full_name}
                </span>{' '}
                · Age {verifiedData.patient.age ?? 'N/A'} · {verifiedData.patient.preferred_language}
              </div>
              <span className="font-mono text-[11px] text-slate-600 dark:text-slate-300">
                Verified Phone: {verifiedData.patient.phone_number}
              </span>
            </div>

            {verifyBanner && (
              <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs text-emerald-900 dark:border-emerald-800/60 dark:bg-emerald-950/40 dark:text-emerald-200">
                {verifyBanner}
              </div>
            )}

            <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
              <div className="space-y-2.5">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200">
                  <Calendar className="h-3.5 w-3.5 text-teal-700 dark:text-teal-400" />
                  My Appointments ({verifiedData.appointments.length})
                </div>
                {verifiedData.appointments.map((a) => (
                  <div
                    key={a.id}
                    className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 text-xs dark:border-slate-800 dark:bg-slate-800/40"
                  >
                    <div className="flex items-center justify-between font-mono font-semibold text-slate-900 dark:text-white">
                      <span>{a.booking_reference}</span>
                      <span className="text-teal-700 dark:text-teal-400">{a.status}</span>
                    </div>
                    <div className="mt-1 text-slate-700 dark:text-slate-200">
                      {a.doctor_name} ({a.department_name}) · {a.appointment_date} at {a.appointment_time}
                    </div>
                    <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                      {(a.appointment_type || 'NEW_CONSULTATION').replace('_', ' ')} · {a.reason_for_visit}
                    </div>
                    {a.status !== 'CANCELLED' && a.status !== 'COMPLETED' && (
                      <div className="mt-2">
                        <button
                          type="button"
                          onClick={() => void handleOpenSelfReschedule(a)}
                          className="rounded border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                        >
                          Reschedule Slot
                        </button>
                      </div>
                    )}
                  </div>
                ))}

                {rescheduleApptId && (
                  <div className="rounded-lg border border-amber-200 bg-amber-50/60 p-3 text-xs dark:border-amber-800/60 dark:bg-amber-950/30">
                    <div className="flex items-center justify-between font-semibold text-amber-900 dark:text-amber-200">
                      <span>Select Replacement Slot</span>
                      <button
                        type="button"
                        onClick={() => {
                          setRescheduleApptId(null);
                          setOpenSlots([]);
                        }}
                        className="underline"
                      >
                        Cancel
                      </button>
                    </div>
                    <div className="mt-2 max-h-40 space-y-1.5 overflow-y-auto">
                      {openSlots.slice(0, 8).map((slot) => (
                        <div
                          key={slot.id}
                          className="flex items-center justify-between rounded bg-white px-2.5 py-1.5 dark:bg-slate-900"
                        >
                          <span className="font-mono text-[11px]">
                            {slot.doctor_name} · {slot.slot_date} {slot.start_time}
                          </span>
                          <button
                            type="button"
                            onClick={() => void handleSelfRescheduleSlot(slot.id)}
                            className="rounded bg-teal-700 px-2 py-0.5 text-[11px] font-semibold text-white hover:bg-teal-800"
                          >
                            Confirm
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              <div className="space-y-4">
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs font-semibold text-slate-800 dark:text-slate-200">
                    <span className="inline-flex items-center gap-1.5">
                      <Bell className="h-3.5 w-3.5 text-teal-700 dark:text-teal-400" />
                      My In-App Reminders ({verifiedData.reminders.length})
                    </span>
                    <span className="text-[11px] font-normal text-slate-500 dark:text-slate-400">
                      In-app only
                    </span>
                  </div>
                  {verifiedData.reminders.length === 0 ? (
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      No upcoming reminders.
                    </p>
                  ) : (
                    verifiedData.reminders.map((rem) => (
                      <div
                        key={rem.id}
                        className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50/70 p-2.5 text-xs dark:border-slate-800 dark:bg-slate-800/40"
                      >
                        <div className="min-w-0">
                          <div className="font-mono text-[11px] font-semibold text-slate-900 dark:text-white">
                            {rem.booking_reference} · {rem.status}
                          </div>
                          <p className="text-[11px] text-slate-600 dark:text-slate-300">{rem.message}</p>
                        </div>
                        {rem.status !== 'ACKNOWLEDGED' && (
                          <button
                            type="button"
                            onClick={() => void handleSelfAckReminder(rem.id)}
                            className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 whitespace-nowrap"
                          >
                            <CheckCircle2 className="h-3 w-3 text-emerald-600" />
                            Acknowledge
                          </button>
                        )}
                      </div>
                    ))
                  )}
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="rounded-lg border border-slate-200/80 p-3 text-xs dark:border-slate-800">
                    <div className="font-semibold text-slate-800 dark:text-slate-200">
                      Billing ({verifiedData.billing_records.length})
                    </div>
                    {verifiedData.billing_records.length === 0 ? (
                      <p className="mt-1 text-slate-500">No invoices.</p>
                    ) : (
                      verifiedData.billing_records.map((b) => (
                        <div key={b.id} className="mt-1.5 font-mono text-[11px] text-slate-600 dark:text-slate-300">
                          {b.invoice_number}: ₹{b.amount_inr} ({b.payment_status})
                        </div>
                      ))
                    )}
                  </div>
                  <div className="rounded-lg border border-slate-200/80 p-3 text-xs dark:border-slate-800">
                    <div className="font-semibold text-slate-800 dark:text-slate-200">
                      Lab Reports ({verifiedData.reports.length})
                    </div>
                    {verifiedData.reports.length === 0 ? (
                      <p className="mt-1 text-slate-500">No reports.</p>
                    ) : (
                      verifiedData.reports.map((r) => (
                        <div key={r.id} className="mt-1.5 text-[11px] text-slate-600 dark:text-slate-300">
                          <span className="font-semibold">{r.test_name}</span> — {r.status}
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {verifyError && (
          <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2 text-xs text-amber-900 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-200">
            {verifyError}
          </div>
        )}
      </section>

      {/* Live OPD Queue Snapshot */}
      <section className="space-y-3.5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-xl font-semibold text-slate-900 dark:text-white">
            Live Outpatient Queue Snapshot
          </h2>
          <span className="text-xs text-slate-500 dark:text-slate-400">
            Hospital Telemetry · Updated live
          </span>
        </div>

        {loading ? (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {[1, 2, 3, 4].map((i) => (
              <div
                key={i}
                className="h-24 animate-pulse rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#0f1623]"
              />
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {queues.map((q) => (
              <div
                key={q.id}
                className="flex flex-col justify-between rounded-xl border border-slate-200/80 bg-white p-4 shadow-xs transition-colors hover:border-teal-500/40 dark:border-slate-800/90 dark:bg-[#0f1623] dark:shadow-none dark:hover:border-teal-500/40"
              >
                <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                  <span className="truncate font-semibold text-slate-700 dark:text-slate-200">
                    {q.department_name}
                  </span>
                  <span className="shrink-0 tabular-nums">Wait ~{q.estimated_wait_minutes} min</span>
                </div>
                <div className="mt-3 flex items-baseline justify-between">
                  <span className="font-mono text-2xl font-bold text-slate-900 tabular-nums dark:text-white">
                    {q.current_token}
                  </span>
                  <span className="text-xs font-semibold text-teal-700 tabular-nums dark:text-teal-400">
                    {q.waiting_count} waiting
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Specialist Directory */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-xl font-semibold text-slate-900 dark:text-white">
              Departments &amp; Specialists
            </h2>
            <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
              Live specialist availability connected directly to OPD slot scheduling.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1 rounded-lg border border-slate-200/80 bg-slate-100/90 p-1 dark:border-slate-800 dark:bg-[#0c121d]">
            <button
              type="button"
              onClick={() => setSelectedDept('ALL')}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                selectedDept === 'ALL'
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-teal-300'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
              }`}
            >
              All Specialties
            </button>
            {departments.map((dept) => (
              <button
                key={dept.id}
                type="button"
                onClick={() => setSelectedDept(dept.id)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  selectedDept === dept.id
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-teal-300'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                }`}
              >
                {dept.name}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {filteredDoctors.map((doc) => (
            <div
              key={doc.id}
              className="flex flex-col justify-between rounded-xl border border-slate-200/80 bg-white p-5 shadow-xs transition-colors hover:border-teal-500/40 dark:border-slate-800/90 dark:bg-[#0f1623] dark:shadow-none dark:hover:border-teal-500/40"
            >
              <div className="flex items-start gap-4">
                {doc.avatar_url ? (
                  <img
                    src={doc.avatar_url}
                    alt={doc.full_name}
                    referrerPolicy="no-referrer"
                    className="h-14 w-14 shrink-0 rounded-lg border border-slate-200 object-cover dark:border-slate-700"
                  />
                ) : (
                  <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-slate-100 text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-teal-300">
                    <Stethoscope className="h-6 w-6" />
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                    <span className="truncate font-medium">
                      {doc.department_name} · {doc.room_number}
                    </span>
                    <span
                      className={`font-mono text-[11px] font-semibold whitespace-nowrap ${
                        doc.is_available
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-amber-700 dark:text-amber-400'
                      }`}
                    >
                      {doc.is_available ? 'Available' : 'Unavailable'}
                    </span>
                  </div>
                  <h3 className="mt-0.5 truncate font-display text-base font-semibold text-slate-900 dark:text-white">
                    {doc.full_name}
                  </h3>
                  <p className="text-xs font-medium text-slate-600 dark:text-slate-300">
                    {doc.specialisation}
                  </p>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    {doc.qualification} · {doc.languages.join(', ')}
                  </p>
                  <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                    {doc.schedule_summary || 'Mon–Sat · OPD Hours'}
                    {!doc.is_available && doc.unavailable_reason
                      ? ` · ${doc.unavailable_reason}`
                      : ''}
                  </p>
                </div>
              </div>

              <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3.5 dark:border-slate-800">
                <span className="font-mono text-sm font-semibold text-slate-900 tabular-nums dark:text-slate-100">
                  ₹{doc.consultation_fee_inr} OPD Fee
                </span>
                <button
                  type="button"
                  onClick={() =>
                    onLaunchVoice(
                      doc.is_available
                        ? `Check available appointment slots for ${doc.full_name} in ${doc.department_name} tomorrow.`
                        : `I wanted to see ${doc.full_name} in ${doc.department_name}, please check which other specialist is available.`
                    )
                  }
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700 whitespace-nowrap shrink-0"
                >
                  <PhoneCall className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
                  {doc.is_available ? 'Book via AI' : 'Find Alternative'}
                </button>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Approved Patient Guidelines */}
      <section className="space-y-4 border-t border-slate-200/80 pt-7 dark:border-slate-800/80">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h2 className="text-xl font-semibold text-slate-900 dark:text-white">
              Approved Preparation &amp; Visiting Information
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Verified by Aarya Multi-Specialty Hospital administration — retrieved verbatim by VISOR-X.
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
            <MapPin className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
            Gate 1, Aarya Health Campus · Basement B1/B2 Valet
          </span>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {knowledge.slice(0, 6).map((doc) => (
            <div
              key={doc.id}
              className="rounded-xl border border-slate-200/80 bg-white p-5 shadow-xs dark:border-slate-800/90 dark:bg-[#0f1623] dark:shadow-none"
            >
              <div className="flex items-center justify-between text-[11px] font-medium text-slate-500 dark:text-slate-400">
                <span className="uppercase tracking-wider">{doc.category.replace('_', ' ')}</span>
                <span className="font-mono">{doc.doc_code}</span>
              </div>
              <h3 className="mt-1.5 font-display text-[15px] font-semibold text-slate-900 dark:text-slate-100">
                {doc.title}
              </h3>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                {doc.content}
              </p>
            </div>
          ))}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
          <span>Demo Returning Patient ID: PAT-1001 (Rohan Verma · 9876543210)</span>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono">
            <a
              href={HOSPITAL_HELPLINE_TEL}
              className="font-semibold text-teal-700 hover:underline dark:text-teal-400"
            >
              24x7 Helpline: {HOSPITAL_HELPLINE_NUMBER}
            </a>
            <span aria-hidden="true">·</span>
            <span>OPD Hours 08:00 – 20:00 · Emergency 24x7</span>
          </div>
        </div>
      </section>
    </div>
  );
}
