import crypto from 'crypto';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { ragChunks, ragDocuments, ragQueryLogs } from '../db/schema.ts';
import type { ChunkDraft } from './chunker.ts';
import type { VectorCandidate } from './mmr.ts';
import type {
  ChunkMetadata,
  ChunkMetricPoint,
  DocumentSummary,
  QueryLogItem,
  RerankedChunk,
} from '../shared/types.ts';

export function computeDocKey(source: string, title: string): string {
  return crypto
    .createHash('sha256')
    .update(`${source.trim().toLowerCase()}::${title.trim().toLowerCase()}`)
    .digest('hex')
    .slice(0, 32);
}

export function computeContentHash(content: string): string {
  return crypto.createHash('sha256').update(content).digest('hex').slice(0, 32);
}

export async function upsertDocumentWithChunks(params: {
  userId: number;
  title: string;
  source: string;
  rawContent: string;
  chunkSize: number;
  chunkOverlap: number;
  chunks: ChunkDraft[];
  embeddings: number[][];
}): Promise<DocumentSummary> {
  const { userId, title, source, rawContent, chunkSize, chunkOverlap, chunks, embeddings } =
    params;

  const docKey = computeDocKey(source, title);
  const contentHash = computeContentHash(rawContent);
  const totalTokens = chunks.reduce((sum, c) => sum + c.tokenCount, 0);

  try {
    const savedDoc = await db.transaction(async (tx) => {
      const [doc] = await tx
        .insert(ragDocuments)
        .values({
          userId,
          docKey,
          title,
          source,
          contentHash,
          charCount: rawContent.length,
          tokenCount: totalTokens,
          chunkCount: chunks.length,
          chunkSize,
          chunkOverlap,
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: [ragDocuments.userId, ragDocuments.docKey],
          set: {
            title,
            source,
            contentHash,
            charCount: rawContent.length,
            tokenCount: totalTokens,
            chunkCount: chunks.length,
            chunkSize,
            chunkOverlap,
            updatedAt: new Date(),
          },
        })
        .returning();

      if (!doc) {
        throw new Error('Document record could not be created.');
      }

      // Atomic replacement of existing chunks for this document key prevents stale overlap ghosts
      await tx
        .delete(ragChunks)
        .where(and(eq(ragChunks.userId, userId), eq(ragChunks.documentId, doc.id)));

      if (chunks.length > 0) {
        await tx.insert(ragChunks).values(
          chunks.map((chunk, idx) => {
            const vector = embeddings[idx];
            if (!Array.isArray(vector) || vector.length === 0) {
              throw new Error(`Missing embedding vector for chunk #${idx + 1}.`);
            }
            return {
              userId,
              documentId: doc.id,
              chunkKey: `${docKey}#${chunk.position}`,
              source,
              title,
              section: chunk.section || 'General',
              position: chunk.position,
              totalChunks: chunk.totalChunks,
              startChar: chunk.startChar,
              endChar: chunk.endChar,
              tokenCount: chunk.tokenCount,
              content: chunk.content,
              embedding: vector,
            };
          })
        );
      }

      return doc;
    });

    return {
      id: savedDoc.id,
      docKey: savedDoc.docKey,
      title: savedDoc.title,
      source: savedDoc.source,
      charCount: savedDoc.charCount,
      tokenCount: savedDoc.tokenCount,
      chunkCount: savedDoc.chunkCount,
      chunkSize: savedDoc.chunkSize,
      chunkOverlap: savedDoc.chunkOverlap,
      createdAt: savedDoc.createdAt ? savedDoc.createdAt.toISOString() : new Date().toISOString(),
      updatedAt: savedDoc.updatedAt ? savedDoc.updatedAt.toISOString() : new Date().toISOString(),
    };
  } catch (error) {
    console.error('Database document upsert failed:', error);
    throw new Error('Failed to store document embeddings in vector database.', { cause: error });
  }
}

