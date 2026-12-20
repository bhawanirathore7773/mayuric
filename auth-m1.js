function mvAuthToggle(input,button){button.onclick=()=>{const visible=input.type==='password';input.type=visible?'text':'password';button.textContent=visible?'Hide':'Show';button.setAttribute('aria-pressed',String(visible));button.setAttribute('aria-label',visible?'Hide password':'Show password')}}
function mvAuthEl(tag,text,cls){const n=document.createElement(tag);if(text)n.textContent=text;if(cls)n.className=cls;return n}
function mvAuthView(mode='login'){
if(mode==='recovery')return mvOpenRecovery('public');
if(mode==='signup'||mode==='reset'||mode==='otp-login')return mvAuthWizard(mode);
const app=$('#app');app.innerHTML='<main class="mv-auth-shell"><section class="mv-auth-panel"><header class="mv-auth-brand"><span class="mv-auth-logo">'+ic(C)+'</span><strong>Mayuric</strong></header><h1>Welcome back</h1><p class="mv-auth-sub">Log in to connect with your people.</p><form id="af" class="mv-auth-form"><label for="authuser">Username or verified phone</label><input id="authuser" name="username" autocomplete="username" autocapitalize="none" autocorrect="off" spellcheck="false" maxlength="20" required placeholder="Username or +91 mobile number"><label for="authpass">Password</label><div class="mv-auth-password"><input id="authpass" name="password" type="password" autocomplete="current-password" required placeholder="Your password"><button type="button" id="authshow" aria-label="Show password" aria-pressed="false">Show</button></div><p id="authcaps" hidden>Caps Lock is on.</p><button type="button" class="mv-auth-switch mv-auth-forgot" id="authforgot">Forgot password?</button><p class="mv-auth-error" id="autherror" role="status" aria-live="polite"></p><button type="submit" class="btn mv-auth-submit" id="ab">Log in</button></form><footer class="mv-auth-footer"><span>New here?</span><button type="button" class="mv-auth-switch" id="sw">Create new account</button></footer></section></main>';
const form=$('#af'),user=$('#authuser'),pass=$('#authpass'),show=$('#authshow'),button=$('#ab'),error=$('#autherror'),caps=$('#authcaps');
let busy=false,countdown=0;const alive=()=>form.isConnected&&!me;
mvAuthToggle(pass,show);
pass.onkeydown=pass.onkeyup=e=>{caps.hidden=!e.getModifierState?.('CapsLock')};pass.onblur=()=>caps.hidden=true;
user.oninput=()=>{const pos=user.selectionStart;user.value=user.value.toLowerCase();user.setSelectionRange(pos,pos);if(!countdown)error.textContent=''};
$('#sw').onclick=()=>{if(!busy){clearInterval(countdown);authView('signup')}};
$('#authforgot').onclick=()=>{if(!busy){clearInterval(countdown);authView('reset')}};
const lost=document.createElement('button');lost.type='button';lost.className='mv-auth-switch';lost.textContent='Lost access to your phone?';lost.onclick=()=>{if(!busy){clearInterval(countdown);authView('recovery')}};form.after(lost);
api('auth_config').then(p=>{if(alive()&&p.phone_enabled&&p.msg91_widget?.login_enabled){const otp=document.createElement('button');otp.type='button';otp.className='mv-auth-switch';otp.textContent='Log in with OTP';otp.onclick=()=>{if(!busy){clearInterval(countdown);authView('otp-login')}};form.after(otp)}}).catch(()=>{});
form.onsubmit=async e=>{e.preventDefault();if(busy||countdown)return;busy=true;button.disabled=true;button.textContent='Logging in…';error.textContent='';
try{const data=Object.fromEntries(new FormData(form));try{await api('login',data)}catch(e){if(e.status!==403||!e.challenge)throw e;button.textContent='Security check…';const nonce=await mvAuthPow(e.challenge,alive);if(!alive())return;button.textContent='Logging in…';await api('login',{...data,challenge:e.challenge,nonce})}broadcastAuthChange('login');await boot()}
catch(x){if(alive()){error.textContent=x.message;if(x.status===429&&x.retryAfter>0){const until=Date.now()+Math.min(x.retryAfter,86400)*1000;const tick=()=>{if(!alive()){clearInterval(countdown);countdown=0;return}const left=Math.max(0,Math.ceil((until-Date.now())/1000));if(!left){clearInterval(countdown);countdown=0;button.disabled=busy;button.textContent='Log in';error.textContent='You can try again now.'}else{button.disabled=true;button.textContent='Try again in '+left+'s'}};countdown=setInterval(tick,1000);tick()}}}
finally{busy=false;if(alive()&&!countdown){button.disabled=false;button.textContent='Log in'}}};
}
async function mvAuthPow(challenge,alive){
if(!crypto.subtle)throw Error('Secure connection required for phone verification.');
const enc=new TextEncoder();for(let i=0;i<1000000;i+=64){if(!alive())throw Error('Cancelled');
const hashes=await Promise.all(Array.from({length:64},(_,j)=>crypto.subtle.digest('SHA-256',enc.encode(challenge+':'+(i+j)))));
for(let j=0;j<hashes.length;j++){const a=new Uint8Array(hashes[j]);if(a[0]===0&&a[1]<4)return String(i+j)}}
throw Error('Could not complete security check. Please retry.');
}
function mvPhoneAttachView(){
 const account=me?.id,generation=authGeneration,routeHash=location.hash;
 const returnHash=routeHash==='#/edit/phone/home'?'#/home':'#/edit/security';
 const close=()=>{
  if(me?.id===account&&generation===authGeneration&&location.hash===routeHash){
   location.replace(returnHash);
  }
 };
 if(!account||!me.phone_available||me.phone_verified){
  close();
  return;
 }
 mvAuthWizard('attach',close);
}

