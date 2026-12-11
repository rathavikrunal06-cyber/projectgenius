import { ThinkingLevel, Type } from '@google/genai';
import { generateContentResilient, LLM_MODEL } from '../lib/gemini.ts';
import type { RerankedChunk, RerankerMode, RetrievedChunk } from '../shared/types.ts';

// Reference Cohere rerank-v3.5 list pricing (~$2.00 per 1,000 searches)
const COHERE_COST_PER_SEARCH_USD = 0.002;

export interface RerankOptions {
  topN: number;
  minScore?: number;
  mode?: RerankerMode;
}

export interface RerankResult {
  chunks: RerankedChunk[];
  provider: string;
  promptTokens: number;
  completionTokens: number;
  extraCostUsd: number;
  notice?: string | null;
}

export function isCohereConfigured(): boolean {
  return Boolean(process.env.COHERE_API_KEY?.trim());
}

async function rerankWithCohere(
  query: string,
  candidates: RetrievedChunk[],
  topN: number,
  minScore: number
): Promise<RerankResult> {
  const apiKey = process.env.COHERE_API_KEY?.trim();
  if (!apiKey) {
    throw new Error(
      'COHERE_API_KEY is not configured. Add your Cohere API key in the server environment variables or switch Reranker Mode to Gemini Cross-Encoder.'
    );
  }

  const response = await fetch('https://api.cohere.com/v2/rerank', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
      'X-Client-Name': 'veritas-rag-workbench',
    },
    signal: AbortSignal.timeout(12_000),
    body: JSON.stringify({
      model: 'rerank-v3.5',
      query,
      documents: candidates.map(
        (c) =>
          `Title: ${c?.title || 'Untitled'}\nSection: ${c?.section || 'General'}\n\n${c?.content || ''}`
      ),
      top_n: candidates.length,
      max_tokens_per_doc: 4096,
    }),
  });

  if (!response.ok) {
    if (response.status === 401 || response.status === 403) {
      throw new Error(
        'Cohere rejected COHERE_API_KEY (HTTP 401). Verify your key in the server environment variables.'
      );
    }
    if (response.status === 429) {
      throw new Error(
        'Cohere API trial rate limit reached (HTTP 429). Wait a moment or switch to Gemini Cross-Encoder.'
      );
    }
    throw new Error(`Cohere Rerank failed with HTTP ${response.status}.`);
  }

  const payload = (await response.json().catch(() => ({}))) as {
    results?: Array<{ index?: number; relevance_score?: number }>;
    meta?: {
      billed_units?: {
        input_tokens?: number;
        search_units?: number;
      };
    };
  };

  const scoreByIdx = new Map<number, number>();
  for (const item of Array.isArray(payload.results) ? payload.results : []) {
    if (typeof item?.index === 'number') {
      const score = Number(item.relevance_score);
      scoreByIdx.set(item.index, Number((Number.isFinite(score) ? score : 0).toFixed(4)));
    }
  }

  const scored = candidates
    .map((chunk, idx) => ({
      chunk,
      rerankScore: scoreByIdx.get(idx) ?? 0,
      rationale: 'Calibrated relevance score computed by Cohere rerank-v3.5 cross-encoder.',
    }))
    .sort((a, b) => b.rerankScore - a.rerankScore);

  let citationCounter = 0;
  const reranked: RerankedChunk[] = scored.map((item, idx) => {
    const rerankRank = idx + 1;
    const kept = rerankRank <= topN && item.rerankScore >= minScore;
    if (kept) citationCounter += 1;
    return {
      ...item.chunk,
      rerankScore: item.rerankScore,
      rerankRank,
      rankDelta: item.chunk.mmrRank - rerankRank,
      kept,
      rationale: item.rationale,
      citationIndex: kept ? citationCounter : null,
    };
  });

  const searchUnits = payload.meta?.billed_units?.search_units ?? 1;
  const billedTokens = payload.meta?.billed_units?.input_tokens ?? 0;

  return {
    chunks: reranked,
    provider: 'Cohere rerank-v3.5',
    promptTokens: billedTokens,
    completionTokens: 0,
    extraCostUsd: Number((searchUnits * COHERE_COST_PER_SEARCH_USD).toFixed(6)),
    notice: null,
  };
}

/**
 * Cross-encoder semantic reranker supporting Cohere rerank-v3.5 (when COHERE_API_KEY is configured)
 * and the built-in Gemini Cross-Encoder with per-query mode selection and safe fallback.
 */
