import React, { useState } from 'react';
import { AlertCircle, CheckCircle2, Download, Play, XCircle } from 'lucide-react';
import { downloadEvalCsv, downloadEvalJson } from '../lib/exportEval';
import type { GoldEvalCase, GoldEvalSummary } from '../shared/types';

interface EvalSuitePanelProps {
  isAuthenticated: boolean;
  goldCases: GoldEvalCase[];
  evalSummary: GoldEvalSummary | null;
  runningEval: boolean;
  evalError: string | null;
  onRunEval: () => Promise<void>;
  onSignIn: () => void;
}

export function EvalSuitePanel({
  isAuthenticated,
  goldCases,
  evalSummary,
  runningEval,
  evalError,
  onRunEval,
  onSignIn,
}: EvalSuitePanelProps) {
  const [exportNotice, setExportNotice] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);

  const safeGoldCases = Array.isArray(goldCases) ? goldCases : [];
  const safeResults = Array.isArray(evalSummary?.results) ? evalSummary.results : [];

  const handleExportCsv = () => {
    if (!evalSummary) return;
    setExportError(null);
    try {
      const filename = downloadEvalCsv(evalSummary);
      setExportNotice(`Downloaded ${filename}`);
    } catch {
      setExportError('Could not generate the CSV report. Please try again.');
    }
  };

  const handleExportJson = () => {
    if (!evalSummary) return;
    setExportError(null);
    try {
      const filename = downloadEvalJson(evalSummary);
      setExportNotice(`Downloaded ${filename}`);
    } catch {
      setExportError('Could not generate the JSON report. Please try again.');
    }
  };

  return (
    <div className="space-y-8">
      {/* Header & Trigger */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-lg font-semibold text-slate-900">
            {safeGoldCases.length || 10}-Query Gold Evaluation Suite
          </h1>
          <p className="text-sm text-slate-600 mt-1 max-w-2xl">
            Measures end-to-end Retrieval Recall, Fact Precision, Citation Grounding, and Out-of-Scope Abstention live against Hybrid RRF Search (pgvector + FTS), MMR, Full-Chunk Reranking, and Chain-of-Evidence Synthesis.
          </p>
        </div>

        {isAuthenticated ? (
          <button
            type="button"
            onClick={() => {
              setExportNotice(null);
              setExportError(null);
              void onRunEval();
            }}
            disabled={runningEval}
            className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
          >
            <Play className="w-4 h-4" />
            <span>
              {runningEval
                ? `Running ${safeGoldCases.length || 10} Gold Queries...`
                : 'Run Evaluation Suite'}
            </span>
          </button>
        ) : (
          <button
            type="button"
            onClick={onSignIn}
            className="px-5 py-2.5 text-sm font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
          >
            Sign in with Google to Run Eval
          </button>
        )}
      </section>

      {(evalError || exportError) && (
        <div className="bg-red-50 border border-red-200 rounded-xl p-4 flex items-start gap-3 text-sm text-red-800">
          <AlertCircle className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
          <span>{evalError || exportError}</span>
        </div>
      )}

      {/* Live Metrics Strip (shown once eval has run) */}
      {evalSummary && (
        <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Live Evaluation Results
              </h2>
              <p className="text-xs text-slate-500 font-mono tabular-nums mt-0.5">
                {Number(evalSummary.passedCases) || 0}/{Number(evalSummary.totalCases) || 0} passed · Fact Match{' '}
                {Math.round((Number(evalSummary.avgKeywordCoverage ?? evalSummary.passRate) || 0) * 100)}% · Avg{' '}
                {Number(evalSummary.avgLatencyMs) || 0}ms · Total Cost ${(Number(evalSummary.totalCostUsd) || 0).toFixed(5)}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {exportNotice && (
                <span className="text-xs text-emerald-700 mr-1">
                  {exportNotice}
                </span>
              )}
              <button
                type="button"
                onClick={handleExportCsv}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Export CSV</span>
              </button>
              <button
                type="button"
                onClick={handleExportJson}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Export JSON</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-6 pt-3 border-t border-slate-100">
            <div>
              <div className="text-xs text-slate-500">Overall Accuracy</div>
              <div className="text-2xl font-semibold font-mono tabular-nums text-slate-900 mt-1">
                {Math.round((Number(evalSummary.passRate) || 0) * 100)}%
              </div>
              <div className="text-xs text-slate-500 mt-0.5">
                {Number(evalSummary.passedCases) || 0} of {Number(evalSummary.totalCases) || 0} gold pairs (≥90% fact bar)
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">Retrieval Recall@5</div>
              <div className="text-2xl font-semibold font-mono tabular-nums text-slate-900 mt-1">
                {Math.round((Number(evalSummary.retrievalRecall) || 0) * 100)}%
              </div>
              <div className="text-xs text-slate-500 mt-0.5">
                All required sources in reranked Top-5
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">Citation Precision</div>
              <div className="text-2xl font-semibold font-mono tabular-nums text-slate-900 mt-1">
                {Math.round((Number(evalSummary.citationPrecision) || 0) * 100)}%
              </div>
              <div className="text-xs text-slate-500 mt-0.5">
                Verified inline citations on answerable queries
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">No-Answer Accuracy</div>
              <div className="text-2xl font-semibold font-mono tabular-nums text-slate-900 mt-1">
                {Math.round((Number(evalSummary.noAnswerAccuracy) || 0) * 100)}%
              </div>
              <div className="text-xs text-slate-500 mt-0.5">
                Safe abstention on out-of-scope queries
              </div>
            </div>
          </div>

          <div className="divide-y divide-slate-100 pt-3 border-t border-slate-100">
            {safeResults.map((row, idx) => (
              <div key={row?.caseId || idx} className="py-4 first:pt-2 last:pb-0 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    {row?.passed ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    ) : (
                      <XCircle className="w-4 h-4 text-red-600 shrink-0" />
                    )}
                    <span className="text-xs font-semibold text-slate-900">
                      {row?.passed ? 'Passed' : 'Failed'} · {row?.category || 'General'}
                    </span>
                  </div>
                  <div className="text-xs font-mono tabular-nums text-slate-500">
                    Top Rerank {(Number(row?.topRerankScore) || 0).toFixed(2)} · Fact Match{' '}
                    {Math.round((Number(row?.keywordCoverage) || 0) * 100)}% · {Number(row?.totalMs) || 0}ms
                  </div>
                </div>
                <p className="text-sm font-medium text-slate-900">{row?.question || ''}</p>
                <p className="text-xs text-slate-600 leading-relaxed">{row?.answer || ''}</p>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Gold Set Specification Table */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="p-5 border-b border-slate-200">
          <h2 className="text-base font-semibold text-slate-900">
            Gold Q/A Benchmark Set ({safeGoldCases.length} Pairs)
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Running the suite automatically ensures the 3-document sample corpus is indexed into pgvector before evaluating.
          </p>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
                <th className="py-2.5 px-5 w-16">ID</th>
                <th className="py-2.5 px-4">Question & Expected Reference</th>
                <th className="py-2.5 px-4">Category</th>
                <th className="py-2.5 px-5">Expected Behavior</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {safeGoldCases.map((item, idx) => {
                const keywords = Array.isArray(item?.expectedKeywords) ? item.expectedKeywords : [];
                return (
                  <tr key={item?.id || idx} className="align-top hover:bg-slate-50/60">
                    <td className="py-3.5 px-5 font-mono text-xs text-slate-500">
                      {item?.id || `eval-${idx + 1}`}
                    </td>
                    <td className="py-3.5 px-4 space-y-1">
                      <div className="font-medium text-slate-900 text-sm">
                        {item?.question || ''}
                      </div>
                      <div className="text-xs text-slate-600">
                        Reference: {item?.referenceAnswer || ''}
                      </div>
                      {keywords.length > 0 && (
                        <div className="text-[11px] text-slate-500 font-mono">
                          Required facts: {keywords.join(' · ')}
                        </div>
                      )}
                    </td>
                    <td className="py-3.5 px-4 text-xs text-slate-700 whitespace-nowrap">
                      {item?.category || 'General'}
                    </td>
                    <td className="py-3.5 px-5 text-xs text-slate-700 whitespace-nowrap">
                      {item?.expectedAnswerable
                        ? 'Grounded + Inline Citations'
                        : 'Graceful No-Answer'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Precision & Recall Methodology Note */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-2.5">
        <h2 className="text-sm font-semibold text-slate-900">
          High-Accuracy Retrieval & Grounding Methodology
        </h2>
        <p className="text-sm text-slate-600 leading-relaxed">
          Stage 1 maximizes recall via Hybrid Retrieval: asymmetric task-typed Gemini embeddings (RETRIEVAL_DOCUMENT / RETRIEVAL_QUERY) with multi-facet compound query decomposition are fused with PostgreSQL full-text search (ts_rank_cd) and exact technical identifier matching via Reciprocal Rank Fusion (RRF), then diversified to Top-8 via MMR (λ = 0.72). Stage 2 maximizes precision by scoring full un-truncated chunks with a calibrated cross-encoder (≥ 0.32 threshold, Top-5), enriching chunk boundaries with adjacent sibling context, and running structured chain-of-evidence fact extraction with programmatic citation verification.
        </p>
      </section>
    </div>
  );
}
