'use strict';
importScripts('intelligence-semantic.js?v=8');
let model=null,ix=[];
async function getModel(level){
  const deep=level==='deep',limit=deep?HironoSemantic.DEEP_MAX:HironoSemantic.MAX;
  const r=await fetch(deep?'knowledge/semantic-deep-v1.bin':'knowledge/semantic-v1.bin',{credentials:'omit',referrerPolicy:'no-referrer',cache:'force-cache'});
  if(!r.ok||Number(r.headers.get('content-length'))>limit||!r.body)throw Error('Model unavailable or oversized');
  const reader=r.body.getReader(),chunks=[];let count=0;
  try{for(;;){const x=await reader.read();if(x.done)break;count+=x.value.byteLength;if(count>limit)throw Error('Model exceeds budget');chunks.push(x.value);}}catch(e){await reader.cancel();throw e;}
  const bytes=new Uint8Array(count);let p=0;for(const chunk of chunks){bytes.set(chunk,p);p+=chunk.length;}return bytes.buffer;
}
self.onmessage=async({data:m})=>{try{if(m.type==='init'){const level=m.level==='deep'?'deep':'light';model=HironoSemantic.decode(await getModel(level),level);ix=HironoSemantic.makeIndex(model,m.rows,level);if(!ix.length)throw Error('Empty index');postMessage({type:'ready',count:ix.length,level});}else if(m.type==='rank'&&model){postMessage({type:'rank',id:m.id,hits:HironoSemantic.rank(model,ix,String(m.query||'').slice(0,600))});}}catch(e){postMessage({type:'error',id:m.id,message:String(e.message||e).slice(0,180)});}};
