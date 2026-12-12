const VERSION='hirono-field-1';
const files=[
  "app.js",
  "app.webmanifest",
  "archive.html",
  "assets/icons/current-location-dot.svg",
  "assets/icons/locate.svg",
  "assets/icons/search.svg",
  "basemap.js",
  "config.js",
  "data.js",
  "environment.css",
  "environment.js",
  "field.js",
  "heritage-data.js",
  "heritage-folklore.js",
  "heritage.css",
  "heritage.html",
  "heritage.js",
  "icon-192.png",
  "icon-512.png",
  "index.html",
  "intelligence-contextual.js",
  "intelligence-conversation.js",
  "intelligence-knowledge.js",
  "intelligence-map-loader.js",
  "intelligence-mind.js",
  "intelligence-retrieval.js",
  "intelligence-text.js",
  "intelligence-v6.js",
  "intelligence-v7.css",
  "intelligence-verify.js",
  "intelligence.css",
  "intelligence.html",
  "knowledge-seed.json",
  "knowledge/concepts.json",
  "knowledge/editorial.json",
  "knowledge/folklore-v1.json",
  "knowledge/kb.json",
  "knowledge/library-units.json.gz",
  "knowledge/living-industry-v1.json",
  "landscape.js",
  "layers.css",
  "layers.html",
  "layers.js",
  "marine-data.js",
  "navigation.css",
  "navigator-web.js",
  "navigator.js",
  "shops-data.js",
  "shops.css",
  "shops.html",
  "shops.js",
  "style.css",
  "sunrise-core.js",
  "sunrise.css",
  "sunrise.js",
  "surf-core.js",
  "surf.css",
  "surf.js",
  "vendor/leaflet.css",
  "vendor/leaflet.js",
  "weather.css",
  "weather.html",
  "weather.js"
];
// Only cache the first-party public guide. Never cache requests for tiles,
// remote APIs, user positions, conversations, or optional semantic models.
const urls=new Set(files.map(f=>new URL(f,self.registration.scope).href));
self.addEventListener('install',event=>event.waitUntil((async()=>{
  const cache=await caches.open(VERSION);
  await cache.addAll([...urls].map(url=>new Request(url,{cache:'reload'})));
  await self.skipWaiting();
})()));
self.addEventListener('activate',event=>event.waitUntil((async()=>{
  for(const key of await caches.keys())if(key.startsWith('hirono-field-')&&key!==VERSION)await caches.delete(key);
  await self.clients.claim();
})()));
self.addEventListener('fetch',event=>{
  const req=event.request;
  if(req.method!=='GET')return;
  const key=new URL(req.url);
  key.search='';
  if(key.href===self.registration.scope)key.pathname+='index.html';
  if(!urls.has(key.href))return;
  // Always try to refresh when connected. Slow networks can use the saved copy.
  const cache=caches.open(VERSION);
  const fresh=fetch(req).then(async response=>{
    if(!response.ok||response.redirected)throw Error('Unavailable');
    const copy=response.clone();
    try{await (await cache).put(key.href,copy)}catch{}
    return response;
  });
  event.waitUntil(fresh.then(()=>{},()=>{}));
  event.respondWith((async()=>{
    const saved=await (await cache).match(key.href);
    if(!saved)return fresh;
    return Promise.race([fresh.catch(()=>saved),new Promise(resolve=>setTimeout(()=>resolve(saved),2300))]);
  })());
});
