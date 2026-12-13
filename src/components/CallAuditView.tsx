import { useEffect, useState } from 'react';
import { Lock, RefreshCw } from 'lucide-react';
import { apiFetch } from '../lib/api';
import type { AuditLog, Conversation, ConversationMessage } from '../shared/types';

interface CallAuditViewProps {
  isStaffAuthenticated: boolean;
  onRequestStaffAuth: () => void;
}

export function CallAuditView({
  isStaffAuthenticated,
  onRequestStaffAuth,
}: CallAuditViewProps) {
  const [conversations, setConversations] = useState<
    (Conversation & { message_count: number; journey_state: string })[]
  >([]);
  const [selectedConvMessages, setSelectedConvMessages] = useState<ConversationMessage[]>([]);
  const [selectedConvId, setSelectedConvId] = useState<string | null>(null);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [actorFilter, setActorFilter] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  async function loadData(actor = actorFilter) {
    if (!isStaffAuthenticated) return;
    try {
      setErrorMsg(null);
      const [cRes, aRes] = await Promise.all([
        apiFetch<{
          conversations: (Conversation & { message_count: number; journey_state: string })[];
        }>('/api/conversations'),
        apiFetch<{ audit_logs: AuditLog[] }>(
          `/api/audit-logs${actor ? `?actor_type=${actor}` : ''}`
        ),
      ]);
      setConversations(cRes.conversations);
      setAuditLogs(aRes.audit_logs);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Unable to load call history and audit trail'
      );
    }
  }

  useEffect(() => {
    if (isStaffAuthenticated) {
      void loadData();
    } else {
      setConversations([]);
      setAuditLogs([]);
      setSelectedConvId(null);
      setSelectedConvMessages([]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [actorFilter, isStaffAuthenticated]);

  async function inspectConversation(id: string) {
    setSelectedConvId(id);
    try {
      setErrorMsg(null);
      const res = await apiFetch<{ messages: ConversationMessage[] }>(`/api/conversations/${id}`);
      setSelectedConvMessages(res.messages);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load conversation transcript');
    }
  }

  if (!isStaffAuthenticated) {
    return (
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white">
            Call History &amp; Audit Trail
          </h1>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Role-restricted immutable audit log of utterances, tool calls, safety triggers, and database updates.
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
            Call transcripts and audit logs contain patient interactions and operational history. Sign in as authorized governance or reception staff to inspect records.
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
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white">
            Call History &amp; Audit Trail
          </h1>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Immutable log of every patient utterance, AI tool call, safety block, database update,
            and staff action.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <select
            value={actorFilter}
            onChange={(e) => setActorFilter(e.target.value)}
            aria-label="Filter audit logs by actor"
            className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs text-slate-800 dark:text-slate-100 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-500/20"
          >
            <option value="">All Actors</option>
            <option value="AI_AGENT">AI_AGENT</option>
            <option value="SAFETY_LAYER">SAFETY_LAYER</option>
            <option value="STAFF">STAFF</option>
            <option value="PATIENT">PATIENT</option>
            <option value="SYSTEM">SYSTEM</option>
          </select>
          <button
            type="button"
            onClick={() => void loadData()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700/70 transition-colors whitespace-nowrap shrink-0"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="rounded-lg border border-amber-200 dark:border-amber-800/70 bg-amber-50 dark:bg-amber-950/50 px-4 py-2.5 text-xs text-amber-900 dark:text-amber-200">
          {errorMsg}
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="rounded-xl border border-slate-200/80 dark:border-slate-800/90 bg-white dark:bg-[#0f1623] p-5 shadow-xs dark:shadow-none lg:col-span-5">
          <h2 className="border-b border-slate-100 dark:border-slate-800 pb-3 text-base font-semibold text-slate-900 dark:text-slate-100">
            Recorded Conversations ({conversations.length})
          </h2>
          {conversations.length === 0 ? (
            <p className="py-8 text-center text-xs text-slate-500 dark:text-slate-400">
              No calls recorded yet.
            </p>
          ) : (
            <div className="mt-3 space-y-2">
              {conversations.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => void inspectConversation(c.id)}
                  className={`w-full rounded-lg border p-3 text-left text-xs transition-colors ${
                    selectedConvId === c.id
                      ? 'border-teal-600 dark:border-teal-500 bg-teal-50/40 dark:bg-teal-950/30'
                      : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/50'
                  }`}
                >
                  <div className="flex justify-between font-semibold text-slate-900 dark:text-slate-100">
                    <span>{c.patient_name || c.session_key}</span>
                    <span className="font-mono text-teal-700 dark:text-teal-400">{c.status}</span>
                  </div>
                  <div className="mt-1 text-slate-500 dark:text-slate-400">
                    {c.channel} · {c.detected_intent} · {c.message_count} turns · Stage: {c.journey_state}
                  </div>
                </button>
              ))}
            </div>
          )}

          {selectedConvId && (
            <div className="mt-4 border-t border-slate-100 dark:border-slate-800 pt-3">
              <h3 className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                Transcript
              </h3>
              <div className="mt-2 max-h-60 space-y-2 overflow-y-auto text-xs pr-1">
                {selectedConvMessages.map((m) => (
                  <div
                    key={m.id}
                    className="rounded-lg border border-slate-100 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 p-2.5"
                  >
                    <span className="font-semibold text-slate-900 dark:text-slate-100">
                      {m.speaker}:{' '}
                    </span>
                    <span className="text-slate-700 dark:text-slate-300">{m.content}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="rounded-xl border border-slate-200/80 dark:border-slate-800/90 bg-white dark:bg-[#0f1623] p-5 shadow-xs dark:shadow-none lg:col-span-7">
          <h2 className="border-b border-slate-100 dark:border-slate-800 pb-3 text-base font-semibold text-slate-900 dark:text-slate-100">
            Audit Log Stream ({auditLogs.length})
          </h2>
          <div className="mt-3 max-h-[500px] overflow-x-auto overflow-y-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-100 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                  <th className="py-2 pr-3 font-medium">Time</th>
                  <th className="py-2 pr-3 font-medium">Actor</th>
                  <th className="py-2 pr-3 font-medium">Action</th>
                  <th className="py-2 pr-3 font-medium">Status</th>
                  <th className="py-2 font-medium">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {auditLogs.map((log) => (
                  <tr
                    key={log.id}
                    className="align-top transition-colors hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
                  >
                    <td className="py-2 pr-3 font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap">
                      {new Date(log.created_at).toLocaleTimeString()}
                    </td>
                    <td className="py-2 pr-3 font-mono text-[11px] font-semibold text-slate-800 dark:text-slate-200">
                      {log.actor_type}
                    </td>
                    <td className="py-2 pr-3 font-mono text-[11px] text-slate-900 dark:text-slate-100">
                      {log.action}
                    </td>
                    <td className="py-2 pr-3">
                      <span
                        className={`font-mono text-[11px] font-semibold ${
                          log.status === 'BLOCKED_SAFETY' || log.status === 'FAILED'
                            ? 'text-red-600 dark:text-red-400'
                            : 'text-emerald-700 dark:text-emerald-400'
                        }`}
                      >
                        {log.status}
                      </span>
                    </td>
                    <td className="py-2 font-mono text-[11px] text-slate-600 dark:text-slate-400 break-all">
                      {JSON.stringify(log.details)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
