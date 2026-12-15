'use strict';
function showReferencedFrame(){
  if(!/^#photo-[1-9][0-9]*$/.test(location.hash)) return;
  const row=document.getElementById(location.hash.slice(1));
  if(!row || !row.matches('#history figure')) return;
  const group=row.closest('details');
  if(group) group.open=true;
  row.setAttribute('tabindex','-1');
  row.focus({preventScroll:true});
  row.scrollIntoView({block:'center'});
}
addEventListener('hashchange',showReferencedFrame);
showReferencedFrame();

(()=>{
  const box=document.querySelector('#frame-viewer');
  if(!box || typeof box.showModal!=='function')return;
  const shots=[...document.querySelectorAll('#history .stills figure')];
  let at=0;
  const choose=n=>{
    at=(n+shots.length)%shots.length;
    const row=shots[at], img=row.querySelector('img').cloneNode();
    img.loading='eager';
    img.removeAttribute('height');
    img.removeAttribute('width');
    box.querySelector('.frame-stage').replaceChildren(img);
    box.querySelector('[data-position]').textContent=(at+1)+' / '+shots.length;
    box.querySelector('[data-full]').href=img.src;
    box.querySelector('#frame-caption').textContent=row.querySelector('figcaption').lastChild.textContent;
  };
  shots.forEach((row,i)=>{
    row.querySelector('a').addEventListener('click',event=>{
      if(event.button || event.altKey || event.ctrlKey || event.shiftKey || event.metaKey)return;
      event.preventDefault();
      choose(i);box.showModal();
      box.querySelector('[data-control=close]').focus();
    });
  });
  box.addEventListener('keydown',event=>{
    if(event.key==='ArrowLeft' || event.key==='ArrowRight'){
      event.preventDefault();choose(at+(event.key==='ArrowLeft'?-1:1));
    }
  });
  box.addEventListener('click',event=>{
    const command=event.target.closest('[data-control]')?.dataset.control;
    if(command==='prev')choose(at-1);
    if(command==='next')choose(at+1);
    if(command==='close')box.close();
  });
  box.addEventListener('close',()=>box.querySelector('.frame-stage').replaceChildren());
})();
