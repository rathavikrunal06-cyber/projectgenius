import React from 'react';
import type { PipelineConfigSpec } from '../shared/types';

interface ArchitecturePanelProps {
  config: PipelineConfigSpec | null;
}

export function ArchitecturePanel({ config }: ArchitecturePanelProps) {
  return (
    <div className="space-y-8">
      {/* Architecture Diagram */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div>
          <h1 className="text-lg font-semibold text-slate-900">
            Mini RAG System Architecture
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            End-to-end cloud-hosted vector retrieval, cross-encoder reranking, and strictly grounded citation synthesis.
          </p>
        </div>

        <div className="overflow-x-auto py-2">
          <svg
            viewBox="0 0 980 280"
            className="w-full min-w-[740px] h-auto"
            role="img"
            aria-label="Veritas RAG ingestion and query architecture diagram"
          >
            <defs>
              <marker
                id="arrow"
                viewBox="0 0 10 10"
                refX="8"
                refY="5"
                markerWidth="6"
                markerHeight="6"
                orient="auto-start-reverse"
              >
                <path d="M 0 1 L 10 5 L 0 9 z" fill="#64748b" />
              </marker>
            </defs>

            {/* Row 1: Ingestion Pipeline */}
            <text x="12" y="22" fill="#475569" fontSize="11" fontWeight="600">
              INGESTION & UPSERT FLOW
            </text>

            <rect x="12" y="36" width="168" height="72" rx="8" fill="#f8fafc" stroke="#cbd5e1" />
            <text x="26" y="62" fill="#0f172a" fontSize="12" fontWeight="600">1. Paste / File Upload</text>
            <text x="26" y="80" fill="#64748b" fontSize="11">Text, Markdown, CSV,</text>
            <text x="26" y="95" fill="#64748b" fontSize="11">JSON, or PDF extract</text>

            <line x1="180" y1="72" x2="212" y2="72" stroke="#64748b" strokeWidth="1.5" markerEnd="url(#arrow)" />

            <rect x="218" y="36" width="190" height="72" rx="8" fill="#f8fafc" stroke="#cbd5e1" />
            <text x="232" y="62" fill="#0f172a" fontSize="12" fontWeight="600">2. Section-Aware Chunker</text>
            <text x="232" y="80" fill="#64748b" fontSize="11">900 tok · 15% overlap</text>
            <text x="232" y="95" fill="#64748b" fontSize="11">source, title, section, pos</text>

            <line x1="408" y1="72" x2="440" y2="72" stroke="#64748b" strokeWidth="1.5" markerEnd="url(#arrow)" />

            <rect x="446" y="36" width="196" height="72" rx="8" fill="#eff6ff" stroke="#93c5fd" />
            <text x="460" y="62" fill="#1e3a8a" fontSize="12" fontWeight="600">3. Embedding Service</text>
            <text x="460" y="80" fill="#1d4ed8" fontSize="11">Task-typed vector embeddings</text>
            <text x="460" y="95" fill="#1d4ed8" fontSize="11">768d L2-normalized</text>

            <line x1="642" y1="72" x2="674" y2="72" stroke="#64748b" strokeWidth="1.5" markerEnd="url(#arrow)" />

            <rect x="680" y="36" width="286" height="72" rx="8" fill="#0f172a" />
            <text x="696" y="62" fill="#ffffff" fontSize="12" fontWeight="600">4. Cloud SQL PostgreSQL + pgvector</text>
            <text x="696" y="80" fill="#cbd5e1" fontSize="11">Table: rag_chunks · HNSW cosine index</text>
            <text x="696" y="95" fill="#cbd5e1" fontSize="11">SHA-256 doc_key atomic upsert</text>

            {/* Row 2: Query Pipeline */}
            <text x="12" y="156" fill="#475569" fontSize="11" fontWeight="600">
              QUERY, RETRIEVAL & RERANKING FLOW
            </text>

            <rect x="12" y="170" width="168" height="80" rx="8" fill="#f8fafc" stroke="#cbd5e1" />
            <text x="26" y="196" fill="#0f172a" fontSize="12" fontWeight="600">1. User Query</text>
            <text x="26" y="214" fill="#64748b" fontSize="11">Bearer auth verified</text>
            <text x="26" y="229" fill="#64748b" fontSize="11">Embedded to 768d</text>

            <line x1="180" y1="210" x2="212" y2="210" stroke="#64748b" strokeWidth="1.5" markerEnd="url(#arrow)" />

            <rect x="218" y="170" width="212" height="80" rx="8" fill="#f8fafc" stroke="#cbd5e1" />
            <text x="232" y="196" fill="#0f172a" fontSize="12" fontWeight="600">2. Hybrid RRF + MMR</text>
            <text x="232" y="214" fill="#64748b" fontSize="11">pgvector + FTS + Exact RRF</text>
            <text x="232" y="229" fill="#64748b" fontSize="11">MMR (λ=0.72) → Top-8</text>

            <line x1="430" y1="210" x2="462" y2="210" stroke="#64748b" strokeWidth="1.5" markerEnd="url(#arrow)" />

            <rect x="468" y="170" width="222" height="80" rx="8" fill="#eff6ff" stroke="#93c5fd" />
            <text x="482" y="196" fill="#1e3a8a" fontSize="12" fontWeight="600">3. Cross-Encoder Reranker</text>
            <text x="482" y="214" fill="#1d4ed8" fontSize="11">Full-chunk relevance scoring</text>
            <text x="482" y="229" fill="#1d4ed8" fontSize="11">Threshold ≥ 0.32 → Top-5</text>

            <line x1="690" y1="210" x2="722" y2="210" stroke="#64748b" strokeWidth="1.5" markerEnd="url(#arrow)" />

            <rect x="728" y="170" width="238" height="80" rx="8" fill="#0f172a" />
            <text x="742" y="196" fill="#ffffff" fontSize="12" fontWeight="600">4. Chain-of-Evidence LLM</text>
            <text x="742" y="214" fill="#cbd5e1" fontSize="11">Adjacent context + [1], [2]</text>
            <text x="742" y="229" fill="#cbd5e1" fontSize="11">Verified citations & abstention</text>
          </svg>
        </div>
      </section>

      {/* Parameter Specifications Grid */}
      {config && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <h2 className="text-sm font-semibold text-slate-900">
              1. Hosted Vector DB & Index Config
            </h2>
            <dl className="space-y-2.5 text-xs">
              <div className="flex justify-between gap-4">
                <dt className="text-slate-500">Provider</dt>
                <dd className="text-slate-900 font-medium text-right">
                  {config.vectorDb?.provider ?? 'Cloud SQL PostgreSQL 16 + pgvector'}
                </dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-slate-500">Collection / Table</dt>
                <dd className="font-mono text-slate-900 text-right">
                  {config.vectorDb?.table ?? 'rag_chunks'}
                </dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-slate-500">Index Name</dt>
                <dd className="font-mono text-slate-900 text-right">
                  {config.vectorDb?.indexName ?? 'rag_chunks_embedding_hnsw_idx'}
                </dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-slate-500">Index Type & Metric</dt>
                <dd className="text-slate-900 text-right">
                  {config.vectorDb?.indexType ?? 'HNSW'} ·{' '}
                  {config.vectorDb?.distanceMetric ?? 'Cosine Distance'}
                </dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-slate-500">Dimensionality</dt>
                <dd className="font-mono text-slate-900 text-right">
                  {config.vectorDb?.dimensions ?? 768}
                </dd>
              </div>
              <div className="pt-2 border-t border-slate-100 text-slate-600 leading-relaxed">
                <span className="font-medium text-slate-800">Upsert Strategy: </span>
                {config.vectorDb?.upsertStrategy ?? 'SHA-256 atomic upsert'}
              </div>
            </dl>
          </section>

          <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <h2 className="text-sm font-semibold text-slate-900">
              2. Embeddings, Chunking, Retriever & Reranker
            </h2>
            <dl className="space-y-2.5 text-xs">
              <div className="flex justify-between gap-4">
                <dt className="text-slate-500">Embedding Model</dt>
                <dd className="font-mono text-slate-900 text-right">
                  {config.embedding?.model ?? 'gemini-embedding-2'}
                </dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-slate-500">Default Chunking</dt>
                <dd className="font-mono text-slate-900 text-right">
                  {config.chunking?.defaultChunkSize ?? 900} tokens ·{' '}
                  {config.chunking?.defaultOverlapPct ?? 15}% overlap
                </dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-slate-500">Retriever Stage</dt>
                <dd className="text-slate-900 text-right">
                  Hybrid RRF + MMR (Top-{config.retriever?.defaultTopK ?? 8}, λ=
                  {config.retriever?.defaultLambda ?? 0.72}) from{' '}
                  {config.retriever?.defaultFetchK ?? 28} candidates
                </dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-slate-500">Active Reranker</dt>
                <dd className="text-slate-900 font-medium text-right">
                  {config.reranker?.activeProvider ?? 'Gemini Cross-Encoder'} ·{' '}
                  {config.reranker?.cohereConfigured
                    ? 'Cohere Ready'
                    : 'Awaiting COHERE_API_KEY'}
                </dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-slate-500">Reranker Cutoff</dt>
                <dd className="font-mono text-slate-900 text-right">
                  Top-{config.reranker?.defaultTopN ?? 5} · min score ≥{' '}
                  {config.reranker?.minScoreThreshold ?? 0.32}
                </dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-slate-500">Answering LLM</dt>
                <dd className="font-mono text-slate-900 text-right">
                  {config.llm?.model ?? 'gemini-4-hydrogen'}
                </dd>
              </div>
            </dl>
          </section>
        </div>
      )}

      {/* Remarks, Limits & Trade-offs */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-3">
        <h2 className="text-sm font-semibold text-slate-900">
          Remarks: High-Accuracy Architecture & Trade-offs
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 text-xs text-slate-600 leading-relaxed pt-1">
          <div>
            <h3 className="font-semibold text-slate-900 mb-1">Hybrid RRF + Asymmetric Embeddings</h3>
            <p>
              Pairing task-typed 768d gemini-embedding-2 vectors (RETRIEVAL_DOCUMENT / RETRIEVAL_QUERY) with PostgreSQL full-text search and exact technical identifier matching via Reciprocal Rank Fusion prevents dense-only blind spots on numbers, acronyms, and multi-document queries.
            </p>
          </div>
          <div>
            <h3 className="font-semibold text-slate-900 mb-1">Full-Chunk Cross-Encoder Reranking</h3>
            <p>
              Scoring complete un-truncated chunks up to 4,500 characters with a calibrated rubric (≥ 0.32 threshold) preserves cross-document recall while filtering entity-name false positives before synthesis.
            </p>
          </div>
          <div>
            <h3 className="font-semibold text-slate-900 mb-1">Chain-of-Evidence Grounding</h3>
            <p>
              Kept chunks are enriched with adjacent sibling boundary context and synthesized through structured verbatim fact extraction plus programmatic citation validation to sustain &gt;95% factual and abstention accuracy.
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}
