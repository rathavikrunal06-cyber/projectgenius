export interface ChunkMetadata {
  id: number;
  documentId: number;
  source: string;
  title: string;
  section: string;
  position: number;
  totalChunks: number;
  startChar: number;
  endChar: number;
  tokenCount: number;
  content: string;
}

export interface ChunkMetricPoint {
  id: number;
  documentId: number;
  position: number;
  section: string;
  tokenCount: number;
}

export interface DocumentSummary {
  id: number;
  docKey: string;
  title: string;
  source: string;
  charCount: number;
  tokenCount: number;
  chunkCount: number;
  chunkSize: number;
  chunkOverlap: number;
  createdAt: string;
  updatedAt: string;
}

export interface RetrievedChunk extends ChunkMetadata {
  vectorScore: number;
  vectorRank: number;
  lexicalScore?: number;
  rrfScore?: number;
  mmrScore: number;
  mmrRank: number;
  maxRedundancy: number;
}

export interface RerankedChunk extends RetrievedChunk {
  rerankScore: number;
  rerankRank: number;
  rankDelta: number;
  kept: boolean;
  rationale: string;
  citationIndex: number | null;
}

export interface PipelineTiming {
  embedMs: number;
  retrieveMs: number;
  rerankMs: number;
  generateMs: number;
  totalMs: number;
}

export interface PipelineUsage {
  embedTokens: number;
  rerankPromptTokens: number;
  rerankCompletionTokens: number;
  answerPromptTokens: number;
  answerCompletionTokens: number;
  totalPromptTokens: number;
  totalCompletionTokens: number;
  estimatedCostUsd: number;
}

export type RerankerMode = 'auto' | 'cohere' | 'gemini';

export interface QueryResponsePayload {
  query: string;
  answer: string;
  answerable: boolean;
  groundingNote: string;
  citedIndices: number[];
  retrievedChunks: RetrievedChunk[];
  rerankedChunks: RerankedChunk[];
  citedSources: RerankedChunk[];
  timing: PipelineTiming;
  usage: PipelineUsage;
  rerankerProvider: string;
  rerankerNotice?: string | null;
  llmModel: string;
  embeddingModel: string;
}

export interface QueryLogItem {
  id: number;
  query: string;
  answer: string;
  answerable: boolean;
  retrievedCount: number;
  rerankedCount: number;
  citationCount: number;
  totalMs: number;
  promptTokens: number;
  completionTokens: number;
  estimatedCostUsd: number;
  rerankerProvider: string;
  createdAt: string;
}

export interface GoldEvalCase {
  id: string;
  question: string;
  expectedAnswerable: boolean;
  expectedSourceTitle: string | null;
  expectedSourceTitles?: string[];
  expectedKeywords: string[];
  referenceAnswer: string;
  category: string;
}

export interface GoldEvalResult {
  caseId: string;
  question: string;
  category: string;
  expectedAnswerable: boolean;
  actualAnswerable: boolean;
  retrievalHit: boolean;
  keywordCoverage: number;
  hasCitations: boolean;
  passed: boolean;
  answer: string;
  topRerankScore: number;
  totalMs: number;
  estimatedCostUsd: number;
}

export interface GoldEvalSummary {
  totalCases: number;
  passedCases: number;
  passRate: number;
  retrievalRecall: number;
  citationPrecision: number;
  noAnswerAccuracy: number;
  avgKeywordCoverage?: number;
  avgLatencyMs: number;
  totalCostUsd: number;
  results: GoldEvalResult[];
}

export interface PipelineConfigSpec {
  vectorDb: {
    provider: string;
    table: string;
    indexName: string;
    indexType: string;
    distanceMetric: string;
    dimensions: number;
    upsertStrategy: string;
  };
  embedding: {
    model: string;
    dimensions: number;
    normalization: string;
  };
  chunking: {
    defaultChunkSize: number;
    recommendedRange: string;
    defaultOverlapPct: number;
    strategy: string;
    storedMetadata: string[];
  };
  retriever: {
    algorithm: string;
    defaultFetchK: number;
    defaultTopK: number;
    defaultLambda: number;
  };
  reranker: {
    activeProvider: string;
    optionalExternalProvider: string;
    cohereConfigured: boolean;
    defaultTopN: number;
    minScoreThreshold: number;
  };
  llm: {
    provider: string;
    model: string;
    citationStyle: string;
    noAnswerPolicy: string;
  };
  goldEvalCases: GoldEvalCase[];
}
