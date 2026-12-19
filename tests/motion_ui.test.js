'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');

function element(){
 const classes=new Set(),events=new Map(),attributes={},properties={};
 return {isConnected:true,inert:false,style:{width:'',setProperty:(k,v)=>properties[k]=v},properties,attributes,
  classList:{add:x=>classes.add(x),remove:x=>classes.delete(x),contains:x=>classes.has(x)},
  addEventListener(k,fn){if(!events.has(k))events.set(k,new Set());events.get(k).add(fn);},
  removeEventListener(k,fn){events.get(k)?.delete(fn);},
  emit(k,target=this,animationName){for(const fn of [...events.get(k)||[]])fn({target,animationName});},
  emitEvent(k,event){for(const fn of [...events.get(k)||[]])fn(event);},scrollIntoView(){this.scrolled=true;},setAttribute(k,v){attributes[k]=v;},remove(){this.isConnected=false;},focus(){this.focused=true;},
  append(){},querySelector(){return null;},querySelectorAll(){return [];}};
}
function environment(reduced=false,dialogs=false){
 const timers=new Map(),changes=new Map();let timerId=0;
 const media={matches:reduced,addEventListener:(key,fn)=>changes.set(key,fn)};
 const body=element(),foot=element(),close=element(),modal=element(),root=element(),previous=element(),main=element(),toggle=element(),error=element(),overlays=[];
 root.append=el=>overlays.push(el);
 let overlay;
 const document={...element(),documentElement:{...element(),dataset:{},clientWidth:800,clientHeight:600},activeElement:previous,querySelector:s=>s==='#modal-root'?root:s==='#screen-main'?main:s==='#btn-sidebar-toggle'?toggle:s==='#dialog-title'&&overlays.some(el=>el.isConnected&&el.innerHTML.includes('id="dialog-title"'))?{}:null,
  createElement(tag){const el=element();if(tag==='div'){overlay=el;el.querySelector=s=>({'.modal-body':body,'.modal-foot':foot,'[data-close]':close,'.modal':modal,'[data-error]':error}[s]||null);}return el;}};
 const c=vm.createContext({document,matchMedia:()=>media,Map,Set,console,
  setTimeout:(fn,ms)=>{timers.set(++timerId,{fn,ms});return timerId;},clearTimeout:id=>timers.delete(id),
  I:()=>'',t:key=>key,esc:String,I18N:{localize(){},error:String}});
 vm.runInContext(fs.readFileSync('xgenius/web/static/motion.js','utf8'),c);
 if(dialogs)vm.runInContext(fs.readFileSync('xgenius/web/static/dialogs.js','utf8'),c);
 const run=code=>vm.runInContext(code,c);
 if(dialogs)run('globalThis.$=(s,root=document)=>root.querySelector(s);globalThis.$$=(s,root=document)=>root.querySelectorAll(s);globalThis.motionEnter=(el,kind)=>Motion.enter(el,kind);globalThis.motionExit=el=>Motion.exit(el);globalThis.closedCount=0;');
 return {c,run,timers,media,previous,main,toggle,error,getOverlay:()=>overlay,
  reduce(){media.matches=true;changes.get('change')();},
  flush(){for(const [id,task]of [...timers]){timers.delete(id);task.fn();}}};
}

test('entrances finish only on their own event, with a fallback and no layout reads',()=>{
 const e=environment();e.c.node=element();
 Object.defineProperty(e.c.node,'offsetWidth',{get(){throw Error('Layout read');}});
 e.run('Motion.enter(node,"view");Motion.enter(node,"view")');
 assert.equal(e.timers.size,1);assert.equal(e.c.node.classList.contains('motion-enter-view'),true);
 e.c.node.emit('animationend',element());assert.equal(e.timers.size,1);
 e.c.node.emit('animationend');assert.equal(e.timers.size,0);
 assert.equal(e.c.node.classList.contains('motion-enter-view'),false);
 e.run('Motion.enter(node,"view")');e.flush();assert.equal(e.timers.size,0);
});

