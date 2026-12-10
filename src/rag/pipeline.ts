import { EMBEDDING_DIMENSIONS } from '../db/schema.ts';
import {
  EMBEDDING_MODEL,
  LLM_MODEL,
  embedTexts,
  estimateUsdCost,
} from '../lib/gemini.ts';
import {
  generateGroundedAnswer,
  rerankAndGenerateGroundedAnswer,
} from './answerer.ts';
import { chunkDocumentText } from './chunker.ts';
import { selectWithMMR } from './mmr.ts';
import {
  fetchAdjacentChunkSnippets,
  hybridSearchChunks,
  listUserDocuments,
  saveQueryLog,
  upsertDocumentWithChunks,
} from './repository.ts';
import { isCohereConfigured, rerankChunks } from './reranker.ts';
import { GOLD_EVAL_CASES, SAMPLE_CORPUS } from './sampleData.ts';
import type {
  DocumentSummary,
  GoldEvalResult,
  GoldEvalSummary,
  PipelineConfigSpec,
  QueryResponsePayload,
  RerankerMode,
} from '../shared/types.ts';

export const DEFAULT_CHUNKING = {
  chunkSize: 900,
  overlapPct: 15,
};

export const DEFAULT_RETRIEVAL = {
  topK: 8,
  mmrLambda: 0.72,
  rerankTopN: 5,
  minRerankScore: 0.32,
};

/**
 * Extracts sub-facets from compound/multi-part questions so multi-document and comparative
 * queries retrieve high-relevance chunks for EVERY facet in a single batched embedding call.
 */
function decomposeQueryFacets(query: string): string[] {
  const trimmed = query.trim();
  if (!trimmed) return [];
  const facets: string[] = [trimmed];

  // Only split longer compound queries into sub-facets
  if (trimmed.length >= 60) {
    const rawParts = trimmed
      .split(/\s+(?:and\s+(?:ensure|what|which|how|when|where|compare)|versus|vs\.?)\s+|;\s+|\?\s+/i)
      .map((part) => part.trim().replace(/^[,.;:?\s]+|[,.;:?\s]+$/g, ''))
      .filter((part) => part.length >= 18);

    if (rawParts.length >= 2) {
      for (const part of rawParts.slice(0, 2)) {
        if (!facets.includes(part)) {
          facets.push(part);
        }
      }
    }
  }

  return facets;
}

export function getPipelineConfigSpec(): PipelineConfigSpec {
  const cohereReady = isCohereConfigured();
  return {
    vectorDb: {
      provider: 'Cloud SQL PostgreSQL 16 + pgvector',
      table: 'rag_chunks',
      indexName: 'rag_chunks_embedding_hnsw_idx',
      indexType: 'HNSW (Hierarchical Navigable Small World)',
      distanceMetric: 'Cosine Distance (vector_cosine_ops / <=>)',
      dimensions: EMBEDDING_DIMENSIONS,
      upsertStrategy:
        'Deterministic SHA-256 doc_key (source + title) with transactional document upsert and atomic chunk replacement.',
    },
    embedding: {
      model: EMBEDDING_MODEL,
      dimensions: EMBEDDING_DIMENSIONS,
      normalization:
        'Asymmetric task-typed (RETRIEVAL_DOCUMENT / RETRIEVAL_QUERY) L2 unit-normalized 768d vectors',
    },
    chunking: {
      defaultChunkSize: DEFAULT_CHUNKING.chunkSize,
      recommendedRange: '800–1,200 tokens (configurable 250–1,400)',
      defaultOverlapPct: DEFAULT_CHUNKING.overlapPct,
      strategy:
        'Section-aware recursive splitting (Markdown headings -> paragraphs -> sentences -> words) preserving exact overlap windows + boundary neighbor enrichment.',
      storedMetadata: ['source', 'title', 'section', 'position', 'start_char', 'end_char', 'token_count'],
    },
    retriever: {
      algorithm:
        'Hybrid Retrieval (Multi-Facet pgvector HNSW Cosine + PostgreSQL Full-Text Search + Exact Identifier Boost via RRF) + Maximal Marginal Relevance (MMR)',
      defaultFetchK: 28,
      defaultTopK: DEFAULT_RETRIEVAL.topK,
      defaultLambda: DEFAULT_RETRIEVAL.mmrLambda,
    },
    reranker: {
      activeProvider: cohereReady
        ? 'Cohere rerank-v3.5'
        : `Gemini Cross-Encoder (${LLM_MODEL})`,
      optionalExternalProvider: 'Cohere rerank-v3.5 (auto-enabled when COHERE_API_KEY is set)',
      cohereConfigured: cohereReady,
      defaultTopN: DEFAULT_RETRIEVAL.rerankTopN,
      minScoreThreshold: DEFAULT_RETRIEVAL.minRerankScore,
    },
    llm: {
      provider: 'Google AI Studio (Gemini API)',
      model: LLM_MODEL,
      citationStyle:
        'Chain-of-evidence fact extraction with verified inline numeric citations ([1], [2]) mapped 1:1 to reranked source snippets',
      noAnswerPolicy:
        'Abstains gracefully when reranker scores fall below 0.32 or evidence is insufficient',
    },
    goldEvalCases: GOLD_EVAL_CASES,
  };
}

