'use strict';
// Apparent solar coordinates and sidereal time, with JST clock input.
function fieldSun(date,minute,lat,lng){
  const R=Math.PI/180, sin=x=>Math.sin(x*R), cos=x=>Math.cos(x*R);
  const d=Date.parse(date+'T00:00:00+09:00')/86400000+minute/1440-10957.5;
  const g=357.529+.98560028*d;
  const lambda=280.459+.98564736*d+1.915*sin(g)+.020*sin(2*g);
  const e=23.439-.00000036*d;
  const ra=Math.atan2(cos(e)*sin(lambda),cos(lambda))/R;
  const dec=Math.asin(sin(e)*sin(lambda))/R;
  const h=280.46061837+360.98564736629*d+lng-ra;
  return {alt:Math.asin(sin(lat)*sin(dec)+cos(lat)*cos(dec)*cos(h))/R,
    az:(Math.atan2(sin(h),cos(h)*sin(lat)-Math.tan(dec*R)*cos(lat))/R+540)%360};
}
function createAtlas(){
  const root=$('atlas'), now=new Date(Date.now()+32400000).toISOString();
  let mode=urlParams.get('view')==='sun'?'sun':urlParams.get('view')==='geo'?'geo':'';
  let overlay,request,uiLang='',choice='rocks',date=now.slice(0,10),minute=+now.slice(11,13)*60+Number(now.slice(14,16));
  const api='https://gbank.gsj.jp/seamless/v2/api/1.3/';
  function syncURL(){
    const u=new URL(location.href);
    if(mine)u.searchParams.set('saved','1');else u.searchParams.delete('saved');
    if(mode)u.searchParams.set('view',mode);else u.searchParams.delete('view');
    u.searchParams.delete('work');u.hash='';
    history.replaceState(null,'',u);
  }
  function init(){
    root.innerHTML='<div class="tools"><button id="saved"></button><button id="geo"></button><button id="sun"></button></div><div id="mine-note"></div><div id="options"></div>';
    $('saved').onclick=()=>{mine=!mine;syncURL();render(true)};
    for(const id of ['geo','sun']){
      $(id).disabled=!map;
      $(id).onclick=()=>{mode=mode===id?'':id;uiLang='';syncURL();render(false)};
    }
    document.addEventListener('bookchange',()=>{
      if(mine){render(false);$('saved').focus({preventScroll:true})}
      else update();
    });
    if(!map){mode='';return}
    map.on('click',e=>{
      if(mode)map.panTo(e.latlng,{animate:false});
    });
    map.on('popupopen',()=>document.querySelectorAll('.pop [data-book]').forEach(fieldBook.label));
    map.on('moveend',()=>{
      if(mode==='sun')draw();
      if(mode==='geo')resetLookup();
    });
    map.getContainer().insertAdjacentHTML('beforeend','<div hidden class="geo-target"></div><svg hidden id="sun-compass" viewBox="0 0 300 300" aria-hidden="true"></svg>');
  }
  function update(){
    $('saved').textContent=tr('★ 保存済み','★ Saved')+' '+fieldBook.size();
    $('geo').textContent=tr('地質・地形','Terrain');
    $('sun').textContent=tr('太陽の軌道','Sun path');
    for(const id of ['saved','geo','sun']){
      const on=id==='saved'?mine:mode===id;
      $(id).setAttribute('aria-pressed',on);
    }
    $('mine-note').innerHTML=mine?'<small>'+tr('マイフィールドマップ　','My field map · ')+
      '<a href="#works">'+tr('保存一覧 ↓','all saved items ↓')+'</a><br>'+tr('このブラウザに保存。位置のない資料は一覧に表示します。','Stored on this browser. Unmapped records appear in the list.')+'</small>':'';
    if(uiLang===lang||!map)return;
    uiLang=lang;
    request?.abort();overlay?.remove();overlay=null;
    $('options').replaceChildren();
    $('ham-map').classList.toggle('sun-active',mode==='sun');
    $('sun-compass').style.display=mode==='sun'?'block':'none';
    $('sun-compass').removeAttribute('hidden');
    root.parentNode.querySelector('.geo-target').hidden=mode!=='geo';
    if(mode==='geo')terrain();
    if(mode==='sun')sun();
  }
  function resetLookup(){
    request?.abort();
    if($('geology'))$('geology').textContent='';
    if($('identify'))$('identify').disabled=false;
  }
  async function lookup(){
    resetLookup();
    const ctrl=request=new AbortController(), point=map.getCenter();
    $('identify').disabled=true;
    $('geology').textContent=tr('照会中…','Checking…');
    const timeout=setTimeout(()=>ctrl.abort('timeout'),9000);
    try{
      const response=await fetch(api+'legend.json?point='+point.lat.toFixed(4)+','+point.lng.toFixed(4),{signal:ctrl.signal,credentials:'omit'});
      const data=await response.json();
      if(ctrl.signal.aborted)return;
      const summary=[data['formationAge_'+lang],data['lithology_'+lang]].filter(Boolean).join(' ｜ ');
      $('geology').textContent=summary||tr('該当する地質情報がありません。','No geological data here.');
    }catch{
      if(!ctrl.signal.aborted||ctrl.signal.reason==='timeout')$('geology').textContent=tr('地質情報を取得できません。','Geology unavailable.');
    }finally{
      clearTimeout(timeout);
      if(request===ctrl&&$('identify'))$('identify').disabled=false;
    }
  }
  function terrain(){
    if(choice==='rocks'&&map.getZoom()>14)map.setZoom(14,{animate:false});
    $('options').innerHTML='<div class="panel"><div class="row"><select id="surface" aria-label="'+tr('地図の種類','Map type')+'">'+
      ['rocks','shade','height','photo'].map((v,i)=>'<option value="'+v+'">'+tr(['地質図','陰影起伏図','色別標高図','航空写真'][i],['Geology','Hillshade','Elevation','Aerial imagery'][i])+'</option>').join('')+
      '</select><label for="alpha">'+tr('濃さ','Opacity')+'</label><input id="alpha" type="range" min="10" max="100" value="70" step="5"></div>'+
      '<div id="rock-info"><button id="identify">'+tr('中心の地質を調べる','Identify at centre')+'</button> <output id="geology" aria-live="polite"></output>'+
      '<small>'+tr('地図をタップして中心を移動。照会時に中心座標を産総研へ送ります。縮尺20万分の1の概略です。','Tap to recenter. Lookup sends the centre to GSJ. Regional estimate at 1:200,000.')+'</small></div>'+
      '<small id="tile-info"></small><small id="tile-error" role="status"></small></div>';
    $('surface').value=choice;
    $('surface').onchange=()=>{choice=$('surface').value;load()};
    $('alpha').oninput=()=>overlay.setOpacity(+$('alpha').value/100);
    $('identify').onclick=lookup;
    function load(){
      resetLookup();overlay?.remove();
      const rock=choice==='rocks',id={shade:'hillshademap',height:'relief',photo:'seamlessphoto'}[choice];
      $('rock-info').hidden=!rock;
      $('tile-error').textContent='';
      const credit=rock?'<a href="https://gbank.gsj.jp/seamless/">産総研 20万分の1日本シームレス地質図V2</a>':'<a href="https://maps.gsi.go.jp/development/ichiran.html">国土地理院 地理院タイル</a>';
      $('tile-info').innerHTML=tr('出典（透過表示）　','Source (overlay) · ')+credit;
      const tiles=overlay=L.tileLayer(rock?api+'tiles/{z}/{y}/{x}.png':'https://cyberjapandata.gsi.go.jp/xyz/'+id+'/{z}/{x}/{y}.'+(id==='seamlessphoto'?'jpg':'png'),{
        opacity:+$('alpha').value/100,maxZoom:19,maxNativeZoom:rock?13:choice==='height'?15:16,zIndex:3,attribution:credit,updateWhenIdle:true
      });
      tiles.on('loading',()=>{$('tile-error').textContent=''});
      tiles.on('tileerror',()=>{if(overlay===tiles)$('tile-error').textContent=tr('一部の背景を取得できません。通信環境と対象範囲をご確認ください。','Some tiles unavailable. Check signal and coverage.')});
      tiles.addTo(map);
    }
    load();
  }
  function sun(){
    $('options').innerHTML='<div class="panel"><div class="row"><input type="date" id="sun-day" min="1900-01-01" max="2100-12-31" aria-label="'+tr('日付','Date')+'" value="'+date+'"><button id="sun-now">'+tr('現在','Now')+'</button><output id="clock"></output></div>'+
      '<div class="row"><input id="minute" type="range" min="0" max="1439" value="'+minute+'" aria-label="'+tr('時刻（日本時間）','Time JST')+'"></div>'+
      '<div class="facts" id="facts"></div><small>'+tr('タップで観測点を移動。北が上、円周が地平線、中心が天頂です。日本時間の概算で山や建物は考慮しません。','Tap to centre the viewpoint. North up, rim = horizon, centre = zenith. JST estimates ignore terrain and buildings.')+'</small></div>';
    $('sun-day').onchange=e=>{if(e.target.value&&e.target.validity.valid)date=e.target.value;else e.target.value=date;draw()};
    $('minute').oninput=e=>{minute=+e.target.value;draw()};
    $('sun-now').onclick=()=>{
      const t=new Date(Date.now()+32400000);
      $('sun-day').value=date=t.toISOString().slice(0,10);
      $('minute').value=minute=t.getUTCHours()*60+t.getUTCMinutes();draw();
    };
    draw();
  }
  function draw(){
    if(!$('facts'))return;
    const {lat,lng}=map.getCenter(), at=m=>fieldSun(date,m,lat,lng);
    const time=m=>[Math.floor(m/60),m%60].map(n=>String(n).padStart(2,'0')).join(':');
    const point=(a,r)=>[150+Math.sin(a*Math.PI/180)*r,150-Math.cos(a*Math.PI/180)*r].map(n=>n.toFixed(2));
    const pos=s=>point(s.az,124*(1-Math.max(0,s.alt)/90));
    const az=s=>Math.round(s.az)%360+'°';
    const ray=(s,color,dash='')=>{
      const [x,y]=point(s.az,124);
      return '<path d="M150 150 L'+x+' '+y+'" stroke="'+color+'" stroke-width="2.5" stroke-dasharray="'+dash+'"/>';
    };
    let rise,set,path='',above=at(0).alt>=-.833;
    for(let m=0;m<=1440;m+=10){
      const s=at(m),up=s.alt>=-.833;
      if(up!==above){
        let a=m-10,b=m;
        for(let i=0;i<10;i++){const t=(a+b)/2;if((at(t).alt>=-.833)===up)b=t;else a=t}
        const edge={...at(b),m:Math.round(b)};
        if(up)rise=edge;else set=edge;
        path+=(up?'M':'L')+pos(edge).join(' ');
      }
      if(up)path+=(path?'L':'M')+pos(s).join(' ');
      above=up;
    }
    const s=at(minute), up=s.alt>=-.833,[x,y]=pos(s);
    $('clock').textContent=time(minute)+' JST '+(up?'':tr('夜間','Night'));
    $('minute').setAttribute('aria-valuetext',time(minute));
    const event=e=>e?time(e.m)+' · '+az(e):'—';
    $('facts').innerHTML='<span>'+tr('日の出 ','Rise ')+event(rise)+'</span><span>'+tr('方位 ','Az ')+az(s)+tr('　高度 ',' · Alt ')+s.alt.toFixed(1)+'°</span><span>'+tr('日の入り ','Set ')+event(set)+'</span>';
    $('sun-compass').innerHTML='<circle cx="150" cy="150" r="124" fill="white" fill-opacity=".35" stroke="#394c51"/>'+
      '<text x="150" y="20" text-anchor="middle" font-size="16" font-weight="bold" stroke="white" stroke-width="3" paint-order="stroke">N</text>'+
      (rise?ray(rise,'#aa500c','6 4'):'')+(set?ray(set,'#643c82','6 4'):'')+
      '<path d="'+path+'" fill="none" stroke="#a65e08" stroke-width="3"/>'+
      (up?ray(s,'#1f5f6b')+'<circle cx="'+x+'" cy="'+y+'" r="8" stroke="#6a4805" stroke-width="2" fill="#ffcd54"/>':'')+
      '<circle cx="150" cy="150" r="4" fill="#1f5f6b" stroke="white"/>';
  }
  return {init,update,active:()=>!!mode};
}
