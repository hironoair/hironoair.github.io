'use strict';
/*
 * Hirono Intelligence — metacognition: claim-level verification of generated text.
 * Zero model calls. Each factual sentence must cite an evidence item that supports
 * it lexically, contains its numbers, agrees in polarity, and states any causal link
 * it makes. Interpretations must be labelled and may not introduce new numbers.
 */
(function (root, factory) {
  const api = factory(root.HironoText || (typeof require !== 'undefined' ? require('./intelligence-text.js') : null));
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.HironoVerify = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, T => {
  const REFLECT_HEAD = /^\s*(?:考察|解釈|所感|私見|interpretation|reflection|my view)\s*[:：]/i;
  const LABEL_HEAD = /^\s*(?:共通点|相違点|事実|違い|まとめ|common ground|differences?|facts?|summary)\s*[:：]\s*/i;
  const META = /資料では確認できません|資料にはありません|記載がありません|わかりません|分かりません|不明です|sources? do(?:es)? not (?:confirm|say|mention)|i don['’]t know|no information/i;
  const TRAD_MARK = /伝わ|とされ|といわれ|と言われ|伝承|伝説|traditionally|said to|reportedly|legend/i;

  function clean(raw) {
    return String(raw ?? '').replace(/<think>[\s\S]*?<\/think>/g, '').replace(/<think>[\s\S]*$/, '').replace(/^\s*(?:回答|答え|answer)\s*[:：]\s*/i, '').replace(/\*\*/g, '').replace(/[ \t]+/g, ' ').trim().slice(0, 2400);
  }
  const bodyOf = s => s.replace(/\[\d+\]/g, '').replace(LABEL_HEAD, '').replace(REFLECT_HEAD, '').trim();
  const isKana = t => /^[\p{Script=Hiragana}ー]+$/u.test(t);
  /** Share of the claim's meaning-bearing tokens (kanji/katakana/latin/numbers) found in the evidence. */
  function coverage(claim, evidence) {
    const all = T.contentTokens(claim);
    const core = all.filter(t => !isKana(t));
    const B = new Set(core.length ? core : all);
    if (!B.size) return 1;
    const E = new Set(T.tokens(evidence));
    let hit = 0;
    for (const t of B) if (E.has(t)) hit++;
    return hit / B.size;
  }
  /** Remove titles/quoted names so that 「雪の降らない…」 does not count as a negation, and names do not dominate matching. */
  function stripNames(s, names) {
    let t = String(s).replace(/「[^」]{0,60}」|『[^』]{0,60}』|“[^”]{0,80}”|"[^"]{0,80}"/g, ' ');
    for (const n of names) if (n && n.length >= 2) t = t.split(n).join(' ');
    return t;
  }
  /** Best-matching clause (split on 、，;) inside the cited evidence, for polarity and hedge checks. */
  function bestClause(claim, text, names) {
    const c = stripNames(claim, names);
    const tail = c.split(/[、，,;；]/).filter(x => T.contentTokens(x).length).pop() || c;
    let best = {clause: '', sentence: '', score: -1};
    for (const sen of T.sentences(text)) for (const cl of stripNames(sen, names).split(/[、，,;；]/)) {
      const sc = coverage(tail, cl);
      if (sc > best.score) best = {clause: cl, sentence: sen, score: sc};
    }
    let bs = {sentence: '', score: -1};
    for (const sen of T.sentences(text)) { const sc = coverage(c, stripNames(sen, names)); if (sc > bs.score) bs = {sentence: sen, score: sc}; }
    return {clause: best.clause, clauseScore: Math.max(0, best.score), tail, sentence: bs.sentence, score: Math.max(0, bs.score)};
  }

  /**
   * @param raw    generated text
   * @param items  evidence items [{n, text, full}]
   * @param opts   {route, lang, threshold}
   */
  function verifyAnswer(raw, items, opts = {}) {
    const lang = opts.lang === 'en' ? 'en' : 'ja';
    const route = opts.route || 'generate';
    const th = opts.threshold ?? (lang === 'ja' ? 0.55 : 0.5);
    const text = clean(raw);
    const result = {ok: false, text: '', sentences: [], dropped: 0, downgraded: 0, restoredHedges: 0, confidence: 'low', issues: []};
    if (!text) { result.issues.push('empty'); return result; }
    const ev = new Map(items.map(it => [it.n, (it.full || it.text || '')]));
    const names = [...new Set(items.flatMap(it => [it.title, ...(it.names || [])]).filter(Boolean))].sort((a, b) => b.length - a.length);
    const allEvidence = [...ev.values()].join('\n');
    const allNums = T.numbers(allEvidence + ' ' + items.map(i => i.title || '').join(' '));

    // split into sentences, tracking the reflection section
    const raws = [];
    let inReflection = false;
    for (const line of text.split(/\n+/)) {
      if (REFLECT_HEAD.test(line)) inReflection = true;
      for (const s of T.sentences(line)) raws.push({s, reflection: inReflection || REFLECT_HEAD.test(s)});
    }
    // drop a trailing fragment cut off by the token limit
    if (raws.length > 1 && !/[。．.!！?？\]）)」]$/.test(raws[raws.length - 1].s)) raws.pop();
    const seen = new Set();
    const facts = [], reflections = [];
    let supportSum = 0, supportN = 0;

    for (const {s, reflection} of raws) {
      const key = bodyOf(s);
      if (!key || seen.has(key)) continue; // repetition loops
      seen.add(key);
      if (route === 'creative') {
        const nums = [...T.numbers(key)].filter(n => !allNums.has(n));
        if (nums.length) { result.dropped++; result.issues.push('creative-new-number'); continue; }
        facts.push({text: s.replace(/\[\d+\]/g, '').trim(), kind: 'creative'});
        continue;
      }
      if (reflection) {
        const nums = [...T.numbers(key)].filter(n => !allNums.has(n));
        if (nums.length) { result.dropped++; result.issues.push('reflection-new-number'); continue; }
        reflections.push({text: s, kind: 'reflection'});
        continue;
      }
      if (META.test(s)) { facts.push({text: s, kind: 'meta'}); continue; }
      if (T.contentTokens(key).length < 2) { if (LABEL_HEAD.test(s)) facts.push({text: s, kind: 'label'}); continue; }

      let cites = [...s.matchAll(/\[(\d+)\]/g)].map(m => +m[1]);
      if (cites.some(n => !ev.has(n))) { result.dropped++; result.issues.push('bad-citation'); continue; }
      let sent = s;
      if (!cites.length) {
        let bn = 0, bc = 0;
        for (const [n, t] of ev) { const c = coverage(key, t); if (c > bc) { bc = c; bn = n; } }
        if (bc >= Math.max(0.65, th)) { cites = [bn]; sent = s.replace(/([。．.]?)$/, `[${bn}]$1`); }
        else { result.dropped++; result.issues.push('uncited'); continue; }
      }
      const cited = cites.map(n => ev.get(n)).join('\n');
      // score the predicate, not the title: names/quoted titles would otherwise inflate support
      const stripped = stripNames(key, names);
      const claimForScore = T.contentTokens(stripped).filter(t => !isKana(t)).length >= 2 ? stripped : key;
      const citedNoNames = stripNames(cited, names);
      const cov = coverage(claimForScore, claimForScore === stripped ? citedNoNames : cited);
      if (cov < th) { result.dropped++; result.issues.push('low-support'); continue; }
      const nums = [...T.numbers(key)].filter(n => !T.numbers(cited).has(n));
      if (nums.length) { result.dropped++; result.issues.push('number-mismatch'); continue; }
      const best = bestClause(key, cited, names);
      if (best.clauseScore >= 0.5 && T.hasNegation(best.tail) !== T.hasNegation(best.clause)) { result.dropped++; result.issues.push('polarity-mismatch'); continue; }
      // a causal connective needs a causal statement in the matching evidence sentence; otherwise it is an inference
      if (T.hasCausal(stripped) && !T.hasCausal(best.sentence)) {
        result.downgraded++; result.issues.push('causal-unstated');
        reflections.push({text: sent.replace(/\[\d+\]/g, '').trim(), kind: 'reflection'});
        continue;
      }
      if ((TRAD_MARK.test(best.clause) || TRAD_MARK.test(best.sentence) && best.score >= 0.5) && !TRAD_MARK.test(key)) {
        sent = sent.replace(/((?:\[\d+\])+)?([。．.]?)$/, (m, c = '', p = '') => (lang === 'ja' ? '（伝承）' : ' (traditionally)') + c + p);
        result.restoredHedges++;
      }
      supportSum += cov; supportN++;
      facts.push({text: sent, kind: 'fact', cites, support: +cov.toFixed(2)});
    }

    const factual = facts.filter(f => f.kind === 'fact');
    const lines = facts.map(f => f.text);
    if (reflections.length) {
      const head = lang === 'ja' ? '考察：' : 'Interpretation: ';
      lines.push(head + reflections.map(r => r.text.replace(REFLECT_HEAD, '').replace(/\[\d+\]/g, '').trim()).join(lang === 'ja' ? '' : ' '));
    }
    result.sentences = [...facts, ...reflections];
    result.text = lines.join(lang === 'ja' ? '\n' : '\n').trim();
    const avg = supportN ? supportSum / supportN : 0;
    if (route === 'creative') result.ok = facts.length >= 2;
    else result.ok = factual.length >= 1 || (facts.some(f => f.kind === 'meta') && result.dropped === 0);
    result.confidence = !result.ok ? 'low' : result.dropped === 0 && result.downgraded === 0 && avg >= 0.7 ? 'high' : factual.length > result.dropped ? 'medium' : 'low';
    result.support = +avg.toFixed(2);
    return result;
  }
  return {verifyAnswer, coverage, clean, stripNames};
});
