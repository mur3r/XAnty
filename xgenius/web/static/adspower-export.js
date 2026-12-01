'use strict';
const AdsPowerExport=(()=>{
 let active=null;
 const fields=['name','remark','tab','proxy','proxyurl','ua','resolution'];
 const labels={name:'name',remark:'notes',tab:'ads_tabs',proxy:'proxy',proxyurl:'proxy_rotation_url',ua:'ua_title',resolution:'ads_resolution'};
 function scopeRows(rows,scope,folder,names){const selected=new Set(names);return rows.filter(a=>scope==='all'||(scope==='folder'?(a.group||'')===folder:selected.has(a.username)));}
 function buildRequest(rows,names,parameters,directory){
  if(!names.length)throw Error(t('ads_no_profiles'));
  const known=new Set(rows.map(a=>a.username));if(names.some(n=>!known.has(n)))throw Error(t('ads_invalid_selection'));
  if(!parameters.length||parameters.some(f=>!fields.includes(f)))throw Error(t('ads_invalid_fields'));
  if(!directory.trim())throw Error(t('ads_choose_directory'));
  return {scope:'selected',usernames:[...new Set(names)],fields:parameters,export_directory:directory.trim()};
 }
 function profilesHTML(rows,chosen){return rows.map(a=>`<label class="check ads-profile"><input type="checkbox" name="ads_profile" value="${esc(a.username)}" ${chosen.has(a.username)?'checked':''}><span>${esc(a.profile_name||a.dolphin_name||a.username)}</span><small>${esc(a.group||t('unfiled'))}</small></label>`).join('')||`<p class="hint" data-i18n="ads_no_profiles">${t('ads_no_profiles')}</p>`;}
 function count(d){const n=$$('[name=ads_profile]:checked',d.body).length;$('[data-ads-count]',d.body).textContent=t('ads_selected_count',{n});}
 function localize(){if(active&&!active.closed)count(active);}
 function open(names=selectedNames()){
  const rows=accounts().slice(),initial=new Set(names),activeFolder=S.group==='__none__'?'':S.group||'';
  const folders=[...new Set(['',...(S.data?.folders||[]),...rows.map(a=>a.group||''),activeFolder])].sort();
  const option=(value,key)=>`<option value="${value}" data-i18n="${key}">${t(key)}</option>`;
  const scope=names.length?'selected':S.group?'folder':'all';
  const d=Dialogs.open({title:'ads_title',icon:'download',wide:true,onClose:()=>{if(active===d)active=null;},body:`
   <p data-i18n="ads_intro">${t('ads_intro')}</p><form>
   <div class="grid2"><label class="field"><span data-i18n="ads_scope">${t('ads_scope')}</span><select name="ads_scope">${option('selected','ads_scope_selected')}${option('all','ads_scope_all')}${option('folder','ads_scope_folder')}</select></label>
   <label class="field"><span data-i18n="folder">${t('folder')}</span><select name="ads_folder">${folders.map(f=>`<option value="${esc(f)}">${esc(f||t('unfiled'))}</option>`).join('')}</select></label></div>
   <div class="ops-buttons"><button type="button" class="text-button" data-ads-select data-i18n="ads_select_all">${t('ads_select_all')}</button><button type="button" class="text-button" data-ads-clear data-i18n="clear_selection">${t('clear_selection')}</button><strong class="spacer ads-count" data-ads-count role="status" aria-live="polite"></strong></div>
   <div class="ads-profiles" data-ads-profiles role="group" aria-label="${esc(t('profiles'))}"></div>
   <fieldset class="ads-fields"><legend data-i18n="ads_parameters">${t('ads_parameters')}</legend><div class="grid2">${fields.map(f=>`<label class="check"><input type="checkbox" name="ads_field" value="${f}" checked><span data-i18n="${labels[f]}">${t(labels[f])}</span><code>${f==='proxy'?'proxytype + proxy':f}</code></label>`).join('')}</div></fieldset>
   <p class="hint" data-i18n="ads_resolution_hint">${t('ads_resolution_hint')}</p>
   <div class="notice warning" data-i18n="ads_limitations">${t('ads_limitations')}</div>
   <p class="hint" data-i18n="ads_auth">${t('ads_auth')}</p><p class="hint" data-i18n="ads_sensitive">${t('ads_sensitive')}</p>
   <label class="field"><span data-i18n="ads_directory">${t('ads_directory')}</span><div class="export-directory"><input name="export_directory" type="text" value="${esc(S.preferences?.export_directory||'')}" required maxlength="4096" autocomplete="off"><button type="button" class="btn" data-pick-export-directory data-i18n="choose_folder">${t('choose_folder')}</button></div></label></form>`,
   buttons:[{label:'cancel',kind:'ghost',onClick:d=>d.close()},{label:'ads_start',kind:'primary',onClick:async d=>{
    if(!$('form',d.body).reportValidity())return;
    const body=buildRequest(rows,$$('[name=ads_profile]:checked',d.body).map(e=>e.value),$$('[name=ads_field]:checked',d.body).map(e=>e.value),WorkspaceOps.destination(d));
    const job=await api('POST','/api/profiles/export/adspower',body);
    if(!d.closed&&d.el.isConnected){d.close();Dialogs.showJob(job);}await refreshJobs();
   }}]});
  active=d;WorkspaceOps.bindDestination(d);
  $('[name=ads_scope]',d.body).value=scope;
  $('[name=ads_folder]',d.body).value=activeFolder;
  const render=()=>{const scope=$('[name=ads_scope]',d.body).value,folder=$('[name=ads_folder]',d.body).value,visible=scopeRows(rows,scope,folder,names);$('[name=ads_folder]',d.body).disabled=scope!=='folder';$('[data-ads-profiles]',d.body).innerHTML=profilesHTML(visible,scope==='selected'?initial:new Set(visible.map(a=>a.username)));count(d);};
  $('[name=ads_scope]',d.body).onchange=render;$('[name=ads_folder]',d.body).onchange=render;
  $('[data-ads-profiles]',d.body).onchange=()=>count(d);
  $('[data-ads-select]',d.body).onclick=()=>{$$('[name=ads_profile]',d.body).forEach(e=>e.checked=true);count(d);};
  $('[data-ads-clear]',d.body).onclick=()=>{$$('[name=ads_profile]',d.body).forEach(e=>e.checked=false);count(d);};
  render();return d;
 }
 document.addEventListener('click',event=>{const button=event.target.closest('[data-ads-open-folder]');if(button)run(()=>api('POST',`/api/jobs/${encodeURIComponent(button.dataset.adsOpenFolder)}/open-folder`,{}));});
 return {open,localize,scopeRows,profilesHTML,buildRequest};
})();
