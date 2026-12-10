import fs from 'node:fs';
const year=+new Intl.DateTimeFormat('en',{timeZone:'Asia/Tokyo',year:'numeric'}).format(new Date());
fs.mkdirSync('archive',{recursive:true});
for(const y of [year,year+1]){
 const url='https://www.data.jma.go.jp/kaiyou/data/db/tide/suisan/txt/'+y+'/ON.txt';
 try{const res=await fetch(url,{signal:AbortSignal.timeout(20000)});if(!res.ok)throw Error('HTTP '+res.status);const raw=await res.text();const lines=raw.trimEnd().split(/\r?\n/);const days=(Date.UTC(y+1,0,1)-Date.UTC(y,0,1))/86400000;
 if(lines.length!==days||lines.some(l=>l.length!==136||l.slice(78,80)!=='ON'||+l.slice(72,74)!==y%100))throw Error('Invalid annual tide data');
 const dates=new Set(lines.map(l=>l.slice(72,78)));if(dates.size!==days)throw Error('Duplicate dates');
 fs.writeFileSync('archive/tide-'+y+'.txt',lines.join('\n')+'\n');console.log('Validated JMA Onahama tide table '+y);
 }catch(e){console.warn('Tide '+y+': '+e.message);if(y===year)process.exitCode=1}
}
