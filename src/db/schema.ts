import { relations } from 'drizzle-orm';
import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  real,
  serial,
  text,
  timestamp,
  uniqueIndex,
  vector,
} from 'drizzle-orm/pg-core';

export const EMBEDDING_DIMENSIONS = 768;

// Users table linked to Firebase Auth UID
export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// Ingested source documents with deterministic doc_key for idempotent upserts
export const ragDocuments = pgTable(
  'rag_documents',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    docKey: text('doc_key').notNull(),
    title: text('title').notNull(),
    source: text('source').notNull(),
    contentHash: text('content_hash').notNull(),
    charCount: integer('char_count').notNull(),
    tokenCount: integer('token_count').notNull(),
    chunkCount: integer('chunk_count').notNull(),
    chunkSize: integer('chunk_size').notNull(),
    chunkOverlap: integer('chunk_overlap').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('rag_documents_user_doc_key_uidx').on(table.userId, table.docKey),
    index('rag_documents_user_id_idx').on(table.userId),
  ]
);

// Chunked vector store table backed by pgvector HNSW cosine index
export const ragChunks = pgTable(
  'rag_chunks',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    documentId: integer('document_id')
      .references(() => ragDocuments.id, { onDelete: 'cascade' })
      .notNull(),
    chunkKey: text('chunk_key').notNull(),
    source: text('source').notNull(),
    title: text('title').notNull(),
    section: text('section').notNull(),
    position: integer('position').notNull(),
    totalChunks: integer('total_chunks').notNull(),
    startChar: integer('start_char').notNull(),
    endChar: integer('end_char').notNull(),
    tokenCount: integer('token_count').notNull(),
    content: text('content').notNull(),
    embedding: vector('embedding', { dimensions: EMBEDDING_DIMENSIONS }).notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('rag_chunks_user_chunk_key_uidx').on(table.userId, table.chunkKey),
    index('rag_chunks_embedding_hnsw_idx').using(
      'hnsw',
      table.embedding.op('vector_cosine_ops')
    ),
    index('rag_chunks_user_id_idx').on(table.userId),
    index('rag_chunks_document_id_idx').on(table.documentId),
  ]
);

// Query run history with latency breakdown, token usage, and cost estimates
export const ragQueryLogs = pgTable(
  'rag_query_logs',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    query: text('query').notNull(),
    answer: text('answer').notNull(),
    answerable: boolean('answerable').notNull(),
    retrievedCount: integer('retrieved_count').notNull(),
    rerankedCount: integer('reranked_count').notNull(),
    citationCount: integer('citation_count').notNull(),
    embedMs: integer('embed_ms').notNull(),
    retrieveMs: integer('retrieve_ms').notNull(),
    rerankMs: integer('rerank_ms').notNull(),
    generateMs: integer('generate_ms').notNull(),
    totalMs: integer('total_ms').notNull(),
    promptTokens: integer('prompt_tokens').notNull(),
    completionTokens: integer('completion_tokens').notNull(),
    estimatedCostUsd: real('estimated_cost_usd').notNull(),
    rerankerProvider: text('reranker_provider').notNull(),
    citationsJson: jsonb('citations_json').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('rag_query_logs_user_id_idx').on(table.userId)]
);

export const usersRelations = relations(users, ({ many }) => ({
  documents: many(ragDocuments),
  chunks: many(ragChunks),
  queryLogs: many(ragQueryLogs),
}));

export const ragDocumentsRelations = relations(ragDocuments, ({ one, many }) => ({
  owner: one(users, {
    fields: [ragDocuments.userId],
    references: [users.id],
  }),
  chunks: many(ragChunks),
}));

export const ragChunksRelations = relations(ragChunks, ({ one }) => ({
  owner: one(users, {
    fields: [ragChunks.userId],
    references: [users.id],
  }),
  document: one(ragDocuments, {
    fields: [ragChunks.documentId],
    references: [ragDocuments.id],
  }),
}));

export const ragQueryLogsRelations = relations(ragQueryLogs, ({ one }) => ({
  owner: one(users, {
    fields: [ragQueryLogs.userId],
    references: [users.id],
  }),
}));
