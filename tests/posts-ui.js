'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),path=require('node:path');
const player=fs.readFileSync(path.join(__dirname,'..','reels.js'),'utf8');
const studio=fs.readFileSync(path.join(__dirname,'..','reels-studio.js'),'utf8');
const playerBody=player.slice(player.indexOf('// Keep seven rich cards'),player.indexOf('function createReelGesture('));
const gestureBody=player.slice(player.indexOf('function createReelGesture('),player.indexOf('function createReelVideoPool('));
const poolBody=player.slice(player.indexOf('function createReelVideoPool('),player.indexOf('window.MVReelPlayer='));
const viewer=fs.readFileSync(path.join(__dirname,'..','reels-viewer.js'),'utf8');
const viewerBody=viewer.slice(viewer.indexOf('function reelsView('),viewer.indexOf('return reelsView;'));
const timelineBody=studio.slice(studio.indexOf('function reelTimeline('),studio.indexOf('return reelTimeline;'));
const captureBody=studio.slice(studio.indexOf('function studioRecorderMime('),studio.indexOf('function createCapture('))+studio.slice(studio.indexOf('function studioCapture('),studio.indexOf('return studioCapture;'));
const src=fs.readFileSync(path.join(__dirname,'..','posts.js'),'utf8').replace(/\/\/ REEL PLAYER MODULE BRIDGE BEGIN[^]*?\/\/ REEL PLAYER MODULE BRIDGE END\n/,playerBody).replace(/\/\/ REEL GESTURE MODULE BRIDGE BEGIN[^]*?\/\/ REEL GESTURE MODULE BRIDGE END\n/,gestureBody).replace(/\/\/ REEL POOL MODULE BRIDGE BEGIN[^]*?\/\/ REEL POOL MODULE BRIDGE END\n/,poolBody).replace(/\/\/ REEL CAPTURE MODULE BRIDGE BEGIN[^]*?\/\/ REEL CAPTURE MODULE BRIDGE END\n/,captureBody).replace(/\/\/ REEL VIEWER MODULE BRIDGE BEGIN[^]*?\/\/ REEL VIEWER MODULE BRIDGE END\n/,viewerBody).replace(/\/\/ REEL TIMELINE MODULE BRIDGE BEGIN[^]*?\/\/ REEL TIMELINE MODULE BRIDGE END\n/,timelineBody);
const vmPlayer={window:{}};require('node:vm').runInNewContext(player,vmPlayer);assert(Object.isFrozen(vmPlayer.window.MVReelPlayer));
vm.runInNewContext(studio,vmPlayer);const exported=vmPlayer.window.MVReelStudio;assert(Object.isFrozen(exported));assert.equal(typeof exported.createCapture({}), 'function');assert.equal(typeof exported.createTimeline({}), 'function');vm.runInNewContext(viewer,vmPlayer);assert(Object.isFrozen(vmPlayer.window.MVReelViewer));assert.equal(typeof vmPlayer.window.MVReelViewer.createViewer({}), 'function');assert(timelineBody.includes("preview.setAttribute('aria-label','Reel timeline preview')"));assert(viewerBody.includes('shared.accountId===watchAccount')&&viewerBody.includes('shared.accountGeneration===watchAccountGeneration'));assert.equal(exported.studioCaptureBudget({video_bytes:100000,video_seconds:60},null).slots,5);const actualPool=vmPlayer.window.MVReelPlayer.createReelVideoPool(()=>({}),1),owner={},other={};const actualVideo=actualPool.acquire(owner);assert.equal(actualPool.acquire(other),null);assert(actualPool.release(owner));assert.equal(actualPool.acquire(other),actualVideo);assert.equal(typeof vmPlayer.window.MVReelPlayer.createReelGesture,'function');assert.equal(vmPlayer.window.MVReelPlayer.reelShortcut('J'),'next');
const css=fs.readFileSync(path.join(__dirname,'..','posts.css'),'utf8')+fs.readFileSync(path.join(__dirname,'..','reels.css'),'utf8');
const section=(a,b)=>{const i=src.indexOf(a),j=src.indexOf(b,i);assert(i>=0&&j>i);return src.slice(i,j)};
const sandbox=vm.createContext({assert,console,Event,setTimeout,clearTimeout});
vm.runInContext("\nclass El {\n constructor(tag,cls,text){this.tag=tag;this.className=cls||'';this.textContent=text??'';this.children=[];this.attrs={};this.dataset={};this.style={};this.listeners={};this.clientWidth=300;this.scrollLeft=0;this.isConnected=true;this.hidden=false;this.classList={add:x=>{this.className+=' '+x},remove:x=>{this.className=this.className.split(' ').filter(v=>v!==x).join(' ')},contains:x=>this.className.split(' ').includes(x)}}\n append(...els){for(const el of els){el.parent=this;this.children.push(el)}}\n prepend(...els){for(const el of els)el.parent=this;this.children.unshift(...els)}\n setAttribute(k,v){this.attrs[k]=String(v)}\n removeAttribute(k){delete this.attrs[k]}\n addEventListener(k,fn){(this.listeners[k]??=[]).push(fn)}\n dispatchEvent(e){for(const fn of this.listeners[e.type]||[])fn(e)}\n scrollTo(o){this.scrollLeft=o.left;this.dispatchEvent({type:'scroll'})}\n focus(){this.focused=true}\n remove(){if(this.parent)this.parent.children=this.parent.children.filter(x=>x!==this);this.isConnected=false}\n showModal(){this.open=true}\n close(){this.open=false}\n}\nconst node=(t,c,v)=>new El(t,c,v),btn=(t,f,c)=>{const b=node('button',c,t);b.onclick=f;return b};\nconst all=r=>r.children.flatMap(x=>[x,...all(x)]);\nconst A=(s,r)=>all(r).filter(x=>s==='[data-src],[data-poster]'?x.dataset.src||x.dataset.poster:false);\nlet active=null,dialog=null,pauses=0,reduce=false;\nconst matchMedia=()=>({matches:reduce}),media=(p,s,v='feed')=>'private:'+s.pos+':'+v;\nconst opener=node('button'),d={activeElement:opener,body:node('body')};\nfunction pause(){pauses++}\n"+section('function sheetViewportState(','function ask(')+section('function slideMotion()','\nlet queueBusy')+section('function skeleton(','\nfunction mount(')+"\nconst p={sensitive:1,media:[{kind:0,pos:0,w:100,h:100,alt:'photo'},{kind:1,pos:1,w:300,h:200}]};\nconst w=mediaView(p),r=w.children[0],ctrl=w.children[1],reveal=w.children[2],photo=r.children[0].children[0],video=r.children[1].children[0];\nassert(r.inert&&r.attrs['aria-hidden']==='true'&&r.tabIndex===-1&&ctrl.hidden);\nassert(!photo.attrs.src&&!video.attrs.src&&!video.attrs.poster);\nreveal.onclick();assert(!r.inert&&!r.attrs['aria-hidden']&&!ctrl.hidden&&r.focused);\nassert.equal(photo.attrs.src,'private:0:feed');assert.equal(video.attrs.poster,'private:1:full');\nassert.equal(photo.dataset.src,undefined);\nconsole.log('PASS sensitive media requires explicit reveal before loading or focus');\nconst prev=ctrl.children[0],next=ctrl.children[3];assert(prev.disabled&&!next.disabled);\nnext.onclick();assert.equal(w._mpMediaIndex(),1);assert(next.disabled&&!prev.disabled);\nprev.onclick();assert.equal(w._mpMediaIndex(),0);\nlet prevented=0;r.onkeydown({key:'End',target:video,preventDefault:()=>prevented++});assert.equal(prevented,0);\nr.onkeydown({key:'End',target:r,preventDefault:()=>prevented++});assert.equal(w._mpMediaIndex(),1);assert.equal(prevented,1);\nassert.equal(mediaIndex(-200,300,3),0);assert.equal(mediaIndex(1200,300,3),2);reduce=true;assert.equal(slideMotion(),'auto');\nconsole.log('PASS carousel navigation clamps indices and preserves native video keys');\nconst tap={id:1,x:10,y:20,t:100};assert(isMediaTap(tap,{pointerId:1,clientX:12,clientY:22,timeStamp:180}));\nassert(!isMediaTap(tap,{pointerId:1,clientX:80,clientY:20,timeStamp:180}));\nassert(!isMediaTap(tap,{pointerId:1,clientX:10,clientY:20,timeStamp:700}));\nassert(!isMediaTap(tap,{pointerId:2,clientX:10,clientY:20,timeStamp:180}));\nconsole.log('PASS swipe, long press and other pointer are not media taps');\nlet saved=0;const m=sheet('Create post',el=>el.addEventListener('mp-close',()=>saved++));\nassert.equal(m.children[0].children[0].attrs['aria-label'],'Dismiss sheet');\nassert.equal(m.attrs['aria-labelledby'],m.children[0].children[1].id);\nassert.equal(m.children[0].children[2].attrs['aria-label'],'Close Create post');\nclose();assert.equal(saved,1);assert.equal(dialog,null);assert(opener.focused);\nconsole.log('PASS direct dialog close dispatches draft-save event and restores focus');\nconst sk=skeleton(),grid=skeleton(true);assert.equal(sk.children.length,2);assert.equal(grid.children.length,6);assert.equal(sk.attrs['aria-hidden'],'true');\nconsole.log('PASS skeleton placeholders are hidden from assistive technology');\n",sandbox);
assert(css.includes('grid-template-areas:"media detail"')&&css.includes('@media(prefers-reduced-motion:reduce)'));
console.log('PASS responsive split-view and reduced-motion style contracts');
const perf=vm.createContext({assert,console,navigator:{connection:{effectiveType:'4g',downlink:0.9,rtt:150}}});
vm.runInContext(section('function constrainedNetwork()','\nfunction record(')+section('function feedSlotIndex(','\nfunction mount(')+section('function ensureVideoPoster(','\nfunction observe(')+`
assert(constrainedNetwork());
navigator.connection={effectiveType:'4g',downlink:8,rtt:60};assert(!constrainedNetwork());
navigator.connection={saveData:true};assert(constrainedNetwork());
delete navigator.connection;assert(!constrainedNetwork());
console.log('PASS constrained-network detection includes slow 4G and supports missing Network Information API');
let reads=0;const slots=Array.from({length:10000},(_,i)=>({slot:{getBoundingClientRect(){reads++;return {top:i*450,bottom:i*450+450}}}}));
const range=visibleWindow(slots,2250000-1000,2250000+1800);
assert(range[0]<5000&&range[1]>5000&&range[1]-range[0]<=40&&reads<50);
console.log('BENCH feed-window slots=10000 geometry_reads='+reads+' old_scan_lower_bound=10000');
console.log('PASS bounded window search geometry work on 10000 synthetic slots');
let visibilityReads=0;const index=feedSlotIndex();for(let i=0;i<10000;i++){const slot={get hidden(){visibilityReads++;return i===42}};index.add({p:{pk:'P'+String(i).padStart(10,'0')},slot})}assert.equal(index.visible().length,9999);const initial=visibilityReads;for(let i=0;i<500;i++)assert.equal(index.visible().length,9999);assert.equal(visibilityReads,initial);index.invalidate();assert.equal(index.visible().length,9999);assert.equal(visibilityReads,initial+10000);assert.equal(index.byKey.get('P0000000042').slot.hidden,true);console.log('PASS 500 scroll frames perform zero repeated full visibility scans');
const v={dataset:{lazyPoster:'private-poster'}};ensureVideoPoster(v);assert.equal(v.poster,'private-poster');assert(!v.dataset.lazyPoster);
console.log('PASS video poster is activated only by visibility handler');
`,perf);
const mobileContext=vm.createContext({assert,console});
vm.runInContext(section('function sheetViewportState(','\nlet sheetSequence=0,')+`
assert.deepEqual(sheetViewportState(390,844),{short:true,narrow:false});assert.deepEqual(sheetViewportState(844,375),{short:false,narrow:true});assert.deepEqual(sheetViewportState(0,NaN),{short:false,narrow:false});assert(sheetDragDecision(160,400,600,false));assert(sheetDragDecision(55,100,600,false));assert(!sheetDragDecision(55,400,600,false));assert(!sheetDragDecision(300,100,600,true));console.log('PASS compact viewport classification and cancelled drag cannot dismiss');
`,mobileContext);
const restoreContext=vm.createContext({assert,console});
vm.runInContext(section('function homeSnapshotRecords(','\nfunction mount(')+`
const records=Array.from({length:500},(_,i)=>({p:{pk:'P'+String(i).padStart(10,'0')},slot:{hidden:false,getBoundingClientRect:()=>({height:400+i/10})}}));const snap=homeSnapshotRecords(records);assert.equal(snap.keys.length,500);assert.equal(snap.heights[snap.keys[499]],450);const anchor=snap.keys[300],available=new Set(snap.keys);assert.equal(restoredHomeAnchor(snap.keys,anchor,available),anchor);available.delete(anchor);assert.equal(restoredHomeAnchor(snap.keys,anchor,available),snap.keys[301]);for(const k of snap.keys.slice(300))available.delete(k);assert.equal(restoredHomeAnchor(snap.keys,anchor,available),snap.keys[299]);assert.equal(homeSnapshotRecords([...records,...records]).keys.length,0);console.log('PASS bounded 500-post restoration keys, geometry, and revoked-anchor fallback');
`,restoreContext);
const mentionContext=vm.createContext({assert,console,d:{createTextNode:text=>({textContent:text})},node:(tag,cls,text)=>({textContent:text})});
vm.runInContext(section('function mentionAt(','\nfunction author(')+String.raw`
assert.equal(mentionAt('Hi @carol.test',14).name,'carol.test');assert.equal(mentionAt('mail@carol.test',15),null);assert.equal(mentionAt('@abcdefghijklmnopqrstu',22),null);
const parts=[],root={append:x=>parts.push(x)};linkify(root,'Hi @Carol.Test #परीक्षा mail@carol.test');assert.deepEqual(parts.filter(x=>x.href).map(x=>x.href),['#/u/carol.test','#/tag/'+encodeURIComponent('परीक्षा')]);assert.equal(parts.map(x=>x.textContent).join(''),'Hi @Carol.Test #परीक्षा mail@carol.test');console.log('PASS dotted mention parsing, email exclusion and literal text preservation');
`,mentionContext);
const voiceContext=vm.createContext({assert,console,valid:s=>typeof s==='string'&&/^[A-Za-z0-9]{11}$/.test(s)});
vm.runInContext(section('function voiceDraftRecordValid(','\nasync function voiceDraftAccess(')+`
const now=100000000,record={pk:'AaBbCcDd123',key:'a'.repeat(32),parent:17,created:now,bytes:new ArrayBuffer(100),mime:'audio/webm;codecs=opus'};assert(voiceDraftRecordValid(record,now));for(const invalid of [{pk:'bad'},{key:'bad'},{parent:-1},{parent:1.5},{created:now-86400001},{bytes:new ArrayBuffer(1000001)},{bytes:new ArrayBuffer(0)},{mime:'text/html'}])assert(!voiceDraftRecordValid({...record,...invalid},now));console.log('PASS bounded voice draft identity, time, bytes and MIME validation');
`,voiceContext);
const voiceSyncContext=vm.createContext({assert,console});
vm.runInContext(section('function voiceDraftTransition(','\nasync function voiceDraftAccess(')+`
const now=100000000,draft={key:'a'.repeat(32),pk:'AaBbCcDd123',state:'draft',bytes:1};assert.equal(voiceDraftTransition(draft,'claim','x',null,now),undefined);let queued=voiceDraftTransition(draft,'queue',null,draft.key,now);assert.equal(queued.state,'queued');assert.equal(voiceDraftTransition(queued,'queue',null,draft.key,now),undefined);let claim=voiceDraftTransition(queued,'claim','lease1',null,now);assert.equal(claim.tries,1);assert.equal(voiceDraftTransition(claim,'claim','lease2',null,now+1),undefined);assert.equal(voiceDraftTransition(claim,'queue',null,draft.key,now+1),undefined);assert.equal(voiceDraftTransition(claim,'settle',{lease:'wrong',ok:true},draft.key,now),undefined);let retry=voiceDraftTransition(claim,'settle',{lease:'lease1',retry:true,delay:2000},draft.key,now);assert.equal(retry.nextAt,now+5000);assert.equal(voiceDraftTransition(retry,'claim','lease2',null,now+4999),undefined);const next=voiceDraftTransition(retry,'claim','lease2',null,now+5000);assert.equal(next.tries,2);assert.equal(voiceDraftTransition(next,'settle',{lease:'lease2',ok:true},draft.key,now+5000),null);assert.equal(voiceDraftTransition({...claim,tries:5},'settle',{lease:'lease1',retry:true},draft.key,now).state,'failed');assert.equal(voiceDraftTransition(claim,'claim','lease3',null,now+90001).lease,'lease3');assert.equal(voiceRetryPolicy(404,'',null).retry,false);assert.equal(voiceRetryPolicy(429,'Voice comment storage limit reached','2').retry,false);assert.equal(voiceRetryPolicy(503,'','30').delay,30000);assert.equal(voiceRetryPolicy(0,'network',null).retry,true);console.log('PASS voice queue explicit consent, atomic lease, stale receipt fencing, bounded retry and terminal errors');
`,voiceSyncContext);
const queueContext=vm.createContext({console,assert,CustomEvent:class{constructor(type,opts){this.type=type;this.detail=opts.detail}}});
vm.runInContext(`
let me={id:1},accountGeneration=1,cfg={enabled:true},n=0,notices=[],writes=[],failure=null;
const storage=new Map(),localStorage={getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,v)},navigator={onLine:false,locks:{request:async(name,fn)=>fn()}},window={addEventListener(){},dispatchEvent(){}},Q=()=>null,A=()=>[];
const key=()=>String(++n).padStart(32,'0'),valid=s=>typeof s==='string'&&/^[A-Za-z0-9]{11}$/.test(s),toast=s=>notices.push(s);
async function write(a,d){writes.push([a,d]);if(failure)throw failure;return {ok:1}}
`+section('let queueBusy=false;','\nfunction card(')+`
(async()=>{
 const pk='AaBbCcDd123',d={pk,body:'Queued comment',parent:0,client_key:key()};
 assert((await writeOrQueue('p_cmt_add',d)).queued);
 assert(enqueue('p_cmt_add',d));assert.equal(readQueue(1).length,1);
 assert(enqueue('p_cmt_add',{...d,client_key:key()}));assert.equal(readQueue(1).length,2);
 assert(enqueue('p_poll_vote',{pk,pos:0}));assert(enqueue('p_poll_vote',{pk,pos:1}));assert.equal(readQueue(1).length,3);
 assert(!enqueue('send',{pk,body:'Do not retry chat'}));assert(!enqueue('p_cmt_add',{pk,body:'No stable key',parent:0}));
 assert.deepEqual(readQueue(2),[]);me={id:2};assert.deepEqual(readQueue(1),[]);me={id:1};
 for(let i=0;i<77;i++)assert(enqueue('p_share',{pk,client_key:key()}));
 assert.equal(readQueue(1).length,80);assert(!enqueue('p_share',{pk,client_key:key()}));assert.equal(readQueue(1).length,80);
 console.log('PASS queue validates idempotency, deduplicates attempts, isolates accounts and refuses overflow');
 navigator.onLine=true;failure=Object.assign(Error('Rate limited'),{status:429});await syncQueue();assert.equal(readQueue(1).length,80);
 failure=null;await syncQueue();assert.equal(readQueue(1).length,0);assert.equal(writes.filter(x=>x[0]==='p_cmt_add').length,3);
 console.log('PASS reconnect preserves rate-limited actions then drains stable queue entries');
 navigator.onLine=false;const edit={pk,comment:12,body:'Edited',expected_body:'Original',expected_edited_at:0};assert(!enqueue('p_cmt_edit',{pk,comment:12,body:'Blind overwrite'}));assert((await writeOrQueue('p_cmt_edit',edit)).queued);assert(enqueue('p_cmt_del',{pk,comment:13}));assert(enqueue('p_col_item',{pk,collection:'CcBbAaDd123',on:true}));assert(enqueue('p_col_item',{pk,collection:'CcBbAaDd123',on:false}));assert.equal(readQueue(1).length,3);assert.equal(readQueue(1)[2].data.on,false);navigator.onLine=true;await syncQueue();assert.equal(readQueue(1).length,0);console.log('PASS conditional comment edit, deletion and collection desired-state queue');
 navigator.onLine=false;assert(await enqueueLocked('p_cmt_pin',{pk,comment:12,on:true}));assert(await enqueueLocked('p_cmt_pin',{pk,comment:12,on:false}));assert(await enqueueLocked('p_cmt_like',{pk,comment:13,on:true}));assert.equal(readQueue(1).length,2);assert.equal(readQueue(1)[0].data.on,false);navigator.onLine=true;failure=Object.assign(Error('Comment unavailable'),{status:404});await syncQueue();assert.equal(readQueue(1).length,2);assert(readQueue(1).every(x=>x.failed));failure=null;const oldCount=writes.length;await syncQueue();assert.equal(writes.length,oldCount);await mutateQueue(1,()=>saveQueue(1,readQueue(1).map(x=>({...x,failed:false}))));await syncQueue();assert.equal(readQueue(1).length,0);console.log('PASS comment pin and like desired-state queue retains rejected actions for explicit retry');
 const locks=[];navigator.locks={request:async(name,fn)=>{locks.push(name);return fn()}};navigator.onLine=false;assert(await enqueueLocked('p_save',{pk,on:true}));navigator.onLine=true;await syncQueue();assert.deepEqual(locks,['mayuric-post-order:1','mayuric-post-order:1']);assert.equal(readQueue(1).length,0);console.log('PASS account-scoped cross-tab replay and mutation lock contracts');const beforeWrites=writes.length;assert((await writeOrQueue('p_react',{pk,emoji:1})).queued===false);assert.equal(writes.length,beforeWrites+1);assert.equal(JSON.parse(storage.get('mpaction-event:1')).pk,pk);assert.deepEqual([...queueChangedKeys(JSON.stringify([{data:{pk}}]),'[]')],[pk]);assert.deepEqual([...queueChangedKeys('[bad','[]')],[]);console.log('PASS direct action emits identifier-only invalidation event');
})()
`,queueContext).catch(e=>{console.error(e);process.exitCode=1});
vm.runInContext(`
const img=node('div'),tiny='data:image/png;base64,AAAA';
mediaPlaceholder(img,{sensitive:0},{lqip:tiny});assert(img.style.backgroundImage.includes(tiny));
const hidden=node('div');mediaPlaceholder(hidden,{sensitive:1},{lqip:tiny});assert(!hidden.style.backgroundImage);
const unsafe=node('div');mediaPlaceholder(unsafe,{sensitive:0},{lqip:'data:image/svg+xml,<svg>'});assert(!unsafe.style.backgroundImage);
console.log('PASS placeholder renderer accepts only bounded PNG and suppresses sensitive previews');
`,sandbox);
const interactionContext=vm.createContext({assert,console});
vm.runInContext(section('function interactionState(','\nfunction card(')+`
const pk='AaBbCcDd123',base={reaction:0,like_c:5,saved:false,vote:null,poll:[{pos:0,votes:2},{pos:1,votes:3}]},q=[{action:'p_react',data:{pk,emoji:1}},{action:'p_save',data:{pk,on:true}},{action:'p_poll_vote',data:{pk,pos:1}}];const first=queuedInteractionState(base,pk,q),second=queuedInteractionState(base,pk,q);assert.deepEqual(first,second);assert.equal(first.like_c,6);assert.equal(first.poll[1].votes,4);assert.equal(base.poll[1].votes,3);assert.equal(queuedInteractionState(base,pk,[{...q[0],failed:true}]).like_c,5);assert.equal(queuedInteractionState(base,pk,[]).saved,false);console.log('PASS repeatable optimistic overlays and discarded/failed rollback');
`,interactionContext);
const noticeContext=vm.createContext({console,assert});
vm.runInContext(`const valid=s=>typeof s==='string'&&/^[A-Za-z0-9]{11}$/.test(s),E=s=>String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;');` +`const av=()=>'<img class="av" alt="">',ago2=()=> 'just now',ic=()=>'<svg></svg>',feedGlyphs={comment:''};`+section('function groupNotifs(','\nwindow.MVPosts=')+`
const pk='AaBbCcDd123',rows=[{type:'plike',data:pk,r:null,mpOthers:83},{type:'plike',data:pk,r:null,mpOthers:83},{type:'plike',data:pk,r:1,mpOthers:1}];
assert.equal(groupNotifs(rows).length,2);assert.equal(groupNotifs(rows)[0].mpOthers,83);
assert(notif({type:'pcomment',data:pk,comment_id:'42',name:'<img>'}).includes('#/p/'+pk+'/42'));
assert(!notif({type:'pcomment',data:pk,comment_id:'42" onclick="bad',name:'A'}).includes('onclick'));
const withThumb=notif({type:'plike',data:pk,post_thumb_pos:0,name:'Alice'});assert(withThumb.includes('mp-notif-thumb')&&withThumb.includes('pos=0')&&withThumb.includes('class="av"'));assert(!notif({type:'plike',data:pk,post_thumb_pos:null,name:'Alice'}).includes('a=p_media'));const commentIcon=notif({type:'pcomment',data:pk,post_thumb_pos:0,name:'Alice'});assert(commentIcon.includes('mp-notif-placeholder')&&!commentIcon.includes('a=p_media'));console.log('PASS aggregation, protected thumbnail markup and comment deep links reject injection');const milestone=notif({type:'prview1000',data:pk,post_reel:true,post_thumb_pos:0});assert(milestone.includes('Your Reel reached 1,000 views!')&&milestone.includes('#/reels/'+pk)&&!milestone.includes('mp-notif-profile'));assert.equal(notif({type:'prview100',data:pk,post_reel:false}),null);assert.equal(notif({type:'prview100',data:'<bad>',post_reel:true}),null);console.log('PASS system milestone notification uses validated Reel link and no viewer profile');
`,noticeContext);

