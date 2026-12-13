import { useEffect, useState, type FormEvent } from 'react';
import { Lock, Pencil, Search, UserPlus, X } from 'lucide-react';
import { apiFetch } from '../lib/api';
import type {
  Appointment,
  AppointmentReminder,
  BillingRecord,
  LabReport,
  Patient,
} from '../shared/types';

interface PatientsViewProps {
  isStaffAuthenticated: boolean;
  onRequestStaffAuth: () => void;
}

const BLOOD_GROUPS = ['', 'O+', 'O-', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-'];
const GENDERS: Array<NonNullable<Patient['gender']>> = [
  'Male',
  'Female',
  'Other',
  'Prefer not to say',
];

export function PatientsView({
  isStaffAuthenticated,
  onRequestStaffAuth,
}: PatientsViewProps) {
  const [patients, setPatients] = useState<Patient[]>([]);
  const [query, setQuery] = useState('');
  const [loadingList, setLoadingList] = useState(false);
  const [selected, setSelected] = useState<Patient | null>(null);
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [billing, setBilling] = useState<BillingRecord[]>([]);
  const [reports, setReports] = useState<LabReport[]>([]);
  const [reminders, setReminders] = useState<AppointmentReminder[]>([]);

  const [showAdd, setShowAdd] = useState(false);
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [age, setAge] = useState('');
  const [dob, setDob] = useState('');
  const [gender, setGender] = useState<NonNullable<Patient['gender']>>('Prefer not to say');
  const [lang, setLang] = useState('English');
  const [bloodGroup, setBloodGroup] = useState('');
  const [emergencyContact, setEmergencyContact] = useState('');

  const [editing, setEditing] = useState(false);
  const [editName, setEditName] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editAge, setEditAge] = useState('');
  const [editDob, setEditDob] = useState('');
  const [editGender, setEditGender] = useState<NonNullable<Patient['gender']>>('Prefer not to say');
  const [editLang, setEditLang] = useState('English');
  const [editBloodGroup, setEditBloodGroup] = useState('');
  const [editEmergencyContact, setEditEmergencyContact] = useState('');

  const [formMsg, setFormMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  async function loadPatients(q = '') {
    if (!isStaffAuthenticated) return;
    setLoadingList(true);
    try {
      setErrorMsg(null);
      const res = await apiFetch<{ patients: Patient[] }>(
        `/api/patients${q ? `?q=${encodeURIComponent(q)}` : ''}`
      );
      setPatients(res.patients);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load patients');
    } finally {
      setLoadingList(false);
    }
  }

  useEffect(() => {
    if (isStaffAuthenticated) {
      void loadPatients();
    } else {
      setPatients([]);
      setSelected(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isStaffAuthenticated]);

  function populateEditForm(p: Patient) {
    setEditName(p.full_name);
    setEditPhone(p.phone_number);
    setEditAge(p.age !== null && p.age !== undefined ? String(p.age) : '');
    setEditDob(p.date_of_birth || '');
    setEditGender(p.gender || 'Prefer not to say');
    setEditLang(p.preferred_language || 'English');
    setEditBloodGroup(p.blood_group || '');
    setEditEmergencyContact(p.emergency_contact_phone || '');
  }

  async function selectPatient(p: Patient) {
    setSelected(p);
    setEditing(false);
    populateEditForm(p);
    setErrorMsg(null);
    try {
      const [detail, billRes, repRes] = await Promise.all([
        apiFetch<{
          patient: Patient;
          appointments: Appointment[];
          reminders?: AppointmentReminder[];
        }>(`/api/patients/${p.id}`),
        apiFetch<{ billing_records: BillingRecord[] }>(`/api/billing/${p.id}`),
        apiFetch<{ reports: LabReport[] }>(`/api/reports/${p.id}`),
      ]);
      setSelected(detail.patient);
      populateEditForm(detail.patient);
      setAppointments(detail.appointments);
      setReminders(detail.reminders ?? []);
      setBilling(billRes.billing_records);
      setReports(repRes.reports);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load patient details');
    }
  }

  async function handleRegister(e: FormEvent) {
    e.preventDefault();
    setFormMsg(null);
    setErrorMsg(null);
    if (!age.trim() && !dob.trim()) {
      setErrorMsg('Provide either patient age or date of birth.');
      return;
    }
    try {
      const res = await apiFetch<{ patient: Patient; created: boolean }>('/api/patients', {
        method: 'POST',
        body: JSON.stringify({
          full_name: fullName.trim(),
          phone_number: phone.trim(),
          age: age.trim() ? Number(age) : null,
          date_of_birth: dob.trim() || null,
          gender,
          preferred_language: lang,
          blood_group: bloodGroup || null,
          emergency_contact_phone: emergencyContact.trim() || null,
        }),
      });
      setFormMsg(
        res.created
          ? `Registered ${res.patient.patient_uid} (${res.patient.full_name}).`
          : `Matched existing record ${res.patient.patient_uid} to prevent duplicate registration.`
      );
      setFullName('');
      setPhone('');
      setAge('');
      setDob('');
      setGender('Prefer not to say');
      setBloodGroup('');
      setEmergencyContact('');
      setShowAdd(false);
      await loadPatients(query);
      await selectPatient(res.patient);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Registration failed');
    }
  }

  async function handleUpdatePatient(e: FormEvent) {
    e.preventDefault();
    if (!selected) return;
    setFormMsg(null);
    setErrorMsg(null);
    try {
      const res = await apiFetch<{ patient: Patient }>(`/api/patients/${selected.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          full_name: editName.trim(),
          phone_number: editPhone.trim(),
          age: editAge.trim() ? Number(editAge) : undefined,
          date_of_birth: editDob.trim() || null,
          gender: editGender,
          preferred_language: editLang,
          blood_group: editBloodGroup || null,
          emergency_contact_phone: editEmergencyContact.trim() || null,
        }),
      });
      setSelected(res.patient);
      populateEditForm(res.patient);
      setEditing(false);
      setFormMsg(`Updated profile for ${res.patient.patient_uid} (${res.patient.full_name}).`);
      await loadPatients(query);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to update patient profile');
    }
  }

  if (!isStaffAuthenticated) {
    return (
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white">Patient Management</h1>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Role-restricted patient registry, intake demographics, appointment history, billing, and lab reports.
          </p>
        </div>

        <div className="rounded-xl border border-slate-200/80 bg-white p-8 text-center shadow-xs dark:border-slate-800/90 dark:bg-[#0f1623] dark:shadow-none">
          <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-lg bg-slate-900 text-teal-400 dark:bg-teal-500/15 dark:text-teal-300">
            <Lock className="h-5 w-5" />
          </div>
          <h2 className="mt-3 font-display text-lg font-bold text-slate-900 dark:text-white">
            Staff Desk Authentication Required
          </h2>
          <p className="mx-auto mt-1 max-w-md text-xs leading-relaxed text-slate-500 dark:text-slate-400">
            Patient records and medical visit histories are strictly protected. Sign in as authorized hospital staff to register, search, inspect, or edit patient files. Patients can verify their own history from the Public Patient Portal.
          </p>
          <button
            type="button"
            onClick={onRequestStaffAuth}
            className="mt-5 inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-slate-800 dark:bg-teal-600 dark:hover:bg-teal-500"
          >
            <Lock className="h-3.5 w-3.5" />
            Sign In as Staff
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white">Patient Management</h1>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Search verified patient records, register new intakes with duplicate prevention, and review visit history.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowAdd((s) => !s)}
          className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-slate-800 dark:bg-teal-600 dark:hover:bg-teal-500 whitespace-nowrap shrink-0"
        >
          {showAdd ? <X className="h-4 w-4" /> : <UserPlus className="h-4 w-4" />}
          {showAdd ? 'Close Registration Form' : 'Register New Patient'}
        </button>
      </div>

      {showAdd && (
        <form
          onSubmit={handleRegister}
          className="space-y-4 rounded-xl border border-slate-200/80 bg-white p-5 shadow-xs dark:border-slate-800/90 dark:bg-[#0f1623] dark:shadow-none"
        >
          <div className="border-b border-slate-100 pb-2.5 dark:border-slate-800">
            <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
              New Patient Registration
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Captures validated demographics and automatically checks phone + name to prevent duplicates.
            </p>
          </div>
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label htmlFor="reg-fullname" className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                Full Name *
              </label>
              <input
                id="reg-fullname"
                type="text"
                required
                placeholder="e.g. Anjali Nair"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>
            <div>
              <label htmlFor="reg-phone" className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                10-digit Phone *
              </label>
              <input
                id="reg-phone"
                type="text"
                required
                placeholder="9876543210"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-mono text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>
            <div>
              <label htmlFor="reg-age" className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                Age (or provide DOB)
              </label>
              <input
                id="reg-age"
                type="number"
                min={1}
                max={120}
                placeholder="Years"
                value={age}
                onChange={(e) => setAge(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>
            <div>
              <label htmlFor="reg-dob" className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                Date of Birth
              </label>
              <input
                id="reg-dob"
                type="date"
                value={dob}
                onChange={(e) => setDob(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>
            <div>
              <label htmlFor="reg-gender" className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                Gender
              </label>
              <select
                id="reg-gender"
                value={gender}
                onChange={(e) => setGender(e.target.value as NonNullable<Patient['gender']>)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                {GENDERS.map((g) => (
                  <option key={g} value={g}>
                    {g}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="reg-lang" className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                Preferred Language
              </label>
              <select
                id="reg-lang"
                value={lang}
                onChange={(e) => setLang(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                <option value="English">English</option>
                <option value="Hindi">Hindi</option>
                <option value="Hinglish">Hinglish</option>
              </select>
            </div>
            <div>
              <label htmlFor="reg-blood" className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                Blood Group
              </label>
              <select
                id="reg-blood"
                value={bloodGroup}
                onChange={(e) => setBloodGroup(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                <option value="">Not specified</option>
                {BLOOD_GROUPS.filter(Boolean).map((bg) => (
                  <option key={bg} value={bg}>
                    {bg}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="reg-ec" className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                Emergency Contact Phone
              </label>
              <input
                id="reg-ec"
                type="text"
                placeholder="Optional 10-digit"
                value={emergencyContact}
                onChange={(e) => setEmergencyContact(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-mono text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              className="rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 whitespace-nowrap"
            >
              Save Patient Record
            </button>
          </div>
        </form>
      )}

      {errorMsg && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-900 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-200">
          {errorMsg}
        </div>
      )}

      {formMsg && (
        <div className="rounded-lg border border-teal-200 bg-teal-50 px-4 py-2.5 text-xs text-teal-900 dark:border-teal-800/60 dark:bg-teal-950/40 dark:text-teal-200">
          {formMsg}
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="rounded-xl border border-slate-200/80 bg-white p-5 shadow-xs dark:border-slate-800/90 dark:bg-[#0f1623] dark:shadow-none lg:col-span-7">
          <div className="flex items-center gap-2 border-b border-slate-100 pb-3 dark:border-slate-800">
            <Search className="h-4 w-4 text-slate-400 dark:text-slate-500" />
            <input
              type="text"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                void loadPatients(e.target.value);
              }}
              placeholder="Search by Patient UID (PAT-1001), name, or phone..."
              aria-label="Search patients"
              className="w-full bg-transparent text-sm text-slate-900 focus:outline-none dark:text-slate-100 dark:placeholder:text-slate-500"
            />
          </div>

          <div className="mt-3 overflow-x-auto">
            {loadingList ? (
              <div className="space-y-2 py-4">
                {[1, 2, 3].map((n) => (
                  <div key={n} className="h-9 animate-pulse rounded bg-slate-100 dark:bg-slate-800/60" />
                ))}
              </div>
            ) : patients.length === 0 ? (
              <p className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
                No registered patients matched your filter.
              </p>
            ) : (
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-100 text-slate-500 dark:border-slate-800 dark:text-slate-400">
                    <th className="py-2 pr-3 font-medium">Patient UID</th>
                    <th className="py-2 pr-3 font-medium">Name</th>
                    <th className="py-2 pr-3 font-medium">Phone</th>
                    <th className="py-2 pr-3 font-medium">Age / Gender</th>
                    <th className="py-2 text-right font-medium">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {patients.map((p) => (
                    <tr
                      key={p.id}
                      className={`transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/50 ${
                        selected?.id === p.id ? 'bg-slate-50 dark:bg-slate-800/40' : ''
                      }`}
                    >
                      <td className="py-2.5 pr-3 font-mono font-semibold text-teal-700 dark:text-teal-400">
                        {p.patient_uid}
                      </td>
                      <td className="py-2.5 pr-3 font-medium text-slate-900 dark:text-slate-100">
                        {p.full_name}
                      </td>
                      <td className="py-2.5 pr-3 font-mono text-slate-600 dark:text-slate-300">
                        {p.phone_number}
                      </td>
                      <td className="py-2.5 pr-3 text-slate-600 dark:text-slate-300">
                        <span className="font-mono tabular-nums">{p.age ?? '—'}</span>
                        {p.gender ? ` · ${p.gender}` : ''}
                      </td>
                      <td className="py-2.5 text-right">
                        <button
                          type="button"
                          onClick={() => void selectPatient(p)}
                          className="rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                        >
                          Inspect
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200/80 bg-white p-5 shadow-xs dark:border-slate-800/90 dark:bg-[#0f1623] dark:shadow-none lg:col-span-5">
          {!selected ? (
            <div className="py-12 text-center text-xs text-slate-500 dark:text-slate-400">
              Select a patient row to view demographics, appointments, reminders, billing invoices, and diagnostic report status.
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3 dark:border-slate-800">
                <div>
                  <div className="font-mono text-xs text-teal-700 dark:text-teal-400">
                    {selected.patient_uid}
                  </div>
                  <h2 className="text-lg font-bold text-slate-900 dark:text-white">
                    {selected.full_name}
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Phone {selected.phone_number} · Age {selected.age ?? 'N/A'}
                    {selected.gender ? ` · ${selected.gender}` : ''} · {selected.preferred_language}
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                    {selected.date_of_birth ? `DOB ${selected.date_of_birth} · ` : ''}
                    Blood {selected.blood_group || 'Not recorded'}
                    {selected.emergency_contact_phone
                      ? ` · ICE ${selected.emergency_contact_phone}`
                      : ''}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setEditing((v) => !v)}
                  className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 whitespace-nowrap"
                >
                  <Pencil className="h-3 w-3" />
                  {editing ? 'Cancel Edit' : 'Edit Profile'}
                </button>
              </div>

              {editing && (
                <form
                  onSubmit={handleUpdatePatient}
                  className="space-y-2.5 rounded-lg border border-slate-200 bg-slate-50/80 p-3 text-xs dark:border-slate-700 dark:bg-slate-800/40"
                >
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="text"
                      required
                      aria-label="Edit Full Name"
                      value={editName}
                      onChange={(e) => setEditName(e.target.value)}
                      className="rounded border border-slate-300 bg-white px-2.5 py-1.5 text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                    />
                    <input
                      type="text"
                      required
                      aria-label="Edit Phone"
                      value={editPhone}
                      onChange={(e) => setEditPhone(e.target.value)}
                      className="rounded border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                    />
                    <input
                      type="number"
                      min={1}
                      max={120}
                      aria-label="Edit Age"
                      placeholder="Age"
                      value={editAge}
                      onChange={(e) => setEditAge(e.target.value)}
                      className="rounded border border-slate-300 bg-white px-2.5 py-1.5 text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                    />
                    <input
                      type="date"
                      aria-label="Edit Date of Birth"
                      value={editDob}
                      onChange={(e) => setEditDob(e.target.value)}
                      className="rounded border border-slate-300 bg-white px-2.5 py-1.5 text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                    />
                    <select
                      aria-label="Edit Gender"
                      value={editGender}
                      onChange={(e) => setEditGender(e.target.value as NonNullable<Patient['gender']>)}
                      className="rounded border border-slate-300 bg-white px-2.5 py-1.5 text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                    >
                      {GENDERS.map((g) => (
                        <option key={g} value={g}>
                          {g}
                        </option>
                      ))}
                    </select>
                    <select
                      aria-label="Edit Language"
                      value={editLang}
                      onChange={(e) => setEditLang(e.target.value)}
                      className="rounded border border-slate-300 bg-white px-2.5 py-1.5 text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                    >
                      <option value="English">English</option>
                      <option value="Hindi">Hindi</option>
                      <option value="Hinglish">Hinglish</option>
                    </select>
                    <select
                      aria-label="Edit Blood Group"
                      value={editBloodGroup}
                      onChange={(e) => setEditBloodGroup(e.target.value)}
                      className="rounded border border-slate-300 bg-white px-2.5 py-1.5 text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                    >
                      <option value="">Blood Group</option>
                      {BLOOD_GROUPS.filter(Boolean).map((bg) => (
                        <option key={bg} value={bg}>
                          {bg}
                        </option>
                      ))}
                    </select>
                    <input
                      type="text"
                      aria-label="Edit Emergency Contact"
                      placeholder="Emergency Phone"
                      value={editEmergencyContact}
                      onChange={(e) => setEditEmergencyContact(e.target.value)}
                      className="rounded border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                    />
                  </div>
                  <div className="flex justify-end">
                    <button
                      type="submit"
                      className="rounded bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500"
                    >
                      Save Changes
                    </button>
                  </div>
                </form>
              )}

              <div>
                <h3 className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Appointments ({appointments.length})
                </h3>
                {appointments.length === 0 ? (
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    No appointments booked.
                  </p>
                ) : (
                  <ul className="mt-1.5 space-y-2 text-xs">
                    {appointments.map((a) => (
                      <li
                        key={a.id}
                        className="rounded-lg border border-slate-100 bg-slate-50 p-2.5 dark:border-slate-800 dark:bg-slate-800/50"
                      >
                        <div className="flex justify-between font-mono font-semibold text-slate-900 dark:text-white">
                          <span>{a.booking_reference}</span>
                          <span>{a.status}</span>
                        </div>
                        <div className="text-slate-700 dark:text-slate-300">
                          {a.doctor_name} · {a.appointment_date} {a.appointment_time}
                        </div>
                        <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                          {(a.appointment_type || 'NEW_CONSULTATION').replace('_', ' ')} ·{' '}
                          {a.reason_for_visit}
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {reminders.length > 0 && (
                <div>
                  <h3 className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    In-App Reminders ({reminders.length})
                  </h3>
                  <ul className="mt-1.5 space-y-1.5 text-xs">
                    {reminders.map((rem) => (
                      <li
                        key={rem.id}
                        className="rounded bg-slate-50 p-2 text-slate-700 dark:bg-slate-800/50 dark:text-slate-200"
                      >
                        <div className="flex justify-between font-mono text-[11px] font-semibold">
                          <span>{rem.booking_reference}</span>
                          <span className="text-teal-700 dark:text-teal-400">{rem.status}</span>
                        </div>
                        <div className="mt-0.5 text-[11px] text-slate-600 dark:text-slate-400">
                          {rem.message}
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              <div>
                <h3 className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Billing Invoices
                </h3>
                {billing.length === 0 ? (
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    No invoices on file.
                  </p>
                ) : (
                  <ul className="mt-1.5 space-y-1.5 text-xs">
                    {billing.map((b) => (
                      <li
                        key={b.id}
                        className="flex justify-between rounded bg-slate-50 p-2 text-slate-700 dark:bg-slate-800/50 dark:text-slate-200"
                      >
                        <span>
                          {b.invoice_number} · {b.description}
                        </span>
                        <span className="font-mono font-semibold tabular-nums">
                          ₹{b.amount_inr} ({b.payment_status})
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div>
                <h3 className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Diagnostic Reports
                </h3>
                {reports.length === 0 ? (
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    No lab reports on file.
                  </p>
                ) : (
                  <ul className="mt-1.5 space-y-1.5 text-xs">
                    {reports.map((r) => (
                      <li
                        key={r.id}
                        className="rounded bg-slate-50 p-2 dark:bg-slate-800/50"
                      >
                        <div className="flex justify-between font-semibold text-slate-900 dark:text-white">
                          <span>{r.test_name}</span>
                          <span className="font-mono text-teal-700 dark:text-teal-400">
                            {r.status}
                          </span>
                        </div>
                        <div className="text-slate-500 dark:text-slate-400">{r.ready_eta}</div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
