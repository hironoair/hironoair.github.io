// Hirono Intelligence V5.1 — WebLLM in a dedicated module worker.
// Runtime and model are fetched only after explicit consent (message "init").
// Nothing typed by the user leaves the device; this worker has no network access
// other than the pinned runtime/model downloads performed by WebLLM itself.
let engine = null, lib = null, active = false;
const MODEL = 'Qwen3-0.6B-q4f16_1-MLC';
const RUNTIME = 'https://cdn.jsdelivr.net/npm/@mlc-ai/web-llm@0.2.89/+esm';
const MAX_TOKENS = 512, MAX_CHARS = 6000;
const post = (type, extra = {}) => self.postMessage({type, ...extra});
async function runtime() { if (!lib) lib = await import(RUNTIME); return lib; }
function appConfig(w) {
  const record = w.prebuiltAppConfig.model_list.find(x => x.model_id === MODEL);
  if (!record) throw Error('Model unavailable in pinned runtime');
  return {...w.prebuiltAppConfig, model_list: [record], cacheBackend: 'cache'};
}
// WebGPU must also exist inside the worker (not guaranteed on every browser): check before any download.
async function probe() {
  const gpu = self.navigator && self.navigator.gpu;
  if (!gpu) return {gpu: false, f16: false};
  const a = await gpu.requestAdapter();
  if (!a) return {gpu: false, f16: false};
  return {gpu: true, f16: a.features.has('shader-f16'), maxBufferSize: a.limits.maxBufferSize, maxStorageBufferBindingSize: a.limits.maxStorageBufferBindingSize};
}
self.onmessage = async ({data: m}) => {
  try {
    if (m.type === 'init') {
      if (active || engine) return;
      active = true;
      const p = await probe();
      post('probe', p);
      if (!p.gpu || !p.f16) throw Error('NO_WORKER_WEBGPU');
      const w = await runtime();
      const ctx = Math.max(1024, Math.min(4096, m.ctx | 0 || 4096)); // smaller KV cache on phones
      engine = await w.CreateMLCEngine(MODEL, {appConfig: appConfig(w), initProgressCallback: x => post('progress', {progress: Math.max(0, Math.min(1, x.progress || 0)), text: String(x.text || '').slice(0, 180)})}, {context_window_size: ctx});
      active = false;
      post('ready', {ctx});
    } else if (m.type === 'ask' && engine && !active) {
      active = true;
      let timedOut = false, output = '', usage = null, last = 0;
      const timer = setTimeout(() => { timedOut = true; engine.interruptGenerate(); }, Math.max(5000, Math.min(180000, m.timeoutMs || 90000)));
      try {
        const res = await engine.chat.completions.create({messages: m.messages, temperature: m.temperature ?? 0.2, top_p: m.topP ?? 0.8, max_tokens: Math.min(MAX_TOKENS, m.maxTokens || 300),
          stream: true, stream_options: {include_usage: true}, extra_body: {enable_thinking: false}});
        for await (const chunk of res) {
          output += chunk.choices?.[0]?.delta?.content || '';
          if (chunk.usage) usage = chunk.usage;
          const now = Date.now();
          if (now - last > 150) { last = now; post('partial', {id: m.id, text: output.slice(0, MAX_CHARS)}); }
          if (output.length > MAX_CHARS) { engine.interruptGenerate(); break; }
        }
      } finally { clearTimeout(timer); active = false; }
      const u = usage ? {prompt: usage.prompt_tokens, completion: usage.completion_tokens, ttft: usage.extra?.time_to_first_token_s, prefill: usage.extra?.prefill_tokens_per_s, decode: usage.extra?.decode_tokens_per_s, e2e: usage.extra?.e2e_latency_s} : null;
      post('answer', {id: m.id, text: output.replace(/<think>[\s\S]*?<\/think>/g, '').replace(/<think>[\s\S]*$/, '').trim(), usage: u, timedOut});
    } else if (m.type === 'ask') {
      post('error', {action: 'ask', id: m.id, message: engine ? 'busy' : 'not ready'});
    } else if (m.type === 'stop') {
      engine?.interruptGenerate();
    } else if (m.type === 'delete') {
      if (active) throw Error('Stop the model first');
      if (engine) { await engine.unload(); engine = null; }
      const w = await runtime();
      await w.deleteModelAllInfoInCache(MODEL, appConfig(w));
      post('deleted');
    }
  } catch (e) {
    active = false;
    post('error', {action: m.type, id: m.id, message: String(e?.message || e).slice(0, 300)});
  }
};