// A failed tracks request must leave an empty, usable local-vibes sheet.
const storySource=require('fs').readFileSync('index.html','utf8');
assert(storySource.includes('let lib=[],trend=[];musicLoading=true;'));
assert(storySource.includes('class="mid story-track-select" data-use="1"'));
console.log('PASS Story music library has local fallback and tappable track titles');

vm.runInContext(section('function reelWatchDelta(','function reelInsights(')+
"\nassert.equal(reelWatchDelta(1,1.25,250,10),250);\nassert.equal(reelWatchDelta(1,1,250,10),0);\nassert.equal(reelWatchDelta(1,8,250,10),0);\nassert.equal(reelWatchDelta(7,2,250,10),0);\nassert.ok(Math.abs(reelWatchDelta(.9,.1,250,1)-200)<.01);\nassert.equal(reelWatchDelta(1,2,5000,10),0);\nassert.equal(reelWatchDelta(NaN,2,250,10),0);\nconsole.log('PASS bounded active Reel media progress, loop and seek estimates');",sandbox);

vm.runInContext(section('function reelQuality(','async function reelLoadWithRetry(')+
"\nassert.equal(reelQuality(['original','low','medium'],'auto',{saveData:true}),'low');\nassert.equal(reelQuality(['original','low','medium'],'auto',{downlink:2}),'medium');\nassert.equal(reelQuality(['original','low','medium'],'auto',{downlink:10}),'original');\nassert.equal(reelQuality(['original','low'],'auto',{},2),'low');\nassert.equal(reelQuality(['original'],'low',{}),'original');\nassert.equal(reelQuality(['original','low'],'original',{saveData:true}),'original');\nassert.equal(reelBufferPlan(2,2,true,false,false),'active');\nassert.equal(reelBufferPlan(3,2,true,false,true),'none');\nassert.equal(reelBufferPlan(3,2,false,false,false),'none');\nassert.equal(reelBufferPlan(3,2,false,false,true),'next');\nassert.equal(reelBufferPlan(1,2,false,false,true),'previous');\nassert.equal(reelBufferPlan(2,2,false,true,true),'none');\nconsole.log('PASS Reel adaptive quality and bounded buffer policy');",sandbox);

