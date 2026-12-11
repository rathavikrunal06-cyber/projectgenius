import 'dotenv/config';
import express, { NextFunction, Request, Response } from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { z } from 'zod';
import { requireAuth, AuthRequest } from './src/middleware/auth.ts';
import { ensureSchema } from './src/db/bootstrap.ts';
import { extractPdfWithMetadata, extractTextFromPdfBase64 } from './src/lib/gemini.ts';
import { estimateTokens } from './src/rag/chunker.ts';
import {
  getPipelineConfigSpec,
  ingestDocument,
  ingestSampleCorpus,
  runGoldEvaluation,
  runRagQuery,
} from './src/rag/pipeline.ts';
import {
  deleteUserDocument,
  getDocumentChunks,
  listQueryLogs,
  listUserChunkMetrics,
  listUserDocuments,
} from './src/rag/repository.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const ingestSchema = z.object({
  title: z.string().trim().min(1, 'Title is required').max(160),
  source: z.string().trim().min(1, 'Source label is required').max(180),
  content: z.string().max(400_000).optional(),
  pdfBase64: z.string().max(7_000_000).optional(),
  chunkSize: z.number().int().min(200).max(1400).optional(),
  overlapPct: z.number().min(0).max(25).optional(),
});

const previewSchema = z.object({
  source: z.string().trim().min(1, 'Source filename is required').max(180),
  content: z.string().max(400_000).optional(),
  pdfBase64: z.string().max(7_000_000).optional(),
});

const querySchema = z.object({
  query: z.string().trim().min(2, 'Please enter a question').max(1500),
  topK: z.number().int().min(2).max(16).optional(),
  mmrLambda: z.number().min(0.1).max(1).optional(),
  rerankTopN: z.number().int().min(1).max(10).optional(),
  rerankerMode: z.enum(['auto', 'cohere', 'gemini']).optional(),
});

function formatUpstreamError(error: unknown): { status: number; message: string } {
  const msg = error instanceof Error ? error.message : 'Unexpected server error.';
  const lower = msg.toLowerCase();
  if (
    msg.includes('API_KEY_INVALID') ||
    msg.includes('PERMISSION_DENIED') ||
    msg.includes('GEMINI_API_KEY')
  ) {
    // Use HTTP 500 rather than 503/403 so upstream reverse-proxy error_page rules never replace JSON with HTML
    return {
      status: 500,
      message:
        'Gemini API key error. Please verify GEMINI_API_KEY in the server environment variables and try again.',
    };
  }
  if (lower.includes('resource_exhausted') || lower.includes('429')) {
    return {
      status: 429,
      message: 'Model rate limit reached. Please wait a few seconds and retry.',
    };
  }
  if (
    lower.includes('503') ||
    lower.includes('unavailable') ||
    lower.includes('high demand') ||
    lower.includes('overloaded')
  ) {
    // Use HTTP 429 rather than 503 so Nginx proxy_intercept_errors does not convert the response to 200 HTML
    return {
      status: 429,
      message:
        'The AI model is temporarily experiencing high demand even after automatic retries and failover. Please wait a few seconds and try again.',
    };
  }
  return { status: 500, message: msg };
}

