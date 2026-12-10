import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Database,
  Eye,
  FileText,
  Plus,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  DocumentPreviewModal,
  type PreviewExtractionMethod,
} from './DocumentPreviewModal';
import { ErrorBoundary } from './ErrorBoundary';
import { KnowledgeBaseCharts } from './KnowledgeBaseCharts';
import type {
  ChunkMetadata,
  ChunkMetricPoint,
  DocumentSummary,
} from '../shared/types';

interface KnowledgeBasePanelProps {
  isAuthenticated: boolean;
  documents: DocumentSummary[];
  chunkMetrics: ChunkMetricPoint[];
  loadingDocs: boolean;
  onSignIn: () => void;
  onIngest: (payload: {
    title: string;
    source: string;
    content?: string;
    pdfBase64?: string;
    chunkSize: number;
    overlapPct: number;
  }) => Promise<{
    document: DocumentSummary;
    embedMs: number;
    storeMs: number;
    totalMs: number;
    estimatedEmbedTokens: number;
    estimatedCostUsd: number;
  } | null>;
  onPreviewExtract: (payload: {
    source: string;
    content?: string;
    pdfBase64?: string;
  }) => Promise<{
    extractedText: string;
    extractionMethod: PreviewExtractionMethod;
    charCount: number;
    wordCount: number;
    estimatedTokens: number;
  }>;
  onLoadSample: () => Promise<void>;
  loadingSample: boolean;
  onDeleteDoc: (id: number) => Promise<void>;
  onInspectChunks: (id: number) => Promise<ChunkMetadata[]>;
}

const CHUNK_PRESETS = [
  { label: 'Compact (350 tok · 15%)', size: 350, overlap: 15 },
  { label: 'Standard (900 tok · 15%)', size: 900, overlap: 15 },
  { label: 'Extended (1,200 tok · 12%)', size: 1200, overlap: 12 },
];

function estimateTokenCount(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  const words = trimmed.split(/\s+/).length;
  return Math.max(Math.ceil(words * 1.3), Math.ceil(trimmed.length / 4));
}

