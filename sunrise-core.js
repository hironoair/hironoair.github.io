'use strict';
// Hirono sunrise simulator core.
// 1) Sun position and sunrise are computed on-device (NOAA/Meeus low-precision
//    solar theory, ~0.01°), with refraction, semi-diameter, parallax and the dip
//    of the sea horizon for an elevated eye.
// 2) Visibility is judged along the actual line of sight: a ray toward the sun
//    crosses each cloud layer at a distance that depends on the sun's altitude
//    and on Earth's curvature, so clouds 80–400 km offshore matter at sunrise
//    and nearer clouds matter as the sun climbs.
// 3) Several independent forecast models are compared for agreement.
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.HironoSunrise=api})(typeof globalThis==='object'?globalThis:this,()=>{
const LAT=37.2077,LON=141.0042,R=Math.PI/180;
const EYE_M=5;                       // eye height above the sea (embankment / beach)
const EARTH_KM=6371,R_EFF=EARTH_KM/(1-.13); // effective radius for a refracted light ray
const DISTANCES=[0,25,60,110,180,280,400];  // km toward the sunrise azimuth
const LAYERS=[                        // height band (km), cloud aspect ratio, opacity
  {key:'cloud_cover_low',base:.3,top:2,aspect:.3,opacity:1},
  {key:'cloud_cover_mid',base:2,top:6,aspect:.15,opacity:.9},
  {key:'cloud_cover_high',base:6,top:12,aspect:.1,opacity:.5}
];
const SLANT_CAP=12,COVER_FLOOR=2;     // limit oblique amplification; ignore model noise ≤2%
const COMPARE_MODELS=['ecmwf_ifs025','icon_seamless'];
const MODEL_WEIGHT={primary:.5,ecmwf_ifs025:.3,icon_seamless:.2};
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x)),valid=x=>typeof x==='number'&&Number.isFinite(x);
const fields=['cloud_cover','cloud_cover_low','cloud_cover_mid','cloud_cover_high','precipitation','precipitation_probability','visibility','wind_speed_10m','wind_direction_10m','weather_code','temperature_2m'];
const secondary=['cloud_cover','cloud_cover_low','cloud_cover_mid','cloud_cover_high','precipitation'];
const cloudKeys=['cloud_cover','cloud_cover_low','cloud_cover_mid','cloud_cover_high','precipitation'];
const nearKeys=['visibility','wind_speed_10m','wind_direction_10m','weather_code'];

function day(now,offset=0){return new Date(now+9*3600000+offset*86400000).toISOString().slice(0,10)}
function epoch(t){return typeof t==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(t)?Date.parse(t+':00+09:00'):NaN}
function jstClock(ms,seconds=false){const d=new Date(Math.round(ms/(seconds?1000:60000))*(seconds?1000:60000)+9*3600000).toISOString();return seconds?d.slice(11,19):d.slice(11,16)}
function jstStamp(ms){return new Date(Math.round(ms/60000)*60000+9*3600000).toISOString().slice(0,16)}

