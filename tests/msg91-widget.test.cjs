const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
const source=fs.readFileSync(require('node:path').join(__dirname,'../auth-wizard.js'),'utf8');
function harness({failFirst=false,onInit=()=>{},neverLoad=false,widgetReady=true}={}){
 const scripts=[];let initialized=0,destroyed=0,last;
 const win={destroyOTPWidget(id){assert.equal(id,'instance');destroyed++}};
 const document={createElement(){return {remove(){this.removed=true}}},head:{append(script){scripts.push(script);queueMicrotask(()=>{if(neverLoad)return;if(failFirst&&scripts.length===1){script.onerror();return}win.initSendOTP=config=>{initialized++;last=config;onInit(config);return {instanceId:'instance',getWidgetData(){return widgetReady?{}:null}}};script.onload()})}}};
 const context=vm.createContext({window:win,document,Error,Date,Promise,setTimeout,clearTimeout,setInterval,clearInterval,queueMicrotask});
 vm.runInContext(source,context);
 return {context,scripts,get initialized(){return initialized},get destroyed(){return destroyed},get config(){return last}};
}
const cfg={widgetId:'fixture-widget',tokenAuth:'fixture-public-token'};
test('fallback loads once, initializes default UI once per popup, and passes country code without plus',async()=>{
 const h=harness({failFirst:true,onInit:c=>queueMicrotask(()=>c.success({message:'header.payload.signature'}))});
 const value=await h.context.mvMsg91Popup(cfg,'+919876543210',Date.now()+10000,()=>true,()=>{});
 assert.equal(value,'header.payload.signature');assert.equal(h.initialized,1);assert.equal(h.destroyed,1);
 assert.deepEqual(h.scripts.map(x=>x.src),['https://verify.msg91.com/otp-provider.js','https://verify.phone91.com/otp-provider.js']);
 assert.equal(h.config.identifier,'919876543210');assert.equal(h.config.exposeMethods,false);assert.equal(h.config.tokenAuth,cfg.tokenAuth);assert.equal(h.config.authkey,undefined);
 await h.context.mvMsg91Popup(cfg,'+919876543210',Date.now()+10000,()=>true,()=>{});assert.equal(h.scripts.length,2);assert.equal(h.initialized,2);
});
test('close, expiry, invalid token and stale route fail closed',async()=>{
 for(const [signal,message] of [
  [c=>c.failure({closeByUser:true}),/cancelled/],
  [c=>c.failure({message:'Verification Expired'}),/expired/],
  [c=>c.success({message:'not-a-jwt'}),/Invalid verification/]
 ]){
  const h=harness({onInit:c=>queueMicrotask(()=>signal(c))});
  await assert.rejects(h.context.mvMsg91Popup(cfg,'+919876543210',Date.now()+10000,()=>true,()=>{}),message);
  assert.equal(h.destroyed,1);
 }
 let alive=true;const h=harness({onInit:c=>queueMicrotask(()=>{alive=false;c.success({message:'header.payload.signature'})})});
 await assert.rejects(h.context.mvMsg91Popup(cfg,'+919876543210',Date.now()+10000,()=>alive,()=>{}),/expired or cancelled/);
});
test('recoverable OTP error stays in provider popup; token resolves once',async()=>{
 const messages=[];const h=harness({onInit:c=>queueMicrotask(()=>{c.failure({message:'Invalid code'});c.success({'access-token':'header.payload.signature'});c.success({message:'another.token.value'})})});
 assert.equal(await h.context.mvMsg91Popup(cfg,'+919876543210',Date.now()+10000,()=>true,text=>messages.push(text)),'header.payload.signature');
 assert.equal(messages.length,1);assert.equal(h.destroyed,1);
});

test('configuration failure closes the widget and allows a fresh popup after retry',async()=>{
 let ready=false;
 const h=harness({widgetReady:false,onInit:c=>queueMicrotask(()=>{
  if(ready)c.success({message:'header.payload.signature'});
  else c.failure({status:403,message:'Request failed',error:{type:'error'}});
 })});
 await assert.rejects(h.context.mvMsg91Popup(cfg,'+919876543210',Date.now()+10000,()=>true,()=>{}),/Could not open phone verification/);
 assert.equal(h.destroyed,1);
 ready=true;
 assert.equal(await h.context.mvMsg91Popup(cfg,'+919876543210',Date.now()+10000,()=>true,()=>{}),'header.payload.signature');
 assert.equal(h.initialized,2);
 assert.equal(h.scripts.length,1);
});