export function KnowledgeBasePanel({
  isAuthenticated,
  documents,
  chunkMetrics,
  loadingDocs,
  onSignIn,
  onIngest,
  onPreviewExtract,
  onLoadSample,
  loadingSample,
  onDeleteDoc,
  onInspectChunks,
}: KnowledgeBasePanelProps) {
  const safeDocuments = useMemo(
    () =>
      Array.isArray(documents)
        ? documents.filter(
            (d): d is DocumentSummary =>
              Boolean(d && typeof d === 'object' && typeof d.id === 'number')
          )
        : [],
    [documents]
  );

  const safeChunkMetrics = useMemo(
    () =>
      Array.isArray(chunkMetrics)
        ? chunkMetrics.filter(
            (c): c is ChunkMetricPoint =>
              Boolean(c && typeof c === 'object' && typeof c.documentId === 'number')
          )
        : [],
    [chunkMetrics]
  );

  const [drawerOpen, setDrawerOpen] = useState(safeDocuments.length === 0);
  const [drawerTouched, setDrawerTouched] = useState(false);

  const [title, setTitle] = useState('');
  const [source, setSource] = useState('pasted-notes.md');
  const [content, setContent] = useState('');
  const [uploadedTextFile, setUploadedTextFile] = useState<{
    name: string;
    sizeKb: number;
  } | null>(null);
  const [pdfFile, setPdfFile] = useState<{
    name: string;
    base64: string;
    sizeKb: number;
    extractedText?: string;
    extractionMethod?: PreviewExtractionMethod;
  } | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [chunkSize, setChunkSize] = useState(900);
  const [overlapPct, setOverlapPct] = useState(15);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ingestFeedback, setIngestFeedback] = useState<string | null>(null);

  const [docSearch, setDocSearch] = useState('');
  const [sortBy, setSortBy] = useState<'recent' | 'tokens' | 'chunks'>('recent');
  const [deletingId, setDeletingId] = useState<number | null>(null);

  const [selectedDocId, setSelectedDocId] = useState<number | null>(null);
  const [inspectDoc, setInspectDoc] = useState<DocumentSummary | null>(null);
  const [inspectedChunks, setInspectedChunks] = useState<ChunkMetadata[]>([]);
  const [loadingChunks, setLoadingChunks] = useState(false);
  const [sectionFilter, setSectionFilter] = useState<string>('all');
  const [chunkSearch, setChunkSearch] = useState('');
  const [highlightedChunkPos, setHighlightedChunkPos] = useState<number | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const inspectorRef = useRef<HTMLElement | null>(null);
  const chunkRefs = useRef<Record<number, HTMLDivElement | null>>({});

  // Auto-collapse drawer once documents exist (unless user explicitly toggled it)
  useEffect(() => {
    if (!drawerTouched) {
      setDrawerOpen(safeDocuments.length === 0);
    }
  }, [safeDocuments.length, drawerTouched]);

  // Keep selectedDocId synced with available documents
  useEffect(() => {
    if (safeDocuments.length === 0) {
      setSelectedDocId(null);
      setInspectDoc(null);
      setInspectedChunks([]);
      return;
    }
    if (!selectedDocId || !safeDocuments.some((d) => d.id === selectedDocId)) {
      setSelectedDocId(safeDocuments[0].id);
    }
  }, [safeDocuments, selectedDocId]);

  const estimatedTokens = useMemo(() => estimateTokenCount(content), [content]);
  const estimatedChunks = useMemo(() => {
    if (estimatedTokens === 0) return 0;
    const step = Math.max(50, Math.round(chunkSize * (1 - overlapPct / 100)));
    return Math.max(1, Math.ceil(estimatedTokens / step));
  }, [estimatedTokens, chunkSize, overlapPct]);

  const filteredDocs = useMemo(() => {
    const q = docSearch.trim().toLowerCase();
    const base = q
      ? safeDocuments.filter(
          (d) =>
            (d.title ?? '').toLowerCase().includes(q) ||
            (d.source ?? '').toLowerCase().includes(q)
        )
      : [...safeDocuments];

    if (sortBy === 'tokens') {
      base.sort((a, b) => (Number(b.tokenCount) || 0) - (Number(a.tokenCount) || 0));
    } else if (sortBy === 'chunks') {
      base.sort((a, b) => (Number(b.chunkCount) || 0) - (Number(a.chunkCount) || 0));
    }
    return base;
  }, [safeDocuments, docSearch, sortBy]);

  const inspectorSections = useMemo(() => {
    const seen = new Set<string>();
    for (const c of inspectedChunks) {
      if (c?.section) seen.add(c.section);
    }
    return Array.from(seen);
  }, [inspectedChunks]);

  const visibleInspectedChunks = useMemo(() => {
    const q = chunkSearch.trim().toLowerCase();
    return inspectedChunks.filter((c) => {
      if (!c) return false;
      const sec = c.section ?? 'General';
      const body = c.content ?? '';
      if (sectionFilter !== 'all' && sec !== sectionFilter) return false;
      if (q && !body.toLowerCase().includes(q) && !sec.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [inspectedChunks, sectionFilter, chunkSearch]);

  const handleFileSelected = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    setIngestFeedback(null);
    setPreviewError(null);

    const maxBytes = 5 * 1024 * 1024;
    if (file.size > maxBytes) {
      setError('File exceeds 5 MB limit. Please upload a smaller document.');
      return;
    }

    const baseTitle = file.name.replace(/\.[^/.]+$/, '').replace(/[_-]+/g, ' ');
    if (!title.trim()) setTitle(baseTitle);
    setSource(file.name);
    const sizeKb = Math.max(1, Math.round(file.size / 1024));

    if (file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')) {
      const reader = new FileReader();
      reader.onload = () => {
        const result = typeof reader.result === 'string' ? reader.result : '';
        const base64 = result.includes(',') ? result.split(',')[1] : result;
        setPdfFile({
          name: file.name,
          base64,
          sizeKb,
        });
        setUploadedTextFile(null);
        setContent('');
      };
      reader.onerror = () => setError('Could not read the selected PDF file.');
      reader.readAsDataURL(file);
      return;
    }

    try {
      const text = await file.text();
      setPdfFile(null);
      setUploadedTextFile({ name: file.name, sizeKb });
      setContent(text);
    } catch {
      setError('Could not read text from the selected file.');
    }
  };

  const handleOpenPreview = async () => {
    setError(null);
    setPreviewError(null);

    if (!pdfFile && !content.trim()) {
      setError('Upload a file or paste text first to preview extracted content.');
      return;
    }

    setPreviewOpen(true);

    // Non-PDF text or already-extracted PDF text can preview immediately
    if (!pdfFile || typeof pdfFile.extractedText === 'string') {
      return;
    }

    if (!isAuthenticated) {
      setPreviewError('Sign in with Google to extract and preview PDF text.');
      return;
    }

    setPreviewLoading(true);
    try {
      const result = await onPreviewExtract({
        source: pdfFile.name || source.trim() || 'uploaded.pdf',
        pdfBase64: pdfFile.base64,
      });
      setPdfFile((prev) =>
        prev
          ? {
              ...prev,
              extractedText: result.extractedText,
              extractionMethod: result.extractionMethod,
            }
          : prev
      );
    } catch (err: unknown) {
      setPreviewError(
        err instanceof Error ? err.message : 'Could not extract text from the uploaded PDF.'
      );
    } finally {
      setPreviewLoading(false);
    }
  };

  const handleOpenInspector = async (
    doc: DocumentSummary,
    options?: { targetChunkPos?: number; scrollToPanel?: boolean }
  ) => {
    setSelectedDocId(doc.id);
    setSectionFilter('all');
    setChunkSearch('');
    setHighlightedChunkPos(options?.targetChunkPos ?? null);

    // Avoid redundant fetch if already inspecting the same doc
    if (inspectDoc?.id === doc.id && inspectedChunks.length > 0) {
      if (typeof options?.targetChunkPos === 'number') {
        const target = chunkRefs.current[options.targetChunkPos];
        if (target) {
          target.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
      } else if (options?.scrollToPanel && inspectorRef.current) {
        inspectorRef.current.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }
      return;
    }

    setInspectDoc(doc);
    setLoadingChunks(true);
    setInspectedChunks([]);
    try {
      const rows = await onInspectChunks(doc.id);
      setInspectedChunks(rows);
      setTimeout(() => {
        if (typeof options?.targetChunkPos === 'number') {
          const target = chunkRefs.current[options.targetChunkPos];
          if (target) {
            target.scrollIntoView({ behavior: 'smooth', block: 'center' });
            return;
          }
        }
        if (options?.scrollToPanel && inspectorRef.current) {
          inspectorRef.current.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }
      }, 60);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to load chunks.');
    } finally {
      setLoadingChunks(false);
    }
  };

  const runIngest = async () => {
    setError(null);
    setIngestFeedback(null);

    const effectiveTitle =
      title.trim() ||
      (pdfFile?.name || uploadedTextFile?.name || '').replace(/\.[^/.]+$/, '').replace(/[_-]+/g, ' ');
    const effectiveSource = source.trim() || pdfFile?.name || uploadedTextFile?.name || 'pasted-notes.md';

    if (!effectiveTitle || !effectiveSource) {
      setError('Please provide both a document title and source label.');
      return;
    }

    const preExtractedPdfText = pdfFile?.extractedText?.trim();
    const effectiveText = pdfFile ? preExtractedPdfText : content.trim();

    if (!pdfFile && (!effectiveText || effectiveText.length < 20)) {
      setError('Please paste at least 20 characters of text or upload a supported file.');
      return;
    }
    if (pdfFile && preExtractedPdfText !== undefined && preExtractedPdfText.length < 20) {
      setError('Extracted PDF text must contain at least 20 characters before indexing.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await onIngest({
        title: effectiveTitle,
        source: effectiveSource,
        content: effectiveText && effectiveText.length >= 20 ? effectiveText : undefined,
        pdfBase64: pdfFile && !effectiveText ? pdfFile.base64 : undefined,
        chunkSize,
        overlapPct,
      });
      if (res?.document) {
        const docTitle = res.document.title || effectiveTitle || 'Document';
        const docChunks = Number(res.document.chunkCount) || 0;
        const docTokens = Number(res.document.tokenCount) || 0;
        const totalMs = Number(res.totalMs) || 0;
        const estCost = Number(res.estimatedCostUsd) || 0;

        setIngestFeedback(
          `Indexed "${docTitle}" into ${docChunks} chunks (${docTokens.toLocaleString()} tokens) in ${totalMs}ms · Est. $${estCost.toFixed(5)}.`
        );
        setTitle('');
        setSource('pasted-notes.md');
        setContent('');
        setUploadedTextFile(null);
        setPdfFile(null);
        setPreviewOpen(false);
        setPreviewError(null);
        if (typeof res.document.id === 'number') {
          setSelectedDocId(res.document.id);
        }
        setDrawerTouched(true);
        setDrawerOpen(false);
        if (fileInputRef.current) fileInputRef.current.value = '';
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to ingest document.';
      setError(msg);
      if (previewOpen) {
        setPreviewOpen(false);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleIngestSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await runIngest();
  };

  const handleDelete = async (id: number) => {
    setError(null);
    setDeletingId(id);
    try {
      await onDeleteDoc(id);
      if (inspectDoc?.id === id) {
        setInspectDoc(null);
        setInspectedChunks([]);
        setHighlightedChunkPos(null);
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to delete document.');
    } finally {
      setDeletingId(null);
    }
  };

  const totalChunks = safeDocuments.reduce((acc, d) => acc + (Number(d.chunkCount) || 0), 0);
  const totalTokens = safeDocuments.reduce((acc, d) => acc + (Number(d.tokenCount) || 0), 0);
  const avgTokensPerChunk = totalChunks > 0 ? Math.round(totalTokens / totalChunks) : 0;

  return (
    <div className="space-y-6">
      {/* Top KPI Strip & Action Bar */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-lg font-semibold text-slate-900">
              Knowledge Base & Chunk Analytics
            </h1>
            <p className="text-sm text-slate-500 mt-0.5">
              Inspect document token weights, chunk size distributions, and manage your hosted pgvector index.
            </p>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {isAuthenticated && (
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setIngestFeedback(null);
                  void onLoadSample();
                }}
                disabled={loadingSample}
                className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap disabled:opacity-50"
              >
                {loadingSample ? 'Indexing Sample...' : 'Load Sample Corpus'}
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setDrawerTouched(true);
                setDrawerOpen((prev) => !prev);
              }}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 transition-colors whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{drawerOpen ? 'Hide Upload Drawer' : 'Add Document'}</span>
              {drawerOpen ? (
                <ChevronUp className="w-3.5 h-3.5" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" />
              )}
            </button>
          </div>
        </div>

        {/* 4-Column Corpus KPI Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-6 pt-4 border-t border-slate-100">
          <div>
            <div className="text-xs text-slate-500">Documents</div>
            <div className="text-xl font-semibold font-mono tabular-nums text-slate-900 mt-0.5">
              {safeDocuments.length}
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500">Vector Chunks</div>
            <div className="text-xl font-semibold font-mono tabular-nums text-slate-900 mt-0.5">
              {totalChunks.toLocaleString()}
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500">Indexed Tokens</div>
            <div className="text-xl font-semibold font-mono tabular-nums text-slate-900 mt-0.5">
              {totalTokens.toLocaleString()}
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500">Avg Tokens / Chunk</div>
            <div className="text-xl font-semibold font-mono tabular-nums text-slate-900 mt-0.5">
              {avgTokensPerChunk > 0 ? avgTokensPerChunk.toLocaleString() : '—'}
            </div>
          </div>
        </div>

        {ingestFeedback && (
          <div className="bg-emerald-50 border border-emerald-200 rounded-lg px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs text-emerald-900">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>{ingestFeedback}</span>
            </div>
            <button
              type="button"
              onClick={() => setIngestFeedback(null)}
              className="text-emerald-800 hover:underline whitespace-nowrap"
            >
              Dismiss
            </button>
          </div>
        )}

        {error && !drawerOpen && (
          <div className="bg-red-50 border border-red-200 rounded-lg px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs text-red-800">
            <div className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
              <span>{error}</span>
            </div>
            <button
              type="button"
              onClick={() => setError(null)}
              className="text-red-800 hover:underline whitespace-nowrap"
            >
              Dismiss
            </button>
          </div>
        )}
      </section>

      {/* Collapsible Upload & Chunking Drawer */}
      {drawerOpen && (
        <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Ingest Text or Upload Document
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                public.rag_chunks · HNSW cosine · 768d gemini-embedding-2 · SHA-256 atomic upsert
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setDrawerTouched(true);
                setDrawerOpen(false);
              }}
              className="p-1.5 text-slate-400 hover:text-slate-700 rounded-md hover:bg-slate-100"
              aria-label="Collapse upload drawer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <form onSubmit={handleIngestSubmit} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <label className="block">
                <span className="block text-xs font-medium text-slate-700 mb-1.5">
                  Document Title
                </span>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g., Atlas Architecture Spec"
                  className="w-full px-3.5 py-2 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                />
              </label>

              <label className="block">
                <span className="block text-xs font-medium text-slate-700 mb-1.5">
                  Source Identifier (Filename or URL)
                </span>
                <input
                  type="text"
                  value={source}
                  onChange={(e) => setSource(e.target.value)}
                  placeholder="e.g., architecture-v3.md"
                  className="w-full px-3.5 py-2 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                />
              </label>
            </div>

            {/* Drag-and-drop Upload Zone */}
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setIsDragging(false);
                void handleFileSelected(e.dataTransfer.files?.[0]);
              }}
              className={`flex flex-wrap items-center justify-between gap-3 px-4 py-3.5 border border-dashed rounded-lg transition-colors ${
                isDragging
                  ? 'bg-blue-50 border-blue-500'
                  : 'bg-slate-50 border-slate-300'
              }`}
            >
              <div className="flex items-center gap-2.5 text-xs text-slate-600 min-w-0">
                <Upload className="w-4 h-4 text-slate-500 shrink-0" />
                {pdfFile ? (
                  <span className="text-slate-900 font-medium truncate">
                    PDF ready: {pdfFile.name} ({pdfFile.sizeKb} KB)
                    {pdfFile.extractedText
                      ? ` · ${estimateTokenCount(pdfFile.extractedText).toLocaleString()} est. tokens extracted`
                      : ''}
                  </span>
                ) : uploadedTextFile ? (
                  <span className="text-slate-900 font-medium truncate">
                    File ready: {uploadedTextFile.name} ({uploadedTextFile.sizeKb} KB)
                  </span>
                ) : (
                  <span>
                    Drag and drop or browse a file (.txt, .md, .csv, .json, or .pdf · max 5 MB)
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {(pdfFile || uploadedTextFile) && (
                  <>
                    <button
                      type="button"
                      onClick={() => void handleOpenPreview()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 border border-blue-200 rounded-md hover:bg-blue-100 transition-colors whitespace-nowrap"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>Preview Text</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setPdfFile(null);
                        setUploadedTextFile(null);
                        setContent('');
                        setPreviewError(null);
                        if (fileInputRef.current) fileInputRef.current.value = '';
                      }}
                      className="text-xs text-slate-500 hover:text-slate-800 px-2 py-1"
                    >
                      Clear
                    </button>
                  </>
                )}
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".txt,.md,.csv,.json,.pdf,text/plain,text/markdown,application/pdf"
                  onChange={(e) => void handleFileSelected(e.target.files?.[0])}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 transition-colors whitespace-nowrap"
                >
                  Choose File
                </button>
              </div>
            </div>

            {!pdfFile && (
              <label className="block">
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-xs font-medium text-slate-700">
                    Document Text (Markdown headings map to citation sections)
                  </span>
                  <span className="text-xs text-slate-500 font-mono tabular-nums">
                    ~{estimatedTokens.toLocaleString()} tokens · ~{estimatedChunks} chunks
                  </span>
                </div>
                <textarea
                  rows={6}
                  value={content}
                  onChange={(e) => setContent(e.target.value)}
                  placeholder="Paste plain text or Markdown with # / ## headings..."
                  className="w-full px-3.5 py-3 text-sm text-slate-900 font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600 resize-y"
                />
              </label>
            )}

            {/* Chunking Controls + Quick Presets */}
            <div className="space-y-3 p-4 bg-slate-50 border border-slate-200 rounded-lg">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-medium text-slate-700">
                  Chunking Strategy
                </span>
                <div className="flex flex-wrap items-center gap-1.5">
                  {CHUNK_PRESETS.map((preset) => {
                    const active =
                      chunkSize === preset.size && overlapPct === preset.overlap;
                    return (
                      <button
                        key={preset.label}
                        type="button"
                        onClick={() => {
                          setChunkSize(preset.size);
                          setOverlapPct(preset.overlap);
                        }}
                        className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap ${
                          active
                            ? 'bg-slate-900 text-white'
                            : 'bg-white text-slate-600 border border-slate-200 hover:text-slate-900'
                        }`}
                      >
                        {preset.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
                <label className="block">
                  <span className="flex items-center justify-between text-xs font-medium text-slate-700 mb-1.5">
                    <span>Chunk Size</span>
                    <span className="font-mono tabular-nums text-slate-900">
                      {chunkSize} tokens
                    </span>
                  </span>
                  <input
                    type="range"
                    min={250}
                    max={1200}
                    step={50}
                    value={chunkSize}
                    onChange={(e) => setChunkSize(Number(e.target.value))}
                    className="w-full accent-blue-600"
                  />
                </label>

                <label className="block">
                  <span className="flex items-center justify-between text-xs font-medium text-slate-700 mb-1.5">
                    <span>Overlap Window</span>
                    <span className="font-mono tabular-nums text-slate-900">
                      {overlapPct}% ({Math.round(chunkSize * (overlapPct / 100))} tok)
                    </span>
                  </span>
                  <input
                    type="range"
                    min={0}
                    max={25}
                    step={1}
                    value={overlapPct}
                    onChange={(e) => setOverlapPct(Number(e.target.value))}
                    className="w-full accent-blue-600"
                  />
                </label>
              </div>
            </div>

            {error && (
              <div className="bg-red-50 border border-red-200 rounded-lg p-3 flex items-start gap-2.5 text-xs text-red-800">
                <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-end gap-3 pt-1">
              {(pdfFile || content.trim().length > 0) && (
                <button
                  type="button"
                  onClick={() => void handleOpenPreview()}
                  disabled={submitting}
                  className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-50 transition-colors whitespace-nowrap"
                >
                  <Eye className="w-4 h-4" />
                  <span>Preview Before Chunking</span>
                </button>
              )}

              {isAuthenticated ? (
                <button
                  type="submit"
                  disabled={submitting}
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-50 transition-colors whitespace-nowrap"
                >
                  <Database className="w-4 h-4" />
                  <span>
                    {submitting ? 'Chunking & Embedding...' : 'Chunk, Embed & Upsert'}
                  </span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onSignIn}
                  className="px-5 py-2.5 text-sm font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors whitespace-nowrap"
                >
                  Sign in with Google to Index
                </button>
              )}
            </div>
          </form>
        </section>
      )}

      {/* Recharts Visual Breakdown (Corpus Overview + Per-Chunk Distribution) */}
      <ErrorBoundary compact sectionName="Chunk Analytics Charts">
        <KnowledgeBaseCharts
          documents={safeDocuments}
          chunkMetrics={safeChunkMetrics}
          loading={loadingDocs}
          selectedDocId={selectedDocId}
          highlightedChunkPos={highlightedChunkPos}
          onSelectDocument={(doc) => {
            if (doc && typeof doc.id === 'number') {
              void handleOpenInspector(doc, { scrollToPanel: false });
            }
          }}
          onSelectChunk={(position) => {
            const activeDoc =
              safeDocuments.find((d) => d.id === selectedDocId) ?? safeDocuments[0];
            if (activeDoc) {
              void handleOpenInspector(activeDoc, {
                targetChunkPos: position,
                scrollToPanel: true,
              });
            }
          }}
        />
      </ErrorBoundary>

      {/* Indexed Documents Data Table */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="p-5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Indexed Documents
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Select a row or click a chart bar to inspect its stored chunks and section metadata.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 w-full sm:w-auto">
            <div className="relative flex-1 sm:w-56">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={docSearch}
                onChange={(e) => setDocSearch(e.target.value)}
                placeholder="Filter by title or source..."
                className="w-full pl-8 pr-3 py-1.5 text-xs text-slate-900 bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600 focus:bg-white"
              />
            </div>

            <select
              aria-label="Sort documents"
              value={sortBy}
              onChange={(e) =>
                setSortBy(e.target.value as 'recent' | 'tokens' | 'chunks')
              }
              className="px-2.5 py-1.5 text-xs text-slate-700 bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600"
            >
              <option value="recent">Recently Updated</option>
              <option value="tokens">Most Tokens</option>
              <option value="chunks">Most Chunks</option>
            </select>
          </div>
        </div>

        {loadingDocs ? (
          <div className="p-6 space-y-3">
            <div className="h-9 bg-slate-100 rounded animate-pulse" />
            <div className="h-9 bg-slate-100 rounded animate-pulse" />
            <div className="h-9 bg-slate-100 rounded animate-pulse" />
          </div>
        ) : filteredDocs.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <FileText className="w-6 h-6 text-slate-400 mx-auto" />
            <p className="text-sm font-medium text-slate-700">
              {safeDocuments.length === 0
                ? 'No documents indexed yet'
                : 'No documents match your filter'}
            </p>
            <p className="text-xs text-slate-500">
              {safeDocuments.length === 0
                ? 'Use the upload drawer above or click "Load Sample Corpus" to populate your vector store.'
                : 'Clear your search query to view all indexed documents.'}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
                  <th className="py-2.5 px-5">Title & Source</th>
                  <th className="py-2.5 px-4 text-right">Chunks</th>
                  <th className="py-2.5 px-4 text-right">Tokens</th>
                  <th className="py-2.5 px-4 text-right">Avg / Chunk</th>
                  <th className="py-2.5 px-4 text-right">Window</th>
                  <th className="py-2.5 px-5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filteredDocs.map((doc) => {
                  const isSelected = selectedDocId === doc.id;
                  const chunkCount = Number(doc.chunkCount) || 0;
                  const tokenCount = Number(doc.tokenCount) || 0;
                  const avgTok = chunkCount > 0 ? Math.round(tokenCount / chunkCount) : 0;
                  return (
                    <tr
                      key={doc.id}
                      onClick={() =>
                        void handleOpenInspector(doc, { scrollToPanel: false })
                      }
                      className={`cursor-pointer transition-colors ${
                        isSelected
                          ? 'bg-blue-50/60 hover:bg-blue-50'
                          : 'hover:bg-slate-50/70'
                      }`}
                    >
                      <td className="py-3 px-5">
                        <div className="font-medium text-slate-900">
                          {doc.title || 'Untitled Document'}
                        </div>
                        <div className="text-xs text-slate-500 mt-0.5">
                          {doc.source || 'Unknown source'} · Key{' '}
                          <span className="font-mono">{(doc.docKey ?? '').slice(0, 8)}</span>
                        </div>
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-xs text-slate-800">
                        {chunkCount}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-xs text-slate-800">
                        {tokenCount.toLocaleString()}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-xs text-slate-600">
                        {avgTok} tok
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-xs text-slate-600">
                        {Number(doc.chunkSize) || 0} / +{Number(doc.chunkOverlap) || 0}
                      </td>
                      <td
                        className="py-3 px-5 text-right"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="inline-flex items-center justify-end gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              void handleOpenInspector(doc, { scrollToPanel: true })
                            }
                            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:text-blue-700 hover:bg-blue-50 rounded-md transition-colors whitespace-nowrap"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            <span>Inspect</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDelete(doc.id)}
                            disabled={deletingId === doc.id}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-500 hover:text-red-700 hover:bg-red-50 rounded-md transition-colors disabled:opacity-50"
                            title="Delete document and chunks"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Synchronized Chunk Inspector */}
      {inspectDoc && (
        <section
          ref={inspectorRef}
          className="bg-white border border-slate-200 rounded-xl p-6 space-y-5"
        >
          <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-slate-100">
            <div>
              <h3 className="text-base font-semibold text-slate-900">
                Chunk Inspector: {inspectDoc.title || 'Untitled Document'}
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                {inspectDoc.source || 'Unknown source'} · {Number(inspectDoc.chunkCount) || 0} chunks · Target{' '}
                {Number(inspectDoc.chunkSize) || 0} tokens (+{Number(inspectDoc.chunkOverlap) || 0} overlap)
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              {inspectorSections.length > 1 && (
                <select
                  aria-label="Filter chunks by section"
                  value={sectionFilter}
                  onChange={(e) => setSectionFilter(e.target.value)}
                  className="px-2.5 py-1.5 text-xs text-slate-700 bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600 max-w-[200px]"
                >
                  <option value="all">All Sections ({inspectorSections.length})</option>
                  {inspectorSections.map((sec) => (
                    <option key={sec} value={sec}>
                      {sec}
                    </option>
                  ))}
                </select>
              )}

              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={chunkSearch}
                  onChange={(e) => setChunkSearch(e.target.value)}
                  placeholder="Search chunks..."
                  className="pl-8 pr-3 py-1.5 text-xs text-slate-900 bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600 focus:bg-white w-44"
                />
              </div>

              <button
                type="button"
                onClick={() => {
                  setInspectDoc(null);
                  setInspectedChunks([]);
                  setHighlightedChunkPos(null);
                }}
                className="p-1.5 text-slate-500 hover:text-slate-900 rounded-md hover:bg-slate-100"
                aria-label="Close chunk inspector"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {loadingChunks ? (
            <div className="space-y-3">
              <div className="h-20 bg-slate-100 rounded animate-pulse" />
              <div className="h-20 bg-slate-100 rounded animate-pulse" />
            </div>
          ) : visibleInspectedChunks.length === 0 ? (
            <p className="text-sm text-slate-500 py-4 text-center">
              No chunks match your current section or search filter.
            </p>
          ) : (
            <div className="divide-y divide-slate-100">
              {visibleInspectedChunks.map((chunk) => {
                const targetSize = Math.max(1, Number(inspectDoc.chunkSize) || 900);
                const chunkTokens = Number(chunk.tokenCount) || 0;
                const fillPct = Math.min(100, Math.round((chunkTokens / targetSize) * 100));
                const pos = Number(chunk.position) || 0;
                const isHighlighted = highlightedChunkPos === pos;
                return (
                  <div
                    key={chunk.id}
                    ref={(el) => {
                      chunkRefs.current[pos] = el;
                    }}
                    onClick={() => setHighlightedChunkPos(pos)}
                    className={`py-4 first:pt-0 last:pb-0 space-y-2 transition-colors ${
                      isHighlighted ? 'bg-blue-50/70 -mx-3 px-3 rounded-lg' : ''
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-slate-900">
                        Chunk #{pos + 1} · {chunk.section || 'General'}
                      </span>
                      <span className="font-mono tabular-nums text-slate-500">
                        {chunkTokens} / {targetSize} tok ({fillPct}%) · chars{' '}
                        {Number(chunk.startChar) || 0}–{Number(chunk.endChar) || 0}
                      </span>
                    </div>

                    {/* Subtle proportional token-fill meter */}
                    <div className="h-1.5 w-full bg-slate-100 rounded-full overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all ${
                          isHighlighted ? 'bg-blue-600' : 'bg-sky-500'
                        }`}
                        style={{ width: `${fillPct}%` }}
                      />
                    </div>

                    <p className="text-xs text-slate-700 leading-relaxed whitespace-pre-line">
                      {chunk.content || ''}
                    </p>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Pre-Chunking Document & Extracted Text Preview Modal */}
      <ErrorBoundary compact sectionName="Document Preview">
        <DocumentPreviewModal
          open={previewOpen}
          title={title || pdfFile?.name || uploadedTextFile?.name || 'Untitled Document'}
          source={pdfFile?.name || uploadedTextFile?.name || source}
          fileSizeKb={pdfFile?.sizeKb ?? uploadedTextFile?.sizeKb ?? null}
          extractionMethod={pdfFile?.extractionMethod ?? 'direct-text'}
          extractedText={pdfFile ? (pdfFile.extractedText ?? '') : content}
          loading={previewLoading}
          error={previewError}
          chunkSize={chunkSize}
          overlapPct={overlapPct}
          canIndex={isAuthenticated}
          submitting={submitting}
          onTextChange={(nextText) => {
            if (pdfFile) {
              setPdfFile((prev) => (prev ? { ...prev, extractedText: nextText } : prev));
            } else {
              setContent(nextText);
            }
          }}
          onClose={() => setPreviewOpen(false)}
          onConfirmAndIndex={() => void runIngest()}
        />
      </ErrorBoundary>
    </div>
  );
}
