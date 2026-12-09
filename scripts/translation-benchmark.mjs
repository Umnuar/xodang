#!/usr/bin/env node
/**
 * Automated Translation Benchmark & Round-Trip Audit Suite
 *
 * Executes the live TypeScript translation engine (`src/services/translation.service.ts`)
 * via Vite SSR against the full dictionary corpus (`public/data/dashboard/tudien.json`)
 * and the curated golden benchmark (`tests/fixtures/translation-golden-benchmark.json`).
 *
 * Usage:
 *   node scripts/translation-benchmark.mjs
 *   node scripts/translation-benchmark.mjs --json
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');

const CORPUS_PATH = path.join(REPO_ROOT, 'public', 'data', 'dashboard', 'tudien.json');
const BENCHMARK_PATH = path.join(REPO_ROOT, 'tests', 'fixtures', 'translation-golden-benchmark.json');

const KNOWN_MODES = ['exact', 'memory', 'phrase', 'partial', 'unmatched'];

function cleanKey(raw) {
  return String(raw || '')
    .normalize('NFC')
    .replace(/[’‘ʼ`]/g, "'")
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function normalizeForSubstring(raw) {
  return String(raw || '')
    .normalize('NFC')
    .replace(/[’‘ʼ`]/g, "'")
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function extractPrimaryGloss(raw) {
  const clean = String(raw || '')
    .normalize('NFC')
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!clean) return '';
  const firstPart = clean.split(/[;/]/)[0]?.trim() || clean;
  const commaParts = firstPart.split(',');
  if (commaParts.length > 1 && commaParts[0].trim().length >= 2) {
    return commaParts[0].trim();
  }
  return firstPart;
}

function isCleanSingleHeadword(raw) {
  const trimmed = String(raw || '').normalize('NFC').trim();
  return Boolean(trimmed) && !/[;/]/.test(trimmed);
}

function extractVariantKeys(raw) {
  const keys = new Set();
  const normalized = String(raw || '').normalize('NFC').trim();
  if (!normalized) return keys;
  const full = cleanKey(normalized);
  if (full) keys.add(full);
  for (const part of normalized.split(/[;,/]/)) {
    const cleaned = cleanKey(part);
    if (cleaned) keys.add(cleaned);
  }
  return keys;
}

function addToSetMap(map, key, value) {
  let bucket = map.get(key);
  if (!bucket) {
    bucket = new Set();
    map.set(key, bucket);
  }
  bucket.add(value);
}

function buildCorpusMaps(corpus) {
  const vietToEthnic = new Map();
  const ethnicToViet = new Map();

  for (const entry of corpus) {
    if (!entry || !entry.viet || !entry.ethnic) continue;
    const vietKeys = extractVariantKeys(entry.viet);
    const ethnicKeys = new Set([
      ...extractVariantKeys(entry.ethnic),
      ...extractVariantKeys(entry.vov4Variant || '')
    ]);

    for (const vk of vietKeys) {
      for (const ek of ethnicKeys) {
        addToSetMap(vietToEthnic, vk, ek);
        addToSetMap(ethnicToViet, ek, vk);
      }
    }
  }

  return { vietToEthnic, ethnicToViet };
}

function roundPct(numerator, denominator) {
  if (!denominator) return 0;
  return Math.round((numerator / denominator) * 10000) / 100;
}

function roundNum(value, decimals = 4) {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

function auditRoundTripDirection(direction, corpus, corpusMaps, translateText) {
  const reverseDirection = direction === 'viet_to_ethnic' ? 'ethnic_to_viet' : 'viet_to_ethnic';
  const fwdToSourceMap = direction === 'viet_to_ethnic' ? corpusMaps.ethnicToViet : corpusMaps.vietToEthnic;

  let evaluated = 0;
  let strictMatches = 0;
  let compatibleMatches = 0;
  let unmatchedCount = 0;
  const mismatchPatterns = new Map();

  const startedAt = performance.now();

  for (const entry of corpus) {
    const sourceRaw = direction === 'viet_to_ethnic' ? entry.viet : entry.ethnic;
    if (!isCleanSingleHeadword(sourceRaw)) continue;

    const sourceKey = cleanKey(sourceRaw);
    if (!sourceKey) continue;

    evaluated += 1;

    const fwdRes = translateText(sourceRaw, direction, corpus);
    const backRes = translateText(fwdRes.translatedText, reverseDirection, corpus);

    const fwdKey = cleanKey(fwdRes.translatedText);
    const fwdPrimaryKey = cleanKey(extractPrimaryGloss(fwdRes.translatedText));
    const backKey = cleanKey(backRes.translatedText);
    const backPrimaryKey = cleanKey(extractPrimaryGloss(backRes.translatedText));

    const bothMatched = fwdRes.mode !== 'unmatched' && backRes.mode !== 'unmatched';
    if (!bothMatched) {
      unmatchedCount += 1;
    }

    const isStrict = bothMatched && backKey === sourceKey;
    if (isStrict) {
      strictMatches += 1;
      compatibleMatches += 1;
      continue;
    }

    const fwdMeanings = fwdToSourceMap.get(fwdKey) || fwdToSourceMap.get(fwdPrimaryKey);
    const isCompatible =
      bothMatched &&
      Boolean(
        fwdMeanings &&
          (fwdMeanings.has(backKey) ||
            fwdMeanings.has(backPrimaryKey) ||
            fwdMeanings.has(sourceKey))
      );

    if (isCompatible) {
      compatibleMatches += 1;
    }

    const patternKey = `${fwdKey || '(empty)'} -> ${backKey || '(empty)'}`;
    let record = mismatchPatterns.get(patternKey);
    if (!record) {
      record = {
        pattern: patternKey,
        forward: fwdRes.translatedText,
        back: backRes.translatedText,
        count: 0,
        compatible: isCompatible,
        sampleSources: []
      };
      mismatchPatterns.set(patternKey, record);
    }
    record.count += 1;
    if (record.sampleSources.length < 5 && !record.sampleSources.includes(sourceRaw)) {
      record.sampleSources.push(sourceRaw);
    }
  }

  const elapsedMs = performance.now() - startedAt;
  const topMismatchPatterns = [...mismatchPatterns.values()]
    .sort((a, b) => b.count - a.count || a.pattern.localeCompare(b.pattern))
    .slice(0, 15);

  return {
    direction: `${direction} -> ${reverseDirection}`,
    evaluated,
    strictMatches,
    strictRatePct: roundPct(strictMatches, evaluated),
    compatibleMatches,
    compatibleRatePct: roundPct(compatibleMatches, evaluated),
    unmatchedCount,
    elapsedMs: roundNum(elapsedMs, 2),
    topMismatchPatterns
  };
}

function extractCleanBilingualPairs(corpus) {
  const pairs = [];
  const seen = new Set();

  for (const entry of corpus) {
    if (!entry.exampleViet || !entry.exampleEthnic) continue;
    const vietParts = entry.exampleViet
      .split('|')
      .map((s) => s.normalize('NFC').trim())
      .filter(Boolean);
    const ethnicParts = entry.exampleEthnic
      .split('|')
      .map((s) => s.normalize('NFC').trim())
      .filter(Boolean);

    if (vietParts.length === 0 || vietParts.length !== ethnicParts.length) continue;

    for (let i = 0; i < vietParts.length; i += 1) {
      const viet = vietParts[i];
      const ethnic = ethnicParts[i];

      const vietWords = viet.split(/\s+/).filter(Boolean);
      const ethnicWords = ethnic.split(/\s+/).filter(Boolean);
      if (vietWords.length < 2 || ethnicWords.length < 2) continue;

      const vKey = cleanKey(viet);
      const eKey = cleanKey(ethnic);
      if (!vKey || !eKey || vKey === eKey) continue;

      const dedupKey = `${vKey}|||${eKey}`;
      if (seen.has(dedupKey)) continue;
      seen.add(dedupKey);

      pairs.push({ viet, ethnic });
    }
  }

  return pairs;
}

function evaluateBilingualSentences(pairs, direction, corpus, translateText) {
  const modeCounts = Object.fromEntries(KNOWN_MODES.map((m) => [m, 0]));
  let confidenceSum = 0;

  const startedAt = performance.now();
  for (const pair of pairs) {
    const input = direction === 'viet_to_ethnic' ? pair.viet : pair.ethnic;
    const res = translateText(input, direction, corpus);
    modeCounts[res.mode] = (modeCounts[res.mode] || 0) + 1;
    confidenceSum += typeof res.confidence === 'number' ? res.confidence : 0;
  }
  const elapsedMs = performance.now() - startedAt;

  const total = pairs.length;
  const modeDistributionPct = {};
  for (const [mode, count] of Object.entries(modeCounts)) {
    modeDistributionPct[mode] = roundPct(count, total);
  }

  return {
    direction,
    totalSentences: total,
    modeCounts,
    modeDistributionPct,
    avgConfidence: total > 0 ? roundNum(confidenceSum / total, 4) : 0,
    avgConfidencePct: total > 0 ? roundPct(confidenceSum, total) : 0,
    totalElapsedMs: roundNum(elapsedMs, 2),
    avgQueryMs: total > 0 ? roundNum(elapsedMs / total, 4) : 0
  };
}

function evaluateGoldenBenchmark(benchmark, corpus, translateText) {
  const byCategory = new Map();
  const failures = [];
  let passed = 0;

  const startedAt = performance.now();

  for (const tc of benchmark.cases) {
    const reverseDirection = tc.direction === 'viet_to_ethnic' ? 'ethnic_to_viet' : 'viet_to_ethnic';
    const fwd = translateText(tc.input, tc.direction, corpus);
    const back = translateText(fwd.translatedText, reverseDirection, corpus);

    const normFwd = normalizeForSubstring(fwd.translatedText);
    const normBack = normalizeForSubstring(back.translatedText);
    const reasons = [];

    if (Array.isArray(tc.expectedSubstrings)) {
      for (const expected of tc.expectedSubstrings) {
        const needle = normalizeForSubstring(expected);
        if (!normFwd.includes(needle)) {
          reasons.push(`missing expected "${expected}" in forward "${fwd.translatedText}"`);
        }
      }
    }

    if (Array.isArray(tc.forbiddenSubstrings)) {
      for (const forbidden of tc.forbiddenSubstrings) {
        const needle = normalizeForSubstring(forbidden);
        if (normFwd.includes(needle)) {
          reasons.push(`found forbidden "${forbidden}" in forward "${fwd.translatedText}"`);
        }
      }
    }

    if (Array.isArray(tc.expectRoundTripSubstrings)) {
      for (const expectedBack of tc.expectRoundTripSubstrings) {
        const needle = normalizeForSubstring(expectedBack);
        if (!normBack.includes(needle)) {
          reasons.push(`missing round-trip "${expectedBack}" in back "${back.translatedText}"`);
        }
      }
    }

    let catStats = byCategory.get(tc.category);
    if (!catStats) {
      catStats = { category: tc.category, total: 0, passed: 0, failed: 0 };
      byCategory.set(tc.category, catStats);
    }
    catStats.total += 1;

    if (reasons.length === 0) {
      passed += 1;
      catStats.passed += 1;
    } else {
      catStats.failed += 1;
      failures.push({
        id: tc.id,
        category: tc.category,
        direction: tc.direction,
        input: tc.input,
        forward: fwd.translatedText,
        mode: fwd.mode,
        roundTrip: back.translatedText,
        reasons
      });
    }
  }

  const elapsedMs = performance.now() - startedAt;
  const total = benchmark.cases.length;
  const categories = [...byCategory.values()].map((c) => ({
    ...c,
    passRatePct: roundPct(c.passed, c.total)
  }));

  return {
    version: benchmark.version,
    total,
    passed,
    failed: total - passed,
    passRatePct: roundPct(passed, total),
    elapsedMs: roundNum(elapsedMs, 2),
    categories,
    failures
  };
}

function evaluateNovelSentenceLatencyAndCoverage(pairs, corpus, translateText, decodeTextWithViterbi, getCorpusIndex) {
  const index = getCorpusIndex(corpus);
  const sampleStep = Math.max(1, Math.floor(pairs.length / 200));
  const sampled = [];
  for (let i = 0; i < pairs.length && sampled.length < 200; i += sampleStep) {
    sampled.push(pairs[i]);
  }

  const runDir = (direction) => {
    let matchedWords = 0;
    let totalWords = 0;
    let tokenF1Sum = 0;
    const latencies = [];

    for (const pair of sampled) {
      const src = direction === 'viet_to_ethnic' ? pair.viet : pair.ethnic;
      const ref = direction === 'viet_to_ethnic' ? pair.ethnic : pair.viet;
      const t0 = performance.now();
      const decoded = decodeTextWithViterbi(src, direction, index);
      latencies.push(performance.now() - t0);

      matchedWords += decoded.matchedCount;
      totalWords += decoded.totalCount;

      const hypToks = cleanKey(decoded.translatedText).split(' ').filter(Boolean);
      const refToks = cleanKey(ref).split(' ').filter(Boolean);
      if (hypToks.length > 0 && refToks.length > 0) {
        const refBag = new Map();
        for (const t of refToks) refBag.set(t, (refBag.get(t) || 0) + 1);
        let overlap = 0;
        for (const t of hypToks) {
          const left = refBag.get(t) || 0;
          if (left > 0) {
            overlap += 1;
            refBag.set(t, left - 1);
          }
        }
        const prec = overlap / hypToks.length;
        const rec = overlap / refToks.length;
        tokenF1Sum += prec + rec > 0 ? (2 * prec * rec) / (prec + rec) : 0;
      }
    }

    latencies.sort((a, b) => a - b);
    const p50 = latencies.length > 0 ? latencies[Math.floor(latencies.length * 0.5)] : 0;
    const p95 = latencies.length > 0 ? latencies[Math.floor(latencies.length * 0.95)] : 0;

    return {
      direction,
      sampledCount: sampled.length,
      tokenCoveragePct: roundPct(matchedWords, totalWords),
      avgTokenF1Pct: sampled.length > 0 ? roundPct(tokenF1Sum, sampled.length) : 0,
      p50Ms: roundNum(p50, 3),
      p95Ms: roundNum(p95, 3)
    };
  };

  // Also measure end-to-end translateText latency on 40 novel multi-clause queries (bypassing TM)
  const novelQueries = [
    { dir: 'viet_to_ethnic', text: 'Tôi đi vào nhà uống nước với bạn ở Kon Tum.' },
    { dir: 'viet_to_ethnic', text: 'Hôm nay trời nắng, bố mẹ về nhà ăn cơm.' },
    { dir: 'ethnic_to_viet', text: 'Thị Pyơn ối a Kon Tum, gá lăm tung bri.' },
    { dir: 'ethnic_to_viet', text: 'Mâu hok trò lăm hok tung hngêi hok nếo.' }
  ];
  const e2eLatencies = [];
  for (let r = 0; r < 10; r += 1) {
    for (const q of novelQueries) {
      const t0 = performance.now();
      translateText(q.text, q.dir, corpus);
      e2eLatencies.push(performance.now() - t0);
    }
  }
  e2eLatencies.sort((a, b) => a - b);

  return {
    vietToEthnic: runDir('viet_to_ethnic'),
    ethnicToViet: runDir('ethnic_to_viet'),
    e2eNovelP50Ms: roundNum(e2eLatencies[Math.floor(e2eLatencies.length * 0.5)] || 0, 3),
    e2eNovelP95Ms: roundNum(e2eLatencies[Math.floor(e2eLatencies.length * 0.95)] || 0, 3)
  };
}

function escapeMarkdownCell(text) {
  return String(text || '').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
}

function formatMarkdownReport(report) {
  const lines = [];
  lines.push('# Translation Benchmark & Round-Trip Audit Report');
  lines.push('');
  lines.push(
    `- **Corpus**: \`public/data/dashboard/tudien.json\` (${report.meta.corpusEntries.toLocaleString('en-US')} entries)`
  );
  lines.push(`- **Index Warmup**: ${report.meta.indexWarmupMs} ms`);
  lines.push(`- **Total Runtime**: ${report.meta.totalRuntimeMs} ms`);
  lines.push('');

  lines.push('## 1. Full Corpus Round-Trip Audit');
  lines.push('');
  lines.push(
    '| Direction | Evaluated | Strict Match | Strict % | Synonym/Homonym Compatible | Compatible % | Unmatched | Elapsed |'
  );
  lines.push('| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |');
  for (const audit of [report.roundTripAudit.vietToEthnic, report.roundTripAudit.ethnicToViet]) {
    lines.push(
      `| \`${audit.direction}\` | ${audit.evaluated} | ${audit.strictMatches} | ${audit.strictRatePct}% | ${audit.compatibleMatches} | ${audit.compatibleRatePct}% | ${audit.unmatchedCount} | ${audit.elapsedMs} ms |`
    );
  }
  lines.push('');

  for (const [label, audit] of [
    ['Top 15 Mismatch Patterns (`viet_to_ethnic -> ethnic_to_viet`)', report.roundTripAudit.vietToEthnic],
    ['Top 15 Mismatch Patterns (`ethnic_to_viet -> viet_to_ethnic`)', report.roundTripAudit.ethnicToViet]
  ]) {
    lines.push(`### ${label}`);
    lines.push('');
    lines.push('| # | Forward -> Back | Count | Compatible | Sample Sources |');
    lines.push('| ---: | :--- | ---: | :---: | :--- |');
    audit.topMismatchPatterns.forEach((p, idx) => {
      lines.push(
        `| ${idx + 1} | \`${escapeMarkdownCell(p.pattern)}\` | ${p.count} | ${p.compatible ? 'yes' : 'no'} | ${escapeMarkdownCell(p.sampleSources.join(', '))} |`
      );
    });
    lines.push('');
  }

  lines.push(
    `## 2. Bilingual Sentence Evaluation (${report.bilingualSentences.totalPairs.toLocaleString('en-US')} clean \`ev\` <-> \`ex\` pairs)`
  );
  lines.push('');
  lines.push(
    '| Direction | Sentences | exact | memory | phrase | partial | unmatched | Avg Confidence | Avg ms/query |'
  );
  lines.push('| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |');
  for (const ev of [report.bilingualSentences.vietToEthnic, report.bilingualSentences.ethnicToViet]) {
    const m = ev.modeCounts;
    lines.push(
      `| \`${ev.direction}\` | ${ev.totalSentences} | ${m.exact} (${ev.modeDistributionPct.exact}%) | ${m.memory} (${ev.modeDistributionPct.memory}%) | ${m.phrase} (${ev.modeDistributionPct.phrase}%) | ${m.partial} (${ev.modeDistributionPct.partial}%) | ${m.unmatched} (${ev.modeDistributionPct.unmatched}%) | ${ev.avgConfidencePct}% | ${ev.avgQueryMs} ms |`
    );
  }
  lines.push('');

  const g = report.goldenBenchmark;
  lines.push(
    `## 3. Golden Benchmark (v${g.version}) — ${g.passed}/${g.total} (${g.passRatePct}%)`
  );
  lines.push('');
  lines.push('| Category | Passed | Failed | Total | Pass Rate |');
  lines.push('| :--- | ---: | ---: | ---: | ---: |');
  for (const cat of g.categories) {
    lines.push(
      `| \`${cat.category}\` | ${cat.passed} | ${cat.failed} | ${cat.total} | ${cat.passRatePct}% |`
    );
  }
  lines.push('');

  if (g.failures.length === 0) {
    lines.push('All golden benchmark cases passed.');
  } else {
    lines.push('### Failed Golden Cases');
    lines.push('');
    lines.push('| ID | Category | Direction | Input | Forward | Round-Trip | Reasons |');
    lines.push('| :--- | :--- | :--- | :--- | :--- | :--- | :--- |');
    for (const f of g.failures) {
      lines.push(
        `| \`${f.id}\` | \`${f.category}\` | \`${f.direction}\` | ${escapeMarkdownCell(f.input)} | ${escapeMarkdownCell(f.forward)} | ${escapeMarkdownCell(f.roundTrip)} | ${escapeMarkdownCell(f.reasons.join('; '))} |`
      );
    }
  }
  lines.push('');

  if (report.novelViterbiEval) {
    const nv = report.novelViterbiEval;
    lines.push('## 4. Zero-TM Viterbi Decoding & Novel-Sentence Latency (200 Sampled Pairs)');
    lines.push('');
    lines.push('| Direction | Sampled | Token Coverage | Token F1 (no TM) | Viterbi p50 | Viterbi p95 |');
    lines.push('| :--- | ---: | ---: | ---: | ---: | ---: |');
    for (const row of [nv.vietToEthnic, nv.ethnicToViet]) {
      lines.push(
        `| \`${row.direction}\` | ${row.sampledCount} | ${row.tokenCoveragePct}% | ${row.avgTokenF1Pct}% | ${row.p50Ms} ms | ${row.p95Ms} ms |`
      );
    }
    lines.push('');
    lines.push(`- **End-to-End Novel Sentence Latency** (full pipeline incl. TM/Template check + Viterbi): p50 = ${nv.e2eNovelP50Ms} ms, p95 = ${nv.e2eNovelP95Ms} ms`);
    lines.push('');
  }

  return lines.join('\n');
}

async function main() {
  const args = new Set(process.argv.slice(2));
  const outputJson = args.has('--json');
  const totalStart = performance.now();

  const rawCorpus = JSON.parse(fs.readFileSync(CORPUS_PATH, 'utf8'));
  const corpus = rawCorpus.map((h) => ({
    viet: h.v || '',
    ethnic: h.x || '',
    vov4Variant: h.b || undefined,
    pronunciation: h.p || undefined,
    driveId: h.a || undefined,
    exampleViet: h.ev || undefined,
    exampleEthnic: h.ex || undefined
  }));

  const benchmark = JSON.parse(fs.readFileSync(BENCHMARK_PATH, 'utf8'));

  const server = await createServer({
    root: REPO_ROOT,
    server: { middlewareMode: true },
    appType: 'custom',
    logLevel: 'silent'
  });

  try {
    const { translateText, getCorpusIndex } = await server.ssrLoadModule('/src/services/translation.service.ts');
    const { decodeTextWithViterbi } = await server.ssrLoadModule('/src/services/translation/viterbi-decoder.ts');

    // Warm the cached corpus index so per-query timings measure pure translation latency
    const warmStart = performance.now();
    translateText('chào', 'viet_to_ethnic', corpus);
    const indexWarmupMs = roundNum(performance.now() - warmStart, 2);

    const corpusMaps = buildCorpusMaps(corpus);

    // 1. Full Corpus Round-Trip Audit
    const v2eAudit = auditRoundTripDirection('viet_to_ethnic', corpus, corpusMaps, translateText);
    const e2vAudit = auditRoundTripDirection('ethnic_to_viet', corpus, corpusMaps, translateText);

    // 2. Bilingual Sentence Evaluation (all unique clean ev <-> ex pairs)
    const cleanPairs = extractCleanBilingualPairs(corpus);
    const v2eSentences = evaluateBilingualSentences(cleanPairs, 'viet_to_ethnic', corpus, translateText);
    const e2vSentences = evaluateBilingualSentences(cleanPairs, 'ethnic_to_viet', corpus, translateText);

    // 3. Golden Benchmark
    const goldenReport = evaluateGoldenBenchmark(benchmark, corpus, translateText);

    // 4. Zero-TM Viterbi Novel Sentence Evaluation & Latency
    const novelViterbiEval = evaluateNovelSentenceLatencyAndCoverage(
      cleanPairs,
      corpus,
      translateText,
      decodeTextWithViterbi,
      getCorpusIndex
    );

    const report = {
      meta: {
        corpusEntries: corpus.length,
        indexWarmupMs,
        totalRuntimeMs: roundNum(performance.now() - totalStart, 2)
      },
      roundTripAudit: {
        vietToEthnic: v2eAudit,
        ethnicToViet: e2vAudit
      },
      bilingualSentences: {
        totalPairs: cleanPairs.length,
        vietToEthnic: v2eSentences,
        ethnicToViet: e2vSentences
      },
      goldenBenchmark: goldenReport,
      novelViterbiEval
    };

    if (outputJson) {
      process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
    } else {
      process.stdout.write(formatMarkdownReport(report));
    }
  } finally {
    await server.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