// ---- Astronomy -----------------------------------------------------------
function julian(ms){return ms/86400000+2440587.5}
function sunCoords(ms){
  const T=(julian(ms)-2451545)/36525;
  const L0=280.46646+T*(36000.76983+.0003032*T),M=357.52911+T*(35999.05029-.0001537*T),e=.016708634-T*(.000042037+.0000001267*T);
  const C=Math.sin(M*R)*(1.914602-T*(.004817+.000014*T))+Math.sin(2*M*R)*(.019993-.000101*T)+Math.sin(3*M*R)*.000289;
  const om=125.04-1934.136*T,lambda=L0+C-.00569-.00478*Math.sin(om*R);
  const eps=23+(26+(21.448-T*(46.815+T*(.00059-T*.001813)))/60)/60+.00256*Math.cos(om*R);
  const nu=M+C,dist=1.000001018*(1-e*e)/(1+e*Math.cos(nu*R));
  return {ra:Math.atan2(Math.cos(eps*R)*Math.sin(lambda*R),Math.cos(lambda*R)),dec:Math.asin(Math.sin(eps*R)*Math.sin(lambda*R)),dist};
}
function position(ms){
  const {ra,dec,dist}=sunCoords(ms),d=julian(ms)-2451545,T=d/36525;
  const gmst=280.46061837+360.98564736629*d+.000387933*T*T-T*T*T/38710000;
  const H=(gmst+LON)*R-ra,lat=LAT*R;
  let alt=Math.asin(Math.sin(lat)*Math.sin(dec)+Math.cos(lat)*Math.cos(dec)*Math.cos(H))/R;
  alt-=8.794/3600/dist*Math.cos(alt*R);                       // solar parallax
  const az=(Math.atan2(Math.sin(H),Math.cos(H)*Math.sin(lat)-Math.tan(dec)*Math.cos(lat))/R+540)%360;
  return {alt,az,semi:.26667/dist};
}
function refraction(trueAlt,tempC=10,pressure=1010){       // Sæmundsson (Meeus 16.4), degrees
  const h=Math.max(trueAlt,-2.5);return Math.max(0,1.02/Math.tan((h+10.3/(h+5.11))*R))/60*(pressure/1010)*(283/(273+tempC));
}
const DIP=Math.atan(Math.sqrt(2*EYE_M/1000/R_EFF))/R;        // dip of the sea horizon (deg)
function apparent(ms,tempC=10){const p=position(ms);return {...p,app:p.alt+refraction(p.alt,tempC)}}
// Sunrise: the upper limb's apparent altitude reaches the sea horizon (−dip).
function sunrise(date,tempC=10){
  const f=ms=>{const p=position(ms),up=p.alt+p.semi;return up+refraction(up,tempC)+DIP};
  let lo=Date.parse(date+'T00:00:00+09:00'),hi=lo+12*3600000;if(!valid(lo)||f(lo)>0||f(hi)<0)return NaN;
  for(let i=0;i<40;i++){const m=(lo+hi)/2;if(f(m)<0)lo=m;else hi=m}
  return Math.round((lo+hi)/2);
}
function solar(date,minutes=0,tempC=10){const rise=sunrise(date,tempC),p=apparent(rise+minutes*60000,tempC);return {...p,rise,time:rise+minutes*60000}}

// ---- Geography / request -------------------------------------------------
function dest(km,bearing){const d=km/EARTH_KM,b=bearing*R,p=LAT*R,l=LON*R;const p2=Math.asin(Math.sin(p)*Math.cos(d)+Math.cos(p)*Math.sin(d)*Math.cos(b));const l2=l+Math.atan2(Math.sin(b)*Math.sin(d)*Math.cos(p),Math.cos(d)-Math.sin(p)*Math.sin(p2));return [+(p2/R).toFixed(4),+(l2/R).toFixed(4)]}
function points(date){const az=solar(date).az;return DISTANCES.map(km=>km?dest(km,az):[LAT,LON])}
function url(date,compare=false){const p=points(date);const q=new URLSearchParams({latitude:p.map(x=>x[0]).join(','),longitude:p.map(x=>x[1]).join(','),hourly:(compare?secondary:fields).join(','),timezone:'Asia/Tokyo',wind_speed_unit:'ms',forecast_days:'4',cell_selection:'sea',elevation:p.map(()=>'nan').join(',')});if(compare)q.set('models',COMPARE_MODELS.join(','));return 'https://api.open-meteo.com/v1/forecast?'+q}
function getRows(raw,keys){if(!Array.isArray(raw)||raw.length!==DISTANCES.length)return null;return raw.every(x=>Array.isArray(x?.hourly?.time)&&x.hourly.time.length>=48&&keys.every(k=>Array.isArray(x.hourly[k])&&x.hourly[k].length===x.hourly.time.length))?raw:null}
// Split a multi-model response (keys suffixed with the model id) into per-model rows.
function splitModels(raw){
  if(raw&&!Array.isArray(raw)&&typeof raw==='object')return raw;
  const out={};if(!Array.isArray(raw)||raw.length!==DISTANCES.length)return out;
  for(const m of COMPARE_MODELS){const rows=raw.map(x=>{const h=x?.hourly;if(!Array.isArray(h?.time)||h.time.length<48)return null;const hourly={time:h.time};for(const k of secondary){const v=h[k+'_'+m]??(COMPARE_MODELS.length===1?h[k]:undefined);if(!Array.isArray(v)||v.length!==h.time.length)return null;hourly[k]=v}return {hourly}});out[m]=rows.every(Boolean)?rows:null}
  return out;
}
const times=new WeakMap();function epochs(arr){let a=times.get(arr);if(!a){a=arr.map(epoch);times.set(arr,a)}return a}
function sample(row,t,keys=fields){const h=row?.hourly;if(!h)return null;const a=epochs(h.time);let j=a.findIndex(x=>x>=t);if(j<0)return null;let i=j===0?0:j-1;if(a[j]===t)i=j;if(!valid(a[i])||!valid(a[j])||t<a[i]||a[j]-a[i]>3600000)return null;const f=i===j?0:(t-a[i])/(a[j]-a[i]);const out={};for(const k of keys){const x=h[k]?.[i],y=h[k]?.[j];if(!valid(x)||!valid(y)){out[k]=null;continue}if(k==='precipitation'||k==='precipitation_probability'||k==='weather_code'){out[k]=Math.max(x,y);continue}if(k==='wind_direction_10m'){out[k]=(x+((((y-x)%360)+540)%360-180)*f+360)%360;continue}out[k]=x+(y-x)*f}return out}

