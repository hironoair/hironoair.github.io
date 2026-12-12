'use strict';
/* Hirono Intelligence V8: adaptive local cognitive intelligence; Core/Light/Deep. */
(() => {
  const $ = id => document.getElementById(id);
  const K = window.HironoIntelligenceKnowledge, R = window.HironoRetrieval, M = window.HironoMind;
  let lang = /^ja(?:-|$)/i.test(navigator.languages?.[0] || navigator.language || '') ? 'ja' : 'en';
  try { const v = localStorage.getItem('hirono-lang'); if (['ja', 'en'].includes(v)) lang = v; } catch {}
  const tr = (a, b) => lang === 'ja' ? a : b;
  let kb=null, web=null, index=null, loaded=false, loadPromise=null, legacy=false, libraryUnits=[], libraryState='pending', livingUnits=[], livingConcepts=[], livingState='pending', folkloreUnits=[], folkloreConcepts=[], folkloreState='pending', state='loading';
  const memory=new M.Memory();
  const mapMode=document.body?.dataset?.hironoAi==='map', spatial=window.HironoSpatial;if(mapMode)lang=document.documentElement.lang==='ja'?'ja':'en';
  let gpsPending=false,epoch=0,spatialTime=0,gpsPoint=null,gpsUntil=0,gpsTimer=null;
  function clearGPS(){if(gpsTimer!==null)clearTimeout(gpsTimer);gpsTimer=null;gpsPoint=null;gpsUntil=0;spatial?.setLocation(null);}
  function currentGPS(){if(Date.now()>=gpsUntil)clearGPS();return gpsPoint;}
  function retainGPS(p){clearGPS();gpsPoint=p;gpsUntil=Date.now()+15*60000;spatial?.setLocation(p);gpsTimer=setTimeout(clearGPS,15*60000);}
  function resetAll(){epoch++;spatialTime=0;memory.reset();conversation?.reset();spatial?.clearContext();clearGPS();}
  function clearConversation(){resetAll();$('hi-log').replaceChildren();}
  const conversation=window.HironoConversation?new window.HironoConversation.Session():null;
  const status=s=>$('hi-status').textContent=s;
  let semanticWorker=null,semanticState='off',semanticSeq=0,semanticPending=null,semanticTimer=null,semanticLevel='core';
  // Start with local search. Only eligible devices can upgrade after a question.
  function chooseSemantic(c,online=true,preference='auto'){
    if(preference==='core'||online===false||c?.saveData||/^(slow-2g|2g)$/.test(c?.effectiveType||'')||(Number.isFinite(c?.downlink)&&c.downlink<.5))return 'core';
    if(preference==='light')return 'light';
    const good=c?.effectiveType==='4g'&&Number(c.downlink)>=5&&(!Number.isFinite(c.rtt)||c.rtt<=250);
    if(preference==='deep'&&(!c||good))return 'deep';
    return good&&preference==='auto'?'deep':'light';
  }
  const network=()=>navigator.connection||navigator.mozConnection||navigator.webkitConnection;
  function semanticStop(message=''){clearTimeout(semanticTimer);semanticWorker?.terminate();semanticWorker=null;semanticState='off';semanticLevel='core';if(semanticPending){clearTimeout(semanticPending.timer);semanticPending.resolve([]);semanticPending=null;}$('hi-semantic-status').textContent=message||tr('Core：追加モデルなし','Core: no extra model');}
  function semanticLoad(level,allowFallback){
    clearTimeout(semanticTimer);semanticWorker?.terminate();semanticWorker=null;semanticLevel='core';semanticState='loading';
    $('hi-semantic-status').textContent=tr((level==='deep'?'Deep（約13MB）':'Light（約5MB）')+' を取得中。Coreで対話できます。','Loading '+(level==='deep'?'Deep (~13 MB)':'Light (~5 MB)')+'. Core chat remains available.');
    let w;const fail=()=>{if(w!==semanticWorker)return;if(level==='deep'&&allowFallback&&chooseSemantic(network(),navigator.onLine,'light')==='light'){semanticLoad('light',false);return;}semanticStop(tr('取得できないためCoreで対話を継続します。','Model unavailable; continuing in Core mode.'));};
    try{w=new Worker('intelligence-semantic-worker.js?v=8');semanticWorker=w;semanticTimer=setTimeout(fail,level==='deep'?30000:18000);w.onerror=fail;w.onmessage=({data:m})=>{if(w!==semanticWorker)return;
      if(m.type==='ready'){clearTimeout(semanticTimer);semanticState='ready';semanticLevel=level;$('hi-semantic-status').textContent=tr(level==='deep'?'Deep：高次元意味検索':'Light：軽量意味検索',level==='deep'?'Deep: higher-dimensional semantic search':'Light: compact semantic search');}
      else if(m.type==='error'){if(semanticState==='loading')fail();else semanticStop(tr('追加モデルの処理に失敗しました。Coreで続けます。','Model processing failed; continuing in Core.'));}
      else if(m.type==='rank'&&semanticPending?.id===m.id){const p=semanticPending;semanticPending=null;clearTimeout(p.timer);p.resolve(Array.isArray(m.hits)?m.hits:[]);}
    };w.postMessage({type:'init',level,rows:index.units.filter(u=>u.lang===lang&&u.type!=='reference'&&u.epistemic!=='unknown'&&u.library?.epistemic_type!=='unknown').slice(0,2500).map(u=>({id:u.id,doc:u.doc,text:(u.title+' '+u.text).slice(0,1800),title:u.title,body:u.text}))});
    }catch{if(w===semanticWorker||!semanticWorker){if(level==='deep'&&allowFallback&&chooseSemantic(network(),navigator.onLine,'light')==='light')semanticLoad('light',false);else semanticStop(tr('Coreで対話を継続します。','Continuing in Core mode.'));}}
  }
  let attempted=false;
  function semanticStart(){
    if(attempted||!index||semanticState!=='off'||!navigator.onLine)return;
    const c=network(),ram=navigator.deviceMemory;
    if(!c||!ram||ram<4||/iPhone|iPad|iPod/.test(navigator.userAgent)||!window.Worker)return;
    let level=chooseSemantic(c,true,'auto');
    if(level==='core')return;
    if(ram<8)level='light';
    attempted=true;
    semanticLoad(level,level==='deep');
  }
  function semanticNetworkChanged(){if(semanticState==='loading'&&chooseSemantic(network(),navigator.onLine,'light')==='core')semanticStop(tr('通信状況が悪化したため取得を中止しました。Coreで続けます。','Download stopped due to network conditions. Continuing in Core.'));}
  network()?.addEventListener?.('change',semanticNetworkChanged);window.addEventListener('offline',semanticNetworkChanged);
  function semanticRank(q){if(semanticState!=='ready'||!semanticWorker)return Promise.resolve([]);return new Promise(resolve=>{const id=++semanticSeq;const timer=setTimeout(()=>{if(semanticPending?.id===id){semanticPending=null;resolve([]);}},1200);semanticPending={id,timer,resolve};try{semanticWorker.postMessage({type:'rank',id,query:q});}catch{clearTimeout(timer);semanticPending=null;resolve([]);}});}

  const device={tier:'symbolic',evidenceChars:3200,maxTokensScale:1};
  function ui(){
    const ready=state==='ready'&&!gpsPending;
    if($('hi-near'))$('hi-near').disabled=!ready;
    $('hi-send').disabled=!ready; $('hi-question').disabled=!ready; $('hi-clear').disabled=!ready;
    $('hi-retry').hidden=state!=='error'; $('lang').disabled=state==='asking'||gpsPending;
    document.querySelectorAll('#hi-suggestions button,.hi-clarify button').forEach(b=>b.disabled=!ready);
  }
  function labels(){
    document.documentElement.lang=lang; document.querySelectorAll('[data-ja]').forEach(x=>x.textContent=x.dataset[lang]);
    $('lang').textContent=tr('EN','日本語');
    $('hi-question').placeholder=tr('こんにちは。広野について気軽に話しかけてください…','Say hello or ask about Hirono…');
    const examples=tr(['こんにちは','広野で中華を食べたい','広野駅周辺で作品を見たい','広野町の伝説を教えて'],['Hello','Chinese food in Hirono','Art near Hirono Station','Tell me about Hirono legends']);
    $('hi-suggestions').replaceChildren(...examples.map(q=>{const b=document.createElement('button');b.type='button';b.textContent=q;b.onclick=()=>ask(q);return b;}));
    renderKnowledge();ui();
  }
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
  async function getLiving() {
    const x=await getJSON('knowledge/living-industry-v1.json',350000);
    const ok=x?.version===1&&Array.isArray(x.units)&&x.units.length>0&&x.units.length<=500&&Array.isArray(x.concepts)&&x.concepts.length<=30&&new Set(x.units.map(u=>u.id)).size===x.units.length&&x.units.every(u=>u&&/^HIR-LIFE-\d{4}#(?:ja|en)$/.test(u.id)&&u.id===u.doc+'#'+u.lang&&['ja','en'].includes(u.lang)&&typeof u.title==='string'&&typeof u.text==='string'&&u.text.length<2000&&typeof u.sourceLabel==='string'&&/^https:\/\/(?:www\.town\.hirono\.fukushima\.jp|www\.pref\.fukushima\.lg\.jp|www\.affrc\.maff\.go\.jp)\//.test(u.url)&&u.kind==='editorial'&&u.library?.confidence==='verified_primary')&&x.units.every(u=>x.units.some(v=>v.doc===u.doc&&v.lang!==u.lang))&&x.concepts.every(c=>/^life-[a-z-]+$/.test(c.id)&&Array.isArray(c.aliases)&&c.aliases.every(a=>typeof a==='string'));
    livingState=ok?'ready':'failed';return ok?x:{units:[],concepts:[]};
  }
  async function getFolklore() {
    const x=await getJSON('knowledge/folklore-v1.json',250000);
    const ok=x?.version===1&&Array.isArray(x.units)&&x.units.length>0&&x.units.length<=400&&Array.isArray(x.concepts)&&x.concepts.length<=40&&new Set(x.units.map(u=>u.id)).size===x.units.length&&x.units.every(u=>u&&/^HIR-LEG-\d{4}#(?:ja|en)$/.test(u.id)&&u.id===u.doc+'#'+u.lang&&['ja','en'].includes(u.lang)&&typeof u.title==='string'&&typeof u.text==='string'&&u.text.length<2500&&typeof u.sourceLabel==='string'&&/^https:\/\/(?:www\.town\.hirono\.fukushima\.jp|www\.gimu\.fks\.ed\.jp|www\.nichibun\.ac\.jp|sekiei\.nichibun\.ac\.jp|opac\.library\.fcs\.ed\.jp)\//.test(u.url)&&u.kind==='editorial'&&u.library?.confidence==='source_record_verified'&&['fact','documented_tradition'].includes(u.library.epistemic_type))&&x.units.every(u=>x.units.some(v=>v.doc===u.doc&&v.lang!==u.lang))&&x.concepts.every(c=>/^folklore-[a-z-]+$/.test(c.id)&&Array.isArray(c.aliases)&&c.aliases.every(a=>typeof a==='string'));
    folkloreState=ok?'ready':'failed';return ok?x:{units:[],concepts:[]};
  }
  async function knowledge() {
    if (loadPromise) return loadPromise;
    loadPromise = (async () => {
      const [k, w, units, living, folklore] = await Promise.all([getJSON('knowledge/kb.json'), (async () => { try { return await window.HironoWebKnowledge?.load(); } catch { return null; } })(), getLibrary(), getLiving(), getFolklore()]);
      libraryUnits = units;livingUnits=living.units;livingConcepts=living.concepts;folkloreUnits=folklore.units;folkloreConcepts=folklore.concepts;
      kb = k && k.version === 2 && Array.isArray(k.units) ? k : null;
      if(kb){
        kb.units=kb.units.filter(u=>u.type!=='shop');
        kb.entities=kb.entities.filter(e=>e.type!=='shop');
      }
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
    index = R.createIndex({...kb,concepts:[...(kb.concepts||[]),...livingConcepts,...folkloreConcepts]}, {lang, preview: !!window.HIRONO_CONFIG?.preview, extraUnits: [...R.webUnits(web, lang), ...libraryUnits.filter(u => u.lang === lang), ...livingUnits.filter(u => u.lang === lang),...folkloreUnits.filter(u => u.lang === lang)]});
    renderKnowledge();
  }
  function renderKnowledge() {
    $('hi-knowledge-count').textContent = loaded && index
      ? tr(`検索単位：${index.stats.units}件・概念${index.concepts.size}・関係${(kb.edges || []).length}${legacy ? '（簡易モード）' : ''}`, `Searchable units: ${index.stats.units}, concepts ${index.concepts.size}, relations ${(kb.edges || []).length}${legacy ? ' (fallback mode)' : ''}`)
      : tr('知識資料を読み込み中です。', 'Loading knowledge sources.');
    if (loaded && libraryState === 'ready') $('hi-knowledge-count').textContent += tr(' ／ Knowledge Library v1.0：391件（日英各391件）', ' / Knowledge Library v1.0: 391 units per language');
    if (loaded && libraryState === 'failed') $('hi-knowledge-count').textContent += tr(' ／ 追加ライブラリを読み込めませんでした。既存資料で動作しています。', ' / Additional library could not load; using existing sources.');
    if(loaded&&livingState==='ready') $('hi-knowledge-count').textContent += tr(' ／ 暮らし・産業の追加資料：'+(livingUnits.length/2)+'件（日英対応）',' / Living and industry supplement: '+(livingUnits.length/2)+' bilingual records');
    if(loaded&&livingState==='failed') $('hi-knowledge-count').textContent += tr(' ／ 暮らし・産業の追加資料は取得できませんでした。',' / Living and industry supplement unavailable.');
    if(loaded&&folkloreState==='ready') $('hi-knowledge-count').textContent += tr(' ／ 伝承・伝説の追加資料：'+(folkloreUnits.length/2)+'件（日英対応）',' / Folklore supplement: '+(folkloreUnits.length/2)+' bilingual records');
    if(loaded&&folkloreState==='failed') $('hi-knowledge-count').textContent += tr(' ／ 伝承資料は取得できませんでした。',' / Folklore supplement unavailable.');
    $('hi-editorial').replaceChildren(...(kb?.docs || []).map(d => { const li = document.createElement('li'); li.textContent = d.title + ' — ' + d.source + (d.date ? ' · ' + d.date : ''); return li; }));
  }

  /* ---------- rendering ---------- */
  const BADGE = {
    spatial:['地点検索・登録情報','Spatial directory'], contextual:['伝聞・関連資料','Hearsay / related sources'],
    social: ['対話','Conversation'],
    marine: ['最新の海洋モデル予報','Latest marine model forecast'], canned: ['案内', 'Guide'], live: ['リアルタイム情報は対象外', 'No live data'], clarify: ['確認', 'Clarify'], direct: ['資料から直接回答', 'Direct from sources'], aggregate: ['資料を集計', 'Computed from sources'],
    extract: ['資料の抜粋', 'Source excerpt'], abstain: ['資料不足', 'Insufficient sources'], generate: ['資料に基づく構成', 'Source-based composition'], synthesize: ['資料の比較', 'Source comparison'], reason: ['事実＋考察', 'Facts + interpretation'], creative: ['創作', 'Creative']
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
    if(o.cards?.length){const div=document.createElement('div');div.className='v7-results';for(const c of o.cards){if(!c.url||!(/^(?:\.\/|heritage\.html|shops\.html|weather\.html|layers\.html|intelligence\.html)(?:[?#].*)?$/.test(c.url)||/^https:\/\//.test(c.url)))continue;const a=document.createElement('a');a.className='v7-result';a.href=c.url;const work=c.url.match(/(?:\?|&)work=(W-\d{4})/);if(mapMode&&work&&window.hironoShowWork){a.onclick=e=>{if(window.hironoShowWork(work[1]))e.preventDefault()}}if(/^https:\/\//.test(c.url)){a.target='_blank';a.rel='noopener noreferrer'}const title=document.createElement('strong');title.textContent=c.title;a.append(title);if(c.detail){const small=document.createElement('small');small.textContent=c.detail;a.append(small)}div.append(a)}box.append(div);}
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
        if (r.url && (/^https?:\/\//i.test(r.url) || /^[a-z0-9][a-z0-9_./#?=&%-]*$/i.test(r.url))) { a.href = r.url; if (/^https:/.test(r.url)) { a.target = '_blank'; a.rel = 'noopener noreferrer'; } }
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


  // Population series from Knowledge Library v1.0 statistics/population.csv.
  // Only the census definition; competing values are kept separately.
  const census=[[1920,5202,0],[1930,4672,0],[1940,4853,0],[1950,6214,0],[1955,6532,1],[1960,5934,0],[1970,4939,0],[1975,4796,1],[1980,5335,0],[1990,5591,0],[1995,5767,2],[2000,5813,2],[2005,5533,2],[2010,5418,2],[2015,4319,2],[2020,5412,2]];
  const alternate={1980:4796,2015:4323,2020:5408};
  const statSources=[
    ['Hirono, Fukushima','https://en.wikipedia.org/wiki/Hirono,_Fukushima'],
    ['第２期広野町まち・ひと・しごと創生推進計画','https://www.chisou.go.jp/tiiki/tiikisaisei/plan/a(954).pdf'],
    ['City Population — Hirono','https://citypopulation.de/en/japan/fukushima/_/07541__hirono']
  ];
  function statistics(q){
    if(!/人口|population/i.test(q)||/密度|年齢|世帯|外国|男女|出生|死亡|転入|転出|推計|住民基本台帳|登録|現在|最新|今年|今日|density|age|household|foreign|male|female|birth|death|migration|projection|registered|current|latest|today/i.test(q))return null;
    const years=[...new Set((q.normalize('NFKC').match(/(?:19|20)\d{2}/g)||[]).map(Number))].sort((a,b)=>a-b);
    if(years.length!==2||!/比較|変化|増減|増加|減少|差|割合|率|compare|change|difference|increase|decrease|percent/i.test(q))return null;
    const a=census.find(r=>r[0]===years[0]),b=census.find(r=>r[0]===years[1]);
    if(!a||!b)return {text:tr('指定年の国勢調査人口がそろっていません。欠損年は補間しません。','Census data are missing for a requested year; missing years are not interpolated.'),items:[]};
    const items=[], cite=(id,body)=>{let it=items.find(x=>x.sid===id);if(!it){it={sid:id,n:items.length+1,title:statSources[id][0],url:statSources[id][1],label:tr('国勢調査人口・資料参照日 2026-12-10','Census population · accessed 2026-12-10'),text:''};items.push(it);}it.text+=(it.text?' / ':'')+body;return '['+it.n+']';};
    const num=n=>n.toLocaleString(lang), signed=n=>(n>0?'+':'')+num(n);
    const av=cite(a[2],a[0]+': '+num(a[1])),bv=cite(b[2],b[0]+': '+num(b[1]));
    let text=tr('国勢調査（常住人口、各年10月1日）を比較します。','Comparison of census resident population (October 1 of each year).')+'\n'+a[0]+': '+num(a[1])+tr('人',' people')+av+'\n'+b[0]+': '+num(b[1])+tr('人',' people')+bv+'\n'+tr('差：','Difference: ')+signed(b[1]-a[1])+tr('人',' people')+' / '+signed(Math.round((b[1]-a[1])/a[1]*10000)/100)+'%';
    const conflict=[a,b].filter(r=>alternate[r[0]]!==undefined);
    if(conflict.length)text+='\n'+tr('資料間の相違（地域再生計画）：','Conflicting figures (regional revitalization plan): ')+conflict.map(r=>r[0]+': '+num(alternate[r[0]])+cite(1,r[0]+': '+num(alternate[r[0]]))).join(' / ')+tr('。計算は上記の主系列によります。',' . Calculation uses the main series above.');
    return {text,items};
  }
  const epi={fact:['事実','Fact'],statistic:['統計','Statistic'],documented_tradition:['伝承','Recorded tradition'],inference:['推論','Inference'],interpretation:['考察','Interpretation'],hypothesis:['仮説','Hypothesis'],disputed:['資料間の相違','Conflicting sources'],unknown:['不明','Unknown'],tradition:['伝承','Tradition']};
  function enrich(items){
    return items.map(it=>{
      const u=index.byId.get(it.unitId)||index.docs.get(it.doc)?.[lang];const e=u?.library?.epistemic_type||it.epistemic;
      const lab=epi[e]?tr(...epi[e]):tr('登録資料','Registered source');
      return {...it,epi:e,label:lab+' / '+it.label+(it.asOf?' / '+tr('基準日 ','As of ')+it.asOf:'')};
    });
  }
  function compose(turn,items){
    if(turn.route==='creative')return tr('V8は資料に基づく回答に特化しています。自由な詩や物語の生成は行いません。','V8 specializes in source-based answers, not free-form poems or stories.');
    if(!items.length)return tr('資料から回答を構成できませんでした。','The sources do not support an answer.');
    const lines=[],facts=items.filter(x=>['fact','statistic','documented_tradition','tradition'].includes(x.epi)),other=items.filter(x=>!facts.includes(x));
    const line=x=> '・'+x.title+' — '+(epi[x.epi]?tr(...epi[x.epi]):tr('登録資料','Registered source'))+'：'+x.text+(x.asOf?' ('+tr('基準日 ','as of ')+x.asOf+')':'')+' ['+x.n+']';
    lines.push(turn.route==='synthesize'?tr('比較できる資料：','Sources for comparison:'):tr('資料に基づく回答：','Source-based answer:'));
    lines.push(...facts.map(line));
    if(other.length)lines.push(tr('考察・推論・不確かな記録（事実と区別）：','Interpretation, inference and uncertain records (distinct from facts):'),...other.map(line));
    if(turn.route==='synthesize'||turn.route==='reason'){
      const trace=turn.trace?.find(x=>x.compare)?.compare;
      if(trace?.shared?.length){const shared=trace.shared.filter(x=>!['art','history','culture','heritage','artist','air','belief'].includes(x.id)).slice(0,4).map(x=>index.concepts.get(x.id)?.[lang]).filter(Boolean);if(shared.length)lines.push(tr('比較の手がかり（共通概念であり、因果関係を示すものではありません）：','Comparison cues (shared concepts, not causal evidence): ')+shared.join(tr('・',', ')));}
      if(turn.evidence.relations?.length)lines.push(tr('登録資料上の関係：','Registered relationships:'),...turn.evidence.relations.map(r=>'・'+r.text+' ['+r.n+']'));
      lines.push(tr('資料に明示されない因果関係や結論は断定できません。','Causal links or conclusions not stated by the sources cannot be established.'));
    }
    return lines.join('\n');
  }
  // Artist-supplied artwork descriptions: answer specific fields from the matching
  // primary source rather than treating every "who" question as authorship.
  function artistSource(q){
    const fold=x=>String(x||'').normalize('NFKC').toLowerCase().replace(/\s+/g,'');
    const v=fold(q);
    if(/現在|どこ|場所|鑑賞|展示中|営業|住所|アクセス|where|location|address|currently|open/i.test(q))return null;
    if(!/制作|素材|技法|サイズ|大きさ|寸法|内容|解説|意味|背景|共同|協働|朗読|箏|ピアノ|詩|音楽|誰|いつ|年|何|教え|について|created|made|material|medium|size|dimension|collaborat|perform|read|poet|piano|koto|who|when|what|about|describe/i.test(q))return null;
    const works=(window.HIRONO_DATA?.works||[]).filter(w=>w.content_source_verified==='yes'&&[w.title_ja,w.title_en].some(n=>n&&v.includes(fold(n))));
    if(works.length!==1)return null;
    const w=works[0], doc='TXT-ROY-'+w.work_id+'-'+lang.toUpperCase();
    const units=index.units.filter(u=>u.doc===doc&&u.lang===lang);
    if(!units.length)return null;
    const text=units.map(u=>u.text).join(lang==='ja'?' ':' ');
    const item={n:1,title:lang==='ja'?w.title_ja:w.title_en,url:units[0].url,label:tr('作家公式資料・2026-12-10参照','Artist primary source · accessed 2026-12-10'),text};
    let answer=lang==='ja'?w.description_ja:w.description_en;
    if(w.work_id==='W-0014'){
      if(/朗読|reading|narrat|reader/i.test(q))answer=tr('朗読は坂城日日です。','The reading is by Hibi SAKAKI.');
      else if(/箏|琴|koto/i.test(q))answer=tr('箏は中しま りんです。','The koto is played by Rin NAKASHIMA.');
      else if(/ピアノ|piano/i.test(q))answer=tr('ピアノは後藤魂です。','The piano is played by Tamashi GOTO.');
    }
    return {text:answer+' [1]',items:[item]};
  }
  // Folklore-specific retrieval: keep recorded variants together, not unrelated lexical matches.
  function folkloreSource(q,frame){
    if(!folkloreUnits.length||!frame||!['fact','explain','compare','reason'].includes(frame.primary)||frame.time?.years?.length||frame.time?.period||frame.presupposition||frame.unknownAttr)return null;
    if(/営業|開館|現在|今日|明日|アクセス|住所|行き方|料金|予約|安全|治療|効能|実在する|本当ですか|open now|currently|address|directions|price|safe|medical/i.test(q))return null;
    const fold=s=>String(s||'').normalize('NFKC').toLowerCase().replace(/\s+/g,'');
    const s=fold(q),generic=/伝説|伝承|民話|昔話|怪異|妖怪|言い伝え|由来|異伝|物語|legend|folklore|folktale|oraltradition|origin|variant/i.test(q);
    const weakAlias=new Set(['タカ','南山','井戸','お松','与吉','潮垢離','水垢離','広野町史','源義家','源頼義','白鷺']);
    const named=folkloreConcepts.filter(c=>c.id!=='folklore-local'&&c.id!=='folklore-bibliography').map(c=>({id:c.id,m:c.aliases.filter(a=>a.length>=3&&!weakAlias.has(a)&&s.includes(fold(a)))})).filter(x=>x.m.length);
    const distinctive=/蛇体の松|ハイザク|オオヒト|白狐|狐火|木馬物語|血の出|金の(?:鶏|ニワトリ)|黄金の鶏|折木温泉|Jatai Pine|Haizaku|giant footprint|white fox|wooden horse|golden rooster|Hinode Pine/i.test(q);
    const overview=/^(?:広野町?の)?(?:伝説|伝承|民話|昔話|怪異|妖怪)(?:には?どんなものがある|について|を教えて(?:ください)?|は何|は|とは|はある|一覧|を知りたい)?[？?。！!]*$|^(?:tell me about |what are )?(?:hirono(?:'s)? )?(?:local )?(?:legends|folklore|folktales)[?.!]*$/i.test(q.trim());
    if(!overview&&(!named.length||(!generic&&!distinctive)))return null;
    const base=folkloreUnits.filter(x=>x.lang===lang&&x.library.epistemic_type==='documented_tradition');
    let rows=[];
    if(overview){
      const seen=new Set();rows=base.filter(x=>{const id=x.concepts[0];if(seen.has(id))return false;seen.add(id);return true}).slice(0,8);
    }else{
      const ids=new Set(named.map(x=>x.id));
      rows=base.filter(x=>x.concepts.some(c=>ids.has(c))).slice(0,8);
    }
    if(!rows.length)return null;
    const items=rows.map((x,i)=>({n:i+1,doc:x.doc,unitId:x.id,title:x.title,url:x.url,label:tr('伝承の記録・史実性は未確認','Recorded tradition, not verified historical events')+' / '+x.sourceLabel,text:x.text}));
    const intro=overview?tr('広野町に記録されている伝承の例です。','Examples of recorded Hirono legends.'):tr('関連する伝承を出典別に示します。','Here are the recorded traditions, separated by source.');
    const text=intro+'\n'+items.map(x=>'・'+x.title+'：'+x.text+' ['+x.n+']').join('\n')+'\n'+tr('伝承が資料に記録されていることと、物語の出来事が史実であることは異なります。','Documentation of a tradition does not establish its events as historical facts.');
    return {text,items};
  }
  async function ask(q,near=false){
    q=String(q||'').trim().slice(0,600);if(!q||state!=='ready'||gpsPending)return;
    if(!near)semanticStart();
    $('hi-question').value='';add('user',q);state='asking';ui();status(tr('資料を照合しています…','Checking sources…'));
    try{
      const C=window.HironoConversation;currentGPS();
      const supply=[
        ['sweets',/和菓子|まんじゅう|饅頭|wagashi/i,'和菓子','Wagashi'],
        ['home',/ホームセンター|コメリ|home improvement|DIY store/i,'ホームセンター','Home improvement'],
        ['paper',/文房具|文具|事務用品|stationery/i,'文具','Stationery'],
        ['materials',/工具|金物|木材|材木|石材|製材|建築資材|素材屋|hardware store|timber|stone supplier/i,'工具・素材','Tools & materials']
      ].find(([,pattern])=>pattern.test(q));
      if(supply&&!/営業時間|定休日|営業中|今開いて|open now|opening hours/i.test(q)){
        const [key,,ja,en]=supply;
        const products=(window.HIRONO_SHOPS||[]).filter(s=>s.section===key);
        const items=products.filter(s=>![['木材|材木|製材|timber','木材'],['石材|stone','石材'],['工具|金物|hardware','金物']].some(([p,t])=>key==='materials'&&new RegExp(p,'i').test(q)&&!s.tags_ja.includes(t)));
        const matches=items.length?items:products;
        add('assistant',tr(ja,en)+' · '+tr(key==='home'||key==='sweets'?'近隣の楢葉町からご案内します。':'広野町内の相談先です。品揃えや小口販売は事前にご確認ください。',key==='home'||key==='sweets'?'Nearby Naraha.':'Hirono. Confirm stock and small orders in advance.'),{cards:matches.map(s=>({title:tr(s.name,s.en),detail:[s.address,s.phone,tr(s.noteJa,s.noteEn)].join(' · '),url:'./?layers=food&shop='+key+'#'+s.id}))});
        return;
      }
      if(/営業時間|定休日|営業中|今開いて|open now|opening hours/i.test(q)){
        const norm=x=>String(x||'').normalize('NFKC').toLowerCase().replace(/[\s・]/g,'');
        const matches=(window.HIRONO_SHOPS||[]).filter(s=>[s.name,s.en,...(s.aliases||[]),s.name.replace(/^(お昼ごはん|呑み喰い処|食と味の店|居酒屋|そば処|寿し膳|ちょい呑み|フルーツパーラー|カフェ・レストラン|お食事処|和風料理|惣菜・弁当)/,'')].some(n=>norm(n).length>=2&&norm(q).includes(norm(n))));
        const s=matches.length===1?matches[0]:null;
        const desc=s?[tr(s.name,s.en),tr(s.hours,s.hoursEn),s.closed?tr('休み '+s.closed,'Closed '+s.closedEn):'',tr(s.noteJa,s.noteEn),s.phone].filter(Boolean).join(' · '):'';
        add('assistant',[desc,tr('本日の営業状況は店舗に直接ご確認ください。','Check with the business for today’s hours.')].filter(Boolean).join('\n'),
          {cards:[{title:tr('飲食・商店の一覧','Local businesses'),url:'./?layers=food'+(s?'#'+s.id:''),detail:''}]});return;
      }
      if(spatialTime&&Date.now()-spatialTime>15*60000){spatial?.clearContext();spatialTime=0;}
      q=C?.stripGreeting(q)||q;
      const social=near?null:conversation?.reply(q,lang);
      if(social?.query){q=social.query;memory.reset();}
      else if(social){if(social.intent==='topicChange'||social.intent==='urgent'){memory.reset();spatial?.clearContext();spatialTime=0;}add('assistant',social.text,{route:'social',links:social.links});return;}
      else conversation?.knowledge();
      if(spatial)await spatial.load();
      const contextual=near?null:window.HironoContextual?.answer(q,lang,window.HIRONO_HERITAGE?.sites||[]);
      if(contextual){memory.reset();spatial?.clearContext();add('assistant',contextual.text,{route:'contextual',items:contextual.items,links:contextual.links});return;}
      if(!near&&/伝承|伝説|民話|legend|folklore|folktale/i.test(q)&&/近く|周辺|この辺|現在地|near|around here|nearby/i.test(q)){
        const point=/広野駅|Hirono Station/i.test(q)?[37.21222,140.99917]:currentGPS();
        const F=window.HironoHeritageFolklore,C=window.HironoContextual;
        if(F&&C&&folkloreUnits.length){const sites=F.create({version:1,units:folkloreUnits},window.HIRONO_HERITAGE?.sites||[]);const f=C.nearbyFolklore(point,lang,sites);memory.reset();spatial?.clearContext();spatialTime=0;add('assistant',f.text,{route:'spatial',items:f.items,cards:f.cards});return;}
        add('assistant',tr('位置と伝承を結ぶ資料を読み込めませんでした。','Location-linked folklore data could not be loaded.'),{route:'abstain'});return;
      }
      const historicalPlaces=near?null:window.HironoContextual?.relatedPlaces(q,lang,window.HIRONO_HERITAGE?.sites||[]);
      if(historicalPlaces){memory.reset();spatial?.clearContext();add('assistant',historicalPlaces.text,{route:'direct',items:historicalPlaces.items,cards:historicalPlaces.cards});return;}
      const marine=window.HironoMarineData,request=near?null:marine?.intent(q);
      if(request){
        memory.reset();spatial?.clearContext();spatialTime=0;
        if(request.unsupported){add('assistant',tr('過去や任意の日時の海洋データは確認できません。現在・今日から3日後までの予報を質問してください。','Historical or arbitrary-time marine data are unavailable. Ask for current values or forecasts up to three days ahead.'),{route:'abstain'});return;}
        const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),12000);
        let values=null;
        try{const r=await fetch(marine.url(request.site),{signal:controller.signal,credentials:'omit',cache:'no-cache'});if(r.ok)values=marine.extract(await r.json(),request);}catch{}finally{clearTimeout(timer);}
        const text=marine.answer(values,lang,request);
        add('assistant',text||tr('現在、海洋予報データを取得できません。推測で数値を回答することはしません。','Marine forecast unavailable. I will not guess the values.'),{route:text?'marine':'abstain',links:[{title:'Open-Meteo Marine API',url:'https://open-meteo.com/en/docs/marine-weather-api'}]});return;
      }
      const primary=near?null:artistSource(q);
      if(primary){spatial?.clearContext();spatialTime=0;add('assistant',primary.text,{route:'direct',items:primary.items});return;}
      const stat=near?null:statistics(q);
      if(stat){spatial?.clearContext();spatialTime=0;add('assistant',stat.text,{route:stat.items.length?'aggregate':'abstain',items:stat.items});return;}
      const normalized=q.replace(/ロイ[・･\s]?タロウ/g,'Roy Taro');
      const frame=M.analyze(normalized,{index,memory,lang});
      const folklore=near?null:folkloreSource(normalized,frame);
      if(folklore){memory.reset();spatial?.clearContext();spatialTime=0;add('assistant',folklore.text,{route:'extract',items:folklore.items});return;}
      // Directory searches and location lookups are tools of the same V7 router.
      // Keep knowledge questions (including artwork interpretation) on the evidence engine.
      const spatialQuery=near||!!spatialTime&&/^(?:ほか|ほかには|他には|もっと|もっと見たい|ほかの候補|more|show more|any others|作者は|作家は|歴史は|由来は|まだある)[？?。]*$/i.test(q)||/近く|周辺|現在地|この辺|このあたり|around here|どこ|場所|住所|行き方|電話|営業時間|定休日|メニュー|食べ|飲食店|ランチ|カフェ|ラーメン|中華|コンビニ|見たい|探す|地図|天気|気温|日の出|日の入り|潮位|満潮|干潮|near|where|address|phone|opening hours|menu|restaurant|lunch|food|cafe|weather|sunrise|sunset|tide|map|show|find/i.test(q)||/^(?:広野町?の)?(?:作品|史跡|神社|店舗|飲食店|artworks|heritage)[？?。]*$/i.test(q);
      if(spatial&&spatialQuery){let result=spatial.answer(q,near);if(result.kind==='weather')result=await spatial.weatherAnswer(result);if(result.kind!=='unknown'||near||/現在地|周辺|近く|この辺|このあたり|around here|nearby|near me|今営業|営業中|open now/i.test(q)){spatialTime=result.kind==='match'?Date.now():0;memory.reset();add('assistant',result.text,{route:'spatial',cards:result.cards});return;}}
      else spatial?.clearContext();
      spatialTime=0;
      const eligible=!/余白のアートフェア|yohaku art fair/i.test(normalized)&&['fact','explain','compare','reason'].includes(frame.primary)&&!frame.ambiguous&&!frame.presupposition&&!frame.unknownAttr&&!frame.entities.length&&!frame.time.years.length&&!frame.time.period;
      const semantic=eligible?await semanticRank(frame.resolvedQuery):[];
      const scores=new Map(semantic.filter(h=>index.byId.has(h.id)&&Number.isFinite(h.score)).map(h=>[h.id,h.score]));
      const turn=M.respond(normalized,{index,memory,lang,device:{...device,semanticScores:scores}});
      const items=enrich(turn.evidence.items);
      let a=turn.answer;
      if(turn.frame.primary==='meta')a={text:tr('V8は生成LLMを使わず、対話ルール、資料検索・知識グラフ・記号処理・統計計算と任意の意味解析モデルで回答を構成します。質問と回答を外部に送信・永続保存・学習しません。','V8 composes answers using conversation rules, retrieval, a knowledge graph, symbolic processing, statistics and an optional semantic encoder, without a generative LLM. Chats are not transmitted, persistently stored or used for learning.'),confidence:'high'};
      else if(turn.prompt)a={text:compose(turn,items),confidence:'medium'};
      if(turn.route==='abstain'&&semantic.length&&eligible){const seen=new Set();const related=semantic.filter(h=>h.score>=.58&&index.byId.has(h.id)&&!seen.has(h.doc)&&seen.add(h.doc)).slice(0,3);if(related.length){const hits=related.map(h=>{const u=index.byId.get(h.id);return {doc:u.doc,unit:u,matched:u,score:h.score}});const ev=index.pack(hits,{query:normalized,budget:1000,maxItems:3,maxRelations:0});const refs=enrich(ev.items);if(refs.length){add('assistant',a.text+'\n'+tr('意味が近い可能性のある資料を示します。質問の答えであることは確認できていません。','These sources may be semantically related; they are not verified answers.'),{route:'abstain',items:refs,links:a.links});return;}}}
      add('assistant',a.text,{route:turn.prompt?(turn.route==='creative'?'canned':turn.route):turn.route,items,clarify:turn.clarify,links:a.links,notes:turn.notes});
      memory.update(turn,a);
    }catch(e){console.error(e);add('assistant',tr('回答処理に失敗しました。質問を言い換えて再試行してください。','Answer processing failed. Please rephrase and retry.'),{route:'abstain'});}
    finally{state='ready';status(tr('質問を入力してください','V8 ready'));ui();}
  }
  async function start(){
    state='loading';ui();status(tr('知識資料を読み込み中…','Loading knowledge sources…'));
    try{await knowledge();if(!index)throw Error('No index');state='ready';status(tr('質問を入力してください','V8 ready — no model download'));}
    catch(e){console.error(e);loadPromise=null;state='error';status(tr('資料の読み込みに失敗しました。再試行してください。','Knowledge loading failed. Please retry.'));}ui();
  }
  if(mapMode){new MutationObserver(()=>{const next=document.documentElement.lang==='ja'?'ja':'en';if(next===lang)return;if(state==='asking'||gpsPending){document.documentElement.lang=lang;return;}semanticStop();lang=next;clearConversation();if(loaded)rebuild();labels();}).observe(document.documentElement,{attributes:true,attributeFilter:['lang']});}
  else $('lang').onclick=()=>{semanticStop();lang=tr('en','ja');try{localStorage.setItem('hirono-lang',lang);}catch{}clearConversation();if(loaded)rebuild();labels();if(state==='ready')status(tr('質問を入力してください','V8 ready'));};

  $('hi-clear').onclick=()=>{clearConversation();};
  if($('hi-near'))$('hi-near').onclick=()=>{if(state!=='ready'||gpsPending)return;if(!navigator.geolocation){add('assistant',tr('現在地を取得できません。広野駅周辺など地点名を指定してください。','Location unavailable. Specify a place such as Hirono Station.'),{route:'spatial'});return;}const gpsEpoch=epoch;gpsPending=true;ui();status(tr('現在地を取得中…','Requesting location…'));navigator.geolocation.getCurrentPosition(p=>{gpsPending=false;if(gpsEpoch!==epoch){ui();return;}retainGPS([p.coords.latitude,p.coords.longitude]);ui();ask(tr('現在地周辺を探す','Find places nearby'),true);},()=>{gpsPending=false;if(gpsEpoch!==epoch){ui();return;}clearGPS();ui();status(tr('質問を入力してください','V8 ready'));add('assistant',tr('現在地を取得できませんでした。位置情報の許可を確認するか、地点名を指定してください。','Location unavailable. Check permission or specify a place.'),{route:'spatial'});},{timeout:10000,maximumAge:60000});};
  $('hi-form').onsubmit=e=>{e.preventDefault();return ask($('hi-question').value);};
  $('hi-retry').onclick=start;
  window.addEventListener('pagehide',()=>{semanticStop();clearConversation();});
  labels();const ready=start();
  window.HironoIntelligenceV8={get index(){return index;},get semanticLevel(){return semanticLevel;},chooseSemantic,statistics,compose,artistSource,folkloreSource,ready,ask};window.HironoIntelligenceV7=window.HironoIntelligenceV6=window.HironoIntelligenceV8;
})();