vm.runInContext(section('function searchHistoryClean(','\nfunction searchHistory(')+`\nassert.deepEqual(searchHistoryClean(['alpha','alpha',' beta ',42,'नमस्ते']),['alpha','नमस्ते']);assert.equal(searchHistoryClean(Array.from({length:20},(_,i)=>String(i))).length,12);console.log('PASS bounded search history validation');`,interactionContext);

// Import picker accepts native video containers without weakening upload validation.
vm.runInContext(section('const reelVideoAccept=', 'async function importReelVideo(')+`\nassert(reelVideoAccept.includes('video/*'));assert(reelVideoFile({type:'video/quicktime',name:'IMG_1.MOV'}));assert(reelVideoFile({type:'',name:'clip.MKV'}));assert(reelVideoFile({type:'application/octet-stream',name:'clip.avi'}));assert(!reelVideoFile({type:'image/jpeg',name:'clip.mov'}));assert(!reelVideoFile({type:'text/html',name:'clip.mp4'}));assert(standardVideoFile({type:'',name:'clip.MP4'}));assert(!standardVideoFile({type:'video/quicktime',name:'clip.mov'}));`,sandbox);
assert(src.includes("state.setAttribute('role','alert')")&&src.includes("importController?.abort()")&&src.includes("p_reel_import"));assert(css.includes('.mp-dialog-toast')&&css.includes('.mp-import-error'));console.log('PASS Reel picker formats and visible import feedback contract');

const scheduleSource=fs.readFileSync(path.join(__dirname,'..','index.html'),'utf8');
const sa=scheduleSource.indexOf('function scheduleTimestamp('),sb=scheduleSource.indexOf('function scheduledEl(',sa);assert(sa>=0&&sb>sa);vm.runInContext(scheduleSource.slice(sa,sb)+`\nassert.equal(new Date(scheduleTimestamp(new Date(2027,0,1),12,0,0)*1000).getHours(),0);assert.equal(new Date(scheduleTimestamp(new Date(2027,0,1),12,0,1)*1000).getHours(),12);assert.equal(new Date(scheduleTimestamp(new Date(2027,0,1),9,5,1)*1000).getHours(),21);assert.equal(scheduleDefault(1).getTime(),360000);`,sandbox);assert(scheduleSource.includes('scroll-snap-type:y mandatory')&&scheduleSource.includes("schedule_create"));console.log('PASS scheduled message clock conversion and wheel contract');

