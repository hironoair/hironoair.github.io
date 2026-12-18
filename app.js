'use strict';
const $=id=>document.getElementById(id),config=window.HIRONO_CONFIG,base=window.HIRONO_DATA;
let data=base,lang='ja',area='',map=null,markers=new Map(),layer=null,me=null,accuracy=null,watch=null,located=false,sync='';
const browserLang=()=>/^ja(?:-|$)/i.test(navigator.languages?.[0]||navigator.language||'')?'ja':'en';
lang=browserLang();
// Explicit language choices override the browser default on subsequent visits.
try{const saved=localStorage.getItem('hirono-lang');if(saved==='ja'||saved==='en')lang=saved}catch{}
const tr=(ja,en)=>lang==='ja'?ja:en;
window.hironoNavigatorWorks=()=>data.works.filter(visible);
const areas=[['二ツ沼総合公園','Futatsunuma Park','#2f7a5b'],['広野駅周辺','Around Hirono Station','#c0602c'],['ひろの未来館周辺','Around Hirono Mirai-kan','#3d5a9e']];
const norm=s=>String(s??'').normalize('NFKC').toLowerCase().replace(/[ァ-ヶ]/g,c=>String.fromCharCode(c.charCodeAt(0)-96));
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const local=(r,k)=>r[k+'_'+lang]||r[k+'_ja']||r[k+'_en']||'';
const safeUrl=s=>{try{const u=new URL(s);return u.protocol==='https:'?u.href:''}catch{return ''}};
const coords=w=>String(w.lat??'').trim()!==''&&String(w.lng??'').trim()!==''&&Number.isFinite(+w.lat)&&Number.isFinite(+w.lng)&&+w.lat>=37.1&&+w.lat<=37.35&&+w.lng>=140.85&&+w.lng<=141.1;
const isMapped=w=>['public','approximate'].includes(w.map_visibility)&&coords(w);
const approx=w=>w.coord_verified!=='yes'||w.map_visibility==='approximate';
const color=w=>areas.find(a=>a[0]===w.area_ja)?.[2]||'#1f5f6b';
const title=w=>local(w,'title')||tr('作品名未確認','Title unconfirmed');
const by=w=>local(w,'artist_name');
const approved=w=>w.publication_verified==='yes';
const visible=w=>['public','approximate','archive_only'].includes(w.map_visibility)&&(config.preview||approved(w));
const caution=()=>tr('位置・設置状況は未確認です。施設の代表点または概略位置を表示しています。','Location and current installation are unverified. The pin shows an approximate or representative facility location.');
const status=s=>{$('status').textContent=[s,sync].filter(Boolean).join(' / ')};
const urlParams=new URLSearchParams(location.search);
const kinds={art:['作品','Art','#365c83'],food:['飲食・商店','Shops','#aa512b'],history:['史跡','Heritage','#805270'],facility:['施設','Facilities','#286e5a']};
const selected=new Set((urlParams.get('work')?'art':urlParams.get('layers')||'art').split(',').filter(k=>Object.hasOwn(kinds,k)));
if(!selected.size)selected.add('art');
const storeTypes=[
 ['all','すべて','All'],['meals','飲食・弁当','Dining'],['grocery','食料品・コンビニ','Groceries'],
 ['paper','文具','Stationery'],['materials','工具・素材','Tools & materials'],['home','ホームセンター','DIY store'],
 ['sweets','和菓子','Wagashi'],['retail','小売・薬局','Retail & pharmacy'],['service','給油・サービス','Fuel & services']
];
function storeSection(s){
 return s.section||({meal:'meals',pub:'meals',cafe:'meals',takeout:'meals',convenience:'grocery',fuel:'service'})[s.category]||s.category;
}
let section=storeTypes.find(t=>t[0]===urlParams.get('shop'))?.[0]||'all';
const tabs=$('store-type');
function storeTabs(){
 tabs.setAttribute('aria-label',tr('飲食・商店の業種','Shop categories'));
 for(const [key,j,e] of storeTypes){
   let b=tabs.querySelector('[data-section="'+key+'"]');
   if(!b){
     b=document.createElement('button');b.type='button';b.dataset.section=key;
     b.onclick=()=>{
       section=key;
       $('query').value='';
       const params=new URLSearchParams({layers:[...selected].join(',')});
       if(section!=='all')params.set('shop',section);
       history.replaceState(null,'',location.pathname+'?'+params);
       render(true);
     };
     tabs.append(b);
   }
   b.textContent=tr(j,e);b.setAttribute('aria-pressed',String(key===section));
   if(key==='home'||key==='sweets'){
     const town=document.createElement('small');town.textContent=tr('楢葉町','Naraha');b.append(town);
   }
 }
}
const foodGroups=new Map();
function storeDescription(s){
 const rows=[s.address];
 if(s.hours)rows.push(tr('通常 '+s.hours,'Usual hours '+s.hoursEn));
 if(s.closed)rows.push(tr('休み '+s.closed,'Closed '+s.closedEn));
 if(s.noteJa)rows.push(tr(s.noteJa,s.noteEn));
 else if(!s.hours)rows.push(tr('営業時間は店舗にご確認ください','Contact the business for hours.'));
 if(s.section&&!coords(s))rows.push(tr('地図ピンなし','No exact pin'));
 if(s.precision==='facility')rows.push(tr('ピンは施設の位置です','Pin indicates the venue.'));
 return rows.filter(Boolean).join('　');
}
let mine=urlParams.get('saved')==='1';
function switches(){
  $('switches').replaceChildren();
  for(const [key,[ja,en,color]] of Object.entries(kinds)){
    const button=document.createElement('button');
    button.className='chip';button.type='button';
    button.style.setProperty('--tone',color);
    button.textContent=tr(ja,en);
    button.setAttribute('aria-pressed',selected.has(key));
    button.onclick=()=>{
      if(selected.has(key))selected.delete(key);else selected.add(key);
      const params=new URLSearchParams();
      if(selected.has('food')&&section!=='all')params.set('shop',section);
      if(selected.size)params.set('layers',[...selected].join(','));
      history.replaceState(null,'',location.pathname+(params.size?'?'+params:''));
      switches();render(true);$('switches').children[Object.keys(kinds).indexOf(key)].focus({preventScroll:true});
    };
    $('switches').append(button);
  }
  $('art-only').hidden=!selected.has('art');
  $('switches').setAttribute('aria-label',tr('地図の表示','Map layers'));
  $('eatlinks').hidden=$('store-options').hidden=!selected.has('food');
  if(selected.has('food'))storeTabs();
  $('query').placeholder=selected.has('food')?tr('店名・場所・キーワードを検索','Search shops, places or keywords'):tr('作品・作家・場所を検索','Search art, artists or places');
  $('query').setAttribute('aria-label',$('query').placeholder);
  $('store-date').textContent=tr('公開情報を照合　2026年12月12日','Sources checked 12 Dec 2026');
  $('store-info').textContent=tr('営業時間は公表された目安です。臨時休業などは来店前にご確認ください。位置が不確かな店舗は一覧にのみ掲載しています。','Hours may change. Check before visiting. Businesses without reliable coordinates appear only in the list.');
  document.querySelectorAll('#eatlinks a').forEach(a=>a.textContent=a.dataset[lang]);
  $('worksH').textContent=selected.size===1&&selected.has('art')?tr('作品一覧','Artworks'):tr('表示中の一覧','Directory');
}
function otherRows(){
  const rows=[];
  if(mine||selected.has('food'))for(const s of window.HIRONO_SHOPS)
    if(mine||section==='all'||section===storeSection(s))rows.push({...s,kind:'food',label:(s.town==='楢葉町'?tr('楢葉町 ｜ ','Naraha · '):'')+tr(s.name,s.en),note:storeDescription(s)});
  if(mine||selected.has('history'))for(const s of window.HIRONO_HERITAGE.sites)
    rows.push({...s,kind:'history',label:(s.town==='楢葉町'?tr('楢葉町 ｜ ','Naraha · '):'')+tr(s.name,s.en),note:tr(s.description,s.descriptionEn)+' '+(s.access==='restricted'?tr('資料のみ・立入不可または公開未確認','Reference only · restricted or unconfirmed'):tr('見学条件は要確認','Check visiting conditions.'))});
  if(mine||selected.has('facility'))for(const f of data.facilities)
    rows.push({...f,id:f.facility_id,kind:'facility',label:local(f,'name'),name:f.name_ja,en:f.name_en,note:coords(f)?tr('施設の概略位置','Approximate location'):tr('位置未確認','Location unconfirmed')});
  const words=norm($('query').value).split(/\s+/).filter(Boolean);
  if(mine)return rows.filter(s=>fieldBook.has(s.id));
  return rows.filter(s=>words.every(q=>norm([s.name,s.en,s.address,s.note,s.phone,...(s.tags_ja||[]),...(s.tags_en||[]),...(s.aliases||[])].join(' ')).includes(q)));
}
function addOther(s){
  const [ja,en,tone]=kinds[s.kind], tag=s.kind==='food'&&!['meal','cafe','pub','takeout'].includes(s.category)?tr('店','S'):tr(ja,en);
  const canPin=map&&coords(s)&&s.access!=='restricted';
  const link=s.source&&safeUrl(s.source);
  const tel=/^0[0-9-]{9,13}$/.test(s.phone||'')?'<a href="tel:'+s.phone+'">'+s.phone+'</a>　':'';
  const sourceName=s.sourceType==='guide'?tr('店舗情報 ↗','Shop details ↗'):s.sourceType==='registry'?tr('県の登録一覧 ↗','Prefectural register ↗'):s.sourceType==='register'?tr('町の登録一覧（2026年3月・PDF）↗','Town listing (Mar 2026 PDF) ↗'):tr('公式情報 ↗','Official source ↗');
  const mapLink=s.kind==='food'&&s.section&&!canPin?
    '<a href="https://www.google.com/maps/search/?api=1&amp;query='+encodeURIComponent('福島県双葉郡'+(s.town?'':'広野町')+s.address+' '+s.name)+(s.placeID?'&amp;query_place_id='+s.placeID:'')+'">'+tr('地図で検索 ↗','Search map ↗')+'</a>　':'';
  const body=fieldBook.button(s.id).outerHTML+'<h3>'+esc(s.label)+'</h3><p>'+esc(s.note)+'</p>'+
    tel+mapLink+(link?'<a href="'+esc(link)+'">'+sourceName+'</a>　':'')+
    (s.kind==='history'?'<a href="layers.html?id='+s.id+'">'+tr('資料を読む','Read record')+'</a>':'');
  const li=document.createElement('li');
  li.id=s.id;li.className='card';
  li.innerHTML='<div class="num" style="background:'+tone+'">'+esc(tag.slice(0,1))+'</div><div>'+body+(canPin?'<button class="link" data-show="'+s.id+'">'+tr('地図で見る','Show on map')+'</button>':'')+'</div>';
  $('list').append(li);
  if(canPin){
    const key=s.kind==='food'?s.lat+','+s.lng:null;
    const cluster=key&&foodGroups.get(key);
    if(cluster){
      cluster.items.push(body);
      cluster.pin.setPopupContent('<div class="pop">'+cluster.items.join('<hr>')+'</div>');
      cluster.pin.getElement()?.setAttribute('title',tr('ひろのてらすの店舗','Hirono Terrace shops'));
      markers.set(s.id,cluster.pin);return;
    }
    const icon=L.divIcon({className:'pinicon',html:'<div class="pin" style="background:'+tone+'"><span>'+esc(tag.slice(0,1))+'</span></div>',iconSize:[30,30],iconAnchor:[15,29],popupAnchor:[0,-25]});
    const marker=L.marker([+s.lat,+s.lng],{icon,title:s.label,alt:s.label}).bindPopup('<div class="pop">'+body+'</div>',{maxWidth:260,maxHeight:245}).addTo(layer);
    if(key)foodGroups.set(key,{pin:marker,items:[body]});
    markers.set(s.id,marker);
  }
}