export async function rerankChunks(
  query: string,
  candidates: RetrievedChunk[],
  options: RerankOptions
): Promise<RerankResult> {
  const mode: RerankerMode = options.mode ?? 'auto';
  const cohereReady = isCohereConfigured();

  if (candidates.length === 0) {
    return {
      chunks: [],
      provider:
        mode === 'cohere' || (mode === 'auto' && cohereReady)
          ? 'Cohere rerank-v3.5'
          : `Gemini Cross-Encoder (${LLM_MODEL})`,
      promptTokens: 0,
      completionTokens: 0,
      extraCostUsd: 0,
      notice: null,
    };
  }

  const minScore = options.minScore ?? 0.32;
  const topN = Math.max(1, Math.min(options.topN, candidates.length));

  if (mode === 'cohere') {
    return await rerankWithCohere(query, candidates, topN, minScore);
  }

  let fallbackNotice: string | null = null;

  if (mode === 'auto' && cohereReady) {
    try {
      return await rerankWithCohere(query, candidates, topN, minScore);
    } catch (error: unknown) {
      const reason = error instanceof Error ? error.message : 'Cohere request failed.';
      console.warn('Cohere rerank unavailable in Auto mode, falling back to Gemini Cross-Encoder:', reason);
      fallbackNotice = `Cohere rerank-v3.5 was unavailable (${reason}) — automatically fell back to Gemini Cross-Encoder.`;
    }
  }

  const candidateBlock = candidates
    .map(
      (c, idx) =>
        `Candidate ${idx} | Title: ${c?.title || 'Untitled'} | Section: ${c?.section || 'General'} | VectorSim: ${c?.vectorScore ?? 0}${typeof c?.lexicalScore === 'number' ? ` | Lexical: ${c.lexicalScore}` : ''}\n${(c?.content || '').slice(0, 4500)}`
    )
    .join('\n\n---\n\n');

  const { response, modelUsed } = await generateContentResilient({
    model: LLM_MODEL,
    contents: `Query:\n${query}\n\nCandidate Passages:\n${candidateBlock}`,
    config: {
      systemInstruction: [
        'You are a precision semantic cross-encoder reranker for a high-accuracy Retrieval-Augmented Generation system.',
        'Evaluate EVERY candidate passage strictly on whether it contains direct, verifiable evidence that answers the user query (or a distinct sub-part of a multi-part query).',
        'Use this calibrated relevanceScore scale from 0.00 to 1.00:',
        '- 0.90 to 1.00: Directly answers the question with explicit, verifiable facts, numbers, or policies.',
        '- 0.65 to 0.89: Directly answers at least one core sub-question or component of a compound/cross-document query.',
        '- 0.35 to 0.64: Contains directly relevant supporting facts needed alongside another passage.',
        '- 0.00 to 0.25: Off-topic, merely shares entity/product names or generic vocabulary without answering what was asked, or the query asks about a metric/feature/year/event absent from the passage.',
        'Be rigorous against false positives: sharing a company or system name alone is NOT evidence. Provide a concise one-sentence rationale per candidate.',
      ].join('\n'),
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          scores: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                candidateIndex: { type: Type.INTEGER },
                relevanceScore: { type: Type.NUMBER },
                rationale: { type: Type.STRING },
              },
              required: ['candidateIndex', 'relevanceScore', 'rationale'],
            },
          },
        },
        required: ['scores'],
      },
    },
  });

  let parsedScores: Array<{
    candidateIndex: number;
    relevanceScore: number;
    rationale: string;
  }> = [];

  try {
    const raw = (response.text ?? '{}').trim();
    const cleaned = raw.replace(/^```json\s*/i, '').replace(/```\s*$/i, '').trim();
    const parsed = JSON.parse(cleaned || '{}') as {
      scores?: Array<{
        candidateIndex: number;
        relevanceScore: number;
        rationale: string;
      }>;
    };
    parsedScores = Array.isArray(parsed.scores) ? parsed.scores : [];
  } catch (error) {
    console.warn('Reranker JSON parse failed; falling back to vector similarity order:', error);
    fallbackNotice =
      fallbackNotice ??
      'Cross-encoder returned an unexpected format — automatically fell back to pgvector cosine ranking.';
    parsedScores = candidates.map((c, idx) => ({
      candidateIndex: idx,
      relevanceScore: Math.max(0, Math.min(1, Number(c.vectorScore) || 0)),
      rationale: 'Ranked using pgvector cosine similarity fallback.',
    }));
  }

  const scoreMap = new Map<number, { score: number; rationale: string }>();
  for (const row of parsedScores) {
    if (typeof row?.candidateIndex !== 'number') continue;
    const clamped = Math.max(0, Math.min(1, Number(row.relevanceScore) || 0));
    scoreMap.set(row.candidateIndex, {
      score: Number(clamped.toFixed(4)),
      rationale: row.rationale?.trim() || 'Evaluated against query intent.',
    });
  }

  const combined = candidates
    .map((chunk, idx) => {
      const entry = scoreMap.get(idx);
      return {
        chunk,
        rerankScore: entry ? entry.score : 0,
        rationale: entry ? entry.rationale : 'Not scored above baseline relevance.',
      };
    })
    .sort((a, b) => {
      if (b.rerankScore !== a.rerankScore) {
        return b.rerankScore - a.rerankScore;
      }
      return b.chunk.vectorScore - a.chunk.vectorScore;
    });

  let citationCounter = 0;
  const reranked: RerankedChunk[] = combined.map((item, idx) => {
    const rerankRank = idx + 1;
    const kept = rerankRank <= topN && item.rerankScore >= minScore;
    if (kept) citationCounter += 1;
    return {
      ...item.chunk,
      rerankScore: item.rerankScore,
      rerankRank,
      rankDelta: item.chunk.mmrRank - rerankRank,
      kept,
      rationale: item.rationale,
      citationIndex: kept ? citationCounter : null,
    };
  });

  return {
    chunks: reranked,
    provider: `Gemini Cross-Encoder (${modelUsed})`,
    promptTokens: response.usageMetadata?.promptTokenCount ?? 0,
    completionTokens: response.usageMetadata?.candidatesTokenCount ?? 0,
    extraCostUsd: 0,
    notice: fallbackNotice,
  };
}
