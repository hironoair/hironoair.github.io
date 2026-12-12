'use strict';
(() => {
  const get = id => document.getElementById(id);
  const works = HIRONO_DATA.works.filter(w => ['public','approximate','archive_only'].includes(w.map_visibility)
    && (HIRONO_CONFIG.preview || w.publication_verified === 'yes'));
  // Reference landmarks, never inferred studio coordinates or visitor tracks.
  const views = [
    ['H017','高倉山','Mount Takakura',['W-0003','W-0012'],
      '山頂から見た丘を、歩きながら描いたスケッチから絵画へ。児童館では、子どもたちが同じ山の写真にクレヨンで色を重ねました。',
      'Walking sketches became a painting of the hill seen from the summit. Children drew in crayon on photographs of the same mountain.'],
    ['H014','浅見川の河口','Asami River mouth',['W-0013'],
      '河口を描いた画面に、広野を訪れた人たちがそれぞれの風景を描き加えました。',
      'Visitors added their own landscapes to a painting of the river mouth.'],
    [null,'海の日の出','Sunrise over the sea',['W-0004'],
      'ふたば未来学園美術部の生徒と、広野の海から昇る太陽を描きました。',
      'Art club students and the artist painted the sun rising over the sea.'],
    [null,'町を歩く','Walking through town',['W-0014'],
      '広野を歩いて生まれた詩は、朗読と箏、ピアノが響く作品になりました。',
      'A poem written on walks in Hirono became a performance for voice, koto and piano.']
  ];
  const artist=get('artist'), year=get('fy'), params=new URLSearchParams(location.search);
  let lang=/^ja/i.test(navigator.language)?'ja':'en', map, pins;
  try {lang=localStorage.getItem('hirono-lang')==='ja'?'ja':localStorage.getItem('hirono-lang')==='en'?'en':lang} catch {}
  const tr=(ja,en)=>lang==='ja'?ja:en;
  const local=(w,k)=>w[k+'_'+lang]||w[k+'_ja']||w[k+'_en']||'';
  const title=w=>local(w,'title')||tr('題名未確認','Title unconfirmed');
  function add(parent,tag,text,cls) {
    const el=document.createElement(tag);
    el.textContent=text;
    if(cls) el.className=cls;
    parent.append(el);
    return el;
  }
  function options(select,values,all,selected){
    select.replaceChildren(new Option(all,''));
    for(const [id,name] of values) select.add(new Option(name,id));
    if(values.has(selected)) select.value=selected;
  }
  function render(){
    document.documentElement.lang=lang;
    document.querySelectorAll('[data-ja]').forEach(a=>a.textContent=a.dataset[lang]);
    document.title=tr('作家が見た広野','Artists’ Landscapes')+' | 広野AIR';
    get('lang').textContent=tr('EN','日本語');
    const artists=new Map(works.map(w=>[w.artist_ids,local(w,'artist_name')]));
    const years=new Map(works.map(w=>w.residency_fy).filter(Boolean).sort().reverse().map(y=>[y,y+tr('年度','')]));
    options(artist,artists,tr('すべての作家','All artists'),params.get('artist'));
    options(year,years,tr('すべての年度','All years'),params.get('year'));
    const rows=works.filter(w=>(!artist.value||artist.value===w.artist_ids)&&(!year.value||year.value===w.residency_fy));
    const story=get('story'), records=get('records'), points=[];
    story.replaceChildren(); records.replaceChildren();
    const landmarks=new Map();
    function point(place,name,color) {
      if(!place||!place.lat||!place.lng||!window.L)return;
      if(place.id && landmarks.has(place.id))return landmarks.get(place.id);
      const pos=[+place.lat,+place.lng];
      if(!pos.every(Number.isFinite))return;
      const pin=L.circleMarker(pos,{radius:9,weight:3,color:'#fff',fillColor:color,fillOpacity:1});
      const label=document.createElement('span');
      label.textContent=name;
      pin.bindTooltip(label,{permanent:true,direction:place.facility_id==='F-002'?'bottom':'top',offset:[0,place.facility_id==='F-002'?9:-9]});
      points.push({pin,pos});
      if(place.id)landmarks.set(place.id,pin);
      return pin;
    }
    const entries=views.map(([id,ja,en,ids,j,e])=>{
      const related=rows.filter(w=>ids.includes(w.work_id)&&w.content_source_verified==='yes');
      if(!related.length)return;
      const site=HIRONO_HERITAGE.sites.find(x=>x.id===id);
      const pin=point(site,tr(ja,en),'#a35130');
      return {pin,site,related,name:tr(ja,en),description:tr(j,e)};
    }).filter(Boolean);
    if(rows.length){
      const jump=add(story,'div','','archive-jump');
      add(jump,'a',tr('作品の記録へ','View records')+'　'+rows.length+tr('件 ↓',' ↓')).href='#records';
      if(!artist.value&&rows.some(w=>w.residency_theme_ja)) add(jump,'a',tr('年度テーマを辿る ↓','Annual themes ↓')).href='#themes';
    }
    if(entries.length){
      add(story,'h2',tr('Roy Taro　山から海へ','Roy Taro · From mountain to sea'));
      const grid=add(story,'div','','stories');
      for(const {pin,site,related,name,description} of entries){
        const card=add(grid,'article','');
        add(card,'h3',name);
        add(card,'p',description);if(site)card.append(fieldBook.button(site.id));
        for(const w of related) add(card,'a','《'+title(w)+'》').href='#'+w.work_id;
        if(pin){
          const b=add(card,'button',tr('地図で見る','Show on map'),'chip');
          b.onclick=()=>{map.setView(pin.getLatLng(),15);get('scene').scrollIntoView({block:'center'})};
          pin.on('click',()=>card.scrollIntoView({block:'center'}));
          add(card,'small',tr('目印　','Landmark · ')+tr(site.name,site.en));
        }
      }
    }
    const themes=add(story,'section','');
    themes.id='themes';
    for(const fy of years.keys()){
      const group=rows.filter(w=>w.residency_fy===fy && w.residency_theme_ja);
      if(!group.length)continue;
      if(!themes.childElementCount)add(themes,'h2',tr('滞在制作の年度テーマ','Residency themes'));
      const line=add(themes,'article','');
      add(line,'h3',fy+tr('年度　',' · ')+local(group[0],'residency_theme'));
      const site=HIRONO_HERITAGE.sites.find(x=>x.id===({'日の出の松':'H014','高倉山':'H017'})[group[0].residency_theme_ja]);
      if(site){
        const name=tr(site.name,site.en);
        const pin=point(site,local(group[0],'residency_theme'),'#a35130');
        add(line,'small',tr('テーマにゆかりのある場所　','Related landmark · ')+name);
        if(pin){
          const show=add(line,'button',tr('地図で見る','Show on map'),'chip');
          show.onclick=()=>{map.setView(pin.getLatLng(),15);get('scene').scrollIntoView({block:'center'})};
        }
      }else if(group[0].location_name_ja)add(line,'small',local(group[0],'location_name'));
      const names=add(line,'div','');
      for(const w of group)add(names,'a',local(w,'artist_name')+'《'+title(w)+'》').href='#'+w.work_id;
    }
    const groups=new Map();
    for(const w of rows){
      if(w.map_visibility==='archive_only'||!w.facility_id)continue;
      const f=HIRONO_DATA.facilities.find(x=>x.facility_id===w.facility_id);
      if(f)groups.set(w.facility_id,f);
    }
    for(const f of groups.values()){
      const pin=point(f,local(f,'name'),'#1f5f6b');
      const first=rows.find(w=>w.facility_id===f.facility_id);
      if(pin)pin.on('click',()=>get(first.work_id).scrollIntoView({block:'center'}));
    }
    get('frame').hidden=!points.length;
    get('legend').textContent=points.length?tr('茶色は作品にゆかりのある風景、青緑は展示記録のある施設です。位置は目安です。制作地点や現在の公開状況は示していません。','Rust marks landscapes, teal marks recorded venues. Approximate landmarks only. Display today is unconfirmed.'):tr('この条件で地図に示せる地点はありません。','No mapped places for this selection.');
    if(points.length){
      if(!map){map=L.map('scene',{scrollWheelZoom:false});window.hironoBase(map);pins=L.layerGroup().addTo(map)}
      pins.clearLayers();
      map.invalidateSize();
      points.forEach(p=>pins.addLayer(p.pin));
      map.fitBounds(points.map(p=>p.pos),{padding:[85,52],maxZoom:16,animate:false});
    }
    add(records,'h2',tr('作品の記録　','Works · ')+rows.length+tr('件',''));
    if(!rows.length)add(records,'p',tr('該当する記録がありません。作家か年度を変更してください。','No records. Change the artist or year.'));
    for(const w of rows){
      const r=add(records,'article','');r.id=w.work_id;
      const line=[w.residency_fy?w.residency_fy+tr('年度',''):tr('年度未確認','Year unknown'),local(w,'artist_name')];
      if(w.residency_theme_ja)line.push(tr('年度テーマ「','Year theme “')+local(w,'residency_theme')+tr('」','”'));
      add(r,'small',line.join('　·　'));
      add(r,'h3',title(w));r.append(fieldBook.button(w.work_id));
      if(w.content_source_verified==='yes'){
        add(r,'p',local(w,'description'));
        const url=local(w,'detail_url');
        if(/^https:\/\//.test(url))add(r,'a',tr('作家の制作記録 ↗','Artist’s documentation ↗')).href=url;
      }
      if(w.map_visibility==='archive_only'&&w.location_name_ja)add(r,'small',local(w,'location_name'));
      if(w.map_visibility==='archive_only')add(r,'p',local(w,'archive_note')||tr('記録のみ・現在の展示場所は未確認','Archive only · current venue unconfirmed'));
      else add(r,'a',local(w,'location_name')+tr('（概略位置） →',' (approximate) →')).href='./?work='+encodeURIComponent(w.work_id);
    }
  }
  artist.onchange=year.onchange=()=>{
    params.set('artist',artist.value);params.set('year',year.value);
    history.replaceState(null,'','?'+params);render();
  };
  get('lang').onclick=()=>{lang=tr('en','ja');try{localStorage.setItem('hirono-lang',lang)}catch{}render()};
  render();
})();
