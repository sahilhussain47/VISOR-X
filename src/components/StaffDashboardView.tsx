import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  Bell,
  CalendarCheck,
  Lock,
  Phone,
  RefreshCw,
  Users,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import type { QueueRecord, StaffProfile, ToolInvocationRecord } from '../shared/types';

interface DashboardSummaryResponse {
  metrics: {
    totalCalls: number;
    activeCalls: number;
    completedCalls: number;
    missedCalls: number;
    totalPatients: number;
    appointmentsBooked: number;
    appointmentsRescheduled: number;
    pendingEscalations: number;
    resolvedEscalations: number;
    averageLatencyMs: number;
    pendingReminders?: number;
  };
  urgentEscalations?: {
    id: string;
    escalation_code: string;
    urgency_level: string;
    status: string;
    reason: string;
    created_at: string;
    caller_label: string;
  }[];
  intentDistribution: { intent: string; count: number }[];
  liveConversations: {
    id: string;
    session_key: string;
    channel: string;
    patient_name?: string;
    language_mode: string;
    detected_intent: string;
    status: string;
    duration_seconds: number;
    journey_state: string;
    last_tools: ToolInvocationRecord[];
  }[];
  staffProfiles: StaffProfile[];
  queueRecords: QueueRecord[];
}

interface StaffDashboardViewProps {
  isStaffAuthenticated: boolean;
  onRequestStaffAuth: () => void;
  onNavigateTab: (tab: string) => void;
}