// Phase 1.2: bounded retries, single cursor restart, and cancellation.
(async()=>{const load=new Function(section('async function reelLoadWithRetry(','function reelFallbackNext(')+';return reelLoadWithRetry')();let calls=0,restarts=0,delays=[];const stale=Object.assign(Error('expired'),{status:404,code:'stale_feed'});const transient=Object.assign(Error('network'),{status:503});const run=async()=>{if(++calls===1)throw stale;if(calls===2)throw transient;return {items:[{pk:'abc'}]}};const result=await load(run,()=>restarts++,()=>true,async ms=>delays.push(ms));assert.equal(result.items.length,1);assert.equal(restarts,1);assert.deepEqual(delays,[400]);calls=0;restarts=0;await assert.rejects(load(async()=>{calls++;throw stale},()=>restarts++,()=>true,async()=>{}),/expired/);assert.equal(calls,2);assert.equal(restarts,1);calls=0;delays=[];await assert.rejects(load(async()=>{calls++;throw transient},()=>{},()=>true,async ms=>delays.push(ms)),/network/);assert.equal(calls,3);assert.deepEqual(delays,[400,800]);calls=0;let live=true;assert.equal(await load(async()=>{calls++;throw transient},()=>{},()=>live,async()=>{live=false}),null);assert.equal(calls,1);calls=0;await assert.rejects(load(async()=>{calls++;throw Object.assign(Error('denied'),{status:403})},()=>{},()=>true,async()=>{}),/denied/);assert.equal(calls,1);console.log('PASS Reel cursor restart, bounded retry and cancellation')})().catch(e=>{console.error(e);process.exitCode=1});

{const next=new Function(section('function reelFallbackNext(','// Coalesce cumulative samples')+';return reelFallbackNext')();let stage='ranked',stages=[];while(stage){stages.push(stage);stage=next(stage,true)}assert.deepEqual(stages,['ranked','recent','older14','older30','all','rewatch']);assert.equal(next('recent',false),null);assert(src.includes('You have seen these')&&src.includes('You are all caught up')&&!src.includes('while(seen.size>600)'));console.log('PASS Reel widening stage order and session de-dup contract')}

(async()=>{
 const {createReelWatchQueue,reelWatchRetryDelay}=new Function(section('function reelWatchRetryDelay(','let reelWatchChannel=')+';return {createReelWatchQueue,reelWatchRetryDelay}')();
 let clock=2000000,allowed=true,connected=true,calls=[],saved=[],reports=[],fail=true;
 const session='a'.repeat(32),body={session,generation:1,seq:1,watch_ms:300};
 const queue=createReelWatchQueue({now:()=>clock,same:()=>allowed,online:()=>connected,persist:x=>saved=x,report:x=>reports.push(x),send:async(a,b)=>{calls.push([a,{...b}]);if(fail){fail=false;throw Object.assign(Error('rate'),{status:429,retryAfter:'5'})}return {ok:1}}});
 assert(queue.enqueue('p_reel_watch',body));await queue.flush();assert.equal(queue.size(),1);assert.equal(saved[0].retryAt,clock+5000);
 assert(queue.enqueue('p_reel_watch',{...body,seq:2,watch_ms:600}));await queue.flush();assert.equal(calls.length,1);clock+=5000;await queue.flush();assert.equal(queue.size(),0);assert.equal(calls[1][1].watch_ms,600);
 connected=false;queue.enqueue('p_reel_watch',{...body,seq:3});await queue.flush();assert.equal(queue.size(),1);connected=true;allowed=false;await queue.flush();assert.equal(calls.length,2);allowed=true;queue.retainGeneration(2);assert.equal(queue.size(),0);
 let resolve,ack=0;const q2=createReelWatchQueue({now:()=>clock,send:()=>new Promise(r=>resolve=r)});q2.enqueue('p_reel_watch',body,()=>ack++);const inflight=q2.flush();q2.enqueue('p_reel_watch',{...body,seq:2,watch_ms:900},()=>ack++);resolve({ok:1});await Promise.resolve();await Promise.resolve();resolve({ok:1});await inflight;assert.equal(q2.size(),0);assert.equal(ack,1);
 const q3=createReelWatchQueue({now:()=>clock,send:async()=>{throw Error('offline')}});q3.enqueue('p_reel_watch',body);await q3.flush();assert.equal(q3.size(),1);
 assert.equal(reelWatchRetryDelay(1,'5',clock),5000);assert.equal(reelWatchRetryDelay(3,null,clock),4000);assert.equal(reelWatchRetryDelay(1,'86400',clock),1800000);
 console.log('PASS Reel watch queue 429 Retry-After, network retention, coalescing, in-flight ack, offline and generation isolation')
})().catch(e=>{console.error(e);process.exitCode=1});

(async()=>{
 const {createReelWatchQueue}=new Function(section('function reelWatchRetryDelay(','let reelWatchChannel=')+';return {createReelWatchQueue}')();
 let clock=4000000,stored=[],sent=[],reasons=[];
 const body={session:'b'.repeat(32),generation:4,seq:1,watch_ms:350};
 const q=createReelWatchQueue({now:()=>clock,persist:x=>stored=x,send:async()=>{throw Object.assign(Error('offline'),{status:503})}});
 q.enqueue('p_reel_watch',body);await q.flush();assert.equal(stored.length,1);
 const restored=createReelWatchQueue({now:()=>clock,initial:stored,send:async(a,b)=>{sent.push(b);return {ok:1}}});
 await restored.flush();assert.equal(sent.length,0);clock+=1000;await restored.flush();assert.equal(sent.length,1);assert.equal(restored.size(),0);
 const postLimit=createReelWatchQueue({now:()=>clock,report:x=>reasons.push(x),send:async(a,b)=>{if(b.session===body.session)throw Object.assign(Error('cap'),{status:429,code:'watch_post_limit',retryAfter:'86400'});sent.push(b);return {ok:1}}});
 postLimit.enqueue('p_reel_watch',body);postLimit.enqueue('p_reel_watch',{...body,session:'c'.repeat(32)});await postLimit.flush();assert.equal(postLimit.size(),1);assert.equal(sent.length,2);clock+=1800001;await postLimit.flush();assert.equal(postLimit.size(),0);assert(reasons.includes('watch event expired'));
 const rejected=createReelWatchQueue({now:()=>clock,send:async()=>{throw Object.assign(Error('revoked'),{status:404})},report:x=>reasons.push(x)});
 rejected.enqueue('p_reel_watch',body);await rejected.flush();assert.equal(rejected.size(),0);assert(reasons.includes('watch event rejected (404)'));
 console.log('PASS Reel watch checkpoint restoration, independent post cap, expiry and revoked visibility')
})().catch(e=>{console.error(e);process.exitCode=1});

{
 const {createReelGesture,reelSoundRead,reelSoundWrite}=new Function(section('function createReelGesture(','// Route and history data')+';return {createReelGesture,reelSoundRead,reelSoundWrite}')();
 let clock=0,id=0,active=true,playing=true,events=[];const timers=new Map();
 const advance=ms=>{const end=clock+ms;while(true){const due=[...timers].filter(([,x])=>x.at<=end).sort((a,b)=>a[1].at-b[1].at)[0];if(!due)break;clock=due[1].at;timers.delete(due[0]);due[1].fn()}clock=end};
 const g=createReelGesture({active:()=>active,now:()=>clock,schedule:(fn,ms)=>{timers.set(++id,{fn,at:clock+ms});return id},unschedule:n=>timers.delete(n),single:()=>{events.push('single');playing=!playing},double:()=>events.push('double'),hold:()=>{events.push('hold');const was=playing;playing=false;return was},release:(resume,allowed)=>{events.push('release');if(resume&&allowed)playing=true}});
 const event=(x=20,y=20,pointerId=1,isPrimary=true)=>({pointerId,isPrimary,button:0,clientX:x,clientY:y});
 const tap=()=>{g.down(event());advance(30);g.up(event())};
 tap();advance(249);assert.equal(events.length,0);advance(1);assert.deepEqual(events,['single']);assert.equal(playing,false);
 playing=true;events=[];tap();advance(80);tap();advance(300);assert.deepEqual(events,['double']);assert.equal(playing,true);
 events=[];g.down(event());advance(250);assert.equal(playing,false);g.up(event());advance(300);assert.deepEqual(events,['hold','release']);assert.equal(playing,true);
 playing=false;events=[];g.down(event());advance(300);g.up(event());assert.equal(playing,false);assert.deepEqual(events,['hold','release']);
 playing=true;events=[];g.down(event());g.move(event(20,70));advance(400);g.up(event(20,70));assert.equal(events.length,0);
 tap();g.cancel(false);advance(400);assert.equal(events.length,0);
 g.down(event());advance(260);active=false;g.cancel(false);assert.equal(playing,false);active=true;
 playing=true;events=[];g.down(event());g.down(event(22,22,2,false));advance(400);assert.equal(events.length,0);
 const storage=new Map(),access=()=>({getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)});assert.equal(reelSoundRead(1,access),false);reelSoundWrite(1,true,access);assert.equal(reelSoundRead(1,access),true);assert.equal(reelSoundRead(2,access),false);reelSoundWrite(1,false,access);assert.equal(reelSoundRead(1,access),false);assert.equal(reelSoundRead(1,()=>{throw Error('denied')}),false);reelSoundWrite(1,true,()=>{throw Error('denied')});
 console.log('PASS Reel single/double tap window, hold resume, manual pause, swipe, cancellation, multitouch and sound preference')
}

