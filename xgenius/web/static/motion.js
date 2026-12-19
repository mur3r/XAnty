'use strict';
const Motion=(()=>{
 const media=typeof matchMedia==='function'?matchMedia('(prefers-reduced-motion: reduce)'):null;
 const entering=new Map(),leaving=new Map(),counts=new Map();
 const kinds=new Set(['view','dialog','menu','toast','startup','banner','progress','folder','list','count']);
 let reveal=null;
 const reduced=()=>document.documentElement?.dataset.effects==='minimal'||!!media?.matches;
 function setEffects(value){
  const level=value==='minimal'||value==='full'?value:'standard';
  if(document.documentElement.dataset.effects!==level)document.documentElement.dataset.effects=level;
  finishIfReduced();
 }
 function enter(element,kind='view',duration=0){
  if(!element||!kinds.has(kind)||reduced()||element.isConnected===false||leaving.has(element))return;
  if(entering.has(element))return;
  if(kind==='toast'&&Number.isFinite(duration)&&duration>0){
   element.style.setProperty('--motion-toast-duration',duration+'ms');
   element.classList.add('motion-timed');
  }
  const name='motion-enter-'+kind;
  let timer;
  const finish=event=>{
   if(event&&(event.target!==element||(event.animationName&&!event.animationName.startsWith('xanty-enter-'))))return;
   clearTimeout(timer);element.classList.remove(name);
   element.removeEventListener('animationend',finish);element.removeEventListener('animationcancel',finish);
   entering.delete(element);
  };
  entering.set(element,finish);element.classList.add(name);
  element.addEventListener('animationend',finish);element.addEventListener('animationcancel',finish);
  timer=setTimeout(finish,420);
 }
 function exit(element){
  if(!element||leaving.has(element))return;
  element.inert=true;element.setAttribute('aria-hidden','true');
  const immediate=reduced()||element.isConnected===false;
  if(!immediate&&typeof getComputedStyle==='function'){
   const opacity=Number(getComputedStyle(element).opacity);
   if(Number.isFinite(opacity))element.style.setProperty('--motion-exit-opacity',String(opacity));
  }
  entering.get(element)?.();
  if(immediate){element.remove();return;}
  let timer;
  const finish=event=>{
   if(event&&(event.target!==element||(event.animationName&&!event.animationName.startsWith('xanty-exit-'))))return;
   clearTimeout(timer);element.removeEventListener('animationend',finish);element.removeEventListener('animationcancel',finish);
   leaving.delete(element);element.remove();
  };
  leaving.set(element,finish);element.classList.add('motion-exit');
  element.addEventListener('animationend',finish);element.addEventListener('animationcancel',finish);
  timer=setTimeout(finish,200);
 }
 function captureProgress(root){
  const values=new Map();
  if(!root||reduced())return values;
  for(const bar of root.querySelectorAll('[data-progress-id]')){
   const value=Number.parseFloat(bar.style.width);
   if(!bar.parentElement?.classList.contains('indeterminate')&&Number.isFinite(value))values.set(bar.dataset.progressId,value);
  }
  return values;
 }
 function restoreProgress(root,values){
  if(!root||!values?.size||reduced())return;
  for(const bar of root.querySelectorAll('[data-progress-id]')){
   const previous=values.get(bar.dataset.progressId),next=Number.parseFloat(bar.style.width);
   if(!Number.isFinite(previous)||!Number.isFinite(next)||next<=previous||next>100||previous<0||bar.parentElement?.classList.contains('indeterminate'))continue;
   bar.style.setProperty('--motion-progress-from',String(previous/next));enter(bar,'progress');
  }
 }
 // Counts come from frequently replaced markup. Animate changes only, never a state refresh.
 function summary(root){
  for(const card of root.querySelectorAll('[data-stat]')){
   const number=card.querySelector('strong');
   if(!number)continue;
   const key=card.dataset.stat,next=number.textContent,previous=counts.get(key);
   counts.set(key,next);
   if(reduced()||previous===undefined||previous===next)continue;
   number.style.setProperty('--motion-count-offset',Number(next)<Number(previous)?'-6px':'6px');
   enter(number,'count');
  }
 }
 // The active button owns the highlight. Only a deliberate selection needs geometry.
 function folderChanged(previous){
  if(reduced())return;
  const root=document.querySelector('#folder-tabs'),active=root?.querySelector('.folder-tab.active');
  if(!active||active.dataset.folder===previous)return;
  const from=Array.from(root.querySelectorAll('[data-folder]')).find(button=>button.dataset.folder===previous);
  if(from){
   const offset=from.offsetTop-active.offsetTop;
   if(offset){
    active.style.setProperty('--motion-folder-offset',offset+'px');
    enter(active,'folder');
   }
  }
  enter(document.querySelector('#rows'),'list');
 }
 // Native snapshots keep the current scroll position and form values. Wait for the
 // theme update, not for its visual completion, before persisting the preference.
 function theme(button,apply){
  if(reduced()||!button||typeof document.startViewTransition!=='function')return apply();
  reveal?.skipTransition();
  const root=document.documentElement,rect=button.getBoundingClientRect();
  const x=rect.left+rect.width/2,y=rect.top+rect.height/2;
  const radius=Math.hypot(Math.max(x,root.clientWidth-x),Math.max(y,root.clientHeight-y));
  root.style.setProperty('--motion-origin',x+'px '+y+'px');
  root.style.setProperty('--motion-radius',Math.ceil(radius)+'px');
  root.classList.add('motion-theme');
  let transition;
  try{transition=document.startViewTransition(apply);}
  catch{root.classList.remove('motion-theme');return apply();}
  reveal=transition;
  const clear=()=>{
   if(reveal!==transition)return;
   reveal=null;
   root.classList.remove('motion-theme');
  };
  // A hidden or resized webview may skip the snapshots but still applies the change.
  transition.ready.catch(()=>{});
  transition.finished.then(clear,clear);
  return transition.updateCallbackDone;
 }
 function finishIfReduced(){
  if(!reduced())return;
  reveal?.skipTransition();
  for(const finish of [...entering.values()])finish();
  for(const finish of [...leaving.values()])finish();
 }
 media?.addEventListener?.('change',finishIfReduced);
 document.addEventListener('appearancechange',event=>setEffects(event.detail?.effects));
 document.addEventListener('DOMContentLoaded',()=>enter(document.querySelector('.welcome-card'),'startup'));
 return {enter,exit,reduced,captureProgress,restoreProgress,setEffects,summary,folderChanged,theme};
})();
