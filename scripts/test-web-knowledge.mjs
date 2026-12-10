import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
const ctx=vm.createContext({module:{exports:{}},URL});vm.runInContext(fs.readFileSync('navigator-web.js','utf8'),ctx);const e=ctx.module.exports;
const seed=JSON.parse(fs.readFileSync('knowledge-seed.json','utf8'));const idx=e.merged(seed,null),clock=Date.parse('2026-12-10T08:00:00Z');
const tests=[
  [
    "ja",
    "広野町の人口",
    "web-fact",
    "4,447"
  ],
  [
    "ja",
    "広野町の人口は何人ですか",
    "web-fact",
    "4,447"
  ],
  [
    "ja",
    "広野町の世帯数",
    "web-fact",
    "2,376"
  ],
  [
    "ja",
    "広野町の実質人口",
    "web-fact",
    "5,060"
  ],
  [
    "ja",
    "広野町の面積",
    "web-fact",
    "58.63"
  ],
  [
    "ja",
    "広野町で今後開催されるイベントは？",
    "web-reference",
    "event_calendar.html"
  ],
  [
    "ja",
    "広野町のバス時刻表",
    "web-reference",
    "1001821.html"
  ],
  [
    "ja",
    "広野町の商工会",
    "web-reference",
    "shoukou"
  ],
  [
    "ja",
    "余白のアートフェアはどこで開催する",
    null,
    null
  ],
  [
    "ja",
    "東京の人口",
    null,
    null
  ],
  [
    "ja",
    "広野町の人口密度",
    null,
    null
  ],
  [
    "ja",
    "2020年の人口",
    null,
    null
  ],
  [
    "ja",
    "かなめの駐車場",
    null,
    null
  ],
  [
    "ja",
    "宇宙の年齢",
    null,
    null
  ],
  [
    "en",
    "What is the population of Hirono?",
    "web-fact",
    "4,447"
  ],
  [
    "en",
    "Upcoming events in Hirono",
    "web-reference",
    "event_calendar.html"
  ],
  [
    "en",
    "Where is the Yohaku art fair held?",
    null,
    null
  ],
  [
    "en",
    "population of Tokyo",
    null,
    null
  ]
];
for(const [lang,q,kind,needle] of tests){const a=e.search(q,idx,lang,clock);assert.ok(kind?(a?.kind===kind&&(a.text.includes(needle)||a.cards.some(c=>c.url.includes(needle)))):a===null,q+' => '+JSON.stringify(a));}
assert.equal(e.search('広野町の人口',idx,'ja',Date.parse('2027-05-01')).kind,'web-reference');
assert.equal(e.validateIndex({version:1,documents:[{url:'https://example.com/',source:'town',title:'bad',tags:[]}],facts:[]}),false);
console.log('V4: '+(tests.length+2)+' web checks passed');
