import {
  GenerateContentParameters,
  GenerateContentResponse,
  GoogleGenAI,
  ThinkingLevel,
} from '@google/genai';
import { extractText } from 'unpdf';
import { EMBEDDING_DIMENSIONS } from '../db/schema.ts';

export const EMBEDDING_MODEL = 'gemini-embedding-2';
export const LLM_MODEL = 'gemini-4-hydrogen';
export const LLM_FALLBACK_MODEL = 'gemini-3.1-flash-lite';

// Transparent rough pricing assumptions (USD per 1M tokens) for client-visible cost estimates
export const PRICING_PER_1M_TOKENS = {
  embeddingInput: 0.15,
  llmInput: 0.30,
  llmOutput: 2.50,
};

let cachedClient: GoogleGenAI | null = null;

export function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error(
      'GEMINI_API_KEY is not configured on the server. Add it to the server environment variables.'
    );
  }
  if (!cachedClient) {
    cachedClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return cachedClient;
}

export function normalizeVector(vec: number[]): number[] {
  let norm = 0;
  for (let i = 0; i < vec.length; i++) {
    norm += vec[i] * vec[i];
  }
  const magnitude = Math.sqrt(norm);
  if (magnitude === 0) return vec;
  return vec.map((v) => v / magnitude);
}

export function isTransientGeminiError(error: unknown): boolean {
  const raw = error instanceof Error ? error.message : String(error);
  const lower = raw.toLowerCase();
  const status = (error as { status?: number; code?: number })?.status ??
    (error as { code?: number })?.code;

  return (
    status === 429 ||
    status === 500 ||
    status === 502 ||
    status === 503 ||
    status === 504 ||
    lower.includes('429') ||
    lower.includes('503') ||
    lower.includes('502') ||
    lower.includes('504') ||
    lower.includes('unavailable') ||
    lower.includes('high demand') ||
    lower.includes('overloaded') ||
    lower.includes('resource_exhausted') ||
    lower.includes('econnreset') ||
    lower.includes('etimedout')
  );
}

export function isQuotaExhaustedError(error: unknown): boolean {
  const raw = error instanceof Error ? error.message : String(error);
  const lower = raw.toLowerCase();
  return (
    lower.includes('perday') ||
    lower.includes('per day') ||
    lower.includes('exceeded your current quota')
  );
}

async function withBackoff<T>(
  fn: () => Promise<T>,
  maxAttempts = 3,
  baseDelayMs = 700
): Promise<T> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (error: unknown) {
      lastError = error;
      if (isQuotaExhaustedError(error) || !isTransientGeminiError(error) || attempt === maxAttempts) {
        throw error;
      }
      const delay =
        baseDelayMs * Math.pow(2, attempt - 1) + Math.floor(Math.random() * 350);
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }
  throw lastError;
}

export type EmbeddingTaskType = 'RETRIEVAL_DOCUMENT' | 'RETRIEVAL_QUERY';

// Cooldown circuit breaker when primary model experiences transient 503/429 demand spikes or daily quota limits
const PRIMARY_COOLDOWN_MS = 90_000;
const PRIMARY_QUOTA_COOLDOWN_MS = 15 * 60_000;
let primaryCooldownUntil = 0;
let primaryQuotaExhaustedUntil = 0;

/**
 * Calls Gemini generateContent with exponential backoff retries on transient 503/429 spikes,
 * instant failover on daily quota exhaustion, and automatic failover to gemini-3.1-flash-lite
 * so latency and accuracy stay consistently high.
 */
export async function generateContentResilient(
  params: Omit<GenerateContentParameters, 'model'> & { model?: string }
): Promise<{ response: GenerateContentResponse; modelUsed: string }> {
  const ai = getGeminiClient();
  const primaryModel = params.model ?? LLM_MODEL;
  const now = Date.now();

  let candidateModels: string[];
  if (primaryModel === LLM_FALLBACK_MODEL) {
    candidateModels = [primaryModel];
  } else if (primaryModel === LLM_MODEL && now < primaryQuotaExhaustedUntil) {
    // Primary model hit daily quota — route directly to fallback with full retry resilience
    candidateModels = [LLM_FALLBACK_MODEL];
  } else if (primaryModel === LLM_MODEL && now < primaryCooldownUntil) {
    candidateModels = [LLM_FALLBACK_MODEL, primaryModel];
  } else {
    candidateModels = [primaryModel, LLM_FALLBACK_MODEL];
  }

  let lastError: unknown;

  for (let idx = 0; idx < candidateModels.length; idx++) {
    const modelName = candidateModels[idx];
    const isLastCandidate = idx === candidateModels.length - 1;
    const attempts = isLastCandidate ? 5 : 2;

    // gemini-3.1-flash-lite runs ~5x faster and more reliably with ThinkingLevel.MINIMAL,
    // whereas Gemini 4 models require LOW/MEDIUM/HIGH (MINIMAL returns 400 on Gemini 4).
    const adaptedConfig = params.config
      ? {
          ...params.config,
          ...(modelName === LLM_FALLBACK_MODEL &&
          params.config.thinkingConfig?.thinkingLevel === ThinkingLevel.LOW
            ? {
                thinkingConfig: {
                  ...params.config.thinkingConfig,
                  thinkingLevel: ThinkingLevel.MINIMAL,
                },
              }
            : {}),
        }
      : undefined;

    try {
      const response = await withBackoff(
        () =>
          ai.models.generateContent({
            ...params,
            ...(adaptedConfig ? { config: adaptedConfig } : {}),
            model: modelName,
          }),
        attempts,
        isLastCandidate ? 900 : 450
      );
      if (modelName === LLM_MODEL) {
        primaryCooldownUntil = 0;
        primaryQuotaExhaustedUntil = 0;
      }
      return { response, modelUsed: modelName };
    } catch (error: unknown) {
      lastError = error;
      if (!isTransientGeminiError(error) || isLastCandidate) {
        throw error;
      }
      if (modelName === LLM_MODEL) {
        if (isQuotaExhaustedError(error)) {
          primaryQuotaExhaustedUntil = Date.now() + PRIMARY_QUOTA_COOLDOWN_MS;
        } else {
          primaryCooldownUntil = Date.now() + PRIMARY_COOLDOWN_MS;
        }
      }
      console.warn(
        `[Gemini] ${modelName} temporarily unavailable (503/429); failing over to ${candidateModels[idx + 1]}.`
      );
    }
  }

  throw lastError;
}

