'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const read=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8');
const html=read('index.html'),sw=read('sw.js');
const apiSource=read('api.php');assert.equal((apiSource.match(/rl\('su:'/g)||[]).length,2,'explicit and implicit signup share creation budget');
const rx=html.slice(html.indexOf('function rxh('),html.indexOf('const hue='));
assert(rx.startsWith('function rxh('));
const context=vm.createContext({EM:['❤️','😂','😮','😢','🔥','👍'],me:{id:2}});
vm.runInContext(rx,context);
const rendered=context.rxh({rx:[{e:'<img src=x onerror=alert(1)>',u:2},{e:'__proto__',u:2},{e:'❤️',u:2}]});
assert(rendered.includes('❤️'));assert(!rendered.includes('onerror'));assert(!rendered.includes('__proto__'));
console.log('PASS reaction renderer allows only known emoji');
const routeLine=html.split('\n').find(l=>l.startsWith('function safePushRoute('));assert(routeLine);
vm.runInContext(routeLine,context);
for(const h of ['https://evil.invalid','javascript:alert(1)','#/dm/<script>','#/p/short',null])assert.equal(context.safePushRoute(h),'#/home');
assert.equal(context.safePushRoute('#/dm/alice'),'#/dm/alice');assert.equal(context.safePushRoute('#/p/AbCdEf12345'),'#/p/AbCdEf12345');assert.equal(context.safePushRoute('#/p/AbCdEf12345/42'),'#/p/AbCdEf12345/42');for(const h of ['#/p/AbCdEf12345/0','#/p/AbCdEf12345/1/2','#/p/AbCdEf12345/42?x=1','#/p/AbCdEf12345/012'])assert.equal(context.safePushRoute(h),'#/home');
console.log('PASS browser notification route allowlist');
const watermarkLine=html.split('\n').find(l=>l.startsWith('function alertWatermark(')),throughLine=html.split('\n').find(l=>l.startsWith('function alertThrough('));assert(watermarkLine&&throughLine);vm.runInContext(watermarkLine+'\n'+throughLine,context);assert.equal(context.alertWatermark([{id:'9007199254740993'},{id:'9007199254740992'},{id:'invalid'}]),'9007199254740993');assert(!context.alertThrough('9007199254740994','9007199254740993'));assert.equal(context.alertWatermark([]),null);console.log('PASS snapshot acknowledgement uses lossless notification IDs');
const posts=read('posts.js'),authLine=html.split('\n').find(l=>l.startsWith('function validAuthChange('));assert(authLine);vm.runInContext(authLine,context);assert.equal(context.validAuthChange(JSON.stringify({kind:'logout',nonce:'a'.repeat(32)})),'logout');for(const value of ['null','{}','<script>',JSON.stringify({kind:'other',nonce:'a'.repeat(32)}),JSON.stringify({kind:'login',nonce:'bad'})])assert.equal(context.validAuthChange(value),null);assert(posts.includes("'X-Mayuric-Account':String(id)"));assert(posts.includes("'&account='+encodeURIComponent(String(me?.id??''))"));console.log('PASS cross-tab auth event validation and account-bound client media/share headers');
const handlers={},scope='https://example.test/app/',shown=[];let closed=0,fetchReply={ok:false,status:401},focused=0,opened=null,message=null;
const registration={scope,showNotification:async(t,o)=>shown.push({t,o}),getNotifications:async()=>[{close:()=>closed++}]};
const sandbox=vm.createContext({URL,AbortController,setTimeout,clearTimeout,fetch:async()=>fetchReply,self:{location:{origin:'https://example.test'},registration,addEventListener:(k,f)=>handlers[k]=f},clients:{matchAll:async()=>[{url:'https://example.test/other/',focus:()=>{throw Error('wrong client')}},{url:scope,focus:()=>{focused++},postMessage:m=>{message=m}}],openWindow:async u=>{opened=u}}});
vm.runInContext(sw,sandbox);
assert(!handlers.fetch,'Push worker must not intercept or cache authenticated fetches');
async function dispatch(name,props={}){let work;handlers[name]({...props,waitUntil:p=>{work=p}});await work;}
(async()=>{
 await dispatch('push');assert.equal(shown.length,0);
 fetchReply={ok:true,json:async()=>({n:1,name:'Mayuric',body:'New activity',h:'https://evil.invalid',tag:'post-preply-AbCdEf12345-42'})};
 await dispatch('push');assert.equal(shown.length,1);assert.equal(shown[0].o.data.h,'#/home');assert.equal(shown[0].o.tag,'post-preply-AbCdEf12345-42');assert.equal(shown[0].o.renotify,false);
 await dispatch('notificationclick',{notification:{close(){},data:{h:'#/dm/alice'}}});
 assert.equal(focused,1);assert.equal(message.go,'#/dm/alice');assert.equal(opened,null);await dispatch('notificationclick',{notification:{close(){},data:{h:'#/p/AbCdEf12345/42'}}});assert.equal(message.go,'#/p/AbCdEf12345/42');
 await dispatch('message',{source:{url:'https://evil.invalid/'},data:{type:'clear-private-notifications'}});assert.equal(closed,0);
 await dispatch('message',{source:{url:scope},data:{type:'clear-private-notifications'}});assert.equal(closed,1);
 console.log('PASS worker suppresses unauthenticated pushes, scopes clients and clears notifications');
})().catch(e=>{console.error(e);process.exitCode=1});

const helperLines=['highlightNetworkPolicy','archiveMonthKey','archiveMatches'].map(name=>html.split('\n').find(l=>l.startsWith('function '+name+'(')));assert(helperLines.every(Boolean));vm.runInContext(helperLines.join('\n'),context);assert.equal(context.highlightNetworkPolicy({saveData:true}).preload,'metadata');assert.equal(context.highlightNetworkPolicy({effectiveType:'3g'}).timeout,30000);assert.equal(context.highlightNetworkPolicy({effectiveType:'4g'}).preload,'auto');assert.equal(context.highlightNetworkPolicy(null,false).preload,'metadata');const stamp=new Date(2026,10,15,12).getTime()/1000;assert.equal(context.archiveMonthKey(stamp),'2026-11');assert(context.archiveMatches({created:stamp,text:'Café यात्रा'},'CAFE\u0301','2026-11'));assert(!context.archiveMatches({created:stamp,text:'Café'},'café','2026-12'));assert(!context.archiveMatches({created:stamp,text:'Café'},'other',''));console.log('PASS highlight network policy and local archive month/caption filters');

const attemptLine=html.split('\n').find(l=>l.startsWith('function newStoryPublishAttempt('));assert(attemptLine);const attemptContext=vm.createContext({crypto:require('node:crypto').webcrypto});vm.runInContext(attemptLine,attemptContext);const attemptA=attemptContext.newStoryPublishAttempt(1797033600000),attemptB=attemptContext.newStoryPublishAttempt(1797033600000);assert.match(attemptA,/^1797033600:[a-f0-9]{32}$/);assert.notEqual(attemptA,attemptB);console.log('PASS canonical random Story publication attempt');

const draftStart=html.indexOf('function storyDraftAgeValid('),draftEnd=html.indexOf('function storyDraftForm(',draftStart);assert(draftStart>=0&&draftEnd>draftStart);const draftContext=vm.createContext({Blob});vm.runInContext(html.slice(draftStart,draftEnd),draftContext);const now=1797033600000;assert(draftContext.storyDraftAgeValid(now-86400000,now));assert(!draftContext.storyDraftAgeValid(now-8*86400000,now));assert(!draftContext.storyDraftAgeValid(now+600000,now));const safe=draftContext.storyDraftSafeState({kind:'txt',text:'hello',ment:['alice','<script>','alice'],layout:{z:999,color:'url(evil)',mentions:{alice:{x:-100}}}});assert.equal(safe.layout.z,4);assert.equal(safe.layout.color,'#000000');assert.equal(safe.layout.mentions.alice.x,0);assert.equal(safe.ment.join(','),'alice');assert.equal(draftContext.storyDraftSafeState({kind:'vid',text:'x',blob:'invalid'}),null);console.log('PASS Story draft age and local state validation');

const chunkLines=['storyChunkRetryable','storyChunkOffset'].map(name=>html.split('\n').find(l=>l.startsWith('function '+name+'(')));assert(chunkLines.every(Boolean));vm.runInContext(chunkLines.join('\n'),context);const chunkSpec={attempt:'1797033600:'+ 'a'.repeat(32),slot:'media',kind:'vid',total:524292};const chunkAck={...chunkSpec,id:'b'.repeat(32),received:524288,chunk_bytes:524288,complete:false};assert.equal(context.storyChunkOffset(chunkAck,chunkSpec),524288);assert.equal(context.storyChunkOffset({...chunkAck,received:524292,complete:true},chunkSpec,524288),524292);for(const bad of [{received:1},{received:524293},{complete:true},{slot:'audio'},{id:'bad'}])assert.throws(()=>context.storyChunkOffset({...chunkAck,...bad},chunkSpec));assert.throws(()=>context.storyChunkOffset(chunkAck,chunkSpec,524292));for(const status of [0,408,429,500,502,503,504])assert(context.storyChunkRetryable(status));for(const status of [400,401,403,404,409,410,413])assert(!context.storyChunkRetryable(status));console.log('PASS resumable Story acknowledgement and retry policy');
