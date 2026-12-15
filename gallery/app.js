/* Offline, URL-only navigation. No network requests, no save access, no patch execution. */
(function(){
'use strict';
const data=window.SGW_CATALOG;
if(!data)return;
const searchEngine=(window.SGWSearch&&window.SGW_SEARCH_INDEX)?window.SGWSearch.createEngine(window.SGW_SEARCH_INDEX):null;
const by=id=>document.getElementById(id);
const A=x=>Array.isArray(x)?x:[];
const text=x=>x==null?'':typeof x==='object'?JSON.stringify(x):String(x);
const uniq=items=>Array.from(new Set(items.filter(Boolean)));
const pid=r=>r.mod+':'+r.id;
const ref=(k,m)=>k.includes(':')?k:m+':'+k;
const arrMap=(rows,fn)=>new Map(rows.map(x=>[fn(x),x]));
const mods=arrMap(data.mods,m=>m.id),people=arrMap(data.characters,pid),entries=arrMap(data.events,pid);
const kindNames={base:'本体',core:'大型拓展',story:'剧情与玩法',npc:'独立角色'};
const eventKinds={event:'剧情',guide:'攻略',mail:'来信',order:'订单',marker:'进度与改动',unlock:'解锁',route:'路线'};
const status={catalog:'资料索引',unresolved:'待核实',source:'资料已核对',installed:'已安装记录',loaded:'载入记录',verified:'已有核验记录'};
const operations={set:'写入',delete:'删除',load:'载入整表',text:'修改文字',fields:'修改字段',unknown:'方式未定'};
const cols={people:'角色',stories:'剧情',compare:'多来源',mods:'模组'};
const short=id=>({vanilla:'本体',sve:'SVE',rsv:'里村',es:'东斯卡普',sunberry:'阳莓村'})[id]||mods.get(id)?.name||id;
const glyph=Object.fromEntries(('Abigail:gem Alex:ball Elliott:quill Emily:cloth Haley:sun Harvey:cross Leah:palette Maru:gear Penny:book Sam:note Sebastian:moon Shane:chick Caroline:tea Clint:hammer Demetrius:flask Dwarf:gem Evelyn:flower George:fall Gus:pan Jas:spring Jodi:basket Kent:mail Krobus:candle Leo:summer Lewis:crown Linus:tent Marnie:chick Pam:bus Pierre:bag Robin:house Sandy:pot Vincent:bubble Willy:fish Wizard:hat Bear:fruit Birdie:shell Bouncer:ticket Gil:star Governor:crown Grandpa:candle Gunther:book Henchman:map Marlon:hammer MisterQi:key Morris:shop OldMariner:boat Welwick:moon ProfessorSnail:lens IslandTrader:shell DesertTrader:pot TravelingCart:bus Sophia:fruit Claire:ticket Olivia:pan Victor:gear Lance:star Scarlett:flower Andy:fruit Susan:house Apples:fruit Peaches:fruit Martin:shop Morgan:hat Alesia:hammer Isaac:hammer Camilla:hat HighlandsDwarf:gem SVE-Adventure:map SVE-Valley:house SVE-Aurora:fruit SVE-Orders:mail').split(' ').map(x=>x.split(':')));
const motifs=['spring','summer','fall','winter','house','star','gem','palette','cloth','sun','book','moon','note','chick','tea','flower','basket','fish','tent','shell','candle','map','mushroom','boat'];
const PAGE=24,routeFields=['person','event','group','mod'];
const canonical=c=>c.baseId && people.has(ref(c.baseId,'vanilla'))?ref(c.baseId,'vanilla'):pid(c);
const norm=s=>s.toLowerCase().normalize('NFKC');
const assets=s=>s.trim().replaceAll('\\','/').replace(/\/+/g,'/').replace(/^\/|\/$/g,'').toLowerCase();
const groupKey=v=>assets(v.asset)+'|'+v.rawId;
const normalizedKey=k=>k.split('/').map(v=>v.trim().replace(/\s+/g,' ')).join('/');
const listOf=(items,sep=' · ')=>uniq(items).join(sep);
const hearts=['零','一','二','三','四','五','六','七','八','九','十','十一','十二','十三','十四'];
function idx(...a){return norm(a.flat(Infinity).map(text).join(' ')).replace(/([零一二三四五六七八九十]+)心/g,(s,n)=>hearts.includes(n)?hearts.indexOf(n)+'心':s).replace(/(\d+)\s*(?:颗)?(?:心|♥)/g,'$1心');}
function match(h,q){
  return !q||q.split(/\s+/).every(t=>/^\d+心$/.test(t)?new RegExp('(?:^|[^0-9])'+t).test(h):h.includes(t));
}
const modIndex=new Map(data.mods.map(m=>[m.id,idx(m.id,m.name,m.title,short(m.id),m.aliases,m.uniqueIds,m.nexus,kindNames[m.kind])]));
const personIndex=new Map(data.characters.map(c=>[pid(c),idx(c.id,c.name,c.english,c.aliases,c.home,c.birthday,c.section)]));
const eventIndex=new Map(),eventByRaw=new Map(),heartIndex=new Map();
const mediaIndex=new Map();
for(const m of A(data.media)){
  const k=m.mod+':'+m.eventId;
  if(!mediaIndex.has(k))mediaIndex.set(k,[]);
  mediaIndex.get(k).push(m);
}
const mediaRows=e=>mediaIndex.get(pid(e))||[];
const activePhotos=(e,stepId='')=>mediaRows(e).filter(m=>m.type==='image'&&exactProfile(m.profile)&&(!stepId||m.stepId===stepId));
for(const e of data.events){
  // A reference to an earlier heart choice is not this scene's heart threshold.
  const titleHearts=idx(e.title).match(/\d+心/g);
  const fallbackHearts=idx(e.variants.map(v=>A(v.facts).filter(t=>/好感|心数/.test(t)))).match(/\d+心/g);
  heartIndex.set(pid(e),titleHearts||fallbackHearts||idx(e.when).match(/\d+心/g)||[]);
  eventIndex.set(pid(e),idx(e.id,e.title,e.aliases,e.when,e.action,e.tags,eventKinds[e.kind],modIndex.get(e.mod),A(e.people).map(k=>personIndex.get(ref(k,e.mod))),
    e.variants.map(v=>[v.place,v.asset,v.rawId,v.facts])));
  for(const v of e.variants){
    const k=e.mod+':'+v.rawId;
    if(!eventByRaw.has(k))eventByRaw.set(k,new Set());
    eventByRaw.get(k).add(pid(e));
  }
}
function node(tag,cls,...kids){
  const o=document.createElement(tag);
  if(cls)o.className=cls;
  for(const n of kids.flat(Infinity))if(n!=null&&n!==false&&n!==0&&n!=='')o.append(n instanceof Node?n:text(n));
  return o;
}
const div=(c,...k)=>node('div',c,...k),span=(c,...k)=>node('span',c,...k),p=(s,cls='')=>s&&node('p',cls,s);
const fold=(label,...content)=>node('details','fold',node('summary','',label),...content);
const label=(t,v)=>v&&p(t+'：'+text(v));
const add=(root,...nodes)=>nodes.flat().filter(Boolean).forEach(n=>root.append(n));
function button(label,fn,cls='',attrs={}){
  const b=node('button',cls,label);b.type='button';b.addEventListener('click',fn);
  for(const [k,v] of Object.entries(attrs))b.setAttribute(k,v);
  return b;
}
function icon(id){
  const ns='http://www.w3.org/2000/svg',o=document.createElementNS(ns,'svg'),u=document.createElementNS(ns,'use');
  o.setAttribute('class','pixel');o.setAttribute('viewBox','0 0 16 16');o.setAttribute('aria-hidden','true');
  u.setAttribute('href','#i-'+id);o.append(u);return o;
}
function visual(bucket,r,stepId=''){
  const photo=bucket==='covers'&&activePhotos(r,stepId)[0];
  const item=photo?{kind:'scene',src:photo.src,credit:photo.caption,alt:photo.alt}:data.visuals?.[bucket]?.[pid(r)];
  if(!item)return null;
  const img=node('img','art-'+item.kind);
  img.alt=item.alt;img.title=item.credit;img.loading='lazy';img.decoding='async';img.src=item.src;
  return img;
}
function savePortalReturn(roleKey){
  try{
    sessionStorage.setItem('sgw-portal-return',JSON.stringify({
      mods:data.mods.map(m=>m.id).filter(k=>state.s.has(k)).join(','),
      hash:location.hash||('#mods='+data.mods.map(m=>m.id).filter(k=>state.s.has(k)).join(',')),
      role:roleKey||''
    }));
  }catch(_){}
}
function albumHref(c,entry,stepId=''){
  const u=new URLSearchParams({mods:data.mods.map(m=>m.id).filter(k=>state.s.has(k)).join(',')});
  if(entry)u.set('at',pid(entry));
  if(entry&&stepId)u.set('step',stepId);
  if(!entry&&c?.album){
    if(state.from)u.set('pf',state.from);
    if(state.q)u.set('pq',state.q);
    if(state.page>1)u.set('pp',String(state.page));
  }
  return (c?.album||'albums/index.html')+'#'+u;
}
function albumLink(c,label,entry){
  if(!c?.album)return null;
  const a=node('a','open-album',label||'打开相册');
  a.href=albumHref(c,entry);a.setAttribute('aria-label',a.textContent+' · '+c.name+' · '+short(c.mod));
  return a;
}
function historyLink(e){
  const no=data.historyLinks?.[pid(e)];
  if(!Number.isSafeInteger(no)||no<1)return null;
  const a=node('a','history-ref','参考历史实拍（含剧透 · 组合未核实） ›');
  a.href='media-index.html#photo-'+no;
  return a;
}
function eventCover(e,stepId=''){
  const img=visual('covers',e,stepId);
  if(!img)return null;
  const a=node('a','',img);a.href=img.src;a.target='_blank';a.rel='noopener';
  a.setAttribute('aria-label','查看完整封面：'+img.alt);
  if(img.classList.contains('art-scene')){
    const frames=activePhotos(e,stepId);
    const caption=node('strong','',img.title);
    caption.setAttribute('aria-live','polite');
    const labels=frames.map((row,n)=>{
      const v=e.variants.find(v=>v.id===row.variantId);
      const step=A(e.steps).find(s=>s.id===row.stepId);
      const time=A(v?.facts).find(t=>/^时间 +[0-9]/.test(t))?.replace(/^时间 +/,'');
      return listOf([step?.label,time||v?.label])||('第 '+(n+1)+' 张');
    });
    const choose=n=>{
      const row=frames[n];
      img.alt=row.alt;img.title=caption.textContent=row.caption;
      img.src=a.href=row.src;a.setAttribute('aria-label','查看原图：'+row.alt);
      tabs.forEach((b,i)=>b.setAttribute('aria-pressed',String(i===n)));
    };
    const tabs=frames.map((row,n)=>button(labels.filter(x=>x===labels[n]).length>1?labels[n]+' · '+(n+1):labels[n],
      ()=>choose(n),'pill scene-tab',{'aria-pressed':String(n===0),title:row.caption}));
    const picker=frames.length>1?div('toolbar scene-tabs',tabs):null;
    const requested=new URLSearchParams(location.hash.slice(1)).get('frame');
    const match=requested?frames.findIndex(t=>t.src.split('/').pop()===requested):-1;
    if(match>0)choose(match);
    if(picker){picker.setAttribute('role','group');picker.setAttribute('aria-label','切换场景照片')}
    return div('event-cover scene-cover',picker,a,div('',caption,p('点击图片查看原图','fine')));
  }
  return div('event-cover',a,div('',node('strong','','资料插画 · 非实拍'),p(img.title,'fine')));
}
function crest(c){
  let n=0;for(const a of c.id)n=(n*31+a.charCodeAt(0))>>>0;
  const name=Object.hasOwn(glyph,c.id)?glyph[c.id]:motifs[n%motifs.length];
  return span('crest c'+(n%8),visual('portraits',c)||icon(name));
}
function link(href,label='资料出处',cls=''){
  if(!href||typeof href!=='string')return null;
  const local=/^(?:vanilla|sve)\/(?:characters|events)\/[\w-]+\/index\.html$/.test(href);
  if(!local&&!/^https:\/\/[^\s<>\\"]+$/i.test(href))return null;
  const a=node('a',cls,label+(local?' →':' ↗'));a.href=href;
  if(!local){a.target='_blank';a.rel='noopener noreferrer'}
  return a;
}
const labelList=a=>A(a).length?node('ul','',a.map(k=>node('li','',text(k)))):null;
function addPack(set,id){
  if(!mods.has(id)||set.has(id))return;
  set.add(id);for(const k of A(mods.get(id).requires))addPack(set,k);
}
function without(set,id){
  set.delete(id);
  let loop=true;
  while(loop){
    loop=false;
    for(const k of set)if(A(mods.get(k).requires).some(m=>!set.has(m))){set.delete(k);loop=true}
  }
}
function conflict(a,b){
  return a!==b&&(mods.get(a)?.supersededBy===b||A(mods.get(a)?.conflicts).includes(b)||mods.get(b)?.supersededBy===a||A(mods.get(b)?.conflicts).includes(a));
}
function select(ids){
  const s=new Set(['vanilla']);
  for(const k of ids)addPack(s,k);
  for(const k of s)if(s.has(mods.get(k).supersededBy))without(s,k);
  for(const a of s)for(const b of s)if(s.has(a)&&conflict(a,b))without(s,b);
  return s;
}
const all=select(data.mods.filter(m=>!m.supersededBy&&!m.optInOnly).map(m=>m.id));
const installed=select(data.mods.filter(m=>m.installedVersion&&!m.supersededBy&&!m.optInOnly&&m.status==='installed').map(m=>m.id));
const installedReady=installed.size>1&&Array.from(installed).every(k=>k==='vanilla'||mods.get(k).installedVersion);
const presets=[['本体','鹈鹕镇',select([])],['本体＋SVE','星露谷扩展',select(['sve'])],['本体＋里村','里奇赛德村',select(['rsv'])],['本体＋全部','资料合集，非安装清单',all]];
const same=(a,b)=>a.size===b.size&&Array.from(a).every(i=>b.has(i));
const small=matchMedia('(max-width:880px)');
by('packs').open=!small.matches;
small.addEventListener('change',ev=>by('packs').open=!ev.matches);
let state,view,message='';
function getState(){
  const u=new URLSearchParams(location.hash.slice(1));
  const wanted=u.has('mods')?u.get('mods').split(','):Array.from(all);
  const s=select(wanted);
  const tab=Object.hasOwn(cols,u.get('t'))?u.get('t'):'people';
  const from=u.get('from')||'';
  const chosen=routeFields.find(x=>u.has(x));
  return {s,tab,from:s.has(from)||from==='@npc'||from==='@story'||from==='@core'?from:'',q:(u.get('q')||'').slice(0,180),page:Math.max(1,parseInt(u.get('p'),10)||1),which:chosen||'',key:chosen?u.get(chosen):'',step:chosen==='event'?(u.get('step')||''):''};
}
function apply(patch,options={}){
  const next={...state,...patch};
  if(next.which!=='event')next.step='';
  const u=new URLSearchParams();
  u.set('mods',data.mods.map(m=>m.id).filter(k=>next.s.has(k)).join(','));
  u.set('t',next.tab);
  if(next.q)u.set('q',next.q);
  if(next.from)u.set('from',next.from);
  if(next.page>1)u.set('p',next.page);
  if(next.which)u.set(next.which,next.key);
  if(next.which==='event'&&next.step)u.set('step',next.step);
  const target='#'+u.toString();
  if(target!==location.hash){
    const prev=next.which&&state.which&&!options.replace?state.which:'';
    try{history[options.replace?'replaceState':'pushState']({galleryFrom:prev},'',target)}
    catch(_){location.hash=target;return}
  }
  render(options);
}
const show=(which,key,step='')=>apply({which,key,step:which==='event'?step:''},{focus:true});
const back=()=>history.state?.galleryFrom?history.back():apply({which:'',key:'',step:''},{focus:true});
const listPage=(tab,from=state.from)=>apply({tab,from,which:'',page:1,key:'',step:''},{focus:true});
function switchPacks(s,note=''){
  message=note;
  const added=Array.from(s).filter(id=>id!=='vanilla');
  let tab=state.tab;
  if(added.length===1&&!data.events.some(e=>e.mod===added[0])&&!data.characters.some(e=>e.mod===added[0]))tab='mods';
  if(s.size===1&&tab==='compare')tab='people';
  apply({s,which:'',key:'',page:1,from:'',tab,q:''},{packs:true});
}
function toggle(id,checked){
  const next=new Set(state.s);let note='';
  if(checked){
    const incoming=select([id]);
    const old=Array.from(next).filter(k=>Array.from(incoming).some(a=>conflict(a,k)));
    if(old.length){
      if(old.every(k=>incoming.has(mods.get(k).supersededBy))){
        old.forEach(k=>without(next,k));
        note='已选择当前宿主，移除了被替代的旧包：'+old.map(short).join('、')+'。';
      }else{
        message='无法同时选择 '+short(id)+' 和 '+old.map(short).join('、')+'。如需对照旧包，请先取消当前宿主。';
        const input=by('pick-'+id);if(input)input.checked=false;
        by('notice').textContent=message;by('notice').hidden=false;by('pickernote').textContent=message;by('pickernote').hidden=false;by('announce').textContent=message;
        return;
      }
    }
    if(mods.get(id).optInOnly)note+='手动加入 alpha 资料，不会更改游戏。';
    for(const k of incoming)next.add(k);
    const added=Array.from(incoming).filter(k=>k!==id&&!state.s.has(k));
    if(added.length)note+='已一并加入：'+added.map(short).join('、')+'。';
  }else{
    without(next,id);
    const dropped=Array.from(state.s).filter(k=>!next.has(k)&&k!==id);
    if(dropped.length)note='已一并移除依赖它的模组：'+dropped.map(short).join('、')+'。';
  }
  switchPacks(next,note);
  const input=by('pick-'+id);if(input&&by('packs').open)input.focus({preventScroll:true});
}
function renderPicker(){
  const list=by('checklist'),scroll=list.scrollTop,query=idx(by('findmod').value.trim());
  list.replaceChildren();
  for(const [k,kind] of Object.entries(kindNames)){
    const matching=data.mods.filter(m=>m.kind===k&&match(modIndex.get(m.id),query));
    if(!matching.length)continue;
    list.append(node('h3','',kind,span('',matching.filter(m=>state.s.has(m.id)).length+' / '+matching.length)));
    for(const m of matching){
      const input=node('input');input.type='checkbox';input.checked=state.s.has(m.id);input.disabled=m.id==='vanilla';input.id='pick-'+m.id;
      input.addEventListener('change',()=>toggle(m.id,input.checked));
      const attach=m.optInOnly?'alpha 测试版 · 须手动选择':m.supersededBy?'旧包 · 已并入'+short(m.supersededBy):A(m.requires).length?'需要 '+m.requires.map(short).join('、'):m.kind==='npc'?'独立角色包':'';
      const note=m.status==='unresolved'?'资料待核实':!data.events.some(e=>e.mod===m.id)?'暂无剧情条目':'';
      const meta=listOf([attach,note]);
      const label=node('label',input.checked?'sel':'',input,span('',m.name,meta&&node('small','',meta)));
      add(list,div('modrow',label,button(icon('book'),()=>{by('packs').open=!small.matches;show('mod',m.id)},'',{'aria-label':m.name+' · 查看资料',title:'查看资料'})));
    }
  }
  if(!list.childElementCount)list.append(p('没有匹配的模组。','fine'));
  list.scrollTop=scroll;
}
function pair(a,b){
  const ak=a.fullKey||'',bk=b.fullKey||'',x=normalizedKey(ak||a.normalizedKey||''),y=normalizedKey(bk||b.normalizedKey||'');
  const ops=new Set([a.op,b.op]);
  if(ops.has('load'))return '整表载入，需核对补丁顺序';
  if(a.dynamic||b.dynamic||/[{][{]|[}][}]/.test(x+y+a.asset+b.asset))return '动态条件，需解析配置';
  if(!x||!y)return '仅地点与编号一致';
  if(x!==y)return '触发条件不同，可能并存';
  if(!ak||!bk||ak!==bk)return '条件相近，未证实原始键相同';
  if(ops.has('delete'))return '完整键相同，有删除操作';
  if(ops.has('fields')||ops.has('text'))return '完整键相同，有局部修改';
  if(a.op==='set'&&b.op==='set')return '完整键相同，可能覆盖';
  return '完整键相同，操作待核';
}
function derive(){
  const included=m=>state.s.has(m);
  const projects=data.mods.filter(m=>included(m.id));
  const evs=data.events.filter(e=>included(e.mod)&&A(e.requires).every(included));
  const active=new Set(evs.map(pid)),profiles=new Map(),groups=new Map();
  const stats=new Map(projects.map(m=>[m.id,{ent:0,keys:0,npcs:0,routes:0,sum:0}]));
  for(const c of data.characters)if(included(c.mod)){
    const id=canonical(c);
    if(!profiles.has(id))profiles.set(id,{id,c,profiles:[],packs:new Set(),evs:[]});
    const r=profiles.get(id);r.profiles.push(c);r.packs.add(c.mod);
    c.isRoute?stats.get(c.mod).routes++:stats.get(c.mod).npcs++;
  }
  let placements=0;
  for(const e of evs){
    const stat=stats.get(e.mod);
    stat.ent++;stat.keys+=e.variants.length;placements+=e.variants.length;
    if(e.summary)stat.sum++;
    const seen=new Set();
    for(const key of A(e.people)){
      const target=people.get(ref(key,e.mod));
      if(!target)continue;
      const r=profiles.get(canonical(target));
      if(!r||seen.has(r.id))continue;
      r.evs.push(e);r.packs.add(e.mod);seen.add(r.id);
    }
    for(const v of e.variants){
      const id=groupKey(v);
      if(!groups.has(id))groups.set(id,{id,asset:v.asset,rawId:v.rawId,rows:[],packs:new Set()});
      const g=groups.get(id);g.packs.add(e.mod);g.rows.push({v,e});
    }
  }
  for(const [k,g] of groups){
    if(g.packs.size<2){groups.delete(k);continue}
    g.labels=new Set();
    for(let i=0;i<g.rows.length;i++)for(let j=i+1;j<g.rows.length;j++)if(g.rows[i].e.mod!==g.rows[j].e.mod)g.labels.add(pair(g.rows[i].v,g.rows[j].v));
    g.titles=listOf(g.rows.map(r=>r.e.title),' ／ ');
    g.search=g.rows.map(r=>eventIndex.get(pid(r.e))).join(' ');
  }
  const list=Array.from(profiles.values());
  for(const r of list)r.search=r.profiles.map(c=>personIndex.get(pid(c))).concat(Array.from(r.packs).map(id=>modIndex.get(id))).join(' ');
  return {projects,evs,profiles,active,groups,stats,placements,list};
}
const inSource=id=>!state.from||state.from===id||state.from==='@'+mods.get(id)?.kind;
const sourceMatch=packs=>!state.from||Array.from(packs).some(inSource);
const scopeLabels={'@core':'大型拓展','@npc':'独立角色','@story':'剧情与玩法'};
function filtered(){
  if(view.lastFrom===state.from&&view.lastQuery===state.q&&view.lastList)return view.lastList;
  const rawQ=state.q.trim();
  const q=idx(rawQ);
  let persons,stories,cmp,project;
  view.stepByEvent=new Map();
  if(rawQ&&searchEngine){
    const sRes=searchEngine.query(rawQ,{activeMods:state.s,fromFilter:state.from,limit:3000});
    view.stepByEvent=sRes.stepByEvent;
    const rankOrder=new Map();
    sRes.hits.forEach((h,i)=>{if(h.eventKey&&!rankOrder.has(h.eventKey))rankOrder.set(h.eventKey,i)});
    persons=view.list.filter(r=>sourceMatch(r.packs)&&sRes.canonicalCharKeys.has(r.id));
    stories=view.evs.filter(e=>inSource(e.mod)&&sRes.eventKeys.has(pid(e)))
      .sort((a,b)=>(rankOrder.get(pid(a))??9999)-(rankOrder.get(pid(b))??9999));
    cmp=Array.from(view.groups.values()).filter(g=>sourceMatch(g.packs)&&g.rows.some(r=>sRes.eventKeys.has(pid(r.e))));
    project=view.projects.filter(m=>inSource(m.id)&&sRes.modKeys.has(m.id));
  }else{
    persons=view.list.filter(r=>sourceMatch(r.packs)&&match(r.search,q));
    const terms=q.replace(/(\d+心)/g,' $1 ').trim().split(/\s+/);
    const heart=terms.filter(s=>/^\d+心$/.test(s)),plain=terms.filter(s=>!heart.includes(s)).join(' ');
    const matches=e=>inSource(e.mod)&&match(eventIndex.get(pid(e)),plain)&&heart.every(s=>heartIndex.get(pid(e)).includes(s));
    stories=view.evs.filter(matches);
    cmp=Array.from(view.groups.values()).filter(g=>sourceMatch(g.packs)&&match(g.search,plain)&&(!heart.length||g.rows.some(r=>matches(r.e))));
    project=view.projects.filter(m=>inSource(m.id)&&match(modIndex.get(m.id),q));
  }
  // Give every selected project a first-page entry when browsing unfiltered, while preserving search relevance when a query is active.
  function interleave(items,byPack){
    if(rawQ)return items;
    const map=new Map();
    for(const r of items){
      const k=byPack(r);
      if(!map.has(k))map.set(k,[]);
      map.get(k).push(r);
    }
    const packs=Array.from(map.keys());
    if(packs[0]==='vanilla'&&packs.length>1)packs.push(packs.shift());
    const result=[];
    for(let i=0;result.length<items.length;i++)for(const k of packs)if(map.get(k).length>i)result.push(map.get(k)[i]);
    return result;
  }
  const people=interleave(persons.filter(r=>!r.c.isRoute),r=>r.c.mod).concat(persons.filter(r=>r.c.isRoute));
  view.lastFrom=state.from;view.lastQuery=state.q;
  view.lastList={people,stories:interleave(stories,e=>e.mod),compare:cmp,mods:project};
  return view.lastList;
}
function bylines(e){
  return uniq(A(e.people).map(k=>people.get(ref(k,e.mod))?.name));
}
function exactProfile(profile){
  return A(profile).length===state.s.size&&new Set(profile.map(x=>x.mod)).size===state.s.size&&profile.every(x=>state.s.has(x.mod)&&x.version&&x.version===mods.get(x.mod).version);
}
function evidence(e){
  if(['asset','natural','replay'].includes(e.evidence)&&exactProfile(e.profile)&&e.runtimeEvidence){
    return ({asset:'该组合的资产快照',natural:'该组合有自然触发记录',replay:'该组合有场景记录'})[e.evidence];
  }
  return e.evidence==='reference'?'攻略资料':e.variants.length?'静态候选':'资料整理';
}
function personCard(r){
  const count=r.evs.filter(e=>inSource(e.mod)).length;
  const packs=Array.from(r.packs);
  const label=r.c.isRoute?'主题路线':listOf(packs.slice(0,2).map(short),' ＋ ')+(packs.length>2?' 等 '+packs.length+' 项':'');
  const source=r.profiles.find(c=>c.mod===state.from)||r.c;
  if(source.album){
    const direct=node('a','person',[crest(source),span('',span('meta',label),node('strong','',r.c.name),node('small','',count?count+' 篇 · 双页相册':'双页相册'))]);
    direct.href=albumHref(source);
    direct.dataset.directAlbum=pid(source);
    direct.setAttribute('aria-label',r.c.name+' · 直接进入双页相册');
    direct.addEventListener('click',()=>savePortalReturn(r.id));
    const detailBtn=button('角色资料与来源',()=>show('person',r.id),'open-album secondary-profile');
    return div('person-sheet',direct,detailBtn);
  }
  const card=button([crest(source),span('',span('meta',label),node('strong','',r.c.name),node('small','',count?count+' 篇'+(state.from?' · 已筛选':''):'人物资料'))],()=>show('person',r.id),'person');
  return div('person-sheet',card,albumLink(source,source.isRoute?'打开专题册':'打开相册'));
}
function groupButton(g){
  return button([span('rowtop',Array.from(g.packs).map(short).join(' ＋ '),node('b','warn',g.rows.length+' 条候选')),
    span('title',g.titles),span('sub',g.asset.split('/').pop()+' · '+g.rawId+' ｜ '+Array.from(g.labels).join('；'))],()=>show('group',g.id),'record');
}
function shared(e){return uniq(e.variants.map(v=>view.groups.get(groupKey(v))))}
function eventCard(e){
  const who=bylines(e),group=shared(e);
  const matchedStep=view.stepByEvent?.get(pid(e));
  const stepId=matchedStep?matchedStep.stepId:'';
  let cover=visual('covers',e,stepId);
  const frames=activePhotos(e,stepId);
  if(frames.length>1){
    const tagTimes=frames.map(m=>{
      const v=e.variants.find(v=>v.id===m.variantId);
      return A(v?.facts).find(t=>/^时间 +[0-9]/.test(t))?.replace(/^时间 +/,'')||'';
    });
    cover=span('scene-pair',frames.map((m,i)=>{
      const v=e.variants.find(v=>v.id===m.variantId);
      const time=A(v?.facts).find(t=>/^时间 +[0-9]/.test(t))?.replace(/^时间 +/,'');
      const img=node('img','art-scene');img.loading='lazy';img.alt=m.alt;img.src=m.src;img.title=m.caption;
      const t=(!time||tagTimes.filter(t=>t===time).length>1)?'图'+(i+1):time==='12:00–17:00'?'午间':time==='17:10–22:00'?'晚间':time.split('–')[0];
      const card=span('scene-cell',img,span('scene-tag',t));card.title=time||m.caption;return card;
    }));
  }
  const subText=matchedStep?('定位步骤：'+matchedStep.label+' · '+(matchedStep.when||e.when||'')):(e.when||e.action||evidence(e));
  return button([cover,span('rowtop',short(e.mod),node('b','',frames[0]?.caption?.startsWith('剧情开场 · ')?'剧情开场':eventKinds[e.kind]||'剧情'),who.length?who.slice(0,3).join('、')+(who.length>3?' 等':''):'',group.length?node('b','warn','多来源'):''),
    span('title',e.title),span('sub',subText)],()=>show('event',pid(e),stepId),cover?'record illustrated':'record');
}
function modCard(m){
  const stats=view.stats.get(m.id);
  return button([span('rowtop',kindNames[m.kind],node('b','',m.statusTag||status[m.status]||'资料索引'),m.version?'v'+m.version:''),
    node('strong','',m.name),span('sub',m.summary),span('sub',stats.npcs+' 个角色档案 · '+stats.ent+' 篇 · '+stats.keys+' 条地图候选')],()=>show('mod',m.id),'overview');
}
function references(r,name='完整页面'){
  const links=uniq([r.source,...A(r.references)]).map((v,i)=>link(v,i?'补充资料 '+i:'资料出处')).filter(Boolean);
  if(!r.url&&!links.length&&!r.sourceRef)return null;
  return div('detailsline',link(r.url,name,'cta'),links,r.sourceRef&&span('fine','出处：'+r.sourceRef));
}
function routeToMod(id){return button(short(id),()=>show('mod',id),'textlink')}
function routeToEvent(e,label){return button(label||e.title,()=>show('event',pid(e)),'textlink')}
function whoButton(k,m){
  const c=people.get(ref(k,m));return c&&view.profiles.has(canonical(c))?button(c.name,()=>show('person',canonical(c)),'pill'):null;
}
function captioned(step,body){return div('paperbox',node('h3','',step),body)}
function variants(e,v,i){
  const heading=[short(e.mod),v.place||v.asset.split('/').pop(),v.label||('候选 '+(i+1))];
  const op=e.mod==='vanilla'?'本体定义':operations[v.op]||'方式未定';
  const notes=[v.sourcePack,v.sourceRef,Number.isInteger(v.patchIndex)?'补丁序号 '+v.patchIndex:''].filter(Boolean);
  const raw=v.fullKey?'原始完整键：'+v.fullKey:v.normalizedKey?'归一化条件（不是逐字原键）：'+v.normalizedKey:'仅有事件编号：'+v.rawId;
  const cp=A(v.when).length;
  const packRules=cp?fold('模组加载条件 · '+cp+' 组',p('这是内容包决定是否应用补丁的条件，不是玩家进地图的触发条件。','fine'),
    A(v.when).map(w=>node('code','',JSON.stringify(w,null,2)))):null;
  return div('candidate',
    div('rowtop',listOf(heading),node('b',v.op==='delete'?'warn':'',op),node('b','',evidence(e))),
    v.op==='delete'&&p('此候选通过条件后可能移除对应完整键，本身不是一段新过场。','fine'),
    v.dynamic&&p('含动态标记，实际值取决于内容包或运行环境。','fine'),
    labelList(v.facts),packRules,
    fold('事件键与来源 · '+v.rawId,node('code','',v.asset+'\n'+raw),
      p('声明优先级：'+(v.priority||'Default')+'。不据此推断最终生效顺序。','fine'),
      v.origin&&p('来源标注：'+v.origin,'fine'),notes.length?node('code','',notes.join(' · ')):null,
      node('code','','素材定位：'+pid(e)+' / '+v.id),link(v.source||e.source,'查看出处')));
}
function mediaFor(e,stepId=''){
  const media=mediaRows(e);
  const allExact=media.filter(a=>exactProfile(a.profile));
  const items=stepId?allExact.filter(a=>a.stepId===stepId):allExact;
  const others=new Map(media.filter(a=>!exactProfile(a.profile)&&(!stepId||a.stepId===stepId)).map(a=>[a.profile.map(o=>o.mod).join(','),a.profile]));
  const switchers=Array.from(others.values(),profile=>{
    const ids=profile.map(x=>x.mod);
    const label=ids.length>4?'本体 ＋ '+(ids.length-1)+' 个模组':ids.slice().sort((a,b)=>Number(b==='vanilla')-Number(a==='vanilla')).map(short).join(' ＋ ');
    return button('切换至 '+label,()=>{
      apply({s:select(ids),which:'event',key:pid(e),step:stepId,tab:'stories',page:1,from:'',q:''},{focus:true,packs:true});
    },'pill media-switch',{title:profile.map(x=>short(x.mod)+' '+x.version).join(' · ')});
  });
  const alternatives=switchers.length?div('other-profiles',p('其他组合有实拍素材。切换后只改变图鉴筛选。','fine'),div('toolbar',switchers)):null;
  if(!items.length){
    if(stepId&&allExact.length){
      const otherStepId=allExact[0].stepId||'';
      const otherStepObj=A(e.steps).find(s=>s.id===otherStepId);
      const stepSwitch=otherStepId?button('查看含实拍的步骤（'+(otherStepObj?.label||otherStepId)+'）',()=>show('event',pid(e),otherStepId),'pill'):null;
      return div('other-profiles',p('当前定位步骤无对应剧情实拍，不跨步借用其他步骤的截图。','fine'),stepSwitch&&div('toolbar',stepSwitch),alternatives);
    }
    return alternatives;
  }
  const frames=items.map(a=>{
    const file=node(a.type==='image'?'img':'video');
    if(a.type==='image'){file.loading='lazy';file.alt=a.alt}
    else{file.controls=true;file.preload='none';file.setAttribute('aria-label',a.alt);if(a.poster)file.poster=a.poster}
    file.src=a.src;
    const step=A(e.steps).find(s=>s.id===a.stepId);
    const v=e.variants.find(v=>v.id===a.variantId);
    let content=file;
    if(a.type==='image'){
      content=node('a','open-frame',file);content.href=a.src;content.target='_blank';content.rel='noopener';
      content.setAttribute('aria-label','查看原图：'+a.alt);
    }
    return node('figure','',content,node('figcaption','',listOf([step?.label,v?.label||v?.rawId,a.caption])));
  });
  return div('event-media',fold('截图与视频 · '+frames.length+'（含剧透）',frames),alternatives);
}
function related(e){
  const rel=new Map();
  for(const r of A(e.related)){
    if(!r.key)continue;
    const key=ref(r.key,r.mod||e.mod);
    if(view.active.has(key)&&key!==pid(e))rel.set(key,r.label);
  }
  for(const r of A(e.vanillaLinks)){
    if(!r.key)continue;
    const k=ref(r.key,'vanilla');
    if(view.active.has(k)&&k!==pid(e)&&!rel.has(k))rel.set(k,'本体 · '+r.label);
  }
  for(const id of A(e.relatedRawIds))for(const k of eventByRaw.get(e.mod+':'+id)||[])if(view.active.has(k)&&k!==pid(e)&&!rel.has(k))rel.set(k,'');
  if(!rel.size)return null;
  return captioned('相关剧情',Array.from(rel).map(([k,l])=>div('trow',routeToEvent(entries.get(k),l))));
}
function eventDetail(e){
  const activeStep=(state.which==='event'&&state.key===pid(e))?state.step:'';
  const groups=shared(e),cast=A(e.people).map(k=>whoButton(k,e.mod));
  const origin=people.get(new URLSearchParams(location.hash.slice(1)).get('album'));
  const isLinked=origin&&[...A(origin.recommended),...A(origin.routes).flatMap(group=>A(group.links))]
    .some(link=>link.key&&ref(link.key,origin.mod)===pid(e));
  const backToAlbum=origin&&state.s.has(origin.mod)&&(isLinked||A(e.people).some(k=>{
    const c=people.get(ref(k,e.mod));return c&&canonical(c)===canonical(origin);
  }))?albumLink(origin,'‹ 返回'+origin.name+'的相册',e):null;
  const leahDualBtn=(!backToAlbum&&A(e.people).some(k=>ref(k,e.mod)==='vanilla:Leah'))
    ?node('a','open-album','在莉亚双页相册中打开')
    :null;
  if(leahDualBtn)leahDualBtn.href=albumHref(people.get('vanilla:Leah'),e,activeStep);
  const steps=A(e.steps).map((step,i)=>{
    const box=captioned((i+1)+' · '+step.label,[p(step.when),p(step.action)]);
    box.id='step-'+step.id;box.dataset.step=step.id;
    if(activeStep&&activeStep===step.id)box.classList.add('step-target');
    return box;
  });
  const recapParas=A(e.recap).length?A(e.recap):(e.summary?[e.summary]:[]);
  const choiceBlock=A(e.choiceItems).length
    ?node('dl','portal-choices',A(e.choiceItems).map(ci=>div(ci.tone||'',node('dt','',ci.label),node('dd','',ci.result))))
    :labelList(e.choices);
  const spoilers=(recapParas.length||choiceBlock)?fold('剧情回顾与选择（含剧透）',...recapParas.map(rp=>p(rp)),choiceBlock):null;
  const raw=A(e.conditions).length&&!e.variants.length?A(e.conditions).map(c=>captioned(listOf([c.place,c.label])||'条件',[labelList(c.facts),link(c.source)])):null;
  return div('detail',div('rowtop',routeToMod(e.mod),node('b','',eventKinds[e.kind]||'剧情'),evidence(e)),node('h2','',e.title),
    cast.some(Boolean)||backToAlbum||leahDualBtn?div('toolbar',backToAlbum||leahDualBtn,cast):null,
    eventCover(e,activeStep),historyLink(e),mediaFor(e,activeStep),
    e.when||e.action||A(e.facts).length?captioned('如何触发',[p(e.when),p(e.action),labelList(e.facts)]):null,
    A(e.requires).length&&p('联动要求：'+e.requires.map(short).join('、'),'fine'),
    groups.length?div('pile',p('这个组合中有其他来源涉及同一地点和编号。打开对照查看各条条件。','hint'),groups.map(groupButton)):null,
    steps,raw,e.variants.length&&node('h3','','地图条件 · '+e.variants.length+' 条'),
    e.variants.map((v,i)=>variants(e,v,i)),
    exactProfile(e.profile)&&e.runtimeEvidence?fold('组合核验记录',p(text(e.runtimeEvidence))):null,
    spoilers,related(e),references(e,'查看原图鉴'),
    fold('资料标识与出处',node('code','',pid(e)),A(e.sourceRefs).map(s=>node('code','',s)),p('资料版本：'+(mods.get(e.mod).version||'未标记'),'fine')));
}
function representative(c){
  const index=window.SGW_PEOPLE_PHOTOS;
  const alias=pid(c),who=index?.aliases?.[alias],m=index?.photos?.[who];
  const place=index?.places?.[index?.placeAliases?.[alias]];
  function relatedPlace(){
    if(place){
      const exact=exactProfile(place.profile);
      const img=exact?node('img'):null;
      if(img){img.src=place.src;img.alt=place.alt;img.width=224;img.height=126;img.decoding='async'}
      const photo=node('a',exact?'place-frame':'place-frame switch-only',img,
        span('',node('b','','相关地点 · '+place.title),node('small','',place.sourceLabel+' · '+place.stamp),
        node('small','',place.caption),node('small','',exact?'查看地点原图 ›':'查看拍摄组合的地点 ›')));
      photo.href=exact?place.src:'index.html#'+new URLSearchParams({mods:place.profile.map(x=>x.mod).join(','),t:'people',person:alias});
      return photo;
    }
    return null;
  }
  if(!m||!m.aliases.includes(alias)){
    if(place){
      const album=node('a','person-index-link','查看人物影集 ›');album.href='characters.html#'+place.anchor;
      return div('person-proof',relatedPlace(),album);
    }
    const ref=index?.openings?.[index?.openingAliases?.[alias]];
    if(!ref)return null;
    const exact=exactProfile(ref.profile);
    const img=exact?node('img'):null;
    if(img){img.src=ref.src;img.alt=ref.alt;img.width=224;img.height=126;img.decoding='async'}
    const intro=node('a',exact?'intro-frame':'intro-frame switch-only',img,
      span('',node('b','','剧情开场 · '+ref.stamp),node('small','',ref.sourceLabel),
      node('small','',exact?'关联剧情，未确认本人入镜 ›':'查看拍摄组合的剧情 ›')));
    intro.href=ref.href;
    return div('person-proof',intro);
  }
  const pic=node('img');pic.src=m.src;pic.alt=m.alt;pic.width=224;pic.height=126;pic.decoding='async';
  const desc=alias==='jasper:Jasper'?'来自东斯卡普，并非旧独立版画面。':(m.eventKey?'查看拍摄组合的剧情 ›':m.category==='reserve'?'查看人物原图 ›':'查看日常原图 ›');
  const link=node('a','person-frame',pic,span('',node('b','','人物照片 · '+m.label),node('small','','摄于 '+m.sourceLabel),node('small','',desc)));
  link.href=m.href;link.dataset.personId=who;link.title=m.caption;
  const portfolio=node('a','person-index-link','查看人物影集 ›');portfolio.href='characters.html#'+m.anchor;
  return div('person-proof',link,relatedPlace(),portfolio);
}
function personDetail(r){
  const filtered=r.evs.filter(e=>inSource(e.mod));
  const more=r.evs.filter(e=>!inSource(e.mod));
  const heading=div('withpic',crest(r.c),div('',node('h2','',r.c.name),p(listOf([r.c.english||A(r.c.aliases).find(s=>/^[A-Za-z ]+$/.test(s)),r.c.section]),'fine')));
  const groups=r.profiles.map(c=>div('paperbox',div('rowtop',routeToMod(c.mod),c.birthday, c.home),p(c.bio),
    A(c.lovedGifts).length?label('最爱',c.lovedGifts.join('、')):null,div('toolbar',albumLink(c),span('fine',data.visuals?.portraits?.[pid(c)]?.credit)),references(c,'经典版相册')));
  return div('detail',heading,representative(r.c),groups,node('h3','','相关条目 · '+filtered.length),
    filtered.length?div('pile',filtered.map(eventCard)):p('当前范围内尚无可核实的关联剧情。','hint'),
    more.length?fold('组合内其他来源 · '+more.length,div('pile',more.map(eventCard))):null);
}
function groupDetail(g){
  const rows=g.rows.map(({e,v},i)=>div('paperbox',div('rowtop',routeToMod(e.mod),evidence(e)),
    routeToEvent(e),p(e.when),p(e.action),variants(e,v,i)));
  return div('detail',div('rowtop',Array.from(g.packs).map(short).join(' ＋ '),node('b','warn','候选对照')),node('h2','',g.titles),
    p(g.asset+' · '+g.rawId,'fine'),p(Array.from(g.labels).join('；')+'。','hint'),
    p('仅按相同地点与事件编号并排。不同条件可能各自触发；即使完整键相同，也须核对内容包配置、实际载入顺序和存档。下列顺序不代表覆盖关系。','fine'),rows);
}
function releasePanels(m){
  const archive=m.archive;
  const source=archive?div('paperbox archive-proof',
    node('h3','','官方发行包'),
    p('版本 '+archive.version+' · 文件 '+archive.fileId+' · '+(archive.bytes/1048576).toFixed(2)+' MiB'),
    link(archive.url,'核对 Nexus 发行文件'),
    fold('文件校验与组件',node('code','','SHA-256: '+archive.sha256),
      A(archive.components).map(c=>node('code','',c.id+' · '+c.version))),
    p('发行包用于核对内容和版本，不代表已安装。','fine')):null;
  const record=m.runtime;
  const stageName={smapi:'SMAPI 已加载；未进入存档',title:'到达标题界面',save:'载入测试存档',asset:'导出事件资产'};
  const observed=record&&record.notes&&record.observedAt&&Object.hasOwn(stageName,record.stage)&&state.s.has(m.id)&&exactProfile(record.profile);
  const run=observed?div('paperbox runtime-proof',node('h3','','当前组合的游戏记录'),
    p(stageName[record.stage]+' · '+record.observedAt),p(record.notes),
    p('只证明记录所述的载入阶段，不说明具体剧情已经触发。','fine')):
    p('没有与当前组合及版本完全匹配的游戏运行记录。','fine');
  const tryIt=record&&!observed&&A(record.profile).length?button(
    '查看记录所用组合'+(record.profile.some(o=>mods.get(o.mod)?.optInOnly)?'（含 alpha）':''),
    ()=>apply({s:select(record.profile.map(o=>o.mod)),tab:'mods',which:'mod',key:m.id,from:'',q:'',page:1},{focus:true,packs:true}),'textlink'):null;
  return [source,run,tryIt];
}
function modDetail(m){
  const selected=state.s.has(m.id),stats=view.stats.get(m.id);
  const deps=A(m.requires),conflicts=uniq(A(m.conflicts).concat(m.supersededBy));
  const external=uniq([m.url,...A(m.evidence)]).filter(s=>typeof s==='string'&&s.startsWith('https://')&&s!==m.archive?.url);
  const block=Array.from(state.s).filter(id=>conflict(id,m.id));const legacy=m.supersededBy;
  const scope=selected?[button('查看角色',()=>apply({tab:'people',from:m.id,which:'',page:1,q:''},{focus:true}),'cta'),button('查看剧情',()=>apply({tab:'stories',from:m.id,which:'',page:1,q:''},{focus:true}),'cta')]:
    [button('本体＋此模组',()=>switchPacks(select([m.id])),'cta'),!block.length&&button('加入当前组合',()=>toggle(m.id,true),'cta')];
  const fields=div('paperbox',
    label('作者',m.author),label('资料版本',m.version),label('隔离安装版本',m.installedVersion||'没有对应的本机版本记录'),label('已核对发布版本',m.latestVersion),label('说明',m.notes),
    deps.length&&label('必需模组',deps.map(short).join('、')),
    A(m.optional).length&&label('可选联动',m.optional.map(short).join('、')),
    conflicts.length&&label('不可同时启用',conflicts.map(short).join('、')),
    A(m.dependencyIds).length&&label('其他运行依赖',m.dependencyIds.join('、')),
    A(m.alternateReleases).length&&fold('独立发行版本（不与当前资料混用）',m.alternateReleases.map(rel=>link(rel.url,listOf([rel.name,rel.version])))),
    A(m.uniqueIds).length&&fold('组件标识',A(m.uniqueIds).map(s=>node('code','',s))),
    external.length&&div('detailsline',external.map((u,i)=>link(u,i?'证据 '+i:'资料来源'))));
  return div('detail',div('rowtop',kindNames[m.kind],node('b','',m.statusTag||status[m.status]||'资料索引'),selected?'当前组合内':'未选择'),
    node('h2','',m.name),p(m.title,'fine'),p(m.summary),
    m.optInOnly&&p('此项目是 alpha 测试版，只有手动选择或打开指定组合时才显示其剧情。','hint'),
    legacy&&p('历史独立包，现已整合到 '+short(legacy)+'。此处仅用于对照。','hint'),
    !selected&&block.length?p('与当前组合中的 '+block.map(short).join('、')+' 互斥。可另开本体组合对照。','hint'):null,
    stats&&p(stats.npcs+' 份角色档案 · '+stats.ent+' 篇条目 · '+stats.keys+' 条地图候选 · '+stats.sum+' 篇有回顾','fine'),
    stats&&!stats.ent?p('当前只有项目或人物资料。没有可核实的剧情时，不会生成虚构的过场或冲突结论。','hint'):null,
    div('toolbar',scope),fields,releasePanels(m),
    p('本机安装记录取自采集时的隔离配置，不是对你当前游戏的实时检测。','fine'),
    m.releaseChannel&&p('发布渠道：'+m.releaseChannel,'fine'));
}
function fillSelect(){
  const source=by('limit');
  const options=[new Option('全部已选来源','')];
  for(const [k,name] of Object.entries(scopeLabels))if(view.projects.some(m=>'@'+m.kind===k))options.push(new Option('分类 · '+name,k));
  for(const m of view.projects)options.push(new Option(m.id==='vanilla'?'只看本体来源':m.name,m.id));
  source.replaceChildren(...options);source.value=state.from;
}
function renderResults(list,options){
  const target=by('results'),rows=list[state.tab],count=rows.length;
  target.replaceChildren();
  let detail=null;
  if(state.which){
    if(state.which==='person'&&view.profiles.has(state.key))detail=personDetail(view.profiles.get(state.key));
    if(state.which==='event'&&view.active.has(state.key))detail=eventDetail(entries.get(state.key));
    if(state.which==='group'&&view.groups.has(state.key))detail=groupDetail(view.groups.get(state.key));
    if(state.which==='mod'&&mods.has(state.key))detail=modDetail(mods.get(state.key));
    const label=({person:'角色资料',event:'剧情详情',group:'来源对照',mod:'模组资料'})[history.state?.galleryFrom]||cols[state.tab]+'列表';
    add(target,button('← 返回'+label,back,'back'),detail||p('该条目不在当前组合内或标识已变更，请返回列表重新选择。','hint'));
  }else{
    if(state.tab==='compare')add(target,p('同地点、同编号且有多个来源的条目，并排核对触发条件和补丁。这里列的是可能生效的候选，不按显示顺序判胜负。','hint'));
    if(state.tab==='mods')add(target,p('只列当前组合内的项目。点自选模组旁的书本可查阅未选项目。勾选资料不会安装或更新模组。','hint'));
    if(state.tab==='people'&&list.people.some(r=>r.c.isRoute))add(target,p('同一位村民的不同来源合在一张卡片，主题路线另列。','fine'));
    if(state.tab==='stories'&&!state.from&&!state.q)target.append(p('篇数按资料条目计算。同一篇可有多个入口，包含攻略、来信和后台进度，不等同于过场数。','fine'));
    if(!count){
      let msg=state.tab==='compare'?'这个范围未发现跨来源候选。不代表所有已选模组都兼容。':'当前范围没有符合条件的条目。';
      if(state.from&&mods.has(state.from)&&!view.stats.get(state.from).ent&&state.tab!=='mods')msg='当前来源尚无已核实的关联剧情。可查看模组资料和适用范围。';
      add(target,div('empty',p(msg),div('toolbar',
        (state.q||state.from)&&button('清除筛选',()=>apply({from:'',q:'',page:1}),'cta'),
        state.from&&mods.has(state.from)&&button('查看项目',()=>show('mod',state.from),'cta'),
        state.tab!=='stories'&&list.stories.length>0&&button('查看 '+list.stories.length+' 篇剧情',()=>listPage('stories'),'cta'),
        state.tab!=='mods'&&!list.stories.length&&button('查看模组资料',()=>apply({tab:'mods',which:'',q:'',page:1}),'cta'))));
    }else{
      const total=Math.ceil(count/PAGE),page=Math.min(state.page,total);
      const card=({people:personCard,stories:eventCard,compare:groupButton,mods:modCard})[state.tab];
      const contents=div(state.tab==='people'?'cards':'pile',rows.slice((page-1)*PAGE,page*PAGE).map(card));target.append(contents);
      if(total>1){
        const prev=button('上一页',()=>apply({page:page-1},{focus:true}));
        const next=button('下一页',()=>apply({page:page+1},{focus:true}));
        prev.disabled=page<=1;next.disabled=page>=total;
        const jump=node('select','pagejump');jump.setAttribute('aria-label','跳到指定页');
        for(let i=1;i<=total;i++)jump.add(new Option('第 '+i+' / '+total+' 页',i,false,i===page));
        jump.addEventListener('change',()=>apply({page:Number(jump.value)},{focus:true}));
        target.append(div('pager',prev,jump,next));
      }
    }
  }
  document.title=(detail?.querySelector('h2')?.textContent||cols[state.tab])+' · 星露谷画廊 Wiki';
  by('announce').textContent=message||document.title+'，'+count+' 条。';
  if(state.which==='event'&&state.step){
    const stepBox=target.querySelector('[data-step="'+CSS.escape(state.step)+'"]');
    if(stepBox){stepBox.scrollIntoView({block:'nearest'});return}
  }
  if(options.focus){
    target.focus({preventScroll:true});
    const rect=by('catalogue').getBoundingClientRect();
    if(rect.top<0||rect.top>innerHeight*.35)by('catalogue').scrollIntoView({block:'start'});
  }
}
function render(options={}){
  const old=state;state=getState();
  const newPacks=!old||!same(old.s,state.s);
  if(newPacks)view=derive();
  if(options.packs||newPacks){
    renderPicker();fillSelect();by('albums-index').href=albumHref(null);
    by('count').textContent='本体 ＋ '+(state.s.size-1)+' 项';
    const preset=presets.findIndex(x=>same(x[2],state.s));
    const label=preset>=0?presets[preset][0]:installedReady&&same(installed,state.s)?'隔离安装':'自选 · '+(state.s.size-1)+' 项';
    by('title').textContent=label+'图鉴';
    by('stats').textContent=view.list.filter(r=>!r.c.isRoute).length+' 位角色 · '+view.evs.length+' 篇 · '+view.placements+' 条地图候选';
    for(const [i,b] of Array.from(by('presets').children).entries())b.setAttribute('aria-pressed',String(i===preset));
  }
  const note=by('notice');
  if(!message&&state.tab==='mods'&&!state.which&&same(state.s,all)&&data.mods.some(m=>m.supersededBy))message='默认组合不包含旧版贾斯珀和阿伊莎 alpha。可从自选模组分别查看。';
  note.textContent=message;note.hidden=!message;
  by('pickernote').textContent=message;by('pickernote').hidden=!message;
  if(by('search').value!==state.q)by('search').value=state.q;
  by('limit').value=state.from;
  const list=filtered();
  for(const [k,name] of Object.entries(cols)){
    const el=by('tab-'+k);
    const n=k==='people'?list.people.filter(r=>!r.c.isRoute).length:list[k].length;
    const routes=k==='people'?list.people.length-n:0;
    const total=routes?n+' ＋ '+routes+' 路线':String(n);
    el.querySelector('small').textContent=total;
    if(state.tab===k)el.setAttribute('aria-current','page');else el.removeAttribute('aria-current');
  }
    renderResults(list,options);message='';
    if(!suggestSuppress)updateSuggest();
  }
let imeComposing=false,suggestSuppress=false;
const suggestEl=by('search-suggest'),searchInput=by('search');
function suggestHref(hit){
  const u=new URLSearchParams();
  u.set('mods',data.mods.map(m=>m.id).filter(k=>state.s.has(k)).join(','));
  if(state.from)u.set('from',state.from);
  if(hit.type==='character'){
    const c=people.get(hit.key);
    if(c?.album)return albumHref(c);
    u.set('t','people');u.set('person',hit.canonicalKey);
  }else if(hit.type==='mod'){
    u.set('t','mods');u.set('mod',hit.key);
  }else{
    u.set('t','stories');u.set('event',hit.eventKey);
    if(hit.stepId)u.set('step',hit.stepId);
  }
  return '#'+u.toString();
}
function activateSuggestHit(hit){
  if(!hit)return;
  if(suggestEl)suggestEl.hidden=true;
  if(hit.type==='character'){
    const c=people.get(hit.key);
    if(c?.albumEdition==='dual-page-v1'){
      savePortalReturn(hit.canonicalKey);
      location.href=albumHref(c);
      return;
    }
    apply({tab:'people',which:'person',key:hit.canonicalKey,step:'',page:1},{focus:true});
  }else if(hit.type==='mod'){
    apply({tab:'mods',which:'mod',key:hit.key,step:'',page:1},{focus:true});
  }else{
    apply({tab:'stories',which:'event',key:hit.eventKey,step:hit.stepId||'',page:1},{focus:true});
  }
}
function updateSuggest(){
  if(!suggestEl||!searchInput||!searchEngine)return;
  if(!document.activeElement?.closest?.('.search')){suggestEl.hidden=true;return}
  const raw=searchInput.value.trim();
  if(!raw){suggestEl.hidden=true;suggestEl.replaceChildren();return}
  const res=searchEngine.query(raw,{activeMods:state.s,fromFilter:state.from,limit:10});
  suggestEl.replaceChildren();
  suggestEl._hits=res.hits;
  if(!res.hits.length){
    suggestEl.append(div('suggest-empty','当前组合内无匹配项'));
    suggestEl.hidden=false;
    return;
  }
  res.hits.forEach((hit,i)=>{
    const kind=hit.type==='step'?'步骤':hit.type==='character'?'角色':hit.type==='mod'?'模组':'剧情';
    const a=node('a','suggest-hit',
      span('suggest-kind kind-'+hit.type,kind),
      span('suggest-body',node('strong','',hit.fullTitle||hit.title),node('small','',hit.subtitle)));
    a.href=suggestHref(hit);
    a.dataset.hitIdx=String(i);
    suggestEl.append(a);
  });
  suggestEl.hidden=false;
}
if(installedReady){
  const btn=button('按隔离安装记录筛选 · '+(installed.size-1)+' 项',()=>{
    by('findmod').value='';
    switchPacks(installed,'只显示隔离配置内有本机版本记录的常规项目，不含手动测试版。这不是游戏触发记录。')
  },'pill installed-only',{id:'select-installed'});
  by('pickernote').before(btn);
}
by('findmod').addEventListener('input',renderPicker);
searchInput.addEventListener('compositionstart',()=>{imeComposing=true});
searchInput.addEventListener('compositionend',ev=>{
  imeComposing=false;
  apply({q:ev.target.value,which:'',key:'',step:'',page:1},{replace:true});
  updateSuggest();
});
searchInput.addEventListener('input',ev=>{
  if(imeComposing||ev.isComposing)return;
  apply({q:ev.target.value,which:'',key:'',step:'',page:1},{replace:true});
  updateSuggest();
});
searchInput.addEventListener('focus',()=>{if(!suggestSuppress)updateSuggest()});
searchInput.addEventListener('click',()=>{if(!imeComposing)updateSuggest()});
if(suggestEl){
  suggestEl.addEventListener('click',ev=>{
    const a=ev.target.closest('a.suggest-hit');
    if(!a)return;
    const hit=suggestEl._hits?.[Number(a.dataset.hitIdx)];
    if(hit){ev.preventDefault();activateSuggestHit(hit)}
  });
}
by('limit').addEventListener('change',ev=>apply({from:ev.target.value,which:'',key:'',step:'',page:1}));
document.addEventListener('click',ev=>{
  if(suggestEl&&!suggestEl.hidden&&!ev.target.closest('.search'))suggestEl.hidden=true;
});
document.addEventListener('focusin',ev=>{
  if(suggestEl&&!suggestEl.hidden&&!ev.target.closest('.search'))suggestEl.hidden=true;
});
addEventListener('keydown',ev=>{
  if(ev.defaultPrevented||imeComposing||ev.isComposing)return;
  if(ev.key==='Escape'){
    if(suggestEl&&!suggestEl.hidden){
      ev.preventDefault();
      suggestEl.hidden=true;
      suggestSuppress=true;
      searchInput.focus({preventScroll:true});
      suggestSuppress=false;
      return;
    }
    if(state.which){ev.preventDefault();back();return}
    if(document.activeElement===searchInput&&searchInput.value){
      ev.preventDefault();
      apply({q:'',which:'',key:'',step:'',page:1},{replace:true});
    }
    return;
  }
  if(ev.ctrlKey||ev.altKey||ev.metaKey)return;
  if(suggestEl&&!suggestEl.hidden&&ev.target.closest?.('.search')){
    if(ev.target===searchInput&&ev.key==='Enter'){
      const first=suggestEl._hits?.[0];
      if(first){ev.preventDefault();activateSuggestHit(first)}
      else{ev.preventDefault();suggestEl.hidden=true;listPage('stories')}
      return;
    }
    if(ev.key==='ArrowDown'||ev.key==='ArrowUp'){
      const items=[searchInput,...suggestEl.querySelectorAll('a.suggest-hit')];
      if(items.length>1){
        ev.preventDefault();
        const idx=Math.max(0,items.indexOf(ev.target));
        items[(idx+(ev.key==='ArrowDown'?1:-1)+items.length)%items.length].focus();
      }
      return;
    }
  }
  if(ev.target===searchInput&&ev.key==='Enter'){ev.preventDefault();listPage('stories');return}
  if(['INPUT','SELECT','TEXTAREA'].includes(ev.target.tagName))return;
  if(ev.key==='/'){ev.preventDefault();searchInput.focus()}
});
addEventListener('hashchange',()=>{if(location.hash!=='#results')render()});
for(const [k,name] of Object.entries(cols))by('tabs').append(button([name,node('small')],()=>listPage(k),'',{id:'tab-'+k}));
for(const [i,[label,extra,s]] of presets.entries()){
  const b=button(span('',label,node('small','',extra)),()=>{if(small.matches)by('packs').open=false;switchPacks(s)},'preset',{'aria-label':label});
  if(i===1&&!mods.has('sve')||i===2&&!mods.has('rsv'))b.disabled=true;
  by('presets').append(b);
}
by('scope').after(div('hint'));
by('scope').nextElementSibling.id='notice';
render();
by('portal').hidden=false;by('static').hidden=true;
document.querySelector('.skip').addEventListener('click',ev=>{ev.preventDefault();by('results').focus()});
})();
