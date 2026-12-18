import fs from 'node:fs';import vm from 'node:vm';import assert from 'node:assert/strict';import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),F=require('../heritage-folklore.js');
const w={};vm.runInNewContext(fs.readFileSync('heritage-data.js','utf8'),{window:w});
const raw=JSON.parse(fs.readFileSync('knowledge/folklore-v1.json','utf8')),sites=F.create(raw,w.HIRONO_HERITAGE.sites),byId=new Map(sites.map(s=>[s.id,s]));
const mapped=s=>Number.isFinite(s.lat)&&Number.isFinite(s.lng)&&s.access!=='restricted';
assert.equal(sites.length,w.HIRONO_HERITAGE.sites.length+2);
assert.equal(sites.filter(s=>s.folklore.length).length,13);assert.equal(sites.filter(s=>s.folklore.length&&mapped(s)).length,10);
for(const s of w.HIRONO_HERITAGE.sites){assert.equal(byId.get(s.id).lat,s.lat);assert.equal(byId.get(s.id).lng,s.lng);assert.equal(byId.get(s.id).access,s.access)}
for(const [id,docs] of Object.entries(F.config.links)){assert.ok(byId.has(id));assert.equal(byId.get(id).folklore.length,docs.length);}
for(const id of ['H004','H016','H038'])assert.ok(!mapped(byId.get(id)));
assert.ok(!sites.some(s=>s.folklore.some(r=>['HIR-LEG-0011','HIR-LEG-0012'].includes(r.id))));
assert.match(F.searchText(byId.get('H012')),/白狐/);assert.match(F.searchText(byId.get('H017')),/golden rooster/i);
for(const lang of ['ja','en']){const h=F.render(byId.get('H014'),lang,true,sites);assert.match(h,/<details>/);assert.match(h,/https:\/\/www\.nichibun\.ac\.jp/);assert.match(h,lang==='ja'?/史実未確認/:/historicity unverified/);assert.match(h,lang==='ja'?/高倉山城跡/:/Mount Takakura Castle Ruins/);}
assert.equal(F.render(byId.get('H002'),'ja'),'');
assert.ok(F.create(null,w.HIRONO_HERITAGE.sites).every(s=>!s.folklore.length));
const html=fs.readFileSync('heritage.html','utf8'),js=fs.readFileSync('heritage.js','utf8');new vm.Script(js);assert.match(html,/id="folklore-only"/);assert.match(html,/heritage-folklore\.js/);assert.match(js,/F\.render\(s,lang,popup,sites\)/);assert.match(js,/F\?\.searchText\(s\)/);
console.log('Heritage folklore: bilingual records, 13 linked sites, 10 mapped, variants, search, sources and access safeguards passed');
