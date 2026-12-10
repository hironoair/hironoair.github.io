#!/usr/bin/env node
/*
 * Hirono Intelligence — automatic evaluation (no model, no network).
 * Compares V5 (keyword retrieval → always one generation) with V5.1 (cognitive
 * controller) on eval/cases.json: routing, retrieval recall, zero-model answer
 * content, abstention, model calls, prompt size and pipeline latency; and runs
 * the verifier on labelled synthetic answers.
 * Generation quality itself is NOT measured here — use ?eval=1 on a real device
 * plus eval/human-rubric.md.
 *
 * Usage: node scripts/eval-intelligence.mjs [--check] [--quiet]
 */
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const T = require(path.join(ROOT, 'intelligence-text.js'));
const R = require(path.join(ROOT, 'intelligence-retrieval.js'));
const M = require(path.join(ROOT, 'intelligence-mind.js'));
const V = require(path.join(ROOT, 'intelligence-verify.js'));
const read = p => fs.readFileSync(path.join(ROOT, p), 'utf8');
const args = process.argv.slice(2);

const kb = JSON.parse(read('knowledge/kb.json'));
const cases = JSON.parse(read('eval/cases.json'));
const wctx = vm.createContext({module: {exports: {}}, URL});
vm.runInContext(read('navigator-web.js'), wctx);
const web = wctx.module.exports.merged(JSON.parse(read('knowledge-seed.json')), JSON.parse(read('archive/web-index.json')));

// V5 baseline (unchanged legacy module)
const v5ctx = vm.createContext({window: {}, module: {exports: {}}, URL});
for (const p of ['config.js', 'data.js', 'shops-data.js', 'heritage-data.js', 'intelligence-knowledge.js']) vm.runInContext(read(p), v5ctx, {filename: p});
const K = v5ctx.module.exports, W = v5ctx.window;
const V5_INSTR_CHARS = 260; // length of the V5 system instruction (approx.)
const V5_LIVE = /営業中|今開|今やって|今日営業|明日営業|警報|避難|安全|放射線量|open now|currently open|warning|evacuat|radiation|safe to/i;
const v5corpus = {ja: K.corpus(W.HIRONO_DATA, W.HIRONO_SHOPS, W.HIRONO_HERITAGE, web, {documents: []}, W.HIRONO_CONFIG, 'ja'), en: K.corpus(W.HIRONO_DATA, W.HIRONO_SHOPS, W.HIRONO_HERITAGE, web, {documents: []}, W.HIRONO_CONFIG, 'en')};
function v5(q, lang, prior) {
  const rows = K.retrieve(v5corpus[lang], q, prior, 6).filter(r => r.kind !== 'reference').slice(0, 4);
  if (!rows.length) return {route: 'abstain', docs: [], llm: 0, promptChars: 0};
  if (V5_LIVE.test(q)) return {route: 'live', docs: rows.map(r => r.id), llm: 0, promptChars: 0};
  return {route: 'generate', docs: rows.map(r => r.id), llm: 1, promptChars: V5_INSTR_CHARS + K.evidence(rows, lang).length + q.length + 40};
}

const index = {ja: R.createIndex(kb, {lang: 'ja', extraUnits: R.webUnits(web, 'ja')}), en: R.createIndex(kb, {lang: 'en', extraUnits: R.webUnits(web, 'en')})};
const NO_DOC_ROUTES = new Set(['abstain', 'live', 'canned', 'clarify']);
const rows = [];
for (const c of cases.cases) {
  const lang = c.lang || 'ja';
  const mem = new M.Memory();
  let prior = '';
  for (const [ti, t] of (c.turns || [{q: c.q, expect: c.expect}]).entries()) {
    const e = t.expect || {};
    const t0 = process.hrtime.bigint();
    const turn = M.respond(t.q, {index: index[lang], memory: mem, lang});
    const ms = Number(process.hrtime.bigint() - t0) / 1e6;
    const docs = [...new Set([...(turn.evidence?.items || []).map(i => i.doc), ...(turn.retrieval?.hits || [])])];
    const text = turn.answer?.text || '';
    const routeOK = !e.route || e.route === turn.route;
    const docOK = !e.docs ? null : e.allDocs ? e.docs.every(d => docs.includes(d)) : e.docs.some(d => docs.includes(d));
    const containOK = !e.mustContain ? null : e.mustContain.every(s => text.includes(s));
    const b = v5(t.q, lang, prior);
    if (b.route === 'generate') prior = /^(?:それ|その|これ|この|もう少し|詳しく|続き|then|that|it|more|tell me more)/i.test(t.q) ? (prior + ' ' + t.q).slice(-500) : t.q;
    const v5DocOK = !e.docs ? null : e.allDocs ? e.docs.every(d => b.docs.includes(d)) : e.docs.some(d => b.docs.includes(d));
    const expectNoAnswer = ['abstain', 'live'].includes(e.route);
    const v5RouteOK = expectNoAnswer ? b.route === e.route : e.route === 'clarify' ? false : b.route === 'generate' || (e.route === 'abstain' && b.route === 'abstain');
    const promptChars = turn.prompt ? turn.prompt.messages.reduce((a, m) => a + m.content.length, 0) : 0;
    rows.push({id: c.id + (c.turns ? '.' + (ti + 1) : ''), cat: c.cat, lang, q: t.q, expect: e.route || '', route: turn.route, routeOK, docOK, containOK, llm: turn.llm, promptChars,
      promptTokens: turn.prompt ? T.estimateTokens(turn.prompt.messages.map(m => m.content).join('')) : 0, ms: +ms.toFixed(2),
      v5: {route: b.route, routeOK: v5RouteOK, docOK: v5DocOK, llm: b.llm, promptChars: b.promptChars}, answer: text.slice(0, 160)});
    mem.update(turn, turn.answer);
  }
}

