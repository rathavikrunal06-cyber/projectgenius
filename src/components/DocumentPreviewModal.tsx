import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Check,
  Database,
  FileText,
  Pencil,
  Search,
  X,
} from 'lucide-react';

export type PreviewExtractionMethod = 'direct-text' | 'local-pdf' | 'gemini-ocr';

interface DocumentPreviewModalProps {
  open: boolean;
  title: string;
  source: string;
  fileSizeKb?: number | null;
  extractionMethod: PreviewExtractionMethod;
  extractedText: string;
  loading: boolean;
  error: string | null;
  chunkSize: number;
  overlapPct: number;
  canIndex: boolean;
  submitting: boolean;
  onTextChange: (nextText: string) => void;
  onClose: () => void;
  onConfirmAndIndex: () => void;
}

function estimateTokensLocal(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  const words = trimmed.split(/\s+/).length;
  return Math.max(Math.ceil(words * 1.3), Math.ceil(trimmed.length / 4));
}

function detectHeadings(text: string): string[] {
  const lines = text.split(/\r?\n/);
  const headings: string[] = [];
  for (const line of lines) {
    const trimmed = line.trim();
    const mdMatch = trimmed.match(/^#{1,4}\s+(.+)$/);
    if (mdMatch) {
      headings.push(mdMatch[1].replace(/[#*`]/g, '').trim().slice(0, 80));
      continue;
    }
    const numberedMatch = trimmed.match(
      /^(?:\d+(?:\.\d+)?\.?)\s+([A-Z][A-Za-z0-9\s,&/\-()]{2,70})$/
    );
    if (numberedMatch && !trimmed.endsWith('.') && trimmed.length <= 90) {
      headings.push(numberedMatch[1].trim());
    }
  }
  return headings.slice(0, 12);
}

function formatMethodLabel(method: PreviewExtractionMethod): string {
  if (method === 'local-pdf') return 'Local PDF Parser';
  if (method === 'gemini-ocr') return 'Multimodal OCR';
  return 'Direct Text';
}

export function DocumentPreviewModal({
  open,
  title,
  source,
  fileSizeKb,
  extractionMethod,
  extractedText,
  loading,
  error,
  chunkSize,
  overlapPct,
  canIndex,
  submitting,
  onTextChange,
  onClose,
  onConfirmAndIndex,
}: DocumentPreviewModalProps) {
  const [mode, setMode] = useState<'read' | 'edit'>('read');
  const [searchQuery, setSearchQuery] = useState('');

  // Close on Escape and lock background scrolling while open
  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [open, submitting, onClose]);

  useEffect(() => {
    if (!open) {
      setMode('read');
      setSearchQuery('');
    }
  }, [open]);

  const safeText = typeof extractedText === 'string' ? extractedText : '';

  const stats = useMemo(() => {
    const trimmed = safeText.trim();
    const charCount = trimmed.length;
    const wordCount = trimmed ? trimmed.split(/\s+/).length : 0;
    const estTokens = estimateTokensLocal(trimmed);
    const step = Math.max(50, Math.round(chunkSize * (1 - overlapPct / 100)));
    const estChunks = estTokens > 0 ? Math.max(1, Math.ceil(estTokens / step)) : 0;
    return { charCount, wordCount, estTokens, estChunks };
  }, [safeText, chunkSize, overlapPct]);

  const detectedHeadings = useMemo(() => detectHeadings(safeText), [safeText]);

  const matchCount = useMemo(() => {
    const q = searchQuery.trim();
    if (!q || !safeText) return 0;
    const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const matches = safeText.match(new RegExp(escaped, 'gi'));
    return matches ? matches.length : 0;
  }, [safeText, searchQuery]);

  const renderedPreview = useMemo(() => {
    const q = searchQuery.trim();
    if (!q) return safeText;
    const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const parts = safeText.split(new RegExp(`(${escaped})`, 'gi'));
    return parts.map((part, idx) =>
      part.toLowerCase() === q.toLowerCase() ? (
        <mark key={idx} className="bg-amber-200/80 text-slate-900 rounded-xs px-0.5">
          {part}
        </mark>
      ) : (
        <React.Fragment key={idx}>{part}</React.Fragment>
      )
    );
  }, [safeText, searchQuery]);

  if (!open) return null;

  const isTooShort = safeText.trim().length < 20;

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-[1px] flex items-center justify-center p-4 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="doc-preview-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !submitting) {
          onClose();
        }
      }}
    >
      <div className="bg-white border border-slate-200 rounded-xl shadow-xl w-full max-w-4xl max-h-[88vh] flex flex-col overflow-hidden">
        {/* Modal Header */}
        <div className="px-6 py-4 border-b border-slate-200 flex items-start justify-between gap-4">
          <div className="flex items-start gap-3 min-w-0">
            <div className="p-2 rounded-lg bg-slate-100 text-slate-700 shrink-0 mt-0.5">
              <FileText className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2
                id="doc-preview-modal-title"
                className="text-base font-semibold text-slate-900 truncate"
              >
                Pre-Chunking Document Preview
              </h2>
              <p className="text-xs text-slate-500 mt-0.5 truncate">
                {title.trim() || 'Untitled Document'} · {source.trim() || 'pasted-notes.md'}
                {typeof fileSizeKb === 'number' && fileSizeKb > 0 ? ` · ${fileSizeKb} KB` : ''} ·{' '}
                {formatMethodLabel(extractionMethod)}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="p-1.5 text-slate-400 hover:text-slate-800 rounded-lg hover:bg-slate-100 transition-colors disabled:opacity-50"
            aria-label="Close document preview"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Metrics Strip */}
        <div className="px-6 py-3.5 bg-slate-50 border-b border-slate-200 grid grid-cols-2 sm:grid-cols-4 gap-4">
          <div>
            <div className="text-[11px] text-slate-500">Extracted Characters</div>
            <div className="text-sm font-semibold font-mono tabular-nums text-slate-900 mt-0.5">
              {loading ? '—' : stats.charCount.toLocaleString()}
            </div>
          </div>
          <div>
            <div className="text-[11px] text-slate-500">Words</div>
            <div className="text-sm font-semibold font-mono tabular-nums text-slate-900 mt-0.5">
              {loading ? '—' : stats.wordCount.toLocaleString()}
            </div>
          </div>
          <div>
            <div className="text-[11px] text-slate-500">Estimated Tokens</div>
            <div className="text-sm font-semibold font-mono tabular-nums text-slate-900 mt-0.5">
              {loading ? '—' : stats.estTokens.toLocaleString()}
            </div>
          </div>
          <div>
            <div className="text-[11px] text-slate-500">Projected Chunks</div>
            <div className="text-sm font-semibold font-mono tabular-nums text-slate-900 mt-0.5">
              {loading
                ? '—'
                : `${stats.estChunks} (${chunkSize} tok · ${overlapPct}%)`}
            </div>
          </div>
        </div>

        {/* Toolbar: Read/Edit Mode + Search */}
        {!loading && !error && (
          <div className="px-6 py-3 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-1 p-0.5 bg-slate-100 rounded-lg">
              <button
                type="button"
                onClick={() => setMode('read')}
                className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  mode === 'read'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Read Preview
              </button>
              <button
                type="button"
                onClick={() => setMode('edit')}
                className={`inline-flex items-center gap-1.5 px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  mode === 'edit'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Pencil className="w-3 h-3" />
                <span>Edit Before Chunking</span>
              </button>
            </div>

            {mode === 'read' ? (
              <div className="flex items-center gap-2">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Find in extracted text..."
                    className="pl-8 pr-3 py-1.5 text-xs text-slate-900 bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600 focus:bg-white w-52"
                  />
                </div>
                {searchQuery.trim() && (
                  <span className="text-[11px] font-mono tabular-nums text-slate-500 whitespace-nowrap">
                    {matchCount} match{matchCount === 1 ? '' : 'es'}
                  </span>
                )}
              </div>
            ) : (
              <span className="text-xs text-slate-500">
                Edits here will be sent directly to the chunker and vector store.
              </span>
            )}
          </div>
        )}

        {/* Detected Sections Outline (when headings are found in Read mode) */}
        {!loading && !error && mode === 'read' && detectedHeadings.length > 0 && (
          <div className="px-6 py-2.5 bg-slate-50/70 border-b border-slate-100 text-xs text-slate-600 flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="font-medium text-slate-700 shrink-0">
              Detected sections ({detectedHeadings.length}):
            </span>
            <span className="truncate text-slate-500">
              {detectedHeadings.join(' · ')}
            </span>
          </div>
        )}

        {/* Modal Scrollable Body */}
        <div className="flex-1 overflow-y-auto px-6 py-5 min-h-[260px]">
          {loading ? (
            <div className="space-y-3 py-6">
              <div className="text-xs font-medium text-slate-600">
                Extracting readable text from {source || 'document'}...
              </div>
              <div className="h-3.5 w-3/4 bg-slate-200 rounded animate-pulse" />
              <div className="h-3.5 w-full bg-slate-100 rounded animate-pulse" />
              <div className="h-3.5 w-11/12 bg-slate-100 rounded animate-pulse" />
              <div className="h-3.5 w-5/6 bg-slate-100 rounded animate-pulse" />
              <div className="h-3.5 w-2/3 bg-slate-100 rounded animate-pulse" />
            </div>
          ) : error ? (
            <div className="bg-red-50 border border-red-200 rounded-lg p-4 flex items-start gap-3 text-sm text-red-800">
              <AlertCircle className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <div className="font-semibold">Could not preview extracted text</div>
                <p className="text-xs text-red-700 leading-relaxed">{error}</p>
              </div>
            </div>
          ) : mode === 'edit' ? (
            <textarea
              value={safeText}
              onChange={(e) => onTextChange(e.target.value)}
              rows={14}
              aria-label="Edit extracted document text"
              className="w-full h-full min-h-[300px] px-4 py-3 text-xs leading-relaxed font-mono text-slate-800 bg-slate-50 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600 focus:bg-white resize-y"
            />
          ) : safeText.trim().length === 0 ? (
            <div className="py-12 text-center text-sm text-slate-500">
              No text content available to preview yet.
            </div>
          ) : (
            <pre className="text-xs leading-relaxed font-mono text-slate-800 whitespace-pre-wrap break-words bg-slate-50 border border-slate-200 rounded-lg p-4">
              {renderedPreview}
            </pre>
          )}
        </div>

        {/* Modal Footer */}
        <div className="px-6 py-4 border-t border-slate-200 bg-white flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs text-slate-500">
            {loading
              ? 'Preparing pre-chunking preview...'
              : isTooShort
                ? 'At least 20 characters of extracted text are required before indexing.'
                : 'Verify headings and clean text before chunking into pgvector.'}
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap disabled:opacity-50"
            >
              <Check className="w-3.5 h-3.5" />
              <span>Keep & Close</span>
            </button>

            {canIndex && !loading && !error && (
              <button
                type="button"
                onClick={onConfirmAndIndex}
                disabled={submitting || isTooShort}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-50 transition-colors whitespace-nowrap"
              >
                <Database className="w-3.5 h-3.5" />
                <span>{submitting ? 'Chunking & Embedding...' : 'Chunk, Embed & Upsert'}</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