{
 const {reelSheetOwns,reelSheetBlocks,reelSheetResumeAllowed,reelSheetClockNudgeAllowed}=new Function('A',section('function reelSheetOwns(','function notifyReelSheet(')+';return {reelSheetOwns,reelSheetBlocks,reelSheetResumeAllowed,reelSheetClockNudgeAllowed}')((_,m)=>m.media||[]);
 const video={},other={};let current=true;const sheet={_mpReelPlayback:{video,valid:()=>current},media:[]};
 assert.equal(reelSheetBlocks(null,video),false);assert.equal(reelSheetOwns(sheet,video),true);assert.equal(reelSheetBlocks(sheet,video),false);
 assert.equal(reelSheetBlocks(sheet,other),true);assert.equal(reelSheetBlocks({},video),true);
 sheet.media=[{paused:false,ended:false}];assert.equal(reelSheetBlocks(sheet,video),true);sheet.media[0].paused=true;assert.equal(reelSheetBlocks(sheet,video),false);
 sheet._mpReelRecording={};assert.equal(reelSheetBlocks(sheet,video),true);sheet._mpReelRecording=null;current=false;assert.equal(reelSheetBlocks(sheet,video),true);
 current=true;video.paused=true;let manual=false;const x={video,authorized:true,pausedByUser:()=>manual};assert.equal(reelSheetResumeAllowed(sheet,x,false),true);manual=true;assert.equal(reelSheetResumeAllowed(sheet,x,false),false);manual=false;assert.equal(reelSheetResumeAllowed(sheet,x,true),false);sheet._mpReelRecording={};assert.equal(reelSheetResumeAllowed(sheet,x,false),false);sheet._mpReelRecording=null;video.error={code:3};assert.equal(reelSheetResumeAllowed(sheet,x,false),false);delete video.error;x.authorized=false;assert.equal(reelSheetResumeAllowed(sheet,x,false),false);x.authorized=true;video.paused=false;video.readyState=4;video.duration=2;video.currentTime=0;assert.equal(reelSheetClockNudgeAllowed(sheet,x,false),true);sheet._mpReelClockNudged=true;assert.equal(reelSheetClockNudgeAllowed(sheet,x,false),false);sheet._mpReelClockNudged=false;manual=true;assert.equal(reelSheetClockNudgeAllowed(sheet,x,false),false);manual=false;assert.equal(reelSheetClockNudgeAllowed(sheet,x,true),false);sheet._mpReelRecording={};assert.equal(reelSheetClockNudgeAllowed(sheet,x,false),false);sheet._mpReelRecording=null;x.authorized=false;assert.equal(reelSheetClockNudgeAllowed(sheet,x,false),false);
 console.log('PASS Reel-owned sheet policy, different video, voice playback, microphone and expired account/route')
}

{
 // Exercise the actual shared sheet lifecycle with a minimal DOM mock.
 const mock="class Event{constructor(type){this.type=type}};let dialog=null,active=null,pauses=0,cancels=0;const d={activeElement:null,body:{append(){}}};function node(){return {isConnected:true,classList:{add(){},contains(){return false}},listeners:{},setAttribute(){},append(){},addEventListener(n,f){(this.listeners[n]??=[]).push(f)},dispatchEvent(e){for(const f of this.listeners[e.type]||[])f(e)},showModal(){},close(){},remove(){this.isConnected=false}}}const btn=()=>node(),A=()=>[],bindSheetViewport=()=>()=>{},enableSheetDrag=()=>{},stopPostAudio=()=>{};function pause(){pauses++;if(active)active.paused=true;active=null}";
 const body=section('let sheetSequence=0,','function enableSheetDrag(');
 new Function('assert',mock+body+";const video={paused:false};active=video;d.activeElement={isConnected:true,focus(){}};const token={video,valid:()=>true,cancelGesture:()=>cancels++};const a=sheet('Comments',()=>{},token);assert.equal(pauses,0);assert.equal(cancels,1);assert.equal(a._mpReelPlayback,token);close();assert.equal(pauses,0);const b=sheet('Share',()=>{},token);const c=sheet('Quality',()=>{});assert.equal(b.isConnected,false);assert.equal(pauses,1);assert.equal(c._mpReelPlayback,undefined);close();assert.equal(pauses,2);")(assert);
 console.log('PASS actual sheet open/close retains Reel and pauses for unrelated destinations')
}

{
 const {reelRouteKey,reelRouteComment,reelReturnState,reelHistoryPatch,reelLink}=new Function(section('function reelRouteKey(','function reelsView(')+';return {reelRouteKey,reelRouteComment,reelReturnState,reelHistoryPatch,reelLink}')();
 const pk='AbC12345678',route='#/reels/'+pk,now=2000000;
 assert.equal(reelRouteKey('#/reels'),null);assert.equal(reelRouteKey(route),pk);assert.equal(reelRouteKey(route+'/extra'),undefined);assert.equal(reelRouteKey(route+'/profile'),pk);assert.equal(reelRouteKey(route+'/explore/'+ 'a'.repeat(32)),pk);assert.equal(reelRouteKey(route+'/explore/bad'),undefined);assert.equal(reelRouteComment(route+'/profile'),null);assert.equal(reelRouteKey(route+'/9007199254740993'),pk);assert.equal(reelRouteComment(route+'/9007199254740993'),'9007199254740993');assert.equal(reelRouteComment(route),null);for(const suffix of ['/0','/012','/42?x=1','/1/2']){assert.equal(reelRouteKey(route+suffix),undefined);assert.equal(reelRouteComment(route+suffix),null)}assert.equal(reelRouteKey('#/reels/%3Cscript%3E'),undefined);assert.equal(reelLink(pk),route);assert.equal(reelLink('bad'),null);
 const state={other:1,mpReelReturn:{route,account:7,generation:2,pk,time:3.25,paused:true,saved:now}};
 assert.deepEqual(reelReturnState(state,route,7,2,now),{pk,time:3.25,paused:true});assert.equal(reelReturnState(state,route,8,2,now),null);assert.equal(reelReturnState(state,route,7,3,now),null);assert.equal(reelReturnState(state,'#/reels',7,2,now),null);assert.equal(reelReturnState(state,route,7,2,now+1800001),null);assert.equal(reelReturnState({...state,mpReelReturn:{...state.mpReelReturn,time:121}},route,7,2,now),null);assert.equal(reelHistoryPatch(state,{mpCommentReturn:null}).other,1);
 const chat=new Function(section('function chatToken(','function hydrateChat(')+';return chatToken')();assert(chat('[[reel:'+pk+']]').includes(route));assert(chat('[[post:'+pk+']]').includes('#/p/'+pk));assert.equal(chat('[[reel:<script>]]'),null);
 console.log('PASS Reel deep-link validation, account-bound history checkpoints and chat references')
}