// ---- Line of sight -------------------------------------------------------
// Distance (km) at which a ray leaving the eye at apparent elevation `elev`
// reaches height z (km), on a sphere of effective radius R_EFF.
function rayDistance(z,elev){const t=Math.tan(Math.max(elev,-DIP)*R);return (-t+Math.sqrt(t*t+2*(z-EYE_M/1000)/R_EFF))*R_EFF}
function profileOf(rows,t){const p=rows.map(r=>sample(r,t,cloudKeys));return p.every(x=>x&&cloudKeys.every(k=>valid(x[k])))?p:null}
function coverAt(prof,key,km){
  const val=i=>{const x=prof[i];let c=x[key];if(key==='cloud_cover_low'&&x.precipitation>=.3)c=Math.max(c,90);return c};
  if(km<=DISTANCES[0])return val(0);
  for(let i=1;i<DISTANCES.length;i++)if(km<=DISTANCES[i]){const f=(km-DISTANCES[i-1])/(DISTANCES[i]-DISTANCES[i-1]);return val(i-1)+(val(i)-val(i-1))*f}
  return val(DISTANCES.length-1);
}
function meanCover(prof,key,a,b){const n=16;let s=0;for(let i=0;i<n;i++)s+=coverAt(prof,key,a+(b-a)*(i+.5)/n);return s/n}
// Probability-like index (0–1) that the solar disc is seen through every layer.
// Oblique view: a ray crossing a broken layer at a low angle meets many more
// cloud sides than a vertical one (Boolean cloud model, cf. Lund 1965):
// clear = (1−c)^(1 + 4/π · aspect · L/Δz).
function lineOfSight(prof,elev){
  let p=1;const layers=LAYERS.map(l=>{const d1=rayDistance(l.base,elev),d2=rayDistance(l.top,elev),c=meanCover(prof,l.key,d1,d2);const frac=clamp((c-COVER_FLOOR)/(100-COVER_FLOOR),0,1);const slant=Math.min(SLANT_CAP,1+4/Math.PI*l.aspect*(d2-d1)/(l.top-l.base));const hit=1-Math.pow(1-frac,slant);p*=1-l.opacity*hit;return {key:l.key,cover:c,hit,from:d1,to:d2}});
  return {p,layers};
}
function skyCover(prof,key){return meanCover(prof,key,0,110)}  // what dominates the visible sky