test('exits surrender input immediately, are idempotent and remove at animation completion',()=>{
 const e=environment();e.c.node=element();e.run('Motion.enter(node,"dialog");Motion.exit(node);Motion.exit(node)');
 assert.equal(e.c.node.inert,true);assert.equal(e.c.node.attributes['aria-hidden'],'true');
 assert.equal(e.c.node.isConnected,true);assert.equal(e.timers.size,1);
 e.c.node.emit('animationcancel',e.c.node,'xanty-enter-overlay');assert.equal(e.c.node.isConnected,true);
 e.c.node.emit('animationend',e.c.node,'xanty-exit-overlay');assert.equal(e.c.node.isConnected,false);assert.equal(e.timers.size,0);
});

test('reduced motion skips entrance and removes closing elements synchronously',()=>{
 const e=environment(true);e.c.node=element();e.run('Motion.enter(node,"toast");Motion.exit(node)');
 assert.equal(e.timers.size,0);assert.equal(e.c.node.isConnected,false);
});

test('changing the system preference immediately finishes pending entrances and exits',()=>{
 const e=environment();e.c.a=element();e.c.b=element();
 e.run('Motion.enter(a,"view");Motion.exit(b)');assert.equal(e.timers.size,2);
 e.reduce();assert.equal(e.timers.size,0);assert.equal(e.c.b.isConnected,false);
 assert.equal(e.c.a.classList.contains('motion-enter-view'),false);
});

test('effect preferences preview immediately and never override system reduced motion',()=>{
 const e=environment(),doc=e.c.document;e.c.node=element();
 e.run('Motion.enter(node,"dialog")');
 doc.emitEvent('appearancechange',{detail:{effects:'minimal'}});
 assert.equal(e.timers.size,0);assert.equal(e.run('Motion.reduced()'),true);
 e.run('Motion.setEffects("unrecognized")');
 assert.equal(doc.documentElement.dataset.effects,'standard');
 assert.equal(e.run('Motion.reduced()'),false);
 e.reduce();e.run('Motion.setEffects("full")');
 assert.equal(doc.documentElement.dataset.effects,'full');
 assert.equal(e.run('Motion.reduced()'),true);
});

test('summary increments and decrements animate only actual changes through replacements',()=>{
 const e=environment();
 const render=value=>{
  const number={...element(),textContent:String(value)};
  e.c.root={querySelectorAll:()=>[{dataset:{stat:'opened'},querySelector:()=>number}]};
  e.run('Motion.summary(root)');
  return number;
 };
 render(3);render(3);assert.equal(e.timers.size,0);
 const increment=render(4);assert.equal(increment.properties['--motion-count-offset'],'6px');
 assert.equal(increment.classList.contains('motion-enter-count'),true);e.flush();
 const decrement=render(2);assert.equal(decrement.properties['--motion-count-offset'],'-6px');e.flush();
 e.run('Motion.setEffects("minimal")');render(0);assert.equal(e.timers.size,0);
 e.run('Motion.setEffects("standard")');render(0);assert.equal(e.timers.size,0);
});

test('folder highlight moves by the measured distance only on explicit visible changes',()=>{
 const e=environment(),list=element();
 const before={...element(),dataset:{folder:''},offsetTop:0};
 const after={...element(),dataset:{folder:'Папка [1]'},offsetTop:93};
 const tabs={querySelector:()=>after,querySelectorAll:()=>[before,after]};
 e.c.document.querySelector=s=>s==='#folder-tabs'?tabs:s==='#rows'?list:null;
 e.run('Motion.folderChanged("")');
 assert.equal(after.properties['--motion-folder-offset'],'-93px');
 assert.equal(after.classList.contains('motion-enter-folder'),true);
 assert.equal(list.classList.contains('motion-enter-list'),true);
 e.flush();e.run('Motion.folderChanged("Папка [1]")');assert.equal(e.timers.size,0);
 e.run('Motion.folderChanged("filtered out")');
 assert.equal(after.classList.contains('motion-enter-folder'),false);
 assert.equal(list.classList.contains('motion-enter-list'),true);
 e.reduce();e.c.document.querySelector=()=>{throw Error('Unexpected geometry lookup');};
 e.run('Motion.folderChanged("")');assert.equal(e.timers.size,0);
});