{
 const {reelSeekTarget,reelSeekStatus,reelApplySeek}=new Function(section('function reelSeekTarget(','function reelClockProbe(')+';return {reelSeekTarget,reelSeekStatus,reelApplySeek}')();
 const loopVideo={loop:true,set currentTime(time){assert.equal(this.loop,false);this.at=time}};reelApplySeek(loopVideo,.75);assert.equal(loopVideo.at,.75);assert.equal(loopVideo.loop,false);
 assert.equal(reelSeekTarget(10,2),1.95);assert.equal(reelSeekTarget(-1,2),0);assert.equal(reelSeekTarget(1,NaN),null);
 const intent={time:.75,started:100};const video={readyState:4,seeking:true,currentTime:0};
 assert.equal(reelSeekStatus(intent,video,200),'pending');assert.equal(reelSeekStatus(intent,video,2600),'timeout');
 video.seeking=false;video.currentTime=.75;assert.equal(reelSeekStatus(intent,video,2600),'settled');
 video.readyState=1;assert.equal(reelSeekStatus(intent,video,200),'pending');
 console.log('PASS bounded seek target and actual decoded seek settlement')
}
{
 const probe=new Function(section('function reelClockProbe(','function reelVisibleSlot(')+';return reelClockProbe')();
 let state=null,r;for(let t=0;t<=2500;t+=250){r=probe(state,0,t,true);state=r.state;assert.equal(r.stalled,t===2500)}
 r=probe(state,.2,2750,true);assert.equal(r.stalled,false);assert.equal(r.state.since,2750);
 r=probe(r.state,0,3000,true);assert.equal(r.stalled,false); // loop wrap
 assert.equal(probe(r.state,0,3250,false).state,null); // user pause, background, blocked sheet
 assert.equal(probe(r.state,0,9000,true).stalled,false); // suspended timer
 assert.equal(probe(null,NaN,0,true).state,null);
 console.log('PASS frozen media clock detection, loop progress, blocked playback and timer suspension')
}
{
 const {reelNetworkQuality,reelAdaptDecision,reelRecentStalls,reelQualityLabel}=new Function(section('function reelPreloadPolicy(','async function reelLoadWithRetry(')+';return {reelNetworkQuality,reelAdaptDecision,reelRecentStalls,reelQualityLabel}')();
 const available=['original','medium','low'],fast={effectiveType:'4g',downlink:12,rtt:50},weak={saveData:true},metadata={bytes:1000000,duration_ms:2000};
 assert.equal(reelNetworkQuality(available,'auto',weak,null,10000,metadata),'low');
 assert.equal(reelNetworkQuality(available,'auto',{},null,10000,metadata),'medium');
 assert.equal(reelNetworkQuality(available,'auto',fast,{mbps:.8,at:10000},10000,metadata),'low');
 assert.equal(reelNetworkQuality(available,'auto',fast,null,10000,metadata),'original');
 assert.equal(reelNetworkQuality(available,'auto',fast,null,10000,{bytes:8000000,duration_ms:2000}),'medium');
 assert.equal(reelNetworkQuality(['original'],'low',weak,null,10000,metadata),'original');
 assert.equal(reelNetworkQuality(['medium','original'],'low',fast,null,10000,metadata),'medium');
 assert.equal(reelNetworkQuality(available,'original',weak,null,10000,metadata),'original');
 assert.equal(reelQualityLabel('low'),'360p');assert.equal(reelQualityLabel('medium'),'540p');
 const state={available,loaded:'original',preference:'auto',connection:fast,now:12000,metadata,stallTimes:[3000,10000],stableSince:0,lastSwitch:0,active:true,buffered:true};
 assert.equal(reelAdaptDecision(state),'medium');assert.equal(reelAdaptDecision({...state,stallTimes:[1000,10000]}),null);
 assert.equal(reelAdaptDecision({...state,active:false}),null);assert.equal(reelAdaptDecision({...state,preference:'original'}),null);
 assert.equal(reelAdaptDecision({...state,loaded:'low',stallTimes:[],stableSince:3000}),'medium');
 assert.equal(reelAdaptDecision({...state,loaded:'low',stallTimes:[],stableSince:5000}),null);
 assert.equal(reelAdaptDecision({...state,loaded:'low',stallTimes:[],stableSince:0,buffered:false}),null);
 assert.equal(reelAdaptDecision({...state,loaded:'low',stallTimes:[],stableSince:0,connection:{}}),null);
 assert.equal(reelAdaptDecision({...state,stallTimes:[],connection:weak}),'low');
 assert.equal(reelRecentStalls([1,2000,12000,13000],12000).join(','),'2000,12000');
 console.log('PASS adaptive quality actual renditions, two-stall downshift, stable active upgrade and manual preference')
}
{
 const {reelThroughputSample,reelPreloadPolicy,reelBufferedFor}=new Function(section('function reelThroughputSample(','async function reelLoadWithRetry(')+';return {reelThroughputSample,reelPreloadPolicy,reelBufferedFor}')();
 const fast={effectiveType:'4g',downlink:12,rtt:50};
 assert.deepEqual(reelPreloadPolicy(fast,null,1000),{depth:2,low:false});
 assert.deepEqual(reelPreloadPolicy({},null,1000),{depth:1,low:false});
 assert.deepEqual(reelPreloadPolicy({...fast,saveData:true},null,1000),{depth:1,low:true});
 assert.deepEqual(reelPreloadPolicy(fast,null,1000,'low'),{depth:1,low:true});
 assert.deepEqual(reelPreloadPolicy(fast,null,1000,'auto',false),{depth:0,low:false});
 let sample=reelThroughputSample(null,{transferSize:100000,responseStart:100,responseEnd:1100},1100);
 assert.equal(sample.mbps,.8);assert.deepEqual(reelPreloadPolicy(fast,sample,1100),{depth:1,low:true});
 assert.equal(reelThroughputSample(sample,{transferSize:0,responseStart:1200,responseEnd:1300},1300),sample);
 assert.equal(reelThroughputSample(sample,{transferSize:2000,responseStart:1200,responseEnd:1300},1300),sample);
 assert.equal(reelThroughputSample(sample,{transferSize:100000,responseStart:100,responseEnd:1100},1300),sample);
 sample=reelThroughputSample(sample,{transferSize:1000000,responseStart:1200,responseEnd:2200},2200);
 assert(Math.abs(sample.mbps-3.32)<.001);assert.equal(reelPreloadPolicy(fast,sample,2200).depth,1);
 assert.equal(reelPreloadPolicy(fast,sample,50000).depth,2);
 const video={readyState:3,currentTime:1,duration:3,buffered:{length:1,start:()=>0,end:()=>1.4}};
 assert.equal(reelBufferedFor(video),false);video.buffered.end=()=>1.5;assert.equal(reelBufferedFor(video),true);video.readyState=1;assert.equal(reelBufferedFor(video),false);
 console.log('PASS adaptive preload: real transfer EWMA, expiry, weak/saver/offline policy and half-second buffer gate')
}
{
 const {reelPreviewData,reelFrameReady}=new Function(section('function reelPreviewData(','function createReelVideoPool(')+';return {reelPreviewData,reelFrameReady}')();
 const png='data:image/png;base64,AAAA';
 assert.equal(reelPreviewData({sensitive:0},{lqip:png}),png);assert.equal(reelPreviewData({sensitive:1},{lqip:png}),null);
 assert.equal(reelPreviewData({}, {lqip:'https://outside.invalid/x'}),null);assert.equal(reelPreviewData({}, {lqip:'data:image/svg+xml;base64,AAAA'}),null);assert.equal(reelPreviewData({}, {lqip:png+'A'.repeat(601)}),null);
 const v={readyState:1,error:null,hasAttribute:()=>true},x={video:v,sourceStarted:20};
 assert.equal(reelFrameReady(x,v,20,true),false);v.readyState=2;assert.equal(reelFrameReady(x,v,20,true),true);
 assert.equal(reelFrameReady(x,v,10,true),false);assert.equal(reelFrameReady(x,{},20,true),false);assert.equal(reelFrameReady(x,v,20,false),false);
 x.restore={time:1};assert.equal(reelFrameReady(x,v,20,true),false);x.restore=null;x.seekIntent={time:1};assert.equal(reelFrameReady(x,v,20,true),false);x.seekIntent=null;v.error={code:3};assert.equal(reelFrameReady(x,v,20,true),false);
 console.log('PASS safe Reel preview and decoded-frame ownership/restore guards')
}
{
 const {createReelVideoPool,reelPoolVictim}=new Function(section('function createReelVideoPool(','function reelVisibleSlot(')+';return {createReelVideoPool,reelPoolVictim}')();
 let created=0;const pool=createReelVideoPool(()=>({id:++created})),entries=Array.from({length:205},()=>({video:null}));
 for(let current=0;current<200;current++){for(const i of [current,current-1,current+1,current+2]){const x=entries[i];if(!x||x.video)continue;let v=pool.acquire(x);if(!v){const victim=reelPoolVictim(entries,current,x);assert(victim&&victim!==entries[current]);assert(pool.release(victim));victim.video=null;v=pool.acquire(x)}assert(v);x.video=v;assert.equal(pool.acquire(x),v)}
 assert(pool.count<=4);assert.equal(new Set(entries.filter(x=>x.video).map(x=>x.video)).size,pool.count)}
 assert.equal(created,4);for(const x of entries)if(x.video){assert(pool.release(x));x.video=null}assert.equal(pool.count,0);assert.equal(pool.size,4);assert.equal(pool.release(entries[0]),false);
 console.log('PASS four reusable Reel videos across 200 selections, unique ownership and eviction')
}
{
 const {reelQoeNew,reelQoeFrame,reelQoeTick,reelQoeRow,reelQoeMerge}=new Function(section('function reelQoeNetwork(','function createReelWatchQueue(')+';return {reelQoeNew,reelQoeFrame,reelQoeTick,reelQoeRow,reelQoeMerge}')();
 const s=reelQoeNew('low','slow',1000,900);reelQoeFrame(s,1150);reelQoeFrame(s,1200);
 reelQoeTick(s,1200,true,false,{totalVideoFrames:10,droppedVideoFrames:1});
 reelQoeTick(s,1300,true,true,{totalVideoFrames:20,droppedVideoFrames:3});
 reelQoeTick(s,1600,true,true,{totalVideoFrames:25,droppedVideoFrames:3});
 reelQoeTick(s,1800,false,false,{totalVideoFrames:30,droppedVideoFrames:4});
 const row=reelQoeRow(s,2000);assert.equal(row.ttff_ms,250);assert.equal(row.stalls,1);assert.equal(row.stall_ms,500);assert.equal(row.frames,15);assert.equal(row.dropped,2);
 assert.equal(reelQoeMerge(row,row).plays,2);assert.equal(reelQoeMerge(row,row).ttff_ms,500);assert.equal(reelQoeRow(reelQoeNew('original','unknown',0),100).first_frames,0);
 console.log('PASS aggregate QoE first frame, distinct stall episode, frame deltas and merge')
}
{
 const {reelVirtualWindow,reelObservedSlot,reelFailureDecision,reelProgressPaintDue}=new Function(section('function reelVirtualWindow(','function reelVisibleSlot(')+';return {reelVirtualWindow,reelObservedSlot,reelFailureDecision,reelProgressPaintDue}')();
 for(let i=0;i<200;i++){const [a,b]=reelVirtualWindow(200,i);assert.equal(b-a,7);assert.equal(a<=i&&i<b,true)}
 assert.equal(reelVirtualWindow(3,2).join(','),'0,3');assert.equal(reelVirtualWindow(200,199).join(','),'193,200');
 const records=[{target:1,isIntersecting:true,intersectionRatio:.59},{target:2,isIntersecting:true,intersectionRatio:.8},{target:3,isIntersecting:true,intersectionRatio:.6}];
 assert.equal(reelObservedSlot(records,x=>x),2);assert.equal(reelObservedSlot([records[0]],x=>x),null);
 const state={active:true,hidden:false,blocked:false,manual:false,attempts:0,hasNext:true,consecutive:0};
 assert.equal(reelFailureDecision(state),'retry');assert.equal(reelFailureDecision({...state,attempts:1}),'skip');assert.equal(reelFailureDecision({...state,attempts:1,consecutive:3}),'stop');assert.equal(reelFailureDecision({...state,attempts:1,hasNext:false}),'stop');assert.equal(reelFailureDecision({...state,manual:true}),'defer');assert.equal(reelFailureDecision({...state,hidden:true}),'defer');
 assert.equal(reelProgressPaintDue(1000,1100),false);assert.equal(reelProgressPaintDue(1000,1200),true);assert.equal(reelProgressPaintDue(1000,1100,true),true);
 const snap=new Function(section('function reelSnapSlot(','function reelVisibleSlot(')+';return reelSnapSlot')();
 const card=(top)=>({isConnected:true,getBoundingClientRect:()=>({top,bottom:top+100})});
 const make=(scrollTop)=>({clientHeight:100,scrollTop,getBoundingClientRect:()=>({top:0})});
 const rows=at=>[0,1,2].map(i=>({cardEl:card(i*100-at)}));
 assert.equal(snap(make(100),rows(100),null),1);
 assert.equal(snap(make(50),rows(50),null),null);
 assert.equal(snap(make(65),rows(65),null),1);
 const virtual=rows(200);virtual[2]={cardEl:{isConnected:false},placeholder:card(0)};
 assert.equal(snap(make(200),virtual,null),2);
 assert.equal(snap(make(300),rows(300),card(0)),3);
 assert.equal(snap(make(100),rows(0),null),null);
 console.log('PASS seven-card window over 200 selections, observer threshold, verified snap geometry, bounded recovery and throttled progress')
}
{
 const slot=new Function(section('function reelVisibleSlot(','function reelsView(')+';return reelVisibleSlot')();
 const scroller={getBoundingClientRect:()=>({top:40})},card=top=>({getBoundingClientRect:()=>({top})});
 const entries=[{cardEl:card(-400)},{cardEl:card(37)},{cardEl:card(480)}];
 assert.equal(slot(scroller,entries,null),1);assert.equal(slot(scroller,entries,card(40)),3);
 console.log('PASS nearest Reel slide uses actual viewport geometry, including end slide')
}