async function createServer() {
  const app = express();
  const PORT = Number(process.env.PORT) || 3000;

  app.use(express.json({ limit: '8mb' }));

  // Lightweight health & public pipeline architecture spec (no DB call, no secrets)
  app.get('/api/config', (_req: Request, res: Response) => {
    res.json(getPipelineConfigSpec());
  });

  // List authenticated user's indexed documents
  app.get('/api/documents', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const documents = await listUserDocuments(req.dbUserId!);
      res.json({ documents });
    } catch (error) {
      const formatted = formatUpstreamError(error);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // Compact chunk token/section metrics for Recharts Knowledge Base analytics
  app.get('/api/documents/analytics', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const chunkMetrics = await listUserChunkMetrics(req.dbUserId!);
      res.json({ chunkMetrics });
    } catch (error) {
      const formatted = formatUpstreamError(error);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // Inspect chunks for a specific owned document
  app.get('/api/documents/:id/chunks', requireAuth, async (req: AuthRequest, res: Response) => {
    const documentId = Number(req.params.id);
    if (!Number.isInteger(documentId) || documentId <= 0) {
      return res.status(400).json({ error: 'Invalid document ID.' });
    }
    try {
      const chunks = await getDocumentChunks(req.dbUserId!, documentId);
      res.json({ chunks });
    } catch (error) {
      const formatted = formatUpstreamError(error);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // Delete an owned document (cascades chunks from pgvector index)
  app.delete('/api/documents/:id', requireAuth, async (req: AuthRequest, res: Response) => {
    const documentId = Number(req.params.id);
    if (!Number.isInteger(documentId) || documentId <= 0) {
      return res.status(400).json({ error: 'Invalid document ID.' });
    }
    try {
      const deleted = await deleteUserDocument(req.dbUserId!, documentId);
      if (!deleted) {
        return res.status(404).json({ error: 'Document not found.' });
      }
      res.json({ deleted: true, id: documentId });
    } catch (error) {
      const formatted = formatUpstreamError(error);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // Preview extracted text for an uploaded PDF or text document prior to chunking
  app.post('/api/preview', requireAuth, async (req: AuthRequest, res: Response) => {
    const parsed = previewSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message || 'Invalid preview payload.',
      });
    }

    try {
      let extractedText = (parsed.data.content ?? '').trim();
      let extractionMethod: 'direct-text' | 'local-pdf' | 'gemini-ocr' = 'direct-text';

      if (!extractedText && parsed.data.pdfBase64) {
        const result = await extractPdfWithMetadata(parsed.data.pdfBase64, parsed.data.source);
        extractedText = result.text;
        extractionMethod = result.method;
      }

      if (!extractedText) {
        return res.status(400).json({
          error: 'No readable text could be extracted from this document.',
        });
      }

      const wordCount = extractedText.split(/\s+/).filter(Boolean).length;
      res.json({
        extractedText,
        extractionMethod,
        charCount: extractedText.length,
        wordCount,
        estimatedTokens: estimateTokens(extractedText),
      });
    } catch (error) {
      console.error('[RAG][Preview Error]', error);
      const formatted = formatUpstreamError(error);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // Ingest pasted text or uploaded file (including PDF text extraction via Gemini)
  app.post('/api/ingest', requireAuth, async (req: AuthRequest, res: Response) => {
    const parsed = ingestSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message || 'Invalid ingestion payload.',
      });
    }

    try {
      let content = (parsed.data.content ?? '').trim();
      if (!content && parsed.data.pdfBase64) {
        content = await extractTextFromPdfBase64(parsed.data.pdfBase64, parsed.data.source);
      }
      if (content.length < 20) {
        return res.status(400).json({
          error: 'Please provide at least 20 characters of text or upload a readable document.',
        });
      }

      const result = await ingestDocument({
        userId: req.dbUserId!,
        title: parsed.data.title,
        source: parsed.data.source,
        content,
        chunkSize: parsed.data.chunkSize,
        overlapPct: parsed.data.overlapPct,
      });

      res.status(201).json(result);
    } catch (error) {
      console.error('[RAG][Ingest Error]', error);
      const formatted = formatUpstreamError(error);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // One-click ingestion of the 3-document sample corpus
  app.post('/api/ingest/sample', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const result = await ingestSampleCorpus(req.dbUserId!);
      res.status(201).json(result);
    } catch (error) {
      console.error('[RAG][Sample Ingest Error]', error);
      const formatted = formatUpstreamError(error);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // Execute end-to-end RAG query: Embed -> pgvector + MMR -> Cross-Encoder Rerank -> Grounded LLM Answer
  app.post('/api/query', requireAuth, async (req: AuthRequest, res: Response) => {
    const parsed = querySchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message || 'Invalid query payload.',
      });
    }

    try {
      const payload = await runRagQuery({
        userId: req.dbUserId!,
        query: parsed.data.query,
        topK: parsed.data.topK,
        mmrLambda: parsed.data.mmrLambda,
        rerankTopN: parsed.data.rerankTopN,
        rerankerMode: parsed.data.rerankerMode,
      });
      res.json(payload);
    } catch (error) {
      console.error('[RAG][Query Error]', error);
      const formatted = formatUpstreamError(error);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // Recent query history for the authenticated user
  app.get('/api/history', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const history = await listQueryLogs(req.dbUserId!, 15);
      res.json({ history });
    } catch (error) {
      const formatted = formatUpstreamError(error);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // Run the 5-question Gold Evaluation Suite live against pgvector + reranker + LLM
  app.post('/api/eval/run', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const summary = await runGoldEvaluation(req.dbUserId!);
      res.json(summary);
    } catch (error) {
      console.error('[RAG][Eval Error]', error);
      const formatted = formatUpstreamError(error);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // Clean JSON 404 for unknown API paths so clients never receive HTML on bad API routes
  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  // Global Express error handler (malformed JSON, payload too large, unexpected route errors)
  app.use((err: unknown, req: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) {
      return next(err);
    }
    const errObj = err as { status?: number; type?: string; message?: string };
    if (errObj?.type === 'entity.too.large' || errObj?.status === 413) {
      return res.status(413).json({
        error: 'Request payload is too large. Please upload a smaller file (max 5 MB).',
      });
    }
    if (err instanceof SyntaxError && errObj?.status === 400) {
      return res.status(400).json({
        error: 'Invalid JSON in request body.',
      });
    }
    console.error(`[Server Error] ${req.method} ${req.originalUrl}:`, err);
    const formatted = formatUpstreamError(err);
    return res.status(formatted.status).json({ error: formatted.message });
  });

  // Mount Vite middleware in development, or serve built dist/ in production
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('/{*splat}', (_req: Request, res: Response) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  // A database problem is logged rather than fatal so the site and health check stay up.
  await ensureSchema().catch((error) => console.error('[DB] Schema setup failed:', error));

  app.listen(PORT, '0.0.0.0', () => {
    console.info(`[Veritas RAG] Server running on http://0.0.0.0:${PORT}`);
  });
}

process.on('unhandledRejection', (reason) => {
  console.error('[Veritas RAG] Unhandled promise rejection:', reason);
});

process.on('uncaughtException', (err) => {
  console.error('[Veritas RAG] Uncaught exception:', err);
});

createServer().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