export async function ingestDocument(params: {
  userId: number;
  title: string;
  source: string;
  content: string;
  chunkSize?: number;
  overlapPct?: number;
}): Promise<{
  document: DocumentSummary;
  embedMs: number;
  storeMs: number;
  totalMs: number;
  estimatedEmbedTokens: number;
  estimatedCostUsd: number;
}> {
  const startedAt = Date.now();
  const chunkSize = params.chunkSize ?? DEFAULT_CHUNKING.chunkSize;
  const overlapPct = params.overlapPct ?? DEFAULT_CHUNKING.overlapPct;
  const overlapTokens = Math.round(chunkSize * (overlapPct / 100));

  const chunks = chunkDocumentText(params.content, params.title, {
    chunkSize,
    overlapPct,
  });

  if (chunks.length === 0) {
    throw new Error('Document text is empty after trimming whitespace.');
  }

  const embedStart = Date.now();
  const embeddingTexts = chunks.map(
    (c) => `Title: ${params.title}\nSection: ${c.section}\n\n${c.content}`
  );
  const { embeddings, estimatedTokens } = await embedTexts(
    embeddingTexts,
    'RETRIEVAL_DOCUMENT'
  );
  if (!Array.isArray(embeddings) || embeddings.length !== chunks.length) {
    throw new Error('Embedding service returned an incomplete vector batch. Please retry.');
  }
  const embedMs = Date.now() - embedStart;

  const storeStart = Date.now();
  const document = await upsertDocumentWithChunks({
    userId: params.userId,
    title: params.title,
    source: params.source,
    rawContent: params.content,
    chunkSize,
    chunkOverlap: overlapTokens,
    chunks,
    embeddings,
  });
  const storeMs = Date.now() - storeStart;
  const totalMs = Date.now() - startedAt;

  console.info(
    `[RAG][Ingest] user=${params.userId} title="${params.title}" chunks=${chunks.length} embedMs=${embedMs} storeMs=${storeMs}`
  );

  return {
    document,
    embedMs,
    storeMs,
    totalMs,
    estimatedEmbedTokens: estimatedTokens,
    estimatedCostUsd: estimateUsdCost({
      embedTokens: estimatedTokens,
      promptTokens: 0,
      completionTokens: 0,
    }),
  };
}

export async function ingestSampleCorpus(userId: number): Promise<{
  documents: DocumentSummary[];
  totalChunks: number;
  totalMs: number;
}> {
  const startedAt = Date.now();
  const documents: DocumentSummary[] = [];

  // Use 320-token chunks with 15% overlap for the sample corpus so each multi-section document
  // splits cleanly across distinct sections, demonstrating section-level retrieval and MMR diversity.
  for (const sample of SAMPLE_CORPUS) {
    const res = await ingestDocument({
      userId,
      title: sample.title,
      source: sample.source,
      content: sample.content,
      chunkSize: 320,
      overlapPct: 15,
    });
    documents.push(res.document);
  }

  return {
    documents,
    totalChunks: documents.reduce((sum, d) => sum + d.chunkCount, 0),
    totalMs: Date.now() - startedAt,
  };
}

