import type { GoldEvalSummary } from '../shared/types';

function formatTimestampForFilename(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}_${pad(
    date.getHours()
  )}-${pad(date.getMinutes())}`;
}

function escapeCsvCell(value: string | number | boolean): string {
  let str = String(value ?? '');
  // Neutralize spreadsheet formula prefixes to prevent CSV injection
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  const escaped = str.replace(/"/g, '""');
  return `"${escaped}"`;
}

function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function safeNum(value: unknown, fallback = 0): number {
  const num = Number(value);
  return Number.isFinite(num) ? num : fallback;
}

export function downloadEvalJson(summary: GoldEvalSummary): string {
  const now = new Date();
  const filename = `veritas-rag-eval-${formatTimestampForFilename(now)}.json`;
  const results = Array.isArray(summary?.results) ? summary.results : [];
  const payload = {
    reportType: 'Veritas RAG Gold Evaluation Report',
    exportedAt: now.toISOString(),
    summary: {
      totalCases: safeNum(summary?.totalCases),
      passedCases: safeNum(summary?.passedCases),
      passRate: safeNum(summary?.passRate),
      retrievalRecall: safeNum(summary?.retrievalRecall),
      citationPrecision: safeNum(summary?.citationPrecision),
      noAnswerAccuracy: safeNum(summary?.noAnswerAccuracy),
      avgKeywordCoverage: safeNum(summary?.avgKeywordCoverage ?? summary?.passRate),
      avgLatencyMs: safeNum(summary?.avgLatencyMs),
      totalCostUsd: safeNum(summary?.totalCostUsd),
    },
    results,
  };

  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: 'application/json;charset=utf-8',
  });
  triggerBlobDownload(blob, filename);
  return filename;
}

export function downloadEvalCsv(summary: GoldEvalSummary): string {
  const now = new Date();
  const filename = `veritas-rag-eval-${formatTimestampForFilename(now)}.csv`;
  const results = Array.isArray(summary?.results) ? summary.results : [];

  const lines: string[] = [];

  // Summary section
  lines.push([escapeCsvCell('Summary Metric'), escapeCsvCell('Value')].join(','));
  const summaryRows: Array<[string, string | number]> = [
    ['Exported At (UTC)', now.toISOString()],
    ['Passed Cases', `${safeNum(summary?.passedCases)} / ${safeNum(summary?.totalCases)}`],
    ['Overall Accuracy (%)', Math.round(safeNum(summary?.passRate) * 100)],
    ['Retrieval Recall@5 (%)', Math.round(safeNum(summary?.retrievalRecall) * 100)],
    ['Citation Precision (%)', Math.round(safeNum(summary?.citationPrecision) * 100)],
    ['No-Answer Accuracy (%)', Math.round(safeNum(summary?.noAnswerAccuracy) * 100)],
    ['Average Fact Coverage (%)', Math.round(safeNum(summary?.avgKeywordCoverage ?? summary?.passRate) * 100)],
    ['Average Latency (ms)', safeNum(summary?.avgLatencyMs)],
    ['Total Estimated Cost (USD)', safeNum(summary?.totalCostUsd).toFixed(6)],
  ];
  for (const [metric, val] of summaryRows) {
    lines.push([escapeCsvCell(metric), escapeCsvCell(val)].join(','));
  }

  lines.push('');

  // Per-case results section
  const headers = [
    'Case ID',
    'Category',
    'Status',
    'Expected Answerable',
    'Actual Answerable',
    'Retrieval Hit',
    'Citations Present',
    'Keyword Coverage (%)',
    'Top Rerank Score',
    'Latency (ms)',
    'Estimated Cost (USD)',
    'Question',
    'Model Answer',
  ];
  lines.push(headers.map(escapeCsvCell).join(','));

  for (const row of results) {
    lines.push(
      [
        row?.caseId ?? '',
        row?.category ?? '',
        row?.passed ? 'PASSED' : 'FAILED',
        row?.expectedAnswerable ? 'Yes' : 'No',
        row?.actualAnswerable ? 'Yes' : 'No',
        row?.retrievalHit ? 'Yes' : 'No',
        row?.hasCitations ? 'Yes' : 'No',
        Math.round(safeNum(row?.keywordCoverage) * 100),
        safeNum(row?.topRerankScore).toFixed(4),
        safeNum(row?.totalMs),
        safeNum(row?.estimatedCostUsd).toFixed(6),
        row?.question ?? '',
        row?.answer ?? '',
      ]
        .map(escapeCsvCell)
        .join(',')
    );
  }

  // Include UTF-8 BOM for clean Excel compatibility
  const blob = new Blob([`\uFEFF${lines.join('\r\n')}`], {
    type: 'text/csv;charset=utf-8',
  });
  triggerBlobDownload(blob, filename);
  return filename;
}
