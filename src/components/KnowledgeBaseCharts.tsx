import React, { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { BarChart3 } from 'lucide-react';
import type { ChunkMetricPoint, DocumentSummary } from '../shared/types';

interface KnowledgeBaseChartsProps {
  documents: DocumentSummary[];
  chunkMetrics: ChunkMetricPoint[];
  loading: boolean;
  selectedDocId: number | null;
  highlightedChunkPos: number | null;
  onSelectDocument: (doc: DocumentSummary) => void;
  onSelectChunk: (position: number) => void;
}

interface CorpusDatum {
  id: number;
  shortLabel: string;
  title: string;
  source: string;
  tokenCount: number;
  chunkCount: number;
  avgTokens: number;
  chunkSize: number;
  chunkOverlap: number;
  doc: DocumentSummary;
}

interface ChunkDatum {
  position: number;
  label: string;
  section: string;
  tokenCount: number;
  targetPct: number;
}

interface BucketDatum {
  bucket: string;
  count: number;
  sharePct: number;
}

function safeNumber(value: unknown, fallback = 0): number {
  const num = Number(value);
  return Number.isFinite(num) ? num : fallback;
}

function safeString(value: unknown, fallback = ''): string {
  return typeof value === 'string' && value.trim().length > 0 ? value : fallback;
}

function truncateLabel(text: unknown, maxLen = 16): string {
  const cleaned = safeString(text, 'Untitled').trim();
  if (cleaned.length <= maxLen) return cleaned;
  return `${cleaned.slice(0, maxLen - 1)}…`;
}

function extractClickDatum<T>(entry: unknown): T | undefined {
  if (!entry || typeof entry !== 'object') return undefined;
  const candidate = entry as { payload?: unknown };
  if (candidate.payload && typeof candidate.payload === 'object') {
    return candidate.payload as T;
  }
  return entry as T;
}

function CorpusTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: Array<{ payload?: Partial<CorpusDatum> }>;
}) {
  const item = payload?.[0]?.payload;
  if (!active || !item || typeof item !== 'object') return null;

  const title = safeString(item.title, 'Untitled Document');
  const source = safeString(item.source, 'Unknown source');
  const tokenCount = safeNumber(item.tokenCount);
  const chunkCount = safeNumber(item.chunkCount);
  const avgTokens = safeNumber(item.avgTokens);
  const chunkSize = safeNumber(item.chunkSize);
  const chunkOverlap = safeNumber(item.chunkOverlap);

  return (
    <div className="bg-white border border-slate-200 rounded-lg px-3.5 py-2.5 shadow-sm text-xs space-y-1.5 max-w-[260px]">
      <div className="font-semibold text-slate-900 leading-snug">{title}</div>
      <div className="text-[11px] text-slate-500 truncate">{source}</div>
      <div className="pt-1.5 border-t border-slate-100 space-y-1 font-mono tabular-nums">
        <div className="flex justify-between gap-4">
          <span className="text-slate-500 font-sans">Total Tokens</span>
          <span className="font-semibold text-slate-900">
            {tokenCount.toLocaleString()}
          </span>
        </div>
        <div className="flex justify-between gap-4">
          <span className="text-slate-500 font-sans">Chunks</span>
          <span className="font-semibold text-slate-900">{chunkCount}</span>
        </div>
        <div className="flex justify-between gap-4">
          <span className="text-slate-500 font-sans">Avg / Chunk</span>
          <span className="text-slate-800">{avgTokens} tok</span>
        </div>
        <div className="flex justify-between gap-4">
          <span className="text-slate-500 font-sans">Window / Overlap</span>
          <span className="text-slate-800">
            {chunkSize} / +{chunkOverlap}
          </span>
        </div>
      </div>
      <div className="pt-1 text-[11px] text-blue-700 font-medium">
        Click bar to inspect chunks
      </div>
    </div>
  );
}

function ChunkTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: Array<{ payload?: Partial<ChunkDatum> }>;
}) {
  const item = payload?.[0]?.payload;
  if (!active || !item || typeof item !== 'object') return null;

  const label = safeString(item.label, '#1');
  const section = safeString(item.section, 'General');
  const tokenCount = safeNumber(item.tokenCount);
  const targetPct = safeNumber(item.targetPct);

  return (
    <div className="bg-white border border-slate-200 rounded-lg px-3.5 py-2.5 shadow-sm text-xs space-y-1 max-w-[240px]">
      <div className="font-semibold text-slate-900">Chunk {label}</div>
      <div className="text-[11px] text-slate-600 leading-snug">{section}</div>
      <div className="pt-1.5 border-t border-slate-100 space-y-1 font-mono tabular-nums">
        <div className="flex justify-between gap-4">
          <span className="text-slate-500 font-sans">Tokens</span>
          <span className="font-semibold text-slate-900">{tokenCount}</span>
        </div>
        <div className="flex justify-between gap-4">
          <span className="text-slate-500 font-sans">Of Target</span>
          <span className="text-slate-800">{targetPct}%</span>
        </div>
      </div>
      <div className="pt-1 text-[11px] text-blue-700 font-medium">
        Click bar to jump to chunk
      </div>
    </div>
  );
}

function BucketTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: Array<{ payload?: Partial<BucketDatum> }>;
}) {
  const item = payload?.[0]?.payload;
  if (!active || !item || typeof item !== 'object') return null;

  const bucket = safeString(item.bucket, '0');
  const count = safeNumber(item.count);
  const sharePct = safeNumber(item.sharePct);

  return (
    <div className="bg-white border border-slate-200 rounded-lg px-3.5 py-2.5 shadow-sm text-xs space-y-1">
      <div className="font-semibold text-slate-900">{bucket} tokens</div>
      <div className="font-mono tabular-nums text-slate-700">
        {count} chunk{count === 1 ? '' : 's'} ({sharePct}%)
      </div>
    </div>
  );
}

