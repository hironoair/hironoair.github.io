'use strict';
(() => {
  const details=document.createElement('details'), summary=document.createElement('summary');
  const help=document.createElement('p'), note=document.createElement('div');
  details.className='field';
  details.append(summary,help);
  document.querySelector('main').append(details);
  note.className='offline-note';
  note.setAttribute('role','status');
  document.querySelector('header .wrap').append(note);
  const tr=(j,e)=>document.documentElement.lang==='ja'?j:e;
  let state='pending';
  function paint(){
    note.hidden=navigator.onLine;
    note.textContent=tr('オフラインです。保存した情報を表示します。外部リンク・写真・最新の気象情報は通信が必要です。','Offline. Links, photos and live weather require a connection.');
    summary.textContent=state==='ready'?tr('オフライン利用の準備ができました','Ready for offline use'):
      state==='pending'?tr('オフライン用に保存しています…','Preparing offline access…'):tr('オフライン用の保存ができませんでした','Offline save unavailable');
    help.textContent=tr('通信できる場所で「準備ができました」と表示されるまでお待ちください。ホーム画面に追加すると、圏外でも作品・商店・史跡の検索、簡易地図、AIの基本対話を利用できます。iPhoneはSafariの共有メニュー、Androidはブラウザのメニューから追加できます。ブラウザのデータを消去した場合は再度オンラインで開いてください。','Wait until ready while online. Add to your home screen from Share in Safari or your browser menu. The directory, schematic map and basic AI work offline. Reopen online after clearing site data.');
    if(state==='failed')help.textContent=tr('通信と端末の空き容量を確認し、通常のブラウザで再読み込みしてください。','Check storage and connectivity, then reload in a standard browser.');
    document.querySelectorAll('img.art').forEach(img=>img.hidden=!navigator.onLine);
  }
  addEventListener('offline',paint);
  addEventListener('online',paint);
  new MutationObserver(paint).observe(document.documentElement,{attributes:true,attributeFilter:['lang']});
  document.addEventListener('error',e=>{if(e.target.matches?.('img.art'))e.target.hidden=true},true);
  paint();
  async function setup(){
    const r=await navigator.serviceWorker.register('./sw.js',{updateViaCache:'none'});
    if(!r.active && r.installing){
      const worker=r.installing;
      worker.addEventListener('statechange',()=>{if(worker.state==='redundant'&&!r.active){state='failed';paint()}});
    }
    await navigator.serviceWorker.ready;
    state='ready';paint();
  }
  setup().catch(()=>{state='failed';paint()});
})();