export async function embedTexts(
  texts: string[],
  taskType?: EmbeddingTaskType
): Promise<{ embeddings: number[][]; estimatedTokens: number }> {
  if (texts.length === 0) {
    return { embeddings: [], estimatedTokens: 0 };
  }
  const ai = getGeminiClient();
  const batchSize = 16;
  const allEmbeddings: number[][] = [];
  let estimatedTokens = 0;

  for (let i = 0; i < texts.length; i += batchSize) {
    const batch = texts.slice(i, i + batchSize);
    for (const item of batch) {
      estimatedTokens += Math.max(1, Math.ceil(item.length / 4));
    }

    const result = await withBackoff(
      () =>
        ai.models.embedContent({
          model: EMBEDDING_MODEL,
          contents: batch.map((text) => ({ parts: [{ text }] })),
          config: {
            outputDimensionality: EMBEDDING_DIMENSIONS,
            ...(taskType ? { taskType } : {}),
          },
        }),
      4,
      700
    );

    const vectors = result.embeddings ?? [];
    if (vectors.length !== batch.length) {
      throw new Error(
        `Embedding count mismatch: expected ${batch.length}, received ${vectors.length}.`
      );
    }

    for (const item of vectors) {
      if (!item.values || item.values.length !== EMBEDDING_DIMENSIONS) {
        throw new Error(
          `Unexpected embedding dimensionality: received ${item.values?.length ?? 0}, expected ${EMBEDDING_DIMENSIONS}.`
        );
      }
      allEmbeddings.push(normalizeVector(item.values));
    }
  }

  return { embeddings: allEmbeddings, estimatedTokens };
}

export async function extractPdfWithMetadata(
  base64Data: string,
  filename: string
): Promise<{ text: string; method: 'local-pdf' | 'gemini-ocr' }> {
  // Stage 1: Fast local PDF text extraction (zero LLM latency and immune to model demand spikes)
  try {
    const buffer = Buffer.from(base64Data, 'base64');
    if (buffer.length > 0) {
      const { text } = await extractText(new Uint8Array(buffer), { mergePages: true });
      const cleanedLocal = (typeof text === 'string' ? text : '')
        .replace(/\r\n/g, '\n')
        .replace(/[ \t]+\n/g, '\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
      if (cleanedLocal.length >= 20) {
        return { text: cleanedLocal, method: 'local-pdf' };
      }
    }
  } catch (localErr) {
    console.warn(`[PDF] Local extraction skipped for "${filename}", falling back to Gemini OCR:`, localErr);
  }

  // Stage 2: Multimodal OCR fallback for scanned / image-only PDFs
  const { response } = await generateContentResilient({
    model: LLM_MODEL,
    contents: {
      parts: [
        {
          inlineData: {
            mimeType: 'application/pdf',
            data: base64Data,
          },
        },
        {
          text: `Extract all readable text from "${filename}" in clean Markdown format, preserving section headings (#, ##, ###), tables, bullet lists, and exact numbers. Output only the extracted document text with no extra commentary.`,
        },
      ],
    },
  });

  const extracted = (response.text ?? '').trim();
  if (!extracted) {
    throw new Error('No readable text could be extracted from the uploaded PDF.');
  }
  return { text: extracted, method: 'gemini-ocr' };
}

export async function extractTextFromPdfBase64(
  base64Data: string,
  filename: string
): Promise<string> {
  const result = await extractPdfWithMetadata(base64Data, filename);
  return result.text;
}

export function estimateUsdCost(params: {
  embedTokens: number;
  promptTokens: number;
  completionTokens: number;
}): number {
  const embedCost = (params.embedTokens / 1_000_000) * PRICING_PER_1M_TOKENS.embeddingInput;
  const promptCost = (params.promptTokens / 1_000_000) * PRICING_PER_1M_TOKENS.llmInput;
  const completionCost =
    (params.completionTokens / 1_000_000) * PRICING_PER_1M_TOKENS.llmOutput;
  return Number((embedCost + promptCost + completionCost).toFixed(6));
}
