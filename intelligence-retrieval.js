'use strict';
/*
 * Hirono Intelligence — hybrid retrieval, knowledge graph and evidence packing.
 * Runs on the main thread (milliseconds). The inverted index is built once per
 * language when the AI tab loads its knowledge; nothing is persisted.
 *
 *   lexical  : BM25 over script-aware bigrams (shared tokenizer)
 *   semantic : curated concept space with taxonomy expansion (cross-lingual)
 *   symbolic : entity linking + typed graph (fact / interpretation / association)
 *   fusion   : weighted reciprocal-rank fusion, MMR diversity, neighbour expansion
 */
(function (root, factory) {
  const api = factory(root.HironoText || (typeof require !== 'undefined' ? require('./intelligence-text.js') : null));
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.HironoRetrieval = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, T => {
  const GENERIC_CONCEPTS = new Set(['art', 'history', 'culture', 'heritage', 'environment', 'community', 'artist', 'air', 'landform', 'belief', 'time']);
  const FILLER_CONCEPT_ALIASES = new Set(['作品', '地域', '人々', '歴史', '文化', '自然', '時代', '記念']);
  // operational phrases consumed before concept matching (「営業時間」 is not the concept 「時間」)
  const SKIP_PHRASES = ['営業時間', '開館時間', '所要時間', '時間帯', '定休日', '営業日', '電話番号', '駐車場', '広野町', '福島県', '双葉郡', 'opening hours', 'business hours', 'phone number'];
  const PARTIAL_STOP = new Set(['広野町', 'ひろの', '広野', '福島県', '居酒屋', '精肉店', '金物店', '酒店', '観音堂', '神社', 'store', 'salon', 'shop', 'hirono', 'fukushima', 'futatsunuma', '二ツ沼']);

  function createIndex(kb, opts = {}) {
    const lang = opts.lang === 'en' ? 'en' : 'ja';
    const preview = opts.preview !== false;
    const concepts = new Map((kb.concepts || []).map(c => [c.id, c]));
    const entities = new Map((kb.entities || []).filter(e => preview || e.pub !== 'unverified').map(e => [e.id, e]));
    const allUnits = [...(kb.units || []), ...(opts.extraUnits || [])]
      .filter(u => u && u.text && (preview || u.pub !== 'unverified') && (!u.primary || entities.has(u.primary) || u.kind !== 'record' || u.type === 'fact'));
    const units = allUnits.filter(u => u.kind !== 'reference');
    const references = allUnits.filter(u => u.kind === 'reference');
    const byId = new Map(units.map(u => [u.id, u]));
    const docs = new Map();
    for (const u of units) {
      if (!docs.has(u.doc)) docs.set(u.doc, {});
      const d = docs.get(u.doc);
      if (!d[u.lang] || u.id.endsWith('-1') || u.id.endsWith('#' + u.lang)) d[u.lang] = d[u.lang] || u;
      (d.all = d.all || []).push(u);
    }

    /* ----- concept taxonomy ----- */
    const children = new Map();
    for (const c of concepts.values()) for (const b of c.broader || []) { if (!children.has(b)) children.set(b, []); children.get(b).push(c.id); }
    function closure(ids, {down = true} = {}) {
      const w = new Map();
      const put = (id, x) => { if (concepts.has(id) && (w.get(id) || 0) < x) w.set(id, x); };
      for (const id of ids) {
        put(id, 1);
        for (const b of concepts.get(id)?.broader || []) put(b, 0.3);
        if (down) for (const c of children.get(id) || []) { put(c, 0.7); for (const g of children.get(c) || []) put(g, 0.5); }
        for (const r of concepts.get(id)?.related || []) put(r.id, r.reviewed ? 0.4 : 0.2);
      }
      return w;
    }
    const unitConcepts = new Map();
    for (const u of units) {
      const w = new Map();
      for (const c of u.concepts || []) { w.set(c, 1); for (const b of concepts.get(c)?.broader || []) if (!w.has(b)) w.set(b, 0.4); }
      unitConcepts.set(u.id, w);
    }

    /* ----- lexicon for linking (longest match first, consuming) ----- */
    const lexicon = [];
    const conceptKeys = new Set();
    for (const c of concepts.values()) for (const a of c.aliases || []) { const k = T.fold(a); conceptKeys.add(k); lexicon.push({key: k, id: c.id, kind: 'concept', alias: a}); }
    const fullKeys = new Map();
    for (const e of entities.values()) for (const a of e.aliases || []) { const k = T.fold(a); fullKeys.set(k, (fullKeys.get(k) || new Set()).add(e.id)); lexicon.push({key: k, id: e.id, kind: 'entity', alias: a}); }
    // unique partial names: 「ふたば」 for 「お食事処ふたば」, 「下北迫」 for 「下北迫地蔵尊」
    const partial = new Map();
    for (const e of entities.values()) for (const a of e.aliases || []) {
      if (e.type === 'work') continue; // titles are phrases; only exact titles link
      const f = T.fold(a);
      const runs = [...f.matchAll(/[\p{Script=Han}々]{3,}|[\p{Script=Hiragana}ー]{3,}|[a-z][a-z0-9-]{3,}/gu)].map(m => m[0]);
      for (const sp of f.split(/[\s　・]+/)) if (sp.length >= 2 && sp !== f && /[\p{Script=Hiragana}]/u.test(sp)) runs.push(sp);
      for (const r of runs) {
        if (r === f || conceptKeys.has(r) || /^(?:の|お|ご)/.test(r) && r.length < 3) continue;
        if (!partial.has(r)) partial.set(r, new Set());
        partial.get(r).add(e.id);
      }
    }
    for (const [k, ids] of partial) if (ids.size === 1 && !fullKeys.has(k) && !PARTIAL_STOP.has(k)) lexicon.push({key: k, id: [...ids][0], kind: 'entity', alias: k, partial: true});
    for (const k of SKIP_PHRASES) lexicon.push({key: T.fold(k), id: '', kind: 'skip', alias: k});
    lexicon.sort((a, b) => b.key.length - a.key.length || (a.kind === 'entity' ? -1 : a.kind === 'skip' && b.kind !== 'entity' ? -1 : 1));

    function link(text) {
      let f = T.fold(text);
      const ents = [], cons = [];
      const seenE = new Set(), seenC = new Set();
      for (const it of lexicon) {
        if (!it.key || !f.includes(it.key)) continue;
        if (/^[a-z0-9 .'&-]+$/.test(it.key) && !new RegExp('(?<![a-z0-9])' + T.escapeRe(it.key) + '(?![a-z0-9])').test(f)) continue;
        if (it.kind === 'entity' && !seenE.has(it.id)) {
          // homonyms (facility 「ひろの未来館」 and heritage 「ひろの未来館」) are all kept; consumers pick by type/graph
          for (const id of [it.id, ...(fullKeys.get(it.key) || [])]) if (!seenE.has(id)) { seenE.add(id); ents.push({id, alias: it.alias, partial: !!it.partial}); }
        }
        if (it.kind === 'concept' && !seenC.has(it.id)) { seenC.add(it.id); cons.push({id: it.id, alias: it.alias, filler: FILLER_CONCEPT_ALIASES.has(it.alias)}); }
        f = f.split(it.key).join(' \u0000 ');
      }
      return {entities: ents, concepts: cons};
    }

    /* ----- inverted index (document expansion with concept + entity labels in both languages) ----- */
    const postings = new Map(), lens = new Map();
    for (const u of units) {
      const exp = [...(u.concepts || []).map(c => concepts.get(c)).filter(Boolean).flatMap(c => [c.ja, c.en]),
        ...(u.entities || []).map(id => entities.get(id)).filter(Boolean).flatMap(e => [e.ja, e.en])].join(' ');
      const toks = T.tokens(u.title + ' ' + u.text + ' ' + exp);
      lens.set(u.id, toks.length);
      const tf = new Map();
      for (const t of toks) tf.set(t, (tf.get(t) || 0) + 1);
      for (const [t, n] of tf) { if (!postings.has(t)) postings.set(t, []); postings.get(t).push([u.id, n]); }
    }
    const N = units.length || 1;
    const avgLen = [...lens.values()].reduce((a, b) => a + b, 0) / N || 1;
    const idf = t => { const df = postings.get(t)?.length || 0; return Math.log(1 + (N - df + 0.5) / (df + 0.5)); };
    function bm25(qtoks) {
      const s = new Map();
      for (const t of new Set(qtoks)) {
        const p = postings.get(t);
        if (!p) continue;
        const w = idf(t);
        for (const [id, tf] of p) s.set(id, (s.get(id) || 0) + w * (tf * 2.2) / (tf + 1.2 * (0.25 + 0.75 * lens.get(id) / avgLen)));
      }
      return s;
    }

    /* ----- graph ----- */
    const out = new Map(), inn = new Map();
    for (const [s, p, o, status, unit] of kb.edges || []) {
      if (!out.has(s)) out.set(s, []); out.get(s).push({p, o, status, unit});
      if (!inn.has(o)) inn.set(o, []); inn.get(o).push({p, s, status, unit});
    }
    const assoc = new Map();
    for (const [a, , b, , , pmi] of kb.associations || []) { for (const [x, y] of [[a, b], [b, a]]) { if (!assoc.has(x)) assoc.set(x, []); assoc.get(x).push({id: y, pmi}); } }
    function factNeighbors(id) {
      const r = new Set();
      for (const e of out.get(id) || []) if (e.status === 'fact') r.add(e.o);
      for (const e of inn.get(id) || []) if (e.status === 'fact') r.add(e.s);
      return [...r];
    }
    /** Entities that belong to a concept (via graph category/theme edges or record tags). */
    function members(conceptId, type) {
      const ids = new Set(), want = closure([conceptId]);
      for (const [cid, w] of want) if (w >= 0.5) {
        for (const e of inn.get(cid) || []) if (e.status === 'fact' && entities.has(e.s)) ids.add(e.s);
        for (const u of units) if (u.kind === 'record' && u.primary && (u.concepts || []).includes(cid) && u.lang === 'ja') ids.add(u.primary);
      }
      return [...ids].filter(id => !type || entities.get(id)?.type === type).sort();
    }
    /** Breadth-first path between two nodes over fact/interpretation edges and shared concepts (≤ depth). */
    function path(a, b, depth = 3) {
      const prev = new Map([[a, null]]);
      let frontier = [a];
      for (let d = 0; d < depth && frontier.length; d++) {
        const next = [];
        for (const n of frontier) {
          const adj = [...(out.get(n) || []).map(e => ({to: e.o, e: [n, e.p, e.o, e.status, e.unit]})), ...(inn.get(n) || []).map(e => ({to: e.s, e: [e.s, e.p, n, e.status, e.unit]}))];
          for (const {to, e} of adj) if (!prev.has(to)) { prev.set(to, e); if (to === b) { const p = []; let x = b; while (prev.get(x)) { const ed = prev.get(x); p.unshift(ed); x = ed[0] === x ? ed[2] : ed[0]; } return p; } next.push(to); }
        }
        frontier = next;
      }
      return null;
    }
    /** Concepts shared by the records of several entities/concepts — the symbolic part of comparison. */
    function profile(id) {
      if (concepts.has(id)) {
        const w = new Map([[id, 1]]);
        for (const m of members(id)) for (const c of recordConcepts(m)) w.set(c, (w.get(c) || 0) + 0.5);
        return w;
      }
      const w = new Map();
      for (const c of recordConcepts(id)) w.set(c, 1);
      for (const n of factNeighbors(id)) { if (concepts.has(n)) w.set(n, Math.max(w.get(n) || 0, 1)); else for (const c of recordConcepts(n)) w.set(c, Math.max(w.get(c) || 0, 0.5)); }
      for (const u of units) if (u.kind === 'editorial' && (u.entities || []).includes(id)) for (const c of u.concepts || []) w.set(c, Math.max(w.get(c) || 0, 0.6));
      return w;
    }
    function recordConcepts(id) {
      const u = docs.get(id)?.ja || docs.get(id)?.[lang] || docs.get(id)?.en;
      return u ? (u.concepts || []) : [];
    }
    function compare(ids) {
      const profs = ids.map(profile);
      const expand = p => { const m = new Map(p); for (const [c, w] of p) for (const b of concepts.get(c)?.broader || []) if (!m.has(b)) m.set(b, w * 0.6); return m; };
      const ex = profs.map(expand);
      const shared = [...ex[0].keys()].filter(c => ex.every(p => p.has(c))).map(c => ({id: c, score: Math.min(...ex.map(p => p.get(c))), direct: profs.every(p => p.has(c))}))
        .sort((x, y) => (y.direct - x.direct) || y.score - x.score).slice(0, 6);
      const distinct = profs.map(p => [...p.keys()].filter(c => !profs.every(q => q.has(c))).slice(0, 4));
      const interpretive = [];
      for (const c of ids.filter(i => concepts.has(i))) for (const r of concepts.get(c).related || []) interpretive.push({from: c, to: r.id, reviewed: r.reviewed});
      return {shared, distinct, interpretive};
    }

    /* ----- search ----- */
    function search(query, o = {}) {
      const q = String(query || '');
      const linked = o.linked || link(q);
      const qEnt = (o.entities || linked.entities.map(e => e.id)).filter(id => entities.has(id));
      const qCon = (o.concepts || linked.concepts.filter(c => !c.filler).map(c => c.id)).filter(id => concepts.has(id));
      const qtoks = T.contentTokens(q);
      const k = o.k || 4;

      const lex = bm25(qtoks);
      const qw = closure(qCon);
      const con = new Map();
      if (qw.size) for (const u of units) {
        const uw = unitConcepts.get(u.id);
        let s = 0;
        for (const [c, w] of qw) if (uw.has(c)) s += w * uw.get(c);
        if (s) con.set(u.id, s / Math.sqrt(1 + uw.size * 0.25));
      }
      const ent = new Map();
      for (const e of qEnt) {
        const near = new Set(factNeighbors(e));
        for (const u of units) {
          let s = 0;
          if (u.primary === e) s = 3; else if ((u.entities || []).includes(e)) s = 1.5; else if (u.primary && near.has(u.primary)) s = o.intent === 'fact' ? 0.4 : 1;
          if (s) ent.set(u.id, Math.max(ent.get(u.id) || 0, s));
        }
      }
      // time constraint: boost units whose years fall in the asked period/year
      const time = new Map();
      if (o.period || (o.years && o.years.length)) for (const u of units) {
        const ys = u.years || [];
        const hit = ys.some(y => (o.period && y >= o.period.from && y <= o.period.to) || (o.years || []).includes(y));
        if (hit) time.set(u.id, 1);
      }
      const lists = [[lex, 1], [con, 0.8], [ent, 1.4], [time, 0.6]];
      const fused = new Map();
      for (const [m, w] of lists) {
        const ranked = [...m.entries()].sort((a, b) => b[1] - a[1]);
        ranked.forEach(([id], r) => fused.set(id, (fused.get(id) || 0) + w / (20 + r)));
      }
      // Semantic reranking is bounded to independently retrieved candidates; it cannot create evidence.
      if (!qEnt.length && !o.years?.length && !o.period && o.semanticScores instanceof Map && fused.size) {
        for (const [id,s] of fused) {
          const sim=o.semanticScores.get(id);
          if(Number.isFinite(sim)&&sim>=0.43)fused.set(id,s*(1+0.22*Math.min(1,(sim-0.43)/0.57)));
        }
      }
      // preferred entity types (e.g. 「お店」→ shop, 「作品」→ work)
      if (o.types && o.types.length) for (const [id, s] of fused) { const u = byId.get(id); if (u && (o.types.includes(u.type) || (u.kind === 'editorial' && o.types.includes('text')))) fused.set(id, s * 1.5); else if (u && u.kind === 'record') fused.set(id, s * 0.6); }
      // collapse to documents; keep best unit, evidence uses answer-language variant
      const byDoc = new Map();
      for (const [id, s] of fused) { const u = byId.get(id); const cur = byDoc.get(u.doc); if (!cur || s > cur.score) byDoc.set(u.doc, {doc: u.doc, score: s, matched: u}); }
      let ranked = [...byDoc.values()].sort((a, b) => b.score - a.score || a.doc.localeCompare(b.doc));
      // entity-focused questions: keep only records connected to the named entity (graph, concept or text), not lexical look-alikes
      if (o.focus && qEnt.length) {
        const maxCon = Math.max(0, ...con.values());
        ranked = ranked.filter(r => ent.has(r.matched.id) || r.matched.kind === 'editorial' || (con.get(r.matched.id) || 0) >= 0.5 * maxCon && maxCon > 0);
      }
      // neighbour expansion for exploratory intents (multi-hop recall without query embeddings)
      if (o.expand && ranked.length) {
        const have = new Set(ranked.slice(0, k).map(r => r.doc));
        for (const r of ranked.slice(0, 2)) for (const nid of kb.neighbors?.[r.matched.id] || []) {
          const nu = byId.get(nid);
          if (nu && !have.has(nu.doc)) { have.add(nu.doc); ranked.push({doc: nu.doc, score: r.score * 0.5, matched: nu, via: r.doc}); }
        }
        ranked.sort((a, b) => b.score - a.score || a.doc.localeCompare(b.doc));
      }
      // must-include: each explicitly named entity gets its own record (comparisons, multi-entity questions)
      const top = [];
      for (const e of qEnt) { const r = ranked.find(x => x.doc === e); if (r && !top.includes(r)) top.push(r); }
      // MMR diversity on concept overlap
      const sim = (a, b) => { const A = new Set(a.matched.concepts || []), B = new Set(b.matched.concepts || []); const i = [...A].filter(x => B.has(x)).length; return i / Math.max(1, Math.min(A.size, B.size)); };
      const maxScore = ranked[0]?.score || 1;
      while (top.length < k && top.length < ranked.length) {
        let best = null, bestV = -Infinity;
        for (const r of ranked) { if (top.includes(r)) continue; const v = 0.75 * r.score / maxScore - 0.25 * Math.max(0, ...top.map(t => sim(r, t))); if (v > bestV) { bestV = v; best = r; } }
        if (!best || best.score < maxScore * (o.minRatio ?? 0.18)) break;
        top.push(best);
      }
      const hits = top.map(r => ({...r, unit: unitFor(r.doc, r.matched)}));

      // evidence strength (metacognitive signal for abstention)
      const known = qtoks.filter(t => postings.has(t));
      const oov = qtoks.length ? 1 - known.length / qtoks.length : 1;
      const topUnits = hits.slice(0, 3).map(h => h.matched.id);
      const idfSum = [...new Set(qtoks)].reduce((a, t) => a + idf(t), 0) || 1;
      const covered = [...new Set(qtoks)].filter(t => (postings.get(t) || []).some(([id]) => topUnits.includes(id))).reduce((a, t) => a + idf(t), 0);
      const specific = qCon.filter(c => !GENERIC_CONCEPTS.has(c));
      const conceptCov = qCon.length ? qCon.filter(c => hits.some(h => unitConcepts.get(h.matched.id)?.has(c))).length / qCon.length : 0;
      const strength = Math.max(qEnt.length ? 1 : 0, Math.min(1, 0.55 * covered / idfSum + 0.45 * conceptCov * (specific.length ? 1 : 0.5)));
      return {hits, entities: qEnt, concepts: qCon, linked, strength: +strength.toFixed(3), oov: +oov.toFixed(3), lexCoverage: +(covered / idfSum).toFixed(3), conceptCoverage: +conceptCov.toFixed(3), specificConcepts: specific};
    }
    function unitFor(doc, fallback) {
      const d = docs.get(doc) || {};
      if (fallback && fallback.kind === 'editorial') return fallback;
      return d[lang] || fallback || d.ja || d.en;
    }

    /* ----- evidence packing (context engineering) ----- */
    const SOURCE_LABEL = {town: ['町公式資料', 'Hirono Town source'], 'site-data': ['サイト登録データ', 'site data'], air: ['広野AIR', 'Hirono AIR']};
    const EPI_LABEL = {fact: ['', ''], tradition: ['伝承', 'tradition'], testimony: ['証言', 'testimony'], interpretation: ['解釈・考察', 'interpretation'], statement: ['作家の言葉', 'artist statement']};
    function labelFor(u, sentences) {
      const ja = lang === 'ja';
      const parts = [];
      if (u.kind === 'editorial') parts.push(u.sourceLabel || (ja ? '管理者提供資料' : 'curated text'));
      else parts.push((SOURCE_LABEL[u.source] || SOURCE_LABEL['site-data'])[ja ? 0 : 1]);
      const e = EPI_LABEL[u.epistemic]?.[ja ? 0 : 1];
      if (e) parts.push(e);
      if (sentences.some(s => T.epistemicClass(s) === 'tradition') && u.epistemic !== 'tradition') parts.push(ja ? '伝承を含む' : 'includes tradition');
      if (u.asOf) parts.push((ja ? '基準日 ' : 'as of ') + u.asOf);
      return parts.join(ja ? '・' : ', ');
    }
    function pack(hits, o = {}) {
      const budget = o.budget || 1400;
      const qtoks = new Set(T.contentTokens(o.query || ''));
      const names = (o.entities || []).map(id => entities.get(id)).filter(Boolean).flatMap(e => e.aliases.map(T.fold));
      const items = [];
      let used = 0;
      const per = Math.max(140, Math.floor(budget / Math.max(1, Math.min(hits.length, o.maxItems || 5))));
      for (const h of hits.slice(0, o.maxItems || 5)) {
        const u = h.unit;
        const sents = T.sentences(u.text);
        const scored = sents.map((s, i) => {
          const toks = T.contentTokens(s);
          let sc = toks.filter(t => qtoks.has(t)).length / Math.sqrt(1 + toks.length);
          if (names.some(n => T.fold(s).includes(n))) sc += 0.8;
          if (o.wantYears && T.extractYears(s).length) sc += 0.6;
          if (i === 0 && u.kind === 'record') sc += 1.5; // identity sentence grounds the record
          if (/未確認|要確認|保証されない|unconfirmed|not guaranteed|verify access/i.test(s)) sc += o.keepCaveats ? 0.4 : -0.3;
          return {s, i, sc};
        });
        const keep = [];
        let len = 0;
        for (const x of [...scored].sort((a, b) => b.sc - a.sc || a.i - b.i)) {
          if (len + x.s.length > per && keep.length) continue;
          keep.push(x); len += x.s.length;
        }
        keep.sort((a, b) => a.i - b.i);
        const text = T.sanitizeEvidence(keep.map(x => x.s).join(lang === 'ja' ? '' : ' '));
        if (!text) continue;
        if (used + text.length > budget && items.length) break;
        used += text.length;
        items.push({n: items.length + 1, doc: h.doc, unitId: u.id, title: u.title, text, full: u.text, url: u.url || '', epistemic: u.epistemic, kind: u.kind, type: u.type,
          label: labelFor(u, keep.map(x => x.s)), entities: u.entities || [], primary: u.primary || '', asOf: u.asOf || '', years: u.years || []});
      }
      // graph relations between evidence records, cited by the item whose record states them
      const relations = [];
      const inEvidence = new Map(items.map(it => [it.doc, it.n]));
      const nameOf = id => { const e = entities.get(id), c = concepts.get(id); return e ? (lang === 'ja' ? e.ja : e.en) : c ? (lang === 'ja' ? c.ja : c.en) : id; };
      const P = {createdBy: ['作家', 'artist'], locatedAt: ['場所', 'location'], residencyTheme: ['レジデンスのテーマ', 'residency theme'], burnedIn: ['燃やされた祭事', 'burned in'], category: ['分類', 'category']};
      for (const it of items) for (const e of out.get(it.doc) || []) {
        if (e.status !== 'fact' || relations.length >= (o.maxRelations ?? 4) || !P[e.p] || e.p === 'category') continue;
        relations.push({text: `${nameOf(it.doc)} —${P[e.p][lang === 'ja' ? 0 : 1]}→ ${nameOf(e.o)}`, n: it.n});
      }
      const evidenceText = items.map(it => `[${it.n}] ${it.title}〔${it.label}〕 ${it.text}`).join('\n');
      return {items, relations, text: evidenceText, chars: evidenceText.length};
    }

    function conflictsFor(ids) { return (kb.conflicts || []).filter(c => ids.includes(c.entity)); }
    function timelineFor(filter) { return (kb.timeline || []).filter(filter || (() => true)); }
    function referencesFor(query, n = 3) {
      const toks = new Set(T.contentTokens(query));
      return references.map(r => ({r, s: T.tokens(r.title + ' ' + (r.tags || []).join(' ')).filter(t => toks.has(t)).length})).filter(x => x.s).sort((a, b) => b.s - a.s).slice(0, n).map(x => x.r);
    }

    const hasToken = t => postings.has(t);
    return {lang, units, byId, docs, entities, concepts, link, search, pack, hasToken, closure, members, factNeighbors, path, compare, profile, unitFor,
      conflictsFor, timelineFor, referencesFor, out, inn, assoc, stats: {units: units.length, tokens: postings.size, references: references.length}};
  }

  /* ----- dynamic units: official web facts merged at runtime (fresh crawler data) ----- */
  function webUnits(web, lang) {
    const out = [];
    const labels = {population: ['住民基本台帳人口', 'Registered population', '人'], households: ['住民基本台帳の世帯数', 'Registered households', '世帯'], actual_population: ['実質人口', 'Actual population', '人'], area: ['面積', 'Area', 'km²']};
    const latest = new Map();
    for (const f of web?.facts || []) { if (!labels[f.key] || !Number.isFinite(f.value)) continue; const o = latest.get(f.key); if (!o || f.asOf > o.asOf) latest.set(f.key, f); }
    for (const [key, f] of latest) for (const l of ['ja', 'en']) {
      const [ja, en, unit] = labels[key];
      const v = f.value.toLocaleString(l === 'ja' ? 'ja-JP' : 'en-US');
      out.push({id: 'FACT-' + key + '#' + l, doc: 'FACT-' + key, lang: l, title: l === 'ja' ? ja : en, kind: 'record', type: 'fact', epistemic: 'fact', source: 'town', asOf: f.asOf, url: f.url,
        text: l === 'ja' ? `広野町の${ja}は${v}${key === 'area' ? ' km²' : unit}（基準日：${f.asOf}、町公式資料）。現在の値とは異なる場合がある。` : `Hirono's ${en.toLowerCase()} was ${v}${key === 'area' ? ' km²' : key === 'households' ? ' households' : ' people'} (reference date ${f.asOf}, official town source). Current values may differ.`,
        concepts: key === 'area' ? ['population', 'landform'] : ['population'], entities: [], years: [], primary: '', pub: 'listed'});
    }
    for (const [i, d] of (web?.documents || []).entries()) out.push({id: 'WEB-' + i, doc: 'WEB-' + i, lang, title: lang === 'ja' ? d.title : d.titleEn || d.title, text: d.title, url: d.url, kind: 'reference', type: 'reference', tags: d.tags || [], epistemic: 'fact', source: 'town'});
    return out;
  }
  /** Fallback when kb.json is unavailable: index the V5 runtime corpus rows. */
  function kbFromRows(rows) {
    return {version: 2, concepts: [], entities: [], edges: [], neighbors: {},
      units: rows.map(r => ({id: r.id + '#' + 'x', doc: r.id, lang: 'ja', title: r.title, text: r.body, url: r.url, kind: r.kind === 'reference' ? 'reference' : r.kind === 'editorial' ? 'editorial' : 'record', type: r.tags?.[0] || 'record', epistemic: 'fact', source: 'site-data', concepts: [], entities: [], years: T.extractYears(r.body).map(y => y.year)}))};
  }
  return {createIndex, webUnits, kbFromRows, GENERIC_CONCEPTS};
});