function labels(){document.documentElement.lang=lang;document.querySelectorAll('nav [data-ja],.crosslinks [data-ja]').forEach(a=>a.textContent=a.dataset[lang]);document.title=tr('広野アーティスト・イン・レジデンス 2026｜アートマップ','Hirono Artist in Residence 2026 | Art Map');$('lang').textContent=tr('EN','日本語');$('title').textContent=tr('広野アーティスト・イン・レジデンス 2026','Hirono Artist in Residence 2026');$('subtitle').textContent=tr('アートマップ','ART MAP');$('lead').textContent=tr('表示したい項目を選び、地図のピンを押してください。','Explore artworks around Hirono. Choose layers and tap a pin.');const q=tr('作品・作家・場所を検索','Search art, artists or places');$('query').placeholder=q;$('query').setAttribute('aria-label',q);$('clear').setAttribute('aria-label',tr('検索をクリア','Clear search'));$('yearLabel').textContent=tr('年度','Fiscal year');$('modeLabel').textContent=tr('表示','View');$('areas').setAttribute('aria-label',tr('エリア','Area'));$('locateText').textContent=watch===null?tr('現在地','My location'):tr('現在地を停止','Stop location');$('worksH').textContent=tr('作品一覧','Artworks');$('notesH').textContent=tr('ご覧になる方へ','Before you go');$('notes').replaceChildren(...[tr('作品の設置状況・座標・掲載許可は確認中です。2026年度作品は未登録です。','Installation status, coordinates and publication permissions are being confirmed. FY2026 works are not yet registered.'),tr('屋外作品は足元や車に注意してください。','For outdoor works, watch your step and for traffic.'),tr('私有地や施設内は、許可された時間・範囲でご覧ください。','Respect permitted visiting hours and areas.'),tr('現在地を使うにはブラウザの許可が必要です。このサイトは位置情報を保存・収集しません。地図タイルの取得先には表示範囲が伝わります。','Location access requires permission. This site does not collect or store your location. Map tile requests reveal the viewed area to the tile provider.'),tr('確認済みの公開座標に限り道案内を表示します。おおよその位置は現地の案内を確認してください。','Directions are shown only for verified public coordinates. For approximate locations, check on-site information.')].map(x=>{const li=document.createElement('li');li.textContent=x;return li}));$('eventH').textContent=tr('2026年度 成果報告展','FY2026 final exhibition');$('eventText').textContent=tr('2027年3月11日〜14日｜二ツ沼総合公園（時間・料金・会場詳細は未確認）','March 11–14, 2027 | Futatsunuma Park (hours, admission and venue details unconfirmed)');$('official').textContent=tr('広野アーティスト・イン・レジデンス 公式サイト →','Official website of Hirono Artist in Residence →');$('credit').textContent=tr('地図データ © OpenStreetMap contributors','Map data © OpenStreetMap contributors');
const y=$('year').value,m=$('mode').value;const years=[...new Set(['2023','2024','2025','2026',...data.works.map(w=>w.residency_fy).filter(v=>/^\d{4}$/.test(v))])].sort();$('year').replaceChildren(...[['',tr('すべての年度','All years')],...years.map(v=>[v,tr(v+'年度',v)]),['unknown',tr('年度未確認','Year unconfirmed')]].map(([v,t])=>new Option(t,v)));$('year').value=y;$('mode').replaceChildren(...[['all',tr('すべて','All')],['map',tr('地図掲載','On map')],['archive',tr('アーカイブ','Archive')]].map(([v,t])=>new Option(t,v)));$('mode').value=m||'all';
$('areas').replaceChildren(...[['',tr('すべて','All'),null],...areas.map(a=>[a[0],tr(a[0],a[1]),a[2]])].map(([v,t,c])=>{const b=document.createElement('button');b.type='button';b.className='chip';b.setAttribute('aria-pressed',String(area===v));if(c){const dot=document.createElement('span');dot.className='dot';dot.style.background=c;b.append(dot)}b.append(document.createTextNode(t));b.onclick=()=>{area=v;labels();render(true)};return b}));}
function filtered(){const q=norm($('query').value).trim().split(/\s+/).filter(Boolean),y=$('year').value,m=$('mode').value;return data.works.filter(w=>{if(!visible(w)||area&&w.area_ja!==area||y&&(y==='unknown'?!!w.residency_fy:w.residency_fy!==y)||m==='map'&&!isMapped(w)||m==='archive'&&w.map_visibility!=='archive_only')return false;const ar=data.artists.filter(a=>String(w.artist_ids||'').split(';').includes(a.artist_id));const hay=norm([w.work_id,w.map_number,w.title_ja,w.title_en,w.artist_name_ja,w.artist_name_en,w.area_ja,w.area_en,w.location_name_ja,w.location_name_en,w.reading_ja,w.description_ja,w.description_en,...ar.flatMap(a=>[a.name_ja,a.name_en,a.name_kana])].join(' '));return q.every(t=>hay.includes(t))})}
function info(w,popup=false){const sourced=approved(w)||w.content_source_verified==='yes';const location=local(w,'location_name')||local(w,'location_note'),period=local(w,'viewing_period'),notes=approved(w)?local(w,'access_notes'):'',desc=sourced?local(w,'description'):'',img=sourced?safeUrl(w.image_url):'',url=sourced?safeUrl(local(w,'detail_url')||w.existing_detail_url||w.detail_url):'',route=approved(w)&&isMapped(w)&&!approx(w)&&w.map_visibility==='public'?'https://www.google.com/maps/dir/?api=1&destination='+encodeURIComponent(w.lat+','+w.lng)+'&travelmode=walking':'';
return fieldBook.button(w.work_id).outerHTML+'<h3>'+esc(title(w))+'</h3><p class="by">'+esc(by(w))+'</p><p class="meta">'+esc([w.residency_fy?tr(w.residency_fy+'年度','FY '+w.residency_fy):tr('年度未確認','Year unconfirmed'),local(w,'area'),location,period].filter(Boolean).join(' · '))+'</p>'+(w.map_visibility==='archive_only'?'<p class="archive-label">'+esc(local(w,'archive_note')||tr('アーカイブ・現在の所在は要確認','Archive · current location unconfirmed'))+'</p>':approx(w)?'<p class="warn">'+esc(caution(w))+'</p>':'')+(img?'<img class="art" loading="lazy" alt="'+esc(title(w))+'" src="'+esc(img)+'">':'')+(desc?'<p>'+esc(desc)+'</p>':'')+(notes?'<p class="caution">'+esc(notes)+'</p>':'')+'<div class="acts">'+(!popup&&isMapped(w)&&map?'<button class="link" data-show="'+esc(w.work_id)+'">'+tr('地図で見る','Show on map')+'</button>':'')+(url?'<a href="'+esc(url)+'" rel="noopener">'+tr('作品の詳細を見る →','View artwork details →')+'</a>':'')+(route?'<a class="go" href="'+esc(route)+'" rel="noopener">'+tr('Googleマップで道案内','Directions in Google Maps')+'</a>':'')+'<a href="?work='+encodeURIComponent(w.work_id)+'#'+encodeURIComponent(w.work_id)+'">'+tr('作品個別リンク','Artwork permalink')+'</a></div>'}
function initMap(){if(!window.L){$('ham-map').innerHTML='<p class="maperror">地図を読み込めません / Map unavailable. 作品一覧は利用できます / Artwork list is available.</p>';$('locate').hidden=true;return}map=L.map('ham-map',{scrollWheelZoom:false}).setView([37.2225,140.9985],14);window.hironoBase(map);map.on('click',()=>map.scrollWheelZoom.enable());map.on('mouseout',()=>map.scrollWheelZoom.disable());layer=L.layerGroup().addTo(map)}
function render(fit=false){switches();const rows=mine?data.works.filter(w=>visible(w)&&fieldBook.has(w.work_id)):selected.has('art')?filtered():[],other=otherRows(),docs=mine?fieldBook.entries().filter(([k,v])=>k.startsWith('doc:')&&Array.isArray(v)):[],count=rows.length+other.length+docs.length;$('clear').hidden=!$('query').value;$('count').textContent=tr(count+'件',count+' entries');$('list').replaceChildren();if(!count){const li=document.createElement('li');li.className='empty';li.textContent=selected.size?tr('条件に合う項目がありません。','No matches.'):tr('地図に表示する項目を選んでください。','Select a layer.');$('list').append(li)}if(layer)layer.clearLayers();markers.clear();foodGroups.clear();for(const w of rows){const li=document.createElement('li');li.className='card';li.id=w.work_id;li.innerHTML='<div class="num" style="background:'+color(w)+'">'+esc(w.map_number||'—')+'</div><div>'+info(w)+'</div>';$('list').append(li);if(map&&isMapped(w)){const icon=L.divIcon({className:'pinicon',html:'<div class="pin '+(approx(w)?'approx':'')+'" style="background:'+color(w)+'"><span>'+esc(w.map_number||'•')+'</span></div>',iconSize:[30,30],iconAnchor:[15,29],popupAnchor:[0,-25]});const marker=L.marker([+w.lat,+w.lng],{icon,title:title(w),alt:title(w)}).bindPopup('<div class="pop">'+info(w,true)+'</div>',{maxWidth:260}).addTo(layer);markers.set(w.work_id,marker)}}other.forEach(addOther);
for(const [key,names] of docs){
 const li=document.createElement('li'),a=document.createElement('a');
 li.className='card';a.href='layers.html?id='+encodeURIComponent(key.slice(4));a.textContent=tr(names[0],names[1]);
 li.append(fieldBook.button(key,names),a);$('list').append(li);
}
document.body.classList.toggle('mine',mine);
if(mine){
 $('worksH').textContent=tr('マイフィールドマップ','My field map');
 if(!count)$('list').firstChild.textContent=tr('一覧や地図の「☆ 保存」で追加できます。','Select ☆ Save on any listing or map pin.');
}
atlas.update();
const n=other.filter(s=>s.kind==='food').length;
$('shop-jump').textContent=tr('店舗一覧 '+n+'件 ↓',n+' listings ↓');
const box=$('ham-map').parentElement;
const specialty=!mine&&selected.has('food')&&section!=='all';
if(specialty&&rows.length){
  const list=$('list');for(const s of other.filter(s=>s.kind==='food').reverse())list.prepend($(s.id));
}
const hideMap=!mine&&!atlas.active()&&selected.size===1&&selected.has('food')&&markers.size===0&&watch===null;
if(hideMap)$('status').after($('works'));
else if($('works').previousElementSibling!==$('eatlinks'))$('eatlinks').after($('works'));
if(box.hidden!==hideMap){
 box.hidden=hideMap;
 if(!hideMap&&map)map.invalidateSize({pan:false});
}
if(fit&&map&&!hideMap){const focused=specialty?other.filter(s=>s.kind==='food'&&markers.has(s.id)).map(s=>markers.get(s.id)):[];const points=(focused.length?focused:[...markers.values()]).map(m=>m.getLatLng());if(points.length===1)map.setView(points[0],17);else if(points.length)map.fitBounds(points,{padding:[36,36],maxZoom:17});else map.setView([37.2225,140.9985],14)}status(hideMap&&n?tr('位置が確定していないため、一覧からご覧ください。','See listings below. Map locations are unconfirmed.'):tr('地図掲載 '+markers.size+'件',markers.size+' mapped entries'))}
function showWork(id,scroll=true){const m=markers.get(id);if(m){map.setView(m.getLatLng(),17);m.openPopup();if(scroll)$('ham-map').scrollIntoView({behavior:'smooth',block:'center'})}else if($(id))$(id).scrollIntoView({behavior:'smooth',block:'center'})}
window.hironoShowWork=id=>{mine=false;if(!/^W-\d{4}$/.test(id)||!data.works.some(w=>w.work_id===id&&visible(w)))return false;area='';$('query').value='';$('year').value='';$('mode').value='all';labels();render(false);showWork(id);return true;};
function stopLocation(){if(watch!==null)navigator.geolocation.clearWatch(watch);watch=null;located=false;if(me){me.remove();me=null}if(accuracy){accuracy.remove();accuracy=null}$('locate').classList.remove('on');labels()}
$('locate').onclick=()=>{if(watch!==null){stopLocation();status(tr('現在地を停止しました。','Location stopped.'));return}if(!navigator.geolocation||!map){status(tr('現在地を取得できません。','Location unavailable.'));return}watch=navigator.geolocation.watchPosition(p=>{const point=[p.coords.latitude,p.coords.longitude];if(!me){me=L.marker(point,{icon:L.divIcon({className:'pinicon',html:'<div class="me"></div>',iconSize:[16,16],iconAnchor:[8,8]})}).addTo(map);accuracy=L.circle(point,{radius:p.coords.accuracy,color:'#1a73e8',weight:1,fillOpacity:.08}).addTo(map)}else{me.setLatLng(point);accuracy.setLatLng(point).setRadius(p.coords.accuracy)}if(!located){map.setView(point,16);located=true}status(tr('現在地を表示中','Showing your location'))},()=>{stopLocation();status(tr('位置情報を取得できません。ブラウザの許可・設定を確認してください。','Unable to locate. Check browser permissions and settings.'))},{enableHighAccuracy:true,timeout:15000,maximumAge:30000});$('locate').classList.add('on');labels();status(tr('現在地を取得中…','Finding your location…'))};
$('lang').onclick=()=>{lang=tr('en','ja');try{localStorage.setItem('hirono-lang',lang)}catch{}labels();render(false)};$('query').oninput=()=>render(true);$('clear').onclick=()=>{$('query').value='';render(true);$('query').focus()};$('year').onchange=$('mode').onchange=()=>render(true);$('list').addEventListener('click',e=>{const b=e.target.closest('[data-show]');if(b)showWork(b.dataset.show)});
function parseCSV(input){const rows=[];let row=[],cell='',quoted=false;const s=input.replace(/^\uFEFF/,'');for(let i=0;i<s.length;i++){const c=s[i];if(c==='"'){if(quoted&&s[i+1]==='"'){cell+='"';i++}else quoted=!quoted}else if(!quoted&&c===','){row.push(cell);cell=''}else if(!quoted&&(c==='\n'||c==='\r')){if(c==='\r'&&s[i+1]==='\n')i++;row.push(cell);rows.push(row);row=[];cell=''}else cell+=c}if(quoted)throw Error('Unclosed CSV quote');if(cell||row.length){row.push(cell);rows.push(row)}return rows}
async function fetchCSV(url,key){if(!url)return base[key];const u=new URL(url);if(u.protocol!=='https:'||u.hostname!=='docs.google.com'||!u.pathname.startsWith('/spreadsheets/d/e/')||u.searchParams.get('output')!=='csv'||u.searchParams.get('single')!=='true')throw Error('Approved published Google CSV required');const res=await fetch(u,{cache:'no-store',credentials:'omit'});if(!res.ok)throw Error('CSV HTTP '+res.status);const rows=parseCSV(await res.text()),id={works:'work_id',artists:'artist_id',facilities:'facility_id'}[key],idx=rows.findIndex(r=>r.includes(id));if(idx<0)throw Error('ID header missing');const h=rows[idx].map(x=>x.trim());if(key==='works'&&!['map_visibility','publication_verified','coord_verified','residency_fy','title_ja','lat','lng'].every(k=>h.includes(k)))throw Error('Required work columns missing');const seen=new Set();return rows.slice(idx+1).map(r=>Object.fromEntries(h.map((k,i)=>[k,r[i]||'']))).filter(r=>{const pattern={works:/^W-\d{4}$/,artists:/^A-\d{3}$/,facilities:/^F-\d{3}$/}[key];if(!pattern.test(r[id]))return false;if(seen.has(r[id]))throw Error('Duplicate ID');seen.add(r[id]);return key!=='works'||r.publication_verified==='yes'&&['public','approximate','archive_only'].includes(r.map_visibility)})}
const atlas=createAtlas();
async function start(){labels();initMap();atlas.init();render(true);if(config.worksCsv||config.artistsCsv||config.facilitiesCsv){try{const [works,artists,facilities]=await Promise.all(['works','artists','facilities'].map(k=>fetchCSV(config[k+'Csv'],k)));data={works,artists,facilities};sync=tr('公開データを取得しました','Published data loaded')}catch(e){sync=tr('公開データを取得できないため保存済みデータを表示しています。','Live data unavailable; showing saved data.')}labels();render(true)}const id=new URLSearchParams(location.search).get('work');if(id&&data.works.some(w=>w.work_id===id&&visible(w))){area='';$('query').value='';$('year').value='';$('mode').value='all';labels();render(false);showWork(id)}else if(/^#S[0-9]{3}$/.test(location.hash))showWork(location.hash.slice(1))}start();
