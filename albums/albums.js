/* Offline albums use only the small pack directory and the current book's HTML. */
(() => {
  'use strict';
  const packs=window.ALBUM_PACKS;
  const $=selector=>document.querySelector(selector);
  const all=selector=>Array.from(document.querySelectorAll(selector));
  const book=$('.book.album');
  const search=$('.album-lookup'), source=$('.source-lookup'), kind=$('.kind-lookup');
  const badge=$('.album-total'), blank=$('.empty-book'), activeOnly=$('#active-only');
  const known=key=>Object.hasOwn(packs,key);
  const validKeys=Object.keys(packs);
  const enabled=validKeys.filter(k=>!packs[k].manual&&!packs[k].supersededBy);
  const classes=['spring','summer','fall','winter'];
  let active, query;
  // Mirror the portal's dependency closure, automatic replacements and conflict rules.
  function profile(keys) {
    const selected=new Set(['vanilla']);
    function add(k){
      if(!known(k)||selected.has(k))return;
      selected.add(k);packs[k].requires.forEach(add);
    }
    function remove(k){
      if(!selected.delete(k))return;
      for(const d of [...selected])if(packs[d].requires.includes(k))remove(d);
    }
    keys.forEach(add);
    for(const k of selected)if(selected.has(packs[k].supersededBy))remove(k);
    for(const a of selected)for(const b of selected)if(a!==b&&selected.has(a)&&(packs[a].conflicts.includes(b)||packs[b].conflicts.includes(a)))remove(b);
    return selected;
  }
  const ids=set=>validKeys.filter(k=>set.has(k)).join(',');
  const normalize=s=>s.normalize('NFKC').toLowerCase().replace(/([0-9零一二三四五六七八九十]+)\s+心/g,'$1心').replace(/([零一二三四五六七八九十]+)心/g,(s,n)=>{
    const i=['零','一','二','三','四','五','六','七','八','九','十','十一','十二','十三','十四'].indexOf(n);
    return i<0?s:i+'心';
  });
  function matches(text,term=search.value.trim()) {
    const haystack=normalize(text);
    return normalize(term).split(/\s+/).every(s=>/^\d+心$/.test(s)?new RegExp('(?:^|[^0-9])'+s).test(haystack):haystack.includes(s));
  }
  const cards=all('.chapter[data-entry]');
  const pages=new Map(all('template[data-leaf]').map(t=>[t.dataset.leaf,t]));
  const here=new URLSearchParams(location.search);
  let shown=[],current=0;
  const perPage=10;
  function turn(page){
    const end=Math.max(1,Math.ceil(shown.length/perPage));
    current=Math.max(0,Math.min(end-1,page|0));
    const pager=$('.turn');
    pager.hidden=end===1;
    $('.chapters').style.setProperty('--columns',Math.min(5,Math.max(2,shown.length-current*perPage)));
    $('.chapters').classList.toggle('half',shown.length-current*perPage<=5);
    shown.forEach((a,i)=>a.hidden=Math.floor(i/perPage)!==current);
    pager.querySelector('span').textContent=(current+1)+' / '+end;
    pager.firstElementChild.disabled=current===0;
    pager.lastElementChild.disabled=current+1===end;
    $('.chapters').scrollTop=0;
  }
  function read(card,part){
    const panel=$('.reader'),body=$('.reader-body');
    for(const a of cards)a.removeAttribute('aria-current');
    panel.hidden=!card;
    $('#profile').hidden=!!card;
    if(!card){body.replaceChildren();return}
    card.setAttribute('aria-current','page');
    const key=card.dataset.entry;
    const fragment=pages.get(key).content.cloneNode(true);
    const dest=Array.from(fragment.querySelectorAll('[data-part]')).find(el=>el.dataset.part===part);
    const link=$('.full-guide');
    link.href='../../index.html#'+new URLSearchParams({mods:ids(active),t:'stories',event:key,album:book.dataset.role,...(dest?{step:part}:{})});
    const pics=window.ALBUM_SCENES?.[key]?.[[...active].sort().join(',')];
    if(pics&&(!dest||!pics.step||pics.step===part)){
      const group=document.createElement('details');
      const label=document.createElement('summary');label.textContent='剧情实拍 · 查看原图';group.append(label);
      for(const pic of [pics,...(pics.more||[])]){
        const a=document.createElement('a');a.href='../../'+pic.src;a.target='_blank';a.rel='noopener';
        const img=new Image();img.loading='lazy';img.alt=pic.alt;img.src=a.href;
        a.append(img,document.createTextNode([pic.time,pic.credit].filter(Boolean).join(' · ')));group.append(a);
      }
      const anchor=Array.from(fragment.querySelectorAll('[data-part]')).find(el=>el.dataset.part===pics.step);
      if(anchor)anchor.append(group);else fragment.querySelector('h2').after(group);
    }
    body.replaceChildren(fragment);
    body.scrollTop=0;
    if(dest){dest.classList.add('selected');dest.scrollIntoView({block:'nearest'})}
  }
  function go(card,page=current){
    const p=new URLSearchParams(location.hash.slice(1));
    p.delete('step');p.set('pg',page+1);
    if(card)p.set('at',card.dataset.entry);else p.delete('at');
    if(search.value)p.set('term',search.value);else p.delete('term');
    if(source.value)p.set('source',source.value);else p.delete('source');
    history.pushState(null,'','#'+p);
    turn(page);read(card);
  }
  function close(){
    const old=$('.chapter[aria-current]');
    go(null);old?.focus({preventScroll:true});
  }
  if(book){
    $('.close-guide').onclick=close;
    for(const btn of all('[data-turn]'))btn.onclick=()=>go(null,current+Number(btn.dataset.turn));
    for(const a of cards)a.onclick=ev=>{
      if(ev.ctrlKey||ev.metaKey||ev.shiftKey||ev.altKey)return;
      ev.preventDefault();
      if(a.hasAttribute('aria-current'))close();else go(a);
    };
    addEventListener('keydown',e=>{
      if(e.isComposing||e.defaultPrevented)return;
      if(e.key==='Escape'&&!$('.reader').hidden){e.preventDefault();close()}
      if(!e.target.closest('.chapter'))return;
      let i=shown.indexOf(e.target.closest('.chapter'));
      const move={ArrowLeft:-1,ArrowRight:1,ArrowDown:5,ArrowUp:-5}[e.key];
      if(!move||!shown[i+move])return;
      e.preventDefault();i+=move;
      const pg=Math.floor(i/perPage);
      if(pg!==current)go(null,pg);
      shown[i].focus();
    });
  }

  function update(ev) {
    let count=0;
    if(book) {
      const chapters=$('.chapters'), permitted=new Set();shown=[];
      for(const a of all('.chapter[data-entry]')){
        const mod=a.dataset.entry.split(':')[0];
        const available=a.dataset.needs.split(',').every(k=>active.has(k));
        if(available)permitted.add(mod);
        const name=$('.identity h2')?.firstChild?.textContent.trim()||'';
        const term=normalize(search.value).replace(normalize(name),'').trim();
        a.hidden=!available||(source.value&&mod!==source.value)||!matches([a.dataset.entry,a.dataset.filter,a.textContent].join(' '),term);
        if(!a.hidden){count++;shown.push(a)}
      }
      for(const option of source.options)option.hidden=!!option.value&&!permitted.has(option.value);
      source.hidden=permitted.size<2;
      chapters.classList.toggle('short',count<=4);
      chapters.classList.toggle('compact',count>4);
      blank.textContent=permitted.size?'没有匹配的条目。请调整关键词或来源。':blank.dataset.empty;
      badge.textContent=count+' 篇';
      if(ev){
        const p=new URLSearchParams(location.hash.slice(1));
        p.delete('at');p.delete('step');p.delete('pg');
        p.set('term',search.value);p.set('source',source.value);
        history.replaceState(null,'','#'+p);query=p;
      }
      const card=shown.find(a=>a.dataset.entry===query.get('at'));
      turn(card?Math.floor(shown.indexOf(card)/perPage):Number(query.get('pg'))-1);
      read(card,query.get('step'));
    } else {
      for(const shelf of all('.shelf')){
        const key=shelf.dataset.pack;
        const visible=(!source.value||key===source.value)&&(!kind.value||kind.value==='route'||kind.value===shelf.dataset.kind)&&(!activeOnly.checked||active.has(key));
        let here=0;
        for(const a of shelf.querySelectorAll('.album-role')){
          a.hidden=!visible||(kind.value==='route'&&a.dataset.route!=='1')||!matches([a.dataset.role,a.dataset.aliases,a.textContent].join(' '));
          if(!a.hidden)here++;
        }
        shelf.hidden=!here;
        shelf.querySelector('h2 span').textContent=here;
        count+=here;
      }
      badge.textContent=count+' 册';
    }
    blank.hidden=count>0;
  }
  function navigate() {
    query=new URLSearchParams(location.hash.slice(1));
    const defaults=book?book.dataset.default.split(','):enabled;
    active=profile(query.has('mods')?query.get('mods').split(','):defaults);
    if(book&&!active.has(book.dataset.mod))active=profile(defaults);
    const mods=ids(active);
    const fragment=new URLSearchParams({mods}).toString();
    for(const a of all('[data-portal],[data-library]'))a.hash=fragment;
    search.value='';source.value='';
    if(book){
      search.value=query.get('term')||'';
      source.value=query.get('source')||'';
      if(here.get('via')==='characters.html'){
        const url=new URL('../../characters.html',location.href);
        url.hash=here.get('filters')||'';
        url.searchParams.set('focus',here.get('focus')||book.dataset.role);
        $('[data-photos]').href=url.href;
      }
      if(here.get('via')==='albums/index.html'){
        for(const link of all('[data-library]'))link.href='../index.html?focus='+encodeURIComponent(book.dataset.role)+'#'+(here.get('filters')||'');
      }
      if(query.has('pf')||query.has('pq')||query.has('pp')){
        const params=new URLSearchParams({mods,t:'people',from:query.get('pf')||'',q:query.get('pq')||'',p:query.get('pp')||1});
        for(const link of all('[data-portal]'))link.hash=params;
      }
      const heading=$('.album-combo');
      const summary=active.size<=3?mods.split(',').map(k=>packs[k].name).join(' ＋ '):'本体 ＋ '+(active.size-1)+' 项';
      heading.textContent=summary+' · 换组合';
      heading.title=mods.split(',').map(k=>packs[k].name).join(' ＋ ');
      const person=$('[data-person]');
      person.href='../../index.html#'+new URLSearchParams({mods,t:'people',person:person.dataset.person});
      for(const a of all('[data-reading]')){
        const li=a.closest('li');
        li.hidden=!li.dataset.needs.split(',').every(k=>active.has(k));
        a.href='../../index.html#'+new URLSearchParams({mods,t:'stories',event:a.dataset.reading,album:book.dataset.role});
      }
      const scope=[...active].sort().join(',');
      const intro=$('a.intro-frame');
      if(intro){
        const match=intro.dataset.originalScope===scope;
        const current=intro.querySelector('img');
        if(!match)current?.remove();
        if(match&&!current){
          const thumb=new Image();thumb.decoding='async';thumb.src=intro.dataset.openingSrc;
          thumb.alt=intro.dataset.openingAlt;intro.prepend(thumb);
        }
        intro.classList.toggle('switch-only',!match);
      }
      const locationShot=$('a.place-frame');
      if(locationShot){
        const match=locationShot.dataset.originalScope===scope;
        const current=locationShot.querySelector('img');
        if(!match)current?.remove();
        if(match&&!current){
          const img=new Image();img.decoding='async';img.src=locationShot.dataset.placeSrc;
          img.alt=locationShot.dataset.placeAlt;locationShot.prepend(img);
        }
        locationShot.classList.toggle('switch-only',!match);
        locationShot.href=match?locationShot.dataset.placeSrc:'#'+new URLSearchParams({mods:locationShot.dataset.originalScope});
        locationShot.querySelector('small:last-child').textContent=match?'查看地点原图 ›':'查看拍摄组合的地点 ›';
      }
      const strip=$('.role-shots');
      if(strip){
        let n=0;
        strip.open=false;
        for(const link of strip.querySelectorAll('a[data-photo-scope]')){
          link.hidden=link.dataset.photoScope!==scope;
          const original=link.querySelector('img');
          if(link.hidden){original?.remove();continue}
          n++;
          if(!original){
            const thumb=document.createElement('img');
            thumb.alt=link.dataset.photoAlt;thumb.src=link.dataset.photoSrc;
            thumb.decoding='async';thumb.loading='lazy';
            link.prepend(thumb);
          }
        }
        strip.hidden=!n;
        strip.querySelector('summary').textContent='本组合的照片 · '+n+' 张';
      }
      for(const a of all('.chapter[data-entry]')){
        const img=a.querySelector('img.chapter-art');
        const options=window.ALBUM_SCENES?.[a.dataset.entry];
        if(img&&options){
          if(!img.dataset.art){
            img.dataset.art=img.getAttribute('src');img.dataset.artAlt=img.alt;
            img.dataset.credit=img.title;img.dataset.artClass=img.className;
          }
          img.closest('.scene-pair')?.replaceWith(img);
          const scene=options[scope];
          img.alt=scene?scene.alt:img.dataset.artAlt;
          img.title=scene?scene.credit:img.dataset.credit;
          img.className=scene?'chapter-art art-scene':img.dataset.artClass;
          img.src=scene?'../../'+scene.src:img.dataset.art;
          if(scene?.more?.length){
            const strip=document.createElement('span');strip.className='scene-pair';img.replaceWith(strip);
            [scene,...scene.more].forEach((pic,n)=>{
              const cell=document.createElement('span'),tag=document.createElement('span'),shot=n?document.createElement('img'):img;
              if(n){shot.className='chapter-art art-scene';shot.loading='lazy';shot.src='../../'+pic.src;shot.alt=pic.alt;shot.title=pic.credit}
              tag.className='scene-tag';tag.textContent=pic.short||String(n+1);
              cell.title=pic.time||pic.credit;cell.className='scene-cell';cell.append(shot,tag);strip.append(cell);
            });
          }
        }
        const small=a.querySelector('small');
        small.textContent=packs[a.dataset.entry.split(':')[0]].name+(a.querySelector('.art-scene')?' · 实拍':'');
        a.title=a.getAttribute('aria-label');
        a.href='#'+new URLSearchParams({mods,at:a.dataset.entry});
        if(a.dataset.entry===query.get('at'))a.setAttribute('aria-current','location');
        else a.removeAttribute('aria-current');
      }
    } else {
      activeOnly.checked=query.has('mods');
      for(const shelf of all('.shelf')){
        const key=shelf.dataset.pack;
        // When exploring outside the current profile, keep compatible packs but never
        // add the opt-in character or its conflicting replacement by accident.
        let target=query.has('mods')?profile([...active,key]):profile([key]);
        if(!target.has(key))target=profile([key]);
        for(const a of shelf.querySelectorAll('.album-role'))a.hash=new URLSearchParams({mods:ids(target)}).toString();
      }
    }
    update();
    let marked=$('.chapter[aria-current]');
    if(!marked&&query.get('at')){
      marked=all('[data-reading]').find(a=>a.dataset.reading===query.get('at'));
      if(marked){
        const group=marked.closest('details');if(group)group.open=true;
        marked.setAttribute('aria-current','location');
      }
    }
    if(marked&&!marked.hidden)marked.scrollIntoView({block:'nearest'});
  }
  if(book) {
    $('.seasons').hidden=false;
    const outfit=$('#outfit');
    if(outfit){
      const portrait=$('.scenery .album-portrait');
      const display=()=>{
        const opt=outfit.selectedOptions[0];
        portrait.src=opt.value;
        portrait.className='album-portrait art-'+opt.dataset.kind;
        portrait.alt=opt.dataset.alt;
        portrait.title=opt.dataset.credit;
        $('.portrait-source').textContent=opt.dataset.credit;
      };
      outfit.addEventListener('change',display);
      display();
    }
    const seasons=all('.seasons button');
    for(const b of seasons)b.addEventListener('click',()=>{
      for(const btn of seasons)btn.setAttribute('aria-pressed',String(btn===b));
      const scene=$('.scenery');
      scene.classList.remove(...classes);scene.classList.add(b.dataset.season);
    });
  }
  $('.album-tools').hidden=false;
  search.addEventListener('input',update);
  for(const o of [source,kind,activeOnly])if(o)o.addEventListener('change',update);
  addEventListener('keydown',ev=>{
    if(ev.defaultPrevented||ev.isComposing||ev.altKey||ev.metaKey||ev.ctrlKey)return;
    if(ev.key==='/'&&!['SELECT','INPUT'].includes(ev.target.tagName)){ev.preventDefault();search.focus()}
  });
  addEventListener('hashchange',navigate);
  navigate();
  if(!book){
    const roles=all('a.album-role');
    function save(ev){
      const leah=ev.currentTarget;
      const p=new URLSearchParams(location.hash.slice(1));
      p.set('term',search.value);p.set('source',source.value);p.set('kind',kind.value);
      p.set('only',Number(activeOnly.checked));
      history.replaceState(null,'','#'+p);
      const target=new URL(leah.href);
      target.searchParams.set('via','albums/index.html');
      target.searchParams.set('filters',p);
      leah.href=target.href;
    }
    for(const role of roles)role.addEventListener('click',save);
    if(query.has('only')){
      search.value=query.get('term')||'';
      source.value=query.get('source')||'';
      kind.value=query.get('kind')||'';
      activeOnly.checked=query.get('only')==='1';
      update();
      roles.find(a=>a.dataset.role===(here.get('focus')||'vanilla:Leah'))?.focus();
    }
  }
})();
