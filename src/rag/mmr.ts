import type { ChunkMetadata, RetrievedChunk } from '../shared/types.ts';

export interface VectorCandidate extends ChunkMetadata {
  embedding: number[];
  vectorScore: number;
  vectorRank: number;
  lexicalScore?: number;
  rrfScore?: number;
  hybridScore?: number;
}

export function cosineSimilarity(a: number[], b: number[]): number {
  if (!Array.isArray(a) || !Array.isArray(b)) return 0;
  const len = Math.min(a.length, b.length);
  if (len === 0) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < len; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  if (!Number.isFinite(denom) || denom === 0) return 0;
  return dot / denom;
}

/**
 * Maximal Marginal Relevance (MMR) selection over hybrid (Dense + Lexical RRF) candidates.
 * Balances query relevance against inter-chunk cosine redundancy:
 *   MMR(d) = lambda * Rel(d, q) - (1 - lambda) * max_{s in Selected} Sim(d, s)
 */
export function selectWithMMR(
  candidates: VectorCandidate[],
  topK: number,
  lambda = 0.72
): RetrievedChunk[] {
  if (candidates.length === 0) return [];
  const clampedLambda = Math.min(1, Math.max(0.1, lambda));
  const limit = Math.min(topK, candidates.length);

  const remaining = [...candidates];
  const selected: Array<{ candidate: VectorCandidate; mmrScore: number; maxRedundancy: number }> = [];

  while (selected.length < limit && remaining.length > 0) {
    let bestIdx = 0;
    let bestMmr = -Infinity;
    let bestRedundancy = 0;

    for (let i = 0; i < remaining.length; i++) {
      const item = remaining[i];
      const baseRelevance =
        typeof item.hybridScore === 'number' && Number.isFinite(item.hybridScore)
          ? item.hybridScore
          : item.vectorScore;
      let maxSimToSelected = 0;

      for (const chosen of selected) {
        const sim = cosineSimilarity(item.embedding, chosen.candidate.embedding);
        if (sim > maxSimToSelected) {
          maxSimToSelected = sim;
        }
      }

      const mmrScore =
        selected.length === 0
          ? baseRelevance
          : clampedLambda * baseRelevance - (1 - clampedLambda) * maxSimToSelected;

      if (mmrScore > bestMmr) {
        bestMmr = mmrScore;
        bestIdx = i;
        bestRedundancy = maxSimToSelected;
      }
    }

    const [winner] = remaining.splice(bestIdx, 1);
    selected.push({
      candidate: winner,
      mmrScore: Number(bestMmr.toFixed(4)),
      maxRedundancy: Number(bestRedundancy.toFixed(4)),
    });
  }

  return selected.map((entry, idx) => {
    const { embedding: _embedding, hybridScore: _hybridScore, ...meta } = entry.candidate;
    return {
      ...meta,
      vectorScore: Number(entry.candidate.vectorScore.toFixed(4)),
      lexicalScore:
        typeof entry.candidate.lexicalScore === 'number'
          ? Number(entry.candidate.lexicalScore.toFixed(4))
          : undefined,
      rrfScore:
        typeof entry.candidate.rrfScore === 'number'
          ? Number(entry.candidate.rrfScore.toFixed(4))
          : undefined,
      mmrScore: entry.mmrScore,
      mmrRank: idx + 1,
      maxRedundancy: entry.maxRedundancy,
    };
  });
}
