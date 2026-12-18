#!/usr/bin/env node
/*
 * Hirono Intelligence — offline knowledge compiler ("Offline Intelligence").
 * Runs locally or in GitHub Actions. No network, no paid API, no model.
 *
 * Inputs : data.js, shops-data.js, heritage-data.js, config.js,
 *          knowledge/editorial.json (approved texts), knowledge/concepts.json (curated lexicon)
 * Output : knowledge/kb.json  — semantic units, entities, typed knowledge graph,
 *          precomputed neighbours, timeline and conflict list.
 *
 * Usage  : node scripts/build-knowledge.mjs [--check] [--out path]
 *          --check  build in memory and fail if knowledge/kb.json is stale (CI guard)
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import crypto from 'node:crypto';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const T = require(path.join(ROOT, 'intelligence-text.js'));
const args = process.argv.slice(2);
const OUT = path.join(ROOT, args.includes('--out') ? args[args.indexOf('--out') + 1] : 'knowledge/kb.json');
const errors = [], warnings = [];
const read = p => fs.readFileSync(path.join(ROOT, p), 'utf8');

/* ---------- load sources ---------- */
const ctx = vm.createContext({window: {}});
for (const p of ['config.js', 'data.js', 'shops-data.js', 'heritage-data.js']) vm.runInContext(read(p), ctx, {filename: p});
const W = ctx.window;
const config = W.HIRONO_CONFIG || {preview: false};
const editorial = JSON.parse(read('knowledge/editorial.json'));
const conceptFile = JSON.parse(read('knowledge/concepts.json'));
const sourceHash = crypto.createHash('sha256')
  .update(['config.js', 'data.js', 'shops-data.js', 'heritage-data.js', 'knowledge/editorial.json', 'knowledge/concepts.json', 'intelligence-text.js', 'scripts/build-knowledge.mjs'].map(read).join('\u0000'))
  .digest('hex').slice(0, 16);

/* ---------- concepts ---------- */
const concepts = [];
const conceptIds = new Set();
for (const c of conceptFile.concepts || []) {
  if (!/^[a-z0-9_]+$/.test(c.id || '') || conceptIds.has(c.id)) { errors.push('concept id invalid/duplicate: ' + c.id); continue; }
  conceptIds.add(c.id);
  concepts.push({id: c.id, ja: c.ja, en: c.en, type: c.type || 'theme',
    aliases: [...new Set([c.ja, c.en, ...(c.aliases || [])].filter(Boolean))],
    broader: (c.broader || []).filter(Boolean),
    related: (c.related || []).map(r => ({id: r.id, status: r.status || 'interpretation', reviewed: !!r.reviewed}))});
}
for (const c of concepts) for (const b of [...c.broader, ...c.related.map(r => r.id)]) if (!conceptIds.has(b)) errors.push(`concept ${c.id} links unknown concept ${b}`);

