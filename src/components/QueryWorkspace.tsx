import React, { useState, useRef } from 'react';
import {
  AlertCircle,
  ArrowDownRight,
  ArrowUpRight,
  BookOpen,
  CheckCircle2,
  Clock,
  Minus,
  Search,
  SlidersHorizontal,
} from 'lucide-react';
import type {
  DocumentSummary,
  QueryLogItem,
  QueryResponsePayload,
  RerankerMode,
} from '../shared/types';

interface QueryWorkspaceProps {
  isAuthenticated: boolean;
  cohereConfigured: boolean;
  documents: DocumentSummary[];
  history: QueryLogItem[];
  onSignIn: () => void;
  onLoadSample: () => Promise<void>;
  loadingSample: boolean;
  onRunQuery: (params: {
    query: string;
    topK: number;
    mmrLambda: number;
    rerankTopN: number;
    rerankerMode: RerankerMode;
  }) => Promise<QueryResponsePayload | null>;
  lastResult: QueryResponsePayload | null;
  querying: boolean;
  queryError: string | null;
  onNavigateToIngest: () => void;
}

const SAMPLE_PROMPTS = [
  'What default hnsw.ef_search value does Atlas use, and what Recall@10 and p99 latency does it achieve?',
  'Compare Meridian query audit log retention for Standard vs Enterprise workspaces.',
  'What are the baseline QPM and burst multiplier limits for Helios Enterprise workspaces?',
  'What quarterly dividend payout did Atlas announce for FY2027?',
];

