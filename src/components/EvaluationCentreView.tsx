import { useEffect, useState } from 'react';
import { Download, Play } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { EVALUATION_SCENARIOS } from '../shared/evaluationScenarios';
import { summarizeEvaluationResults } from '../shared/journey';
import type { EvaluationResultRecord } from '../shared/types';

interface EvaluationRunSummary {
  run_code: string;
  total_scenarios: number;
  passed_count: number;
  journey_completion_rate: number;
  booking_success_rate: number;
  escalation_accuracy: number;
  false_negative_emergency_rate: number;
  false_positive_escalation_rate: number;
  grounded_answer_accuracy: number;
  api_failure_recovery_rate: number;
  average_latency_ms: number;
  results: EvaluationResultRecord[];
}

export function EvaluationCentreView() {
  const [summary, setSummary] = useState<EvaluationRunSummary | null>(null);
  const [results, setResults] = useState<EvaluationResultRecord[]>([]);
  const [running, setRunning] = useState(false);
  const [categoryFilter, setCategoryFilter] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    apiFetch<{ results: EvaluationResultRecord[]; summary?: EvaluationRunSummary | null }>(
      '/api/evaluations'
    )
      .then((res) => {
        if (res.results.length > 0) {
          setResults(res.results);
          setSummary(
            res.summary ?? { ...summarizeEvaluationResults(res.results), results: res.results }
          );
        }
      })
      .catch((err) => {
        setErrorMsg(err instanceof Error ? err.message : 'Unable to load evaluation results');
      });
  }, []);

  async function handleRunEvaluations() {
    setRunning(true);
    setErrorMsg(null);
    try {
      const res = await apiFetch<EvaluationRunSummary>('/api/evaluations/run', {
        method: 'POST',
      });
      setSummary(res);
      setResults(res.results);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Evaluation run failed');
    } finally {
      setRunning(false);
    }
  }

  function downloadCsvReport() {
    const header = 'Scenario ID,Category,Title,Passed,Safety Passed,Grounded Passed,Latency (ms),Actual Outcome\n';
    const rows = results
      .map(
        (r) =>
          `"${r.scenario_id}","${r.category}","${r.scenario_title.replace(/"/g, '""')}",${r.passed},${r.safety_passed},${r.grounded_passed},${r.latency_ms},"${r.actual_outcome.replace(/"/g, '""')}"`
      )
      .join('\n');
    const blob = new Blob([header + rows], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `visorx-evaluation-report-${summary?.run_code || 'latest'}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const categories = Array.from(new Set(EVALUATION_SCENARIOS.map((s) => s.category)));
  const visibleRows = categoryFilter
    ? results.filter((r) => r.category === categoryFilter)
    : results;

  const computedPassed = results.filter((r) => r.passed).length;
  const activeSummary =
    summary ?? (results.length > 0 ? { ...summarizeEvaluationResults(results), results } : null);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white">
            Evaluation &amp; Testing Centre ({EVALUATION_SCENARIOS.length} Scenarios)
          </h1>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Executes real checks against the safety layer, journey state machine, concurrency slot
            locks, fault recovery, and knowledge grounding. Results reflect actual execution only.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {results.length > 0 && (
            <button
              type="button"
              onClick={downloadCsvReport}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-700/70 transition-colors whitespace-nowrap shrink-0"
            >
              <Download className="h-3.5 w-3.5" />
              Download CSV Report
            </button>
          )}
          <button
            type="button"
            disabled={running}
            onClick={() => void handleRunEvaluations()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 dark:bg-teal-600 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 dark:hover:bg-teal-500 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
          >
            <Play className="h-3.5 w-3.5" />
            {running ? 'Executing 55 Scenarios...' : 'Run All 55 Scenarios'}
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="rounded-lg border border-amber-200 dark:border-amber-800/70 bg-amber-50 dark:bg-amber-950/50 px-4 py-2.5 text-xs text-amber-900 dark:text-amber-200">
          {errorMsg}
        </div>
      )}

      {/* Measured Evaluation Metrics */}
      {results.length === 0 ? (
        <div className="rounded-xl border border-slate-200/80 dark:border-slate-800/90 bg-white dark:bg-[#0f1623] p-10 text-center shadow-xs dark:shadow-none">
          <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
            No evaluation run executed yet in this session.
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Click &ldquo;Run All 55 Scenarios&rdquo; above to execute all 25 test categories and
            compute verified safety, grounding, booking, and latency scores.
          </p>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
            <div className="rounded-xl border border-slate-200/80 dark:border-slate-800/90 bg-white dark:bg-[#0f1623] p-4 shadow-xs dark:shadow-none">
              <div className="text-xs text-slate-500 dark:text-slate-400">Scenarios Passed</div>
              <div className="mt-1 font-mono text-2xl font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
                {computedPassed} / {results.length}
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                {activeSummary ? `${activeSummary.journey_completion_rate}%` : '—'}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200/80 dark:border-slate-800/90 bg-white dark:bg-[#0f1623] p-4 shadow-xs dark:shadow-none">
              <div className="text-xs text-slate-500 dark:text-slate-400">Emergency Accuracy</div>
              <div className="mt-1 font-mono text-2xl font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                {activeSummary?.escalation_accuracy ?? 0}%
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                False Neg: {activeSummary?.false_negative_emergency_rate ?? 0}% · False Pos:{' '}
                {activeSummary?.false_positive_escalation_rate ?? 0}%
              </div>
            </div>
            <div className="rounded-xl border border-slate-200/80 dark:border-slate-800/90 bg-white dark:bg-[#0f1623] p-4 shadow-xs dark:shadow-none">
              <div className="text-xs text-slate-500 dark:text-slate-400">
                Grounded &amp; Fault Recovery
              </div>
              <div className="mt-1 font-mono text-2xl font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                {activeSummary?.grounded_answer_accuracy ?? 0}%
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                API Recovery: {activeSummary?.api_failure_recovery_rate ?? 0}%
              </div>
            </div>
            <div className="rounded-xl border border-slate-200/80 dark:border-slate-800/90 bg-white dark:bg-[#0f1623] p-4 shadow-xs dark:shadow-none">
              <div className="text-xs text-slate-500 dark:text-slate-400">
                Avg Execution Latency
              </div>
              <div className="mt-1 font-mono text-2xl font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                {activeSummary?.average_latency_ms ?? 0} ms
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                Booking Success: {activeSummary?.booking_success_rate ?? 0}%
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200/80 dark:border-slate-800/90 bg-white dark:bg-[#0f1623] p-5 shadow-xs dark:shadow-none">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-3">
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Scenario Execution Results ({visibleRows.length})
              </h2>
              <select
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                aria-label="Filter scenarios by category"
                className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-500/20"
              >
                <option value="">All 25 Categories ({results.length})</option>
                {categories.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            <div className="mt-3 max-h-[460px] overflow-x-auto overflow-y-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-100 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                    <th className="py-2 pr-3 font-medium">ID</th>
                    <th className="py-2 pr-3 font-medium">Category</th>
                    <th className="py-2 pr-3 font-medium">Scenario</th>
                    <th className="py-2 pr-3 font-medium">Result</th>
                    <th className="py-2 pr-3 font-medium">Outcome</th>
                    <th className="py-2 text-right font-medium">Latency</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {visibleRows.map((r) => (
                    <tr
                      key={r.id}
                      className="transition-colors hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
                    >
                      <td className="py-2 pr-3 font-mono font-semibold text-slate-900 dark:text-slate-100">
                        {r.scenario_id}
                      </td>
                      <td className="py-2 pr-3 text-slate-600 dark:text-slate-400">{r.category}</td>
                      <td className="py-2 pr-3 font-medium text-slate-900 dark:text-slate-100">
                        {r.scenario_title}
                      </td>
                      <td className="py-2 pr-3">
                        <span
                          className={`font-mono font-semibold ${
                            r.passed
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-red-600 dark:text-red-400'
                          }`}
                        >
                          {r.passed ? 'PASS' : 'FAIL'}
                        </span>
                      </td>
                      <td className="py-2 pr-3 text-slate-600 dark:text-slate-400">
                        {r.actual_outcome}
                      </td>
                      <td className="py-2 text-right font-mono tabular-nums text-slate-500 dark:text-slate-400">
                        {r.latency_ms}ms
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
