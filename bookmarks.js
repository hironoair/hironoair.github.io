'use strict';
window.fieldBook=(()=>{
  const key='hirono.bookmarks.1';
  const text=(ja,en)=>document.documentElement.lang==='en'?en:ja;
  function read(){
    try{return new Map(JSON.parse(localStorage.getItem(key)||'[]'))}catch{return new Map()}
  }
  let items=read();
  function label(b){
    const on=items.has(b.dataset.book);
    b.textContent=on?text('★ 保存済み','★ Saved'):text('☆ 保存','☆ Save');
    b.setAttribute('aria-pressed',on);
    b.title=on?text('保存を解除','Remove bookmark'):text('マイフィールドマップに保存','Save to My field map');
  }
  function button(id,record){
    const b=document.createElement('button');
    b.type='button'; b.className='bookmark'; b.dataset.book=id;
    if(record)b.dataset.record=JSON.stringify(record);
    label(b);return b;
  }
  function refresh(){
    document.querySelectorAll('[data-book]').forEach(label);
    document.dispatchEvent(new Event('bookchange'));
  }
  document.addEventListener('click',e=>{
    const b=e.target.closest('[data-book]');
    if(!b)return;
    const next=read(), id=b.dataset.book;
    if(next.has(id))next.delete(id);
    else next.set(id,JSON.parse(b.dataset.record||'null'));
    try{localStorage.setItem(key,JSON.stringify([...next]))}
    catch{b.textContent=text('端末に保存できません','Storage unavailable');return}
    items=next;refresh();
  },true);
  function sync(){items=read();refresh()}
  window.addEventListener('storage',sync);
  window.addEventListener('pageshow',sync);
  return {button,label,has:id=>items.has(id),entries:()=>[...items],size:()=>items.size};
})();