let mvWizardModule;
function mvAuthWizard(mode,onClose){
const account=me?.id,generation=authGeneration,app=mode==='attach'?$('#pane'):$('#app');if(!app)return;
const marker=document.createElement('div');marker.className='empty';marker.setAttribute('role','status');marker.textContent='Loading verification…';app.replaceChildren(marker);
const routeHash=location.hash;
const current=()=>marker.isConnected&&account===me?.id&&generation===authGeneration&&(mode!=='attach'||location.hash===routeHash);
if(!mvWizardModule)mvWizardModule=new Promise((resolve,reject)=>{const s=document.createElement('script');s.src='auth-wizard.js?v=4';s.async=true;s.onload=()=>typeof mvRenderAuthWizard==='function'?resolve():reject(Error('Verification unavailable.'));s.onerror=()=>{s.remove();reject(Error('Could not load verification.'))};document.head.append(s)}).catch(e=>{mvWizardModule=null;throw e});
mvWizardModule.then(()=>{if(current())mvRenderAuthWizard(mode,onClose)}).catch(e=>{if(current()){marker.textContent=e.message;const b=document.createElement('button');b.type='button';b.className='btn';b.textContent='Retry';b.onclick=()=>mvAuthWizard(mode,onClose);marker.append(b);const back=document.createElement('button');back.type='button';back.textContent='Back';back.onclick=onClose??(()=>mode==='attach'?myProfile():authView('login'));marker.append(back)}});
}


