import type {
  ChunkMetadata,
  ChunkMetricPoint,
  DocumentSummary,
  GoldEvalSummary,
  PipelineConfigSpec,
  QueryLogItem,
  QueryResponsePayload,
  RerankerMode,
} from '../shared/types';

async function safeFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  try {
    return await fetch(input, init);
  } catch {
    throw new Error('Unable to reach the server right now. Please check your connection and try again.');
  }
}

async function parseJsonResponse<T>(res: Response): Promise<T> {
  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  const rawText = await res.text().catch(() => '');

  let data: unknown = null;
  if (rawText.trim().length > 0) {
    try {
      data = JSON.parse(rawText);
    } catch {
      data = null;
    }
  }

  if (!res.ok) {
    const errObj = data as { error?: unknown } | null;
    const message =
      typeof errObj?.error === 'string' && errObj.error.trim().length > 0
        ? errObj.error
        : `Request failed with status ${res.status}. Please try again.`;
    throw new Error(message);
  }

  if (data === null || typeof data !== 'object') {
    const looksHtml =
      contentType.includes('text/html') || rawText.trim().toLowerCase().startsWith('<!doctype');
    throw new Error(
      looksHtml
        ? 'The server is temporarily busy or warming up. Please wait a moment and try again.'
        : 'The server returned an unexpected response format. Please retry.'
    );
  }

  return data as T;
}

export async function fetchPipelineConfig(): Promise<PipelineConfigSpec> {
  const res = await safeFetch('/api/config');
  return parseJsonResponse<PipelineConfigSpec>(res);
}

export async function fetchDocuments(token: string): Promise<DocumentSummary[]> {
  const res = await safeFetch('/api/documents', {
    headers: { Authorization: `Bearer ${token}` },
  });
  const data = await parseJsonResponse<{ documents?: DocumentSummary[] }>(res);
  return Array.isArray(data?.documents) ? data.documents : [];
}

export async function fetchChunkAnalytics(token: string): Promise<ChunkMetricPoint[]> {
  const res = await safeFetch('/api/documents/analytics', {
    headers: { Authorization: `Bearer ${token}` },
  });
  const data = await parseJsonResponse<{ chunkMetrics?: ChunkMetricPoint[] }>(res);
  return Array.isArray(data?.chunkMetrics) ? data.chunkMetrics : [];
}

export async function fetchDocumentChunks(
  token: string,
  documentId: number
): Promise<ChunkMetadata[]> {
  const res = await safeFetch(`/api/documents/${documentId}/chunks`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const data = await parseJsonResponse<{ chunks?: ChunkMetadata[] }>(res);
  return Array.isArray(data?.chunks) ? data.chunks : [];
}

export async function deleteDocument(token: string, documentId: number): Promise<void> {
  const res = await safeFetch(`/api/documents/${documentId}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${token}` },
  });
  await parseJsonResponse<{ deleted?: boolean }>(res);
}

export async function previewDocumentText(
  token: string,
  payload: {
    source: string;
    content?: string;
    pdfBase64?: string;
  }
): Promise<{
  extractedText: string;
  extractionMethod: 'direct-text' | 'local-pdf' | 'gemini-ocr';
  charCount: number;
  wordCount: number;
  estimatedTokens: number;
}> {
  const res = await safeFetch('/api/preview', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(payload),
  });
  const data = await parseJsonResponse<{
    extractedText?: string;
    extractionMethod?: 'direct-text' | 'local-pdf' | 'gemini-ocr';
    charCount?: number;
    wordCount?: number;
    estimatedTokens?: number;
  }>(res);
  const text = typeof data?.extractedText === 'string' ? data.extractedText : '';
  if (!text) {
    throw new Error('No readable text was returned for this document.');
  }
  return {
    extractedText: text,
    extractionMethod: data.extractionMethod ?? 'direct-text',
    charCount: Number(data.charCount) || text.length,
    wordCount: Number(data.wordCount) || text.split(/\s+/).filter(Boolean).length,
    estimatedTokens: Number(data.estimatedTokens) || 0,
  };
}

export async function ingestTextDocument(
  token: string,
  payload: {
    title: string;
    source: string;
    content?: string;
    pdfBase64?: string;
    chunkSize: number;
    overlapPct: number;
  }
): Promise<{
  document: DocumentSummary;
  embedMs: number;
  storeMs: number;
  totalMs: number;
  estimatedEmbedTokens: number;
  estimatedCostUsd: number;
}> {
  const res = await safeFetch('/api/ingest', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(payload),
  });
  const data = await parseJsonResponse<{
    document?: DocumentSummary;
    embedMs?: number;
    storeMs?: number;
    totalMs?: number;
    estimatedEmbedTokens?: number;
    estimatedCostUsd?: number;
  }>(res);
  if (!data?.document) {
    throw new Error('Document ingestion completed without a document summary. Please refresh the list.');
  }
  return {
    document: data.document,
    embedMs: Number(data.embedMs) || 0,
    storeMs: Number(data.storeMs) || 0,
    totalMs: Number(data.totalMs) || 0,
    estimatedEmbedTokens: Number(data.estimatedEmbedTokens) || 0,
    estimatedCostUsd: Number(data.estimatedCostUsd) || 0,
  };
}