export async function runRagQuery(params: {
  userId: number;
  query: string;
  topK?: number;
  mmrLambda?: number;
  rerankTopN?: number;
  rerankerMode?: RerankerMode;
  saveHistory?: boolean;
}): Promise<QueryResponsePayload> {
  const startedAt = Date.now();
  const topK = Math.min(16, Math.max(2, params.topK ?? DEFAULT_RETRIEVAL.topK));
  const mmrLambda = Math.min(1, Math.max(0.1, params.mmrLambda ?? DEFAULT_RETRIEVAL.mmrLambda));
  const rerankTopN = Math.min(
    topK,
    Math.max(1, params.rerankTopN ?? DEFAULT_RETRIEVAL.rerankTopN)
  );
  const fetchK = Math.min(36, Math.max(topK * 3, 24));

  // Stage 1: Multi-facet asymmetric query embedding (RETRIEVAL_QUERY)
  const embedStart = Date.now();
  const queryFacets = decomposeQueryFacets(params.query);
  const { embeddings, estimatedTokens: embedTokens } = await embedTexts(
    queryFacets,
    'RETRIEVAL_QUERY'
  );
  if (!Array.isArray(embeddings) || embeddings.length === 0 || embeddings[0].length === 0) {
    throw new Error('Failed to generate query embedding vector. Please retry.');
  }
  const embedMs = Date.now() - embedStart;

  // Stage 2: Hybrid Retrieval (pgvector Dense + PostgreSQL FTS + Exact Match RRF) + MMR
  const retrieveStart = Date.now();
  const hybridCandidates = await hybridSearchChunks(
    params.userId,
    embeddings,
    params.query,
    fetchK
  );
  const retrievedChunks = selectWithMMR(hybridCandidates, topK, mmrLambda);
  const retrieveMs = Date.now() - retrieveStart;

  // Stages 3 & 4: Cross-Encoder Reranking + Adjacent Boundary Context + Chain-of-Evidence Grounded Synthesis
  const mode: RerankerMode = params.rerankerMode ?? 'auto';
  const useCoherePath = mode === 'cohere' || (mode === 'auto' && isCohereConfigured());

  let rerankMs = 0;
  let generateMs = 0;
  let rerankedChunks: import('../shared/types.ts').RerankedChunk[] = [];
  let keptSources: import('../shared/types.ts').RerankedChunk[] = [];
  let rerankerProvider = `Gemini Cross-Encoder (${LLM_MODEL})`;
  let rerankerNotice: string | null = null;
  let rerankPromptTokens = 0;
  let rerankCompletionTokens = 0;
  let rerankExtraCostUsd = 0;
  let answerResult!: import('./answerer.ts').GroundedAnswerResult;

  if (useCoherePath && retrievedChunks.length > 0) {
    let cohereSucceeded = false;
    try {
      const rerankStart = Date.now();
      const rerankResult = await rerankChunks(params.query, retrievedChunks, {
        topN: rerankTopN,
        minScore: DEFAULT_RETRIEVAL.minRerankScore,
        mode: 'cohere',
      });
      rerankMs = Date.now() - rerankStart;
      rerankedChunks = rerankResult.chunks;
      keptSources = rerankedChunks.filter((c) => c.kept);
      rerankerProvider = rerankResult.provider;
      rerankerNotice = rerankResult.notice ?? null;
      rerankPromptTokens = rerankResult.promptTokens;
      rerankCompletionTokens = rerankResult.completionTokens;
      rerankExtraCostUsd = rerankResult.extraCostUsd;

      const generateStart = Date.now();
      const adjacentContext =
        keptSources.length > 0
          ? await fetchAdjacentChunkSnippets(params.userId, keptSources)
          : undefined;
      answerResult = await generateGroundedAnswer(
        params.query,
        keptSources,
        retrievedChunks.length,
        adjacentContext
      );
      generateMs = Date.now() - generateStart;
      cohereSucceeded = true;
    } catch (error: unknown) {
      if (mode === 'cohere') {
        throw error;
      }
      const reason = error instanceof Error ? error.message : 'Cohere request failed.';
      console.warn('Cohere rerank unavailable in Auto mode, falling back to Gemini Cross-Encoder:', reason);
      rerankerNotice = `Cohere rerank-v3.5 was unavailable (${reason}) — automatically fell back to Gemini Cross-Encoder.`;
    }

    if (!cohereSucceeded) {
      const jointStart = Date.now();
      const adjacentContext = await fetchAdjacentChunkSnippets(
        params.userId,
        retrievedChunks.slice(0, Math.min(6, retrievedChunks.length))
      );
      const joint = await rerankAndGenerateGroundedAnswer({
        query: params.query,
        candidates: retrievedChunks,
        topN: rerankTopN,
        minScore: DEFAULT_RETRIEVAL.minRerankScore,
        adjacentContext,
        initialNotice: rerankerNotice,
      });
      const jointMs = Date.now() - jointStart;
      rerankMs = Math.round(jointMs * 0.4);
      generateMs = jointMs - rerankMs;
      rerankedChunks = joint.rerankedChunks;
      keptSources = rerankedChunks.filter((c) => c.kept);
      rerankerProvider = joint.provider;
      rerankerNotice = joint.notice ?? null;
      answerResult = joint.answerResult;
    }
  } else {
    const jointStart = Date.now();
    const adjacentContext =
      retrievedChunks.length > 0
        ? await fetchAdjacentChunkSnippets(
            params.userId,
            retrievedChunks.slice(0, Math.min(6, retrievedChunks.length))
          )
        : undefined;
    const joint = await rerankAndGenerateGroundedAnswer({
      query: params.query,
      candidates: retrievedChunks,
      topN: rerankTopN,
      minScore: DEFAULT_RETRIEVAL.minRerankScore,
      adjacentContext,
    });
    const jointMs = Date.now() - jointStart;
    rerankMs = Math.round(jointMs * 0.4);
    generateMs = jointMs - rerankMs;
    rerankedChunks = joint.rerankedChunks;
    keptSources = rerankedChunks.filter((c) => c.kept);
    rerankerProvider = joint.provider;
    rerankerNotice = joint.notice ?? null;
    answerResult = joint.answerResult;
  }

  const totalMs = Date.now() - startedAt;

  const totalPromptTokens = rerankPromptTokens + answerResult!.promptTokens;
  const totalCompletionTokens =
    rerankCompletionTokens + answerResult!.completionTokens;
  const geminiPromptTokens =
    rerankExtraCostUsd > 0 ? answerResult!.promptTokens : totalPromptTokens;
  const estimatedCostUsd = Number(
    (
      estimateUsdCost({
        embedTokens,
        promptTokens: geminiPromptTokens,
        completionTokens: totalCompletionTokens,
      }) + rerankExtraCostUsd
    ).toFixed(6)
  );

  const citedSources = answerResult.answerable
    ? keptSources.filter(
        (s) => s.citationIndex !== null && answerResult.citedIndices.includes(s.citationIndex)
      )
    : [];

  if (params.saveHistory !== false) {
    await saveQueryLog({
      userId: params.userId,
      query: params.query,
      answer: answerResult!.answer,
      answerable: answerResult!.answerable,
      retrievedCount: retrievedChunks.length,
      rerankedCount: keptSources.length,
      citedSources,
      embedMs,
      retrieveMs,
      rerankMs,
      generateMs,
      totalMs,
      promptTokens: totalPromptTokens,
      completionTokens: totalCompletionTokens,
      estimatedCostUsd,
      rerankerProvider,
    });
  }

  console.info(
    `[RAG][Query] user=${params.userId} provider="${rerankerProvider}" facets=${queryFacets.length} retrieved=${retrievedChunks.length} kept=${keptSources.length} answerable=${answerResult!.answerable} totalMs=${totalMs} cost=$${estimatedCostUsd}`
  );

  return {
    query: params.query,
    answer: answerResult!.answer,
    answerable: answerResult!.answerable,
    groundingNote: answerResult!.groundingNote,
    citedIndices: answerResult!.citedIndices,
    retrievedChunks,
    rerankedChunks,
    citedSources: keptSources,
    timing: {
      embedMs,
      retrieveMs,
      rerankMs,
      generateMs,
      totalMs,
    },
    usage: {
      embedTokens,
      rerankPromptTokens,
      rerankCompletionTokens,
      answerPromptTokens: answerResult!.promptTokens,
      answerCompletionTokens: answerResult!.completionTokens,
      totalPromptTokens,
      totalCompletionTokens,
      estimatedCostUsd,
    },
    rerankerProvider,
    rerankerNotice,
    llmModel: answerResult!.modelUsed,
    embeddingModel: EMBEDDING_MODEL,
  };
}