test('widget load error is terminal even if the SDK already received configuration',async()=>{
 const h=harness({onInit:c=>queueMicrotask(()=>c.failure({message:'Failed to load widget. Please try again.'}))});
 await assert.rejects(h.context.mvMsg91Popup(cfg,'+919876543210',Date.now()+10000,()=>true,()=>{}),/Could not open phone verification/);
 assert.equal(h.destroyed,1);
});

test('home and profile routes open phone entry directly and return to their source',async()=>{
 const html=fs.readFileSync(require('node:path').join(__dirname,'../index.html'),'utf8');
 const open=html.slice(html.indexOf('function mvOpenPhoneAttach('),html.indexOf('function shell('));
 const auth=fs.readFileSync(require('node:path').join(__dirname,'../auth-m1.js'),'utf8');
 const view=auth.slice(auth.indexOf('function mvPhoneAttachView('),auth.indexOf('let mvWizardModule;'));
 assert.ok(/data-add-phone\]'\)\.onclick=[^\n]*location\.hash='#\/edit\/phone\/home'/.test(html));
 assert.match(html,/attachBtn\.onclick=[^\n]*location\.hash='#\/edit\/phone'/);
 assert.match(html,/else if\(v==='edit'&&x==='phone'\)mvOpenPhoneAttach\(\)/);
 for(const [hash,returnHash] of [
  ['#/edit/phone/home','#/home'],
  ['#/edit/phone','#/edit/security']
 ]){
  const calls=[],pane={innerHTML:''};
  const location={hash,replace(target){calls.push(target)}};
  const context=vm.createContext({
   me:{id:9,phone_available:true,phone_verified:false},authGeneration:1,rt:2,location,
   $:selector=>{assert.equal(selector,'#pane');return pane},
   mvLoadAuth:()=>Promise.resolve(),
   mvAuthWizard:(mode,close)=>{calls.push(mode);close()}
  });
  vm.runInContext(open+view,context);
  context.mvOpenPhoneAttach();
  await Promise.resolve();
  assert.deepEqual(calls,['attach',returnHash]);
 }
});

test('Add Phone sends and resends via the server unless the popup is selected',async()=>{
 const code=source.slice(source.indexOf('async function sendCode('),source.indexOf('async function verify(code'));
 const calls=[];
 const context=vm.createContext({
  policy:{phone_enabled:true,attach_enabled:true,msg91_widget:cfg},
  attach:true,signup:false,otpLogin:false,purpose:'attach',
  draft:{phone:'+919876543210'},useWidget:()=>true,
  mvAuthPow:async()=> '123',render(){},message(){},setBusy(){},
  mvLoadMsg91:async()=>calls.push(['load']),
  mvMsg91Popup:async()=> 'header.payload.signature',
  api:async(action,data)=>{
   calls.push([action,data]);
   if(action==='auth_otp_challenge')return {challenge:'challenge'};
   if(action==='auth_otp_send')return {request_id:'req',resend_after:30,expires_in:300};
   if(action==='auth_otp_verify')return {grant:'test-grant'};
   assert.fail(action);
  }
 });
 vm.runInContext(code,context);
 for(let n=0;n<2;n++){
  await context.sendCode(()=>true);
  assert.equal(context.step,2);
  assert.equal(context.draft.request,'req');
  assert.equal(context.draft.grant,'');
  assert.deepEqual(calls.map(call=>call[0]),['auth_otp_challenge','auth_otp_send']);
  assert.equal(calls[1][1].purpose,'attach');
  assert.equal(calls[1][1].widget_web,undefined);
  calls.length=0;
 }
 await context.sendCode(()=>true,true);
 assert.equal(calls[0][0],'load');
 assert.equal(calls[2][1].widget_web,true);
 assert.equal(calls[3][1].access_token,'header.payload.signature');
 assert.equal(context.step,3);
 assert.equal(context.draft.grant,'test-grant');
});