export async function loadSampleCorpus(token: string): Promise<{
  documents: DocumentSummary[];
  totalChunks: number;
  totalMs: number;
}> {
  const res = await safeFetch('/api/ingest/sample', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
  });
  const data = await parseJsonResponse<{
    documents?: DocumentSummary[];
    totalChunks?: number;
    totalMs?: number;
  }>(res);
  return {
    documents: Array.isArray(data?.documents) ? data.documents : [],
    totalChunks: Number(data?.totalChunks) || 0,
    totalMs: Number(data?.totalMs) || 0,
  };
}

export async function executeRagQuery(
  token: string,
  payload: {
    query: string;
    topK: number;
    mmrLambda: number;
    rerankTopN: number;
    rerankerMode: RerankerMode;
  }
): Promise<QueryResponsePayload> {
  const res = await safeFetch('/api/query', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(payload),
  });
  const data = await parseJsonResponse<Partial<QueryResponsePayload>>(res);
  return {
    query: typeof data.query === 'string' ? data.query : payload.query,
    answer:
      typeof data.answer === 'string'
        ? data.answer
        : 'No verifiable answer could be generated from the indexed sources.',
    answerable: Boolean(data.answerable),
    groundingNote: typeof data.groundingNote === 'string' ? data.groundingNote : '',
    citedIndices: Array.isArray(data.citedIndices) ? data.citedIndices : [],
    retrievedChunks: Array.isArray(data.retrievedChunks) ? data.retrievedChunks : [],
    rerankedChunks: Array.isArray(data.rerankedChunks) ? data.rerankedChunks : [],
    citedSources: Array.isArray(data.citedSources) ? data.citedSources : [],
    timing: {
      embedMs: Number(data.timing?.embedMs) || 0,
      retrieveMs: Number(data.timing?.retrieveMs) || 0,
      rerankMs: Number(data.timing?.rerankMs) || 0,
      generateMs: Number(data.timing?.generateMs) || 0,
      totalMs: Number(data.timing?.totalMs) || 0,
    },
    usage: {
      embedTokens: Number(data.usage?.embedTokens) || 0,
      rerankPromptTokens: Number(data.usage?.rerankPromptTokens) || 0,
      rerankCompletionTokens: Number(data.usage?.rerankCompletionTokens) || 0,
      answerPromptTokens: Number(data.usage?.answerPromptTokens) || 0,
      answerCompletionTokens: Number(data.usage?.answerCompletionTokens) || 0,
      totalPromptTokens: Number(data.usage?.totalPromptTokens) || 0,
      totalCompletionTokens: Number(data.usage?.totalCompletionTokens) || 0,
      estimatedCostUsd: Number(data.usage?.estimatedCostUsd) || 0,
    },
    rerankerProvider:
      typeof data.rerankerProvider === 'string' ? data.rerankerProvider : 'Cross-Encoder',
    rerankerNotice: typeof data.rerankerNotice === 'string' ? data.rerankerNotice : null,
    llmModel: typeof data.llmModel === 'string' ? data.llmModel : 'Gemini',
    embeddingModel: typeof data.embeddingModel === 'string' ? data.embeddingModel : 'gemini-embedding-2',
  };
}

export async function fetchQueryHistory(token: string): Promise<QueryLogItem[]> {
  const res = await safeFetch('/api/history', {
    headers: { Authorization: `Bearer ${token}` },
  });
  const data = await parseJsonResponse<{ history?: QueryLogItem[] }>(res);
  return Array.isArray(data?.history) ? data.history : [];
}

export async function executeGoldEval(token: string): Promise<GoldEvalSummary> {
  const res = await safeFetch('/api/eval/run', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
  });
  const data = await parseJsonResponse<Partial<GoldEvalSummary>>(res);
  return {
    totalCases: Number(data.totalCases) || 0,
    passedCases: Number(data.passedCases) || 0,
    passRate: Number(data.passRate) || 0,
    retrievalRecall: Number(data.retrievalRecall) || 0,
    citationPrecision: Number(data.citationPrecision) || 0,
    noAnswerAccuracy: Number(data.noAnswerAccuracy) || 0,
    avgLatencyMs: Number(data.avgLatencyMs) || 0,
    totalCostUsd: Number(data.totalCostUsd) || 0,
    results: Array.isArray(data.results) ? data.results : [],
  };
}