export async function listUserDocuments(userId: number): Promise<DocumentSummary[]> {
  try {
    const rows = await db
      .select()
      .from(ragDocuments)
      .where(eq(ragDocuments.userId, userId))
      .orderBy(desc(ragDocuments.updatedAt));

    return rows.map((row) => ({
      id: row.id,
      docKey: row.docKey,
      title: row.title,
      source: row.source,
      charCount: row.charCount,
      tokenCount: row.tokenCount,
      chunkCount: row.chunkCount,
      chunkSize: row.chunkSize,
      chunkOverlap: row.chunkOverlap,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    }));
  } catch (error) {
    console.error('Database listUserDocuments failed:', error);
    throw new Error('Failed to load indexed documents.', { cause: error });
  }
}

export async function getDocumentChunks(
  userId: number,
  documentId: number
): Promise<ChunkMetadata[]> {
  try {
    const rows = await db
      .select({
        id: ragChunks.id,
        documentId: ragChunks.documentId,
        source: ragChunks.source,
        title: ragChunks.title,
        section: ragChunks.section,
        position: ragChunks.position,
        totalChunks: ragChunks.totalChunks,
        startChar: ragChunks.startChar,
        endChar: ragChunks.endChar,
        tokenCount: ragChunks.tokenCount,
        content: ragChunks.content,
      })
      .from(ragChunks)
      .where(and(eq(ragChunks.userId, userId), eq(ragChunks.documentId, documentId)))
      .orderBy(ragChunks.position);

    return rows;
  } catch (error) {
    console.error('Database getDocumentChunks failed:', error);
    throw new Error('Failed to inspect document chunks.', { cause: error });
  }
}

export async function listUserChunkMetrics(userId: number): Promise<ChunkMetricPoint[]> {
  try {
    const rows = await db
      .select({
        id: ragChunks.id,
        documentId: ragChunks.documentId,
        position: ragChunks.position,
        section: ragChunks.section,
        tokenCount: ragChunks.tokenCount,
      })
      .from(ragChunks)
      .where(eq(ragChunks.userId, userId))
      .orderBy(ragChunks.documentId, ragChunks.position);

    return rows;
  } catch (error) {
    console.error('Database listUserChunkMetrics failed:', error);
    throw new Error('Failed to load chunk distribution metrics.', { cause: error });
  }
}

export async function deleteUserDocument(userId: number, documentId: number): Promise<boolean> {
  try {
    const deleted = await db
      .delete(ragDocuments)
      .where(and(eq(ragDocuments.userId, userId), eq(ragDocuments.id, documentId)))
      .returning({ id: ragDocuments.id });
    return deleted.length > 0;
  } catch (error) {
    console.error('Database deleteUserDocument failed:', error);
    throw new Error('Failed to remove document from vector index.', { cause: error });
  }
}

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'are', 'but', 'not', 'you', 'all', 'can', 'had', 'her', 'was',
  'one', 'our', 'out', 'has', 'have', 'been', 'were', 'they', 'this', 'that', 'with',
  'from', 'what', 'when', 'where', 'which', 'while', 'does', 'into', 'than', 'then',
  'them', 'these', 'those', 'their', 'about', 'would', 'could', 'should', 'there',
  'how', 'why', 'who', 'whom', 'versus', 'compare', 'between', 'across', 'under',
  'over', 'each', 'both', 'after', 'before', 'during', 'using', 'used', 'does',
]);

