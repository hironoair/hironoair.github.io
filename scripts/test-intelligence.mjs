import fs from 'node:fs';import vm from 'node:vm';import assert from 'node:assert/strict';
const ctx=vm.createContext({window:{},module:{exports:{}},URL});
for(const p of ['data.js','shops-data.js','heritage-data.js','intelligence-knowledge.js'])vm.runInContext(fs.readFileSync(p,'utf8'),ctx,{filename:p});
const K=ctx.module.exports,w=ctx.window;
const manual={documents:[{id:'TXT-TEST',title:'テスト資料 酉小屋',source:'TEST',status:'approved',text:'酉小屋の実験資料。',tags:['ritual']},{id:'TXT-DRAFT',title:'非公開資料',source:'TEST',status:'draft',text:'非公開'}]};
const rows=K.corpus(w.HIRONO_DATA,w.HIRONO_SHOPS,w.HIRONO_HERITAGE,null,manual,{preview:true},'ja');
assert.ok(rows.some(x=>x.id==='TXT-TEST-1'));assert.ok(!rows.some(x=>x.id.startsWith('TXT-DRAFT')));
for(const [q,ids] of [['中華料理 かなめ',['S006']],['酉小屋と現代アートの関係は？',['W-0009','W-0010']],['下北迫地蔵尊について',['H001']],['Roy Taroの作品',['W-0002','W-0003','W-0004']]])assert.ok(K.retrieve(rows,q).some(r=>ids.includes(r.id)),q);
assert.equal(K.retrieve(rows,'宇宙の年齢').length,0);assert.equal(K.retrieve(rows,'余白のアートフェアはどこで開催する').length,0);
const h=[rows.find(r=>r.id==='H001')];assert.ok(K.verify('1788年に建立された。[1]',h));assert.ok(!K.verify('9999年に建立された。[1]',h));assert.ok(!K.verify('1788年に建立された。[2]',h));assert.ok(!K.verify('1788年に建立された。',h));
const html=fs.readFileSync('intelligence.html','utf8'),ui=fs.readFileSync('intelligence-v6.js','utf8');new vm.Script(ui);
assert.ok(html.includes('intelligence-v6.js'));assert.ok(!/hi-consent|hi-enable|Qwen3|WebLLM|intelligence-worker\.js/.test(html));
assert.ok(!/navigator\.gpu|CreateMLCEngine/.test(ui));assert.ok(ui.includes("$('hi-semantic').onclick=semanticStart"));assert.ok(ui.includes('if(!confirm('));assert.ok(html.includes('id="hi-semantic"'));
const {gunzipSync}=await import('node:zlib');
const library=gunzipSync(fs.readFileSync('knowledge/library-units.json.gz')).toString('utf8');
assert.equal(JSON.parse(library).length,782);
const elements=new Map();
const el=()=>({textContent:'',value:'',dataset:{},children:[],append(...xs){this.children.push(...xs)},replaceChildren(...xs){this.children=xs},scrollHeight:0,scrollTop:0});
const document={documentElement:{},getElementById(id){if(!elements.has(id))elements.set(id,el());return elements.get(id)},querySelectorAll(){return []},createElement:el,createTextNode:x=>x};
const vctx=vm.createContext({document,navigator:{language:'ja',languages:['ja']},localStorage:{getItem(){return null},setItem(){}},addEventListener(){},console,URL,TextDecoder,DecompressionStream,Blob,Response,
 fetch:async p=>['knowledge/kb.json','knowledge/living-industry-v1.json','knowledge/folklore-v1.json'].includes(p)?{ok:true,text:async()=>fs.readFileSync(p,'utf8')}:p==='knowledge/library-units.json.gz'?{ok:true,arrayBuffer:async()=>Uint8Array.from(fs.readFileSync(p)).buffer}:{ok:false,status:404}});
