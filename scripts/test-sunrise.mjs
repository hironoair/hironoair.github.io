import assert from 'node:assert/strict';import {createRequire} from 'node:module';import fs from 'node:fs';import vm from 'node:vm';const require=createRequire(import.meta.url),S=require('../sunrise-core.js');
const near=(a,b,tol,msg)=>assert.ok(Math.abs(a-b)<=tol,`${msg}: ${a} vs ${b} (±${tol})`);
assert.equal(S.day(Date.parse('2026-12-11T15:05:00Z'),1),'2026-12-13');

// --- Astronomy against PyEphem 4.2.1 (VSOP87), geometric topocentric values for 37.2077N 141.0042E.
const positions=[['2026-12-19T06:40:00+09:00',-1.65404,118.49130],['2026-06-21T04:20:00+09:00',-.13728,59.92191],['2026-03-20T05:45:00+09:00',.09557,90.44700],['2026-09-23T05:30:00+09:00',.31484,90.16793],['2027-01-05T07:10:00+09:00',2.58849,121.24789],['2026-12-19T12:00:00+09:00',29.04646,187.12031]];
for(const [t,alt,az] of positions){const p=S.position(Date.parse(t));near(p.alt,alt,.01,'altitude '+t);near(p.az,az,.01,'azimuth '+t)}
// Sun centre at −50′ geometric (PyEphem next_rising, pressure 0, horizon −0:50, use_center).
const rises={'2026-12-19':1797630282441,'2027-01-05':1799099412444,'2026-03-20':1773952820352,'2026-06-21':1781982956819,'2026-09-23':1790108653799,'2027-02-10':1802208669421};
for(const [d,ms] of Object.entries(rises)){let lo=Date.parse(d+'T00:00:00+09:00'),hi=lo+12*3600e3;for(let i=0;i<40;i++){const m=(lo+hi)/2;if(S.position(m).alt<-50/60)lo=m;else hi=m}near(lo,ms,3000,'geometric sunrise '+d)}
near(S.refraction(-.575)*60,34.5,.6,'horizon refraction (arcmin)');near(S.refraction(5)*60,9.9,.4,'refraction at 5°');assert.ok(S.refraction(-.575,-5)>S.refraction(-.575,20),'cold air refracts more');
near(S.DIP*60,4.0,.1,'dip of the sea horizon for a 5 m eye (arcmin)');
const rise=S.sunrise('2026-12-19');assert.equal(S.jstClock(rise),'06:44');assert.ok(S.sunrise('2026-12-19',-5)<S.sunrise('2026-12-19',20),'colder air: earlier sunrise');
near(S.solar('2026-12-19').az,119.1,.1,'December sunrise azimuth');near(S.solar('2026-06-21').az,59.2,.15,'June sunrise azimuth');assert.ok(S.solar('2026-12-12',30).alt>S.solar('2026-12-12').alt);

// --- Line of sight: at sunrise a ray crosses low cloud far offshore, nearer as the sun climbs.
near(S.rayDistance(0,-S.DIP),Math.sqrt(2*.005*6371/(1-.13)),.1,'distance to the sea horizon');
assert.ok(S.rayDistance(.3,-S.DIP)>70&&S.rayDistance(2,-S.DIP)>170,'low cloud is met 70–180 km out at sunrise');assert.ok(S.rayDistance(2,5)<25,'and within ~25 km at 5° altitude');

// --- Requests
const pts=S.points('2026-12-12');assert.equal(pts.length,S.DISTANCES.length);assert.ok(pts.at(-1)[1]>S.LON+3);assert.ok(pts.at(-1)[0]<S.LAT);
const u=new URL(S.url('2026-12-12',true));assert.equal(u.searchParams.get('models'),'ecmwf_ifs025,icon_seamless');assert.equal(u.searchParams.get('latitude').split(',').length,7);assert.ok(!new URL(S.url('2026-12-12')).searchParams.has('models'));

