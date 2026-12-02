'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');

const alice=[{name:'auth_token',value:'synthetic-alice',domain:'.x.com',path:'/',secure:true,httpOnly:true,expires:1910000000,sameSite:'Lax'},
 {name:'session',value:'тест = + " &',domain:'example.test',path:'/account',secure:false,httpOnly:false}];
const bob=[{name:'auth_token',value:'synthetic-bob',domain:'.x.com',path:'/',httpOnly:true}];

function environment({source='saved',data={alice,bob},clipboard='ok',fallback=true,language='ru',warnings=[],failure='',refreshFailure='',postGate=null}={}){
 const downloads=[],copied=[],messages=[],requests=[],timers=[],urls=new Map(),nodes=new Map();let options,sequence=0,removed=0,focused=0;
 for(const selector of ['[data-cookie-import]','[name=cookie_file]','[name=cookie_input]','.cookie-json','[data-cookie-count]','[data-i18n="download"]','[data-i18n="cookies_download_txt"]','[data-i18n="cookies_copy_ads"]'])nodes.set(selector,{files:[],value:'',textContent:'',disabled:false});
 const document={documentElement:{},querySelectorAll:()=>[],addEventListener(){},dispatchEvent(){},activeElement:{focus(){focused++;}},
  body:{append(field){document.field=field;}},createElement(){return {style:{},select(){},remove(){removed++;}};},
  execCommand(command){assert.equal(command,'copy');if(fallback)copied.push(document.field.value);return fallback;}};
 const c=vm.createContext({document,CustomEvent:class{},console,Blob,
  navigator:{clipboard:clipboard==='missing'?undefined:{writeText:async text=>{if(clipboard==='denied')throw Error('denied');copied.push(text);}}},
  URL:{createObjectURL(blob){const url='blob:'+ ++sequence;urls.set(url,blob);return url;},revokeObjectURL:url=>urls.delete(url)},
  setTimeout:(fn,ms)=>timers.push({fn,ms}),$:selector=>nodes.get(selector),I:()=>'',esc:s=>String(s),
  accounts:()=>[{username:'alice',profile_name:'Alice',has_browser:source==='live'},{username:'bob'}],
  api:async(method,path,body)=>{requests.push({method,path,body});if(failure)throw Error(failure);const match=path.match(/^\/api\/accounts\/([^/]+)\/tools\/(cookies|cookies_import)$/);assert.ok(match,path);const name=decodeURIComponent(match[1]);if(method==='POST'){if(postGate)await postGate;data[name]=JSON.parse(body.cookies);return {imported:data[name].length};}if(refreshFailure&&requests.some(r=>r.method==='POST'))throw Error(refreshFailure);return {cookies:data[name]||[],source,warnings};},
  downloadURL:(url,name)=>downloads.push({blob:urls.get(url),name}),downloadJSON:(value,name)=>downloads.push({blob:new Blob([JSON.stringify(value,null,2)],{type:'application/json'}),name}),
  Dialogs:{open(value){options=value;return {body:{},el:{},error:message=>messages.push([message,'error'])};}},
  toast:(...args)=>messages.push(args),run:async fn=>{try{return await fn();}catch(error){messages.push([error.message,'error']);return null;}}});
 for(const file of ['i18n.js','profile-tools.js'])vm.runInContext(fs.readFileSync('xgenius/web/static/'+file,'utf8'),c);
 c.language=language;vm.runInContext('I18N.set(language)',c);
 return {downloads,copied,messages,requests,timers,urls,nodes,run:code=>vm.runInContext(code,c),button:label=>options.buttons.find(b=>b.label===label),get options(){return options;},get removed(){return removed;},get focused(){return focused;}};
}

test('per-profile TXT export preserves all sites and attributes from live and saved sessions',async()=>{
 for(const source of ['live','saved']){
  const e=environment({source});await e.run("ProfileTools.exportCookies('alice')");
  assert.equal(e.downloads.length,1);assert.equal(e.downloads[0].name,'cookies-alice.txt');
  assert.equal(e.downloads[0].blob.type,'text/plain;charset=utf-8');
  assert.deepEqual(JSON.parse(await e.downloads[0].blob.text()),alice);
  assert.equal(e.requests[0].path,'/api/accounts/alice/tools/cookies');
  assert.ok(!await e.downloads[0].blob.text().then(text=>text.includes('synthetic-bob')));
  e.timers.forEach(timer=>timer.fn());assert.equal(e.urls.size,0);
 }
});

test('successive profile exports stay isolated and usernames are URL encoded',async()=>{
 const e=environment({data:{alice,bob,'юзер +':bob}});
 for(const name of ['alice','bob','юзер +'])await e.run(`ProfileTools.exportCookies(${JSON.stringify(name)})`);
 assert.deepEqual(await Promise.all(e.downloads.map(async file=>JSON.parse(await file.blob.text())[0].value)),['synthetic-alice','synthetic-bob','synthetic-bob']);
 assert.equal(e.requests[2].path,'/api/accounts/%D1%8E%D0%B7%D0%B5%D1%80%20%2B/tools/cookies');
 assert.equal(e.downloads[2].name,'cookies-юзер +.txt');
});