vctx.window=vctx;
for(const p of ['data.js','shops-data.js','heritage-data.js','intelligence-knowledge.js','intelligence-text.js','intelligence-verify.js','intelligence-retrieval.js','intelligence-mind.js','marine-data.js','intelligence-conversation.js','navigator.js','heritage-folklore.js','intelligence-contextual.js','intelligence-v6.js'])vm.runInContext(fs.readFileSync(p,'utf8'),vctx,{filename:p});
for(let i=0;i<200&&!vctx.HironoIntelligenceV6.index;i++)await new Promise(r=>setTimeout(r,10));
const v6=vctx.HironoIntelligenceV6;
assert.ok(v6.index,'V6 initializes without WebGPU');
assert.equal(v6.index.units.filter(u=>u.library&&u.lang==='ja').length,461);
const folklore=JSON.parse(fs.readFileSync('knowledge/folklore-v1.json','utf8'));
assert.equal(folklore.units.length,60);assert.equal(new Set(folklore.units.map(u=>u.id)).size,60);
assert.equal(folklore.units.filter(u=>u.library.epistemic_type==='documented_tradition').length,40);
for(const q of ['蛇体の松','オオヒトの足跡','折木温泉の白鷺','高倉城の金の鶏'])assert.ok(v6.index.search(q,{k:6}).hits.some(h=>h.unit.id.startsWith('HIR-LEG-')),q);
for(const q of ['蛇体の松の伝説について教えて','オオヒトの足跡とは？','水前稲荷の白狐','水前稲荷の白狐の伝説を教えて','折木温泉の白鷺の伝説','高倉城の金の鶏とは','血の出の松の異伝を比較して','広野町の伝説を教えて']){
 const frame=vctx.HironoMind.analyze(q,{index:v6.index,memory:new vctx.HironoMind.Memory(),lang:'ja'});
 const a=v6.folkloreSource(q,frame);assert.ok(a?.items.length,q);assert.ok(a.items.every(x=>x.unitId.startsWith('HIR-LEG-')),q);assert.match(a.text,/史実/);if(q.includes('水前稲荷'))assert.ok(a.items.some(x=>x.unitId==='HIR-LEG-0001#ja'));
}
const supplement=JSON.parse(fs.readFileSync('knowledge/living-industry-v1.json','utf8'));
assert.equal(supplement.units.length,80);assert.equal(new Set(supplement.units.map(u=>u.library.domain)).size,11);
for(const q of ['広野町の町内総生産','広野町の家賃補助','広野町の農業経営体数','広野町の自治会','広野町の物価高騰対策'])assert.ok(v6.index.search(q,{k:6}).hits.some(h=>h.unit.id.startsWith('HIR-LIFE-')),q);
assert.match(v6.statistics('2015年と2020年の人口を比較して').text,/25\.31%/);
assert.match(v6.statistics('2015年と2020年の人口を比較して').text,/資料間の相違/);
async function chat(q){elements.get('hi-question').value=q;await elements.get('hi-form').onsubmit({preventDefault(){}});return elements.get('hi-log').children.at(-1).children.map(x=>x.textContent).join('\n')}
assert.match(await chat('こんにちは'),/こんにちは|はじめまして/);
assert.match(await chat('今日は疲れました'),/疲れ|休め|ゆっくり/);
assert.match(await chat('歴史に興味がある'),/歴史|伝説/);
assert.match(await chat('もっと教えて'),/伝承|伝説/);
assert.match(await chat('ありがとう'),/どういたしまして|お役に立|ありがとう/);
assert.match(await chat('運営に雨男がいるらしいんだが'),/雨男/);
assert.match(await chat('暮市の最中に凄い音がするらしいんだが'),/音の正体/);
assert.match(await chat('二ツ沼総合公園に戊辰戦争の落ち武者の幽霊が住んでいるらしいんだが'),/1868年/);
assert.match(await chat('戊辰戦争に関連する場所を見たい'),/戊辰戦争ゆかり/);
assert.match(await chat('広野で中華を食べたい'),/登録情報に一致/);
assert.match(await chat('広野駅周辺で作品を見たい'),/直線3km/);
assert.ok(vctx.HironoIntelligenceV7===v6);
assert.match(await chat('この辺りに伝説はある？'),/位置情報を許可/);
assert.match(await chat('この辺りに作品はある？'),/現在地を取得していません/);
assert.match(await chat('広野駅周辺の伝説'),/直線3km以内/);

elements.get('hi-question').value='酉小屋と現代アートの関係は？';await elements.get('hi-form').onsubmit({preventDefault(){}});
assert.match(elements.get('hi-log').children.at(-1).children.map(x=>x.textContent).join('\n'),/鳥小屋|酉小屋/);
for(const p of ['index.html','shops.html','heritage.html','weather.html','layers.html']){const s=fs.readFileSync(p,'utf8');assert.ok(s.includes('href="intelligence.html"'),p);assert.ok(!s.includes('intelligence-worker.js')&&!s.includes('src="intelligence.js"'),p)}
console.log('V6: source retrieval, evidence checks, model-free initialization, census comparison and isolated navigation passed');

assert.equal(vctx.HironoIntelligenceV8,v6);
const select=v6.chooseSemantic;
assert.equal(select({effectiveType:'4g',downlink:10,rtt:80},true),'deep');
assert.equal(select({effectiveType:'3g',downlink:1},true),'light');
assert.equal(select({effectiveType:'2g',downlink:.1},true),'core');
assert.equal(select({effectiveType:'4g',downlink:10,saveData:true},true),'core');
assert.equal(select(undefined,false),'core');
assert.equal(select(undefined,true),'light');
assert.equal(select(undefined,true,'deep'),'deep');
assert.equal(select({effectiveType:'4g',downlink:10},true,'core'),'core');
assert.equal(v6.semanticLevel,'core');
console.log('V8 adaptive network policy and model-free startup passed');