function extractSalientQueryTerms(query: string): string[] {
  const rawTokens = query
    .toLowerCase()
    .match(/[a-z0-9][a-z0-9._/$%-]{1,}/g) ?? [];

  const unique = new Set<string>();
  for (const tok of rawTokens) {
    const cleaned = tok.replace(/[.,;:!?()[\]"']+$/g, '');
    if (cleaned.length < 2) continue;
    if (STOP_WORDS.has(cleaned)) continue;
    unique.add(cleaned);
  }
  return Array.from(unique);
}

function computeExactTermMatchScore(queryTerms: string[], candidateText: string): number {
  if (queryTerms.length === 0 || !candidateText) return 0;
  const haystack = candidateText.toLowerCase();
  let matchedWeight = 0;
  let totalWeight = 0;

  for (const term of queryTerms) {
    // Technical identifiers, numbers, dotted/hyphenated tokens carry higher discriminative weight
    const isTechnical = /[\d._/$%-]/.test(term) || term.length >= 8;
    const weight = isTechnical ? 1.8 : 1.0;
    totalWeight += weight;
    if (haystack.includes(term)) {
      matchedWeight += weight;
    }
  }

  return totalWeight > 0 ? matchedWeight / totalWeight : 0;
}

export async function vectorSearchChunks(
  userId: number,
  queryEmbedding: number[],
  fetchK: number
): Promise<VectorCandidate[]> {
  try {
    const vectorLiteral = `[${queryEmbedding.map((n) => Number(n).toFixed(7)).join(',')}]`;
    const similarityExpr = sql<number>`1 - (${ragChunks.embedding} <=> ${vectorLiteral}::vector)`;

    const rows = await db
      .select({
        id: ragChunks.id,
        documentId: ragChunks.documentId,
        source: ragChunks.source,
        title: ragChunks.title,
        section: ragChunks.section,
        position: ragChunks.position,
        totalChunks: ragChunks.totalChunks,
        startChar: ragChunks.startChar,
        endChar: ragChunks.endChar,
        tokenCount: ragChunks.tokenCount,
        content: ragChunks.content,
        embedding: ragChunks.embedding,
        vectorScore: similarityExpr,
      })
      .from(ragChunks)
      .where(eq(ragChunks.userId, userId))
      .orderBy(sql`${ragChunks.embedding} <=> ${vectorLiteral}::vector`)
      .limit(Math.max(1, Math.min(40, fetchK)));

    return rows.map((row, idx) => {
      const score = Number(row.vectorScore);
      return {
        id: row.id,
        documentId: row.documentId,
        source: row.source || 'Unknown',
        title: row.title || 'Untitled Document',
        section: row.section || 'General',
        position: row.position,
        totalChunks: row.totalChunks,
        startChar: row.startChar,
        endChar: row.endChar,
        tokenCount: row.tokenCount,
        content: row.content || '',
        embedding: Array.isArray(row.embedding) ? (row.embedding as number[]) : [],
        vectorScore: Number.isFinite(score) ? score : 0,
        vectorRank: idx + 1,
      };
    });
  } catch (error) {
    console.error('Database vectorSearchChunks failed:', error);
    throw new Error('Vector similarity search failed. Please retry.', { cause: error });
  }
}

async function lexicalSearchChunks(
  userId: number,
  rawQuery: string,
  fetchK: number
): Promise<Array<VectorCandidate & { ftsRankScore: number }>> {
  const salientTerms = extractSalientQueryTerms(rawQuery);
  if (salientTerms.length === 0) return [];

  // Build an OR-joined tsquery over salient words so multi-topic and cross-document queries match both sides
  const sanitizedWords = salientTerms
    .map((t) => t.replace(/[^a-z0-9]/g, ' ').trim())
    .flatMap((t) => t.split(/\s+/))
    .filter((w) => w.length >= 2 && !STOP_WORDS.has(w))
    .slice(0, 18);

  if (sanitizedWords.length === 0) return [];
  const orQuery = Array.from(new Set(sanitizedWords)).join(' OR ');

  try {
    const documentVector = sql`to_tsvector('english', coalesce(${ragChunks.title}, '') || ' ' || coalesce(${ragChunks.section}, '') || ' ' || coalesce(${ragChunks.content}, ''))`;
    const tsQuery = sql`websearch_to_tsquery('english', ${orQuery})`;
    const rankExpr = sql<number>`ts_rank_cd(${documentVector}, ${tsQuery})`;

    const rows = await db
      .select({
        id: ragChunks.id,
        documentId: ragChunks.documentId,
        source: ragChunks.source,
        title: ragChunks.title,
        section: ragChunks.section,
        position: ragChunks.position,
        totalChunks: ragChunks.totalChunks,
        startChar: ragChunks.startChar,
        endChar: ragChunks.endChar,
        tokenCount: ragChunks.tokenCount,
        content: ragChunks.content,
        embedding: ragChunks.embedding,
        ftsRankScore: rankExpr,
      })
      .from(ragChunks)
      .where(and(eq(ragChunks.userId, userId), sql`${documentVector} @@ ${tsQuery}`))
      .orderBy(sql`${rankExpr} DESC`)
      .limit(Math.max(1, Math.min(32, fetchK)));

    return rows.map((row, idx) => ({
      id: row.id,
      documentId: row.documentId,
      source: row.source || 'Unknown',
      title: row.title || 'Untitled Document',
      section: row.section || 'General',
      position: row.position,
      totalChunks: row.totalChunks,
      startChar: row.startChar,
      endChar: row.endChar,
      tokenCount: row.tokenCount,
      content: row.content || '',
      embedding: Array.isArray(row.embedding) ? (row.embedding as number[]) : [],
      vectorScore: 0,
      vectorRank: idx + 1,
      ftsRankScore: Number.isFinite(Number(row.ftsRankScore)) ? Number(row.ftsRankScore) : 0,
    }));
  } catch (error) {
    console.warn('Lexical FTS search skipped (falling back to dense-only):', error);
    return [];
  }
}

/**
 * High-Recall Hybrid Retrieval:
 * Combines multi-facet pgvector HNSW dense cosine search + PostgreSQL full-text lexical search
 * + exact technical identifier/numeric matching via Reciprocal Rank Fusion (RRF).
 */
export async function hybridSearchChunks(
  userId: number,
  queryEmbeddings: number[][],
  rawQuery: string,
  fetchK: number
): Promise<VectorCandidate[]> {
  if (queryEmbeddings.length === 0) return [];

  const clampedFetchK = Math.max(8, Math.min(36, fetchK));
  const [denseSets, lexicalHits] = await Promise.all([
    Promise.all(queryEmbeddings.map((emb) => vectorSearchChunks(userId, emb, clampedFetchK))),
    lexicalSearchChunks(userId, rawQuery, Math.min(24, clampedFetchK)),
  ]);

  const byId = new Map<
    number,
    {
      candidate: VectorCandidate;
      bestDenseScore: number;
      bestDenseRank: number;
      lexicalRank: number;
      ftsScore: number;
    }
  >();

  // Merge multi-facet dense searches: each chunk keeps its strongest cosine similarity and best rank
  for (const denseList of denseSets) {
    for (let idx = 0; idx < denseList.length; idx++) {
      const item = denseList[idx];
      const rank = idx + 1;
      const existing = byId.get(item.id);
      if (!existing) {
        byId.set(item.id, {
          candidate: item,
          bestDenseScore: item.vectorScore,
          bestDenseRank: rank,
          lexicalRank: 999,
          ftsScore: 0,
        });
      } else {
        if (item.vectorScore > existing.bestDenseScore) {
          existing.bestDenseScore = item.vectorScore;
          existing.candidate = { ...item, vectorScore: item.vectorScore };
        }
        if (rank < existing.bestDenseRank) {
          existing.bestDenseRank = rank;
        }
      }
    }
  }

  // Merge PostgreSQL full-text lexical search hits
  for (let idx = 0; idx < lexicalHits.length; idx++) {
    const item = lexicalHits[idx];
    const rank = idx + 1;
    const existing = byId.get(item.id);
    if (!existing) {
      // Compute cosine similarity locally against primary query embedding for lexical-only hits
      const primaryEmbedding = queryEmbeddings[0];
      let dot = 0;
      let normA = 0;
      let normB = 0;
      const len = Math.min(primaryEmbedding.length, item.embedding.length);
      for (let i = 0; i < len; i++) {
        dot += primaryEmbedding[i] * item.embedding[i];
        normA += primaryEmbedding[i] * primaryEmbedding[i];
        normB += item.embedding[i] * item.embedding[i];
      }
      const denom = Math.sqrt(normA) * Math.sqrt(normB);
      const localCosine = denom > 0 ? dot / denom : 0;

      byId.set(item.id, {
        candidate: { ...item, vectorScore: localCosine },
        bestDenseScore: localCosine,
        bestDenseRank: clampedFetchK + rank,
        lexicalRank: rank,
        ftsScore: item.ftsRankScore,
      });
    } else {
      existing.lexicalRank = Math.min(existing.lexicalRank, rank);
      existing.ftsScore = Math.max(existing.ftsScore, item.ftsRankScore);
    }
  }

  const queryTerms = extractSalientQueryTerms(rawQuery);
  const RRF_K = 40;
  const MAX_POSSIBLE_RRF = 0.65 / (RRF_K + 1) + 0.35 / (RRF_K + 1);

  const fused = Array.from(byId.values()).map((entry) => {
    const denseRrf = entry.bestDenseRank < 900 ? 0.65 / (RRF_K + entry.bestDenseRank) : 0;
    const lexRrf = entry.lexicalRank < 900 ? 0.35 / (RRF_K + entry.lexicalRank) : 0;
    const normalizedRrf = MAX_POSSIBLE_RRF > 0 ? (denseRrf + lexRrf) / MAX_POSSIBLE_RRF : 0;

    const exactTermScore = computeExactTermMatchScore(
      queryTerms,
      `${entry.candidate.title} ${entry.candidate.section} ${entry.candidate.content}`
    );

    const combinedLexical = Math.min(1, exactTermScore * 0.7 + Math.min(1, entry.ftsScore * 2.5) * 0.3);
    // Blend semantic dense score with RRF + exact technical identifier signal
    const hybridScore = Math.min(
      1,
      entry.bestDenseScore * 0.68 + normalizedRrf * 0.22 + combinedLexical * 0.10
    );

    return {
      ...entry.candidate,
      vectorScore: entry.bestDenseScore,
      lexicalScore: combinedLexical,
      rrfScore: normalizedRrf,
      hybridScore,
    };
  });

  fused.sort((a, b) => (b.hybridScore ?? b.vectorScore) - (a.hybridScore ?? a.vectorScore));

  return fused.slice(0, clampedFetchK).map((item, idx) => ({
    ...item,
    vectorRank: idx + 1,
  }));
}

export interface AdjacentContextMap {
  [chunkId: number]: {
    prevSnippet?: string;
    nextSnippet?: string;
  };
}

/**
 * Fetches concise boundary snippets from immediately adjacent chunks (position - 1 and + 1)
 * for kept sources so facts split across chunk boundaries remain intact during synthesis.
 */
export async function fetchAdjacentChunkSnippets(
  userId: number,
  keptChunks: Array<{ id: number; documentId: number; position: number; totalChunks: number }>
): Promise<AdjacentContextMap> {
  const result: AdjacentContextMap = {};
  if (keptChunks.length === 0) return result;

  const keptKeySet = new Set(keptChunks.map((c) => `${c.documentId}:${c.position}`));
  const neededDocIds = Array.from(new Set(keptChunks.map((c) => c.documentId)));

  try {
    const siblingRows = await db
      .select({
        documentId: ragChunks.documentId,
        position: ragChunks.position,
        section: ragChunks.section,
        content: ragChunks.content,
      })
      .from(ragChunks)
      .where(
        and(
          eq(ragChunks.userId, userId),
          inArray(ragChunks.documentId, neededDocIds)
        )
      );

    const byDocPos = new Map<string, { section: string; content: string }>();
    for (const row of siblingRows) {
      byDocPos.set(`${row.documentId}:${row.position}`, {
        section: row.section,
        content: row.content,
      });
    }

    for (const chunk of keptChunks) {
      const prevKey = `${chunk.documentId}:${chunk.position - 1}`;
      const nextKey = `${chunk.documentId}:${chunk.position + 1}`;
      const entry: { prevSnippet?: string; nextSnippet?: string } = {};

      if (chunk.position > 0 && !keptKeySet.has(prevKey)) {
        const prev = byDocPos.get(prevKey);
        if (prev?.content) {
          entry.prevSnippet = prev.content.slice(-360).trim();
        }
      }
      if (chunk.position + 1 < chunk.totalChunks && !keptKeySet.has(nextKey)) {
        const next = byDocPos.get(nextKey);
        if (next?.content) {
          entry.nextSnippet = next.content.slice(0, 360).trim();
        }
      }
      if (entry.prevSnippet || entry.nextSnippet) {
        result[chunk.id] = entry;
      }
    }
  } catch (error) {
    console.warn('Adjacent chunk context lookup skipped:', error);
  }

  return result;
}

export async function saveQueryLog(params: {
  userId: number;
  query: string;
  answer: string;
  answerable: boolean;
  retrievedCount: number;
  rerankedCount: number;
  citedSources: RerankedChunk[];
  embedMs: number;
  retrieveMs: number;
  rerankMs: number;
  generateMs: number;
  totalMs: number;
  promptTokens: number;
  completionTokens: number;
  estimatedCostUsd: number;
  rerankerProvider: string;
}): Promise<void> {
  try {
    await db.insert(ragQueryLogs).values({
      userId: params.userId,
      query: params.query,
      answer: params.answer,
      answerable: params.answerable,
      retrievedCount: params.retrievedCount,
      rerankedCount: params.rerankedCount,
      citationCount: params.citedSources.length,
      embedMs: params.embedMs,
      retrieveMs: params.retrieveMs,
      rerankMs: params.rerankMs,
      generateMs: params.generateMs,
      totalMs: params.totalMs,
      promptTokens: params.promptTokens,
      completionTokens: params.completionTokens,
      estimatedCostUsd: params.estimatedCostUsd,
      rerankerProvider: params.rerankerProvider,
      citationsJson: params.citedSources.map((s) => ({
        citationIndex: s.citationIndex,
        title: s.title,
        section: s.section,
        source: s.source,
        position: s.position,
        rerankScore: s.rerankScore,
      })),
    });
  } catch (error) {
    console.error('Database saveQueryLog failed:', error);
  }
}

export async function listQueryLogs(userId: number, limit = 15): Promise<QueryLogItem[]> {
  try {
    const rows = await db
      .select({
        id: ragQueryLogs.id,
        query: ragQueryLogs.query,
        answer: ragQueryLogs.answer,
        answerable: ragQueryLogs.answerable,
        retrievedCount: ragQueryLogs.retrievedCount,
        rerankedCount: ragQueryLogs.rerankedCount,
        citationCount: ragQueryLogs.citationCount,
        totalMs: ragQueryLogs.totalMs,
        promptTokens: ragQueryLogs.promptTokens,
        completionTokens: ragQueryLogs.completionTokens,
        estimatedCostUsd: ragQueryLogs.estimatedCostUsd,
        rerankerProvider: ragQueryLogs.rerankerProvider,
        createdAt: ragQueryLogs.createdAt,
      })
      .from(ragQueryLogs)
      .where(eq(ragQueryLogs.userId, userId))
      .orderBy(desc(ragQueryLogs.createdAt))
      .limit(limit);

    return rows.map((row) => ({
      ...row,
      createdAt: row.createdAt.toISOString(),
    }));
  } catch (error) {
    console.error('Database listQueryLogs failed:', error);
    throw new Error('Failed to load query history.', { cause: error });
  }
}