export function QueryWorkspace({
  isAuthenticated,
  cohereConfigured,
  documents,
  history,
  onSignIn,
  onLoadSample,
  loadingSample,
  onRunQuery,
  lastResult,
  querying,
  queryError,
  onNavigateToIngest,
}: QueryWorkspaceProps) {
  const [queryText, setQueryText] = useState('');
  const [topK, setTopK] = useState(8);
  const [mmrLambda, setMmrLambda] = useState(0.72);
  const [rerankTopN, setRerankTopN] = useState(5);
  const [rerankerMode, setRerankerMode] = useState<RerankerMode>('auto');
  const [showControls, setShowControls] = useState(false);
  const [activeCitation, setActiveCitation] = useState<number | null>(null);
  const [traceStage, setTraceStage] = useState<'reranked' | 'retrieved'>('reranked');

  const sourceRefs = useRef<Record<number, HTMLDivElement | null>>({});

  const safeDocuments = Array.isArray(documents) ? documents : [];
  const safeHistory = Array.isArray(history) ? history : [];
  const citedIndices = Array.isArray(lastResult?.citedIndices) ? lastResult.citedIndices : [];
  const citedSources = Array.isArray(lastResult?.citedSources) ? lastResult.citedSources : [];
  const rerankedChunks = Array.isArray(lastResult?.rerankedChunks)
    ? lastResult.rerankedChunks
    : [];
  const retrievedChunks = Array.isArray(lastResult?.retrievedChunks)
    ? lastResult.retrievedChunks
    : [];

  const totalChunks = safeDocuments.reduce((acc, doc) => acc + (Number(doc?.chunkCount) || 0), 0);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!queryText.trim() || querying) return;
    setActiveCitation(null);
    await onRunQuery({
      query: queryText.trim(),
      topK,
      mmrLambda,
      rerankTopN,
      rerankerMode,
    });
  };

  const handleCitationClick = (idx: number) => {
    setActiveCitation(idx);
    const el = sourceRefs.current[idx];
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  };

  const renderAnswerWithCitations = (text: string) => {
    const safeText = typeof text === 'string' ? text : '';
    const parts = safeText.split(/(\[\d+\])/g);
    return parts.map((part, idx) => {
      const match = part.match(/^\[(\d+)\]$/);
      if (match) {
        const citationNum = Number(match[1]);
        const isSelected = activeCitation === citationNum;
        return (
          <button
            key={idx}
            type="button"
            onClick={() => handleCitationClick(citationNum)}
            className={`inline-flex items-center justify-center mx-0.5 px-1.5 py-0.5 text-xs font-mono font-medium rounded transition-colors align-baseline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600 ${
              isSelected
                ? 'bg-blue-600 text-white'
                : 'bg-blue-50 text-blue-700 hover:bg-blue-100'
            }`}
            title={`Jump to Source [${citationNum}]`}
          >
            [{citationNum}]
          </button>
        );
      }
      return <React.Fragment key={idx}>{part}</React.Fragment>;
    });
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
      {/* Primary Column: Query Box, Grounded Answer, Cited Sources */}
      <div className="lg:col-span-7 space-y-6">
        <section className="bg-white border border-slate-200 rounded-xl p-6">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <div>
              <h1 className="text-lg font-semibold text-slate-900">
                Ask Your Knowledge Base
              </h1>
              <p className="text-sm text-slate-500 mt-0.5">
                {isAuthenticated ? (
                  <>
                    <span className="font-mono tabular-nums text-slate-700">
                      {safeDocuments.length}
                    </span>{' '}
                    documents ·{' '}
                    <span className="font-mono tabular-nums text-slate-700">
                      {totalChunks}
                    </span>{' '}
                    indexed vectors in pgvector
                  </>
                ) : (
                  'Sign in with Google to query your private pgvector index'
                )}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowControls((v) => !v)}
              className="inline-flex items-center gap-2 px-3 py-2 text-xs font-medium text-slate-700 bg-slate-50 border border-slate-200 rounded-lg hover:bg-slate-100 transition-colors whitespace-nowrap shrink-0"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>Retrieval Settings</span>
            </button>
          </div>

          {showControls && (
            <div className="space-y-4 p-4 mb-4 bg-slate-50 border border-slate-200 rounded-lg">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <label className="block">
                  <span className="flex items-center justify-between text-xs font-medium text-slate-700 mb-1.5">
                    <span>MMR Top-K</span>
                    <span className="font-mono tabular-nums text-slate-900">{topK}</span>
                  </span>
                  <input
                    type="range"
                    min={4}
                    max={12}
                    step={1}
                    value={topK}
                    onChange={(e) => {
                      const nextK = Number(e.target.value);
                      setTopK(nextK);
                      if (rerankTopN > nextK) setRerankTopN(nextK);
                    }}
                    className="w-full accent-blue-600"
                  />
                </label>

                <label className="block">
                  <span className="flex items-center justify-between text-xs font-medium text-slate-700 mb-1.5">
                    <span>MMR Diversity (λ)</span>
                    <span className="font-mono tabular-nums text-slate-900">
                      {mmrLambda.toFixed(2)}
                    </span>
                  </span>
                  <input
                    type="range"
                    min={0.3}
                    max={1.0}
                    step={0.05}
                    value={mmrLambda}
                    onChange={(e) => setMmrLambda(Number(e.target.value))}
                    className="w-full accent-blue-600"
                  />
                </label>

                <label className="block">
                  <span className="flex items-center justify-between text-xs font-medium text-slate-700 mb-1.5">
                    <span>Rerank Top-N</span>
                    <span className="font-mono tabular-nums text-slate-900">
                      {rerankTopN}
                    </span>
                  </span>
                  <input
                    type="range"
                    min={1}
                    max={Math.min(8, topK)}
                    step={1}
                    value={rerankTopN}
                    onChange={(e) => setRerankTopN(Number(e.target.value))}
                    className="w-full accent-blue-600"
                  />
                </label>
              </div>

              <div className="pt-3 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="text-xs font-medium text-slate-700">
                    Reranker Provider
                  </div>
                  <div className="text-[11px] text-slate-500 mt-0.5">
                    {cohereConfigured
                      ? 'Cohere rerank-v3.5 key detected · Auto prioritizes Cohere'
                      : 'Add COHERE_API_KEY in Settings > Secrets to enable Cohere rerank-v3.5'}
                  </div>
                </div>
                <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
                  {(
                    [
                      { id: 'auto', label: 'Auto' },
                      { id: 'cohere', label: 'Cohere v3.5' },
                      { id: 'gemini', label: 'Gemini' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setRerankerMode(opt.id)}
                      className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                        rerankerMode === opt.id
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-3">
            <div className="relative">
              <textarea
                rows={3}
                value={queryText}
                onChange={(e) => setQueryText(e.target.value)}
                onKeyDown={(e) => {
                  if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                    e.preventDefault();
                    if (isAuthenticated && queryText.trim() && !querying) {
                      void onRunQuery({
                        query: queryText.trim(),
                        topK,
                        mmrLambda,
                        rerankTopN,
                        rerankerMode,
                      });
                    }
                  }
                }}
                placeholder="Ask a specific question grounded in your indexed documents..."
                className="w-full px-4 py-3 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600 resize-none"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="text-xs text-slate-500">
                Pipeline: Embed (768d) → pgvector + MMR → Cross-Encoder Rerank → Cited Answer
              </span>

              {isAuthenticated ? (
                <button
                  type="submit"
                  disabled={querying || !queryText.trim()}
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0"
                >
                  <Search className="w-4 h-4" />
                  <span>{querying ? 'Running Pipeline...' : 'Run RAG Query'}</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onSignIn}
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
                >
                  <span>Sign in with Google to Query</span>
                </button>
              )}
            </div>
          </form>

          {/* Quick Test Prompts */}
          <div className="mt-5 pt-4 border-t border-slate-100">
            <p className="text-xs font-medium text-slate-500 mb-2">
              Sample test queries (includes one out-of-scope no-answer check)
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {SAMPLE_PROMPTS.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  onClick={() => setQueryText(prompt)}
                  className="text-left px-3 py-2 text-xs text-slate-700 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-lg transition-colors line-clamp-2"
                >
                  {prompt}
                </button>
              ))}
            </div>
          </div>
        </section>

        {/* Empty Corpus Prompt */}
        {isAuthenticated && safeDocuments.length === 0 && (
          <section className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Your vector index is currently empty
              </h2>
              <p className="text-sm text-slate-600 mt-1">
                Load the 3-document engineering sample corpus or paste your own text to test retrieval, reranking, and grounded citations.
              </p>
            </div>
            <div className="flex items-center gap-3 shrink-0">
              <button
                type="button"
                onClick={onNavigateToIngest}
                className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap"
              >
                Paste or Upload
              </button>
              <button
                type="button"
                onClick={() => void onLoadSample()}
                disabled={loadingSample}
                className="px-4 py-2 text-xs font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-50 transition-colors whitespace-nowrap"
              >
                {loadingSample ? 'Indexing Sample...' : 'Load Sample Corpus'}
              </button>
            </div>
          </section>
        )}

        {/* Error Banner */}
        {queryError && (
          <div className="bg-red-50 border border-red-200 rounded-xl p-4 flex items-start gap-3">
            <AlertCircle className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
            <div className="text-sm text-red-800">{queryError}</div>
          </div>
        )}

        {/* Loading Skeleton */}
        {querying && (
          <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <div className="h-4 w-48 bg-slate-200 rounded animate-pulse" />
            <div className="space-y-2.5">
              <div className="h-3.5 w-full bg-slate-100 rounded animate-pulse" />
              <div className="h-3.5 w-11/12 bg-slate-100 rounded animate-pulse" />
              <div className="h-3.5 w-4/5 bg-slate-100 rounded animate-pulse" />
            </div>
            <div className="pt-3 border-t border-slate-100 flex items-center gap-6">
              <div className="h-3 w-24 bg-slate-100 rounded animate-pulse" />
              <div className="h-3 w-24 bg-slate-100 rounded animate-pulse" />
              <div className="h-3 w-24 bg-slate-100 rounded animate-pulse" />
            </div>
          </section>
        )}

        {/* Grounded Answer & Cited Source Snippets */}
        {!querying && lastResult && (
          <>
            <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
                <div className="flex items-center gap-2">
                  {lastResult.answerable ? (
                    <>
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                      <h2 className="text-sm font-semibold text-slate-900">
                        Grounded Answer
                      </h2>
                    </>
                  ) : (
                    <>
                      <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
                      <h2 className="text-sm font-semibold text-slate-900">
                        No Verifiable Answer Found (Safe Abstention)
                      </h2>
                    </>
                  )}
                </div>
                <div className="text-xs text-slate-500 font-mono tabular-nums">
                  {lastResult.llmModel || 'Gemini'} · {citedIndices.length} cited source
                  {citedIndices.length === 1 ? '' : 's'}
                </div>
              </div>

              <div className="text-[15px] leading-relaxed text-slate-800 whitespace-pre-line">
                {renderAnswerWithCitations(lastResult.answer || '')}
              </div>

              <p className="text-xs text-slate-500 pt-2 border-t border-slate-100">
                {lastResult.groundingNote || ''}
              </p>

              {/* Timing & Cost Strip */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-3 border-t border-slate-100">
                <div>
                  <div className="text-xs text-slate-500">Total Latency</div>
                  <div className="text-sm font-semibold font-mono tabular-nums text-slate-900 mt-0.5">
                    {(Number(lastResult.timing?.totalMs) || 0).toLocaleString()} ms
                  </div>
                </div>
                <div>
                  <div className="text-xs text-slate-500">Prompt Tokens</div>
                  <div className="text-sm font-semibold font-mono tabular-nums text-slate-900 mt-0.5">
                    {(Number(lastResult.usage?.totalPromptTokens) || 0).toLocaleString()}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-slate-500">Output Tokens</div>
                  <div className="text-sm font-semibold font-mono tabular-nums text-slate-900 mt-0.5">
                    {(Number(lastResult.usage?.totalCompletionTokens) || 0).toLocaleString()}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-slate-500">Est. Request Cost</div>
                  <div className="text-sm font-semibold font-mono tabular-nums text-slate-900 mt-0.5">
                    ${(Number(lastResult.usage?.estimatedCostUsd) || 0).toFixed(5)}
                  </div>
                </div>
              </div>
            </section>

            {/* Numbered Source Snippets */}
            <section className="bg-white border border-slate-200 rounded-xl p-6">
              <div className="flex items-center justify-between gap-4 mb-4">
                <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                  <BookOpen className="w-4 h-4 text-slate-500" />
                  <span>Source Snippets Passed to LLM</span>
                </h3>
                <span className="text-xs text-slate-500 font-mono tabular-nums">
                  {citedSources.length} kept after rerank
                </span>
              </div>

              {citedSources.length === 0 ? (
                <p className="text-sm text-slate-500">
                  No chunks crossed the reranker relevance threshold (0.28) for this query.
                </p>
              ) : (
                <div className="divide-y divide-slate-100">
                  {citedSources.map((src, idx) => {
                    if (!src) return null;
                    const citIdx = src.citationIndex ?? 0;
                    const isCited = citedIndices.includes(citIdx);
                    const isHighlighted = activeCitation === citIdx;
                    return (
                      <div
                        key={src.id ?? idx}
                        ref={(el) => {
                          if (citIdx) sourceRefs.current[citIdx] = el;
                        }}
                        className={`py-4 first:pt-0 last:pb-0 transition-colors ${
                          isHighlighted ? 'bg-blue-50/70 -mx-3 px-3 rounded-lg' : ''
                        }`}
                      >
                        <div className="flex flex-wrap items-baseline justify-between gap-2 mb-1.5">
                          <div className="flex items-baseline gap-2 min-w-0">
                            <span className="font-mono text-xs font-semibold text-blue-700 shrink-0">
                              [{citIdx}]
                            </span>
                            <span className="text-sm font-semibold text-slate-900 truncate">
                              {src.title || 'Untitled Document'}
                            </span>
                          </div>
                          <div className="text-xs text-slate-500 font-mono tabular-nums shrink-0">
                            Rerank {(Number(src.rerankScore) || 0).toFixed(2)} · Cosine{' '}
                            {(Number(src.vectorScore) || 0).toFixed(2)}
                            {isCited ? ' · Cited' : ' · Context'}
                          </div>
                        </div>

                        <div className="text-xs text-slate-500 mb-2">
                          <span>Section: {src.section || 'General'}</span>
                          <span aria-hidden="true"> · </span>
                          <span>Source: {src.source || 'Unknown'}</span>
                          <span aria-hidden="true"> · </span>
                          <span className="font-mono tabular-nums">
                            Chunk {(Number(src.position) || 0) + 1}/{Number(src.totalChunks) || 1}
                          </span>
                        </div>

                        <p className="text-sm text-slate-700 leading-relaxed whitespace-pre-line">
                          {src.content || ''}
                        </p>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </>
        )}
      </div>

      {/* Right Column: Pipeline Stage Timing, Retrieved vs Reranked Trace, Query History */}
      <aside className="lg:col-span-5 space-y-6">
        {/* Stage Breakdown */}
        <section className="bg-white border border-slate-200 rounded-xl p-6">
          <div className="flex items-center justify-between gap-2 mb-4">
            <h2 className="text-sm font-semibold text-slate-900">
              Retrieval & Reranker Trace
            </h2>
            {lastResult && (
              <div className="flex items-center gap-1 p-0.5 bg-slate-100 rounded-lg">
                <button
                  type="button"
                  onClick={() => setTraceStage('reranked')}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    traceStage === 'reranked'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Reranked ({rerankedChunks.length})
                </button>
                <button
                  type="button"
                  onClick={() => setTraceStage('retrieved')}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    traceStage === 'retrieved'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  MMR Stage ({retrievedChunks.length})
                </button>
              </div>
            )}
          </div>

          {!lastResult ? (
            <div className="text-sm text-slate-500 space-y-2">
              <p>
                Run a query to inspect live stage timings, pgvector cosine similarity, MMR diversity selection, and cross-encoder rank changes.
              </p>
            </div>
          ) : (
            <div className="space-y-5">
              {/* Latency breakdown bar */}
              <div className="grid grid-cols-4 gap-2 pb-4 border-b border-slate-100">
                <div>
                  <div className="text-[11px] text-slate-500">Embed</div>
                  <div className="text-xs font-mono tabular-nums font-medium text-slate-900 mt-0.5">
                    {Number(lastResult.timing?.embedMs) || 0}ms
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-500">Vector+MMR</div>
                  <div className="text-xs font-mono tabular-nums font-medium text-slate-900 mt-0.5">
                    {Number(lastResult.timing?.retrieveMs) || 0}ms
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-500">Rerank</div>
                  <div className="text-xs font-mono tabular-nums font-medium text-slate-900 mt-0.5">
                    {Number(lastResult.timing?.rerankMs) || 0}ms
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-500">Generate</div>
                  <div className="text-xs font-mono tabular-nums font-medium text-slate-900 mt-0.5">
                    {Number(lastResult.timing?.generateMs) || 0}ms
                  </div>
                </div>
              </div>

              <div className="text-xs text-slate-500">
                Reranker:{' '}
                <span className="text-slate-800 font-medium">
                  {lastResult.rerankerProvider || 'Cross-Encoder'}
                </span>
              </div>

              {lastResult.rerankerNotice && (
                <div className="bg-amber-50 border border-amber-200 rounded-lg p-3 flex items-start gap-2 text-xs text-amber-900">
                  <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  <span>{lastResult.rerankerNotice}</span>
                </div>
              )}

              {traceStage === 'reranked' ? (
                <div className="divide-y divide-slate-100">
                  {rerankedChunks.map((chunk, idx) => {
                    if (!chunk) return null;
                    const rankDelta = Number(chunk.rankDelta) || 0;
                    return (
                      <div key={chunk.id ?? idx} className="py-3 first:pt-0 last:pb-0 space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="font-mono text-xs font-semibold text-slate-700 tabular-nums shrink-0">
                              #{Number(chunk.rerankRank) || idx + 1}
                            </span>
                            <span className="text-xs font-semibold text-slate-900 truncate">
                              {chunk.section || 'General'}
                            </span>
                          </div>
                          <div className="flex items-center gap-2 shrink-0 font-mono text-xs tabular-nums">
                            {rankDelta > 0 ? (
                              <span className="inline-flex items-center text-emerald-700">
                                <ArrowUpRight className="w-3.5 h-3.5" />+{rankDelta}
                              </span>
                            ) : rankDelta < 0 ? (
                              <span className="inline-flex items-center text-amber-700">
                                <ArrowDownRight className="w-3.5 h-3.5" />
                                {rankDelta}
                              </span>
                            ) : (
                              <span className="inline-flex items-center text-slate-400">
                                <Minus className="w-3 h-3" />
                              </span>
                            )}
                            <span
                              className={
                                chunk.kept
                                  ? 'font-semibold text-blue-700'
                                  : 'text-slate-400'
                              }
                            >
                              {(Number(chunk.rerankScore) || 0).toFixed(2)}
                            </span>
                          </div>
                        </div>
                        <div className="text-[11px] text-slate-500">
                          <span>{chunk.title || 'Untitled Document'}</span>
                          <span aria-hidden="true"> · </span>
                          <span className="font-mono tabular-nums">
                            Cosine {(Number(chunk.vectorScore) || 0).toFixed(2)}
                          </span>
                          <span aria-hidden="true"> · </span>
                          <span>
                            {chunk.kept
                              ? `Kept as [${chunk.citationIndex ?? ''}]`
                              : 'Filtered out'}
                          </span>
                        </div>
                        <p className="text-xs text-slate-600 leading-relaxed">
                          {chunk.rationale || ''}
                        </p>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="divide-y divide-slate-100">
                  {retrievedChunks.map((chunk, idx) => {
                    if (!chunk) return null;
                    return (
                      <div key={chunk.id ?? idx} className="py-3 first:pt-0 last:pb-0 space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-slate-900 truncate">
                            MMR #{Number(chunk.mmrRank) || idx + 1} · {chunk.section || 'General'}
                          </span>
                          <span className="font-mono text-xs tabular-nums text-slate-700 shrink-0">
                            Cos {(Number(chunk.vectorScore) || 0).toFixed(3)}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                          Vector Rank #{Number(chunk.vectorRank) || idx + 1} · MMR Score{' '}
                          {(Number(chunk.mmrScore) || 0).toFixed(3)} · Redundancy{' '}
                          {(Number(chunk.maxRedundancy) || 0).toFixed(2)}
                        </div>
                        <p className="text-xs text-slate-600 line-clamp-2">
                          {chunk.content || ''}
                        </p>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </section>

        {/* Recent Query History */}
        <section className="bg-white border border-slate-200 rounded-xl p-6">
          <div className="flex items-center justify-between gap-2 mb-4">
            <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
              <Clock className="w-4 h-4 text-slate-500" />
              <span>Recent Queries</span>
            </h2>
            <span className="text-xs text-slate-500 font-mono tabular-nums">
              {safeHistory.length} logged
            </span>
          </div>

          {safeHistory.length === 0 ? (
            <p className="text-sm text-slate-500">
              Query latency, token usage, and grounding outcomes will appear here after your first run.
            </p>
          ) : (
            <div className="divide-y divide-slate-100">
              {safeHistory.slice(0, 6).map((item, idx) => (
                <button
                  key={item?.id ?? idx}
                  type="button"
                  onClick={() => setQueryText(item?.query || '')}
                  className="w-full text-left py-2.5 first:pt-0 last:pb-0 hover:bg-slate-50 -mx-2 px-2 rounded-md transition-colors"
                >
                  <div className="text-xs font-medium text-slate-900 line-clamp-1">
                    {item?.query || ''}
                  </div>
                  <div className="text-[11px] text-slate-500 font-mono tabular-nums mt-0.5">
                    {item?.answerable ? 'Grounded' : 'Abstained'} · {Number(item?.citationCount) || 0} cites ·{' '}
                    {Number(item?.totalMs) || 0}ms · ${(Number(item?.estimatedCostUsd) || 0).toFixed(5)}
                  </div>
                </button>
              ))}
            </div>
          )}
        </section>
      </aside>
    </div>
  );
}
