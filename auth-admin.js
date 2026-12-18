// Lazy, server-authorized configuration UI. No secret values are returned.
function mvAdminConfigView(){
 const account=me?.id,stamp=authGeneration,pane=$('#pane');if(!pane||!me?.config_admin)return;
 pane.innerHTML='<main class="mv-auth-shell"><section class="mv-auth-panel"><button type="button" class="mv-auth-switch" id="cfg-back">Back to account status</button><h1>Authentication administration</h1><p class="mv-auth-sub">Manage service availability and abuse protection. Changes require password confirmation and are audited.</p><div id="cfg-list"></div><p id="cfg-feedback" role="status" aria-live="polite"></p><button type="button" class="mv-edit-secondary" id="cfg-reload">Refresh configuration</button></section></main>';
 const root=$('#cfg-list'),feedback=$('#cfg-feedback'),reload=$('#cfg-reload'),back=$('#cfg-back'),alive=()=>root.isConnected&&me?.id===account&&authGeneration===stamp;
 const el=(tag,text,cls)=>{const node=document.createElement(tag);if(text)node.textContent=text;if(cls)node.className=cls;return node};
 let busy=false,selected='',seq=0;
 back.onclick=()=>{if(!busy)mvStatusView(false)};
 function render(items){
  root.replaceChildren();const form=el('form','','mv-edit-section mv-auth-form'),label=el('label','Choose a setting'),select=el('select','','mv-edit-input');
  select.id='cfg-key';label.htmlFor=select.id;
  for(const [name,kind] of [['Service availability','flag'],['Security and usage limits','int'],['Username protection','names']]){
   const group=el('optgroup');group.label=name;
   for(const item of items.filter(x=>x.kind===kind)){const option=el('option',item.label);option.value=item.key;group.append(option)}
   if(group.children.length)select.append(group);
  }
  select.value=selected||items[0]?.key||'';if(!select.value)select.selectedIndex=0;
  const editor=el('div','','mv-auth-form'),pass=el('input'),passLabel=el('label','Current password'),save=el('button','Save setting','btn');
  pass.id='cfg-password';passLabel.htmlFor=pass.id;pass.type='password';pass.autocomplete='current-password';pass.required=true;save.type='submit';
  form.append(label,select,editor,passLabel,pass,save);root.append(form);
  let current,input,get;
  function changed(){save.disabled=busy||!pass.value||!current||JSON.stringify(get())===JSON.stringify(current.value);}
  function choose(){
   selected=select.value;current=items.find(x=>x.key===selected);pass.value='';editor.replaceChildren();if(!current)return;
   const fieldLabel=el('label',current.label),desc=el('p',current.description,'mv-edit-help'),valueLabel=el('p','Current: '+(current.kind==='flag'?(current.value?'Enabled':'Paused'):current.kind==='names'?(current.value.length+' custom names'):String(current.value)),'mv-edit-help');
   input=el(current.kind==='flag'?'select':current.kind==='names'?'textarea':'input','','mv-edit-input');input.id='cfg-value';fieldLabel.htmlFor=input.id;
   if(current.kind==='flag'){for(const [value,name] of [['true','Enabled'],['false','Paused']]){const o=el('option',name);o.value=value;input.append(o)}input.value=String(current.value)}
   else if(current.kind==='int'){input.type='number';input.min=String(current.min);input.max=String(current.max);input.step='1';input.value=String(current.value);input.required=true}
   else{input.rows=6;input.value=current.value.join('\n');input.placeholder='One username per line';}
   get=()=>current.kind==='flag'?input.value==='true':current.kind==='int'?Number(input.value):input.value.split(/[\n,]+/).map(x=>x.trim().toLowerCase()).filter(Boolean);
   editor.append(desc,valueLabel,fieldLabel,input);input.oninput=input.onchange=changed;changed();
  }
  select.onchange=choose;pass.oninput=changed;choose();
  form.onsubmit=async e=>{e.preventDefault();if(busy||save.disabled)return;busy=true;select.disabled=input.disabled=save.disabled=reload.disabled=back.disabled=true;
   feedback.textContent='Saving…';const password=pass.value;pass.value='';
   try{const r=await api('admin_config_save',{key:current.key,value:get(),revision:current.revision,password});if(alive()){feedback.textContent='Setting saved.';render(r.items)}}
   catch(e){if(alive())feedback.textContent=e.message+' Refresh if another administrator changed this setting.'}
   finally{busy=false;if(alive()){reload.disabled=back.disabled=false;select.disabled=input.disabled=false;changed();}}
  };
 }
 async function load(){if(busy)return;const ticket=++seq;busy=true;reload.disabled=true;root.textContent='Loading configuration…';feedback.textContent='';
  try{const r=await api('admin_config_list');if(alive()&&ticket===seq){busy=false;render(r.items)}}
  catch(e){if(alive()&&ticket===seq){root.textContent='Configuration unavailable.';feedback.textContent=e.message}}
  finally{if(alive()&&ticket===seq){busy=false;reload.disabled=false}}
 }
 reload.onclick=load;load();
}
