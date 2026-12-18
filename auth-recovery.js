// Recovery data stays in memory. Never place the bearer receipt or OTP in URLs or storage.
function mvRecoveryView(mode){
 const account=me?.id,stamp=authGeneration,pane=mode==='public'?$('#app'):$('#pane');
 if(!pane)return;
 pane.innerHTML='<main class="mv-auth-shell"><section class="mv-auth-panel"><button type="button" class="mv-auth-switch" id="rec-back">Back</button><h1 id="rec-title"></h1><p class="mv-auth-sub" id="rec-desc"></p><div id="rec-body"></div><p id="rec-feedback" role="status" aria-live="polite"></p></section></main>';
 const root=$('#rec-body'),feedback=$('#rec-feedback'),alive=()=>root.isConnected&&me?.id===account&&authGeneration===stamp;
 const el=mvAuthEl;
 const button=(text,fn)=>{const b=el('button',text,'mv-edit-secondary');b.type='button';b.onclick=fn;return b};
 const field=(form,label,type='text',value='')=>{const l=el('label',label),x=el('input');x.type=type;x.value=value;x.required=true;l.append(x);form.append(l);return x};
 const title=(a,b)=>{$('#rec-title').textContent=a;$('#rec-desc').textContent=b;root.replaceChildren();feedback.textContent=''};
 let busy=false;
 $('#rec-back').onclick=()=>{if(!busy){if(mode==='public')authView('login');else mvStatusView(false)}};
 async function run(fn){
  if(busy)return;busy=true;feedback.textContent='Working…';for(const x of root.querySelectorAll('button'))x.disabled=true;
  try{await fn();if(alive()&&feedback.textContent==='Working…')feedback.textContent=''}
  catch(e){if(alive())feedback.textContent=e.message||'Unable to complete the request. Please retry.'}
  finally{busy=false;if(alive())for(const x of root.querySelectorAll('button'))x.disabled=false}
 }
 function formSubmit(form,label,fn){const b=el('button',label,'btn');b.type='submit';form.append(b);form.onsubmit=e=>{e.preventDefault();run(fn)};root.append(form)}
 const newForm=()=>el('form','','mv-auth-form');
 let receipt=null;
 const parseReceipt=v=>{const m=/^([a-f0-9]{32})\.([a-f0-9]{64})$/.exec(v.trim());if(!m)throw Error('Enter your complete recovery receipt.');return {request_id:m[1],ticket:m[2]}};
 async function send(phone){if(!/^\+91[6-9]\d{9}$/.test(phone))throw Error('Enter +91 followed by your new 10-digit mobile number.');const c=await api('auth_otp_challenge',{purpose:'recovery'});if(!alive())return;const nonce=await mvAuthPow(c.challenge,alive);if(!alive())return;return api('auth_otp_send',{purpose:'recovery',phone,challenge:c.challenge,nonce,website:''})}
 function codeStep(phone,request,done){
  title('Verify your new phone','Enter the six-digit verification code. This verifies the number, not ownership of your old account.');
  const form=newForm(),code=field(form,'Verification code');code.inputMode='numeric';code.autocomplete='one-time-code';code.maxLength=6;code.pattern='[0-9]{6}';
  formSubmit(form,'Verify code',async()=>{const r=await api('auth_otp_verify',{purpose:'recovery',request_id:request,code:code.value});code.value='';if(alive())await done(r.grant)});
 }
 function track(){
  title('Track account recovery','Enter the private receipt in the original browser. For support, share only the first 32-character request reference.');
  const form=newForm(),input=field(form,'Private recovery receipt','text',receipt?receipt.request_id+'.'+receipt.ticket:'');input.autocomplete='off';input.spellcheck=false;input.maxLength=97;
  formSubmit(form,'Check status',async()=>{receipt=parseReceipt(input.value);const r=await api('recovery_status',receipt);if(alive())showStatus(r)});
  root.append(button('Start a new request',start));
 }
 function showStatus(r){
  const labels={pending:'Awaiting independent review',approved:'Approved — security hold',rejected:'Request closed',expired:'Request expired',completed:'Recovery complete'};
  title(labels[r.state]||'Recovery status','New-phone verification alone is not sufficient. Reviewers must independently establish account ownership.');
  if(r.state==='approved'){
   root.append(el('p','Earliest completion: '+new Date(r.ready_at*1000).toLocaleString()));
   if(Date.now()>=r.ready_at*1000)root.append(button('Verify new phone again',redeemPhone));
  }
  if(r.state==='pending'||r.state==='approved')root.append(el('p','Request expires: '+new Date(r.expires_at*1000).toLocaleString()));
  root.append(button('Refresh status',()=>run(async()=>{const x=await api('recovery_status',receipt);if(alive())showStatus(x)})),button('Back to receipt',track));
 }
 function start(){
  title('Recover your account','Use this only if you lost your registered phone. Two independent reviews and a security hold are required. Do not send identity documents or passwords through chat.');
  const form=newForm(),username=field(form,'Existing username'),phone=field(form,'New mobile number','tel','+91');username.autocapitalize='none';username.maxLength=20;phone.autocomplete='tel';
  formSubmit(form,'Send verification code',async()=>{const un=username.value.trim().replace(/[A-Z]/g,c=>c.toLowerCase()),p=phone.value.trim();if(!/^[a-z0-9_.]{3,20}$/.test(un))throw Error('Enter your username.');const r=await send(p);if(alive()&&r)codeStep(p,r.request_id,async grant=>{receipt=await api('recovery_create',{username:un,phone:p,grant});if(!alive())return;
   title('Request received','Copy your private receipt now. Keep this browser and its cookies. Share only the request reference with official support, never the full receipt or OTP.');
   root.append(el('p','Support reference: '+receipt.request_id));
   const value=el('textarea');value.readOnly=true;value.rows=4;value.className='mv-edit-input';value.value=receipt.request_id+'.'+receipt.ticket;value.setAttribute('aria-label','Private recovery receipt');
   root.append(value,button('Select receipt',()=>{value.focus();value.select()}),button('Track request',track));
  })});
  root.append(button('I already have a receipt',track));
 }
 function redeemPhone(){
  title('Verify your new number again','Use the same new number supplied in your approved request.');
  const form=newForm(),phone=field(form,'New mobile number','tel','+91');
  formSubmit(form,'Send fresh code',async()=>{const p=phone.value.trim(),r=await send(p);if(alive()&&r)codeStep(p,r.request_id,grant=>{
   title('Set a new password','Completing recovery changes your verified number and signs out all old devices.');
   const form=newForm(),pw=field(form,'New password','password'),confirm=field(form,'Confirm new password','password');pw.autocomplete=confirm.autocomplete='new-password';pw.minLength=8;pw.maxLength=72;
   formSubmit(form,'Complete recovery',async()=>{if(pw.value!==confirm.value)throw Error('Passwords do not match.');const password=pw.value;pw.value=confirm.value='';await api('recovery_redeem',{...receipt,phone:p,grant,password});receipt=null;if(alive()){title('Recovery complete','Sign in with your new password. Your previous sessions have been revoked.');root.append(button('Log in',()=>authView('login')))}});
  })});
 }
 async function loadOwner(){
  title('Pending recovery requests','If you did not request a phone change, cancel the request and secure your account.');
  const r=await api('recovery_pending');if(!alive())return;
  if(!r.items.length)root.append(el('p','No pending recovery requests.'));
  for(const item of r.items){const box=el('section','','mv-edit-section');box.append(el('h3',item.state==='approved'?'Approved request':'Pending request'),el('p','Received '+new Date(item.created*1000).toLocaleString()),el('p','Reference: '+item.id));const form=newForm(),pw=field(form,'Current password','password');pw.autocomplete='current-password';const b=el('button','Cancel recovery','btn');b.type='submit';form.append(b);form.onsubmit=e=>{e.preventDefault();run(async()=>{const password=pw.value;pw.value='';await api('recovery_cancel',{request_id:item.id,password});if(alive()){await loadOwner();feedback.textContent='Recovery cancelled.'}})};box.append(form);root.append(box)}
 }
 async function loadReviewer(){
  title('Recovery review queue','Review evidence independently using your approved offline process. A new phone OTP, public profile details or a requester claim is never sufficient. Do not enter documents or personal information here.');
  const r=await api('admin_recovery_queue');if(!alive())return;
  if(!r.items.length)root.append(el('p','No open requests.'));
  for(const item of r.items){
   const box=el('section','','mv-edit-section');box.append(el('h3','@'+item.username),el('p','Reference: '+item.id),el('p',item.state==='approved'?'Approved — security hold':Number(item.first_reviewed)?'Second review required':'First review required'));
   const form=newForm(),ref=field(form,'Private evidence reference (opaque ID only)'),pw=field(form,'Current password','password');ref.maxLength=64;ref.minLength=8;ref.pattern='[A-Za-z0-9_-]{8,64}';pw.autocomplete='current-password';
   const check=el('input');check.type='checkbox';check.required=true;const label=el('label','I independently verified ownership or established grounds for rejection using the approved process.');label.prepend(check);form.append(label);
   const approve=el('button','Approve review','btn');approve.type='submit';approve.value='approve';if(item.state!=='pending'||Number(item.reviewed_by_you))approve.hidden=true;
   const reject=el('button','Reject request','mv-edit-secondary');reject.type='submit';reject.value='reject';form.append(approve,reject);
   form.onsubmit=e=>{e.preventDefault();const decision=e.submitter?.value;if(!decision)return;run(async()=>{const password=pw.value;pw.value='';const x=await api('admin_recovery_decide',{request_id:item.id,decision,evidence_ref:ref.value,independent_verified:check.checked,password});if(alive()){await loadReviewer();feedback.textContent=x.state==='first_review'?'First review recorded. A different reviewer is required.':'Decision recorded.'}})};
   box.append(form);root.append(box);
  }
 }
 if(mode==='public'){const load=()=>run(async()=>{title('Account recovery','Checking service availability…');let p;try{p=await api('auth_config')}catch(e){if(alive())root.append(button('Retry',load));throw e}if(!alive())return;if(p.recovery_enabled)start();else{title('Account recovery unavailable','Lost-phone recovery is not enabled. Contact the official support channel.');root.append(button('Back to login',()=>authView('login')))}});root.append(button('Check availability',load));load()}
 else run(mode==='owner'?loadOwner:loadReviewer);
}
