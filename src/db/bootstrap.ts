import { createPool } from './index.ts';

// Idempotent schema setup (mirrors src/db/schema.ts). Creates only what is missing;
// never alters or drops existing tables or data.
const statements = [
  `CREATE EXTENSION IF NOT EXISTS vector`,
  `CREATE TABLE IF NOT EXISTS "rag_chunks" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" integer NOT NULL,
	"document_id" integer NOT NULL,
	"chunk_key" text NOT NULL,
	"source" text NOT NULL,
	"title" text NOT NULL,
	"section" text NOT NULL,
	"position" integer NOT NULL,
	"total_chunks" integer NOT NULL,
	"start_char" integer NOT NULL,
	"end_char" integer NOT NULL,
	"token_count" integer NOT NULL,
	"content" text NOT NULL,
	"embedding" vector(768) NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
)`,
  `CREATE TABLE IF NOT EXISTS "rag_documents" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" integer NOT NULL,
	"doc_key" text NOT NULL,
	"title" text NOT NULL,
	"source" text NOT NULL,
	"content_hash" text NOT NULL,
	"char_count" integer NOT NULL,
	"token_count" integer NOT NULL,
	"chunk_count" integer NOT NULL,
	"chunk_size" integer NOT NULL,
	"chunk_overlap" integer NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
)`,
  `CREATE TABLE IF NOT EXISTS "rag_query_logs" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" integer NOT NULL,
	"query" text NOT NULL,
	"answer" text NOT NULL,
	"answerable" boolean NOT NULL,
	"retrieved_count" integer NOT NULL,
	"reranked_count" integer NOT NULL,
	"citation_count" integer NOT NULL,
	"embed_ms" integer NOT NULL,
	"retrieve_ms" integer NOT NULL,
	"rerank_ms" integer NOT NULL,
	"generate_ms" integer NOT NULL,
	"total_ms" integer NOT NULL,
	"prompt_tokens" integer NOT NULL,
	"completion_tokens" integer NOT NULL,
	"estimated_cost_usd" real NOT NULL,
	"reranker_provider" text NOT NULL,
	"citations_json" jsonb NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
)`,
  `CREATE TABLE IF NOT EXISTS "users" (
	"id" serial PRIMARY KEY NOT NULL,
	"uid" text NOT NULL,
	"email" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "users_uid_unique" UNIQUE("uid")
)`,
  `DO $$ BEGIN
  ALTER TABLE "rag_chunks" ADD CONSTRAINT "rag_chunks_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$`,
  `DO $$ BEGIN
  ALTER TABLE "rag_chunks" ADD CONSTRAINT "rag_chunks_document_id_rag_documents_id_fk" FOREIGN KEY ("document_id") REFERENCES "public"."rag_documents"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$`,
  `DO $$ BEGIN
  ALTER TABLE "rag_documents" ADD CONSTRAINT "rag_documents_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$`,
  `DO $$ BEGIN
  ALTER TABLE "rag_query_logs" ADD CONSTRAINT "rag_query_logs_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "rag_chunks_user_chunk_key_uidx" ON "rag_chunks" USING btree ("user_id","chunk_key")`,
  `CREATE INDEX IF NOT EXISTS "rag_chunks_embedding_hnsw_idx" ON "rag_chunks" USING hnsw ("embedding" vector_cosine_ops)`,
  `CREATE INDEX IF NOT EXISTS "rag_chunks_user_id_idx" ON "rag_chunks" USING btree ("user_id")`,
  `CREATE INDEX IF NOT EXISTS "rag_chunks_document_id_idx" ON "rag_chunks" USING btree ("document_id")`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "rag_documents_user_doc_key_uidx" ON "rag_documents" USING btree ("user_id","doc_key")`,
  `CREATE INDEX IF NOT EXISTS "rag_documents_user_id_idx" ON "rag_documents" USING btree ("user_id")`,
  `CREATE INDEX IF NOT EXISTS "rag_query_logs_user_id_idx" ON "rag_query_logs" USING btree ("user_id")`,
];

export async function ensureSchema(): Promise<void> {
  if (!process.env.DATABASE_URL && !process.env.SQL_HOST) {
    console.warn('[DB] No database configured (set DATABASE_URL). Skipping schema setup.');
    return;
  }
  const client = await createPool().connect();
  try {
    await client.query('BEGIN');
    for (const statement of statements) {
      await client.query(statement);
    }
    await client.query('COMMIT');
    console.info('[DB] Schema ready.');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}