/* ---------- entities ---------- */
const entities = new Map();
const pubOK = w => ['public', 'approximate', 'archive_only'].includes(w.map_visibility);
function addEntity(e) {
  e.aliases = [...new Set(e.aliases.map(a => T.str(a)).filter(a => a && (/[^\x00-\x7f]/.test(a) ? a.length >= 2 : a.length >= 3)))];
  if (entities.has(e.id)) errors.push('duplicate entity ' + e.id);
  entities.set(e.id, e);
  return e;
}
function nameParts(s) {
  const out = [s];
  const m = String(s || '').match(/^(.+?)[（(](.+?)[）)]$/);
  if (m) out.push(m[1], m[2], m[2].replace(/[・\s]/g, ''));
  return out;
}
const ART = W.HIRONO_DATA?.artists || [], FAC = W.HIRONO_DATA?.facilities || [], WORKS = W.HIRONO_DATA?.works || [];
const facCat = {station: ['駅', 'station'], public_facility: ['公共施設', 'public facility'], park: ['公園', 'park'], venue: ['展示会場', 'venue'], highway_ic: ['インターチェンジ', 'interchange']};
for (const a of ART) addEntity({id: a.artist_id, type: 'artist', ja: T.str(a.name_ja).replace(/[（(].*$/, ''), en: a.name_en, aliases: [...nameParts(a.name_ja), a.name_en, a.name_kana],
  attrs: {residencyFY: String(a.residency_fys || '').split(/[;,\s]+/).filter(Boolean), works: String(a.related_work_ids || '').split(/[;,\s]+/).filter(Boolean)}, url: './#works', pub: 'listed'});
for (const f of FAC) addEntity({id: f.facility_id, type: 'facility', ja: f.name_ja, en: f.name_en, aliases: [f.name_ja, f.name_en, T.str(f.name_ja).replace(/^(JR常磐線|常磐自動車道)\s*/, '')],
  attrs: {category: f.category, area: f.area_ja, works: String(f.related_work_ids || '').split(/[;,\s]+/).filter(Boolean)}, url: 'layers.html', pub: 'listed'});
for (const w of WORKS) {
  if (!pubOK(w)) continue;
  const verified = w.publication_verified === 'yes';
  if (!config.preview && !verified) continue;
  const tj = T.str(w.title_ja), te = T.str(w.title_en);
  const short = s => s.split(/\s#|“|"/)[0].trim();
  addEntity({id: w.work_id, type: 'work', ja: tj || te || '（題名未登録）', en: te || tj || '(untitled)', aliases: [tj, te, short(tj), short(te)].filter(s => s && s.length >= 4),
    attrs: {artists: String(w.artist_ids || '').split(/[;,\s]+/).filter(Boolean), facility: w.facility_id || '', fy: w.residency_fy || '', themeJa: w.residency_theme_ja || '', themeEn: w.residency_theme_en || '',
      locationJa: w.location_name_ja || '', locationEn: w.location_name_en || '', visibility: w.map_visibility, noteJa: w.archive_note_ja || '', noteEn: w.archive_note_en || '', indoor: w.indoor_outdoor || ''},
    url: './?work=' + encodeURIComponent(w.work_id) + '#' + encodeURIComponent(w.work_id), pub: verified ? 'verified' : 'unverified'});
}
const heritageCat = {stone: ['石仏・堂', 'stone figures and halls'], temple: ['寺院', 'temple'], shrine: ['神社', 'shrine'], castle: ['城跡', 'castle ruins'], monument: ['碑・近代遺産', 'monument'], fossil: ['化石', 'fossil site'], museum: ['文化施設', 'museum'], tree: ['巨木・天然記念物', 'notable tree'], folklore: ['伝承ゆかりの地', 'folklore site']};
for (const h of W.HIRONO_HERITAGE?.sites || []) addEntity({id: h.id, type: 'heritage', ja: h.name, en: h.en, aliases: [h.name, h.en, ...String(h.name).split('と').filter(x => x.length >= 3), ...String(h.en || '').split(/ and /).filter(x => x.length >= 6)],
  attrs: {category: h.category, address: (h.town && h.town !== '広野町' ? h.town : '') + (h.address || ''), access: h.access || ''}, url: h.source || 'heritage.html#' + h.id, pub: 'listed'});
const shopCat = {meal: ['飲食店', 'restaurant'], pub: ['居酒屋', 'pub'], takeout: ['テイクアウト', 'takeout'], cafe: ['カフェ', 'cafe'], grocery: ['食料品店', 'grocery'], retail: ['商店', 'shop'], convenience: ['コンビニ', 'convenience store'], service: ['生活サービス', 'service'], fuel: ['給油所', 'fuel station']};
for (const s of W.HIRONO_SHOPS || []) {
  if (s.state === 'review') continue;
  addEntity({id: s.id, type: 'shop', ja: s.name, en: s.en, aliases: [s.name, s.en, ...(s.aliases || [])],
    attrs: {category: s.category, address: s.address || '', hours: s.hours || '', closedJa: s.closed || '', closedEn: s.closedEn || '', phone: s.phone || '', tagsJa: s.tags_ja || [], tagsEn: s.tags_en || [], menuJa: s.menu_ja || '', menuEn: s.menu_en || ''},
    url: s.source || 'shops.html#' + s.id, pub: 'listed'});
}

/* ---------- alias linker (longest match first, consuming) ---------- */
const lexicon = [];
for (const e of entities.values()) for (const a of e.aliases) lexicon.push({key: T.fold(a), id: e.id, kind: 'entity'});
for (const c of concepts) for (const a of c.aliases) lexicon.push({key: T.fold(a), id: c.id, kind: 'concept'});
for (const k of ['営業時間', '開館時間', '所要時間', '時間帯', '定休日', '営業日']) lexicon.push({key: T.fold(k), id: '', kind: 'skip'});
lexicon.sort((a, b) => b.key.length - a.key.length || a.id.localeCompare(b.id));
function link(text, skip = '') {
  let f = T.fold(text);
  const ents = new Set(), cons = new Set();
  if (skip) ents.add(skip);
  for (const {key, id, kind} of lexicon) {
    if (key.length < 1 || id === skip || !f.includes(key)) continue;
    if (/^[a-z0-9 .'-]+$/.test(key) && !new RegExp('(?<![a-z0-9])' + T.escapeRe(key) + '(?![a-z0-9])').test(f)) continue;
    if (kind !== 'skip') (kind === 'entity' ? ents : cons).add(id);
    f = f.split(key).join(' \u0000 ');
  }
  return {entities: [...ents].sort(), concepts: [...cons].sort()};
}

/* ---------- semantic units ---------- */
const units = [];
const label = (lang, ja, en) => lang === 'ja' ? ja : en;
function addUnit(u) {
  u.text = T.str(u.text);
  if (!u.text) return;
  const l = link(u.title + ' ' + (u.sem ?? u.text), u.primary || '');
  u.entities = [...new Set([...(u.entities || []), ...l.entities])].sort();
  u.concepts = [...new Set([...(u.concepts || []), ...l.concepts])].sort();
  u.years = [...new Set(T.extractYears(u.text).map(y => y.year))].sort((a, b) => a - b);
  units.push(u);
}
const workTitle = (id, lang) => { const e = entities.get(id); return e ? label(lang, '「' + e.ja + '」', '“' + e.en + '”') : ''; };
for (const lang of ['ja', 'en']) {
  for (const e of entities.values()) {
    const a = e.attrs;
    let text = '', sem = '', title = label(lang, e.ja, e.en), epistemic = 'fact', source = 'site-data';
    if (e.type === 'work') {
      const artists = a.artists.map(id => entities.get(id)).filter(Boolean).map(x => label(lang, x.ja, x.en)).join(label(lang, '、', ', '));
      const theme = label(lang, a.themeJa, a.themeEn), loc = label(lang, a.locationJa, a.locationEn), note = label(lang, a.noteJa, a.noteEn);
      text = label(lang,
        `${workTitle(e.id, 'ja')}は${artists || '作家未登録'}の作品。` + (a.fy ? `${a.fy}年度のレジデンス作品（テーマ：${theme || '未登録'}）。` : '') + (loc ? `場所：${loc}。` : '') + (note ? note + (/[。.]$/.test(note) ? '' : '。') : '') +
          (a.visibility === 'archive_only' ? 'アーカイブ記録であり、現地での鑑賞は保証されない。' : '設置・公開状況は未確認。'),
        `${workTitle(e.id, 'en')} is a work by ${artists || 'an unregistered artist'}.` + (a.fy ? ` Residency work, FY${a.fy} (theme: ${theme || 'unregistered'}).` : '') + (loc ? ` Location: ${loc}.` : '') + (note ? ' ' + note + (/[.。]$/.test(note) ? '' : '.') : '') +
          (a.visibility === 'archive_only' ? ' Archive record; viewing on site is not guaranteed.' : ' Installation and access are unconfirmed.'));
      sem = [e.ja, e.en, theme, loc, note, artists, a.fy ? '作品 artwork レジデンス residency' : '作品 artwork'].join(' ');
    } else if (e.type === 'artist') {
      const works = a.works.map(id => workTitle(id, lang)).filter(Boolean);
      text = label(lang,
        `${e.ja}は広野AIRの作家として登録されている。` + (a.residencyFY.length ? `参加年度：${a.residencyFY.join('、')}年度。` : '参加年度の登録なし。') + (works.length ? `登録作品：${works.join('')}。` : 'このデータベースに登録された作品はない。'),
        `${e.en} is listed as a Hirono AIR artist.` + (a.residencyFY.length ? ` Residency FY: ${a.residencyFY.join(', ')}.` : ' No residency year is listed.') + (works.length ? ` Listed works: ${works.join(', ')}.` : ' No works are listed in this database.'));
      sem = [...e.aliases, '広野AIR 作家', ...works].join(' ');
    } else if (e.type === 'facility') {
      const works = a.works.map(id => workTitle(id, lang)).filter(Boolean);
      text = label(lang, `${e.ja}（${facCat[a.category]?.[0] || '施設'}）。` + (a.area ? `エリア：${a.area}。` : '') + (works.length ? `関連作品：${works.join('')}。` : '') + '施設の利用条件は未確認。',
        `${e.en} (${facCat[a.category]?.[1] || 'facility'}).` + (works.length ? ` Related works: ${works.join(', ')}.` : '') + ' Access conditions are unconfirmed.');
      sem = [...e.aliases, facCat[a.category]?.[0] || '', facCat[a.category]?.[1] || '', ...works].join(' ');
    } else if (e.type === 'heritage') {
      const h = (W.HIRONO_HERITAGE.sites || []).find(x => x.id === e.id);
      text = label(lang, `${e.ja}（${heritageCat[a.category]?.[0] || '史跡'}）。` + (a.address ? `所在：${a.address}。` : '') + (h.description || '') + ' 見学条件は要確認。',
        `${e.en} (${heritageCat[a.category]?.[1] || 'heritage site'}).` + ' ' + (h.descriptionEn || '') + ' Verify access before visiting.');
      sem = [e.ja, e.en, heritageCat[a.category]?.[0] || '', label(lang, h.description, h.descriptionEn)].join(' ');
      source = /town\.hirono/.test(e.url) ? 'town' : 'site-data';
    } else if (e.type === 'shop') {
      const tags = label(lang, a.tagsJa, a.tagsEn).join(label(lang, '・', ', ')), menu = label(lang, a.menuJa, a.menuEn), closed = label(lang, a.closedJa, a.closedEn);
      text = label(lang,
        `${e.ja}（${shopCat[a.category]?.[0] || '店舗'}）。` + (tags ? `取扱：${tags}。` : '') + (menu ? `メニュー例：${menu}。` : '') + (a.address ? `所在：${a.address}。` : '') + (a.hours ? `掲載営業時間：${a.hours}。` : '') + (closed ? `定休日：${closed}。` : '') + (a.phone ? `電話：${a.phone}。` : '') + '掲載情報であり、現在の営業状況は未確認。',
        `${e.en} (${shopCat[a.category]?.[1] || 'shop'}).` + (tags ? ` Offers: ${tags}.` : '') + (menu ? ` Menu examples: ${menu}.` : '') + (a.hours ? ` Published hours: ${a.hours}.` : '') + (closed ? ` Closed: ${closed}.` : '') + (a.phone ? ` Phone: ${a.phone}.` : '') + ' Published information; current operation is unconfirmed.');
      sem = [...e.aliases, shopCat[a.category]?.[0] || '', shopCat[a.category]?.[1] || '', tags, menu].join(' ');
      source = /town\.hirono/.test(e.url) ? 'town' : 'site-data';
    }
    addUnit({id: e.id + '#' + lang, doc: e.id, lang, title, text, sem, url: e.url, kind: 'record', type: e.type, epistemic, source, entities: [e.id], primary: e.id, pub: e.pub});
  }
}

/* ---------- editorial texts (curator-approved) ---------- */
const EPI = {statement: 'statement', curatorial: 'interpretation', essay: 'interpretation', philosophy: 'interpretation', testimony: 'testimony', folklore: 'tradition', history: 'fact', geology: 'fact', geography: 'fact', record: 'fact', project: 'fact'};
function chunkText(text, max = 420) {
  const out = [];
  for (const para of String(text).split(/\n{2,}/)) {
    let buf = '';
    for (const s of T.sentences(para)) {
      if (buf && (buf + s).length > max) { out.push(buf); buf = ''; }
      buf += (buf && /[a-z.]$/i.test(buf) ? ' ' : '') + s;
    }
    if (buf) out.push(buf);
  }
  return out;
}
const docs = [];
const editorialIds = new Set();
for (const d of editorial.documents || []) {
  if (d.status !== 'approved') continue;
  const where = 'editorial ' + (d.id || '?');
  if (!/^TXT-[A-Za-z0-9_-]+$/.test(d.id || '')) { errors.push(where + ': id must match TXT-[A-Za-z0-9_-]+'); continue; }
  if (editorialIds.has(d.id)) { errors.push(where + ': duplicate id'); continue; }
  editorialIds.add(d.id);
  if (!d.title || !d.source || typeof d.text !== 'string' || d.text.length > 40000) { errors.push(where + ': title, source and text (≤40,000 chars) are required'); continue; }
  if (d.kind === 'testimony' && d.consent !== 'public') { errors.push(where + ': testimony requires "consent":"public"'); continue; }
  const pii = T.piiRisk(d.text);
  if (pii.length) { errors.push(where + ': possible personal data (' + pii.join(', ') + ') — remove before publishing'); continue; }
  const inj = T.injectionRisk(d.text);
  if (inj.length) warnings.push(where + ': instruction-like text found; it will be neutralised at answer time (' + inj.length + ')');
  let url = '';
  try { const u = new URL(d.url || '', 'https://hironoair.github.io/'); if (d.url && u.protocol === 'https:') url = u.href; } catch {}
  const epistemic = d.epistemic || EPI[d.kind] || 'fact';
  const lang = d.lang || (/[぀-ヿ一-鿿]/.test(d.text) ? 'ja' : 'en');
  const chunks = chunkText(d.text);
  const summary = T.sentences(d.text).slice(0, 2).join('').slice(0, 200);
  docs.push({id: d.id, title: d.title, source: d.source, date: d.date || '', kind: d.kind || 'text', epistemic, reliability: d.reliability || 'unrated', lang, url, summary, units: chunks.length});
  chunks.forEach((t, i) => addUnit({id: d.id + '-' + (i + 1), doc: d.id, lang, title: d.title, text: t, url: url || 'intelligence.html#knowledge', kind: 'editorial', type: 'text', epistemic, source: 'editorial', sourceLabel: d.source, date: d.date || '', reliability: d.reliability || 'unrated',
    entities: (d.entities || []).filter(id => entities.has(id)), concepts: (d.concepts || []).filter(id => conceptIds.has(id)), pub: 'approved'}));
}

/* ---------- knowledge graph ---------- */
const edges = [];
const edgeKey = new Set();
function edge(s, p, o, status, unit = '') { const k = [s, p, o].join('|'); if (edgeKey.has(k)) return; edgeKey.add(k); edges.push([s, p, o, status, unit]); }
for (const e of entities.values()) {
  const a = e.attrs, u = e.id + '#ja';
  if (e.type === 'work') {
    for (const id of a.artists) if (entities.has(id)) edge(e.id, 'createdBy', id, 'fact', u);
    if (a.facility && entities.has(a.facility)) edge(e.id, 'locatedAt', a.facility, 'fact', u);
    for (const c of link(a.themeJa).concepts) edge(e.id, 'residencyTheme', c, 'fact', u);
    if (/酉小屋/.test(a.noteJa) && /燃/.test(a.noteJa)) edge(e.id, 'burnedIn', 'torigoya', 'fact', u);
  }
  if (e.type === 'heritage') {
    const map = {temple: 'temple', shrine: 'shrine', castle: 'castle', fossil: 'fossil', museum: 'museum', monument: 'heritage'};
    if (map[a.category]) edge(e.id, 'category', map[a.category], 'fact', u);
    for (const [re, c] of [[/地蔵/, 'jizo'], [/観音/, 'kannon'], [/歌碑/, 'song'], [/隧道/, 'railway'], [/神社|稲荷/, 'shrine'], [/寺/, 'temple']]) if (re.test(e.ja)) edge(e.id, 'category', c, 'fact', u);
  }
  if (e.type === 'shop') edge(e.id, 'category', ['meal', 'pub', 'takeout', 'cafe'].includes(a.category) ? 'food' : 'shop', 'fact', u);
}
// explicit curator relations from editorial documents
for (const d of editorial.documents || []) {
  if (d.status !== 'approved' || !Array.isArray(d.relations)) continue;
  for (const r of d.relations) {
    const ok = x => entities.has(x) || conceptIds.has(x);
    if (!ok(r.s) || !ok(r.o) || !/^[A-Za-z][A-Za-z0-9_]{1,40}$/.test(r.p || '')) { warnings.push(`editorial ${d.id}: relation skipped ${JSON.stringify(r)}`); continue; }
    edge(r.s, r.p, r.o, r.status === 'fact' ? 'fact' : 'interpretation', d.id + '-1');
  }
}
// statistical co-occurrence (association, never presented as fact)
const pair = new Map(), single = new Map();
const nodesOf = u => [...new Set([...u.entities, ...u.concepts])];
for (const u of units.filter(x => x.lang === 'ja' || x.kind === 'editorial')) {
  const ns = nodesOf(u);
  for (const n of ns) single.set(n, (single.get(n) || 0) + 1);
  for (let i = 0; i < ns.length; i++) for (let j = i + 1; j < ns.length; j++) { const k = [ns[i], ns[j]].sort().join('|'); pair.set(k, (pair.get(k) || 0) + 1); }
}
const total = units.filter(x => x.lang === 'ja' || x.kind === 'editorial').length || 1;
const assoc = [];
for (const [k, n] of pair) {
  if (n < 2) continue;
  const [a, b] = k.split('|');
  const pmi = Math.log((n * total) / (single.get(a) * single.get(b)));
  if (pmi > 0.5) assoc.push([a, 'associatedWith', b, 'association', '', +pmi.toFixed(2), n]);
}
assoc.sort((x, y) => y[5] - x[5] || x[0].localeCompare(y[0]));

/* ---------- neighbours (TF-IDF cosine on shared tokenizer) ---------- */
const vecs = units.map(u => { const m = new Map(); for (const t of T.tokens(u.title + ' ' + (u.sem ?? u.text))) m.set(t, (m.get(t) || 0) + 1); return m; });
const dfm = new Map();
for (const v of vecs) for (const t of v.keys()) dfm.set(t, (dfm.get(t) || 0) + 1);
const N = units.length;
const GENERIC = new Set(['art', 'history', 'heritage', 'culture', 'artist', 'air', 'belief', 'community', 'environment', 'landform', 'food', 'shop']);
const weighted = vecs.map(v => { const w = new Map(); let norm = 0; for (const [t, tf] of v) { const x = (1 + Math.log(tf)) * Math.log(1 + N / dfm.get(t)); w.set(t, x); norm += x * x; } return {w, norm: Math.sqrt(norm) || 1}; });
const neighbors = {};
for (let i = 0; i < N; i++) {
  const sims = [];
  for (let j = 0; j < N; j++) {
    if (i === j || units[i].doc === units[j].doc || units[i].lang !== units[j].lang) continue;
    // record↔record links need a shared specific concept; name/address look-alikes are not semantic neighbours
    if (units[i].kind === 'record' && units[j].kind === 'record' && !units[i].concepts.some(c => units[j].concepts.includes(c) && !GENERIC.has(c))) continue;
    let dot = 0; const A = weighted[i], B = weighted[j];
    const [small, big] = A.w.size < B.w.size ? [A.w, B.w] : [B.w, A.w];
    for (const [t, x] of small) { const y = big.get(t); if (y) dot += x * y; }
    const conceptBonus = units[i].concepts.filter(c => units[j].concepts.includes(c) && !['art', 'history', 'heritage', 'culture'].includes(c)).length * 0.04;
    const s = dot / (A.norm * B.norm) + conceptBonus;
    if (s >= 0.12) sims.push([units[j].id, +s.toFixed(3)]);
  }
  sims.sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  if (sims.length) neighbors[units[i].id] = sims.slice(0, 4).map(x => x[0]);
}

/* ---------- timeline & conflicts ---------- */
const timeline = [], claims = new Map();
const VERB = /(建立|創建|開創|開山|再興|再建|移転|築城|勧請|発見|建設|造られ|制作|開館|指定|erected|founded|rebuilt|built|relocated|discovered)/i;
for (const u of units.filter(x => x.lang === 'ja')) {
  for (const s of T.sentences(u.text)) {
    const ys = T.extractYears(s);
    if (!ys.length) continue;
    for (const y of ys) {
      const at = s.indexOf(y.raw), after = s.slice(at + y.raw.length, at + y.raw.length + 22), before = s.slice(Math.max(0, at - 8), at);
      const v = after.match(VERB)?.[1] || before.match(VERB)?.[1] || '';
      if (y.fiscal && u.type === 'work') continue;
      timeline.push({year: y.year, approx: !!y.approx, entity: u.primary || u.entities[0] || '', unit: u.id, event: v, text: s.slice(0, 120), epistemic: T.epistemicClass(s)});
      if (v && u.primary) { const k = u.primary + '|' + v; if (!claims.has(k)) claims.set(k, new Map()); claims.get(k).set(y.year, u.id); }
    }
  }
}
// English wording for each dated event (same entity, same year) so English answers do not quote Japanese
for (const t of timeline) {
  const en = units.find(u => u.id === (t.entity + '#en'));
  const s = en && T.sentences(en.text).find(x => T.extractYears(x).some(y => y.year === t.year));
  if (s) t.textEn = s.slice(0, 160);
}
timeline.sort((a, b) => a.year - b.year || a.entity.localeCompare(b.entity));
const conflicts = [];
for (const [k, m] of claims) if (m.size > 1 && new Set(m.values()).size > 1) { const [entity, predicate] = k.split('|'); conflicts.push({entity, predicate, values: [...m].map(([year, unit]) => ({year, unit}))}); }
for (const u of units.filter(x => x.lang === 'ja' && /差異があ|諸説/.test(x.text))) conflicts.push({entity: u.primary || u.entities[0] || u.doc, predicate: 'noted-uncertainty', values: [], unit: u.id});

/* ---------- write ---------- */
for (const u of units) delete u.sem;
const kb = {
  version: 2, schema: 'hirono-kb/2', sourceHash, preview: !!config.preview,
  stats: {units: units.length, entities: entities.size, concepts: concepts.length, edges: edges.length, associations: assoc.length, editorialDocs: docs.length, timeline: timeline.length, conflicts: conflicts.length},
  concepts,
  entities: [...entities.values()].map(e => ({id: e.id, type: e.type, ja: e.ja, en: e.en, aliases: e.aliases, attrs: e.attrs, url: e.url, pub: e.pub})),
  docs, units, edges, associations: assoc.slice(0, 400), neighbors, timeline, conflicts
};
const json = JSON.stringify(kb) + '\n';
if (json.length > 3_000_000) errors.push('kb.json exceeds 3 MB; shard editorial units before adding more text');
for (const w of warnings) console.warn('WARN', w);
if (errors.length) { for (const e of errors) console.error('ERROR', e); process.exit(1); }
if (args.includes('--check')) {
  const current = fs.existsSync(OUT) ? fs.readFileSync(OUT, 'utf8') : '';
  if (current !== json) { console.error('knowledge/kb.json is stale. Run: node scripts/build-knowledge.mjs'); process.exit(1); }
  console.log('kb.json up to date', kb.stats);
} else {
  fs.writeFileSync(OUT, json);
  console.log('wrote', path.relative(ROOT, OUT), (json.length / 1024).toFixed(1) + ' KB', kb.stats);
}