// ---- Scenario ------------------------------------------------------------
function models(rows,other){const list=[{id:'primary',rows}];const split=splitModels(other);for(const m of COMPARE_MODELS)if(split[m])list.push({id:m,rows:split[m]});return list}
function scenario(rows,other,date,offset=0,lead=1){
  if(!rows)return null;
  const rise0=sunrise(date);if(!valid(rise0))return null;
  const near0=sample(rows[0],rise0);const temp=valid(near0?.temperature_2m)?near0.temperature_2m:10;
  const rise=sunrise(date,temp),t=rise+offset*60000;
  const near=sample(rows[0],t);if(!near||nearKeys.some(k=>!valid(near[k])))return null;
  const list=models(rows,other).map(m=>({...m,now:profileOf(m.rows,t)})).filter(m=>m.now||m.id==='primary');
  if(!list[0].now)return null;
  const sunAt=k=>apparent(rise+k*60000,temp),elevAt=k=>Math.max(sunAt(k).app,-DIP);
  const weighted=fn=>{let s=0,w=0;for(const m of list){const v=fn(m);if(valid(v)){s+=MODEL_WEIGHT[m.id]*v;w+=MODEL_WEIGHT[m.id]}}return w?s/w:NaN};
  const sun=sunAt(offset);
  // At the current slider time (geometry clamped to the horizon before sunrise).
  const losNow=m=>lineOfSight(m.now,elevAt(Math.max(offset,0)));
  const p=weighted(m=>losNow(m).p);
  // At sunrise, per model, for agreement.
  const atRise=list.map(m=>{const prof=profileOf(m.rows,rise);return prof?{id:m.id,p:lineOfSight(prof,elevAt(0)).p,prof}:null}).filter(Boolean);
  const pRise=(()=>{let s=0,w=0;for(const m of atRise){s+=MODEL_WEIGHT[m.id]*m.p;w+=MODEL_WEIGHT[m.id]}return w?s/w:NaN})();
  // Minute by minute after sunrise: when the disc is first more likely seen than
  // not (`first`), and the altitude where the low-cloud horizon bank ends.
  let first=null,bankK=null;for(let k=0;k<=45&&(first===null||bankK===null);k++){const tk=rise+k*60000,e=elevAt(k);const los=list.map(m=>{const prof=profileOf(m.rows,tk);return prof?lineOfSight(prof,e):null});const at=fn=>{let s=0,w=0;list.forEach((m,i)=>{if(los[i]){s+=MODEL_WEIGHT[m.id]*fn(los[i]);w+=MODEL_WEIGHT[m.id]}});return w?s/w:NaN};if(first===null&&at(x=>x.p)>=.5)first=k;if(bankK===null&&at(x=>1-x.layers[0].hit)>=.5)bankK=k}
  const bankTop=bankK===null?sunAt(45).app:bankK>0?sunAt(bankK).app:-DIP;
  const primaryRise=lineOfSight(atRise.find(m=>m.id==='primary')?.prof??list[0].now,elevAt(0));
  const lay=key=>weighted(m=>{const prof=profileOf(m.rows,rise);return prof?lineOfSight(prof,elevAt(0)).layers.find(l=>l.key===key).cover:NaN});
  const sky=key=>weighted(m=>skyCover(m.now,key));
  const coast=list[0].now.slice(0,2);
  const rain=Math.max(...coast.map(x=>x.precipitation)),prob=near.precipitation_probability;
  const wet=rain>=.2||near.weather_code>=51;const fog=near.visibility<2000||near.weather_code===45||near.weather_code===48;
  const state=wet?'wet':fog?'fog':p>=.6?'clear':p>=.3?'partial':'hidden';
  // Agreement: independent models, rain at the coast, and stability ±30 min.
  // Spread between models at sunrise and 30 min later (nearer clouds by then).
  const later=list.map(m=>{const prof=profileOf(m.rows,rise+30*60000);return prof?lineOfSight(prof,elevAt(30)).p:null}).filter(valid);
  const range=a=>a.length>1?Math.max(...a)-Math.min(...a):0;
  const compare=atRise.length>1;const spread=compare?Math.max(range(atRise.map(m=>m.p)),range(later)):null;
  const wetAt=prof=>Math.max(prof[0].precipitation,prof[1].precipitation)>=.2;
  const rainAgree=atRise.every(m=>wetAt(m.prof)===wetAt(atRise[0].prof));
  const stable=[-30,30].every(k=>{const prof=profileOf(rows,rise+k*60000);return prof&&Math.abs(lineOfSight(prof,elevAt(0)).p-primaryRise.p)<=.3});
  const agreed=compare&&spread<=.35&&rainAgree&&stable;
  return {date,rise,time:jstStamp(rise),offset,lead,temp,p,pRise,first,bankTop,dip:DIP,
    models:atRise.map(m=>({id:m.id,p:m.p})),
    low:lay('cloud_cover_low'),middle:lay('cloud_cover_mid'),high:lay('cloud_cover_high'),total:near.cloud_cover,
    sky:{low:sky('cloud_cover_low'),middle:sky('cloud_cover_mid'),high:sky('cloud_cover_high')},
    rain,prob,vis:near.visibility,wind:near.wind_speed_10m,dir:near.wind_direction_10m,
    state,block:clamp(100*(1-p),0,100),compare,diff:spread===null?null:spread*100,spread,stable,agreed,show:lead===1||agreed,
    solar:{az:sun.az,alt:sun.alt,app:sun.app},near};
}