(async()=>{
 const {createReelWatchQueue}=new Function(section('function reelWatchRetryDelay(','let reelWatchChannel=')+';return {createReelWatchQueue}')();
 let clock=6000000,writes=0,calls=0;
 const queue=createReelWatchQueue({now:()=>clock,persist:()=>writes++,send:async()=>{if(++calls===1)throw Object.assign(Error('rate'),{status:429,retryAfter:'5'});return {ok:1}}});
 await queue.flush();assert.equal(writes,0);assert.equal(calls,0);
 assert(queue.enqueue('p_reel_watch',{session:'d'.repeat(32),generation:1,seq:1,watch_ms:250}));
 await queue.flush();const saved=writes;
 for(let i=0;i<4;i++){clock+=1000;await queue.flush()}
 assert.equal(calls,1);assert.equal(writes,saved);assert.equal(queue.size(),1);
 clock+=1000;await queue.flush();assert.equal(calls,2);assert.equal(queue.size(),0);
 const drained=writes;await queue.flush();assert.equal(writes,drained);
 console.log('PASS prompt Reel watch retry polling respects Retry-After without idle storage writes')
})().catch(e=>{console.error(e);process.exitCode=1});

(async()=>{
 const {createReelWatchQueue}=new Function(section('function reelWatchRetryDelay(','let reelWatchChannel=')+';return {createReelWatchQueue}')();
 let sends=0,stored=[];const q=createReelWatchQueue({persist:items=>stored=items,send:async()=>{sends++;throw Error('uncertain delivery')}});
 assert(q.enqueue('p_reel_qoe',{session:'a'.repeat(32),generation:0,rows:[{quality:'low'}]}));assert.equal(stored.length,0);
 await q.flush();assert.equal(q.size(),0);await q.flush();assert.equal(sends,1);
 console.log('PASS QoE never persists or retries an uncertain aggregate submission')
})().catch(e=>{console.error(e);process.exitCode=1});
{
 const {reelFeedChoice,reelFeedRead,reelFeedWrite}=new Function(section('function reelFeedChoice(','function reelRouteKey(')+';return {reelFeedChoice,reelFeedRead,reelFeedWrite}')();
 const data=new Map(),storage=()=>({getItem:k=>data.get(k),setItem:(k,v)=>data.set(k,v)});
 assert.equal(reelFeedRead(1,storage),'for_you');reelFeedWrite(1,'friends',storage);reelFeedWrite(2,'following',storage);
 assert.equal(reelFeedRead(1,storage),'friends');assert.equal(reelFeedRead(2,storage),'following');
 assert.equal(reelFeedChoice('invalid'),'for_you');assert.equal(reelFeedRead(3,()=>{throw Error('storage disabled')}),'for_you');
 console.log('PASS account-isolated Reel feed preference and invalid storage fallback')
}

{
 const {reactionTransition}=new Function(section('function reactionTransition(','function paintReaction(')+';return {reactionTransition}')();
 assert.deepEqual(reactionTransition({reaction:0,like_c:1200},1),{reaction:1,like_c:1201});
 assert.deepEqual(reactionTransition({reaction:1,like_c:1201},5),{reaction:5,like_c:1201});
 assert.deepEqual(reactionTransition({reaction:5,like_c:1201},0),{reaction:0,like_c:1200});
 assert.deepEqual(reactionTransition({reaction:1,like_c:null},0),{reaction:0,like_c:null});
 assert.deepEqual(reactionTransition({reaction:1,like_c:0},0),{reaction:0,like_c:0});
 const count=new Function(section('function compactCount(','// Shared optimistic transition')+';return compactCount')();
 assert.equal(count(1200),'1.2K');assert.equal(count(0),'0');
 console.log('PASS shared reaction transitions and compact counts');
}

{
 const {reelCommentPositionKey,reelCommentPositionSave,commentScrollSnapshot,commentScrollRestore}=new Function('const A=(s,list)=>list.rows;'+section('const reelCommentPositions=new Map();','function comments(p,c,focus=')+';return {reelCommentPositionKey,reelCommentPositionSave,commentScrollSnapshot,commentScrollRestore}')();
 const cache=new Map();for(let n=0;n<30;n++)reelCommentPositionSave(cache,reelCommentPositionKey(1,0,'p'+n),{top:n});
 assert.equal(cache.size,24);assert(!cache.has(reelCommentPositionKey(1,0,'p0')));assert(!cache.has(reelCommentPositionKey(2,0,'p29')));assert(!cache.has(reelCommentPositionKey(1,1,'p29')));
 const row={dataset:{commentId:'7'},getBoundingClientRect:()=>({top:90,bottom:150})};const list={rows:[row],getBoundingClientRect:()=>({top:100}),scrollTop:200,scrollHeight:1000,clientHeight:300};
 const snap=commentScrollSnapshot(list);assert.deepEqual(snap,{top:200,anchor:'7',offset:-10});
 list.scrollTop=0;row.getBoundingClientRect=()=>({top:330,bottom:390});commentScrollRestore(list,snap);assert.equal(list.scrollTop,240);
 list.rows=[];commentScrollRestore(list,snap);assert.equal(list.scrollTop,200);
 commentScrollRestore(list,{top:9999});assert.equal(list.scrollTop,700);
 console.log('PASS Reel comment positions bounded, account scoped and anchor restored');
}

{
 const {studioRecorderMime,studioCaptureBudget}=new Function(section('function studioRecorderMime(','function studioCapture(')+';return {studioRecorderMime,studioCaptureBudget}')();
 assert.equal(studioRecorderMime({isTypeSupported:t=>t==='video/webm'}),'video/webm');assert.equal(studioRecorderMime({isTypeSupported:t=>t==='video/mp4'||t==='video/webm'}),'video/mp4');assert.equal(studioRecorderMime(null),null);assert.equal(studioRecorderMime({isTypeSupported(){throw Error('unsupported')}}),null);
 const c={video_bytes:24000000,max_bytes:12000000,video_seconds:120,reel_editor:true},edit={clips:[{start:0,end:10,blob:{size:1000000}}],music:{size:500000}};assert.deepEqual(studioCaptureBudget(c,edit),{seconds:50,bytes:10500000,slots:4});assert.deepEqual(studioCaptureBudget({...c,reel_editor:false},edit),{seconds:50,bytes:22500000,slots:4});assert.equal(studioCaptureBudget({...c,video_seconds:5},edit).seconds,0);assert.equal(studioCaptureBudget(c,{clips:Array.from({length:5},()=>({start:0,end:20,blob:{size:3000000}}))}).slots,0);
 console.log('PASS studio recorder MIME feature detection, source budgets and segment bounds');
}

{
 const {reelLocalPlan,reelLocalMux,reelPlainMp4,reelLocalSupported}=new Function(section('function reelAudioFade(','// REELS BEGIN: timeline editor')+';return {reelLocalPlan,reelLocalMux,reelPlainMp4,reelLocalSupported}')();
 const clip={blob:new Blob(['synthetic']),start:0,end:2,duration:2,filter:'original',transition:'cut'},edit={clips:[clip],original:1,musicGain:.5,musicStart:0};
 const p=reelLocalPlan(edit,{max_bytes:700000,video_bytes:2000000,video_seconds:60});
 assert.throws(()=>reelLocalPlan({...edit,audioFade:3},{max_bytes:700000}));const {reelAudioFade}=new Function(section('function reelAudioFade(','function reelLocalPlan(')+';return {reelAudioFade}')();assert.equal(reelAudioFade(.5,2),.25);assert.equal(reelAudioFade(3,.5),.5);assert.throws(()=>reelAudioFade(2,NaN));assert.throws(()=>reelAudioFade(2,2.1));const checkCatalogue=new Function(section('function reelCatalogueDraftIssue(','function reelAudioFade(')+';return reelCatalogueDraftIssue')();assert(checkCatalogue({slides:[{}]},{music:'l:test.wav'}));assert(checkCatalogue({slides:[{catalogueMix:'l:test.wav'}]},{music:''}));assert(checkCatalogue({slides:[{catalogueMix:'l:test.wav'}]},{music:'l:other.wav'}));assert.equal(checkCatalogue({slides:[{catalogueMix:'l:test.wav'}]},{music:'l:test.wav'}),'');assert.equal(checkCatalogue({slides:[{}]},{music:''}),'');assert.equal(p.budget,630000);assert(p.bitrate<=2500000);assert(p.reduced);assert.throws(()=>reelLocalPlan({...edit,clips:[{...clip,end:121}]},{max_bytes:1000000}));assert.throws(()=>reelLocalPlan(edit,{max_bytes:90000}));
 assert.equal(reelLocalSupported({isSecureContext:false}),false);
 const video={description:new Uint8Array([1,66,0,31,255,225,0]),samples:[{data:new Uint8Array([0,0,0,1,0x65]),duration:2000000,timestamp:0,key:true}]};
 const audio={description:new Uint8Array([0x11,0x90]),samples:[{data:new Uint8Array([1,2,3]),duration:96000,timestamp:0,key:true}]};
 const out=reelLocalMux(video,audio,p);assert(out.size<p.budget);assert.equal(out.type,'video/mp4');assert.throws(()=>reelLocalMux({...video,samples:[video.samples[0],video.samples[0]]},audio,p));assert.throws(()=>reelLocalMux(video,audio,{...p,budget:20}));
 (async()=>{assert(await reelPlainMp4(out,60));assert(!await reelPlainMp4(new Blob(['not a video']),60));const b=new Uint8Array(await out.arrayBuffer());const dv=new DataView(b.buffer);const types=[];for(let at=0;at<b.length;at+=dv.getUint32(at))types.push(String.fromCharCode(...b.slice(at+4,at+8)));assert.deepEqual(types,['ftyp','moov','mdat']);assert(!await reelPlainMp4(out,1));console.log('PASS local export limits, mux structure, sample order and fallback gate')})().catch(e=>{console.error(e);process.exitCode=1});
}

(async()=>{
 const {reelLocalAwait}=new Function(section('function reelLocalAwait(','function reelLocalMediaEvent(')+';return {reelLocalAwait}')();
 const controller=new AbortController(),waiting=reelLocalAwait(new Promise(()=>{}),controller.signal,5000);controller.abort();await assert.rejects(waiting,/cancelled/);assert.equal(await reelLocalAwait(Promise.resolve(7),new AbortController().signal),7);console.log('PASS local export asynchronous cancellation and settled operation')
})().catch(e=>{console.error(e);process.exitCode=1});

