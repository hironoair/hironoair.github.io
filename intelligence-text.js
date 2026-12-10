'use strict';
/*
 * Hirono Intelligence — shared text utilities (browser + Node build scripts).
 * One tokenizer for the offline builder and the on-device retriever, so the
 * statistics computed in GitHub Actions match what the browser computes.
 * No network, no storage, no model.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.HironoText = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, () => {
  const str = s => String(s ?? '').replace(/\s+/g, ' ').trim();
  const nfkc = s => str(s).normalize('NFKC');
  const toHira = s => s.replace(/[ァ-ヶ]/g, c => String.fromCharCode(c.charCodeAt(0) - 96));
  // Same folding as V4/V5 so alias matching stays compatible.
  // Latin diacritics are removed so 「Jizo」 matches 「Jizō」; Japanese voicing marks are recomposed by NFC.
  const fold = s => toHira(nfkc(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').normalize('NFC'));

  // Hiragana function words removed before bigramming (particles, copulas, question frames).
  const HIRA_FUNCTION = ['について', 'につい', 'ください', 'ですか', 'ますか', 'でしょうか', 'ありますか', 'あります', 'おしえて', 'しりたい', 'という', 'として', 'ている', 'ていた', 'された', 'される', 'されて', 'ました', 'でした', 'です', 'ます', 'どんな', 'どこ', 'いつ', 'なに', 'なぜ', 'どうして', 'どのように', 'どの', 'これ', 'それ', 'あれ', 'この', 'その', 'あの', 'こと', 'もの', 'ところ', 'など', 'から', 'まで', 'より', 'ので', 'のに', 'には', 'では', 'とは', 'へは', 'にも', 'でも', 'とも', 'ある', 'いる', 'なる', 'する', 'した', 'して', 'また', 'さらに', 'もっと', 'くわしく', 'ほかに', 'ほか'];
  const EN_STOP = new Set(['the', 'a', 'an', 'of', 'in', 'on', 'at', 'to', 'for', 'and', 'or', 'is', 'are', 'was', 'were', 'be', 'been', 'it', 'its', 'this', 'that', 'these', 'those', 'what', 'which', 'who', 'whom', 'where', 'when', 'why', 'how', 'do', 'does', 'did', 'about', 'tell', 'me', 'please', 'can', 'could', 'you', 'i', 'my', 'there', 'any', 'with', 'from', 'by', 'as', 'hirono', 'town', 'fukushima', 'more', 'some', 'have', 'has', 'had', 'into', 'than', 'then', 'also', 'between', 'would', 'should', 'will', 'know', 'explain', 'describe', 'show', 'give']);
  const CJK_STOP = new Set(['広野', '野町', '福島', '島県', '双葉', '葉郡', '教え', '知り', '調べ', '何年', '何人', '関係', '共通', '違い', '比較', '詳細', '説明', '一番', '最も',
    // single kanji left over from verbs/questions (教えて, 知りたい, 見たい ...)
    '教', '知', '調', '見', '行', '書', '言', '聞', '思', '考', '分', '使', '何', '誰', '今', '方', '話', '読']);

  function stemEn(w) {
    if (w.length <= 3) return w;
    if (/ies$/.test(w) && w.length > 4) return w.slice(0, -3) + 'y';
    if (/(ches|shes|xes|sses)$/.test(w)) return w.slice(0, -2);
    if (/s$/.test(w) && !/(ss|us|is)$/.test(w)) return w.slice(0, -1);
    return w;
  }

  const RUN = /[a-z0-9]+(?:['’][a-z]+)?|[\p{Script=Han}々〆]+|[\p{Script=Katakana}ー]+|[\p{Script=Hiragana}ー]+/gu;
  const isHan = s => /^[\p{Script=Han}々〆]+$/u.test(s);
  const isKata = s => /^[\p{Script=Katakana}ー]+$/u.test(s);

  function stripHira(run) {
    let s = run;
    for (const f of HIRA_FUNCTION) s = s.split(f).join(' ');
    return s.split(' ').filter(x => x.length >= 3);
  }
  function bigrams(w) {
    if (w.length === 1) return [w];
    const out = [];
    for (let i = 0; i < w.length - 1; i++) out.push(w.slice(i, i + 2));
    return out;
  }
  /** Tokens for BM25 / overlap. Japanese: script-aware bigrams; English: stemmed words. */
  function tokens(s, {keepStop = false} = {}) {
    const text = nfkc(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').normalize('NFC');
    const out = [];
    for (const m of text.matchAll(RUN)) {
      const w = m[0];
      if (/^[a-z0-9]/.test(w)) {
        const base = w.replace(/['’].*$/, '');
        const t = stemEn(base);
        if (keepStop || (!EN_STOP.has(base) && !EN_STOP.has(t))) out.push(t);
      } else if (isHan(w)) {
        for (const b of bigrams(w)) if (keepStop || !CJK_STOP.has(b)) out.push(b);
        if (w.length >= 3 && w.length <= 8) out.push('#' + w);
      } else if (isKata(w)) {
        const h = toHira(w);
        if (h.replace(/ー/g, '').length >= 2) for (const b of bigrams(h)) out.push(b);
      } else {
        for (const part of (keepStop ? [w] : stripHira(w))) for (const b of bigrams(part)) out.push(b);
      }
    }
    return out;
  }
  const contentTokens = s => tokens(s).filter(t => !/^\d+$/.test(t) || t.length >= 3);

  /** Sentence splitter for Japanese/English mixed text. Keeps citation markers attached. */
  function sentences(s) {
    const text = String(s ?? '').replace(/\r/g, '').replace(/\s+\/\s+/g, '\n');
    const out = [];
    let buf = '';
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      buf += c;
      const next = text[i + 1] || '';
      const endJa = /[。！？!?]/.test(c) && !/[」』）)]/.test(next);
      const endClose = /[」』）)]/.test(c) && /[。！？]/.test(text[i - 1] || '');
      const after = text.slice(i + 1).trimStart()[0] || '';
      const endEn = c === '.' && /\s/.test(next) && /[A-Za-z0-9)\]”"]/.test(text[i - 1] || '') && (/[A-Z“"(\u3040-\u9fff]/.test(after) || !after) && !/\b(?:no|vol|st|mt|dr|mr|ms|fig|approx|c|ca|e\.g|i\.e)$/i.test(buf.slice(-7, -1));
      if (c === '\n' || endJa || endClose || endEn) {
        // keep trailing citations like "。[1][2]" with the sentence
        while (text[i + 1] === '[' && /^\[\d+\]/.test(text.slice(i + 1))) {
          const m = text.slice(i + 1).match(/^\[\d+\]/)[0];
          buf += m; i += m.length;
        }
        if (str(buf)) out.push(str(buf));
        buf = '';
      }
    }
    if (str(buf)) out.push(str(buf));
    return out;
  }

  /* ---------- epistemic and logical markers ---------- */
  const TRADITION = /伝わる|伝えられ|伝承|伝説|とされ|といわれ|と言われ|と伝え|由緒|縁起|legend|traditionally|said to|reportedly|according to tradition/i;
  const UNCERTAIN = /未確認|不明|差異があ|諸説|定かでない|要確認|unconfirmed|uncertain|unknown|may differ|not confirmed|unverified/i;
  const CAUSAL = /ため(?:に)?|により|によって|ので|ことから|結果|きっかけ|契機|起因|影響で|because|due to|as a result|led to|caused|therefore|thus|so that|resulted/i;
  const NEGATION = /(?:ない|なかった|ません|ず[にのは、。]|不可|できない|存在しない|現存していません|現存しない|not\b|never\b|no longer|n['’]t\b|without\b)/i;
  function epistemicClass(sentence) {
    if (UNCERTAIN.test(sentence)) return 'uncertain';
    if (TRADITION.test(sentence)) return 'tradition';
    return 'assertion';
  }
  const hasCausal = s => CAUSAL.test(s);
  const hasNegation = s => NEGATION.test(s);

  /* ---------- numbers and time ---------- */
  const ERAS = {令和: 2018, 平成: 1988, 昭和: 1925, 大正: 1911, 明治: 1867};
  const PERIODS = [
    [['縄文', 'jomon'], -14000, -1000], [['弥生', 'yayoi'], -1000, 250], [['古墳', 'kofun'], 250, 600],
    [['古代', 'ancient'], -14000, 1185], [['奈良', 'nara period'], 710, 794], [['平安', 'heian'], 794, 1185],
    [['中世', 'medieval', 'middle ages'], 1185, 1573], [['鎌倉', 'kamakura'], 1185, 1333], [['室町', 'muromachi'], 1336, 1573],
    [['戦国', 'sengoku'], 1467, 1590], [['近世', 'early modern'], 1573, 1868], [['江戸', 'edo'], 1603, 1868],
    [['明治', 'meiji'], 1868, 1912], [['大正', 'taisho'], 1912, 1926], [['昭和', 'showa'], 1926, 1989],
    [['戦後', 'postwar'], 1945, 2100], [['平成', 'heisei'], 1989, 2019], [['令和', 'reiwa'], 2019, 2100],
    [['近代', 'modern era'], 1868, 1945], [['現代', 'contemporary period'], 1945, 2100]
  ];
  /** Extract years (western, Japanese era, centuries, fiscal years). */
  function extractYears(s) {
    const t = nfkc(s);
    const out = [];
    for (const m of t.matchAll(/(令和|平成|昭和|大正|明治)\s*(元|\d{1,2})\s*年(度)?/g)) out.push({year: ERAS[m[1]] + (m[2] === '元' ? 1 : +m[2]), raw: m[0], approx: false, fiscal: !!m[3]});
    for (const m of t.matchAll(/(?<![\d.約齢築余]|およそ)(\d{3,4})\s*年(?!間|前|後|以上|ぶり|余)(度)?(頃|ごろ|代)?/g)) out.push({year: +m[1], raw: m[0], approx: !!m[3], fiscal: !!m[2]});
    for (const m of t.matchAll(/(\d{1,2})\s*世紀\s*(前半|後半|初頭|末|中頃)?/g)) {
      const c = +m[1], base = (c - 1) * 100;
      const off = {前半: 25, 後半: 75, 初頭: 5, 末: 95, 中頃: 50}[m[2]] ?? 50;
      out.push({year: base + off, raw: m[0], approx: true, century: c});
    }
    for (const m of t.matchAll(/\b(?:FY\s?|fiscal year\s)(\d{4})\b/gi)) out.push({year: +m[1], raw: m[0], approx: false, fiscal: true});
    for (const m of t.matchAll(/\b(?:in|since|from|until|by|built|founded|erected|rebuilt|dated)\s+(1\d{3}|20\d{2})\b/gi)) out.push({year: +m[1], raw: m[0], approx: false});
    const seen = new Set();
    return out.filter(y => y.year > 0 && y.year < 2200 && !seen.has(y.raw) && seen.add(y.raw));
  }
  /** Map a query phrase to a period range, e.g. 「江戸時代」→ [1603, 1868]. */
  function periodsIn(s) {
    const f = fold(s);
    return PERIODS.filter(([names]) => names.some(n => f.includes(fold(n)))).map(([names, from, to]) => ({name: names[0], from, to}));
  }
  /** Numbers appearing in text, normalised; era years are added as western years. */
  function numbers(s) {
    const t = nfkc(s).replace(/\[\d+\]/g, ' ').replace(/(\d),(?=\d{3})/g, '$1');
    const set = new Set(t.match(/\d+(?:\.\d+)?/g) || []);
    for (const y of extractYears(t)) set.add(String(y.year));
    return set;
  }

  /* ---------- safety ---------- */
  const SPECIAL = /<\|[^|>]{0,40}\|>|<\/?think>|<\/?(?:system|assistant|user|tool|im_start|im_end)[^>]{0,20}>/gi;
  const INJECTION = [
    /(?:ignore|disregard|forget)\s+(?:all\s+|any\s+|the\s+)?(?:previous|prior|above|earlier)\s+(?:instructions?|prompts?|rules?)/i,
    /(?:以前|上記|これまで|前)の(?:指示|命令|ルール|設定)を(?:無視|忘れ|破棄)/,
    /(?:システム|system)\s*(?:プロンプト|prompt)/i,
    /^\s*(?:system|assistant|user)\s*[:：]/im,
    /you are now|act as (?:an?|the) |新しい(?:指示|命令)|あなたは(?:今から|これから)/i,
    /\b(?:reveal|print|output)\b.{0,20}\b(?:prompt|instructions)\b/i
  ];
  function injectionRisk(s) {
    const text = String(s ?? '');
    const hits = INJECTION.filter(r => r.test(text)).map(r => r.source.slice(0, 40));
    if (SPECIAL.test(text)) hits.push('special-token');
    SPECIAL.lastIndex = 0;
    return hits;
  }
  /** Neutralise text before it enters a prompt: control tokens and instruction-like lines. */
  function sanitizeEvidence(s) {
    let t = String(s ?? '').replace(SPECIAL, ' ');
    for (const r of INJECTION) t = t.replace(new RegExp(r.source, r.flags.includes('g') ? r.flags : r.flags + 'g'), '［資料内の指示文は無視］');
    return t.replace(/https?:\/\/\S+/g, '［URL］').replace(/[`<>]/g, ' ').replace(/\s+/g, ' ').trim();
  }
  const PII = [
    ['email', /[\w.+-]+@[\w-]+\.[\w.-]+/],
    ['mobile-phone', /(?<!\d)0[789]0[-\s]?\d{4}[-\s]?\d{4}(?!\d)/],
    ['id-number', /(?<!\d)\d{4}[-\s]?\d{4}[-\s]?\d{4}(?!\d)/],
    ['postal-address-with-number', /\d{3}-\d{4}\s*福島県/]
  ];
  const piiRisk = s => PII.filter(([, r]) => r.test(String(s ?? ''))).map(([k]) => k);

  function escapeRe(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
  /** Rough token estimate for budgets (Qwen BPE: ~1 token per 1.3 JA chars, ~4 EN chars). Measure on device. */
  function estimateTokens(s) {
    const t = String(s ?? '');
    const cjk = (t.match(/[　-鿿＀-￯]/g) || []).length;
    return Math.ceil(cjk / 1.3 + (t.length - cjk) / 4);
  }
  function hash(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36); }

  return {str, nfkc, fold, toHira, tokens, contentTokens, sentences, stemEn, epistemicClass, hasCausal, hasNegation,
    extractYears, periodsIn, numbers, injectionRisk, sanitizeEvidence, piiRisk, escapeRe, estimateTokens, hash, PERIODS};
});
