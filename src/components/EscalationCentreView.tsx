import { useEffect, useState, type FormEvent } from 'react';
import { AlertTriangle, CheckCircle2, Lock, MessageSquarePlus } from 'lucide-react';
import { apiFetch } from '../lib/api';
import type { Escalation } from '../shared/types';

interface EscalationCentreViewProps {
  isStaffAuthenticated: boolean;
  onRequestStaffAuth: () => void;
  onEscalationUpdated?: () => void;
}

export function EscalationCentreView({
  isStaffAuthenticated,
  onRequestStaffAuth,
  onEscalationUpdated,
}: EscalationCentreViewProps) {
  const [escalations, setEscalations] = useState<Escalation[]>([]);
  const [selected, setSelected] = useState<Escalation | null>(null);
  const [noteInput, setNoteInput] = useState('');
  const [resolutionInput, setResolutionInput] = useState('');
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  async function loadEscalations() {
    if (!isStaffAuthenticated) return;
    try {
      setErrorMsg(null);
      const res = await apiFetch<{ escalations: Escalation[] }>('/api/escalations');
      setEscalations(res.escalations);
      if (selected) {
        const updated = res.escalations.find((e) => e.id === selected.id);
        if (updated) setSelected(updated);
      } else if (res.escalations.length > 0) {
        setSelected(res.escalations[0]);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load escalations queue');
    }
  }

  useEffect(() => {
    if (!isStaffAuthenticated) {
      setEscalations([]);
      setSelected(null);
      return;
    }
    void loadEscalations();

    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${proto}//${window.location.host}/ws/live`);
    ws.onmessage = () => {
      void loadEscalations();
    };
    return () => {
      ws.close();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isStaffAuthenticated]);

  async function updateEscalation(
    id: string,
    payload: { status?: 'ACCEPTED' | 'IN_PROGRESS' | 'RESOLVED'; note?: string; resolution_summary?: string }
  ) {
    if (!isStaffAuthenticated) {
      onRequestStaffAuth();
      return;
    }
    setStatusMsg(null);
    setErrorMsg(null);
    try {
      const res = await apiFetch<{ escalation: Escalation }>(`/api/escalations/${id}`, {
        method: 'PUT',
        body: JSON.stringify(payload),
      });
      setSelected(res.escalation);
      setStatusMsg(`Updated ${res.escalation.escalation_code} -> ${res.escalation.status}`);
      await loadEscalations();
      onEscalationUpdated?.();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to update escalation');
    }
  }

  function handleAddNote(e: FormEvent) {
    e.preventDefault();
    if (!selected || !noteInput.trim()) return;
    void updateEscalation(selected.id, { note: noteInput.trim() }).then(() => {
      setNoteInput('');
    });
  }

  if (!isStaffAuthenticated) {
    return (
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white">
            Clinical Escalation &amp; Handoff Centre
          </h1>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Immediate red-flag triage queue and live staff handoff packets.
          </p>
        </div>

        <div className="rounded-xl border border-slate-200/80 bg-white p-8 text-center shadow-xs dark:border-slate-800/90 dark:bg-[#0f1623] dark:shadow-none">
          <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-lg bg-slate-900 text-red-400 dark:bg-red-500/15 dark:text-red-400">
            <Lock className="h-5 w-5" />
          </div>
          <h2 className="mt-3 font-display text-lg font-bold text-slate-900 dark:text-white">
            Staff Desk Sign In Required
          </h2>
          <p className="mx-auto mt-1 max-w-md text-xs leading-relaxed text-slate-500 dark:text-slate-400">
            Emergency handoff packets contain caller symptoms, phone numbers, and session summaries. Sign in as authorized reception or triage staff to accept and resolve escalations.
          </p>
          <button
            type="button"
            onClick={onRequestStaffAuth}
            className="mt-5 inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-slate-800 dark:bg-teal-600 dark:hover:bg-teal-500"
          >
            <Lock className="h-3.5 w-3.5" />
            Sign In as Staff to Handle Queue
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
            Clinical Escalation &amp; Handoff Centre
          </h1>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Immediate red-flag triage queue and live staff handoff packets. Web alerts notify staff here immediately; live telephony transfer activates when Vapi AI is connected.
          </p>
        </div>
      </div>

      {errorMsg && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-900 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-200">
          {errorMsg}
        </div>
      )}

      {statusMsg && (
        <div className="rounded-lg border border-teal-200 bg-teal-50 px-4 py-2.5 text-xs text-teal-900 dark:border-teal-800/60 dark:bg-teal-950/40 dark:text-teal-200">
          {statusMsg}
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Escalation Queue */}
        <div className="rounded-xl border border-slate-200/80 bg-white p-5 shadow-xs dark:border-slate-800/90 dark:bg-[#0f1623] dark:shadow-none lg:col-span-5">
          <h2 className="border-b border-slate-100 pb-3 text-base font-semibold text-slate-900 dark:border-slate-800 dark:text-white">
            Active &amp; Historical Queue ({escalations.length})
          </h2>

          {escalations.length === 0 ? (
            <div className="py-12 text-center text-xs text-slate-500 dark:text-slate-400">
              No escalations triggered yet. Trigger Demo 3 (chest pain) or click Request Human Staff
              in the AI Voice Receptionist to test real-time handoff.
            </div>
          ) : (
            <div className="mt-3 space-y-2.5">
              {escalations.map((esc) => (
                <button
                  key={esc.id}
                  type="button"
                  onClick={() => setSelected(esc)}
                  className={`w-full rounded-lg border p-3.5 text-left transition-colors ${
                    selected?.id === esc.id
                      ? 'border-slate-900 bg-slate-50 dark:border-teal-500/50 dark:bg-slate-800/70'
                      : 'border-slate-200 bg-white hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:hover:bg-slate-800/40'
                  }`}
                >
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-mono font-bold text-slate-900 dark:text-white">
                      {esc.escalation_code} · {esc.urgency_level}
                    </span>
                    <span
                      className={`font-medium ${
                        esc.status === 'RESOLVED'
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-red-600 dark:text-red-400'
                      }`}
                    >
                      {esc.status}
                    </span>
                  </div>
                  <p className="mt-1 line-clamp-2 text-xs text-slate-700 dark:text-slate-300">
                    {esc.reason}
                  </p>
                  <div className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                    {esc.trigger_source} · {new Date(esc.created_at).toLocaleTimeString()}
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Handoff Packet Detail & Actions */}
        <div className="rounded-xl border border-slate-200/80 bg-white p-5 shadow-xs dark:border-slate-800/90 dark:bg-[#0f1623] dark:shadow-none lg:col-span-7">
          {!selected ? (
            <div className="py-12 text-center text-xs text-slate-500 dark:text-slate-400">
              Select an escalation ticket to inspect its structured handoff packet and record staff
              resolution.
            </div>
          ) : (
            <div className="space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 pb-4 dark:border-slate-800">
                <div>
                  <div className="flex items-center gap-2 text-xs font-semibold text-red-700 dark:text-red-400">
                    <AlertTriangle className="h-4 w-4" />
                    {selected.escalation_code} · {selected.urgency_level} · {selected.status}
                  </div>
                  <h2 className="mt-1 text-lg font-bold text-slate-900 dark:text-white">
                    {selected.reason}
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Assigned Staff: {selected.assigned_staff_name || 'Unassigned'}
                  </p>
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => void updateEscalation(selected.id, { status: 'ACCEPTED' })}
                    className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
                  >
                    Accept Escalation
                  </button>
                  <button
                    type="button"
                    onClick={() => void updateEscalation(selected.id, { status: 'IN_PROGRESS' })}
                    className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-900 transition-colors hover:bg-amber-100 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-300 dark:hover:bg-amber-950/70"
                  >
                    Mark In Progress
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void updateEscalation(selected.id, {
                        status: 'RESOLVED',
                        resolution_summary:
                          resolutionInput.trim() || 'Handled and triaged by reception coordinator.',
                      })
                    }
                    className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-emerald-800 dark:bg-emerald-600 dark:hover:bg-emerald-500"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Mark Resolved
                  </button>
                </div>
              </div>

              {/* Structured Handoff Packet */}
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-800/50">
                <h3 className="text-xs font-semibold text-slate-900 dark:text-white">
                  Structured Handoff Packet
                </h3>
                <div className="mt-2 grid grid-cols-1 gap-3 text-xs sm:grid-cols-2">
                  <div>
                    <span className="text-slate-500 dark:text-slate-400">Caller Details:</span>
                    <div className="font-mono text-slate-800 dark:text-slate-200 break-words">
                      {JSON.stringify(selected.handoff_packet.caller_details)}
                    </div>
                  </div>
                  <div>
                    <span className="text-slate-500 dark:text-slate-400">
                      Journey Stage at Trigger:
                    </span>
                    <div className="font-mono text-slate-800 dark:text-slate-200">
                      {selected.handoff_packet.journey_state}
                    </div>
                  </div>
                  <div className="sm:col-span-2">
                    <span className="text-slate-500 dark:text-slate-400">
                      Exact Reported Concerns:
                    </span>
                    <div className="mt-0.5 font-medium text-red-900 dark:text-red-300">
                      &ldquo;{selected.handoff_packet.reported_concerns}&rdquo;
                    </div>
                  </div>
                  <div className="sm:col-span-2">
                    <span className="text-slate-500 dark:text-slate-400">
                      Conversation Summary:
                    </span>
                    <pre className="mt-1 whitespace-pre-wrap rounded border border-slate-200 bg-white p-2.5 font-sans text-xs text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200">
                      {selected.handoff_packet.conversation_summary}
                    </pre>
                  </div>
                </div>
              </div>

              {/* Resolution & Notes */}
              <div className="space-y-3">
                <input
                  type="text"
                  value={resolutionInput}
                  onChange={(e) => setResolutionInput(e.target.value)}
                  aria-label="Resolution summary"
                  placeholder="Optional resolution summary before clicking Mark Resolved..."
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500"
                />

                <form onSubmit={handleAddNote} className="flex gap-2">
                  <input
                    type="text"
                    value={noteInput}
                    onChange={(e) => setNoteInput(e.target.value)}
                    aria-label="Triage or callback note"
                    placeholder="Add triage or callback note..."
                    className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500"
                  />
                  <button
                    type="submit"
                    className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-slate-800 dark:bg-teal-600 dark:hover:bg-teal-500 whitespace-nowrap shrink-0"
                  >
                    <MessageSquarePlus className="h-3.5 w-3.5" />
                    Add Note
                  </button>
                </form>

                {selected.notes.length > 0 && (
                  <ul className="space-y-1.5 text-xs">
                    {selected.notes.map((n) => (
                      <li
                        key={n.id}
                        className="rounded bg-slate-50 px-3 py-2 text-slate-700 dark:bg-slate-800/60 dark:text-slate-200"
                      >
                        <span className="font-semibold text-slate-900 dark:text-white">
                          {n.author_name}:
                        </span>{' '}
                        {n.note}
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