export async function runGoldEvaluation(userId: number): Promise<GoldEvalSummary> {
  // Ensure the sample corpus is indexed for this user so all gold cases evaluate meaningfully
  const existingDocs = await listUserDocuments(userId);
  const existingTitles = new Set(existingDocs.map((d) => d.title));
  const missingSamples = SAMPLE_CORPUS.filter((s) => !existingTitles.has(s.title));
  if (missingSamples.length > 0) {
    for (const sample of missingSamples) {
      await ingestDocument({
        userId,
        title: sample.title,
        source: sample.source,
        content: sample.content,
        chunkSize: 320,
        overlapPct: 15,
      });
    }
  }

  const results: GoldEvalResult[] = [];

  for (let idx = 0; idx < GOLD_EVAL_CASES.length; idx++) {
    const evalCase = GOLD_EVAL_CASES[idx];
    if (idx > 0) {
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    const res = await runRagQuery({
      userId,
      query: evalCase.question,
      topK: DEFAULT_RETRIEVAL.topK,
      mmrLambda: DEFAULT_RETRIEVAL.mmrLambda,
      rerankTopN: DEFAULT_RETRIEVAL.rerankTopN,
      saveHistory: false,
    });

    const topRerankScore = res.rerankedChunks[0]?.rerankScore ?? 0;
    const answerLower = res.answer.toLowerCase();

    let retrievalHit = true;
    let keywordCoverage = 1;
    let hasCitations = res.citedIndices.length > 0;
    let passed = false;

    if (evalCase.expectedAnswerable) {
      const requiredTitles =
        evalCase.expectedSourceTitles && evalCase.expectedSourceTitles.length > 0
          ? evalCase.expectedSourceTitles
          : evalCase.expectedSourceTitle
            ? [evalCase.expectedSourceTitle]
            : [];

      retrievalHit =
        requiredTitles.length > 0
          ? requiredTitles.every((title) =>
              res.rerankedChunks.some((c) => c.kept && c.title === title)
            )
          : res.rerankedChunks.some((c) => c.kept);

      const matchedKeywords = evalCase.expectedKeywords.filter((kw) =>
        answerLower.includes(kw.toLowerCase())
      );
      keywordCoverage =
        evalCase.expectedKeywords.length > 0
          ? Number((matchedKeywords.length / evalCase.expectedKeywords.length).toFixed(2))
          : 1;

      // Strict pass bar: answerable + all required source doc(s) retrieved + inline citations + >= 90% required facts
      passed = res.answerable && retrievalHit && hasCitations && keywordCoverage >= 0.9;
    } else {
      retrievalHit = !res.answerable;
      keywordCoverage = !res.answerable ? 1 : 0;
      hasCitations = res.citedIndices.length === 0;
      passed = !res.answerable && hasCitations;
    }

    results.push({
      caseId: evalCase.id,
      question: evalCase.question,
      category: evalCase.category,
      expectedAnswerable: evalCase.expectedAnswerable,
      actualAnswerable: res.answerable,
      retrievalHit,
      keywordCoverage,
      hasCitations,
      passed,
      answer: res.answer,
      topRerankScore,
      totalMs: res.timing.totalMs,
      estimatedCostUsd: res.usage.estimatedCostUsd,
    });
  }

  let answerableTotal = 0;
  let retrievalHits = 0;
  let citationGroundedCount = 0;
  let keywordCoverageSum = 0;
  let noAnswerTotal = 0;
  let noAnswerCorrect = 0;
  let totalLatency = 0;
  let totalCostUsd = 0;

  for (const row of results) {
    totalLatency += row.totalMs;
    totalCostUsd += row.estimatedCostUsd;
    if (row.expectedAnswerable) {
      answerableTotal += 1;
      if (row.retrievalHit) retrievalHits += 1;
      if (row.hasCitations) citationGroundedCount += 1;
      keywordCoverageSum += row.keywordCoverage;
    } else {
      noAnswerTotal += 1;
      if (row.passed) noAnswerCorrect += 1;
    }
  }

  const passedCases = results.filter((r) => r.passed).length;
  const totalCases = results.length;

  return {
    totalCases,
    passedCases,
    passRate: totalCases > 0 ? Number((passedCases / totalCases).toFixed(3)) : 0,
    retrievalRecall:
      answerableTotal > 0 ? Number((retrievalHits / answerableTotal).toFixed(3)) : 1,
    citationPrecision:
      answerableTotal > 0
        ? Number((citationGroundedCount / answerableTotal).toFixed(3))
        : 1,
    noAnswerAccuracy:
      noAnswerTotal > 0 ? Number((noAnswerCorrect / noAnswerTotal).toFixed(3)) : 1,
    avgKeywordCoverage:
      answerableTotal > 0
        ? Number((keywordCoverageSum / answerableTotal).toFixed(3))
        : 1,
    avgLatencyMs: totalCases > 0 ? Math.round(totalLatency / totalCases) : 0,
    totalCostUsd: Number(totalCostUsd.toFixed(6)),
    results,
  };
}
