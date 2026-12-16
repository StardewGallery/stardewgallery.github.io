/* Offline, URL-only filters. No script is needed to read the directory. */
(()=>{
'use strict';
const one=s=>document.querySelector(s),all=s=>Array.from(document.querySelectorAll(s));
const tiles=all('[data-character]'),q=one('#find-person'),source=one('#find-source');
const scopes=all('[data-scope]'),count=one('#found'),blank=one('#nothing');
const normalize=v=>v.normalize('NFKC').toLowerCase();
const items=tiles.map(el=>({el,text:normalize(el.dataset.match),projects:el.dataset.mods.split(' '),labels:el.dataset.photo.split(' ')}));
let mode='',bookmark=null;
const folio=one('#folio');
let pages=[],index=0,anchor=null;
const portfolios=tiles.flatMap(tile=>{
  const stills=Array.from(tile.querySelectorAll('a.still,a.location-still'));
  if(!stills.length)return [];
  const label=tile.querySelector('.identity h2 a').textContent;
  const more=tile.querySelector('details.more');
  const type=tile.querySelector('.identity span');
  const photos={tile,stills,label,more,fold:more?.querySelector('summary'),view:null,type,originalType:type.textContent};
  if(typeof folio?.showModal==='function'){
    const btn=document.createElement('button');
    btn.className='see-photos';btn.type='button';btn.setAttribute('aria-label','放大查看 · '+label);
    tile.querySelector('.identity').append(btn);photos.view=btn;
    btn.addEventListener('click',()=>{
      pages=stills.filter(a=>!a.hidden);if(!pages.length)return;
      anchor=btn;one('#folio-title').textContent=label+(tile.dataset.visual==='place'?' · 相关地点':' · 人物影集');
      select(0);folio.showModal();one('#folio [data-action=close]').focus();
    });
  }
  return [photos];
});
function select(n){
  if(!pages.length)return;
  index=(n+pages.length)%pages.length;
  const a=pages[index],img=a.querySelector('img').cloneNode(),scene=one('#folio .folio-scene');
  img.loading='eager';img.removeAttribute('width');img.removeAttribute('height');
  one('#folio .folio-stage').replaceChildren(img);
  one('#folio [role=status]').textContent=(index+1)+' / '+pages.length;
  one('#folio-caption b').textContent=a.querySelector('b').textContent;
  one('#folio-caption small').textContent=a.querySelector('small').textContent;
  one('#folio-caption p').textContent=a.querySelector('span>span').textContent;
  one('#folio .folio-original').href=img.src;
  scene.hidden=a.href===img.src;scene.href=scene.hidden?'#people':a.href;
  for(const b of all('#folio button:not([data-action=close])'))b.disabled=pages.length<2;
}
folio.addEventListener('click',e=>{
  const k=e.target.dataset.action;
  if(k==='prev'||k==='next')select(index+(k==='prev'?-1:1));
  if(k==='close')folio.close();
});
folio.addEventListener('keydown',e=>{
  if(['ArrowLeft','ArrowRight'].includes(e.key)){
    e.preventDefault();select(index+(e.key==='ArrowLeft'?-1:1));
  }
});
folio.addEventListener('close',()=>{
  one('#folio .folio-stage').replaceChildren();pages=[];
  anchor?.focus({preventScroll:true});anchor=null;
});
let lastDaily=false;
function selectGroup(){
  const onlyDay=mode==='daily';
  for(const row of portfolios){
    const {tile,stills,view,more,fold}=row;
    row.type.textContent=onlyDay?'日常见闻':row.originalType;
    for(const a of stills)a.hidden=onlyDay&&!a.dataset.shown.startsWith('media/observations/');
    const n=stills.filter(a=>!a.hidden).length;
    if(view)view.textContent=n>1?'放大 · '+n:'放大';
    if(more){
      const inMore=stills.slice(1).filter(a=>!a.hidden).length;
      more.hidden=inMore===0;
      if(onlyDay!==lastDaily)more.open=onlyDay;
      fold.textContent=(onlyDay?'日常照片 ':'另有 ')+inMore+' 张';
    }
  }
  lastDaily=onlyDay;
}
function render(save){
  const terms=normalize(q.value).split(/\s+/).filter(Boolean),m=source.value;
  let total=0;
  for(const {el,text,projects,labels} of items){
    let shown=(!m||projects.includes(m))&&terms.every(t=>text.includes(t));
    switch(mode){
      case 'album':shown=shown&&el.dataset.visual!=='none';break;
      case 'opening':shown=shown&&el.dataset.visual==='opening';break;
      case 'fixed':shown=shown&&el.dataset.fixed==='1';break;
      case 'place':shown=shown&&el.dataset.visual==='place';break;
      case 'blank':shown=shown&&el.dataset.visual==='none';break;
      case 'unresolved':case 'no-map':case 'missing-release':shown=shown&&el.dataset.visual==='none'&&el.dataset.status===mode;break;
      case 'story':shown=shown&&labels.some(k=>['focus','cast','cameo'].includes(k));break;
      case 'ordinary':shown=shown&&labels.includes('daily')&&!labels.some(k=>['focus','cast','cameo'].includes(k));break;
      case 'daily':shown=shown&&labels.includes('daily');break;
      case 'focus':shown=shown&&labels.includes('focus');break;
      case 'together':shown=shown&&!labels.includes('focus')&&labels.some(k=>k==='cameo'||k==='cast');break;
      default:shown=shown&&(!mode||mode===el.dataset.status);
    }
    el.hidden=!shown;
    if(shown)total++;
  }
  for(const btn of scopes)btn.setAttribute('aria-pressed',String(btn.dataset.scope===mode));
  count.textContent=total+' 位';blank.hidden=total>0;
  selectGroup();
  if(save){
    const params=new URLSearchParams();
    for(const [k,v] of [['show',mode],['q',q.value],['source',m]])if(v)params.set(k,v);
    try{history.replaceState(null,'',location.href.split('#')[0]+(params.size?'#'+params:''))}catch{}
  }
}
function restore(){
  const frag=location.hash.slice(1),query=new URLSearchParams(frag);
  mode=scopes.some(b=>b.dataset.scope===query.get('show'))?query.get('show'):'';
  source.value=query.get('source')||'';if(!source.value)source.value='';
  q.value=(query.get('q')||'').slice(0,96);render(false);
  bookmark=/^who-[a-f0-9]{16}$/.test(frag)?document.getElementById(frag):null;
  if(bookmark)requestAnimationFrame(()=>bookmark.scrollIntoView({block:'center'}));
}
for(const b of scopes)b.onclick=()=>{mode=b.dataset.scope;render(true)};
one('#reset').onclick=()=>{mode=source.value=q.value='';render(true);q.focus()};
q.oninput=source.onchange=()=>render(true);
addEventListener('hashchange',restore);
addEventListener('keydown',e=>{if(!folio.open&&e.key==='/'&&!e.ctrlKey&&!e.metaKey&&!['INPUT','SELECT'].includes(e.target.tagName)){e.preventDefault();q.focus()}});
one('.filters').hidden=false;restore();
const returning=new URLSearchParams(location.search);
for(const tile of tiles){
  const a=tile.querySelector('.identity a');
  if(!a)continue;
  const key=tile.dataset.character;
  a.addEventListener('click',()=>{
    const target=new URL(a.href);
    target.searchParams.set('via','characters.html');
    target.searchParams.set('filters',location.hash.slice(1));
    target.searchParams.set('focus',key);
    a.href=target.href;
  });
  if(returning.get('focus')===key||(returning.has('focusLeah')&&key==='vanilla:Leah'))a.focus();
}
})();