{
 const {reelEditLength,reelEditSplit,reelEditValidClip,reelEditValidLayers,reelEditFilter,reelEditLocalOnly}=new Function(section('function reelEditPresets(','function reelLocalSupported(')+';return {reelEditLength,reelEditSplit,reelEditValidClip,reelEditValidLayers,reelEditFilter,reelEditLocalOnly}')();
 const clips=[{start:0,end:4,speed:2}];assert.equal(reelEditLength(clips[0]),2);assert(reelEditSplit(clips,0,2));assert.equal(clips.reduce((n,x)=>n+reelEditLength(x),0),2);assert(!reelEditSplit(clips,0,.1));assert(!reelEditValidClip({speed:3}));assert(!reelEditValidClip({brightness:Infinity}));assert.equal(reelEditFilter({filter:'mono',intensity:0}),'none');assert(reelEditFilter({filter:'mono',intensity:.5}).includes('grayscale(0.500)'));
 const layer={kind:'text',text:'<script>',font:'sans-serif',color:'#ffffff',background:true,x:.5,y:.5,start:0,end:1};assert(reelEditValidLayers([layer]));assert(!reelEditValidLayers([{...layer,font:'url(bad)'}]));assert(!reelEditValidLayers([{...layer,end:61}]));assert(!reelEditValidLayers(Array(9).fill(layer)));assert(reelEditLocalOnly({clips,layers:[layer]}));assert(reelEditLocalOnly({clips:[{start:0,end:1}],voice:new Blob(['audio'])}));console.log('PASS bounded local timeline split, speed, filters and overlay validation');
}

{
 const {reelEditColorMatrix,reelEditColorPixels,reelEditFilter}=new Function(section('function reelEditPresets(','function reelLocalSupported(')+';return {reelEditColorMatrix,reelEditColorPixels,reelEditFilter}')();
 const rgba=new Uint8ClampedArray([200,100,50,255]);assert.deepEqual([...reelEditColorPixels(rgba.slice(),reelEditColorMatrix('none'))],[200,100,50,255]);assert.deepEqual([...reelEditColorPixels(rgba.slice(),reelEditColorMatrix('brightness(0.5)'))],[100,50,25,255]);const mono=reelEditColorPixels(rgba.slice(),reelEditColorMatrix('grayscale(1)'));assert.equal(mono[0],mono[1]);assert.equal(mono[1],mono[2]);assert.equal(mono[3],255);for(const filter of ['original','warm','cool','mono','vivid','soft','vintage','dramatic','fade','noir'])assert(reelEditColorMatrix(reelEditFilter({filter,intensity:.8,brightness:1.1,contrast:.9,saturation:1.3,warmth:-.5})).every(Number.isFinite));assert.throws(()=>reelEditColorMatrix('url(evil)'));assert.throws(()=>reelEditColorMatrix('brightness(999)'));console.log('PASS bounded software colour filter fallback and literal filter validation');
}

{
 const {captionCompletion,captionCompletionApply,reelDetailsPrivacy}=new Function(section('function captionCompletion(','function composerTagField(')+';return {captionCompletion,captionCompletionApply,reelDetailsPrivacy}')();
 const at=captionCompletion('Hello @e2e',10,10);assert.deepEqual(at,{mark:'@',query:'e2e',from:6,to:10});assert.deepEqual(captionCompletionApply('Hello @e2e',at,'e2e_owner'),{value:'Hello @e2e_owner ',at:17});
 assert.equal(captionCompletion('a@foo',5,5),null);assert.equal(captionCompletion('@foobar',4,4),null);assert.equal(captionCompletion('#tag',4,2),null);assert.equal(captionCompletionApply('@foo',captionCompletion('@foo',4,4),'<script>'),null);assert.equal(captionCompletionApply('a'.repeat(2196)+' @ab',captionCompletion('a'.repeat(2196)+' @ab',2200,2200),'abcdef'),null);assert.equal(captionCompletion('#भारत',5,5).query,'भारत');
 assert.equal(reelDetailsPrivacy(0,0),'');assert.match(reelDetailsPrivacy(3,0),/restricted draft/);assert.match(reelDetailsPrivacy(0,1),/public account/);console.log('PASS bounded caption completion, literal suggestions and explicit Reel privacy');
}

{
 const {uploadOffset,uploadToken}=new Function(section('function uploadOffset(','async function resumeVideo(')+';return {uploadOffset,uploadToken}')();
 const token='a'.repeat(32);assert.equal(uploadToken(token,token),token);assert.throws(()=>uploadToken('other'));assert.throws(()=>uploadToken(token,'b'.repeat(32)));assert.equal(uploadOffset({received:524288,total:800000},800000,524288),524288);assert.equal(uploadOffset({received:800000,completed:true},800000,524288),800000);for(const status of [{received:12},{received:-1},{received:900000},{received:0,completed:true},{received:0,total:999}])assert.throws(()=>uploadOffset(status,800000,524288));const can=new Function(section('function canCheckpointCloud(','async function checkpointReelCloud(')+';return canCheckpointCloud')();assert(can(null,token));assert(can({client_key:token},token));assert(!can({client_key:'b'.repeat(32)},token));console.log('PASS chunk resume receipt and cloud draft ownership safeguards');
}

{
 const {reelEditValidClip,reelEditValidLayers,reelEditSplit}=new Function(section('function reelEditPresets(','function reelLocalSupported(')+';return {reelEditValidClip,reelEditValidLayers,reelEditSplit}')();
 for(const [name,min,max] of [['speed',.5,2],['intensity',0,1],['brightness',.5,1.5],['contrast',.5,1.5],['saturation',0,2],['warmth',-1,1]]){assert(reelEditValidClip({[name]:min}));assert(reelEditValidClip({[name]:max}));for(const v of [min-.001,max+.001,NaN,Infinity])assert(!reelEditValidClip({[name]:v}),name)}
 const layer={kind:'text',text:'literal',font:'sans-serif',color:'#ffffff',background:false,x:.5,y:.5,start:0,end:1};
 for(const name of ['x','y'])for(const v of [.049,.951,Infinity,NaN])assert(!reelEditValidLayers([{...layer,[name]:v}]),name);
 for(const patch of [{start:-.01},{end:60.01},{start:1,end:1},{end:Infinity}])assert(!reelEditValidLayers([{...layer,...patch}]));
 const clips=Array.from({length:5},()=>({start:0,end:2,speed:1}));assert(!reelEditSplit(clips,0,1));assert.equal(clips.length,5);
 console.log('PASS Phase 5.8 edit slider boundaries, overlay bounds and five-clip limit');
}


const csvCell=new Function(section('function reelCsvCell(','function reelInsights(')+';return reelCsvCell')();
for(const value of ['=1+1','+SUM(A1)','-1+2','@SUM(A1)','  =1','\t@A1','\r=1'])assert.equal(csvCell(value),'"\''+value+'"');
assert.equal(csvCell('a,"b"'),'"a,""b"""');assert.equal(csvCell(20),'"20"');
console.log('PASS CSV formula prefixes and quoted field escaping');

const wellbeingElapsed=new Function(section('function wellbeingElapsed(','function tickWellbeing(')+';return wellbeingElapsed')();
assert.equal(wellbeingElapsed(1000,6000,true,true),5);
assert.equal(wellbeingElapsed(1000,6000,false,true),0);
assert.equal(wellbeingElapsed(1000,6000,true,false),0);
assert.equal(wellbeingElapsed(0,6000,true,true),0);
assert.equal(wellbeingElapsed(1000,3601000,true,true),0);
assert.equal(wellbeingElapsed(6000,1000,true,true),0);
console.log('PASS wellbeing counts only consecutive active samples and discards hidden/background gaps');
const reelShortcut=new Function(section('function reelShortcut(','function reelsView(')+';return reelShortcut')();for(const [key,action] of [['ArrowDown','next'],['J','next'],['ArrowUp','previous'],['k','previous'],[' ','play'],['M','mute'],['L','like'],['C','comments']]){assert.equal(reelShortcut(key),action);assert.equal(reelShortcut(key,true),null)}assert.equal(reelShortcut('Tab'),null);assert.equal(reelShortcut('Escape'),null);console.log('PASS focused Reel shortcut mapping and blocked inputs');
;(async()=>{const support=new Function(section('async function reelCodecSupport(','let reelCapabilityPending=')+section('function reelLocalAwait(','function reelLocalMediaEvent(')+';return reelCodecSupport')();const calls=[];const env={VideoEncoder:{isConfigSupported:async()=>{calls.push('video');return {supported:false}}},AudioEncoder:{isConfigSupported:async()=>{calls.push('audio');return {supported:true}}}};assert.equal(await support(env,{}, {},new AbortController().signal),false);assert.deepEqual(calls,['video']);calls.length=0;env.VideoEncoder.isConfigSupported=async()=>{calls.push('video');return {supported:true}};assert.equal(await support(env,{}, {},new AbortController().signal),true);assert.deepEqual(calls,['video','audio']);console.log('PASS sequential codec capability and unsupported-video short circuit')})().catch(e=>{console.error(e);process.exitCode=1});

const exportOptions=new Function(section('function reelExportOptions(','function reelDataExport(')+';return reelExportOptions')()();
assert.equal(exportOptions.length,16);assert.equal(new Set(exportOptions.map(x=>x[0])).size,16);assert.deepEqual(exportOptions[2],['creator_stats','Creator statistics']);assert.deepEqual(exportOptions[3],['watches','Watch history']);assert.deepEqual(exportOptions[15],['reports','Reports I submitted']);console.log('PASS Reel export labels match all 16 account-data sections');

{const {reelEditValidLayers}=new Function(section('function reelEditPresets(','function reelLocalSupported(')+';return {reelEditValidLayers}')();const layer={kind:'text',text:'Test',font:'sans-serif',color:'#ffffff',background:false,x:.5,y:.5,start:0,end:1};assert(reelEditValidLayers([{...layer,size:2}]));assert(!reelEditValidLayers([{...layer,size:3}]));assert(!reelEditValidLayers([{...layer,size:NaN}]));console.log('PASS Reel text size validation and legacy default');}