function mvDeviceView(){
const account=me?.id,stamp=authGeneration,k=rt,pane=$('#pane');
pane.innerHTML=mvEditHeader('Logged-in devices','<button type="button" id="mv-dev-back" class="mv-edit-circle" aria-label="Back">'+ic(BK)+'</button>')+'<section class="mv-edit-scroll"><div class="mv-edit-content"><div class="mv-edit-section-heading"><h2>Where you are logged in</h2><p>Review active sessions. If you do not recognize a device, sign it out.</p></div><div id="mv-dev-items" class="mv-edit-section" aria-live="polite"></div><details class="mv-edit-password"><summary><span class="mv-edit-row-text"><span class="mv-edit-row-label">Log out of all devices</span><span class="mv-edit-row-hint">Includes this device. Use your password to confirm.</span></span><span class="mv-edit-row-chevron">'+ic(mvEditChevron)+'</span></summary><form class="mv-edit-form" id="mv-dev-all"><label class="mv-edit-label" for="mv-dev-password">Current password</label><input id="mv-dev-password" class="mv-edit-input" type="password" autocomplete="current-password" required><button class="mv-edit-secondary" type="submit" value="logout">Log out everywhere</button><button class="mv-edit-primary" type="submit" value="secure">Log out everywhere &amp; reset password</button><p id="mv-dev-error" class="mv-edit-status bad" role="status"></p></form></details></div></section>';
const root=$('#mv-dev-items'),alive=()=>root.isConnected&&me?.id===account&&authGeneration===stamp&&rt===k;let busy=false;
$('#mv-dev-back').onclick=()=>{if(!busy)myProfile()};if(location.hash==='#/edit/devices/secure')$('#mv-dev-all').closest('details').open=true;
const add=(tag,text,cls)=>{const e=document.createElement(tag);e.textContent=text;if(cls)e.className=cls;return e};
async function load(){root.replaceChildren(add('p','Loading active devices…','mv-edit-help'));try{const r=await api('auth_sessions');if(!alive())return;root.replaceChildren();for(const s of r.items||[]){const row=add('div','','mv-username-row'),info=add('div','','mv-edit-row-text');info.append(add('strong',s.label),add('span',s.current_device?'This device':Number(s.last_seen)>0?'Last active '+new Date(Number(s.last_seen)*1000).toLocaleString():'Last activity unavailable','mv-edit-row-hint'));row.append(info);if(!s.current_device){const b=add('button','Log out','mv-dev-logout');b.type='button';b.onclick=async()=>{if(busy)return;busy=true;b.disabled=true;try{await api('auth_session_revoke',{id:s.id});if(alive()){toast('Device signed out');await load()}}catch(e){if(alive()){toast(e.message);b.disabled=false}}finally{busy=false}};row.append(b)}root.append(row)}if(!root.children.length)root.append(add('p','No active devices found.','mv-edit-help'))}catch(e){if(alive()){root.replaceChildren(add('p',e.message,'mv-edit-help'));const retry=add('button','Retry','mv-edit-secondary');retry.onclick=load;root.append(retry)}}}
$('#mv-dev-all').onsubmit=async e=>{e.preventDefault();if(busy)return;const form=e.currentTarget,b=form.querySelector('button'),input=form.querySelector('input'),recover=e.submitter?.value==='secure';busy=true;for(const x of form.querySelectorAll('button'))x.disabled=true;try{await api('auth_sessions_revoke_all',{password:input.value});if(alive()){input.value='';broadcastAuthChange('logout');authGeneration++;window.MVPosts?.logout();me=null;await clearStoryDrafts();if(recover){try{sessionStorage.setItem('mv-secure-recovery','1')}catch{}}history.replaceState(null,'',location.pathname);location.reload()}}catch(e){if(alive())$('#mv-dev-error').textContent=e.message}finally{busy=false;if(alive())for(const x of form.querySelectorAll('button'))x.disabled=false}};
load();
}

let mvStatusModule;
function mvStatusView(blocked){
const account=me?.id,stamp=authGeneration,ticket=rt;
const current=()=>me?.id===account&&authGeneration===stamp&&rt===ticket&&(blocked||location.hash==='#/edit/status');
if(!mvStatusModule)mvStatusModule=new Promise((resolve,reject)=>{const s=document.createElement('script');s.src='auth-status.js?v=5';s.onload=resolve;s.onerror=()=>{s.remove();reject(Error('Account updates unavailable. Try again.'))};document.head.append(s)}).catch(e=>{mvStatusModule=null;throw e});
mvStatusModule.then(()=>{if(current())mvRenderStatusView(blocked)}).catch(e=>{if(current()){const root=blocked?$('#app'):$('#pane');root.innerHTML='<div class="empty"><p>'+E(e.message)+'</p><button type="button" class="btn" id="mv-status-retry">Retry</button></div>';$('#mv-status-retry').onclick=()=>mvStatusView(blocked)}});
}