// ---- Illustration --------------------------------------------------------
function rng(seed){let x=seed>>>0;return()=>{x=(Math.imul(x,1664525)+1013904223)>>>0;return x/4294967296}}
function draw(canvas,s){const ctx=canvas.getContext('2d');if(!ctx)return;const W=960,H=480,hz=338,PX=W/100;canvas.width=W;canvas.height=H;const rand=rng(+s.date.replace(/-/g,'')+71);const mix=(a,b,t)=>a.map((v,i)=>Math.round(v+(b[i]-v)*t));const rgb=a=>'rgb('+a.join(',')+')';
const elev=s.solar.app+s.dip,day=clamp((elev+5)/12,0,1);
// Sky tone follows the clouds overhead; the sun's glow follows the line of sight.
const overcast=clamp(Math.max(s.sky.low,.8*s.sky.middle,.45*s.sky.high,s.state==='wet'?85:0),0,100),gray=clamp(overcast/100*.82+(s.state==='fog'?.17:0),0,1);
const top=mix(mix([19,34,65],[94,153,192],day),[95,108,125],gray),bottom=mix(mix([215,118,96],[255,214,151],day),[157,166,174],gray);
const sky=ctx.createLinearGradient(0,0,0,hz);sky.addColorStop(0,rgb(top));sky.addColorStop(.72,rgb(mix(top,bottom,.64)));sky.addColorStop(1,rgb(bottom));ctx.fillStyle=sky;ctx.fillRect(0,0,W,hz);
const sx=W/2+(s.solar.az-90)*PX,sy=hz-elev*PX;const light=clamp(s.p,0,1),glow=ctx.createRadialGradient(sx,sy,0,sx,sy,220);glow.addColorStop(0,'rgba(255,229,169,'+(.7*light)+')');glow.addColorStop(.35,'rgba(255,153,85,'+(.25*light)+')');glow.addColorStop(1,'rgba(255,130,70,0)');ctx.fillStyle=glow;ctx.fillRect(0,0,W,hz);
ctx.save();ctx.beginPath();ctx.rect(0,0,W,hz);ctx.clip();if(s.state==='clear'||s.state==='partial'){ctx.globalAlpha=clamp(s.p*1.3,.2,.97);ctx.fillStyle='#fff1bd';ctx.beginPath();ctx.arc(sx,sy,3.5,0,2*Math.PI);ctx.fill();ctx.globalAlpha=1}
// Light reaches cloud bases only when the eastern horizon is open.
const lit=clamp(s.pRise,0,1)*clamp(1-elev/12,0,1);const tint=(base,warm)=>mix(base,warm,lit).join(',');
function clouds(amount,cy,thick,color,opacity,scale){if(amount<2)return;const count=Math.ceil(amount/100*22);for(let i=0;i<count;i++){const x=rand()*W+(-s.offset*.25*s.wind*Math.sin(s.dir*R)),y=cy+(rand()-.5)*thick;const rx=(45+rand()*100)*scale,ry=(5+rand()*16)*scale;const g=ctx.createRadialGradient(x,y,0,x,y,rx);g.addColorStop(0,'rgba('+color+','+opacity+')');g.addColorStop(.65,'rgba('+color+','+(opacity*.55)+')');g.addColorStop(1,'rgba('+color+',0)');ctx.save();ctx.translate(x,y);ctx.scale(1,ry/rx);ctx.translate(-x,-y);ctx.fillStyle=g;ctx.fillRect(x-rx,y-rx,2*rx,2*rx);ctx.restore()}}
clouds(s.sky.high,83,135,tint([226,228,232],[250,206,180]),.48,1.3);clouds(s.sky.middle,190,115,tint([89,103,129],[196,128,112]),.78,1.2);clouds(s.sky.low,295,75,tint([64,77,94],[150,96,86]),.88,1.35);
// Horizon cloud bank up to the altitude where the sun is expected to emerge.
const bankH=clamp((s.bankTop+s.dip)*PX+4,0,150);if(bankH>3){const bank=ctx.createLinearGradient(0,hz-bankH-10,0,hz);bank.addColorStop(0,'rgba(79,90,106,0)');bank.addColorStop(.25,'rgba(78,90,105,.82)');bank.addColorStop(1,'rgba(70,82,97,'+(s.state==='wet'?.97:.92)+')');ctx.fillStyle=bank;ctx.fillRect(0,hz-bankH-10,W,bankH+10);if(lit>.05&&s.first!==null){ctx.fillStyle='rgba(255,190,120,'+(.5*lit)+')';ctx.fillRect(0,hz-bankH-1,W,2)}}
if(s.state==='wet'){const veil=ctx.createLinearGradient(0,hz-75,0,hz);veil.addColorStop(0,'rgba(79,90,106,0)');veil.addColorStop(1,'rgba(76,89,105,.95)');ctx.fillStyle=veil;ctx.fillRect(0,hz-75,W,75)}ctx.restore();
const sea=ctx.createLinearGradient(0,hz,0,H);sea.addColorStop(0,rgb(mix(bottom,[65,95,114],.68)));sea.addColorStop(1,'#233e55');ctx.fillStyle=sea;ctx.fillRect(0,hz,W,H-hz);ctx.strokeStyle='rgba(230,235,231,.32)';ctx.beginPath();ctx.moveTo(0,hz+.5);ctx.lineTo(W,hz+.5);ctx.stroke();const windy=clamp(s.wind/12,0,1);for(let i=0;i<530;i++){const z=rand(),y=hz+z*z*(H-hz),x=rand()*W,l=(4+rand()*25)*(0.3+z)*(1+windy*.7);const refl=Math.abs(x-sx)<(13+z*95)&&elev>0&&s.p>=.3&&(s.state==='clear'||s.state==='partial');ctx.strokeStyle=refl?'rgba(255,213,138,'+(.12+rand()*.4*light)+')':'rgba(180,211,223,'+(.035+rand()*(.12+windy*.2))+')';ctx.lineWidth=.5+z*1.2;ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(x+l,y+(rand()-.5)*windy*2);ctx.stroke()}
if(s.state==='fog'||s.vis<6000){ctx.fillStyle='rgba(183,194,201,'+clamp((6000-s.vis)/6500,.05,.73)+')';ctx.fillRect(0,hz-115,W,140)}if(s.near.precipitation>=.2&&[51,53,55,56,57,61,63,65,66,67,80,81,82,95,96,99].includes(s.near.weather_code)){ctx.strokeStyle='rgba(208,224,233,.26)';ctx.lineWidth=1;for(let i=0;i<Math.min(420,100+s.rain*80);i++){const x=rand()*W,y=rand()*H;ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(x+Math.sin((s.dir+180)*R)*windy*10,y+7+rand()*8);ctx.stroke()}}
}
return {LAT,LON,EYE_M,DIP,DISTANCES,COMPARE_MODELS,fields,secondary,day,epoch,jstClock,jstStamp,position,apparent,refraction,sunrise,solar,points,url,getRows,splitModels,sample,rayDistance,lineOfSight,scenario,draw};
});
