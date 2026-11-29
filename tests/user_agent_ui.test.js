'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');

function environment(language='ru',mode='auto'){
 const messages=[],requests=[],nodes=new Map();
 for(const selector of ['[name=user_agent_mode]','[name=user_agent]','[data-ua-status]','[data-ua-generate]','[data-ua-copy]']){
  nodes.set(selector,{value:'',textContent:'',innerHTML:'',disabled:false,attrs:{},classList:{toggle(){}},setAttribute(k,v){this.attrs[k]=v;}});
 }
 nodes.get('[name=user_agent_mode]').value=mode;
 const document={documentElement:{},addEventListener(){},dispatchEvent(){},querySelectorAll:()=>[]};
 const c=vm.createContext({document,CustomEvent:class{},console,messages,
  $:selector=>nodes.get(selector),I:()=>'<svg></svg>',
  api:()=>new Promise((resolve,reject)=>requests.push({resolve,reject})),
  toast:(...args)=>messages.push(args),run:async fn=>{try{return await fn();}catch(error){messages.push([error.message,'error']);return null;}}});
 for(const name of ['i18n.js','profile-tools.js'])vm.runInContext(fs.readFileSync('xgenius/web/static/'+name,'utf8'),c);
 c.language=language;c.dialog={body:{},closed:false};
 vm.runInContext('I18N.set(language);ProfileTools.bindUserAgent(dialog);',c);
 return {c,nodes,messages,requests,run:s=>vm.runInContext(s,c),flush:()=>new Promise(resolve=>setImmediate(resolve))};
}
const identity=version=>({available:true,browser_version:version,user_agent:'Mozilla/5.0 Chrome/'+version.split('.')[0]+'.0.0.0',error:''});

test('automatic generation shows progress and explains an unchanged result in all three languages',async()=>{
 for(const language of ['ru','en','uk']){
  const e=environment(language),button=e.nodes.get('[data-ua-generate]'),status=e.nodes.get('[data-ua-status]');
  assert.equal(button.disabled,true);e.requests.shift().resolve(identity('151.0.1.2'));await e.flush();
  assert.equal(button.disabled,false);const before=e.nodes.get('[name=user_agent]').value;
  const pending=button.onclick();assert.equal(button.disabled,true);assert.equal(button.attrs['aria-busy'],'true');
  assert.equal(status.textContent,e.run('t("ua_generating")'));
  e.requests.shift().resolve(identity('151.0.1.2'));await pending;
  assert.equal(e.nodes.get('[name=user_agent]').value,before);
  assert.equal(status.textContent,e.run('t("ua_generated_unchanged",{version:"151.0.1.2"})'));
  assert.equal(e.messages[0][1],'ok');assert.equal(button.disabled,false);
 }
});

test('switching Chromium versions refreshes the displayed UA and reports a changed result',async()=>{
 const e=environment();e.requests.shift().resolve(identity('151.0.1.2'));await e.flush();
 const pending=e.nodes.get('[data-ua-generate]').onclick();e.requests.shift().resolve(identity('152.0.2.3'));await pending;
 assert.equal(e.nodes.get('[name=user_agent]').value,identity('152.0.2.3').user_agent);
 assert.equal(e.nodes.get('[data-ua-status]').textContent,e.run('t("ua_generated",{version:"152.0.2.3"})'));
});

test('a patch update within the same major version can correctly keep the same UA',async()=>{
 const e=environment();e.requests.shift().resolve(identity('151.0.1.2'));await e.flush();
 const pending=e.nodes.get('[data-ua-generate]').onclick();e.requests.shift().resolve(identity('151.0.9.10'));await pending;
 assert.equal(e.nodes.get('[data-ua-status]').textContent,e.run('t("ua_generated_unchanged",{version:"151.0.9.10"})'));
});

test('failed generation has a visible error and never reports success or keeps an obsolete automatic value',async()=>{
 const e=environment();e.requests.shift().resolve(identity('151.0.1.2'));await e.flush();
 const pending=e.nodes.get('[data-ua-generate]').onclick();
 e.requests.shift().resolve({available:false,user_agent:'',error:'The Chromium version is unavailable. Install or select a compatible browser first.'});await pending;
 assert.equal(e.nodes.get('[name=user_agent]').value,'');assert.equal(e.nodes.get('[data-ua-copy]').disabled,true);
 assert.equal(e.messages[0][1],'error');assert.notEqual(e.nodes.get('[data-ua-status]').textContent,'');
});

test('double clicks share one request and closed dialogs receive no late success feedback',async()=>{
 const e=environment();e.requests.shift().resolve(identity('151.0.1.2'));await e.flush();
 const button=e.nodes.get('[data-ua-generate]'),one=button.onclick(),two=button.onclick();
 assert.equal(e.requests.length,1);e.c.dialog.closed=true;e.requests.shift().resolve(identity('152.0.1.2'));
 await Promise.all([one,two]);assert.equal(e.messages.length,0);
 assert.equal(e.nodes.get('[name=user_agent]').value,identity('151.0.1.2').user_agent);
});

test('initial preview does not overwrite a manually stored UA',async()=>{
 const e=environment('ru','manual');e.nodes.get('[name=user_agent]').value='saved manual value';
 e.requests.shift().resolve(identity('151.0.1.2'));await e.flush();
 assert.equal(e.nodes.get('[name=user_agent]').value,'saved manual value');
 assert.equal(e.nodes.get('[name=user_agent]').readOnly,false);
});
