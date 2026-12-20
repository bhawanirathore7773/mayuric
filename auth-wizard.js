// Load the vendor SDK only on an explicitly requested widget flow, once per page.
let mvMsg91Script=null;
function mvLoadMsg91(){
 if(mvMsg91Script)return mvMsg91Script;
 const urls=['https://verify.msg91.com/otp-provider.js','https://verify.phone91.com/otp-provider.js'];
 mvMsg91Script=new Promise((resolve,reject)=>{
  const attempt=i=>{
   if(i===urls.length){reject(Error('Could not load phone verification. Please retry.'));return}
   const script=document.createElement('script');script.src=urls[i];script.async=true;
   let done=false;const finish=ok=>{if(done)return;done=true;clearTimeout(timer);script.onload=script.onerror=null;
    if(ok&&typeof window.initSendOTP==='function')resolve();else{script.remove();attempt(i+1)}};
   const timer=setTimeout(()=>finish(false),12000);script.onload=()=>finish(true);script.onerror=()=>finish(false);document.head.append(script);
  };attempt(0);
 }).catch(e=>{mvMsg91Script=null;throw e});
 return mvMsg91Script;
}
function mvMsg91AccessToken(data){
 const token=typeof data==='string'?data:data?.['access-token']||data?.message;
 return typeof token==='string'&&token.length<=8192&&/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token)?token:null;
}
async function mvMsg91Popup(config,phone,expires,current,onStatus){
 await mvLoadMsg91();
 if(!current())throw Error('Verification cancelled.');
 if(Date.now()>=expires)throw Error('Verification expired. Request a new code.');
 return new Promise((resolve,reject)=>{
  let instance=null,settled=false,timer=null;
  const remove=()=>{try{if(instance?.instanceId&&typeof window.destroyOTPWidget==='function')window.destroyOTPWidget(instance.instanceId)}catch{}};
  const finish=(error,token)=>{if(settled)return;settled=true;clearInterval(timer);queueMicrotask(remove);error?reject(error):resolve(token)};
  timer=setInterval(()=>{if(!current())finish(Error('Verification cancelled.'));else if(Date.now()>=expires)finish(Error('Verification expired. Request a new code.'))},250);
  try{
   instance=window.initSendOTP({widgetId:config.widgetId,tokenAuth:config.tokenAuth,identifier:phone.slice(1),exposeMethods:false,
    success:data=>{if(!current()||Date.now()>=expires)return finish(Error('Verification expired or cancelled.'));const token=mvMsg91AccessToken(data);finish(token?null:Error('Invalid verification response. Request a new code.'),token)},
    failure:error=>{
     if(settled)return;
     const reason=typeof error==='string'?error:typeof error?.message==='string'?error.message:'';
     const configMissing=typeof instance?.getWidgetData==='function'&&!instance.getWidgetData();
     if(error?.closeByUser||/cancelled/i.test(reason)){
      finish(Error('Verification cancelled. You can request a new code.'));
     }else if(configMissing||/initializ|failed to load widget|widget configuration|widget (?:not found|unavailable|disabled)|token (?:invalid|missing|expired)|invalid token/i.test(reason)){
      finish(Error('Could not open phone verification. Try again when the timer ends.'));
     }else if(/expired/i.test(reason)){
      finish(Error('Verification expired. Request a new code.'));
     }else{
      onStatus('Could not complete verification. Check the popup and retry, or close it to start again.');
     }
    }
   });
   if(instance===null)finish(Error('Could not open verification. Please retry.'));
  }catch{finish(Error('Could not open verification. Please retry.'))}
 });
}
function mvRenderAuthWizard(mode,onClose){
const attach=mode==='attach',signup=mode==='signup',otpLogin=mode==='otp-login',purpose=signup?'signup':attach?'attach':otpLogin?'login':'reset',account=me?.id,generation=authGeneration,app=attach?$('#pane'):$('#app');
if(!app)return;
let stored={};if(signup){try{stored=JSON.parse(sessionStorage.getItem('mv-signup-draft-v1')||'{}')||{}}catch{}}
const draft={username:typeof stored.username==='string'?stored.username:'',name:typeof stored.name==='string'?stored.name:'',dob:typeof stored.dob==='string'?stored.dob:'',phone:'',grant:'',request:'',password:''};
let policy=null,step=signup?0:1,busy=false,popupOpen=false,seq=0,abort=null,timer=0,resendUntil=0,webotp=null,usernameAvailable=null;
const root=document.createElement('main');root.className='mv-auth-shell mv-wizard';app.replaceChildren(root);
const routeHash=location.hash;
const alive=()=>root.isConnected&&account===me?.id&&generation===authGeneration&&(!attach||location.hash===routeHash);
const close=onClose??(()=>attach?myProfile():authView('login'));
const saveDraft=()=>{if(signup){try{sessionStorage.setItem('mv-signup-draft-v1',JSON.stringify({username:draft.username,name:draft.name,dob:draft.dob}))}catch{}}};
const clearDraft=()=>{if(signup){try{sessionStorage.removeItem('mv-signup-draft-v1')}catch{}}};
const names=mvNameCheck(root,draft,alive,saveDraft,v=>usernameAvailable=v);
const cancel=()=>{seq++;clearInterval(timer);names.stop();abort?.abort();webotp?.abort();draft.password=draft.grant='';close()};
function message(text,kind=''){const e=root.querySelector('#mv-wiz-status');if(e){e.textContent=text;e.className='mv-auth-error '+kind}}
const masked=()=>'+91 ••••• ••'+draft.phone.slice(-3);
function setBusy(v,label){busy=v;const b=root.querySelector('#mv-wiz-next'),back=root.querySelector('#mv-wiz-back');if(b){b.disabled=v;b.textContent=label||b.dataset.label}if(back)back.disabled=v;countdown()}
const useWidget=()=>Boolean(policy?.msg91_widget&&(signup||attach||otpLogin));
async function action(fn,label){if(busy)return;const n=++seq;setBusy(true,label);message('');try{await fn(()=>alive()&&seq===n)}catch(e){if(alive()&&seq===n)message(e.message||'Something went wrong. Try again.')}finally{if(alive()&&seq===n)setBusy(false)}}
function countdown(){
 if(!alive()){clearInterval(timer);return}
 const remaining=Math.max(0,Math.ceil((resendUntil-Date.now())/1000));
 const resend=root.querySelector('#mv-wiz-resend');
 if(resend){
  resend.disabled=busy||remaining>0;
  resend.textContent=remaining?'Resend code in '+remaining+'s':'Resend code';
 }
 if(step===2&&draft.expiry&&Date.now()>=draft.expiry){
  root.querySelector('#mv-wiz-next').disabled=true;
  if(!busy)message('This code has expired. Tap Resend code for a new one.');
 }
 if(step!==1)return;
 const popup=root.querySelector('#mv-wiz-popup');
 if(popup){
  popup.hidden=!useWidget();
  popup.disabled=busy||remaining>0;
 }
 const next=root.querySelector('#mv-wiz-next');
 if(next&&!busy){
  next.disabled=remaining>0;
  next.textContent=remaining?'Try again in '+remaining+'s':next.dataset.label;
 }
}
function bindPassword(input){mvAuthToggle(input,root.querySelector('#mv-wiz-show'))}
async function sendCode(current,requestPopup=false){
if(!policy?.phone_enabled||signup&&!policy.signup_enabled||attach&&!policy.attach_enabled||otpLogin&&!policy.msg91_widget?.login_enabled||!signup&&!attach&&!otpLogin&&!policy.reset_enabled)throw Error('This service is temporarily unavailable. Please try again later.');
const widget=useWidget()&&(!attach||requestPopup);
if(widget){
 await mvLoadMsg91();
 if(!current())return;
}
const c=await api('auth_otp_challenge',{purpose});if(!current())return;
const nonce=await mvAuthPow(c.challenge,current);if(!current())return;
let r;
try{
 r=await api('auth_otp_send',{purpose,phone:draft.phone,challenge:c.challenge,nonce,website:'',...(widget?{widget_web:true}:purpose==='reset'?{identify:true}:{})});
}catch(error){
 if(current()&&error.status===429&&error.retryAfter>0){
  resendUntil=Date.now()+Math.min(error.retryAfter,86400)*1000;
 }
 throw error;
}
if(!current())return;
draft.expiry=Date.now()+Number(r.expires_in||300)*1000;draft.request=r.request_id;draft.grant='';resendUntil=Date.now()+Number(r.resend_after||30)*1000;
if(widget){
 const expires=Date.now()+Number(r.expires_in||300)*1000;
 setBusy(true,'Opening verification…');message('Complete OTP verification in the popup.','neutral');
 let token;
 popupOpen=true;
 try{
  token=await mvMsg91Popup(policy.msg91_widget,draft.phone,expires,current,t=>{if(current())message(t)});
 }catch(error){
  if(attach&&/Could not open/.test(error.message)){
   throw Error('The popup could not open. Choose “Send code by SMS” when the timer ends.');
  }
  throw error;
 }finally{
  popupOpen=false;
 }
 if(!current())return;setBusy(true,'Verifying…');
 const result=await api('auth_otp_verify',{purpose,request_id:draft.request,access_token:token});
 if(!current())return;draft.grant=result.grant;
 if(otpLogin){await api('auth_widget_login',{phone:draft.phone,grant:draft.grant});if(current()){draft.grant='';broadcastAuthChange('login');await boot()}return}
 step=3;render();return;
}
step=2;render();message(attach?'SMS requested. Enter the latest six-digit code.':r.message,'neutral');
}
async function verify(code,current){
const r=await api('auth_otp_verify',{purpose,request_id:draft.request,code});if(!current())return;
draft.grant=r.grant;draft.account=r.account;if(r.account)draft.username=r.account.username;step=3;render();
}
function codeValue(){return [...root.querySelectorAll('.mv-otp-box')].map(x=>x.value).join('')}
function codeSubmit(){if(draft.expiry&&Date.now()>=draft.expiry)return countdown();const code=codeValue();if(!/^\d{6}$/.test(code)){message('Enter the six-digit code.');return}action(current=>verify(code,current),'Verifying…')}
function render(){
if(!alive())return;busy=false;clearInterval(timer);names.stop();webotp?.abort();const total=signup?4:otpLogin?1:3,index=signup?step+(step<2?1:0):step;
const heading=step===0?'Choose a username':step===1?(signup?'Add a recovery phone':attach?'Add your phone':otpLogin?'Log in with OTP':'Find your account'):step===2?'Enter your code':step===3?(signup?'Tell us about yourself':attach?'Confirm your password':'Create a new password'):'Review and continue';
const desc=step===0?'This is how people find you on Mayuric.':step===1?(signup?'Optional. You can add it in Edit profile later. Until then, password reset by SMS is unavailable.':attach?'Enter the mobile number you want to add.':'Enter your linked mobile number.'):step===2?'Enter the latest code for '+masked()+'.':step===3?(signup?'A few details to personalize and protect your account.':attach?'Enter your current password to save the verified number.':'Choose a secure password.'): 'Review the policies before creating your account.';
let body='',label=step===1?(attach?'Send code by SMS':'Send code'):step===2?'Verify code':step===4?'Create account':step===3&&!signup?(attach?'Verify and save phone':'Reset password'):'Continue';
const pwMarkup='<label for="wiz-pass">'+(attach?'Current password':'Password')+'</label><div class="mv-auth-password"><input id="wiz-pass" name="password" type="password" autocomplete="'+(attach?'current-password':'new-password')+'" placeholder="'+(attach?'Your current password':'At least 8 characters')+'" required><button type="button" id="mv-wiz-show" aria-label="Show password" aria-pressed="false">Show</button></div>';
const rulesMarkup='<meter id="mv-strength" min="0" max="4" value="0" aria-label="Password strength"></meter><div class="mv-password-rules">'+['8–72 bytes','Letters and numbers','Not a common password','Does not contain username or phone'].map((t,i)=>'<p data-rule="'+i+'"><span>○</span> '+t+'</p>').join('')+'</div>';
if(step===0)body='<label for="wiz-user">Username</label><input id="wiz-user" aria-describedby="wiz-name-state" name="username" autocomplete="username" autocapitalize="none" autocorrect="off" spellcheck="false" maxlength="20" value="'+E(draft.username)+'" placeholder="Choose a username" required><p id="wiz-name-state" role="status" aria-live="polite"></p><div id="wiz-suggestions"></div>';
if(step===1)body='<label for="wiz-phone">Mobile number</label><div class="mv-phone-field"><span>🇮🇳 +91</span><input id="wiz-phone" name="phone" type="tel" inputmode="numeric" autocomplete="tel-national" maxlength="18" placeholder="10-digit number" value="'+E(draft.phone.slice(3))+'" required></div><p class="mv-auth-sub">'+(signup||attach?'Your number is used for account security and recovery.':otpLogin?'Only a previously verified phone can log in.':'Verify this number by SMS to see whether an account is linked.')+'</p>';
if(step===2)body='<div class="mv-otp-group" role="group" aria-label="Six digit verification code">'+Array.from({length:6},(_,i)=>'<input class="mv-otp-box" aria-label="Digit '+(i+1)+'" inputmode="numeric" autocomplete="'+(i===0?'one-time-code':'off')+'" maxlength="6" type="text">').join('')+'</div><div class="mv-wiz-actions"><button type="button" id="mv-wiz-resend" class="mv-auth-switch">Resend code</button><button type="button" id="mv-wiz-change" class="mv-auth-switch">Change number</button></div>';
if(step===3)body=(signup?'<label for="wiz-name">Full name</label><input id="wiz-name" name="name" autocomplete="name" maxlength="40" value="'+E(draft.name)+'" required><label for="wiz-dob">Date of birth</label><input id="wiz-dob" type="date" name="dob" autocomplete="bday" value="'+E(draft.dob)+'" required><p class="mv-auth-sub">Your date of birth is used to check age eligibility.</p>':'')+pwMarkup+(attach?'':rulesMarkup);
if(step===4)body='<div class="mv-wiz-consent"><p>We collect your account details, optional phone and date of birth to create and secure your account. Review the privacy notice for your rights and choices.</p><div id="wiz-policies"></div><label><input id="wiz-consent" type="checkbox" required> I accept the Terms and Community Guidelines and acknowledge the Privacy notice.</label></div>';
root.innerHTML='<section class="mv-auth-panel mv-wiz-panel"><header class="mv-wiz-head"><button type="button" class="mv-edit-circle" id="mv-wiz-back" aria-label="Back">'+ic(BK)+'</button><strong>Mayuric</strong><small>Step '+Math.min(total,index)+' of '+total+'</small></header><div class="mv-wiz-progress" role="progressbar" aria-label="Progress" aria-valuemin="0" aria-valuemax="'+total+'" aria-valuenow="'+Math.min(total,index)+'">'+Array.from({length:total},(_,i)=>'<span class="'+(i<index?'on':'')+'"></span>').join('')+'</div><h1>'+heading+'</h1><p class="mv-auth-sub">'+desc+'</p><form class="mv-auth-form" id="mv-wiz-form">'+body+'<p class="mv-auth-error" id="mv-wiz-status" role="status" aria-live="polite"></p><button class="btn mv-auth-submit" id="mv-wiz-next" data-label="'+label+'" type="submit">'+label+'</button></form><button type="button" class="mv-auth-switch" id="mv-wiz-cancel">'+(attach?'Cancel':'Back to login')+'</button></section>';
const q=s=>root.querySelector(s);
if(signup&&step===1)mvOptionalPhone(root,()=>{if(!busy){draft.skip=true;draft.phone=draft.grant='';step=3;render()}});
if(step===3&&draft.account)q('.mv-auth-sub').textContent='Reset password for '+draft.account.name+' (@'+draft.account.username+')';

if(attach&&step===1){
 const popup=document.createElement('button');
 popup.type='submit';
 popup.id='mv-wiz-popup';
 popup.className='mv-auth-switch';
 popup.textContent='Use verification popup';
 popup.hidden=!useWidget();
 q('#mv-wiz-form').append(popup);
}
q('#mv-wiz-cancel').onclick=()=>{if(!busy||popupOpen)cancel()};
q('#mv-wiz-back').onclick=()=>{if(busy)return;if(step===0||step===1&&!signup)return cancel();if(step===1)step=0;else if(step===2||step===3){draft.grant=draft.password='';step=1}else if(step===4){draft.password='';step=3}render()};
if(step===0){const u=q('#wiz-user');u.oninput=()=>{u.value=u.value.replace(/[A-Z]/g,c=>c.toLowerCase());names.checkName()};if(u.value)names.checkName()}
if(step===1){q('#wiz-phone').oninput=e=>{e.target.value=e.target.value.replace(/\D/g,'').replace(/^91(?=\d{10}$)/,'').slice(0,10)};timer=setInterval(countdown,250);countdown()}
if(step===2){const boxes=[...root.querySelectorAll('.mv-otp-box')];
const distribute=(value,i)=>{const digits=value.replace(/\D/g,'').slice(0,6);for(let j=0;j<digits.length&&i+j<6;j++)boxes[i+j].value=digits[j];boxes[Math.min(5,i+digits.length)].focus();if(/^\d{6}$/.test(codeValue()))codeSubmit()};
boxes.forEach((b,i)=>{b.oninput=()=>{const v=b.value;b.value='';if(v)distribute(v,i)};b.onpaste=e=>{e.preventDefault();distribute(e.clipboardData.getData('text'),0)};b.onkeydown=e=>{if(e.key==='Backspace'&&!b.value&&i>0){boxes[i-1].value='';boxes[i-1].focus()}}});
q('#mv-wiz-change').onclick=()=>{if(!busy){draft.grant='';step=1;render()}};q('#mv-wiz-resend').onclick=()=>{if(!busy&&Date.now()>=resendUntil)action(sendCode,'Sending…')};timer=setInterval(countdown,250);countdown();
if('OTPCredential' in window&&navigator.credentials){webotp=new AbortController();navigator.credentials.get({otp:{transport:['sms']},signal:webotp.signal}).then(r=>{if(alive()&&step===2&&r?.code)distribute(r.code,0)}).catch(()=>{})}
}
if(step===3){const p=q('#wiz-pass');bindPassword(p);if(!attach){p.oninput=()=>mvStrength(p.value,draft,root);mvStrength('',draft,root)}if(signup){q('#wiz-name').oninput=e=>{draft.name=e.target.value;saveDraft()};q('#wiz-dob').oninput=e=>{draft.dob=e.target.value;saveDraft()}}}
if(step===4){const p=q('#wiz-policies');for(const [k,v] of Object.entries(policy?.urls||{})){if(!v)continue;const a=document.createElement('a');a.href=v;a.target='_blank';a.rel='noopener noreferrer';a.textContent=({terms:'Terms',privacy:'Privacy notice',guidelines:'Community Guidelines'})[k];p.append(a)}}
q('#mv-wiz-form').onsubmit=e=>{e.preventDefault();if(busy)return;
if(step===0){const v=q('#wiz-user').value,rule=mvUsernameRule(v);if(rule||usernameAvailable===false)return message(rule||'Choose another username.');draft.username=v;saveDraft();step=1;render();return}
if(step===1){
 if(Date.now()<resendUntil)return;
 const v=q('#wiz-phone').value;
 if(!/^[6-9]\d{9}$/.test(v))return message('Enter a valid 10-digit Indian mobile number.');
 const popup=attach&&e.submitter?.id==='mv-wiz-popup';
 draft.skip=false;draft.phone='+91'+v;
 action(current=>sendCode(current,popup),attach&&!popup?'Sending SMS…':'Preparing verification…');
 return;
}
if(step===2)return codeSubmit();
if(step===3){const pw=q('#wiz-pass').value;if(!attach&&!mvPasswordRules(pw,draft).every(Boolean))return message('Complete the password requirements.');
if(signup){draft.name=q('#wiz-name').value.trim();draft.dob=q('#wiz-dob').value;const d=new Date(draft.dob+'T00:00:00Z'),now=new Date(),min=policy?.min_age||18;let age=now.getUTCFullYear()-d.getUTCFullYear();if(now.getUTCMonth()<d.getUTCMonth()||now.getUTCMonth()===d.getUTCMonth()&&now.getUTCDate()<d.getUTCDate())age--;if(!draft.name||!Number.isFinite(age)||age<min)return message('Mayuric is currently available to people aged '+min+' and older.');draft.password=pw;saveDraft();step=4;render();return}
action(async current=>{await api(attach?'auth_phone_attach':'auth_password_reset',{phone:draft.phone,grant:draft.grant,password:pw});if(!current())return;draft.grant=draft.password='';if(attach){me.phone_verified=true;close();toast('Phone verified')}else{broadcastAuthChange('login');await boot();toast('Password updated. Other sessions signed out.')}},attach?'Saving…':'Resetting…');return}
if(step===4){if(!policy?.signup_enabled)return message('Account creation is temporarily unavailable.');if(!q('#wiz-consent').checked)return message('Review and accept the policies to continue.');
action(async current=>{const phone=await mvSignupPhone(draft,current);if(!current())return;await api('signup',{username:draft.username,name:draft.name,dob:draft.dob,password:draft.password,...phone,consent:true,consent_version:policy.consent_version});if(!current())return;draft.password=draft.grant='';clearDraft();broadcastAuthChange('login');await boot();toast('Welcome to Mayuric!')},'Creating account…')}
};
}
render();api('auth_config').then(p=>{if(alive()){policy=p;if(!p.phone_enabled||signup&&!p.signup_enabled||attach&&!p.attach_enabled||otpLogin&&!p.msg91_widget?.login_enabled)message('This service is temporarily unavailable. Please try again later.');countdown()}}).catch(()=>{if(alive())message('Could not load account settings. Try again.')});
}