// verifier on labelled synthetic answers
const vrows = [];
for (const v of cases.verification || []) {
  const items = v.docs.map((d, i) => { const u = index.ja.unitFor(d); return {n: i + 1, title: u.title, text: u.text, full: u.text}; });
  const r = V.verifyAnswer(v.answer, items, {lang: 'ja', route: /考察/.test(v.answer) && !/\[\d\]/.test(v.answer) ? 'reason' : 'generate'});
  const ok = r.ok === v.ok && (!v.hedge || r.restoredHedges > 0);
  vrows.push({id: v.id, expected: v.ok, got: r.ok, ok, issues: r.issues, text: r.text.slice(0, 120)});
}

// phone profile: same cases with the smaller evidence budget used on mobile
const liteSizes = [];
for (const c of cases.cases) {
  const lang = c.lang || 'ja', mem = new M.Memory();
  for (const t of c.turns || [{q: c.q}]) { const turn = M.respond(t.q, {index: index[lang], memory: mem, lang, device: {tier: 'lite', evidenceChars: 1300, maxTokensScale: 0.8, timeoutMs: 120000}}); if (turn.prompt) liteSizes.push(turn.prompt.messages.reduce((a, m) => a + m.content.length, 0)); mem.update(turn, turn.answer); }
}

/* ---------- summary ---------- */
const pct = (a, b) => b ? +(100 * a / b).toFixed(1) : null;
const cnt = (xs, f) => xs.filter(f).length;
const withDocs = rows.filter(r => r.docOK !== null), withContain = rows.filter(r => r.containOK !== null);
const lat = rows.map(r => r.ms).sort((a, b) => a - b);
const noAns = rows.filter(r => ['abstain', 'live'].includes(r.expect));
const shouldAnswer = rows.filter(r => r.expect && !['abstain', 'live', 'canned', 'clarify'].includes(r.expect));
const summary = {
  cases: rows.length,
  v51: {
    routeAccuracy: pct(cnt(rows, r => r.routeOK), rows.length),
    docRecall: pct(cnt(withDocs, r => r.docOK), withDocs.length),
    zeroModelAnswerContent: pct(cnt(withContain, r => r.containOK), withContain.length),
    abstainOrLiveCorrect: pct(cnt(noAns, r => r.route === r.expect), noAns.length),
    falseAbstain: cnt(shouldAnswer, r => r.route === 'abstain'),
    modelCalls: rows.reduce((a, r) => a + r.llm, 0),
    zeroModelShare: pct(cnt(rows, r => r.llm === 0), rows.length),
    avgPromptChars: Math.round(rows.filter(r => r.llm).reduce((a, r) => a + r.promptChars, 0) / Math.max(1, cnt(rows, r => r.llm))),
    totalPromptChars: rows.reduce((a, r) => a + r.promptChars, 0),
    avgPromptTokensEst: Math.round(rows.filter(r => r.llm).reduce((a, r) => a + r.promptTokens, 0) / Math.max(1, cnt(rows, r => r.llm))),
    pipelineMsMedian: lat[Math.floor(lat.length / 2)], pipelineMsP95: lat[Math.floor(lat.length * 0.95)]
  },
  v5: {
    routeAccuracyComparable: pct(cnt(rows, r => r.v5.routeOK), rows.length),
    docRecall: pct(cnt(withDocs, r => r.v5.docOK), withDocs.length),
    abstainOrLiveCorrect: pct(cnt(noAns, r => r.v5.route === r.expect), noAns.length),
    modelCalls: rows.reduce((a, r) => a + r.v5.llm, 0),
    avgPromptChars: Math.round(rows.filter(r => r.v5.llm).reduce((a, r) => a + r.v5.promptChars, 0) / Math.max(1, cnt(rows, r => r.v5.llm))),
    totalPromptChars: rows.reduce((a, r) => a + r.v5.promptChars, 0)
  },
  verifier: {cases: vrows.length, correct: cnt(vrows, r => r.ok)},
  lite: {avgPromptChars: Math.round(liteSizes.reduce((a, b) => a + b, 0) / Math.max(1, liteSizes.length))}
};
const byCat = {};
for (const r of rows) { const b = byCat[r.cat] = byCat[r.cat] || {n: 0, route: 0, v5route: 0}; b.n++; if (r.routeOK) b.route++; if (r.v5.routeOK) b.v5route++; }

