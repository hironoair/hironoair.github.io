'use strict';
(async()=>{
const $=id=>document.getElementById(id), params=new URLSearchParams(location.search);
const view=params.get('view')||'read', chron=view==='time', visit=view==='visit';
let lang=/^ja/i.test(navigator.language)?'ja':'en';
try{const pref=localStorage.getItem('hirono-lang');if(['ja','en'].includes(pref))lang=pref}catch{}
const tr=(a,b)=>lang==='ja'?a:b;
const labels=[['資料ライブラリ','Library'],['地層の年表','Timeline'],['調査窓口','Contacts']];
const groups=[
 ['史跡・歴史','Heritage & history','heritage history architecture'],
 ['民俗・祭事','Folklore & rituals','folklore religion'],
 ['生業・暮らし','Livelihoods','agriculture-forestry-fisheries labor industry-economy community food-culture everyday migration youth living-economy life-history health-welfare'],
 ['地質・地形','Geology','geology geography ecology'],
 ['災害・復興','Disasters & recovery','disaster reconstruction'],
 ['産業・交通','Industry & transport','industry economy transportation'],
 ['滞在制作','Residency','artist artwork']
];
const places=[['桜沢','Sakurazawa'],['折木','Oriki'],['下北迫','Shimokitaba'],['上北迫','Kamikitaba'],['浅見川','Asami River'],['二ツ沼','Futatsunuma'],['高倉山','Mt Takakura'],['姥嶽','Ubatake'],['広野駅','Hirono Station'],['広野火力','Hirono power station'],['Jヴィレッジ','J-Village'],['楢葉','Naraha'],['いわき','Iwaki'],['双葉町','Futaba Town']];
const ranges=[['地質時代','Geological time'],['〜1599年','Through 1599'],['1600〜1867年','1600–1867'],['1868〜1945年','1868–1945'],['1946〜2010年','1946–2010'],['2011〜2019年','2011–2019'],['2020年〜','2020 onward'],['年代の記載なし','Undated']];
const era=y=>y<0?0:y<1600?1:y<1868?2:y<1946?3:y<2011?4:y<2020?5:6;
const venues=[
 ['広野町','Hirono','広野町図書室（役場1階）','Hirono Library · Town Hall, 1F','広野にゆかりのある本を探すなら、まず図書室へ。児童図書室もあります。資料の所蔵や滞在中の貸出については図書室にご相談ください。','Start here for books about Hirono. There is also a children’s reading room. Ask about specific titles and borrowing during your stay.','0240-27-3211','https://www.town.hirono.fukushima.jp/chousei/soshiki/1003555/1005339.html','下北迫字苗代替35','35 Naeshirogawari, Shimokitaba'],
 ['広野町','Hirono','ひろの未来館','Hirono Mirai-kan','町内で見つかった化石や出土品、童謡「とんぼのめがね」の関連資料、広野ゆかりの作家・洋画家、富澤有為男の作品を展示しています。','Explore local fossils and archaeological finds, materials on the children’s song Tonbo no Megane and works by writer and painter Tomizawa Uio.','0240-27-2277','https://www.town.hirono.fukushima.jp/kankousports/bunka/1003725/1003727.html','下浅見川字築地73-1','73-1 Tsuiji, Shimoasamigawa'],
 ['広野町','Hirono','広野町公民館','Hirono Community Centre','地域の文化活動や生涯学習についての相談先です。聞き取り調査などで会議室を使う場合は、事前に利用申請が必要です。','Ask about local cultural activities and lifelong learning. Apply in advance to use a meeting room for interviews.','0240-27-3244','https://www.town.hirono.fukushima.jp/shisetsu/1003370/1003885.html','中央台1丁目1','1-1 Chuo-dai'],
 ['広野町','Hirono','ぷらっとあっと','Puratto Atto','広野駅から徒歩3分の交流スペース。Wi-Fiがあり、調査記録の整理や打ち合わせに使えます。展示会やワークショップの利用も相談できます。','A shared workspace with Wi-Fi, three minutes on foot from Hirono Station. Organise field notes, meet collaborators or ask about exhibitions and workshops.','0240-23-6882','https://www.town.hirono.fukushima.jp/promotion/know/1004392.html','下北迫字折返35-4','35-4 Orikaeshi, Shimokitaba'],
 ['広野町','Hirono','広野町役場（代表）','Hirono Town Hall','町の統計や計画、復興の取り組みについて、資料の入手先や担当課が分からないときの総合窓口です。','Contact the main desk to find the department responsible for town statistics, planning or reconstruction records.','0240-27-2111','https://www.town.hirono.fukushima.jp/chousei/soshiki/1003522.html','下北迫字苗代替35','35 Naeshirogawari, Shimokitaba'],
 ['楢葉町','Naraha','楢葉町歴史資料館「大地とまちのタイムライン」','Naraha History Museum · Timeline of the Land and Town','古文書・地図・写真。所蔵資料の閲覧や訪問は生涯まなび課に事前相談。','Contact the town office before visiting or consulting historical collections.','0240-25-2492','https://www.town.naraha.lg.jp/Files/2025/%E5%8F%A4%E6%96%87%E6%9B%B8%E3%83%81%E3%83%A9%E3%82%B7%E8%A3%8F%E3%81%82%E3%82%8A.pdf'],
 ['富岡町','Tomioka','とみおかアーカイブ・ミュージアム','Tomioka Archive Museum','地域の暮らし、震災前後の町の記録。','Everyday life and the town before and after the disaster.','0240-25-8644','https://www.manamori.jp/museum/'],
 ['大熊町','Okuma','中間貯蔵事業情報センター','Interim Storage Information Center','環境再生と土地利用。施設区域のバス見学は事前申込制。','Environmental restoration and land use. Bus visits require advance booking.','0240-25-8377','https://infocenter.jesconet.co.jp/information.html'],
 ['双葉町','Futaba','東日本大震災・原子力災害伝承館','The Great East Japan Earthquake and Nuclear Disaster Memorial Museum','複合災害の記録と証言。取材は公式窓口から申請。','Disaster records and testimony. Apply through the official contact for media coverage.','0240-23-4402','https://www.fipo.or.jp/lore/contact'],
 ['浪江町','Namie','震災遺構 浪江町立請戸小学校','Ukedo Elementary School · Disaster remains','津波の痕跡を残す校舎。見学範囲と撮影条件は施設へ確認。','School building affected by the tsunami. Confirm access and photography rules.','0240-23-7041','https://namie-ukedo.com/information/']
];
function add(parent,tag,text,cls){
 const el=document.createElement(tag);el.textContent=text;if(cls)el.className=cls;parent.append(el);return el;
}
function anchor(parent,text,href){const a=add(parent,'a',text);a.href=href;return a}
const url=id=>'layers.html?id='+encodeURIComponent(id);
function header(){
 document.documentElement.lang=lang;
 document.querySelectorAll('[data-ja]').forEach(n=>n.textContent=n.dataset[lang]);
 const idx=visit?2:chron?1:0;
 document.querySelectorAll('.explore-nav a')[idx].setAttribute('aria-current','page');
 document.title=tr(...labels[idx])+' | 広野AIR';
 document.querySelector('h1').textContent=tr(...labels[idx]);
 if(chron)document.querySelector('.lead').textContent=tr('地質、災害、産業、祭事と制作の記録を、古い順に辿ります。','Geology, disaster, industry, ritual and art in chronological order.');
 if(visit)document.querySelector('.lead').textContent=tr('広野町と周辺地域の歴史や文化、暮らしを調べるための文化施設・交流施設・行政窓口の一覧です。時間は通常の利用時間です。臨時休館や資料の閲覧・取材・撮影の条件は、訪問前に各施設へご確認ください。','A directory of cultural institutions, community spaces and public offices for researching the history, culture and daily life of Hirono and nearby towns. Check for special closures and ask ahead about access to materials, interviews and photography.');
 $('lang').textContent=tr('EN','日本語');
 $('book').textContent=tr('資料集をダウンロード（PDF・2.2MB）','Download collection (Japanese PDF)');
 $('print').textContent=tr('表示中の資料を印刷・PDF保存','Print / Save selection as PDF');
 $('print').onclick=()=>window.print();
}
$('lang').onclick=()=>{lang=tr('en','ja');try{localStorage.setItem('hirono-lang',lang)}catch{}header();show()};
header();
function connectivity(){
 $('book').hidden=!navigator.onLine;
}
addEventListener('offline',connectivity);addEventListener('online',connectivity);connectivity();
// Public visiting hours, keyed by the contact number rather than display order.
const tue=['火曜（祝日は翌平日）、12/29〜1/3','Tue (next weekday if a holiday), Dec 29–Jan 3'];
const museum=['9:00〜17:00（最終入館 16:30）','09:00–17:00 (last entry 16:30)'];
const schedules={
 '0240-27-3211':{
  open:['9:00〜17:00（目安）','09:00–17:00 (approx.)'],
  closed:['原則火曜、12/29〜1/3。祝日の振替は町の広報でご確認ください。','Usually Tue, Dec 29–Jan 3. Check the town bulletin for holiday changes.'],
  source:'https://www.town.hirono.fukushima.jp/_res/projects/default_project/_page_/001/005/638/663-all.pdf#page=16',
  link:['休室カレンダー（2026年11・12月 PDF）','Closures (Nov–Dec 2026 PDF)']},
 '0240-27-2277':{
  open:['平日 9:00〜18:00／土日祝 9:00〜17:00','Weekdays 09:00–18:00, weekends and holidays 09:00–17:00'],
  closed:['月曜（祝日は翌日）、12/29〜1/3','Mon (next day if a holiday), Dec 29–Jan 3'],
  source:'https://www.town.hirono.fukushima.jp/shisetsu/1003370/1003908.html'},
 '0240-27-3244':{
  open:['9:00〜21:00（貸室・要予約）','09:00–21:00 (room hire by reservation)'],
  closed:['12/29〜1/3','Dec 29–Jan 3'],
  source:'https://www.f-manabi.com/facility_detail.html?no=236'},
 '0240-23-6882':{
  open:['火〜木曜・土曜 12:00〜18:00','Tue–Thu and Sat 12:00–18:00'],
  closed:['月曜・金曜。運営元は日曜休・祝日12:00〜16:00と案内。町の案内と異なるため、日曜・祝日や夏季・年末年始は訪問前に確認。','Mon and Fri. The operator lists Sundays as closed and public holidays as 12:00–16:00. The town listing differs; check ahead for Sundays, holidays and summer or New Year visits.'],
  source:'https://select-type.com/p/plat_at_hirono/',
  link:['運営元の営業時間','Hours from the operator']},
 '0240-27-2111':{
  open:['平日 8:30〜17:15（通常窓口の目安）','Weekdays 08:30–17:15 (general enquiries, indicative)'],
  closed:['土日祝、年末年始','Weekends, public holidays and New Year break']},
 '0240-25-2492':{
  open:['展示 9:00〜16:30（最終入館 16:00）','Exhibition 09:00–16:30 (last entry 16:00)'],
  closed:['月曜・祝日、12/28〜1/4','Mon, public holidays, Dec 28–Jan 4'],
  source:'https://www.town.naraha.lg.jp/admin/cat338/008492.html'},
 '0240-25-8644':{
  open:museum,closed:['月曜（祝日は翌平日）、12/29〜1/3','Mon (next weekday if a holiday), Dec 29–Jan 3'],
  winter:['2026/12/28〜2027/1/4は休館です。','Closed Dec 28, 2026–Jan 4, 2027.']},
 '0240-25-8377':{open:museum,closed:tue},
 '0240-23-4402':{open:museum,closed:tue},
 '0240-23-7041':{
  open:['9:30〜16:30（最終受付 16:00）','09:30–16:30 (last admission 16:00)'],
  closed:['火曜（祝日は翌日）、12/28〜1/4','Tue (next day if a holiday), Dec 28–Jan 4']}
};
function contacts(){
 const localCount=venues.filter(v=>v[0]==='広野町').length;
 $('result').textContent=tr('広野町 '+localCount+'件　周辺地域 '+(venues.length-localCount)+'件　2026年12月12日確認','Hirono: '+localCount+' · Nearby: '+(venues.length-localCount)+' · Checked 12 December 2026');
 for(const [town,t,name,n,desc,d,phone,href,address,addressEn] of venues){
  const a=add($('read'),'article','');add(a,'small',address?tr(town+address,addressEn+', '+t):tr(town,t));add(a,'h2',tr(name,n));add(a,'p',tr(desc,d));
  const hours=schedules[phone];
  if(hours){
   const dl=add(a,'dl','','visit-hours');
   for(const [label,value] of [[tr('利用時間','Hours'),hours.open],[tr('休み','Closed'),hours.closed]]){
    add(dl,'dt',label);add(dl,'dd',tr(...value));
   }
   if(hours.winter&&Date.now()<Date.parse('2027-01-05T00:00:00+09:00'))add(a,'p',tr(...hours.winter));
  }
  anchor(a,phone,'tel:'+phone);anchor(a,tr('公式案内 ↗','Official information ↗'),href);
  if(hours?.source)anchor(a,tr(...(hours.link||['利用時間・休館日','Hours and closures']))+' ↗',hours.source);
 }
}
let records=[],events=[];
function show(){
 $('read').replaceChildren();$('tools').replaceChildren();
 if(visit)return contacts();
 if(!records.length)return;
 const single=params.get('id');
 if(single){
  anchor($('tools'),tr('← 資料一覧','← Library'),'layers.html');
  const r=records.find(x=>x.id===single);
  $('result').textContent=r?'':tr('資料が見つかりません。','Record not found.');
  if(r)card(r);return;
 }
 const controls=[];
 function select(key,title,data){
  const l=add($('tools'),'label',title),s=add(l,'select','');
  s.name=key;s.add(new Option(tr('すべて','All'),''));
  data.forEach((v,i)=>s.add(new Option(tr(...v),String(i))));
  s.value=params.get(key)||'';controls.push(s);
 }
 select('topic',tr('テーマ','Theme'),groups);
 select('era',tr('年代','Period'),ranges);
 select('place',tr('場所','Place'),[...places,['その他・広域','Other / regional']]);
 const box=add($('tools'),'label',tr('キーワード','Keyword'));
 const input=add(box,'input','');input.type='search';input.name='q';input.value=params.get('q')||'';controls.push(input);
 const reset=add($('tools'),'button',tr('解除','Clear'),'chip');
 reset.onclick=()=>{controls.forEach(x=>x.value='');filter()};
 const norm=x=>x.normalize('NFKC').toLowerCase();
 function filter(){
  for(const c of controls)if(c.value)params.set(c.name,c.value);else params.delete(c.name);
  history.replaceState(null,'',location.pathname+(params.size?'?'+params:''));
  const words=norm(input.value).trim().split(/\s+/);
  const hits=(chron?events:records).filter(r=>
   (!params.has('topic')||r.group===+params.get('topic'))&&
   (!params.has('era')||r.eras.includes(+params.get('era')))&&
   (!params.has('place')||r.places.includes(+params.get('place')))&&words.every(q=>norm(r.search).includes(q)));
  $('read').replaceChildren();$('result').textContent=hits.length?tr(hits.length+'件　年代・場所は本文の記載に基づきます。',hits.length+' records · Dates and places from the texts.'):tr('該当する資料がありません。条件を変えてください。','No matches. Try changing filters.');
  for(const r of hits)card(r);
 }
 controls.forEach(x=>x.oninput=filter);filter();
}
function card(r){
 const u=lang==='en'&&r.en?r.en:r.ja;
 const a=add($('read'),'article','',chron?'moment':'record');
 if(r.residency){
  add(a,'strong',tr(r.year+'年度','FY '+r.year));
  add(a,'small',tr('広野アーティスト・イン・レジデンス','Hirono Artist in Residence'));
  add(a,'h2',u.title);
  const links=add(a,'div','','refs');
  if(r.related)anchor(links,tr(r.related.ja.title,r.related.en?.title||'Torigoya and contemporary art (2024)'),url(r.related.id));
  anchor(links,tr('この年度の参加作家・作品を見る →','View artists and works →'),'archive.html?year='+r.year+'#themes');
  return;
 }
 if(chron)add(a,'strong',r.year<0?tr('約8900万年前','c. 89 million years ago'):r.year===1475?tr('15世紀後半','Late 15th century'):(r.approx?tr('約','c. '):'')+r.year+tr('年',''));
 const type=r.epistemic||u.epistemic;
 const tag=type==='tradition'?tr('伝承','Tradition'):type==='interpretation'?tr('考察','Interpretation'):tr('記録','Record');
 add(a,'small',tr(...groups[r.group])+'　·　'+tag+'　'+r.id);
 add(a,'h2',u.title);
 add(a,'p',chron&&lang==='ja'&&r.event?r.event:u.text);
 const footer=add(a,'div','','refs');
 footer.append(fieldBook.button('doc:'+r.id,[r.ja.title,r.en?.title||r.ja.title]));
 const ref=u.url?.startsWith('https://')?u.url:r.ja.url;
 anchor(footer,tr('出典　','Source · ')+(u.sourceLabel||new URL(ref,location.href).hostname)+' ↗',ref);
 anchor(footer,tr(chron?'資料を読む':'固定URL',chron?'Read record':'Permalink'),url(r.id));
}
if(visit){show();return}
$('result').textContent=tr('資料を開いています…','Opening records…');
async function read(name){
 const r=await fetch('knowledge/'+name);if(!r.ok)throw Error(name);
 if(!name.endsWith('.gz'))return r.json();
 const bytes=new Uint8Array(await r.arrayBuffer());
 if(bytes[0]!==31)return JSON.parse(new TextDecoder().decode(bytes));
 return new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).json();
}
try{
 const [kb,folk,life,base]=await Promise.all([read('kb.json'),read('folklore-v1.json'),read('living-industry-v1.json'),read('library-units.json.gz').catch(()=>[])]);
 const all=[...kb.units.filter(u=>u.type==='heritage'),...folk.units,...life.units,...base];
 const english=new Map(all.filter(u=>u.lang==='en').map(u=>[u.doc,u]));
 const byId=new Map();
 function record(ja,group){
  const en=english.get(ja.doc)||kb.units.find(u=>u.lang==='en'&&(u.doc===ja.doc||u.doc===ja.doc.replace(/-JA$/,'-EN'))),search=[ja.doc,ja.title,ja.text,en?.title,en?.text].join(' ');
  const ps=places.map(([name],i)=>search.includes(name)?i:-1).filter(i=>i>=0);
  const years=[...(ja.years||[])];if(['HIR-GEOL-0001','HIR-GEOL-0002'].includes(ja.doc))years.push(-1);
  const r={id:ja.doc,group,ja,en,search,places:ps.length?ps:[places.length],eras:years.length?years.map(era):[7]};
  byId.set(r.id,r);records.push(r);return r;
 }
 for(const u of all){
  if(u.lang!=='ja'||!u.url?.startsWith('https://')||u.library?.gap||u.pub!=='listed')continue;
  const g=groups.findIndex(v=>v[2].split(' ').includes(u.library?.domain||u.type));
  if(g>=0)record(u,g);
 }
 const units=new Map(kb.units.map(u=>[u.id,u]));
 for(const t of kb.timeline){
  const u=units.get(t.unit);if(!u)continue;
  const r=byId.get(u.doc)||record({...u,url:u.url.startsWith('https://')?u.url:'archive.html?artist='+t.entity},6);
  // Retain individual records and permalinks in the library only.
  if(['artist','artwork'].includes(u.type)||/^[AW]-\d+$/.test(t.entity)||u.entities?.some(id=>/^W-\d+$/.test(id)))continue;
  events.push({...r,year:t.year,approx:t.approx,eras:[era(t.year)],event:t.text,epistemic:t.epistemic});
 }
 for(const [year,id,group] of [[-89000000,'GEOL-0002',3],[1980,'HIST-0037',5],[1989,'IND-0003',5],[2004,'IND-0004',5],[2011,'DIS-0001',4],[2011,'DIS-0002',4],[2011,'IND-0005',5],[2017,'FOLK-0004',1],[2020,'GEOL-0003',3],[2021,'IND-0008',5],[2025,'GEOL-0004',3]]){
  const r=byId.get('HIR-'+id);if(r)events.push({...r,group,year,eras:[era(year)]});
 }
 if(chron){
  const seen=new Set();
  for(const w of window.HIRONO_DATA?.works||[]){
   const year=Number(w.residency_fy),title=w.residency_theme_ja;
   if(!year||!title||seen.has(year))continue;
   seen.add(year);
   const en=w.residency_theme_en||title;
   const ps=places.flatMap(([name],i)=>title.includes(name)?[i]:[]);
   events.push({residency:true,related:year===2023?byId.get('HIR-FOLK-0005'):null,year,group:6,ja:{title},en:{title:en},eras:[era(year)],
    places:ps.length?ps:[places.length],search:[year,'年度 広野AIR 広野アーティスト・イン・レジデンス 滞在制作 Hirono AIR Residency',title,en,title==='酉小屋'?'鳥小屋':''].join(' ')});
  }
 }
 records.sort((a,b)=>a.group-b.group);events.sort((a,b)=>a.year-b.year);
 show();
 if(!base.length)$('result').append(tr('　一部の資料を読み込めません。全編PDFもご利用ください。',' Some records unavailable. See the PDF.'));
}catch(err){console.error(err);$('result').textContent=tr('資料を読み込めません。再読み込みするかPDFをご利用ください。','Could not load records. Retry or use PDF.')}
})();