export function StaffDashboardView({
  isStaffAuthenticated,
  onRequestStaffAuth,
  onNavigateTab,
}: StaffDashboardViewProps) {
  const [data, setData] = useState<DashboardSummaryResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [wsConnected, setWsConnected] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadSummary = useCallback(async () => {
    try {
      setErrorMsg(null);
      const res = await apiFetch<DashboardSummaryResponse>('/api/dashboard/summary');
      setData(res);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to refresh operations telemetry');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSummary();

    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${proto}//${window.location.host}/ws/live`);
    ws.onopen = () => setWsConnected(true);
    ws.onclose = () => setWsConnected(false);
    ws.onmessage = () => {
      void loadSummary();
    };

    return () => {
      ws.close();
    };
  }, [loadSummary, isStaffAuthenticated]);

  if (loading && !data) {
    return (
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
          {[1, 2, 3, 4, 5].map((i) => (
            <div
              key={i}
              className="h-24 animate-pulse rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900"
            />
          ))}
        </div>
        <div className="h-64 animate-pulse rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900" />
      </div>
    );
  }

  const m = data?.metrics;
  const urgentList = data?.urgentEscalations ?? [];
  const maxIntentCount = Math.max(1, ...(data?.intentDistribution.map((x) => x.count) ?? [1]));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white">
            Staff Operations Dashboard
          </h1>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Live hospital telemetry computed from persistent database records · WebSocket:{' '}
            {wsConnected ? 'Connected' : 'Polling'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!isStaffAuthenticated && (
            <button
              type="button"
              onClick={onRequestStaffAuth}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-slate-800 dark:bg-teal-600 dark:hover:bg-teal-500"
            >
              <Lock className="h-3.5 w-3.5" />
              Staff Desk Sign In
            </button>
          )}
          <button
            type="button"
            onClick={() => void loadSummary()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh Metrics
          </button>
        </div>
      </div>

      {urgentList.length > 0 && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-red-300 bg-red-50 px-5 py-4 text-red-950 dark:border-red-900/70 dark:bg-red-950/45 dark:text-red-100"
        >
          <div className="flex items-start gap-3">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-red-600 dark:text-red-400" />
            <div>
              <div className="font-display text-sm font-bold">
                URGENT CLINICAL ESCALATION ALERT ({urgentList.length} Open)
              </div>
              <p className="mt-0.5 text-xs text-red-900 dark:text-red-200">
                Latest: <span className="font-mono font-semibold">{urgentList[0].escalation_code}</span> ({urgentList[0].urgency_level}) —{' '}
                {urgentList[0].reason} · {urgentList[0].caller_label}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onNavigateTab('escalations')}
            className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-red-700 whitespace-nowrap shrink-0"
          >
            Open Escalation Centre
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {errorMsg && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-900 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-200">
          {errorMsg}
        </div>
      )}

      {/* Primary KPI Grid */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <div className="rounded-xl border border-slate-200/80 bg-white p-4 shadow-xs dark:border-slate-800/90 dark:bg-[#0f1623] dark:shadow-none">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>Total / Active Calls</span>
            <Phone className="h-4 w-4 text-slate-400 dark:text-slate-500" />
          </div>
          <div className="mt-2 font-mono text-2xl font-bold text-slate-900 tabular-nums dark:text-white">
            {m?.totalCalls ?? 0}{' '}
            <span className="text-sm font-medium text-teal-700 dark:text-teal-400">
              / {m?.activeCalls ?? 0} live
            </span>
          </div>
          <div className="mt-1 text-xs text-slate-500 tabular-nums dark:text-slate-400">
            Completed {m?.completedCalls ?? 0} · Missed {m?.missedCalls ?? 0}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200/80 bg-white p-4 shadow-xs dark:border-slate-800/90 dark:bg-[#0f1623] dark:shadow-none">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>Registered Patients</span>
            <Users className="h-4 w-4 text-slate-400 dark:text-slate-500" />
          </div>
          <div className="mt-2 font-mono text-2xl font-bold text-slate-900 tabular-nums dark:text-white">
            {m?.totalPatients ?? 0}
          </div>
          <button
            type="button"
            onClick={() => onNavigateTab('patients')}
            className="mt-1 text-xs font-medium text-teal-700 hover:underline dark:text-teal-400"
          >
            View Patient Directory
          </button>
        </div>

        <div className="rounded-xl border border-slate-200/80 bg-white p-4 shadow-xs dark:border-slate-800/90 dark:bg-[#0f1623] dark:shadow-none">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>Bookings &amp; Reminders</span>
            <CalendarCheck className="h-4 w-4 text-slate-400 dark:text-slate-500" />
          </div>
          <div className="mt-2 font-mono text-2xl font-bold text-slate-900 tabular-nums dark:text-white">
            {m?.appointmentsBooked ?? 0}{' '}
            <span className="text-sm font-medium text-slate-500 dark:text-slate-400">
              (+{m?.appointmentsRescheduled ?? 0} moved)
            </span>
          </div>
          <button
            type="button"
            onClick={() => onNavigateTab('appointments')}
            className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-teal-700 hover:underline dark:text-teal-400"
          >
            <Bell className="h-3 w-3" />
            {m?.pendingReminders ?? 0} in-app reminders
          </button>
        </div>

        <div className="rounded-xl border border-slate-200/80 bg-white p-4 shadow-xs dark:border-slate-800/90 dark:bg-[#0f1623] dark:shadow-none">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>Escalations Pending</span>
            <AlertCircle
              className={`h-4 w-4 ${
                (m?.pendingEscalations ?? 0) > 0
                  ? 'text-red-600 dark:text-red-400'
                  : 'text-slate-400 dark:text-slate-500'
              }`}
            />
          </div>
          <div
            className={`mt-2 font-mono text-2xl font-bold tabular-nums ${
              (m?.pendingEscalations ?? 0) > 0
                ? 'text-red-600 dark:text-red-400'
                : 'text-slate-900 dark:text-white'
            }`}
          >
            {m?.pendingEscalations ?? 0}
          </div>
          <div className="mt-1 text-xs text-slate-500 tabular-nums dark:text-slate-400">
            Resolved: {m?.resolvedEscalations ?? 0}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200/80 bg-white p-4 shadow-xs dark:border-slate-800/90 dark:bg-[#0f1623] dark:shadow-none">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>Avg AI Turn Latency</span>
            <Activity className="h-4 w-4 text-slate-400 dark:text-slate-500" />
          </div>
          <div className="mt-2 font-mono text-2xl font-bold text-slate-900 tabular-nums dark:text-white">
            {m?.averageLatencyMs ?? 0} ms
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">Measured server-side</div>
        </div>
      </div>

      {/* Live Call Monitor + Intent Analytics */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="rounded-xl border border-slate-200/80 bg-white p-5 shadow-xs dark:border-slate-800/90 dark:bg-[#0f1623] dark:shadow-none lg:col-span-8">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3 dark:border-slate-800">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              Live Call &amp; Journey Monitor
            </h2>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              {isStaffAuthenticated
                ? 'Authorized staff view (full caller identities visible)'
                : 'Caller PII masked until Staff Desk Sign In'}
            </span>
          </div>

          {!data?.liveConversations.length ? (
            <div className="py-10 text-center text-sm text-slate-500 dark:text-slate-400">
              No voice or chat sessions recorded yet. Start a call in AI Voice Receptionist to see live activity.
            </div>
          ) : (
            <div className="mt-3 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-100 text-slate-500 dark:border-slate-800 dark:text-slate-400">
                    <th className="py-2 pr-3 font-medium">Session / Caller</th>
                    <th className="py-2 pr-3 font-medium">Channel</th>
                    <th className="py-2 pr-3 font-medium">Intent</th>
                    <th className="py-2 pr-3 font-medium">Journey Stage</th>
                    <th className="py-2 pr-3 font-medium">Status</th>
                    <th className="py-2 text-right font-medium">Duration</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {data.liveConversations.map((c) => (
                    <tr
                      key={c.id}
                      className="transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/50"
                    >
                      <td className="py-2.5 pr-3">
                        <div className="font-medium text-slate-900 dark:text-slate-100">
                          {isStaffAuthenticated
                            ? c.patient_name || 'Unverified Caller'
                            : 'Masked Caller'}
                        </div>
                        <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                          {c.session_key}
                        </div>
                      </td>
                      <td className="py-2.5 pr-3 text-slate-600 dark:text-slate-300">{c.channel}</td>
                      <td className="py-2.5 pr-3 font-mono text-[11px] text-slate-700 dark:text-slate-300">
                        {c.detected_intent}
                      </td>
                      <td className="py-2.5 pr-3 font-mono text-[11px] text-teal-800 dark:text-teal-400">
                        {c.journey_state}
                      </td>
                      <td className="py-2.5 pr-3">
                        <span
                          className={`font-medium ${
                            c.status === 'ESCALATED'
                              ? 'text-red-600 dark:text-red-400'
                              : c.status === 'ACTIVE'
                              ? 'text-teal-700 dark:text-teal-400'
                              : 'text-slate-600 dark:text-slate-400'
                          }`}
                        >
                          {c.status}
                        </span>
                      </td>
                      <td className="py-2.5 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">
                        {c.duration_seconds}s
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="space-y-4 lg:col-span-4">
          <div className="rounded-xl border border-slate-200/80 bg-white p-5 shadow-xs dark:border-slate-800/90 dark:bg-[#0f1623] dark:shadow-none">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              Intent Distribution
            </h2>
            {!data?.intentDistribution.length ? (
              <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">
                No classified intents yet.
              </p>
            ) : (
              <div className="mt-3 space-y-2.5">
                {data.intentDistribution.map((item) => (
                  <div key={item.intent} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-mono text-[11px] text-slate-700 dark:text-slate-300">
                        {item.intent}
                      </span>
                      <span className="font-mono font-semibold text-slate-900 tabular-nums dark:text-white">
                        {item.count}
                      </span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                      <div
                        className="h-full bg-teal-600 dark:bg-teal-400"
                        style={{ width: `${Math.round((item.count / maxIntentCount) * 100)}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="rounded-xl border border-slate-200/80 bg-white p-5 shadow-xs dark:border-slate-800/90 dark:bg-[#0f1623] dark:shadow-none">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              On-Duty Triage Staff
            </h2>
            <ul className="mt-3 divide-y divide-slate-100 text-xs dark:divide-slate-800">
              {data?.staffProfiles.map((s) => (
                <li key={s.id} className="flex items-center justify-between py-2">
                  <div>
                    <div className="font-medium text-slate-900 dark:text-slate-100">
                      {s.full_name}
                    </div>
                    <div className="text-slate-500 dark:text-slate-400">
                      {s.designation} · {s.staff_code}
                    </div>
                  </div>
                  <span className="font-mono font-semibold text-emerald-700 dark:text-emerald-400">
                    {s.shift_status}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>
    </div>
  );
}
