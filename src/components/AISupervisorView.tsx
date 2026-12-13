import { useEffect, useState, type FormEvent } from 'react';
import { BookOpen, Check, History, Lock, Shield, Sparkles, ThumbsUp } from 'lucide-react';
import { apiFetch } from '../lib/api';
import type {
  AIInstructionProfile,
  AIInstructionVersion,
  ClinicalSafetyRule,
  HospitalKnowledgeDoc,
  StaffFeedback,
} from '../shared/types';

interface AISupervisorViewProps {
  isStaffAuthenticated: boolean;
  onRequestStaffAuth: () => void;
}

export function AISupervisorView({
  isStaffAuthenticated,
  onRequestStaffAuth,
}: AISupervisorViewProps) {
  const [subTab, setSubTab] = useState<'instructions' | 'knowledge' | 'feedback' | 'safety'>(
    'instructions'
  );
  const [activeInstr, setActiveInstr] = useState<AIInstructionProfile | null>(null);
  const [versions, setVersions] = useState<AIInstructionVersion[]>([]);
  const [knowledge, setKnowledge] = useState<HospitalKnowledgeDoc[]>([]);
  const [feedback, setFeedback] = useState<StaffFeedback[]>([]);
  const [safetyRules, setSafetyRules] = useState<ClinicalSafetyRule[]>([]);

  const [personality, setPersonality] = useState('');
  const [greeting, setGreeting] = useState('');
  const [style, setStyle] = useState('');
  const [operatingPolicies, setOperatingPolicies] = useState('');
  const [escalationInstr, setEscalationInstr] = useState('');
  const [changeSummary, setChangeSummary] = useState('');
  const [activateImmediately, setActivateImmediately] = useState(true);

  const [kbTitle, setKbTitle] = useState('');
  const [kbCategory, setKbCategory] = useState<HospitalKnowledgeDoc['category']>('POLICY');
  const [kbContent, setKbContent] = useState('');

  const [fbCorrectness, setFbCorrectness] = useState(5);
  const [fbQuality, setFbQuality] = useState(5);
  const [fbLang, setFbLang] = useState(5);
  const [fbComments, setFbComments] = useState('');
  const [improvements, setImprovements] = useState<
    { title: string; rationale: string; suggested_rule_patch: string; safety_impact: string }[]
  >([]);

  const [notice, setNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  async function loadSupervisorData() {
    try {
      setErrorMsg(null);
      const res = await apiFetch<{
        active_instructions: AIInstructionProfile;
        versions: AIInstructionVersion[];
        knowledge: HospitalKnowledgeDoc[];
        feedback: StaffFeedback[];
        safety_rules: ClinicalSafetyRule[];
      }>('/api/supervisor');
      setActiveInstr(res.active_instructions);
      setVersions(res.versions);
      setKnowledge(res.knowledge);
      setFeedback(res.feedback);
      setSafetyRules(res.safety_rules);

      setPersonality(res.active_instructions.personality);
      setGreeting(res.active_instructions.greeting);
      setStyle(res.active_instructions.conversation_style);
      setOperatingPolicies(res.active_instructions.operating_policies);
      setEscalationInstr(res.active_instructions.escalation_instructions);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load AI supervisor data');
    }
  }

  useEffect(() => {
    void loadSupervisorData();
  }, [isStaffAuthenticated]);

  async function handleSaveInstructionVersion(e: FormEvent) {
    e.preventDefault();
    if (!isStaffAuthenticated) {
      onRequestStaffAuth();
      return;
    }
    setNotice(null);
    setErrorMsg(null);
    try {
      const res = await apiFetch<{ version: AIInstructionVersion }>('/api/supervisor/instructions', {
        method: 'POST',
        body: JSON.stringify({
          personality,
          greeting,
          conversation_style: style,
          operating_policies: operatingPolicies,
          escalation_instructions: escalationInstr,
          change_summary: changeSummary || 'Supervisor instruction refinement',
          activate_immediately: activateImmediately,
        }),
      });
      setChangeSummary('');
      setNotice(
        `Saved instruction version v${res.version.version_number} (${res.version.approval_status}).`
      );
      await loadSupervisorData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to save instruction version');
    }
  }

  async function handleActivateVersion(versionId: string) {
    if (!isStaffAuthenticated) {
      onRequestStaffAuth();
      return;
    }
    setNotice(null);
    setErrorMsg(null);
    try {
      const res = await apiFetch<{ version: AIInstructionVersion }>(
        `/api/supervisor/instructions/${versionId}/activate`,
        { method: 'POST' }
      );
      setNotice(`Activated instruction version v${res.version.version_number}.`);
      await loadSupervisorData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to activate instruction version');
    }
  }

  async function handleAddKnowledge(e: FormEvent) {
    e.preventDefault();
    if (!isStaffAuthenticated) {
      onRequestStaffAuth();
      return;
    }
    setNotice(null);
    setErrorMsg(null);
    try {
      await apiFetch('/api/supervisor/knowledge', {
        method: 'POST',
        body: JSON.stringify({
          title: kbTitle,
          category: kbCategory,
          content: kbContent,
          approval_status: 'APPROVED',
        }),
      });
      setKbTitle('');
      setKbContent('');
      setNotice('Approved knowledge document added and immediately grounded for AI retrieval.');
      await loadSupervisorData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to add knowledge document');
    }
  }

  async function handleToggleKnowledgeApproval(doc: HospitalKnowledgeDoc) {
    if (!isStaffAuthenticated) {
      onRequestStaffAuth();
      return;
    }
    setNotice(null);
    setErrorMsg(null);
    try {
      const nextStatus = doc.approval_status === 'APPROVED' ? 'ARCHIVED' : 'APPROVED';
      await apiFetch(`/api/supervisor/knowledge/${doc.id}`, {
        method: 'PUT',
        body: JSON.stringify({ approval_status: nextStatus }),
      });
      await loadSupervisorData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to update knowledge document');
    }
  }

  async function handleSubmitFeedback(e: FormEvent) {
    e.preventDefault();
    if (!isStaffAuthenticated) {
      onRequestStaffAuth();
      return;
    }
    setNotice(null);
    setErrorMsg(null);
    try {
      await apiFetch('/api/supervisor/feedback', {
        method: 'POST',
        body: JSON.stringify({
          correctness_score: fbCorrectness,
          quality_score: fbQuality,
          language_accuracy: fbLang,
          completion_success: true,
          escalation_appropriate: true,
          comments: fbComments,
        }),
      });
      setFbComments('');
      setNotice('Staff feedback recorded for supervised improvement analysis.');
      await loadSupervisorData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to submit staff feedback');
    }
  }

  async function handleRunImprovementEngine() {
    if (!isStaffAuthenticated) {
      onRequestStaffAuth();
      return;
    }
    setNotice(null);
    setErrorMsg(null);
    try {
      const res = await apiFetch<{
        recommendations: {
          title: string;
          rationale: string;
          suggested_rule_patch: string;
          safety_impact: string;
        }[];
      }>('/api/supervisor/improve', { method: 'POST' });
      setImprovements(res.recommendations);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to generate improvement suggestions');
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white">
            AI Supervisor &amp; Configuration Centre
          </h1>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Supervised continuous improvement using editable instructions, version control,
            approved knowledge grounding, and staff feedback (clinical safety rules remain locked).
          </p>
        </div>

        {!isStaffAuthenticated && (
          <button
            type="button"
            onClick={onRequestStaffAuth}
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 dark:bg-teal-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 dark:hover:bg-teal-500 transition-colors whitespace-nowrap shrink-0"
          >
            <Lock className="h-3.5 w-3.5" />
            Sign In to Edit Policies
          </button>
        )}
      </div>

      {/* Sub-navigation tabs */}
      <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 dark:bg-[#0c121d] border border-slate-200/70 dark:border-slate-800 p-1 w-fit">
        {[
          ['instructions', 'AI Instructions & Versions'],
          ['knowledge', 'Approved Knowledge Base'],
          ['feedback', 'Staff Feedback & Improvement'],
          ['safety', 'Clinical Safety Rules'],
        ].map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setSubTab(key as typeof subTab)}
            className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              subTab === key
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {errorMsg && (
        <div className="rounded-lg border border-amber-200 dark:border-amber-800/70 bg-amber-50 dark:bg-amber-950/50 px-4 py-2.5 text-xs text-amber-900 dark:text-amber-200">
          {errorMsg}
        </div>
      )}

      {notice && (
        <div className="rounded-lg border border-teal-200 dark:border-teal-800/70 bg-teal-50 dark:bg-teal-950/50 px-4 py-2.5 text-xs text-teal-900 dark:text-teal-200">
          {notice}
        </div>
      )}

      {subTab === 'instructions' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <form
            onSubmit={handleSaveInstructionVersion}
            className="space-y-4 rounded-xl border border-slate-200/80 dark:border-slate-800/90 bg-white dark:bg-[#0f1623] p-5 shadow-xs dark:shadow-none lg:col-span-7"
          >
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Active Runtime Instructions ({activeInstr?.active_version_id})
              </h2>
              <span className="text-xs text-slate-500 dark:text-slate-400">
                Loaded dynamically per call
              </span>
            </div>

            <div>
              <label htmlFor="sup-greeting" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Greeting Prompt
              </label>
              <textarea
                id="sup-greeting"
                rows={2}
                value={greeting}
                onChange={(e) => setGreeting(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-500/20"
              />
            </div>
            <div>
              <label htmlFor="sup-personality" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Personality
              </label>
              <textarea
                id="sup-personality"
                rows={2}
                value={personality}
                onChange={(e) => setPersonality(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-500/20"
              />
            </div>
            <div>
              <label htmlFor="sup-style" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Conversation Style &amp; Bilingual Policy
              </label>
              <textarea
                id="sup-style"
                rows={2}
                value={style}
                onChange={(e) => setStyle(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-500/20"
              />
            </div>
            <div>
              <label htmlFor="sup-policies" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Hospital Operating Policies
              </label>
              <textarea
                id="sup-policies"
                rows={3}
                value={operatingPolicies}
                onChange={(e) => setOperatingPolicies(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-500/20"
              />
            </div>
            <div>
              <label htmlFor="sup-escalation" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Escalation Guidelines
              </label>
              <textarea
                id="sup-escalation"
                rows={2}
                value={escalationInstr}
                onChange={(e) => setEscalationInstr(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-500/20"
              />
            </div>

            <div className="flex flex-wrap items-center gap-3 pt-2">
              <input
                type="text"
                aria-label="Instruction change summary"
                placeholder="Change summary (e.g. Clarify Hinglish date confirmation)"
                value={changeSummary}
                onChange={(e) => setChangeSummary(e.target.value)}
                className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-500/20"
              />
              <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={activateImmediately}
                  onChange={(e) => setActivateImmediately(e.target.checked)}
                  className="accent-teal-600"
                />
                Approve &amp; Activate
              </label>
              <button
                type="submit"
                className="rounded-lg bg-slate-900 dark:bg-teal-600 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 dark:hover:bg-teal-500 transition-colors whitespace-nowrap shrink-0"
              >
                Save New Version
              </button>
            </div>
          </form>

          <div className="rounded-xl border border-slate-200/80 dark:border-slate-800/90 bg-white dark:bg-[#0f1623] p-5 shadow-xs dark:shadow-none lg:col-span-5">
            <div className="flex items-center gap-2 border-b border-slate-100 dark:border-slate-800 pb-3">
              <History className="h-4 w-4 text-slate-500 dark:text-slate-400" />
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Version History &amp; Rollback
              </h2>
            </div>
            <div className="mt-3 space-y-2.5">
              {versions.map((v) => {
                const isActive = activeInstr?.active_version_id === v.id;
                return (
                  <div
                    key={v.id}
                    className={`rounded-lg border p-3 text-xs ${
                      isActive
                        ? 'border-teal-500 dark:border-teal-600 bg-teal-50/50 dark:bg-teal-950/30'
                        : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-800/30'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-mono font-bold text-slate-900 dark:text-slate-100">
                        v{v.version_number} · {v.approval_status}
                      </span>
                      {!isActive ? (
                        <button
                          type="button"
                          onClick={() => void handleActivateVersion(v.id)}
                          className="rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1 text-[11px] font-semibold text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors"
                        >
                          Activate / Rollback
                        </button>
                      ) : (
                        <span className="inline-flex items-center gap-1 font-semibold text-teal-800 dark:text-teal-300">
                          <Check className="h-3.5 w-3.5" /> Active
                        </span>
                      )}
                    </div>
                    <p className="mt-1 text-slate-700 dark:text-slate-300">{v.change_summary}</p>
                    <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                      Edited by {v.edited_by} · {new Date(v.created_at).toLocaleString()}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {subTab === 'knowledge' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <form
            onSubmit={handleAddKnowledge}
            className="space-y-3 rounded-xl border border-slate-200/80 dark:border-slate-800/90 bg-white dark:bg-[#0f1623] p-5 shadow-xs dark:shadow-none lg:col-span-5"
          >
            <div className="flex items-center gap-2 border-b border-slate-100 dark:border-slate-800 pb-3">
              <BookOpen className="h-4 w-4 text-teal-700 dark:text-teal-400" />
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Add Approved Knowledge Document
              </h2>
            </div>
            <input
              type="text"
              required
              aria-label="Knowledge document title"
              placeholder="Document Title (e.g. MRI Scan Preparation)"
              value={kbTitle}
              onChange={(e) => setKbTitle(e.target.value)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-500/20"
            />
            <select
              value={kbCategory}
              onChange={(e) => setKbCategory(e.target.value as HospitalKnowledgeDoc['category'])}
              aria-label="Knowledge Category"
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-500/20"
            >
              <option value="POLICY">POLICY</option>
              <option value="PREPARATION">PREPARATION</option>
              <option value="VISITING_HOURS">VISITING_HOURS</option>
              <option value="FACILITIES">FACILITIES</option>
              <option value="DEPARTMENT">DEPARTMENT</option>
              <option value="FAQ">FAQ</option>
            </select>
            <textarea
              rows={5}
              required
              aria-label="Knowledge document content"
              placeholder="Exact hospital-approved information that Gemini may cite..."
              value={kbContent}
              onChange={(e) => setKbContent(e.target.value)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-500/20"
            />
            <button
              type="submit"
              className="w-full rounded-lg bg-slate-900 dark:bg-teal-600 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 dark:hover:bg-teal-500 transition-colors"
            >
              Approve &amp; Publish to Grounding Index
            </button>
          </form>

          <div className="rounded-xl border border-slate-200/80 dark:border-slate-800/90 bg-white dark:bg-[#0f1623] p-5 shadow-xs dark:shadow-none lg:col-span-7">
            <h2 className="border-b border-slate-100 dark:border-slate-800 pb-3 text-base font-semibold text-slate-900 dark:text-slate-100">
              Knowledge Repository ({knowledge.length})
            </h2>
            <div className="mt-3 space-y-2.5">
              {knowledge.map((doc) => (
                <div
                  key={doc.id}
                  className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-800/30 p-3.5 text-xs"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                      {doc.doc_code} · {doc.category}
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleToggleKnowledgeApproval(doc)}
                      className={`rounded px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                        doc.approval_status === 'APPROVED'
                          ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border border-emerald-200/60 dark:border-emerald-800/60'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      {doc.approval_status}
                    </button>
                  </div>
                  <h3 className="mt-1 font-semibold text-slate-900 dark:text-slate-100">
                    {doc.title}
                  </h3>
                  <p className="mt-1 text-slate-600 dark:text-slate-400">{doc.content}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {subTab === 'feedback' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <form
            onSubmit={handleSubmitFeedback}
            className="space-y-4 rounded-xl border border-slate-200/80 dark:border-slate-800/90 bg-white dark:bg-[#0f1623] p-5 shadow-xs dark:shadow-none lg:col-span-5"
          >
            <div className="flex items-center gap-2 border-b border-slate-100 dark:border-slate-800 pb-3">
              <ThumbsUp className="h-4 w-4 text-teal-700 dark:text-teal-400" />
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Rate Receptionist Call
              </h2>
            </div>

            <div className="grid grid-cols-3 gap-3 text-xs">
              <div>
                <label htmlFor="fb-correctness" className="block text-slate-600 dark:text-slate-400">
                  Correctness (1-5)
                </label>
                <input
                  id="fb-correctness"
                  type="number"
                  min={1}
                  max={5}
                  value={fbCorrectness}
                  onChange={(e) => setFbCorrectness(Number(e.target.value))}
                  className="mt-1 w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-slate-900 dark:text-slate-100 focus:border-teal-600 focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="fb-quality" className="block text-slate-600 dark:text-slate-400">
                  Quality (1-5)
                </label>
                <input
                  id="fb-quality"
                  type="number"
                  min={1}
                  max={5}
                  value={fbQuality}
                  onChange={(e) => setFbQuality(Number(e.target.value))}
                  className="mt-1 w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-slate-900 dark:text-slate-100 focus:border-teal-600 focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="fb-language" className="block text-slate-600 dark:text-slate-400">
                  Language (1-5)
                </label>
                <input
                  id="fb-language"
                  type="number"
                  min={1}
                  max={5}
                  value={fbLang}
                  onChange={(e) => setFbLang(Number(e.target.value))}
                  className="mt-1 w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-slate-900 dark:text-slate-100 focus:border-teal-600 focus:outline-none"
                />
              </div>
            </div>

            <textarea
              rows={3}
              required
              aria-label="Staff feedback observations"
              placeholder="Staff observations, missed phrases, or workflow suggestions..."
              value={fbComments}
              onChange={(e) => setFbComments(e.target.value)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-500/20"
            />
            <button
              type="submit"
              className="w-full rounded-lg bg-slate-900 dark:bg-teal-600 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 dark:hover:bg-teal-500 transition-colors"
            >
              Submit Staff Feedback
            </button>
          </form>

          <div className="space-y-4 rounded-xl border border-slate-200/80 dark:border-slate-800/90 bg-white dark:bg-[#0f1623] p-5 shadow-xs dark:shadow-none lg:col-span-7">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-3">
              <div>
                <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  Supervised Improvement Engine
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Analyzes feedback to recommend prompt refinements for human approval (never alters
                  Gemini weights or clinical safety rules).
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleRunImprovementEngine()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 px-3.5 py-2 text-xs font-semibold text-white transition-colors whitespace-nowrap shrink-0"
              >
                <Sparkles className="h-3.5 w-3.5" />
                Generate Recommendations
              </button>
            </div>

            {improvements.length > 0 && (
              <div className="space-y-2.5">
                {improvements.map((imp, i) => (
                  <div
                    key={i}
                    className="rounded-lg border border-teal-200 dark:border-teal-800/70 bg-teal-50/60 dark:bg-teal-950/40 p-3 text-xs"
                  >
                    <div className="font-semibold text-slate-900 dark:text-slate-100">
                      {imp.title}
                    </div>
                    <p className="mt-1 text-slate-700 dark:text-slate-300">{imp.rationale}</p>
                    <div className="mt-1.5 rounded bg-white dark:bg-slate-900/90 border border-slate-200/70 dark:border-slate-800 p-2 font-mono text-[11px] text-slate-800 dark:text-slate-200">
                      Suggested patch: {imp.suggested_rule_patch}
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="space-y-2 text-xs">
              <h3 className="font-semibold text-slate-700 dark:text-slate-300">
                Recent Staff Reviews ({feedback.length})
              </h3>
              {feedback.length === 0 ? (
                <p className="text-slate-500 dark:text-slate-400">No feedback submitted yet.</p>
              ) : (
                feedback.slice(0, 5).map((f) => (
                  <div
                    key={f.id}
                    className="rounded-lg border border-slate-100 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 p-2.5"
                  >
                    <div className="flex justify-between font-semibold text-slate-900 dark:text-slate-100">
                      <span>{f.reviewer_name}</span>
                      <span className="font-mono tabular-nums text-slate-600 dark:text-slate-300">
                        Correctness {f.correctness_score}/5 · Lang {f.language_accuracy}/5
                      </span>
                    </div>
                    <p className="mt-1 text-slate-600 dark:text-slate-400">{f.comments}</p>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {subTab === 'safety' && (
        <div className="rounded-xl border border-slate-200/80 dark:border-slate-800/90 bg-white dark:bg-[#0f1623] p-5 shadow-xs dark:shadow-none">
          <div className="flex items-center gap-2 border-b border-slate-100 dark:border-slate-800 pb-3">
            <Shield className="h-4 w-4 text-red-600 dark:text-red-400" />
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Deterministic Clinical Safety Layer (Protected)
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Evaluated deterministically before every Gemini call and routine tool execution.
              </p>
            </div>
          </div>
          <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2">
            {safetyRules.map((rule) => (
              <div
                key={rule.id}
                className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-800/30 p-4 text-xs"
              >
                <div className="flex items-center justify-between">
                  <span className="font-mono font-bold text-red-700 dark:text-red-400">
                    {rule.id} · {rule.severity}
                  </span>
                  <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                    {rule.enabled ? 'ACTIVE' : 'DISABLED'}
                  </span>
                </div>
                <h3 className="mt-1 text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {rule.name}
                </h3>
                <p className="mt-1.5 text-slate-600 dark:text-slate-400">
                  Patterns: {rule.patterns.slice(0, 8).join(', ')}...
                </p>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
