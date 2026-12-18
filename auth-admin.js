// Lazy, server-authorized configuration UI. No secret values are returned.
function mvAdminConfigView(){
 const account=me?.id,stamp=authGeneration,pane=$('#pane');if(!pane||!me?.config_admin)return;
 pane.innerHTML='<main class="mv-auth-shell"><section class="mv-auth-panel"><button type="button" class="mv-auth-switch" id="cfg-back">Back to account status</button><h1>Authentication administration</h1><p class="mv-auth-sub">Manage availability and abuse-protection policies. Every change requires your password and is audited.</p><div id="cfg-list" class="mv-edit-content"></div><p id="cfg-feedback" role="status" aria-live="polite"></p></section></main>';
 const root=$('#cfg-list'),feedback=$('#cfg-feedback'),alive=()=>root.isConnected&&me?.id===account&&authGeneration===stamp;
 $('#cfg-back').onclick=()=>mvStatusView(false);
 const el=(tag,text,cls)=>{const node=document.createElement(tag);if(text)node.textContent=text;if(cls)node.className=cls;return node};
 let busy=false;
 function render(items){
  root.replaceChildren();for(const item of items){
   const form=el('form','','mv-edit-section mv-auth-form'),title=el('label',item.label),input=el(item.kind==='names'?'textarea':'input');input.id='cfg-'+item.key;title.htmlFor=input.id;
   if(item.kind==='flag'){input.type='checkbox';input.checked=item.value;input.style.width='24px';input.style.minHeight='24px';}
   else if(item.kind==='int'){input.type='number';input.min=String(item.min);input.max=String(item.max);input.step='1';input.value=String(item.value);input.required=true}
   else{input.rows=4;input.className='mv-edit-input';input.value=item.value.join('\n');input.placeholder='One username per line';}
   const pass=el('input');pass.type='password';pass.autocomplete='current-password';pass.placeholder='Confirm your password';pass.setAttribute('aria-label','Confirm password for '+item.label);pass.required=true;
   const save=el('button','Save setting','mv-edit-secondary');save.type='submit';
   const note=el('p',item.description,'mv-edit-help');
   const get=()=>item.kind==='flag'?input.checked:item.kind==='int'?Number(input.value):input.value.split(/[\n,]+/).map(x=>x.trim().toLowerCase()).filter(Boolean);
   const changed=()=>{save.disabled=busy||JSON.stringify(get())===JSON.stringify(item.value)||!pass.value};
   input.oninput=pass.oninput=changed;changed();
   form.append(title,note,input,pass,save);
   form.onsubmit=async e=>{e.preventDefault();if(busy||save.disabled)return;busy=true;save.disabled=true;feedback.textContent='Saving…';const password=pass.value;pass.value='';
    try{const r=await api('admin_config_save',{key:item.key,value:get(),revision:item.revision,password});if(alive()){feedback.textContent='Setting saved.';render(r.items)}}
    catch(e){if(alive())feedback.textContent=e.message+' Refresh if another administrator changed this setting.'}
    finally{busy=false;if(alive())for(const x of root.querySelectorAll('form'))x.querySelector('input[type=password]')?.dispatchEvent(new Event('input'))}
   };
   root.append(form);
  }
 }
 root.textContent='Loading configuration…';api('admin_config_list').then(r=>{if(alive())render(r.items)}).catch(e=>{if(alive()){root.textContent=e.message;const retry=el('button','Retry','mv-edit-secondary');retry.onclick=mvAdminConfigView;root.append(retry)}});
}