let mvRecoveryModule;
function mvOpenRecovery(mode){
const account=me?.id,stamp=authGeneration,ticket=rt,root=mode==='public'?$('#app'):$('#pane');
if(!root)return;const current=()=>me?.id===account&&authGeneration===stamp&&rt===ticket&&root.isConnected;
root.innerHTML='<div class="empty">Loading recovery…</div>';
if(!mvRecoveryModule)mvRecoveryModule=new Promise((resolve,reject)=>{const s=document.createElement('script');s.src='auth-recovery.js?v=4';s.onload=resolve;s.onerror=()=>{s.remove();reject(Error('Could not load recovery.'))};document.head.append(s)}).catch(e=>{mvRecoveryModule=null;throw e});
mvRecoveryModule.then(()=>{if(current())mvRecoveryView(mode)}).catch(e=>{if(current()){root.textContent=e.message;const b=document.createElement('button');b.textContent='Go back';b.onclick=()=>mode==='public'?authView('login'):mvStatusView(false);root.append(b)}});
}


function mvPasswordRules(v,draft){return [v.length>=8&&new TextEncoder().encode(v).length<=72,/[a-z]/i.test(v)&&/[0-9]/.test(v),!['password123','password','12345678','qwerty123','admin123','welcome123','mayuric123','letmein123','iloveyou','123456789'].includes(v.toLowerCase())&&v.length>0,(!draft.username||!v.toLowerCase().includes(draft.username))&&(!draft.phone||!v.includes(draft.phone.slice(-10)))&&v.length>0]}
function mvStrength(v,draft,root){const a=mvPasswordRules(v,draft),bar=root.querySelector('#mv-strength');if(bar){bar.value=a.filter(Boolean).length;root.querySelectorAll('[data-rule]').forEach((e,i)=>{e.classList.toggle('good',a[i]);e.querySelector('span').textContent=a[i]?'✓':'○'})}}
function mvNameCheck(root,draft,alive,saveDraft,onState){
let checkSeq=0,checkTimer,checkController;const cache=new Map();
function selectUsername(value){draft.username=value;saveDraft();const e=root.querySelector('#wiz-user');if(e)e.value=value;checkName()}
function checkName(){const input=root.querySelector('#wiz-user'),state=root.querySelector('#wiz-name-state'),suggest=root.querySelector('#wiz-suggestions');if(!input)return;
clearTimeout(checkTimer);checkController?.abort();const n=++checkSeq,v=input.value;draft.username=v;saveDraft();onState(null);suggest.replaceChildren();const rule=mvUsernameRule(v);state.className='';state.textContent='';
if(!v)return;if(rule){state.className='bad';state.textContent=rule;return}
const paint=r=>{onState(r.available);state.className=r.available?'good':'bad';state.textContent=r.available?'✓ @'+v+' is available':r.reason||'Username unavailable';suggest.replaceChildren();for(const x of r.suggestions||[]){const b=document.createElement('button');b.type='button';b.textContent='@'+x;b.onclick=()=>selectUsername(x);suggest.append(b)}};
if(cache.has(v))return paint(cache.get(v));state.textContent='Checking availability…';checkTimer=setTimeout(async()=>{checkController=new AbortController();try{const r=await api('auth_user_check&u='+encodeURIComponent(v),null,null,checkController.signal);if(!alive()||n!==checkSeq||input.value!==v)return;cache.set(v,r);paint(r)}catch(e){if(alive()&&n===checkSeq){state.textContent=e.status===429?'Slow down a little…':'Could not check. We will confirm when you continue.'}}},150);
}
return {checkName,stop(){clearTimeout(checkTimer);checkSeq++;checkController?.abort()}};
}
async function mvSignupPhone(draft,current){
 if(!draft.skip)return {phone:draft.phone,grant:draft.grant};
 const {challenge}=await api('auth_otp_challenge',{purpose:'signup'});
 const nonce=await mvAuthPow(challenge,current);
 return {skip_phone:true,challenge,nonce};
}
function mvOptionalPhone(root,skip){
 const b=document.createElement('button');
 b.type='button';b.className='mv-auth-switch';b.textContent='Skip for now';
 b.onclick=skip;root.querySelector('form').append(b);
}
