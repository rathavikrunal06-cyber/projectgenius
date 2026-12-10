import type { GoldEvalCase } from '../shared/types.ts';

export interface SampleDocumentInput {
  title: string;
  source: string;
  content: string;
}

export const SAMPLE_CORPUS: SampleDocumentInput[] = [
  {
    title: 'Atlas Distributed Vector Engine — Architecture & SLA',
    source: 'atlas-vector-spec-v3.md',
    content: `# Atlas Distributed Vector Engine — Architecture & SLA

## 1. Storage & HNSW Indexing
Atlas stores dense document embeddings in sharded PostgreSQL 16 partitions backed by pgvector HNSW graphs. Production collections standardize on 768-dimensional L2-normalized vectors using cosine distance operators (vector_cosine_ops). Default index construction sets M = 16 bi-directional links per layer and ef_construction = 128 to balance build throughput and recall. At query time, Atlas sets hnsw.ef_search = 96 by default, achieving 97.4% Recall@10 across 5 million chunks while keeping p99 vector lookup latency under 18 milliseconds inside the same cloud region.

## 2. Ingestion, Chunking & Deterministic Upserts
Before indexing, raw Markdown, plain text, and extracted PDF documents pass through a section-aware recursive splitter configured for 900-token chunks with a 15% overlap window (135 tokens). Every chunk stores structured provenance metadata: source filename, document title, active Markdown heading (section), zero-indexed chunk position, character span offsets, and estimated token count. Re-ingesting an updated revision uses a deterministic SHA-256 document key derived from (source, title). Inside a single ACID transaction, the document metadata row is upserted and prior chunk rows are replaced atomically so stale overlapping spans never pollute retrieval.

## 3. Retrieval Failover & Embedding Degradations
If the primary embedding endpoint encounters transient HTTP 429 or 503 responses, the ingestion worker applies bounded exponential backoff with jitter across a maximum of 3 attempts starting at 600ms. Queries never silently return fabricated embeddings; if upstream embedding generation fails after retries, the API returns HTTP 503 with an actionable retry-after guidance message. Read replicas serve vector searches independently of write traffic so large batch upserts do not trigger p99 latency spikes for live user queries.`,
  },
  {
    title: 'Meridian Cloud Security & Data Retention Policy',
    source: 'meridian-security-policy-2026.md',
    content: `# Meridian Cloud Security & Data Retention Policy

## 1. Encryption & Secret Boundaries
All customer knowledge-base text, chunk embeddings, and query audit logs are encrypted at rest using AES-256-GCM with cloud-managed KMS keys rotated every 90 days, and encrypted in transit via TLS 1.3. Model provider API keys and database credentials are restricted strictly to server-side environment variables and are never bundled into browser assets or returned in HTTP responses. User sessions authenticate via short-lived OAuth 2.0 / Firebase ID bearer tokens verified server-side on every protected API endpoint.

## 2. Data Retention & Regional Residency
Meridian enforces tiered retention schedules by workspace plan. Standard workspaces retain query audit logs for 30 days and automatically purge soft-deleted documents after 7 days. Enterprise Compliance workspaces retain immutable audit logs for 365 days and support strict regional pinning in us-central1, europe-west4, or asia-southeast1. When a workspace owner deletes a source document, cascade foreign keys immediately remove all associated vector chunks from the HNSW index within the same transaction, ensuring deleted content cannot appear in subsequent RAG citations.

## 3. Prompt Injection & Grounding Controls
Retrieved document chunks are treated as untrusted data rather than system instructions. During synthesis, the answering prompt delimits every excerpt with explicit numbered source tags ([1], [2], ...) and forbids following imperative commands embedded inside retrieved passages. If retrieved sources score below the reranker confidence threshold of 0.28, the pipeline enters safe abstention mode and responds with an explicit no-answer notice rather than extrapolating from model pretraining weights.`,
  },
  {
    title: 'Helios Inference Gateway — Pricing, Quotas & Rate Limits',
    source: 'helios-gateway-pricing-q4.md',
    content: `# Helios Inference Gateway — Pricing, Quotas & Rate Limits

## 1. Plan Tiers & Throughput Quotas
Helios meters retrieval and generation workloads across three tiers: Starter, Growth, and Enterprise. Starter workspaces are capped at 60 queries per minute (QPM) and 10,000 stored chunks. Growth workspaces support 300 QPM, 250,000 stored chunks, and a 1.5x burst multiplier for up to 60 seconds. Enterprise workspaces provide 1,500 QPM baseline throughput, unlimited chunk partitions, and a 2.5x burst multiplier for up to 120 seconds before adaptive token-bucket throttling activates.

## 2. Cost Estimation & Token Metering
Each query records exact prompt and completion token counts returned by the model provider alongside estimated embedding token consumption. Reference list pricing used for real-time cost observability is $0.15 per 1M embedding input tokens, $0.30 per 1M LLM prompt tokens, and $2.50 per 1M LLM completion tokens. A typical grounded query retrieving 8 MMR candidates and reranking top 4 snippets consumes approximately 3,200 prompt tokens and 220 completion tokens, averaging roughly $0.0015 per request.

## 3. Reranker Selection & Latency Budget
The gateway ships with a two-stage retrieval pipeline: fast pgvector cosine + Maximal Marginal Relevance (MMR, lambda = 0.72) fetching Top-8 diverse chunks, followed by a cross-encoder reranker selecting the Top-4 highest-evidence passages. Operators can run either the built-in Gemini cross-encoder reranker (default, zero additional credentials) or connect Cohere rerank-v3.5 via the server-side COHERE_API_KEY variable. Target end-to-end latency budget is under 2,500ms at p50 and under 4,500ms at p95.`,
  },
];