test('toast countdown follows the actual lifetime without adding cleanup timers',()=>{
 const e=environment();e.c.timed=element();e.c.persistent=element();
 e.run('Motion.enter(timed,"toast",12000);Motion.enter(timed,"toast",5000);Motion.enter(persistent,"toast",0)');
 assert.equal(e.c.timed.properties['--motion-toast-duration'],'12000ms');
 assert.equal(e.c.timed.classList.contains('motion-timed'),true);
 assert.equal(e.c.persistent.classList.contains('motion-timed'),false);
 assert.equal(e.timers.size,2);e.flush();assert.equal(e.timers.size,0);
 assert.equal(e.c.timed.classList.contains('motion-timed'),true);
});

test('theme reveals start at the control and allow persistence before animation completion',async()=>{
 const e=environment(),doc=e.c.document,root=doc.documentElement;
 let finish,skipped=0;
 e.c.trigger={getBoundingClientRect:()=>({left:10,top:550,width:40,height:40})};
 doc.startViewTransition=callback=>({
  ready:Promise.resolve(),updateCallbackDone:Promise.resolve().then(callback),
  finished:new Promise(resolve=>{finish=resolve;}),skipTransition(){skipped++;finish();}
 });
 await e.run('globalThis.calls=0;Motion.theme(trigger,()=>calls++)');
 assert.equal(e.c.calls,1);assert.equal(root.classList.contains('motion-theme'),true);
 assert.equal(root.properties['--motion-origin'],'30px 570px');
 assert.equal(root.properties['--motion-radius'],Math.ceil(Math.hypot(770,570))+'px');
 e.reduce();await Promise.resolve();
 assert.equal(skipped,1);assert.equal(root.classList.contains('motion-theme'),false);
});

test('unavailable or skipped transitions always apply the requested theme once',async()=>{
 const e=environment(),doc=e.c.document;
 e.c.trigger={getBoundingClientRect:()=>({left:0,top:0,width:32,height:32})};
 const switchTheme=()=>e.run('Motion.theme(trigger,()=>calls++)');
 e.run('globalThis.calls=0');await switchTheme();assert.equal(e.c.calls,1);
 doc.startViewTransition=()=>{throw Error('Unavailable');};
 await switchTheme();assert.equal(e.c.calls,2);
 assert.equal(doc.documentElement.classList.contains('motion-theme'),false);
 doc.startViewTransition=callback=>({
  ready:Promise.reject(Error('Snapshot skipped')),updateCallbackDone:Promise.resolve(callback()),finished:Promise.resolve()
 });
 await switchTheme();assert.equal(e.c.calls,3);
 e.reduce();e.c.trigger.getBoundingClientRect=()=>{throw Error('Unexpected geometry lookup');};
 await switchTheme();assert.equal(e.c.calls,4);
});

test('canceled entrances can restart and detached elements never queue work',()=>{
 const e=environment();e.c.node=element();e.run('Motion.enter(node,"menu")');
 e.c.node.emit('animationcancel');assert.equal(e.timers.size,0);
 e.run('Motion.enter(node,"menu")');assert.equal(e.timers.size,1);e.flush();
 e.c.node.isConnected=false;e.run('Motion.enter(node,"menu")');assert.equal(e.timers.size,0);
});

test('progress preserves visible fill through replacement without frames or geometry reads',()=>{
 const e=environment(),old=element(),next=element();old.dataset={progressId:'job-a'};next.dataset={progressId:'job-a'};
 old.style.width='20%';next.style.width='50%';e.c.root={querySelectorAll:()=>[old]};
 e.c.values=e.run('Motion.captureProgress(root)');e.c.root={querySelectorAll:()=>[next]};
 e.run('Motion.restoreProgress(root,values)');
 assert.equal(next.properties['--motion-progress-from'],'0.4');
 assert.equal(next.classList.contains('motion-enter-progress'),true);
 assert.equal(next.style.width,'50%');e.flush();
});

test('progress skips resets, indeterminate states, new jobs and reduced motion',()=>{
 for(const [before,after,id,indeterminate]of [[50,10,'a',false],[20,40,'b',false],[20,40,'a',true]]){
  const e=environment(),bar=element();bar.dataset={progressId:'a'};bar.style.width=before+'%';
  e.c.root={querySelectorAll:()=>[bar]};e.c.values=e.run('Motion.captureProgress(root)');
  bar.style.width=after+'%';bar.dataset.progressId=id;bar.parentElement={classList:{contains:()=>indeterminate}};
  e.run('Motion.restoreProgress(root,values)');assert.equal(e.timers.size,0);
 }
 const e=environment(true);e.c.root={querySelectorAll(){throw Error('Unnecessary traversal');}};
 assert.equal(e.run('Motion.captureProgress(root).size'),0);
});

