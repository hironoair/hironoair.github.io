'use strict';
// Street tiles are only requested online and never stored by our service worker.
window.hironoBase = function(map) {
  const tiles=L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{
    maxZoom:19,attribution:'&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
  });
  const box=map.getContainer(), ref=L.layerGroup();
  const hint=document.createElement('p');
  hint.className='grid-hint';
  hint.setAttribute('role','status');
  box.parentElement.after(hint);
  const scale=L.control.scale({imperial:false,position:'bottomleft'});
  let simple=false, failures=0;
  function labels(){
    const ja=document.documentElement.lang==='ja';
    hint.hidden=!simple;
    if(!simple)return;
    hint.textContent=ja?'簡易地図　上が北です。道路は表示されません。地点の位置は目安です。':'Offline view · North up. Approximate points, no roads.';
    ref.clearLayers();
    const station=L.circleMarker([37.21222,140.99917],{radius:4,color:'#334448',interactive:false});
    station.bindTooltip(ja?'広野駅（目安）':'Hirono Sta. (approx.)',{permanent:true,direction:'bottom',className:'station'});
    ref.addLayer(station);
  }
  function change(off){
    simple=off;
    box.classList.toggle('grid-map',off);
    if(off){
      tiles.remove();ref.addTo(map);scale.addTo(map);
    }else{
      failures=0; ref.remove();scale.remove();tiles.addTo(map);
    }
    labels();
  }
  map.setMaxZoom(19);
  tiles.on('tileerror',()=>{if(!simple&&++failures>=3)change(true)});
  tiles.on('tileload',()=>{failures=0});
  window.addEventListener('offline',()=>{if(!simple)change(true)});
  window.addEventListener('online',()=>change(false));
  new MutationObserver(labels).observe(document.documentElement,{attributes:true,attributeFilter:['lang']});
  change(!navigator.onLine);
};
