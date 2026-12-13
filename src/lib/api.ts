import type {
  Appointment,
  AppointmentReminder,
  BillingRecord,
  LabReport,
  Patient,
} from '../shared/types';

export interface StaffSession {
  token: string;
  staffName: string;
  role: string;
}

export interface PatientVerifyResponse {
  patientToken: string;
  patient: Patient;
  appointments: Appointment[];
  billing_records: BillingRecord[];
  reports: LabReport[];
  reminders: AppointmentReminder[];
}

let inMemoryStaffToken: string | null = null;
let inMemoryPatientToken: string | null = null;

export function setInMemoryStaffToken(token: string | null) {
  inMemoryStaffToken = token;
}

export function getInMemoryStaffToken(): string | null {
  return inMemoryStaffToken;
}

export function setInMemoryPatientToken(token: string | null) {
  inMemoryPatientToken = token;
}

export function getInMemoryPatientToken(): string | null {
  return inMemoryPatientToken;
}

export async function apiFetch<T>(
  url: string,
  options: RequestInit = {}
): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string> | undefined),
  };

  if (inMemoryStaffToken && !headers.Authorization) {
    headers.Authorization = `Bearer ${inMemoryStaffToken}`;
  }
  if (inMemoryPatientToken && !headers['X-Patient-Token']) {
    headers['X-Patient-Token'] = inMemoryPatientToken;
  }

  const res = await fetch(url, {
    ...options,
    headers,
  });

  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || `Request failed with status ${res.status}`);
  }
  return data;
}
