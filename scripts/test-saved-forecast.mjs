import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const source=readFileSync(new URL('../weather.js',import.meta.url),'utf8');
const midnight='2026-12-12T15:00:01Z';
const when='2026-12-11 12:00 JST';
const row=date=>[date,2,10,3,20];

async function render(days,now=midnight){
  const makeElement=()=>({classList:{toggle(){}},innerHTML:'',textContent:'',setAttribute(){},prepends:[],prepend(node){this.prepends.push(node)}});
  const nodes=new Map();
  const getElementById=id=>{if(!nodes.has(id))nodes.set(id,makeElement());return nodes.get(id)};
  class FixedDate extends Date{
    constructor(...args){super(...(args.length?args:[now]))}
    static now(){return Date.parse(now)}
  }
  vm.runInNewContext(source,{
    Date:FixedDate,Intl,navigator:{language:'ja'},location:{hash:''},
    localStorage:{getItem:key=>key==='hirono-last-forecast'?JSON.stringify({when,days}):null},
    document:{getElementById,querySelectorAll:()=>[],createElement:makeElement,documentElement:{}},
    window:{addEventListener(){}},AbortController,URLSearchParams,
    fetch:async()=>{throw new Error('fixture offline')},setTimeout,clearTimeout,setInterval:()=>0
  });
  await new Promise(resolve=>setImmediate(resolve));
  const forecast=nodes.get('forecast');
  return {
    today:[...forecast.innerHTML.matchAll(/datetime="([^"]+)"[^>]*>[^<]*<small>今日<\/small>/g)].map(m=>m[1]),
    dates:[...forecast.innerHTML.matchAll(/datetime="([^"]+)"/g)].map(m=>m[1]),
    note:forecast.prepends[0]?.textContent||'',
    unavailable:forecast.innerHTML.includes('データを取得できません。')
  };
}
const cases=[
  ['expired week',Array.from({length:7},(_,i)=>row('2026-12-'+String(6+i).padStart(2,'0'))),[]],
  ['mixed past and usable',[row('2026-12-11'),row('2026-12-13'),row('2026-12-14')],['2026-12-13','2026-12-14']],
  ['ends today',[row('2026-12-12'),row('2026-12-13')],['2026-12-13']],
  ['future',[row('2026-12-17')],['2026-12-17']],
  ['before JST midnight',[row('2026-12-12')],['2026-12-12'],'2026-12-12T14:59:59Z'],
  ['empty',[],[]],['bad format',[row('2026/12/14')],[]],
  ['impossible calendar day',[row('2027-02-30'),row('2027-03-01')],[]],
  ['leap day',[row('2028-02-29')],['2028-02-29']],
  ['null row',[null,row('2026-12-14')],[]],
  ['oversize',Array.from({length:8},()=>row('2026-12-14')),[]]
];
for(const [label,days,expected,now] of cases){
  const actual=await render(days,now);
  assert.deepEqual(actual.dates,expected,label);
  assert.deepEqual(actual.today,expected.filter(date=>date===(now?'2026-12-12':'2026-12-13')),label+': today badge');
  assert.equal(actual.unavailable,!expected.length,label+': no-data label');
  assert.equal(actual.note.includes(when),!!expected.length,label+': stale label and retrieval time');
}
console.log(cases.length+' cached forecast cases passed');
