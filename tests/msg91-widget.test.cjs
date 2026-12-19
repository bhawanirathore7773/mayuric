const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
const source=fs.readFileSync(require('node:path').join(__dirname,'../auth-wizard.js'),'utf8');
function harness({failFirst=false,onInit=()=>{},neverLoad=false}={}){
 const scripts=[];let initialized=0,destroyed=0,last;
 const win={destroyOTPWidget(id){assert.equal(id,'instance');destroyed++}};
 const document={createElement(){return {remove(){this.removed=true}}},head:{append(script){scripts.push(script);queueMicrotask(()=>{if(neverLoad)return;if(failFirst&&scripts.length===1){script.onerror();return}win.initSendOTP=config=>{initialized++;last=config;onInit(config);return {instanceId:'instance'}};script.onload()})}}};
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
