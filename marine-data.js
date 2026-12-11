'use strict';
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.HironoMarineData=api})(typeof globalThis==='object'?globalThis:this,()=>{
const fields=['wave_height','wave_period','wave_direction','sea_surface_temperature'],sites={hirono:{ja:'広野沖',en:'Off Hirono',lat:37.21,lon:141.04},iwasawa:{ja:'岩沢海水浴場沖',en:'Off Iwasawa Beach',lat:37.242,lon:141.05}};
const types={wave_height:/有義波高|波高|波浪|波の高さ|波(?:の)?(?:状況|状態)|波は|波が|波って|^波[？?。]*$|wave height|significant waves?|waves?\b/i,wave_period:/波周期|波の周期|波間隔|wave period/i,wave_direction:/波向|波の向き|波の方向|wave direction/i,sea_surface_temperature:/海水温|海の水温|海面水温|水温|sea (?:surface )?temperature|water temperature|sst\b/i};
const norm=s=>String(s||'').normalize('NFKC').trim().toLowerCase();
function intent(q){q=norm(q);const keys=fields.filter(k=>types[k].test(q));if(!keys.length||/なぜ|仕組み|とは|意味|定義|測り方|方法|原因|歴史|温暖化|影響|比較|平均|推移|年間|安全|入水|泳げ|サーフィンでき|何を意味|what is significant|why|definition|how to|history|trend|average|compare|safe|swim/i.test(q))return null;
const explicit=/広野|岩沢|いわさわ|hirono|iwasawa/i.test(q);
const bare=q.replace(/海面水温|海水温|海の水温|水温|有義波高|波高|波浪|波の高さ|波の状況|波の状態|波周期|波の周期|波間隔|波向|波の向き|波の方向|波|sea surface temperature|sea temperature|water temperature|sst\b|significant waves?|wave height|wave period|wave direction|waves?/gi,'').replace(/現在|今|今日|明日|明後日|3日後|最新|予報|予測|沖合|沖|海岸|は|が|を|の|と|や|で|いま|教えて|ください|ですか|です|何度|何メートル|何m|何秒|どのくらい|どれくらい|どんな|何|どう|today|tomorrow|current|currently|now|forecast|latest|what|how|high|is|are|the|and|please|tell me|offshore|[?？。！!\s、,・]/gi,'');
if(!explicit&&bare.length)return null;
if(/昨日|一昨日|過去|昨年|来週|来月|[0-9]{4}年|[0-9]+月[0-9]+日|[0-9]+時|[0-9]+:[0-9]+|yesterday|last week|last year|next week|\d{4}-\d\d-\d\d|\b\d+\s*(?:am|pm)\b/i.test(q))return {unsupported:true};
const offset=/3日後|三日後|in 3 days/i.test(q)?3:/明後日|2日後|二日後|day after tomorrow|in 2 days/i.test(q)?2:/明日|tomorrow/i.test(q)?1:/今日|today/i.test(q)?0:null;
return {site:/岩沢|いわさわ|iwasawa/i.test(q)?'iwasawa':'hirono',keys,offset}}
function url(site){const p=sites[site];if(!p)throw Error('Unknown site');return 'https://marine-api.open-meteo.com/v1/marine?'+new URLSearchParams({latitude:String(p.lat),longitude:String(p.lon),current:fields.join(','),hourly:fields.join(','),timezone:'Asia/Tokyo',forecast_days:'4',cell_selection:'sea'})}
const finite=x=>typeof x==='number'&&Number.isFinite(x);const valid=(k,x)=>finite(x)&&(k==='wave_direction'?x>=0&&x<=360:k==='wave_period'?x>0:k==='wave_height'?x>=0:x>=-3&&x<=45);
function extract(raw,request,now=Date.now()){if(!raw||!request||request.unsupported)return null;const today=new Date(now+9*3600000).toISOString().slice(0,10),out={site:sites[request.site],offset:request.offset,values:[],grid:finite(raw.latitude)&&finite(raw.longitude)?[raw.latitude,raw.longitude]:null};
if(request.offset===null){const c=raw.current,t=c?.time;if(typeof t!=='string'||!/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(t)||Math.abs(now-Date.parse(t+':00+09:00'))>3*3600000)return null;out.time=t;for(const k of request.keys)if(valid(k,c[k]))out.values.push({k,value:c[k]})}
else{const date=new Date(now+9*3600000+request.offset*86400000).toISOString().slice(0,10),h=raw.hourly;out.time=date;const ids=Array.isArray(h?.time)?h.time.map((t,i)=>typeof t==='string'&&t.startsWith(date+'T')?i:-1).filter(i=>i>=0):[];for(const k of request.keys){const v=ids.map(i=>h[k]?.[i]).filter(x=>valid(k,x));if(v.length!==24)continue;if(k==='wave_direction'){const x=h[k]?.[ids[6]];if(valid(k,x))out.values.push({k,value:x,at:'06:00'})}else out.values.push({k,min:Math.min(...v),max:Math.max(...v)})}}
return out.values.length?out:null}
const labels={wave_height:['有義波高','Significant wave height','m'],wave_period:['波周期','Wave period','秒','s'],wave_direction:['波向（来る方角）','Wave direction (from)','°'],sea_surface_temperature:['海面水温','Sea surface temperature','°C']};
function answer(data,lang,request){const ja=lang==='ja',tr=(a,b)=>ja?a:b;if(!data)return null;const title=tr(data.site.ja,data.site.en),fmt=(k,v)=>v.toFixed(k==='wave_direction'?0:1),lines=[title+' '+data.time.replace('T',' ')+' JST '+(data.offset===null?tr('のモデル推計値です。','model estimate.'):tr('の時間別モデル予報の範囲です。','hourly forecast range.'))];
for(const x of data.values){const [j,e,u,ue]=labels[x.k],unit=ja?u:ue||u;lines.push(tr(j,e)+'：'+(finite(x.value)?fmt(x.k,x.value):fmt(x.k,x.min)+'〜'+fmt(x.k,x.max))+' '+unit+(x.at?' ('+x.at+' JST)':''))}
if(data.values.length<request.keys.length)lines.push(tr('一部の項目は取得できませんでした。','Some requested fields were unavailable.'));
lines.push(tr('沖合のモデル値であり、浜の実測波高・水温や入水の安全性を示しません。','Offshore model data, not measured beach conditions or a safety assessment.'));return lines.join('\n')}
return {sites,fields,intent,url,extract,answer};
});