export function KnowledgeBaseCharts({
  documents,
  chunkMetrics,
  loading,
  selectedDocId,
  highlightedChunkPos,
  onSelectDocument,
  onSelectChunk,
}: KnowledgeBaseChartsProps) {
  const [corpusMetric, setCorpusMetric] = useState<'tokens' | 'chunks'>('tokens');
  const [distView, setDistView] = useState<'document' | 'buckets'>('document');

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

  const activeDoc = useMemo(() => {
    if (safeDocuments.length === 0) return null;
    return safeDocuments.find((d) => d.id === selectedDocId) ?? safeDocuments[0] ?? null;
  }, [safeDocuments, selectedDocId]);

  const corpusData = useMemo<CorpusDatum[]>(() => {
    return safeDocuments.map((doc) => {
      const title = safeString(doc.title, `Document #${doc.id}`);
      const source = safeString(doc.source, 'Unknown source');
      const tokenCount = safeNumber(doc.tokenCount);
      const chunkCount = safeNumber(doc.chunkCount);
      const chunkSize = safeNumber(doc.chunkSize, 900);
      const chunkOverlap = safeNumber(doc.chunkOverlap);

      return {
        id: doc.id,
        shortLabel: truncateLabel(title, 18),
        title,
        source,
        tokenCount,
        chunkCount,
        avgTokens: chunkCount > 0 ? Math.round(tokenCount / chunkCount) : 0,
        chunkSize,
        chunkOverlap,
        doc,
      };
    });
  }, [safeDocuments]);

  const selectedDocChunkData = useMemo<ChunkDatum[]>(() => {
    if (!activeDoc) return [];
    const targetChunkSize = safeNumber(activeDoc.chunkSize, 900);
    const rows = safeChunkMetrics
      .filter((c) => c.documentId === activeDoc.id)
      .sort((a, b) => safeNumber(a.position) - safeNumber(b.position));

    return rows.map((row) => {
      const position = safeNumber(row.position);
      const tokenCount = safeNumber(row.tokenCount);
      return {
        position,
        label: `#${position + 1}`,
        section: safeString(row.section, 'General'),
        tokenCount,
        targetPct:
          targetChunkSize > 0 ? Math.round((tokenCount / targetChunkSize) * 100) : 0,
      };
    });
  }, [activeDoc, safeChunkMetrics]);

  const bucketData = useMemo<BucketDatum[]>(() => {
    const ranges = [
      { label: '≤200', min: 0, max: 200 },
      { label: '201–400', min: 201, max: 400 },
      { label: '401–600', min: 401, max: 600 },
      { label: '601–900', min: 601, max: 900 },
      { label: '901+', min: 901, max: Infinity },
    ];
    const total = safeChunkMetrics.length;
    return ranges.map((r) => {
      const count = safeChunkMetrics.filter((c) => {
        const tokens = safeNumber(c.tokenCount);
        return tokens >= r.min && tokens <= r.max;
      }).length;
      return {
        bucket: r.label,
        count,
        sharePct: total > 0 ? Math.round((count / total) * 100) : 0,
      };
    });
  }, [safeChunkMetrics]);

  if (loading) {
    return (
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="h-4 w-44 bg-slate-200 rounded animate-pulse" />
          <div className="h-[250px] bg-slate-100 rounded-lg animate-pulse" />
        </div>
        <div className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="h-4 w-48 bg-slate-200 rounded animate-pulse" />
          <div className="h-[250px] bg-slate-100 rounded-lg animate-pulse" />
        </div>
      </div>
    );
  }

  if (safeDocuments.length === 0) {
    return (
      <section className="bg-white border border-slate-200 rounded-xl p-8 text-center space-y-2">
        <BarChart3 className="w-6 h-6 text-slate-400 mx-auto" />
        <h2 className="text-sm font-semibold text-slate-900">
          Chunk & Token Distribution Analytics
        </h2>
        <p className="text-xs text-slate-500 max-w-md mx-auto">
          Once you index at least one document, interactive Recharts graphs will display per-document token weights, chunk counts, and per-chunk token distributions against your target window.
        </p>
      </section>
    );
  }

  const activeChunkSize = safeNumber(activeDoc?.chunkSize, 0);
  const maxChunkToken = selectedDocChunkData.reduce(
    (max, d) => Math.max(max, safeNumber(d.tokenCount)),
    Math.max(activeChunkSize, 100)
  );

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
      {/* Chart 1: Corpus Overview by Document */}
      <section className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between">
        <div>
          <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Corpus Overview by Document
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Click any document bar to inspect its chunks and token distribution
              </p>
            </div>
            <div className="flex items-center gap-1 p-0.5 bg-slate-100 rounded-lg shrink-0">
              <button
                type="button"
                onClick={() => setCorpusMetric('tokens')}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  corpusMetric === 'tokens'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Tokens
              </button>
              <button
                type="button"
                onClick={() => setCorpusMetric('chunks')}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  corpusMetric === 'chunks'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Chunks
              </button>
            </div>
          </div>

          <div className="h-[250px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={corpusData}
                margin={{ top: 8, right: 12, left: 0, bottom: 16 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" vertical={false} />
                <XAxis
                  dataKey="shortLabel"
                  tick={{ fill: '#64748b', fontSize: 11 }}
                  axisLine={{ stroke: '#e2e8f0' }}
                  tickLine={false}
                  interval={0}
                />
                <YAxis
                  tick={{ fill: '#64748b', fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                  width={48}
                />
                <Tooltip
                  content={<CorpusTooltip />}
                  cursor={{ fill: '#f8fafc' }}
                />
                <Bar
                  dataKey={corpusMetric === 'tokens' ? 'tokenCount' : 'chunkCount'}
                  radius={[6, 6, 0, 0]}
                  maxBarSize={54}
                  className="cursor-pointer"
                  onClick={(entry) => {
                    const datum = extractClickDatum<CorpusDatum>(entry);
                    if (datum?.doc) {
                      onSelectDocument(datum.doc);
                      setDistView('document');
                    }
                  }}
                >
                  {corpusData.map((entry) => {
                    const isSelected = activeDoc?.id === entry.id;
                    return (
                      <Cell
                        key={entry.id}
                        fill={isSelected ? '#2563eb' : '#93c5fd'}
                      />
                    );
                  })}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
          <span>
            Selected:{' '}
            <span className="font-medium text-slate-800">
              {safeString(activeDoc?.title, 'None')}
            </span>
          </span>
          <span className="font-mono tabular-nums">
            {safeDocuments.length} doc{safeDocuments.length === 1 ? '' : 's'}
          </span>
        </div>
      </section>

      {/* Chart 2: Per-Chunk Token Distribution / Corpus Buckets */}
      <section className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between">
        <div>
          <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-slate-900">
                {distView === 'document'
                  ? 'Per-Chunk Token Distribution'
                  : 'Corpus Chunk Size Buckets'}
              </h2>
              <p className="text-xs text-slate-500 mt-0.5 truncate">
                {distView === 'document' && activeDoc
                  ? `${safeString(activeDoc.title, 'Untitled')} · Target ${safeNumber(activeDoc.chunkSize)} tok (+${safeNumber(activeDoc.chunkOverlap)} overlap)`
                  : `Token size histogram across all ${safeChunkMetrics.length} indexed chunks`}
              </p>
            </div>
            <div className="flex items-center gap-1 p-0.5 bg-slate-100 rounded-lg shrink-0">
              <button
                type="button"
                onClick={() => setDistView('document')}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  distView === 'document'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Per-Chunk
              </button>
              <button
                type="button"
                onClick={() => setDistView('buckets')}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  distView === 'buckets'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Size Buckets
              </button>
            </div>
          </div>

          <div className="h-[250px] w-full">
            {distView === 'document' ? (
              selectedDocChunkData.length === 0 ? (
                <div className="h-full flex items-center justify-center text-xs text-slate-500">
                  No chunk metrics available for this document yet.
                </div>
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={selectedDocChunkData}
                    margin={{ top: 14, right: 12, left: 0, bottom: 16 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" vertical={false} />
                    <XAxis
                      dataKey="label"
                      tick={{ fill: '#64748b', fontSize: 11 }}
                      axisLine={{ stroke: '#e2e8f0' }}
                      tickLine={false}
                    />
                    <YAxis
                      domain={[0, Math.ceil(maxChunkToken * 1.12)]}
                      tick={{ fill: '#64748b', fontSize: 11 }}
                      axisLine={false}
                      tickLine={false}
                      width={44}
                    />
                    <Tooltip
                      content={<ChunkTooltip />}
                      cursor={{ fill: '#f8fafc' }}
                    />
                    {activeDoc && activeChunkSize > 0 && (
                      <ReferenceLine
                        y={activeChunkSize}
                        stroke="#64748b"
                        strokeDasharray="4 4"
                        label={{
                          value: `Target ${activeChunkSize}`,
                          position: 'insideTopRight',
                          fill: '#475569',
                          fontSize: 10,
                        }}
                      />
                    )}
                    <Bar
                      dataKey="tokenCount"
                      radius={[5, 5, 0, 0]}
                      maxBarSize={44}
                      className="cursor-pointer"
                      onClick={(entry) => {
                        const datum = extractClickDatum<ChunkDatum>(entry);
                        if (datum && typeof datum.position === 'number') {
                          if (activeDoc) {
                            onSelectDocument(activeDoc);
                          }
                          onSelectChunk(datum.position);
                        }
                      }}
                    >
                      {selectedDocChunkData.map((entry) => {
                        const isHighlighted = highlightedChunkPos === entry.position;
                        return (
                          <Cell
                            key={entry.position}
                            fill={isHighlighted ? '#1d4ed8' : '#0ea5e9'}
                          />
                        );
                      })}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              )
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={bucketData}
                  margin={{ top: 14, right: 12, left: 0, bottom: 16 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" vertical={false} />
                  <XAxis
                    dataKey="bucket"
                    tick={{ fill: '#64748b', fontSize: 11 }}
                    axisLine={{ stroke: '#e2e8f0' }}
                    tickLine={false}
                  />
                  <YAxis
                    allowDecimals={false}
                    tick={{ fill: '#64748b', fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                    width={36}
                  />
                  <Tooltip
                    content={<BucketTooltip />}
                    cursor={{ fill: '#f8fafc' }}
                  />
                  <Bar
                    dataKey="count"
                    fill="#334155"
                    radius={[5, 5, 0, 0]}
                    maxBarSize={48}
                  />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
          <span>
            {distView === 'document'
              ? 'Click any chunk bar to jump directly to it in the inspector'
              : 'Distribution grouped by estimated BPE token length'}
          </span>
          <span className="font-mono tabular-nums">
            {distView === 'document'
              ? `${selectedDocChunkData.length} chunks`
              : `${safeChunkMetrics.length} total`}
          </span>
        </div>
      </section>
    </div>
  );
}
