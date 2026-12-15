'use strict';
const cards=[...document.querySelectorAll('article')],buttons=[...document.querySelectorAll('[data-filter]')];
const query=document.querySelector('input'),viewer=document.querySelector('dialog'),full=viewer.querySelector('img');
let active='全部',current;
function filter(){
  for(const b of buttons)b.setAttribute('aria-pressed',String(b.dataset.filter===active));
  const term=query.value.trim().toLowerCase();
  for(const c of cards)c.hidden=(active!=='全部'&&c.dataset.kind!==active)||!c.dataset.search.toLowerCase().includes(term);
  document.querySelector('#empty').hidden=cards.some(c=>!c.hidden);
}
for(const b of buttons)b.onclick=()=>{active=b.dataset.filter;filter()};
query.oninput=filter;
for(const tag of document.querySelectorAll('.names a')){
  const box=tag.closest('article').querySelector('.photo');
  const img=box.querySelector('img');
  const marker=document.createElement('i');
  marker.className='pointer';
  function locate(){
    marker.style.left=(parseFloat(img.style.left)+Number(tag.dataset.x)*parseFloat(img.style.width)/100)+'%';
    marker.style.top=(parseFloat(img.style.top)+Number(tag.dataset.y)*parseFloat(img.style.width)/100)+'%';
    box.appendChild(marker);
  }
  tag.onmouseenter=tag.onfocus=locate;
  tag.onmouseleave=tag.onblur=()=>marker.remove();
}
function show(card){
  current=card;
  const image=card.querySelector('img');
  full.src=image.src;full.alt=image.alt;
  viewer.querySelector('span').textContent=image.alt;
  viewer.querySelector('a').href=image.src;
  if(!viewer.open)viewer.showModal();
}
function move(delta){
  const list=cards.filter(c=>!c.hidden);
  if(list.length)show(list[(list.indexOf(current)+delta+list.length)%list.length]);
}
for(const c of cards)c.querySelector('.photo').onclick=e=>{
  if(e.ctrlKey||e.metaKey||e.shiftKey)return;
  e.preventDefault();show(c);
};
document.querySelector('#prev').onclick=()=>move(-1);
document.querySelector('#next').onclick=()=>move(1);
document.querySelector('#close').onclick=()=>viewer.close();
viewer.onkeydown=e=>{if(e.key==='ArrowRight')move(1);if(e.key==='ArrowLeft')move(-1)};
viewer.onclick=e=>{if(e.target===viewer)viewer.close()};