test('modal close notifies callers and restores focus before visual removal',()=>{
 const e=environment(false,true);
 e.run('globalThis.d=Dialogs.open({title:"test",body:"",onClose:()=>closedCount++});d.close();d.close()');
 assert.equal(e.run('closedCount'),1);assert.equal(e.run('d.closed'),true);
 assert.equal(e.run('d.el.isConnected&&!d.closed'),false);
 assert.equal(e.previous.focused,true);assert.equal(e.getOverlay().inert,true);
 assert.equal(e.getOverlay().isConnected,true);e.flush();assert.equal(e.getOverlay().isConnected,false);
});

test('motion styles honor reduced motion and avoid table row entrance animations',()=>{
 const css=fs.readFileSync('xgenius/web/static/motion.css','utf8');
 assert.match(css,/@media\s*\(prefers-reduced-motion:reduce\)/);
 assert.match(css,/animation:\s*none\s*!important/);assert.match(css,/transition:\s*none\s*!important/);
 assert.doesNotMatch(css,/\.profiles-table\s+tr[^{}]*\{[^}]*animation:/);
 for(const duration of ['150ms','180ms','160ms','220ms'])assert.ok(css.includes(duration));
 assert.doesNotMatch(css,/@keyframes[^}]*\{[^}]*\b(?:height|width|top|left|filter|box-shadow):/);
});

test('closing during entrance starts from current opacity instead of flashing at full opacity',()=>{
 const e=environment();e.c.node=element();e.c.getComputedStyle=()=>({opacity:'0.63'});
 e.run('Motion.enter(node,"dialog");Motion.exit(node)');
 assert.equal(e.c.node.properties['--motion-exit-opacity'],'0.63');assert.equal(e.c.node.inert,true);
 e.flush();
});

test('nested dialogs isolate the background, retain unique labels and restore the previous layer',()=>{
 const e=environment(false,true);
 e.run('globalThis.first=Dialogs.open({title:"first",body:""});globalThis.second=Dialogs.open({title:"second",body:""})');
 assert.equal(e.main.inert,true);assert.equal(e.run('first.el.inert'),true);assert.equal(e.run('second.el.inert'),false);
 assert.match(e.run('first.el.innerHTML'),/id="dialog-title"/);
 assert.match(e.run('second.el.innerHTML'),/aria-labelledby="dialog-title-1"/);
 e.run('second.close()');assert.equal(e.run('first.el.inert'),false);assert.equal(e.main.inert,true);
 e.run('first.close()');assert.equal(e.main.inert,false);e.flush();
});
test('modal forms prevent implicit navigation and errors become visible and focusable',()=>{
 const e=environment(false,true);e.run('globalThis.d=Dialogs.open({title:"folder",body:"<form></form>"})');
 let prevented=false;e.getOverlay().emitEvent('submit',{preventDefault(){prevented=true;}});
 assert.equal(prevented,true);e.run('d.error("Validation failed")');
 assert.equal(e.error.textContent,'Validation failed');assert.equal(e.error.scrolled,true);assert.equal(e.error.focused,true);
 assert.equal(e.error.attributes.tabindex,'-1');e.run('d.close()');e.flush();
});
test('closing a dialog opened from collapsed navigation restores a visible fallback',()=>{
 const e=environment(false,true);e.run('globalThis.d=Dialogs.open({title:"folder",body:""})');
 e.previous.getClientRects=()=>[];e.run('d.close()');assert.equal(e.toggle.focused,true);e.flush();
});

test('late dialog errors cannot steal keyboard focus after the dialog was closed',()=>{
 const e=environment(false,true);e.run('globalThis.d=Dialogs.open({title:"test",body:""});d.close();d.error("Late response")');
 assert.notEqual(e.error.focused,true);assert.notEqual(e.error.textContent,'Late response');e.flush();
});
