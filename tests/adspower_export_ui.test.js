'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const source=()=>fs.readFileSync('xgenius/web/static/adspower-export.js','utf8');
function env(){
 const context=vm.createContext({console,Set,Map,document:{addEventListener(){}},
  esc:v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])),
  t:(k,v={})=>k+Object.values(v).join(' '),I:()=>'',S:{group:'Work',preferences:{}},
  accounts:()=>[],selectedNames:()=>[]});
 vm.runInContext(source(),context);
 return {context,run:code=>vm.runInContext(code,context)};
}
test('scope selection includes all pages and an exact folder, independent of filters',()=>{
 const {context,run}=env();context.rows=Array.from({length:150},(_,i)=>({username:'p'+i,group:i<100?'Work':'Other'}));
 assert.equal(run('AdsPowerExport.scopeRows(rows,"all","",[]).length'),150);
 assert.equal(run('AdsPowerExport.scopeRows(rows,"folder","Work",[]).length'),100);
 assert.equal(run('AdsPowerExport.scopeRows(rows,"selected","",["p149"]).length'),1);
});
test('checked profiles and parameters form a strict settings-only request',()=>{
 const {context,run}=env();context.rows=[{username:'a'},{username:'b'}];
 const body=JSON.parse(run('JSON.stringify(AdsPowerExport.buildRequest(rows,["b"],["name","ua"]," D:\\u005cExports "))'));
 assert.equal(body.scope,'selected');assert.deepEqual(body.usernames,['b']);assert.deepEqual(body.fields,['name','ua']);
 assert.ok(body.export_directory.endsWith('Exports'));assert.equal(body.export_directory.trim(),body.export_directory);
 assert.throws(()=>run('AdsPowerExport.buildRequest(rows,[],["name"],"folder")'),/ads_no_profiles/);
 assert.throws(()=>run('AdsPowerExport.buildRequest(rows,["a"],[],"folder")'),/ads_invalid_fields/);
 assert.throws(()=>run('AdsPowerExport.buildRequest(rows,["a"],["name"],"")'),/ads_choose_directory/);
 assert.throws(()=>run('AdsPowerExport.buildRequest(rows,["missing"],["name"],"folder")'),/ads_invalid_selection/);
});
test('profile checklist escapes display names and reflects selected state',()=>{
 const {context,run}=env();context.rows=[{username:'a',profile_name:'<img onerror=bad>'},{username:'b',profile_name:'Київ'}];
 const html=run('AdsPowerExport.profilesHTML(rows,new Set(["b"]))');
 assert.match(html,/&lt;img/);assert.doesNotMatch(html,/<img/);assert.match(html,/Київ/);
 assert.match(html,/value="b" checked/);assert.doesNotMatch(html,/value="a" checked/);
});
test('modal submits checked rows and fields then opens existing progress dialog',async()=>{
 const {context,run}=env();let config,request,shown,closed=false,bound=false;
 const controls={scope:{value:'all'},folder:{value:'Work'},list:{innerHTML:''},count:{textContent:''},
  directory:{value:'D:\\Exports'},form:{reportValidity:()=>true}};
 const scopeMap={'[name=ads_scope]':controls.scope,'[name=ads_folder]':controls.folder,'[data-ads-profiles]':controls.list,'[data-ads-count]':controls.count,'[data-ads-select]':{},'[data-ads-clear]':{},'[name=export_directory]':controls.directory,form:controls.form};
 const dialog={body:{},closed:false,close(){closed=true;},el:{isConnected:true}};
 context.accounts=()=>[{username:'a',group:'Work'},{username:'b',group:'Other'}];
 context.Dialogs={open(c){config=c;return dialog;},showJob(job){shown=job;}};
 context.WorkspaceOps={bindDestination(){bound=true;},destination:()=>controls.directory.value};
 context.$=selector=>scopeMap[selector];
 context.$$=selector=>selector.includes('ads_profile')?[{value:'b'}]:[{value:'name'},{value:'ua'}];
 context.api=async(method,url,body)=>{request={method,url,body};return {id:'job1',kind:'adspower'};};
 context.refreshJobs=async()=>{};
 run('AdsPowerExport.open([])');
 assert.ok(bound);assert.match(config.body,/ads_limitations/);assert.match(config.body,/ads_sensitive/);
 await config.buttons.find(b=>b.label==='ads_start').onClick(dialog);
 assert.equal(request.url,'/api/profiles/export/adspower');assert.deepEqual(Array.from(request.body.usernames),['b']);
 assert.deepEqual(Array.from(request.body.fields),['name','ua']);assert.equal(shown.id,'job1');assert.ok(closed);
 shown=undefined;dialog.closed=true;dialog.el.isConnected=false;
 await config.buttons.find(b=>b.label==='ads_start').onClick(dialog);
 assert.equal(shown,undefined,'Closing the submitting dialog must not reopen another modal');
});
test('bulk and context menu actions, job results and folder opening are wired',()=>{
 const app=fs.readFileSync('xgenius/web/static/app.js','utf8'),index=fs.readFileSync('xgenius/web/static/index.html','utf8');
 assert.match(app,/menuButton\('adspower'/);assert.match(app,/adspower:u=>AdsPowerExport.open\(\[u\]\)/);
 assert.match(app,/adspower:\(\)=>AdsPowerExport.open\(selectedNames\(\)\)/);
 assert.match(index,/data-tool="adspower"/);assert.match(index,/src="adspower-export.js"/);
 assert.match(app,/data-ads-open-folder/);assert.match(app,/adspower:'ads_title'/);
 assert.match(source(),/\/open-folder/);
});
test('opening export from Unfiled never defaults to all named folders',()=>{
 for(const group of ['__none__','Empty folder'])for(const hasUnfiled of [true,false]){
  const {context,run}=env(),nodes=new Map();
  context.S.group=group;context.S.data={folders:['Work','Empty folder']};context.accounts=()=>[{username:'named',group:'Work'},...(hasUnfiled?[{username:'unfiled',group:''}]:[])];
  context.Dialogs={open:()=>({body:{},closed:false})};context.WorkspaceOps={bindDestination(){}};
  context.$=selector=>{if(!nodes.has(selector))nodes.set(selector,{value:'',innerHTML:'',textContent:''});return nodes.get(selector);};context.$$=()=>[];
  run('AdsPowerExport.open([])');
  assert.equal(nodes.get('[name=ads_scope]').value,'folder');assert.equal(nodes.get('[name=ads_folder]').value,group==='__none__'?'':group);
  assert.doesNotMatch(nodes.get('[data-ads-profiles]').innerHTML,/value="named"/);
  if(hasUnfiled&&group==='__none__')assert.match(nodes.get('[data-ads-profiles]').innerHTML,/value="unfiled" checked/);
 }
});
test('all new UI and error message keys have Russian, English and Ukrainian text',()=>{
 const text=fs.readFileSync('xgenius/web/static/i18n.js','utf8');
 const keys=[...new Set([...source().matchAll(/(?:\bt\(|data-i18n=)['"](ads_[a-z_]+)['"]/g)].map(m=>m[1]))];
 for(const key of keys){const row=text.split(/\r?\n/).find(l=>l.startsWith(key+'|'));assert.ok(row,'missing '+key);assert.equal(row.split('|').length,4,key);assert.ok(row.split('|').slice(1).every(Boolean),key);}
});