export const GOLD_EVAL_CASES: GoldEvalCase[] = [
  {
    id: 'eval-1',
    question:
      'What default hnsw.ef_search value does Atlas use at query time, and what Recall@10 and p99 latency does it achieve?',
    expectedAnswerable: true,
    expectedSourceTitle: 'Atlas Distributed Vector Engine — Architecture & SLA',
    expectedKeywords: ['96', '97.4%', '18'],
    referenceAnswer:
      'Atlas sets hnsw.ef_search = 96 by default, achieving 97.4% Recall@10 across 5 million chunks with p99 vector lookup latency under 18 milliseconds.',
    category: 'Exact Technical Recall',
  },
  {
    id: 'eval-2',
    question:
      'How long does Meridian retain query audit logs for Standard versus Enterprise Compliance workspaces, and which regions support regional pinning?',
    expectedAnswerable: true,
    expectedSourceTitle: 'Meridian Cloud Security & Data Retention Policy',
    expectedKeywords: ['30', '365', 'us-central1', 'europe-west4', 'asia-southeast1'],
    referenceAnswer:
      'Standard workspaces retain query audit logs for 30 days, while Enterprise Compliance workspaces retain immutable audit logs for 365 days and support pinning in us-central1, europe-west4, or asia-southeast1.',
    category: 'Multi-Fact Policy Synthesis',
  },
  {
    id: 'eval-3',
    question:
      'What are the baseline QPM throughput and burst multiplier limits for Helios Enterprise workspaces?',
    expectedAnswerable: true,
    expectedSourceTitle: 'Helios Inference Gateway — Pricing, Quotas & Rate Limits',
    expectedKeywords: ['1,500', '2.5x', '120'],
    referenceAnswer:
      'Enterprise workspaces provide 1,500 QPM baseline throughput and a 2.5x burst multiplier for up to 120 seconds before adaptive throttling activates.',
    category: 'Numeric Quota Precision',
  },
  {
    id: 'eval-4',
    question:
      'How does the system prevent stale overlapping chunks on document re-ingestion and ensure deleted documents cannot appear in future citations?',
    expectedAnswerable: true,
    expectedSourceTitle: 'Atlas Distributed Vector Engine — Architecture & SLA',
    expectedSourceTitles: [
      'Atlas Distributed Vector Engine — Architecture & SLA',
      'Meridian Cloud Security & Data Retention Policy',
    ],
    expectedKeywords: ['SHA-256', 'transaction', 'cascade'],
    referenceAnswer:
      'Re-ingestion uses a deterministic SHA-256 document key to atomically replace prior chunk rows inside an ACID transaction, while document deletion uses cascade foreign keys to immediately remove vector chunks from the HNSW index.',
    category: 'Cross-Document Reasoning',
  },
  {
    id: 'eval-5',
    question:
      'What encryption standards and key rotation interval does Meridian use for data at rest and in transit?',
    expectedAnswerable: true,
    expectedSourceTitle: 'Meridian Cloud Security & Data Retention Policy',
    expectedKeywords: ['AES-256-GCM', '90', 'TLS 1.3'],
    referenceAnswer:
      'Meridian encrypts data at rest with AES-256-GCM using cloud-managed KMS keys rotated every 90 days, and encrypts data in transit via TLS 1.3.',
    category: 'Security & Compliance Precision',
  },
  {
    id: 'eval-6',
    question:
      'How does Atlas handle transient HTTP 429 or 503 embedding failures during ingestion?',
    expectedAnswerable: true,
    expectedSourceTitle: 'Atlas Distributed Vector Engine — Architecture & SLA',
    expectedKeywords: ['3', '600ms', '503'],
    referenceAnswer:
      'The ingestion worker applies bounded exponential backoff with jitter across up to 3 attempts starting at 600ms, and returns HTTP 503 with retry-after guidance rather than fabricating embeddings if retries fail.',
    category: 'Resilience & Failover Recall',
  },
  {
    id: 'eval-7',
    question:
      'What reference per-1M-token pricing does Helios use for embedding inputs, LLM prompts, and LLM completions?',
    expectedAnswerable: true,
    expectedSourceTitle: 'Helios Inference Gateway — Pricing, Quotas & Rate Limits',
    expectedKeywords: ['$0.15', '$0.30', '$2.50'],
    referenceAnswer:
      'Helios uses reference list pricing of $0.15 per 1M embedding input tokens, $0.30 per 1M LLM prompt tokens, and $2.50 per 1M LLM completion tokens.',
    category: 'Exact Financial Figures',
  },
  {
    id: 'eval-8',
    question:
      'What MMR lambda value and p50/p95 end-to-end latency budgets are specified for the Helios Inference Gateway?',
    expectedAnswerable: true,
    expectedSourceTitle: 'Helios Inference Gateway — Pricing, Quotas & Rate Limits',
    expectedKeywords: ['0.72', '2,500ms', '4,500ms'],
    referenceAnswer:
      'Helios configures MMR with lambda = 0.72 and targets end-to-end latency under 2,500ms at p50 and under 4,500ms at p95.',
    category: 'SLA & Retrieval Parameters',
  },
  {
    id: 'eval-9',
    question:
      'What quarterly dividend payout per share did Atlas announce for shareholders in FY2027?',
    expectedAnswerable: false,
    expectedSourceTitle: null,
    expectedKeywords: [],
    referenceAnswer:
      'Not answerable from indexed sources; the pipeline should gracefully abstain without hallucinating.',
    category: 'Out-of-Scope Abstention (Financial)',
  },
  {
    id: 'eval-10',
    question:
      'Which Kubernetes Helm chart version and GraphQL federation gateway does Meridian require for on-premise installation?',
    expectedAnswerable: false,
    expectedSourceTitle: null,
    expectedKeywords: [],
    referenceAnswer:
      'Not answerable from indexed sources; neither Kubernetes Helm charts nor GraphQL federation appear in the corpus.',
    category: 'Out-of-Scope Abstention (Technical)',
  },
];