const md = ['# Hirono Intelligence — automatic evaluation', '', 'Measured with `node scripts/eval-intelligence.mjs` (Node, no model). Generation quality, speed on phones and memory are **not** measured here.', '',
  '| metric | V5 | V5.1 |', '|---|---|---|',
  `| route accuracy (V5: comparable paths only) | ${summary.v5.routeAccuracyComparable}% | ${summary.v51.routeAccuracy}% |`,
  `| retrieval recall (gold record in evidence) | ${summary.v5.docRecall}% | ${summary.v51.docRecall}% |`,
  `| correct abstain / live refusal | ${summary.v5.abstainOrLiveCorrect}% | ${summary.v51.abstainOrLiveCorrect}% |`,
  `| model calls for ${rows.length} turns | ${summary.v5.modelCalls} | ${summary.v51.modelCalls} |`,
  `| avg prompt size when the model runs (chars) | ${summary.v5.avgPromptChars} | ${summary.v51.avgPromptChars} (≈${summary.v51.avgPromptTokensEst} tokens est.) |`,
  `| total prompt chars the model must prefill for the whole set | ${summary.v5.totalPromptChars} | ${summary.v51.totalPromptChars} |`,
  `| avg prompt chars on the phone profile ("lite") | – | ${summary.lite.avgPromptChars} |`,
  `| zero-model answers containing required facts | – | ${summary.v51.zeroModelAnswerContent}% |`,
  `| answerable questions wrongly abstained | – | ${summary.v51.falseAbstain} |`,
  `| pipeline latency median / p95 (ms, desktop Node) | – | ${summary.v51.pipelineMsMedian} / ${summary.v51.pipelineMsP95} |`,
  `| verifier on labelled answers | – | ${summary.verifier.correct}/${summary.verifier.cases} |`, '',
  '## By category (route correct)', '', '| category | n | V5 | V5.1 |', '|---|---|---|---|',
  ...Object.entries(byCat).map(([k, b]) => `| ${k} | ${b.n} | ${b.v5route} | ${b.route} |`), '',
  '## Failures', '', ...rows.filter(r => !r.routeOK || r.docOK === false || r.containOK === false).map(r => `- ${r.id} 「${r.q}」 expected ${r.expect || '-'}, got ${r.route}; docs ${r.docOK}; content ${r.containOK} — ${r.answer.replace(/\n/g, ' ')}`),
  ...vrows.filter(r => !r.ok).map(r => `- verifier ${r.id}: expected ${r.expected}, got ${r.got} (${r.issues.join(', ')})`), ''];
fs.mkdirSync(path.join(ROOT, 'eval'), {recursive: true});
fs.writeFileSync(path.join(ROOT, 'eval/report.md'), md.join('\n'));
fs.writeFileSync(path.join(ROOT, 'eval/report.json'), JSON.stringify({summary, byCat, rows, verification: vrows}, null, 1) + '\n');
if (!args.includes('--quiet')) console.log(md.join('\n'));

if (args.includes('--check')) {
  const gates = [['route accuracy', summary.v51.routeAccuracy, 90], ['doc recall', summary.v51.docRecall, 90], ['zero-model content', summary.v51.zeroModelAnswerContent, 90], ['abstain/live', summary.v51.abstainOrLiveCorrect, 100], ['verifier', pct(summary.verifier.correct, summary.verifier.cases), 90]];
  const failed = gates.filter(([, v, min]) => v === null || v < min);
  if (summary.v51.falseAbstain > 0) failed.push(['false abstain', summary.v51.falseAbstain, 0]);
  if (failed.length) { console.error('Evaluation gates failed:', failed.map(([k, v, m]) => `${k} ${v} < ${m}`).join('; ')); process.exit(1); }
  console.log('Evaluation gates passed');
}
