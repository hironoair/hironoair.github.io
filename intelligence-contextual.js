'use strict';
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.HironoContextual=api})(typeof globalThis==='object'?globalThis:this,()=>{
const norm=s=>String(s||'').normalize('NFKC').toLowerCase().replace(/[\s・]/g,'');
const hearsay=/らしい|らしんだ|だそう|と(?:聞いた|聞きました|言われて|いう噂)|という話|という伝聞|という説|噂|うわさ|i heard|apparently|rumou?r|people say|is it true that/i;
const supernatural=/幽霊|落ち武者|心霊|怪談|お化け|呪い|祟り|ghost|haunted|curse/i;
const sensitive=/犯罪|犯人|不倫|横領|逮捕|暴力|容疑|病気|個人情報|住所を|電話番号を|犯した|死にたい|自殺|殺した|crime|criminal|arrest|affair|fraud|suicid|kill|medical/i;
function answer(raw,lang,sites=[]){const q=String(raw||'').trim();if(!q||q.length>600)return null;const ja=lang==='ja',tr=(j,e)=>ja?j:e;
if(/雨男|雨女|rainmaker|rain man/i.test(q)&&hearsay.test(q)&&!sensitive.test(q))return {text:tr('雨男・雨女というのは、行事の天気にまつわる冗談めいた呼び方ですね。誰かが実際に雨を降らせるという根拠はありません。運営の誰を指すのかも確認できません。行事の日の天気なら気象ページで確認できます。','“Rainmaker” sounds like a playful nickname about event weather. There is no evidence that someone causes rain, and I cannot identify whom you mean. You can check event-day forecasts on the weather page.'),links:[{title:tr('広野の気象','Hirono weather'),url:'weather.html'}],items:[]};
if(!hearsay.test(q)&&!supernatural.test(q))return null;
if(sensitive.test(q))return {text:tr('その話について、確認できる資料がありません。個人に関する未確認情報は事実として扱えません。','I cannot verify that account. Unverified claims about individuals should not be treated as facts.'),items:[],links:[]};
const z=norm(q);const rows=sites.filter(s=>{const aliases=[s.name,s.en,...(s.id==='H018'?['二ツ沼総合公園','二ツ沼','Futatsunuma Park','Futatsunuma']:[])];return aliases.some(a=>norm(a).length>=3&&z.includes(norm(a)))}).slice(0,2);
const items=rows.filter(s=>/^https:\/\/www\.town\.hirono\.fukushima\.jp\//.test(s.source||'')).map((s,i)=>({n:i+1,unitId:s.id+'#'+lang,doc:s.id,title:tr(s.name,s.en),text:tr(s.description,s.descriptionEn),label:tr('関連する史跡記録（噂の裏付けではない）','Related heritage record, not evidence for the rumor'),url:s.source}));
let intro=supernatural.test(q)?tr('その怪談が地域で記録された伝承なのかは、現在の資料から確認できません。幽霊の存在を示す根拠もありません。','I cannot confirm whether that ghost story is a documented local tradition. There is no evidence here that a ghost exists.'):tr('その話が事実かどうかは、現在の資料から確認できません。','I cannot verify whether that account is true from the available sources.');
if(/暮市|暮れ市|kureichi|kure market/i.test(q)&&/音|騒音|sound|noise|bang/i.test(q))intro=tr('暮市でどんな音がするという話でしょうか。今の資料からは音の正体を確認できません。祭事や催しに伴う音かどうかも断定できません。','What kind of sound do people describe at Kureichi? The current sources do not identify it, and I cannot establish whether it comes from a festival or event.');
const context=items.length?'\n'+tr('関連して確認できること：','Related documented information:')+'\n'+items.map(x=>x.title+'：'+x.text+' ['+x.n+']').join('\n'):'';
return {text:intro+context+'\n'+tr('どなたから、あるいはどの資料で聞いた話でしょうか？','Where did you hear that story, or which source mentioned it?'),items,links:rows.map(s=>({title:tr(s.name,s.en),url:'heritage.html#'+s.id}))}
}
return {answer};
});