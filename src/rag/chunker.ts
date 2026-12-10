export interface ChunkDraft {
  section: string;
  position: number;
  totalChunks: number;
  startChar: number;
  endChar: number;
  tokenCount: number;
  content: string;
}

export interface ChunkingOptions {
  chunkSize?: number; // Target tokens per chunk (default 900; assessment guideline 800-1200)
  overlapPct?: number; // Overlap percentage (default 15%; assessment guideline 10-15%)
}

interface SectionBlock {
  section: string;
  text: string;
  startChar: number;
}

/**
 * Estimates BPE-like token count from raw prose/code text.
 * Uses whitespace + punctuation word boundaries combined with character-length floor.
 */
export function estimateTokens(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  const words = trimmed.split(/\s+/).length;
  const charEstimate = Math.ceil(trimmed.length / 4);
  return Math.max(Math.ceil(words * 1.3), charEstimate);
}

function detectHeading(line: string): string | null {
  const trimmed = line.trim();
  const mdMatch = trimmed.match(/^#{1,4}\s+(.+)$/);
  if (mdMatch) {
    return mdMatch[1].replace(/[#*`]/g, '').trim().slice(0, 120);
  }
  // Detect numbered uppercase or concise section lines like "1. Architecture Overview"
  const numberedMatch = trimmed.match(/^(?:\d+(?:\.\d+)?\.?)\s+([A-Z][A-Za-z0-9\s,&/\-()]{2,80})$/);
  if (numberedMatch && !trimmed.endsWith('.') && trimmed.length <= 90) {
    return numberedMatch[1].trim();
  }
  return null;
}

function splitIntoSections(rawText: string, fallbackTitle: string): SectionBlock[] {
  const lines = rawText.split(/\r?\n/);
  const blocks: SectionBlock[] = [];
  let currentSection = fallbackTitle || 'General';
  let currentLines: string[] = [];
  let blockStart = 0;
  let cursor = 0;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const lineLen = line.length + 1;
    const heading = detectHeading(line);

    if (heading && currentLines.join('\n').trim().length > 0) {
      blocks.push({
        section: currentSection,
        text: currentLines.join('\n').trim(),
        startChar: blockStart,
      });
      currentSection = heading;
      currentLines = [line];
      blockStart = cursor;
    } else {
      if (heading && currentLines.join('\n').trim().length === 0) {
        currentSection = heading;
        blockStart = cursor;
      }
      currentLines.push(line);
    }

    cursor += lineLen;
  }

  const remaining = currentLines.join('\n').trim();
  if (remaining.length > 0) {
    blocks.push({
      section: currentSection,
      text: remaining,
      startChar: blockStart,
    });
  }

  return blocks;
}

function splitParagraphIntoSegments(paragraph: string, maxTokens: number): string[] {
  if (estimateTokens(paragraph) <= maxTokens) {
    return [paragraph];
  }

  // Split by sentence boundaries first
  const sentences = paragraph.split(/(?<=[.!?])\s+/);
  const segments: string[] = [];
  let current = '';

  for (const sentence of sentences) {
    if (estimateTokens(sentence) > maxTokens) {
      if (current.trim()) {
        segments.push(current.trim());
        current = '';
      }
      // Hard word-level split for extremely long unbroken sentences
      const words = sentence.split(/\s+/);
      let piece = '';
      for (const word of words) {
        const candidate = piece ? `${piece} ${word}` : word;
        if (estimateTokens(candidate) > maxTokens && piece) {
          segments.push(piece.trim());
          piece = word;
        } else {
          piece = candidate;
        }
      }
      if (piece.trim()) {
        segments.push(piece.trim());
      }
      continue;
    }

    const candidate = current ? `${current} ${sentence}` : sentence;
    if (estimateTokens(candidate) > maxTokens && current) {
      segments.push(current.trim());
      current = sentence;
    } else {
      current = candidate;
    }
  }

  if (current.trim()) {
    segments.push(current.trim());
  }

  return segments;
}

function takeTailOverlap(text: string, overlapTokens: number): string {
  if (overlapTokens <= 0) return '';
  const words = text.trim().split(/\s+/);
  if (words.length === 0) return '';

  const targetWords = Math.max(1, Math.floor(overlapTokens / 1.3));
  if (words.length <= targetWords) {
    return text.trim();
  }
  return words.slice(words.length - targetWords).join(' ');
}

/**
 * Section-aware recursive token chunker with configurable chunk size and overlap.
 * Preserves headings, paragraph coherence, overlap context, and exact character offsets.
 */
export function chunkDocumentText(
  rawText: string,
  title: string,
  options: ChunkingOptions = {}
): ChunkDraft[] {
  const normalized = rawText.replace(/\r\n/g, '\n').trim();
  if (!normalized) return [];

  const chunkSize = Math.min(1400, Math.max(200, Math.round(options.chunkSize ?? 900)));
  const overlapPct = Math.min(25, Math.max(0, options.overlapPct ?? 15));
  const overlapTokens = Math.round(chunkSize * (overlapPct / 100));

  const sections = splitIntoSections(normalized, title);
  const rawChunks: Array<{ section: string; content: string; startChar: number; endChar: number }> = [];

  let bufferText = '';
  let bufferSection = sections[0]?.section ?? title;
  let bufferStartChar = 0;

  const flushBuffer = (endChar: number) => {
    const trimmed = bufferText.trim();
    if (!trimmed) return;
    rawChunks.push({
      section: bufferSection,
      content: trimmed,
      startChar: bufferStartChar,
      endChar: Math.max(bufferStartChar + trimmed.length, endChar),
    });
  };

  for (const block of sections) {
    const paragraphs = block.text
      .split(/\n{2,}/)
      .map((p) => p.trim())
      .filter(Boolean);

    let localCursor = block.startChar;

    for (const para of paragraphs) {
      const segments = splitParagraphIntoSegments(para, chunkSize);

      for (const segment of segments) {
        const candidate = bufferText ? `${bufferText}\n\n${segment}` : segment;
        const candidateTokens = estimateTokens(candidate);

        if (candidateTokens > chunkSize && bufferText.trim().length > 0) {
          flushBuffer(localCursor);

          const overlapSeed = takeTailOverlap(bufferText, overlapTokens);
          bufferSection = block.section;
          bufferStartChar = Math.max(0, localCursor - overlapSeed.length);
          bufferText = overlapSeed ? `${overlapSeed}\n\n${segment}` : segment;
        } else {
          if (!bufferText) {
            bufferSection = block.section;
            bufferStartChar = localCursor;
          } else if (estimateTokens(bufferText) < Math.max(40, overlapTokens)) {
            // Adopt the new section title if the buffer only holds small overlap/header text
            bufferSection = block.section;
          }
          bufferText = candidate;
        }
      }

      localCursor += para.length + 2;
    }
  }

  if (bufferText.trim().length > 0) {
    flushBuffer(normalized.length);
  }

  const totalChunks = rawChunks.length;
  return rawChunks.map((chunk, idx) => ({
    section: chunk.section,
    position: idx,
    totalChunks,
    startChar: chunk.startChar,
    endChar: chunk.endChar,
    tokenCount: estimateTokens(chunk.content),
    content: chunk.content,
  }));
}
