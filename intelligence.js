'use strict';
/*
 * Hirono Intelligence V5.1 — page controller (AI tab only).
 * Consent → model download in a worker. Questions go through HironoMind:
 * most are answered symbolically with no model call; explanations/comparisons
 * use one bounded generation that is verified claim by claim before display.
 * Conversation state lives only in memory and is discarded on clear/stop/pagehide.
 */
(() => {
  const $ = id => document.getElementById(id);
  const K = window.HironoIntelligenceKnowledge, R = window.HironoRetrieval, M = window.HironoMind;
  let lang = /^ja(?:-|$)/i.test(navigator.languages?.[0] || navigator.language || '') ? 'ja' : 'en';
  try { const v = localStorage.getItem('hirono-lang'); if (['ja', 'en'].includes(v)) lang = v; } catch {}
  const tr = (a, b) => lang === 'ja' ? a : b;
  let worker = null, state = 'idle', compatible = false, adapterInfo = null, turnId = 0, current = null;
  let kb = null, web = null, index = null, loaded = false, loadPromise = null, legacy = false;
  let libraryUnits = [], libraryState = 'pending';
  const memory = new M.Memory();
  const pending = new Map(); // generation id → {resolve, onPartial}
  const metrics = [];        // page-local measurements (eval mode); never sent anywhere

  /* ---------- crash sentinel: iOS Safari may reload the tab under memory pressure without any JS error ---------- */
  const SENT = 'hirono-ai-inflight', CRASH = 'hirono-ai-crashes';
  const ss = {get: k => { try { return sessionStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { sessionStorage.setItem(k, v); } catch {} }, del: k => { try { sessionStorage.removeItem(k); } catch {} }};
  let crashes = +(ss.get(CRASH) || 0);
  if (ss.get(SENT)) { crashes++; ss.set(CRASH, String(crashes)); ss.del(SENT); }
  const inflight = phase => ss.set(SENT, phase + ':' + Date.now());
  const settled = () => ss.del(SENT);

  /* ---------- device profile (adaptive computation budget) ---------- */
  function deviceProfile() {
    const ua = navigator.userAgent || '';
    const mobile = navigator.userAgentData?.mobile ?? (/Android|iPhone|iPad|iPod|Mobile/i.test(ua) || (navigator.maxTouchPoints > 1 && /Macintosh/.test(ua)));
    const mem = navigator.deviceMemory || (mobile ? 4 : 8);
    let tier = !mobile && mem >= 8 ? 'full' : 'lite';
    if (crashes >= 1) tier = 'safe';
    const P = {full: {ctx: 4096, evidenceChars: 2200, maxTokensScale: 1, timeoutMs: 90000}, lite: {ctx: 2048, evidenceChars: 1300, maxTokensScale: 0.8, timeoutMs: 120000}, safe: {ctx: 1536, evidenceChars: 850, maxTokensScale: 0.6, timeoutMs: 120000}}[tier];
    return {tier, mobile, mem, maxBufferSize: adapterInfo?.maxBufferSize || 0, ...P};
  }
  let device = deviceProfile();

  const status = s => { $('hi-status').textContent = s; };
  function ui() {
    const idle = state === 'idle', ready = state === 'ready', loading = state === 'loading', asking = state === 'asking', deleting = state === 'deleting';
    $('hi-enable').disabled = !idle || !compatible || !$('hi-consent').checked || crashes >= 2;
    $('hi-consent').disabled = !idle;
    $('hi-cancel').hidden = !loading;
    $('hi-unload').hidden = !(ready || asking);
    $('hi-delete').disabled = loading || asking || deleting;
    $('hi-progress').hidden = !loading;
    $('hi-chat').hidden = !(ready || asking);
    $('hi-send').disabled = !ready;
    $('hi-stop').hidden = !asking;
    $('hi-clear').disabled = asking;
    $('hi-question').disabled = !ready;
    document.querySelectorAll('#hi-suggestions button, .hi-clarify button').forEach(b => { b.disabled = !ready; });
  }
  function labels() {
    document.documentElement.lang = lang;
    document.querySelectorAll('[data-ja]').forEach(x => { x.textContent = x.dataset[lang]; });
    $('lang').textContent = tr('EN', '日本語');
    $('hi-question').placeholder = tr('広野町の歴史や芸術について…', 'Ask about Hirono’s history or art…');
    compatText();
    const sug = tr(['酉小屋と現代アートの関係は？', '一番古いお寺は？', 'Roy Taroの作品は？', '下北迫地蔵尊はなぜ建てられた？'], ['How does Torigoya relate to contemporary art?', 'Which temple is the oldest?', 'Works by Roy Taro', 'Why was Shimokitaba Jizō built?']);
    $('hi-suggestions').replaceChildren(...sug.map(s => { const b = document.createElement('button'); b.type = 'button'; b.textContent = s; b.onclick = () => ask(s); return b; }));
    renderKnowledge();
    ui();
  }
  function compatText() {
    let t;
    if (crashes >= 2) t = tr('この端末ではAIの実行中にページが再読み込みされました。メモリ不足の可能性があるため、この画面では生成AIを停止しています。軽量版V4をご利用ください。', 'The page reloaded while the AI was running on this device (likely memory pressure). Generative AI is disabled for this session; please use V4.');
    else if (crashes === 1) t = tr('前回、AIの実行中にページが再読み込みされました。省メモリ設定で再試行できます。', 'The page reloaded during the last AI run. You can retry with a low-memory profile.');
    else if (compatible) t = tr('WebGPU対応を確認しました。実際の動作は端末のメモリ等に依存します。', 'WebGPU available. Actual operation depends on device memory and other limits.');
    else t = tr('WebGPU対応状況を確認中、または非対応です。', 'Checking WebGPU, or this browser is unsupported.');
    $('hi-compat').textContent = t + (compatible && crashes < 2 ? tr('（実行プロファイル：', ' (profile: ') + device.tier + tr('）', ')') : '');
  }
  function kill() {
    if (worker) { worker.terminate(); worker = null; }
    for (const p of pending.values()) p.resolve({text: '', cancelled: true});
    pending.clear(); current = null; state = 'idle'; settled(); ui();
  }
  async function check() {
    try {
      const a = await navigator.gpu?.requestAdapter();
      compatible = !!a && a.features.has('shader-f16');
      if (a) adapterInfo = {maxBufferSize: a.limits.maxBufferSize, maxStorageBufferBindingSize: a.limits.maxStorageBufferBindingSize};
      device = deviceProfile();
      if (!compatible) $('hi-compat').textContent = tr('この端末は必要なWebGPU（shader-f16）に対応していません。V4をご利用ください。', 'Required WebGPU (shader-f16) is unavailable. Use V4 instead.');
      else compatText();
    } catch { compatible = false; $('hi-compat').textContent = tr('WebGPUを利用できません。', 'WebGPU unavailable.'); }
    ui();
  }

  /* ---------- knowledge ---------- */
  async function getJSON(url, limit = 3_000_000) {
    try { const r = await fetch(url, {credentials: 'omit', cache: 'no-cache'}); if (!r.ok) return null; const t = await r.text(); return t.length <= limit ? JSON.parse(t) : null; } catch { return null; }
  }
  // Knowledge Library v1.0: gzip-compressed V5.1 extraUnits, no new model or user-data storage.
  async function getLibrary() {
    try {
      const r = await fetch('knowledge/library-units.json.gz', {credentials: 'omit', cache: 'no-cache'});
      if (!r.ok) throw new Error('Library HTTP ' + r.status);
      const bytes = new Uint8Array(await r.arrayBuffer());
      if (bytes.length > 2_000_000) throw new Error('Library size limit');
      const raw = bytes[0] === 31 && bytes[1] === 139
        ? await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).text()
        : new TextDecoder('utf-8', {fatal: true}).decode(bytes);
      if (raw.length > 3_000_000) throw new Error('Library decoded size limit');
      const rows = JSON.parse(raw);
      if (!Array.isArray(rows) || rows.length !== 782 || new Set(rows.map(u => u.id)).size !== 782 ||
          rows.some(u => !u || !/^HIR-/.test(u.id) || !['ja','en'].includes(u.lang) || typeof u.text !== 'string' ||
            typeof u.sourceLabel !== 'string' || !u.library || u.kind !== 'editorial') ||
          rows.filter(u => u.lang === 'ja').length !== 391) throw new Error('Library schema mismatch');
      libraryState = 'ready';
      return rows.map(u => {
        const ja = u.lang === 'ja', c = u.library.confidence, e = u.library.epistemic_type;
        const caveat = c === 'recorded_in_repository_unrechecked' ? (ja ? '・既存記録、未再照合' : ' · repository record, not rechecked')
          : c === 'low_single_source' ? (ja ? '・単一資料、要確認' : ' · single source, verify')
          : c === 'not_available' ? (ja ? '・資料不足' : ' · insufficient documentation') : '';
        const label = e === 'documented_tradition' ? (ja ? '【伝承】' : '[Recorded tradition] ')
          : e === 'unknown' ? (ja ? '【不明】' : '[Unknown] ') : '';
        return {...u, sourceLabel: u.sourceLabel + caveat, text: label + u.text};
      });
    } catch (err) {
      libraryState = 'failed';
      console.warn('Hirono Knowledge Library unavailable; keeping existing sources.', err);
      return [];
    }
  }
  async function knowledge() {
    if (loadPromise) return loadPromise;
    loadPromise = (async () => {
      const [k, w, units] = await Promise.all([getJSON('knowledge/kb.json'), (async () => { try { return await window.HironoWebKnowledge?.load(); } catch { return null; } })(), getLibrary()]);
      libraryUnits = units;
      kb = k && k.version === 2 && Array.isArray(k.units) ? k : null;
      web = w;
      if (!kb) { // fallback: V5 runtime corpus (keeps the AI usable if the compiled index is missing)
        legacy = true;
        const editorial = await getJSON('knowledge/editorial.json', 1_000_000);
        kb = R.kbFromRows(K.corpus(window.HIRONO_DATA, window.HIRONO_SHOPS, window.HIRONO_HERITAGE, null, editorial?.version === 1 ? editorial : {documents: []}, window.HIRONO_CONFIG, lang));
      }
      loaded = true;
      rebuild();
    })();
    await loadPromise;
  }
  function rebuild() {
    if (!kb) return;
    index = R.createIndex(kb, {lang, preview: !!window.HIRONO_CONFIG?.preview, extraUnits: [...R.webUnits(web, lang), ...libraryUnits.filter(u => u.lang === lang)]});
    renderKnowledge();
  }
  function renderKnowledge() {
    $('hi-knowledge-count').textContent = loaded && index
      ? tr(`検索単位：${index.stats.units}件・概念${index.concepts.size}・関係${(kb.edges || []).length}${legacy ? '（簡易モード）' : ''}`, `Searchable units: ${index.stats.units}, concepts ${index.concepts.size}, relations ${(kb.edges || []).length}${legacy ? ' (fallback mode)' : ''}`)
      : tr('資料はAIの有効化後に読み込みます。', 'Sources load after enabling AI.');
    if (loaded && libraryState === 'ready') $('hi-knowledge-count').textContent += tr(' ／ Knowledge Library v1.0：391件（日英各391件）', ' / Knowledge Library v1.0: 391 units per language');
    if (loaded && libraryState === 'failed') $('hi-knowledge-count').textContent += tr(' ／ 追加ライブラリを読み込めませんでした。既存資料で動作しています。', ' / Additional library could not load; using existing sources.');
    $('hi-editorial').replaceChildren(...(kb?.docs || []).map(d => { const li = document.createElement('li'); li.textContent = d.title + ' — ' + d.source + (d.date ? ' · ' + d.date : ''); return li; }));
  }

  /* ---------- rendering ---------- */
  const BADGE = {
    canned: ['案内', 'Guide'], live: ['リアルタイム情報は対象外', 'No live data'], clarify: ['確認', 'Clarify'], direct: ['資料から直接回答', 'Direct from sources'], aggregate: ['資料を集計', 'Computed from sources'],
    extract: ['資料の抜粋', 'Source excerpt'], abstain: ['資料不足', 'Insufficient sources'], generate: ['生成・検証済み', 'Generated & checked'], synthesize: ['比較・検証済み', 'Compared & checked'], reason: ['事実＋考察', 'Facts + interpretation'], creative: ['創作', 'Creative']
  };
  const CONF = {high: ['確度：高', 'confidence: high'], medium: ['確度：中', 'confidence: medium'], low: ['確度：低', 'confidence: low']};
  function add(role, text, o = {}) {
    const box = document.createElement('div');
    box.className = 'hi-message ' + role + (o.draft ? ' draft' : '');
    if (role === 'assistant' && o.route) {
      const b = document.createElement('p'); b.className = 'hi-badge';
      b.textContent = tr(...(BADGE[o.route] || BADGE.generate)) + (o.confidence ? ' · ' + tr(...CONF[o.confidence]) : '');
      box.append(b);
    }
    for (const line of String(text || '').split('\n')) {
      if (!line.trim()) continue;
      const p = document.createElement('p');
      if (/^\s*(考察|解釈|Interpretation)\s*[:：]/.test(line)) p.className = 'hi-reflection';
      p.textContent = line;
      box.append(p);
    }
    for (const n of o.notes || []) { const p = document.createElement('p'); p.className = 'hi-note'; p.textContent = n; box.append(p); }
    if (o.clarify?.length) {
      const div = document.createElement('div'); div.className = 'hi-clarify';
      for (const c of o.clarify) { const b = document.createElement('button'); b.type = 'button'; b.textContent = c.label; b.onclick = () => ask(c.query); div.append(b); }
      box.append(div);
    }
    if (o.links?.length) {
      const ul = document.createElement('ul'); ul.className = 'hi-links';
      for (const l of o.links) { const li = document.createElement('li'); const a = document.createElement('a'); a.textContent = l.title; a.href = l.url; if (/^https:/.test(l.url)) { a.target = '_blank'; a.rel = 'noopener noreferrer'; } li.append(a); ul.append(li); }
      box.append(ul);
    }
    const items = o.items || [];
    if (items.length) {
      const details = document.createElement('details');
      const sum = document.createElement('summary');
      sum.textContent = tr('参照資料（' + items.length + '件）', 'Sources (' + items.length + ')');
      details.append(sum);
      for (const r of items) {
        const p = document.createElement('p');
        const a = document.createElement('a');
        a.textContent = '[' + r.n + '] ' + r.title;
        if (r.url) { a.href = r.url; if (/^https:/.test(r.url)) { a.target = '_blank'; a.rel = 'noopener noreferrer'; } }
        const lab = document.createElement('span'); lab.className = 'hi-label'; lab.textContent = ' 〔' + r.label + '〕 ';
        p.append(a, lab, document.createTextNode(r.text));
        details.append(p);
      }
      box.append(details);
    }
    $('hi-log').append(box);
    $('hi-log').scrollTop = $('hi-log').scrollHeight;
    return box;
  }

  /* ---------- worker ---------- */
  function startWorker() {
    const w = new Worker('intelligence-worker.js?v=51', {type: 'module'});
    worker = w;
    w.onmessage = ({data: m}) => {
      if (w !== worker) return;
      if (m.type === 'progress' && state === 'loading') { $('hi-progress').value = m.progress; status(tr('モデル取得・初期化：', 'Model retrieval / initialization: ') + Math.round(m.progress * 100) + '%'); }
      if (m.type === 'probe' && (!m.gpu || !m.f16)) status(tr('このブラウザではワーカー内でWebGPUを利用できないため、モデルを取得せずに中止しました。V4をご利用ください。', 'WebGPU is not available inside a worker in this browser, so nothing was downloaded. Please use V4.'));
      if (m.type === 'ready') { state = 'ready'; settled(); $('hi-progress').value = 1; status(tr('生成AIが利用できます。', 'Local AI is ready.') + ' (ctx ' + m.ctx + ')'); ui(); }
      if (m.type === 'deleted') { kill(); $('hi-consent').checked = false; status(tr('モデルキャッシュを削除しました。ブラウザの一時キャッシュが残る場合があります。', 'Model cache deleted. Temporary browser caches may remain.')); ui(); }
      if (m.type === 'partial') pending.get(m.id)?.onPartial?.(m.text);
      if (m.type === 'answer') { const p = pending.get(m.id); pending.delete(m.id); settled(); p?.resolve(p.cancelled ? {...m, cancelled: true} : m); }
      if (m.type === 'error') {
        const p = m.id && pending.get(m.id); if (p) { pending.delete(m.id); settled(); p.resolve({text: '', error: m.message}); }
        if (m.action === 'ask' && /^(?:busy|not ready)$/.test(m.message)) return; // engine alive; the question is simply retried by the user
        const oom = /memory|out of memory|oom|device (?:was )?lost|load failed|allocation/i.test(m.message);
        const noGPU = /NO_WORKER_WEBGPU/.test(m.message);
        kill();
        status(noGPU ? tr('このブラウザではワーカー内でWebGPUを利用できません。V4をご利用ください。', 'WebGPU is unavailable inside a worker here. Please use V4.')
          : oom ? tr('端末のメモリが不足した可能性があります。省メモリ設定に切り替えました。再度有効にするか、V4をご利用ください。', 'The device may have run out of memory. Switched to a low-memory profile; enable again or use V4.')
            : tr('AIの処理に失敗しました。端末容量・対応状況・通信をご確認ください。', 'AI operation failed. Check device resources, compatibility and connection.') + ' ' + m.message);
        if (oom) { crashes = Math.max(crashes, 1); ss.set(CRASH, String(crashes)); device = deviceProfile(); compatText(); }
      }
    };
    w.onerror = () => { if (w !== worker) return; kill(); status(tr('AI実行環境を読み込めませんでした。V4をご利用ください。', 'Unable to load the AI runtime. Use V4.')); };
    return w;
  }
  function generate(prompt, onPartial) {
    return new Promise(resolve => {
      if (!worker) return resolve({text: '', error: 'no worker'});
      const id = ++turnId;
      pending.set(id, {resolve, onPartial});
      inflight('gen');
      worker.postMessage({type: 'ask', id, messages: prompt.messages, maxTokens: prompt.maxTokens, temperature: prompt.temperature, topP: prompt.topP, timeoutMs: prompt.timeoutMs});
      current = {id};
    });
  }

  async function enable() {
    if (state !== 'idle' || !compatible || !$('hi-consent').checked || crashes >= 2) return;
    device = deviceProfile();
    state = 'loading'; $('hi-progress').value = 0;
    status(tr('モデルの取得を開始します。', 'Starting model retrieval.')); ui();
    try { inflight('init'); startWorker().postMessage({type: 'init', ctx: device.ctx}); await knowledge(); }
    catch { kill(); status(tr('AIを起動できませんでした。', 'Could not start AI.')); }
  }

  /* ---------- one question ---------- */
  async function ask(q) {
    q = String(q || '').trim().slice(0, 600);
    if (!q || state !== 'ready') return;
    $('hi-question').value = '';
    add('user', q);
    state = 'asking'; ui();
    await knowledge();
    if (state !== 'asking' || !worker || !index) return;
    const t0 = performance.now();
    const turn = M.respond(q, {index, memory, lang, device});
    if (!turn.prompt) {
      const a = turn.answer;
      add('assistant', a.text, {route: turn.route, confidence: a.confidence, items: turn.evidence.items, clarify: turn.clarify, links: a.links, notes: turn.notes});
      memory.update(turn, a);
      metrics.push({q, route: turn.route, llm: 0, ms: Math.round(performance.now() - t0)});
      state = 'ready'; status(tr('生成AIが利用できます。', 'Local AI is ready.')); ui();
      return;
    }
    status(tr('端末内で回答を生成中…', 'Generating locally…'));
    const draft = add('assistant', '', {draft: true});
    const label = document.createElement('p'); label.className = 'hi-badge'; label.textContent = tr('下書き（資料との照合前）', 'Draft (not yet checked)');
    const body = document.createElement('p'); draft.append(label, body);
    const m = await generate(turn.prompt, text => { body.textContent = text; $('hi-log').scrollTop = $('hi-log').scrollHeight; });
    draft.remove();
    if (m.cancelled || state !== 'asking') { if (state === 'asking') { add('assistant', tr('回答生成を中止しました。', 'Generation cancelled.')); state = 'ready'; ui(); } return; }
    if (m.error) {
      add('assistant', tr('回答を生成できませんでした。軽量版V4または資料をご利用ください。', 'Generation failed. Use V4 or the source documents.'), {items: turn.evidence.items});
      if (worker && state === 'asking') { state = 'ready'; ui(); }
      return;
    }
    const final = M.finalize(turn, m.text, {lang, timedOut: m.timedOut});
    add('assistant', final.text, {route: final.grounded ? turn.route : 'extract', confidence: final.confidence, items: turn.evidence.items, notes: final.notes});
    memory.update(turn, final);
    metrics.push({q, route: turn.route, llm: 1, grounded: final.grounded, confidence: final.confidence, dropped: final.verification.dropped, promptChars: turn.prompt.messages.reduce((a, x) => a + x.content.length, 0), usage: m.usage, ms: Math.round(performance.now() - t0)});
    state = 'ready'; status(tr('生成AIが利用できます。', 'Local AI is ready.')); ui();
  }

  /* ---------- evaluation mode (?eval=1): runs eval/cases.json on this device; results stay on the page ---------- */
  async function evalMode() {
    const panel = document.createElement('section'); panel.className = 'hi-panel'; panel.id = 'hi-eval';
    const h = document.createElement('h2'); h.textContent = 'Evaluation (local only)';
    const run = document.createElement('button'); run.textContent = tr('評価セットを実行', 'Run evaluation set');
    const gen = document.createElement('label'); const cb = document.createElement('input'); cb.type = 'checkbox'; gen.append(cb, document.createTextNode(tr(' 生成も実行（モデル有効時）', ' include generation (model must be ready)')));
    const out = document.createElement('textarea'); out.rows = 10; out.style.width = '100%'; out.readOnly = true;
    panel.append(h, run, gen, out);
    $('knowledge').before(panel);
    run.onclick = async () => {
      await knowledge();
      const cases = (await getJSON('eval/cases.json'))?.cases || [];
      const results = [];
      for (const c of cases.filter(c => (c.lang || 'ja') === lang)) {
        const mem = new M.Memory();
        for (const t of c.turns || [{q: c.q}]) {
          const t0 = performance.now();
          const turn = M.respond(t.q, {index, memory: mem, lang, device});
          const r = {id: c.id, q: t.q, route: turn.route, llm: turn.llm, ms: Math.round(performance.now() - t0), promptChars: turn.prompt ? turn.prompt.messages.reduce((a, x) => a + x.content.length, 0) : 0};
          if (turn.prompt && cb.checked && state === 'ready') {
            const g = await generate(turn.prompt);
            const f = M.finalize(turn, g.text || '', {lang, timedOut: g.timedOut});
            Object.assign(r, {grounded: f.grounded, confidence: f.confidence, dropped: f.verification.dropped, usage: g.usage, text: f.text.slice(0, 400), totalMs: Math.round(performance.now() - t0)});
          } else if (turn.answer) r.text = turn.answer.text.slice(0, 200);
          mem.update(turn, turn.answer);
          results.push(r);
          out.value = JSON.stringify({device, results}, null, 1);
        }
      }
    };
  }

  /* ---------- events ---------- */
  $('lang').onclick = () => { lang = tr('en', 'ja'); try { localStorage.setItem('hirono-lang', lang); } catch {} memory.reset(); if (loaded) rebuild(); labels(); };
  $('hi-consent').onchange = ui;
  $('hi-enable').onclick = enable;
  $('hi-cancel').onclick = () => { kill(); status(tr('モデル取得を中止しました。一部のキャッシュが残る場合があります。', 'Retrieval cancelled. Partial cache may remain.')); };
  $('hi-unload').onclick = () => { kill(); memory.reset(); $('hi-log').replaceChildren(); status(tr('AIを停止しました。保存済みモデルは残ります。', 'AI stopped. Cached model remains.')); };
  $('hi-delete').onclick = () => {
    if (state === 'loading' || state === 'asking' || state === 'deleting') return;
    if (!confirm(tr('このAIモデルのキャッシュを削除しますか？', 'Delete this AI model cache?'))) return;
    kill(); state = 'deleting'; ui(); status(tr('モデルキャッシュを削除中…', 'Deleting model cache…'));
    try { startWorker().postMessage({type: 'delete'}); } catch { kill(); status(tr('削除できませんでした。ブラウザのサイトデータ設定から削除してください。', 'Could not delete. Use the browser’s site-data settings.')); }
  };
  $('hi-clear').onclick = () => { memory.reset(); $('hi-log').replaceChildren(); };
  // the worker answers promptly after interruptGenerate(); wait for it so the next question never races a busy engine
  $('hi-stop').onclick = () => { if (current) { const p = pending.get(current.id); if (p) p.cancelled = true; worker?.postMessage({type: 'stop'}); status(tr('回答生成を中止中…', 'Stopping generation…')); } };
  $('hi-form').onsubmit = e => { e.preventDefault(); ask($('hi-question').value); };
  window.addEventListener('pagehide', () => { kill(); memory.reset(); });
  window.addEventListener('pageshow', e => { if (e.persisted) { kill(); status(tr('モデルは停止しています。再度有効にしてください。', 'AI is stopped. Enable it again.')); } });
  labels();
  check();
  status(tr('モデルはまだ読み込まれていません。', 'The model is not loaded.'));
  if (/[?&]eval=1\b/.test(location.search)) evalMode();
  window.HironoIntelligenceDebug = {metrics, memory, get index() { return index; }, device: () => device};
})();
