(() => {
  'use strict';
  const doc = document, root = doc.documentElement, base = root.dataset.root;
  const $ = selector => doc.querySelector(selector);
  const all = selector => [...doc.querySelectorAll(selector)];
  const folios = all('.folio');
  const narrow = window.matchMedia('(max-width:1023px)');
  const query = $('#query'), results = $('#results'), data = window.SGW_SEARCH;
  let currentFolio = null, suppressSearch = false;
  const routeActive = () => !!$('#route:target');

  // Accept the old local notebook’s /#story/<slug>/<step> links, but
  // resolve only public slugs from this album rather than arbitrary paths.
  const oldLink = location.hash.match(/^#story\/([a-z0-9_-]+)(?:\/([a-z0-9_-]+))?$/);
  if(oldLink && data){
    const entry = data.entries.find(e => e.url === 'events/'+oldLink[1]+'/index.html');
    if(entry){
      location.replace(base+entry.url+(oldLink[2]?'#'+oldLink[2]:''));
      return;
    }
  }

  // Every folio and link is in the static document. JS only changes visibility.
  function turn() {
    if (!folios.length) return;
    const target = doc.getElementById(location.hash.slice(1));
    currentFolio = target?.closest('.folio') || folios[0];
    for (const page of folios) page.hidden = page !== currentFolio;
    for (const link of all('.categories a')) {
      if (link.dataset.category === currentFolio.dataset.category) link.setAttribute('aria-current','location');
      else link.removeAttribute('aria-current');
    }
    if (target?.matches('.resident')) {
      target.focus({preventScroll:true});
      if (narrow.matches) target.scrollIntoView({block:'center'});
    } else if (target === currentFolio) {
      currentFolio.focus({preventScroll:true});
      window.scrollTo(0,0);
    }
  }
  turn();
  window.addEventListener('hashchange',turn);
  if ($('.seasons')) {
    const switchSeason = name => {
      const choices = all('[data-season]');
      if (!choices.some(b => b.dataset.season === name)) return;
      $('.scenery').className = 'scenery '+name;
      for (const button of choices) button.setAttribute('aria-pressed',String(button.dataset.season === name));
    };
    $('.seasons').hidden=false;
    try { switchSeason(sessionStorage.getItem('sgw-scenery')); } catch (_) {}
    for (const button of all('[data-season]')) button.addEventListener('click',() => {
      switchSeason(button.dataset.season);
      try { sessionStorage.setItem('sgw-scenery',button.dataset.season); } catch (_) {}
    });
  }
  const active = $('.chapter[aria-current]'), panel = $('.chapters');
  if (active && !narrow.matches && panel.scrollHeight>panel.clientHeight) {
    const a=active.getBoundingClientRect(), p=panel.getBoundingClientRect();
    if (a.bottom>p.bottom) panel.scrollTop += a.bottom-p.bottom+15;
  }
  const recap = $('details.recap');
  if (recap) recap.addEventListener('toggle',() => {
    if (!recap.open || narrow.matches) return;
    const paper=$('.paper');
    const extra=recap.getBoundingClientRect().bottom-paper.getBoundingClientRect().bottom;
    if (extra>0) paper.scrollTop += Math.min(extra+8,recap.getBoundingClientRect().top-paper.getBoundingClientRect().top);
  });

  // NFKC normalisation keeps complete heart counts separate; 四心 never matches 十四心.
  const hearts = ['零','一','二','三','四','五','六','七','八','九','十','十一','十二','十三','十四'];
  const norm = value => String(value || '').normalize('NFKC').toLowerCase()
    .replace(/第\s*1\s*年/g,'第一年').replace(/第\s*2\s*年/g,'第二年')
    .replace(/(1[0-4]|[1-9])\s*(?:心|hearts?)/g,(_,n) => hearts[Number(n)]+'心')
    .replace(/心事件/g,'心').replace(/[？?！，,。！!]+/g,' ').trim();
  const flat = s => norm(s).replace(/\s+/g,'');
  const heartRE = /(十四|十三|十二|十一|十|[一二三四五六七八九])心/g;
  const people = (data?.people||[]).map(p=>({...p,slug:p.url.split('/')[1],
    aliases:p.aliases.map(flat).filter(Boolean), haystack:flat(p.terms)}));
  const aliases = people.flatMap(p=>p.aliases.map(name=>({slug:p.slug,name}))).sort((a,b)=>b.name.length-a.name.length);
  const entries = (data?.entries||[]).map(e=>({...e,title:flat(e.name),gates:flat(e.terms),
    hearts:flat(e.name).match(heartRE)||[],steps:e.steps.map(([id,label,terms])=>({id,label,matches:[label,...terms.split(' ')].map(flat).filter(Boolean)}))}));
  function lookup(raw) {
    const chars=new Set(), stages=new Set(), words=[];
    let text=norm(raw);
    text=text.replace(heartRE,(_,n)=>{stages.add(n+'心');return ' ';});
    for(let word of text.split(/\s+/).filter(Boolean)){
      if(/^(1[0-4]|[1-9])$/.test(word)){stages.add(hearts[Number(word)]+'心');continue;}
      const char = aliases.find(a=>word===a.name || word.startsWith(a.name) && (!/^[a-z]+$/.test(a.name) || !/[a-z]/.test(word[a.name.length])) || word.endsWith(a.name) && !/^[a-z]+$/.test(a.name));
      if(char) {
        chars.add(char.slug);
        word=word.replace(char.name,'').replace(/^的/,'');
      }
      if(word && word!=='事件') words.push(word);
    }
    const hits=[];
    if(!stages.size) for(const p of people) {
      if(chars.size && !chars.has(p.slug)) continue;
      if(words.every(w=>p.aliases.some(a=>a.includes(w)) || p.haystack.includes(w))) {
        hits.push({url:p.url,name:p.name,caption:p.caption,rank:chars.size||p.aliases.some(a=>a.includes(flat(raw)))?100:56});
      }
    }
    const wantsFork = /^(没触发|没触发怎么办|不触发|为什么没触发|触发不了|怎么触发|怎么选|路线|分支)$/.test(words.join(''));
    if(data?.route && (stages.has('八心') || !stages.size && chars.has('leah')) &&
        [...chars].every(c=>c==='leah') && wantsFork) {
      hits.push({url:'characters/leah/index.html#route',name:'八心没触发？',caption:'莉亚 · 路线速查', rank:110});
    }
    for(const e of entries) {
      if(![...chars].every(id=>e.people.includes(id))) continue;
      if(stages.size && !e.hearts.some(h=>stages.has(h))) continue;
      const step=e.steps.find(s=>words.some(w=>s.matches.includes(w)));
      if(!words.every(w=>e.title.includes(w) || e.gates.includes(w))) continue;
      const rank=step?90:words.every(w=>e.title.includes(w))?80:40;
      hits.push({url:e.url+(step?'#'+step.id:''),name:e.name,
        caption:e.caption+(step?' · '+step.label:''),rank});
    }
    // A declared step is a better answer than a passage saying that this
    // route does NOT require an invitation. Keep all exact step matches.
    if(words.length===1 && ['农场邀请','艺术展邀请','进镇赴约','艺术展赴约'].includes(words[0]) && hits.some(h=>h.rank===90)){
      return hits.filter(h=>h.rank===90);
    }
    return hits.sort((a,b)=>b.rank-a.rank);
  }
  function add(tag,label,parent) {
    const el=doc.createElement(tag); el.textContent=label; parent.append(el); return el;
  }
  function search() {
    if(suppressSearch) return;
    const raw=query.value.trim();
    const hits=raw?lookup(raw):[];
    results.replaceChildren();
    $('#hit-count').textContent=raw?'找到 '+hits.length+' 项':'';
    if(hits.length){
      for(const hit of hits){
        const link=add('a','',results);
        link.href=base+hit.url;
        add('strong',hit.name,link);add('small',hit.caption,link);
        const arrow=add('i','',link); arrow.className='arrow';
      }
    }else{
      add('p',raw?'没有匹配的结果，试试角色名或地点。':'试试这些关键词',results);
      const examples=['莉亚 八心','八心没触发','山姆 三心','煤矿森林','第一年','农场邀请','婚礼当天'].filter(q=>lookup(q).length);
      for(const term of examples.slice(0,6)){
        const b=add('button',term,results); b.type='button';
        b.addEventListener('click',()=>{query.value=term;query.focus();search();});
      }
    }
    results.hidden=false;
  }
  function hide() { results.hidden=true; }
  if (data) {
    $('.search').hidden=false;
    for(const event of ['input','focus','click']) query.addEventListener(event,search);
    results.addEventListener('click',ev=>{if(ev.target.closest('a'))hide();});
    for(const event of ['focusin','click']) doc.addEventListener(event,ev=>{
      if(!ev.target.closest('.search') && ev.target.isConnected) hide();
    });
    window.addEventListener('pageshow',hide);
  }
  doc.addEventListener('keydown', e=>{
    if(e.isComposing || e.altKey || e.ctrlKey || e.metaKey) return;
    if(e.key==='Escape'){
      e.preventDefault();
      if(!results.hidden){
        hide();suppressSearch=true;query.focus();suppressSearch=false;return;
      }
      if(routeActive()) {location.hash='profile';return;}
      if($('.to-profile')){$('.to-profile').click();return;}
      if($('.album .ribbons a')) $('.album .ribbons a').click();
      return;
    }
    if(data && e.key==='/' && e.target!==query){e.preventDefault();query.focus();return;}
    if(!results.hidden && e.target.closest('.search')){
      if(e.key==='Enter' && e.target===query){e.preventDefault();results.querySelector('a')?.click();return;}
      if(['ArrowUp','ArrowDown'].includes(e.key)){
        e.preventDefault();
        const items=[query,...results.querySelectorAll('a,button')];
        items[(items.indexOf(e.target)+(e.key==='ArrowDown'?1:-1)+items.length)%items.length].focus();return;
      }
    }
    if(e.target.matches('input,textarea,button,summary'))return;
    if(currentFolio && (e.key==='PageUp'||e.key==='PageDown') && !narrow.matches) {
      const link=currentFolio.querySelector(e.key==='PageUp'?'[rel=prev]':'[rel=next]');
      if(link){e.preventDefault();link.click();} return;
    }
    // Read actual card positions: desktop and phone can have different grid order.
    const current=e.target.closest('.resident,.chapter');
    if(!current || !['ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(e.key))return;
    e.preventDefault();
    const options=current.classList.contains('resident')?[...currentFolio.querySelectorAll('.resident')]:all('.chapter');
    const rect=current.getBoundingClientRect();
    const vertical=e.key==='ArrowUp'||e.key==='ArrowDown';
    const dir=e.key==='ArrowUp'||e.key==='ArrowLeft'?-1:1;
    let next=null, distance=Infinity;
    for(const el of options){
      const r=el.getBoundingClientRect();
      const x=r.left+r.width/2-rect.left-rect.width/2,y=r.top+r.height/2-rect.top-rect.height/2;
      const forward=(vertical?y:x)*dir, d=forward+Math.abs(vertical?x:y)*3;
      if(forward>5 && d<distance){next=el;distance=d;}
    }
    next?.focus();
  });
  root.dataset.ready='1';
})();
