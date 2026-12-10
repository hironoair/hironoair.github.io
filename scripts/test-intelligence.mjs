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
const html=fs.readFileSync('intelligence.html','utf8'),ui=fs.readFileSync('intelligence.js','utf8'),worker=fs.readFileSync('intelligence-worker.js','utf8');new vm.Script(ui);new vm.Script(worker);
assert.ok(html.includes('id="hi-consent"'));assert.ok(html.includes('id="hi-enable"'));assert.ok(!html.includes('intelligence-worker.js'));assert.ok(ui.includes("!$('hi-consent').checked"));assert.ok(worker.includes('CreateMLCEngine'));assert.ok(worker.includes('deleteModelAllInfoInCache'));
for(const p of ['index.html','shops.html','heritage.html','weather.html','layers.html']){const s=fs.readFileSync(p,'utf8');assert.ok(s.includes('href="intelligence.html"'),p);assert.ok(!s.includes('intelligence-worker.js')&&!s.includes('src="intelligence.js"'),p)}
console.log('V5: source retrieval, evidence checks, opt-in and isolated navigation passed');