test('direct TXT export shows partial-session warnings and reports API failures without a file',async()=>{
 const partial=environment({warnings:['Some cookies unavailable']});await partial.run("ProfileTools.exportCookies('alice')");
 assert.equal(partial.downloads.length,1);assert.deepEqual(partial.messages,[['Some cookies unavailable','warn']]);
 const failed=environment({failure:'Cookie source unavailable'});await failed.run("ProfileTools.exportCookies('alice')");
 assert.equal(failed.downloads.length,0);assert.deepEqual(failed.messages,[['Cookie source unavailable','error']]);
});

test('cookie dialog downloads TXT and copies the same JSON array in every language',async()=>{
 for(const language of ['ru','en','uk']){
  const e=environment({language});await e.run("ProfileTools.cookies('alice')");
  assert.ok(e.button('cookies_download_txt'));assert.ok(e.button('cookies_copy_ads'));
  await e.button('cookies_download_txt').onClick();await e.button('cookies_copy_ads').onClick();
  assert.deepEqual(JSON.parse(e.copied[0]),alice);
  assert.equal(await e.downloads[0].blob.text(),e.copied[0]);
  assert.equal(e.messages.at(-1)[1],'ok');
  for(const key of ['cookies_download_txt','cookies_copy_ads','cookies_ads_hint'])assert.notEqual(e.run(`t('${key}')`),key);
  await e.button('download').onClick();assert.equal(e.downloads[1].name,'cookies-alice.json');assert.deepEqual(JSON.parse(await e.downloads[1].blob.text()),alice);
 }
});

test('clipboard denial or missing API uses desktop copy fallback and restores focus',async()=>{
 for(const clipboard of ['denied','missing']){
  const e=environment({clipboard});await e.run("ProfileTools.cookies('alice')");
  assert.ok(e.button('cookies_copy_ads'));await e.button('cookies_copy_ads').onClick();
  assert.deepEqual(JSON.parse(e.copied[0]),alice);assert.equal(e.removed,1);assert.equal(e.focused,1);
 }
});

test('clipboard failure gives cookie-specific instructions and no success notification',async()=>{
 const e=environment({clipboard:'denied',fallback:false});await e.run("ProfileTools.cookies('alice')");assert.ok(e.button('cookies_copy_ads'));
 await assert.rejects(()=>e.button('cookies_copy_ads').onClick(),error=>/cookies/i.test(error.message)&&!error.message.includes('User-Agent'));
 assert.equal(e.messages.length,0);assert.equal(e.removed,1);
});

test('empty profiles cannot export or copy an empty cookie list',async()=>{
 const e=environment({data:{alice:[]}});assert.equal(typeof e.run('ProfileTools.exportCookies'),'function');await e.run("ProfileTools.exportCookies('alice')");
 assert.equal(e.downloads.length,0);assert.equal(e.messages[0][1],'error');
 await e.run("ProfileTools.cookies('alice')");
 await assert.rejects(async()=>e.button('cookies_download_txt').onClick());await assert.rejects(()=>e.button('cookies_copy_ads').onClick());
 assert.equal(e.downloads.length,0);assert.equal(e.copied.length,0);
});

test('import refreshes TXT and clipboard contents in the open cookie dialog',async()=>{
 const e=environment({data:{alice:[...alice]}});await e.run("ProfileTools.cookies('alice')");assert.ok(e.button('cookies_download_txt'));
 e.nodes.get('[name=cookie_input]').value=JSON.stringify(bob);
 await e.nodes.get('[data-cookie-import]').onclick({currentTarget:e.nodes.get('[data-cookie-import]')});
 await e.button('cookies_download_txt').onClick();await e.button('cookies_copy_ads').onClick();
 assert.deepEqual(JSON.parse(await e.downloads[0].blob.text()),bob);assert.deepEqual(JSON.parse(e.copied[0]),bob);
});


test('empty unreadable snapshots show the read failure rather than a no-cookies message',async()=>{
 const e=environment({data:{alice:[]},warnings:['Cookie database unavailable']});await e.run("ProfileTools.exportCookies('alice')");
 assert.equal(e.downloads.length,0);assert.deepEqual(e.messages,[['Cookie database unavailable','error']]);
});

test('export actions block during import and never reuse stale cookies after failed refresh',async()=>{
 let finishImport;const postGate=new Promise(resolve=>{finishImport=resolve;});
 const e=environment({data:{alice:[...alice]},refreshFailure:'Refresh unavailable',postGate});await e.run("ProfileTools.cookies('alice')");
 e.nodes.get('[name=cookie_input]').value=JSON.stringify(bob);
 const importing=e.nodes.get('[data-cookie-import]').onclick({currentTarget:e.nodes.get('[data-cookie-import]')});
 for(const key of ['download','cookies_download_txt','cookies_copy_ads']){
  assert.equal(e.nodes.get(`[data-i18n="${key}"]`).disabled,true);
  await assert.rejects(async()=>e.button(key).onClick());
 }
 finishImport();await importing;
 assert.equal(e.nodes.get('.cookie-json').value,'');
 assert.equal(e.messages.at(-1)[0],'Refresh unavailable');
 for(const key of ['download','cookies_download_txt','cookies_copy_ads']){
  assert.equal(e.nodes.get(`[data-i18n="${key}"]`).disabled,true);
  await assert.rejects(async()=>e.button(key).onClick());
 }
 assert.equal(e.downloads.length,0);assert.equal(e.copied.length,0);
});
