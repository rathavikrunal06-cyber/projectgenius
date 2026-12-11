import React, { useCallback, useEffect, useState } from 'react';
import { LogOut } from 'lucide-react';
import { useAuth } from './context/AuthContext';
import {
  deleteDocument,
  executeGoldEval,
  executeRagQuery,
  fetchChunkAnalytics,
  fetchDocumentChunks,
  fetchDocuments,
  fetchPipelineConfig,
  fetchQueryHistory,
  ingestTextDocument,
  loadSampleCorpus,
  previewDocumentText,
} from './lib/api';
import { AuthDialog } from './components/AuthDialog';
import { ArchitecturePanel } from './components/ArchitecturePanel';
import { ErrorBoundary } from './components/ErrorBoundary';
import { EvalSuitePanel } from './components/EvalSuitePanel';
import { KnowledgeBasePanel } from './components/KnowledgeBasePanel';
import { QueryWorkspace } from './components/QueryWorkspace';
import type {
  ChunkMetricPoint,
  DocumentSummary,
  GoldEvalSummary,
  PipelineConfigSpec,
  QueryLogItem,
  QueryResponsePayload,
  RerankerMode,
} from './shared/types';

type ActiveTab = 'query' | 'knowledge' | 'eval' | 'architecture';

export default function App() {
  const { user, loading: authLoading, authError, signOut, getToken } =
    useAuth();

  const [showAuth, setShowAuth] = useState(false);
  const openSignIn = useCallback(() => setShowAuth(true), []);
  const closeSignIn = useCallback(() => setShowAuth(false), []);
  const [activeTab, setActiveTab] = useState<ActiveTab>('query');
  const [config, setConfig] = useState<PipelineConfigSpec | null>(null);
  const [documents, setDocuments] = useState<DocumentSummary[]>([]);
  const [chunkMetrics, setChunkMetrics] = useState<ChunkMetricPoint[]>([]);
  const [history, setHistory] = useState<QueryLogItem[]>([]);
  const [loadingDocs, setLoadingDocs] = useState(false);
  const [loadingSample, setLoadingSample] = useState(false);

  const [lastResult, setLastResult] = useState<QueryResponsePayload | null>(null);
  const [querying, setQuerying] = useState(false);
  const [queryError, setQueryError] = useState<string | null>(null);

  const [evalSummary, setEvalSummary] = useState<GoldEvalSummary | null>(null);
  const [runningEval, setRunningEval] = useState(false);
  const [evalError, setEvalError] = useState<string | null>(null);

  const [globalNotice, setGlobalNotice] = useState<string | null>(null);
  const [globalError, setGlobalError] = useState<string | null>(null);

  // Load public architecture config and gold eval spec on initial mount
  useEffect(() => {
    fetchPipelineConfig()
      .then((spec) => setConfig(spec))
      .catch((err) => {
        console.error('Could not load pipeline configuration:', err);
      });
  }, []);

  const refreshWorkspaceData = useCallback(async () => {
    if (!user) {
      setDocuments([]);
      setChunkMetrics([]);
      setHistory([]);
      return;
    }
    setLoadingDocs(true);
    try {
      const token = await getToken();
      const [docsRes, metricsRes, logsRes] = await Promise.allSettled([
        fetchDocuments(token),
        fetchChunkAnalytics(token),
        fetchQueryHistory(token),
      ]);
      if (docsRes.status === 'fulfilled') setDocuments(docsRes.value);
      if (metricsRes.status === 'fulfilled') setChunkMetrics(metricsRes.value);
      if (logsRes.status === 'fulfilled') setHistory(logsRes.value);
    } catch (error) {
      console.error('Failed to refresh workspace data:', error);
    } finally {
      setLoadingDocs(false);
    }
  }, [user, getToken]);

  useEffect(() => {
    if (!authLoading) {
      void refreshWorkspaceData();
    }
  }, [authLoading, refreshWorkspaceData]);

  const handleLoadSample = useCallback(async () => {
    setLoadingSample(true);
    setGlobalNotice(null);
    setGlobalError(null);
    setQueryError(null);
    try {
      const token = await getToken();
      const result = await loadSampleCorpus(token);
      await refreshWorkspaceData();
      const docCount = Array.isArray(result?.documents) ? result.documents.length : 0;
      setGlobalNotice(
        `Indexed ${docCount} sample document${docCount === 1 ? '' : 's'} (${result?.totalChunks ?? 0} chunks) into pgvector in ${result?.totalMs ?? 0}ms.`
      );
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : 'Failed to load sample corpus.';
      setGlobalError(msg);
      setQueryError(msg);
    } finally {
      setLoadingSample(false);
    }
  }, [getToken, refreshWorkspaceData]);

  const handleIngest = useCallback(
    async (payload: {
      title: string;
      source: string;
      content?: string;
      pdfBase64?: string;
      chunkSize: number;
      overlapPct: number;
    }) => {
      const token = await getToken();
      const res = await ingestTextDocument(token, payload);
      await refreshWorkspaceData();
      return res;
    },
    [getToken, refreshWorkspaceData]
  );

  const handlePreviewDocument = useCallback(
    async (payload: { source: string; content?: string; pdfBase64?: string }) => {
      const token = await getToken();
      return previewDocumentText(token, payload);
    },
    [getToken]
  );

  const handleDeleteDoc = useCallback(
    async (id: number) => {
      const token = await getToken();
      await deleteDocument(token, id);
      await refreshWorkspaceData();
    },
    [getToken, refreshWorkspaceData]
  );

  const handleInspectChunks = useCallback(
    async (id: number) => {
      const token = await getToken();
      return fetchDocumentChunks(token, id);
    },
    [getToken]
  );

  const handleRunQuery = useCallback(
    async (params: {
      query: string;
      topK: number;
      mmrLambda: number;
      rerankTopN: number;
      rerankerMode: RerankerMode;
    }) => {
      setQuerying(true);
      setQueryError(null);
      setGlobalNotice(null);
      try {
        const token = await getToken();
        const result = await executeRagQuery(token, params);
        setLastResult(result);
        void fetchQueryHistory(token)
          .then(setHistory)
          .catch(() => {});
        return result;
      } catch (error: unknown) {
        setQueryError(
          error instanceof Error ? error.message : 'Query failed. Please try again.'
        );
        return null;
      } finally {
        setQuerying(false);
      }
    },
    [getToken]
  );

  const handleRunEval = useCallback(async () => {
    setRunningEval(true);
    setEvalError(null);
    try {
      const token = await getToken();
      const summary = await executeGoldEval(token);
      setEvalSummary(summary);
      await refreshWorkspaceData();
    } catch (error: unknown) {
      setEvalError(
        error instanceof Error ? error.message : 'Evaluation suite failed.'
      );
    } finally {
      setRunningEval(false);
    }
  }, [getToken, refreshWorkspaceData]);

  const navItems: Array<{ id: ActiveTab; label: string }> = [
    { id: 'query', label: 'Query & Citations' },
    { id: 'knowledge', label: 'Knowledge Base' },
    { id: 'eval', label: 'Gold Eval' },
    { id: 'architecture', label: 'Architecture' },
  ];

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      {/* Strict 3-Zone Top Bar Contract */}
      <header className="sticky top-0 z-20 bg-white border-b border-slate-200">
        <div className="max-w-[1280px] mx-auto px-6 h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Single-element brand wordmark */}
          <button
            type="button"
            onClick={() => setActiveTab('query')}
            className="text-base font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
          >
            Veritas RAG
          </button>

          {/* Zone 2: 4 clean single-line text navigation links */}
          <nav
            aria-label="Primary"
            className="flex items-center gap-6 overflow-x-auto no-scrollbar"
          >
            {navItems.map((item) => {
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`py-5 text-sm font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                    isActive
                      ? 'border-blue-600 text-slate-900'
                      : 'border-transparent text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: 1 primary action */}
          <div className="flex items-center gap-3 shrink-0">
            {authLoading ? (
              <div className="h-9 w-28 bg-slate-100 rounded-lg animate-pulse" />
            ) : user ? (
              <button
                type="button"
                onClick={() => void signOut()}
                className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
                title={`Signed in as ${user.email || 'user'}`}
              >
                <span className="max-w-[140px] truncate">
                  {user.email || 'Account'}
                </span>
                <LogOut className="w-3.5 h-3.5 shrink-0" />
              </button>
            ) : (
              <button
                type="button"
                onClick={openSignIn}
                className="px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
              >
                Sign in
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Main Content Container */}
      <main className="flex-1 max-w-[1280px] w-full mx-auto px-6 py-8 space-y-6">
        {authError && (
          <div className="bg-red-50 border border-red-200 rounded-xl px-4 py-3 text-sm text-red-800">
            {authError}
          </div>
        )}

        {globalError && (
          <div className="bg-red-50 border border-red-200 rounded-xl px-4 py-3 flex items-center justify-between gap-4 text-sm text-red-800">
            <span>{globalError}</span>
            <button
              type="button"
              onClick={() => setGlobalError(null)}
              className="text-xs font-medium text-red-800 hover:underline whitespace-nowrap"
            >
              Dismiss
            </button>
          </div>
        )}

        {globalNotice && (
          <div className="bg-emerald-50 border border-emerald-200 rounded-xl px-4 py-3 flex items-center justify-between gap-4 text-sm text-emerald-900">
            <span>{globalNotice}</span>
            <button
              type="button"
              onClick={() => setGlobalNotice(null)}
              className="text-xs font-medium text-emerald-800 hover:underline whitespace-nowrap"
            >
              Dismiss
            </button>
          </div>
        )}

        {activeTab === 'query' && (
          <ErrorBoundary compact sectionName="Query Workspace">
            <QueryWorkspace
              isAuthenticated={Boolean(user)}
              cohereConfigured={Boolean(config?.reranker?.cohereConfigured)}
              documents={documents}
              history={history}
              onSignIn={openSignIn}
              onLoadSample={handleLoadSample}
              loadingSample={loadingSample}
              onRunQuery={handleRunQuery}
              lastResult={lastResult}
              querying={querying}
              queryError={queryError}
              onNavigateToIngest={() => setActiveTab('knowledge')}
            />
          </ErrorBoundary>
        )}

        {activeTab === 'knowledge' && (
          <ErrorBoundary compact sectionName="Knowledge Base">
            <KnowledgeBasePanel
              isAuthenticated={Boolean(user)}
              documents={documents}
              chunkMetrics={chunkMetrics}
              loadingDocs={loadingDocs}
              onSignIn={openSignIn}
              onIngest={handleIngest}
              onPreviewExtract={handlePreviewDocument}
              onLoadSample={handleLoadSample}
              loadingSample={loadingSample}
              onDeleteDoc={handleDeleteDoc}
              onInspectChunks={handleInspectChunks}
            />
          </ErrorBoundary>
        )}

        {activeTab === 'eval' && (
          <ErrorBoundary compact sectionName="Gold Evaluation Suite">
            <EvalSuitePanel
              isAuthenticated={Boolean(user)}
              goldCases={config?.goldEvalCases ?? []}
              evalSummary={evalSummary}
              runningEval={runningEval}
              evalError={evalError}
              onRunEval={handleRunEval}
              onSignIn={openSignIn}
            />
          </ErrorBoundary>
        )}

        {activeTab === 'architecture' && (
          <ErrorBoundary compact sectionName="Architecture Overview">
            <ArchitecturePanel config={config} />
          </ErrorBoundary>
        )}
      </main>

      <footer className="border-t border-slate-200 bg-white mt-12">
        <div className="max-w-[1280px] mx-auto px-6 py-4 flex flex-wrap items-center justify-between gap-4 text-xs text-slate-500">
          <span>Veritas RAG Workbench</span>
          <span>
            PostgreSQL pgvector · MMR Retrieval · Cross-Encoder Reranking · Grounded Citations
          </span>
        </div>
      </footer>

      {showAuth && !user && <AuthDialog onClose={closeSignIn} />}
    </div>
  );
}
