let engine=null,lib=null,active=false;
const MODEL='Qwen3-0.6B-q4f16_1-MLC';
const RUNTIME='https://cdn.jsdelivr.net/npm/@mlc-ai/web-llm@0.2.89/+esm';
const post=(type,extra={})=>self.postMessage({type,...extra});
async function runtime(){if(!lib)lib=await import(RUNTIME);return lib}
self.onmessage=async({data:m})=>{try{
 if(m.type==='init'){if(active)return;active=true;const w=await runtime();const record=w.prebuiltAppConfig.model_list.find(x=>x.model_id===MODEL);if(!record)throw Error('Model unavailable in pinned runtime');const appConfig={...w.prebuiltAppConfig,model_list:[record],cacheBackend:'cache'};engine=await w.CreateMLCEngine(MODEL,{appConfig,initProgressCallback:p=>post('progress',{progress:Math.max(0,Math.min(1,p.progress||0)),text:String(p.text||'').slice(0,180)})},{context_window_size:4096});active=false;post('ready');}
 else if(m.type==='ask'&&engine&&!active){active=true;const res=await engine.chat.completions.create({messages:m.messages,temperature:0.2,top_p:.8,max_tokens:420,stream:true,extra_body:{enable_thinking:false}});let output='';for await(const chunk of res){const t=chunk.choices?.[0]?.delta?.content||'';output+=t;if(output.length>10000){engine.interruptGenerate();break}}active=false;post('answer',{id:m.id,text:output.replace(/<think>[\s\S]*?<\/think>/g,'').replace(/<think>[\s\S]*$/,'').trim()});}
 else if(m.type==='stop'){engine?.interruptGenerate();}
 else if(m.type==='delete'){if(active)throw Error('Stop the model first');if(engine){await engine.unload();engine=null}const w=await runtime();const record=w.prebuiltAppConfig.model_list.find(x=>x.model_id===MODEL);if(!record)throw Error('Model unavailable');await w.deleteModelAllInfoInCache(MODEL,{...w.prebuiltAppConfig,model_list:[record],cacheBackend:'cache'});post('deleted');}
 }catch(e){active=false;post('error',{action:m.type,id:m.id,message:String(e?.message||e).slice(0,300)})}
};