// --- Scenarios with synthetic forecasts (7 points along the sunrise azimuth)
const dates=['2026-12-11','2026-12-12','2026-12-13','2026-12-14'],times=dates.flatMap(d=>Array.from({length:24},(_,h)=>d+'T'+String(h).padStart(2,'0')+':00'));
const value=(k,c,rain,vis)=>k.startsWith('cloud')?c:k==='precipitation'?rain:k==='visibility'?vis:k==='wind_speed_10m'?4:k==='wind_direction_10m'?270:k==='weather_code'?(rain?61:c>=80?3:0):k==='temperature_2m'?5:10;
const make=(cloud=0,rain=0,vis=20000,keys=S.fields)=>S.DISTANCES.map((_,i)=>{const c=typeof cloud==='function'?cloud(i):cloud;const h={time:times};for(const k of keys)h[k]=times.map(()=>value(k,c,rain,vis));return {hourly:h}});
const multi=(cloud=0,rain=0)=>make(cloud,rain).map(r=>{const h={time:times};for(const m of S.COMPARE_MODELS)for(const k of S.secondary)h[k+'_'+m]=r.hourly[k];return {hourly:h}});
const a=make();assert.ok(S.getRows(a,S.fields));const split=S.splitModels(multi());assert.ok(S.COMPARE_MODELS.every(m=>split[m]));
let s=S.scenario(a,multi(),dates[1],0,1);assert.equal(s.state,'clear');assert.equal(s.first,0);assert.ok(s.p>.95&&s.agreed&&s.models.length===3);assert.ok(S.scenario(a,multi(),dates[2],0,2).show);
assert.equal(S.scenario(make(95),multi(95),dates[1],0,1).state,'hidden');
// Clear coast but a low-cloud bank 110 km and beyond: hidden at sunrise, visible once the sun climbs over it.
const bank=make(i=>S.DISTANCES[i]>=110?100:0),bankCmp=multi(i=>S.DISTANCES[i]>=110?100:0);s=S.scenario(bank,bankCmp,dates[1],0,1);assert.equal(s.state,'hidden');assert.ok(s.first>0&&s.first<=45,'sun emerges above the bank');assert.ok(s.bankTop>0);assert.equal(S.scenario(bank,bankCmp,dates[1],s.first,1).state==='hidden',false);
// Low cloud only along the coast does not block the distant horizon at sunrise.
assert.equal(S.scenario(make(i=>i===0?60:0),multi(i=>i===0?60:0),dates[1],0,1).state,'clear');
// Thin high cloud dims but does not hide.
assert.notEqual(S.scenario(make(i=>0).map(r=>{r.hourly.cloud_cover_high=times.map(()=>40);return r}),null,dates[1],0,1).state,'hidden');
assert.equal(S.scenario(make(30,1),multi(30,1),dates[1],0,1).state,'wet');
assert.equal(S.scenario(make(10,0,1000),multi(),dates[1],0,1).state,'fog');
assert.equal(S.scenario(a,multi(90),dates[2],0,2).show,false,'models disagree on day 2');
// Models agree on the far horizon but not on near cloud the sun meets 30 min later.
const nearMid=multi(0).map((r,i)=>{if(S.DISTANCES[i]<=60)for(const m of S.COMPARE_MODELS)r.hourly['cloud_cover_mid_'+m]=times.map(()=>100);return r});assert.equal(S.scenario(a,nearMid,dates[2],0,2).show,false,'disagreement after sunrise');
assert.equal(S.scenario(a,null,dates[3],0,3).show,false);assert.equal(S.scenario(a,null,dates[1],0,1).show,true);
const gap=make();gap[0].hourly.visibility.fill(null);assert.equal(S.scenario(gap,multi(),dates[1]),null);
const farGap=make();farGap[5].hourly.cloud_cover_low.fill(null);assert.equal(S.scenario(farGap,multi(),dates[1]),null);
assert.equal(S.getRows({},S.fields),null);assert.deepEqual(S.splitModels(null),{});

const html=fs.readFileSync('weather.html','utf8');assert.ok(html.indexOf('id="sun-sim"')<html.indexOf('id="sun-heading"'));new vm.Script(fs.readFileSync('sunrise.js','utf8'));console.log('Sunrise simulator: astronomy vs PyEphem, refraction/dip, line-of-sight cloud bank, multi-model agreement, wet/fog, gating passed');
