/* Stateful Reel viewer. The host owns authenticated requests and shared route/account lifecycle. */
(()=>{
'use strict';
function createViewer({d,Q,A,node,btn,get,write,key,valid,media,error,close,sheet,reelSheetOwns,reelSheetBlocks,reelSheetResumeAllowed,reelSheetClockNudgeAllowed,record,linkify,paintCollaborators,reelCaptionPreview,author,feedIcon,reactionTransition,paintReaction,reactionSheet,bindReactionHold,readQueue,writeOrQueue,interactionState,queuedInteractionState,resetWellbeingClock,getWellbeing,wellbeingSettings,reelWatchDelta,reelInsights,reelThroughputSample,reelPreloadPolicy,reelBufferedFor,reelRenditions,reelQualityLabel,reelNetworkQuality,reelRecentStalls,reelAdaptDecision,reelLoadWithRetry,reelFallbackNext,reelQoeNetwork,reelQoeNew,reelQoeFrame,reelQoeTick,reelQoeRow,reelQoeMerge,reelWatchChannelFor,createReelGesture,reelSoundRead,reelSoundWrite,reelCaptionTracks,reelApplyCaptions,copyShareUrl,reelFeedChoice,reelFeedRead,reelFeedWrite,reelRouteKey,reelRouteComment,reelReturnState,reelHistoryPatch,reelLink,reelPublicUrl,reelSeekTarget,reelApplySeek,reelSeekStatus,reelClockProbe,reelPreviewData,reelFrameReady,createReelVideoPool,reelPoolVictim,reelVirtualWindow,reelObservedSlot,reelFailureDecision,reelProgressPaintDue,reelSnapSlot,reelVisibleSlot,reelShortcut,collectionSheet,comments,sharePost,reelCreatorEdit,composer,toast,clearHomeAnchors,shared}){
function reelsView(pane,stamp,cfg,fresh=false){
 if(cfg?.reels&&!window.MVReelPlayer){const state=node('p','mp-state','Reels unavailable. Refresh the app to load the latest player.');state.setAttribute('role','status');pane.replaceChildren(state);return;}
 d.body.dataset.postRoute='reels';const root=node('section','mp-reels'),header=node('header','mp-reels-head'),title=node('h2','','Reels'),reload=btn('↻',()=>{shared.reelDispose?.();reelsView(pane,stamp,cfg,true)},'mp-icon');reload.setAttribute('aria-label','Refresh reels');const reset=btn('⋯',resetRecommendations,'mp-icon');reset.setAttribute('aria-label','Reels recommendation settings');const actions=node('div','mp-actions'),quality=btn('Auto',qualityMenu,'mp-reel-quality');quality.setAttribute('aria-label','Reel video quality');const wellbeingButton=btn('◷',wellbeingSettings,'mp-icon');wellbeingButton.setAttribute('aria-label','Reel wellbeing');actions.append(quality,wellbeingButton,reset,reload);header.append(title,actions);const scroller=node('div','mp-reel-scroll'),state=node('p','mp-reel-state','Loading reels…');state.setAttribute('role','status');const announcement=node('p','mp-reel-sr'),help=node('p','mp-reel-sr','Use Up or Down, J or K to change Reel; Space to play or pause, M to mute, L to like, C for comments. Tab moves to controls. Escape closes a dialog.');announcement.setAttribute('role','status');announcement.setAttribute('aria-live','polite');announcement.setAttribute('aria-atomic','true');help.id='mp-reel-shortcuts';scroller.tabIndex=0;scroller.setAttribute('role','region');scroller.setAttribute('aria-label','Reel feed');scroller.setAttribute('aria-describedby',help.id);scroller.setAttribute('aria-keyshortcuts','ArrowUp ArrowDown J K Space M L C');root.append(header,scroller,state,help,announcement);pane.replaceChildren(root);if(!cfg?.reels){state.textContent='Reels are not enabled yet';return}
 let cursor=null,mode='ranked',busy=false,done=false,closed=false,current=-1,muted=true,soundUnlocked=false,started=false,viewTimer=0,frame=0,watchGeneration=null,watchTimer=0,bufferTimer=0,preference='auto',loadBlocked=false,feedAnchor=null,endCard=null;const watchAccount=shared.accountId,watchAccountGeneration=shared.accountGeneration,routeHash=location.hash,requested=reelRouteKey(routeHash);const feedTab=cfg.reel_tabs&&routeHash==='#/reels'?reelFeedRead(watchAccount,()=>localStorage):'for_you';const social=feedTab!=='for_you',profileContext=/^#\/reels\/[A-Za-z0-9]{11}\/profile$/.test(routeHash);const exploreToken=/^#\/reels\/[A-Za-z0-9]{11}\/explore\/([a-f0-9]{32})$/.exec(routeHash)?.[1]||null;const intent=shared.reelTrafficIntent;shared.reelTrafficIntent=null;const initialTraffic=exploreToken?'explore':profileContext?'profile':social?'following':intent?.pk===requested&&intent.account===watchAccount&&intent.generation===watchAccountGeneration&&Date.now()-intent.at<10000?intent.src:requested?'shared_link':'for_you';let explorePending=!!exploreToken,exploreCursor=exploreToken?exploreToken+':0':null,creatorPending=profileContext,creatorCursor=null,creatorName=null;let returnState=fresh||routeHash==='#/reels'&&(history.state?.mpReelReturn?.feed||'for_you')!==feedTab?null:reelReturnState(history.state,routeHash,watchAccount,watchAccountGeneration,Date.now());const commentBack=!fresh&&(!social||!!returnState)&&history.state?.mpCommentReturn?.route===routeHash&&history.state.mpCommentReturn.account===watchAccount&&valid(history.state.mpCommentReturn.pk)?history.state.mpCommentReturn:null;let initialKey=requested===undefined?undefined:(exploreToken?(commentBack?.pk||returnState?.pk||requested):(requested||commentBack?.pk||returnState?.pk)),initialDone=requested!==undefined&&!initialKey,lastCheckpoint=0;if(fresh)try{history.replaceState(reelHistoryPatch(history.state,{mpReelReturn:null,mpCommentReturn:null}),'',location.href)}catch{}let soundWanted=reelSoundRead(watchAccount,()=>localStorage),captionsWanted=false;try{captionsWanted=localStorage.getItem('mpreelcaptions:'+watchAccount)==='on'}catch{}const entries=[],seen=new Set(),pool=createReelVideoPool(()=>node('video','mp-reel-video')),connection=navigator.connection,watchQueue=reelWatchChannelFor(watchAccount,watchAccountGeneration);const alive=()=>!closed&&shared.epoch===stamp&&root.isConnected&&location.hash===routeHash&&shared.accountId===watchAccount&&shared.accountGeneration===watchAccountGeneration;
 const wellbeingActive=()=>alive()&&eligible(entries[current]);shared.wellbeingReelActive=wellbeingActive;resetWellbeingClock();getWellbeing();
 let throughput=null,mediaTimingObserver=null,slideObserver=null,consecutiveFailures=0;const qoeRows=new Map();let qoeLastFlush=performance.now(),qoeDebug=null;
 const preloadPolicy=()=>reelPreloadPolicy(connection,throughput,performance.now(),preference,navigator.onLine!==false);
 function switchFeed(value){
  if(!alive()||!cfg.reel_tabs)return;value=reelFeedChoice(value);
  if(value===feedTab&&routeHash==='#/reels')return;
  reelFeedWrite(watchAccount,value,()=>localStorage);
  if(shared.dialog)close();
  if(routeHash!=='#/reels'){location.hash='#/reels';return}
  shared.reelDispose?.();reelsView(pane,stamp,cfg,true)
 }
 if(cfg.reel_tabs){
  const tabs=node('div','mp-reel-feed-tabs');tabs.setAttribute('role','group');tabs.setAttribute('aria-label','Reel feeds');title.classList.add('mp-reel-title-hidden');
  for(const [value,label] of [['for_you','For You'],['following','Following'],['friends','Friends']]){
   const b=btn(label,()=>switchFeed(value),'mp-reel-feed-tab');b.setAttribute('aria-pressed',String(feedTab===value));tabs.append(b)
  }
  header.insertBefore(tabs,actions)
 }
 // Resource Timing is optional (some Safari versions omit video transfers).
 // Observe only this route's current, account-bound Reel media requests.
 if(typeof PerformanceObserver==='function')try{
  mediaTimingObserver=new PerformanceObserver(list=>{if(!alive())return;const now=performance.now();for(const timing of list.getEntries()){
   let url;try{url=new URL(timing.name,location.href)}catch{continue}
   if(url.origin!==location.origin||!url.pathname.endsWith('/api.php')||url.searchParams.get('a')!=='p_media'||url.searchParams.get('reel')!=='1'||url.searchParams.get('account')!==String(watchAccount)||!['low','medium','original'].includes(url.searchParams.get('quality')))continue;
   if(!entries.some(x=>x.video?.src===url.href&&Number.isFinite(x.sourceStarted)&&timing.startTime>=x.sourceStarted))continue;
   throughput=reelThroughputSample(throughput,timing,now)
  }});
  mediaTimingObserver.observe({entryTypes:['resource']})
 }catch{mediaTimingObserver?.disconnect();mediaTimingObserver=null}
 if(new URLSearchParams(location.search).get('reeldebug')==='1'){qoeDebug=node('output','mp-reel-debug');qoeDebug.setAttribute('aria-hidden','true');root.append(qoeDebug)}
 function qoeStart(x,q){
  if((!cfg.reel_qoe&&!qoeDebug)||!x.authorized||entries[current]!==x||d.hidden)return;
  if(x.qoe?.quality===q)return;finishQoe(x);
  const now=performance.now();x.qoe=reelQoeNew(q,reelQoeNetwork(connection,throughput,now),now,x.qoeSelectedAt??now);x.qoeSelectedAt=null;
  if(x.cardEl.classList.contains('mp-reel-frame-ready'))reelQoeFrame(x.qoe,now)
 }
 function qoeTick(){
  const x=entries[current],v=x?.video,s=x?.qoe,now=performance.now();
  if(s&&v){let stats=null;try{stats=v.getVideoPlaybackQuality?.()}catch{}
   const eligible=alive()&&x.authorized&&!d.hidden&&!x.pausedByUser()&&!reelSheetBlocks(shared.dialog,v)&&!v.paused&&!v.seeking&&!x.seekIntent&&!x.restore;
   reelQoeTick(s,now,eligible,s.first!==null&&v.readyState<3,stats)
  }
  if(qoeDebug)qoeDebug.textContent='QoE '+(x?.loaded||'—')+' · '+reelQoeNetwork(connection,throughput,now)+' · TTFF '+(s?.first??'—')+' ms · stalls '+(s?.stalls??0)+' / '+Math.round((s?.stallMs??0)+(s?.stallAt!=null?now-s.stallAt:0))+' ms · dropped '+(s?.dropped??0)+'/'+(s?.frames??0)+' · videos '+pool.count;
  if(now-qoeLastFlush>=5000)flushQoe()
 }
 function finishQoe(x){
  if(!x?.qoe)return;const row=reelQoeRow(x.qoe,performance.now());x.qoe=null;
  if(!cfg.reel_qoe)return;
  const k=row.quality+':'+row.network,old=qoeRows.get(k);
  if(old?.plays>=20)flushQoe();qoeRows.set(k,reelQoeMerge(qoeRows.get(k),row))
 }
 function flushQoe(){
  qoeLastFlush=performance.now();if(!qoeRows.size)return;
  const rows=[...qoeRows.values()];qoeRows.clear();
  if(!cfg.reel_qoe||shared.accountId!==watchAccount||shared.accountGeneration!==watchAccountGeneration)return;
  // At-most-once attempt: uncertain delivery is dropped rather than counted twice.
  if(watchQueue.enqueue('p_reel_qoe',{session:key(),generation:watchGeneration??0,rows}))watchQueue.flush()
 }
 const resumeSheet=()=>{if(!alive())return;const x=entries[current];if(x&&reelSheetOwns(shared.dialog,x.video)&&!shared.dialog._mpRecoveryBudgetInitialized){shared.dialog._mpRecoveryBudgetInitialized=true;x.recoveryAttempts=0;x.clockProbe=null}sync(true)};
 const slotNode=x=>x.cardEl.isConnected?x.cardEl:x.placeholder;
 const slotIndex=el=>el===endCard?entries.length:entries.findIndex(x=>slotNode(x)===el);
 if(typeof IntersectionObserver==='function')try{slideObserver=new IntersectionObserver(records=>{
  if(!alive()||d.hidden)return;const slot=reelObservedSlot(records,slotIndex);if(slot!==null&&slot===reelSnapSlot(scroller,entries,endCard))sync(false,slot)
 },{root:scroller,threshold:[.6]})}catch{slideObserver=null}
 function virtualize(center){
  const [lo,hi]=reelVirtualWindow(entries.length,Math.max(0,center));
  entries.forEach((x,i)=>{
   const mounted=x.cardEl.isConnected,wanted=i>=lo&&i<hi,selected=i===current;
   if(!selected&&x.cardEl.contains(d.activeElement)&&!shared.dialog)scroller.focus({preventScroll:true});
   x.cardEl.inert=!selected;
   if(wanted===mounted)return;
   const old=mounted?x.cardEl:x.placeholder,next=wanted?x.cardEl:x.placeholder;
   if(!old.isConnected)return;
   if(!wanted)recycleBuffer(x);
   slideObserver?.unobserve(old);old.replaceWith(next);slideObserver?.observe(next)
  })
 }
 function removeSlot(x){slideObserver?.unobserve(x.cardEl);slideObserver?.unobserve(x.placeholder);x.cardEl.remove();x.placeholder.remove()}

 function checkpoint(force=false){if(!alive()||!initialDone)return;const x=entries[current],now=Date.now();if(!x||!x.video||!x.authorized||!force&&now-lastCheckpoint<2000)return;const time=x.seekIntent?.time??x.resumeAt??x.restore?.time??x.video.currentTime;if(!Number.isFinite(time))return;try{history.replaceState(reelHistoryPatch(history.state,{mpReelReturn:{route:routeHash,account:watchAccount,generation:watchAccountGeneration,pk:x.p.pk,feed:feedTab,time:Math.min(120,Math.max(0,time)),paused:x.manualPause(),saved:now}}),'',location.href);lastCheckpoint=now}catch{}}
 const checkpointClick=()=>checkpoint(true);root.addEventListener('click',checkpointClick,true);shared.reelSheetLifecycle=resumeSheet;const resizeReels=()=>{if(!alive())return;const x=entries[current];if(x){virtualize(current);scroller.scrollTop+=slotNode(x).getBoundingClientRect().top-scroller.getBoundingClientRect().top}sync(true)};window.addEventListener('resize',resizeReels);
 shared.reelDispose=()=>{if(closed)return;if(shared.wellbeingReelActive===wellbeingActive){shared.wellbeingReelActive=null;resetWellbeingClock()}flushReelEvents();checkpoint(true);for(const x of entries)finishQoe(x);flushQoe();if(shared.reelSheetLifecycle===resumeSheet)shared.reelSheetLifecycle=null;for(const x of entries)flushWatch(x,true);watchQueue.flush();closed=true;slideObserver?.disconnect();slideObserver=null;mediaTimingObserver?.disconnect();mediaTimingObserver=null;throughput=null;clearInterval(watchTimer);clearInterval(bufferTimer);connection?.removeEventListener?.('change',networkChange);window.removeEventListener('pagehide',pagehide);window.removeEventListener('pageshow',pageShow);window.removeEventListener('resize',resizeReels);clearTimeout(viewTimer);cancelAnimationFrame(frame);d.removeEventListener('visibilitychange',visibility);scroller.removeEventListener('scroll',scroll);scroller.removeEventListener('keydown',reelKeydown);root.removeEventListener('click',checkpointClick,true);for(const x of entries)recycleBuffer(x);if(shared.active&&root.contains(shared.active))shared.active=null;entries.length=0;seen.clear();qoeRows.clear()};


 function qualityMenu(){
  sheet('Reel video quality',m=>{
   const selected=entries[current],available=reelRenditions(selected?.available);
   m.append(node('p','mp-pad','Current quality: '+reelQualityLabel(selected?.loaded)+'. '+(available.length===1?'Only '+reelQualityLabel(available[0])+' is available for this Reel. Data saver still limits preloading.':'Available: '+(available.length?available.map(reelQualityLabel).join(', '):'checking')+'. Auto adapts to connection and buffering.')));
   for(const [value,label,short] of [['auto','Auto (recommended)','Auto'],['low','Data saver','Data'],['original','High quality','High']]){
    const b=btn(label,()=>{preference=value;quality.textContent=short;close();const x=entries[current];if(x){x.stallTimes=[];x.stableSince=null;if(x.pending){x.ticket++;x.pending=false;x.pendingKind=null}activate(x,true,true)}maintainBuffers()},'mp-btn');
    b.setAttribute('aria-pressed',String(preference===value));m.append(b)
   }
  });
  shared.dialog?.addEventListener('mp-close',()=>queueMicrotask(()=>sync(true)),{once:true})
 }
 function releaseBuffer(x){
  if(!x)return;finishQoe(x);x.cancelGesture?.();x.ticket=(x.ticket||0)+1;x.authorized=false;x.pending=false;x.pendingKind=null;clearTimeout(x.stallTimer);x.stallTimer=0;x.restore=null;x.seekIntent=null;x.clockProbe=null;x.sourceStarted=null;x.failureSince=null;x.failurePosition=null;x.stableSince=null;x.stallEpisode=false;x.resetFirstFrame?.(true);const v=x.video;if(!v){x.loaded=null;return}v.pause();if(v.hasAttribute('src')){v.removeAttribute('src');v.load()}v.removeAttribute('poster');x.loaded=null;
 }
 function recycleBuffer(x){if(!x)return;resetWatch(x);releaseBuffer(x);const v=x.video;if(!v)return;if(shared.active===v)shared.active=null;x.unbindVideo();pool.release(x)}
 function acquireBuffer(x){if(!x)return null;if(x.video)return x.video;let v=pool.acquire(x);if(!v){const victim=reelPoolVictim(entries,current,x);if(victim){recycleBuffer(victim);victim.prefetchFailed=false;v=pool.acquire(x)}}if(v)x.bindVideo(v);return v}
 function setReelSound(next,remember=false){muted=next;if(remember){soundWanted=!muted;reelSoundWrite(watchAccount,soundWanted,()=>localStorage)}for(const e of entries){if(e.video)e.video.muted=muted;e.paint()}}
 function playActive(x){if(alive()&&entries[current]===x&&x.authorized&&x.video&&!d.hidden&&!reelSheetBlocks(shared.dialog,x.video)&&!x.pausedByUser()&&x.video.hasAttribute('src')&&!x.restore&&!x.seekIntent){x.video.loop=true;x.video.play().catch(()=>{})}}
 function setSource(x,q,activeMode,keepPosition=false){
  const v=x.video;if(x.loaded===q&&v.hasAttribute('src')){if(activeMode){qoeStart(x,q);playActive(x)}x.revealFirstFrame?.();return}
  finishQoe(x);const intended=x.seekIntent?.time??x.resumeAt??x.restore?.time;const time=Number.isFinite(intended)?intended:keepPosition&&Number.isFinite(v.currentTime)?v.currentTime:0;resetWatch(x);v.pause();clearTimeout(x.stallTimer);x.stallTimer=0;x.seekIntent=null;x.stallEpisode=false;x.stableSince=null;x.lastSwitch=performance.now();x.loaded=q;x.restore=time>0?{time,active:activeMode}:null;
  x.resetFirstFrame?.(false);x.failureSince=null;x.failurePosition=null;x.sourceStarted=performance.now();v.preload='auto';v.src=media(x.p,x.m)+'&quality='+q+'&reel=1';v.load();if(activeMode){qoeStart(x,q);if(!x.restore)playActive(x)}
 }
 async function activate(x,activeMode,keepPosition=false,target=null){
  if(!alive()||d.hidden||!x||!acquireBuffer(x))return;if(x.pending&&x.pendingKind===(activeMode?'active':'next'))return;
  const ticket=x.ticket=(x.ticket||0)+1;x.pending=true;x.pendingKind=activeMode?'active':'next';if(activeMode){x.authorized=false;x.video.pause()}
  try{
   // Fresh unbuffered media uses feed metadata and a strict Reel media gate. Buffered/revisited bytes still recheck visibility.
   const supplied=cfg.reel_meta&&!x.loaded&&!keepPosition&&!x.sourceAttempted?x.p.reel_sources:null;x.sourceAttempted=true;
   const result=supplied||await get('p_reel_sources',{pk:x.p.pk});if(!alive()||x.ticket!==ticket||d.hidden||!entries.includes(x))return;
   if(activeMode&&entries[current]!==x||!activeMode&&(entries.indexOf(x)<=current||entries.indexOf(x)>current+preloadPolicy().depth)){if(!activeMode)recycleBuffer(x);return}
   const available=Array.isArray(result.qualities)?result.qualities.filter(q=>['original','low','medium'].includes(q)):[];if(!available.includes('original'))throw Error('Reel unavailable');
   x.available=available;x.authorized=activeMode;if(activeMode&&!d.hidden&&!x.eventImpression&&Number.isInteger(watchGeneration)){x.eventImpression=true;logReelEvent(x,'impression')}const usable=available.filter(q=>!x.failedQualities?.has(q));const policy=preloadPolicy(),mode=!activeMode&&policy.low?'low':preference;let q=reelNetworkQuality(usable,mode,connection,throughput,performance.now(),x.p.reel_sources);if(target&&mode==='auto'&&usable.includes(target))q=target;else if(activeMode&&mode==='auto'&&!keepPosition&&usable.includes(x.loaded)&&reelRenditions(usable).indexOf(x.loaded)<=reelRenditions(usable).indexOf(q))q=x.loaded;if(!q)throw Error('No playable rendition');x.showPoster?.();setSource(x,q,activeMode,keepPosition);if(activeMode)quality.title='Current quality: '+reelQualityLabel(q);x.retry.hidden=true;
  }catch(e){if(alive()&&x.ticket===ticket){releaseBuffer(x);if(e?.status===404){x.clearPreview?.();x.recoveryAttempts=1}if(activeMode){x.failurePending=true;x.retry.hidden=false}else x.prefetchFailed=true;}}
  finally{if(x.ticket===ticket){x.pending=false;x.pendingKind=null}}
 }
 function maybeAdapt(x){
  const v=x?.video,now=performance.now();
  if(!v||!alive()||entries[current]!==x||d.hidden||shared.dialog||navigator.onLine===false||!x.authorized||x.pending||x.restore||x.seekIntent||x.pausedByUser()||v.paused||v.seeking||v.error)return;
  const buffered=reelBufferedFor(v,1.5);
  if(buffered&&!x.stallEpisode){if(!Number.isFinite(x.stableSince))x.stableSince=now}else x.stableSince=null;
  x.stallTimes=reelRecentStalls(x.stallTimes,now);
  const next=reelAdaptDecision({available:x.available?.filter(q=>!x.failedQualities?.has(q)),loaded:x.loaded,preference,connection,sample:throughput,now,metadata:x.p.reel_sources,stallTimes:x.stallTimes,stableSince:x.stableSince,lastSwitch:x.lastSwitch,active:true,buffered});
  if(next&&next!==x.loaded){x.stallTimes=[];x.stableSince=null;activate(x,true,true,next)}
 }
 function networkChange(){if(!alive())return;maybeAdapt(entries[current]);maintainBuffers()}
 function stall(x){
  if(!x?.video||x.stallTimer||x.stallEpisode||!alive()||entries[current]!==x||!x.authorized||x.pausedByUser()||d.hidden||reelSheetBlocks(shared.dialog,x.video))return;
  x.stableSince=null;x.stallTimer=setTimeout(()=>{
   x.stallTimer=0;const v=x.video;
   if(!alive()||entries[current]!==x||!v||v.paused||v.seeking||v.readyState>=3||d.hidden||x.pending||x.restore||x.seekIntent||x.pausedByUser()||reelSheetBlocks(shared.dialog,v))return;
   x.stallEpisode=true;const now=performance.now();x.stallTimes=[...reelRecentStalls(x.stallTimes,now),now].slice(-8);maybeAdapt(x)
  },350)
 }
 function maintainBuffers(){
  if(!alive()||current<0)return;
  const selected=entries[current],v=selected?.video,policy=preloadPolicy(),depth=d.hidden?0:policy.depth;maybeAdapt(selected);
  entries.forEach((x,i)=>{
   if(d.hidden||Math.abs(i-current)>3){if(x.video||x.pending)recycleBuffer(x);x.prefetchFailed=false;return}
   if(i!==current&&x.video){
    x.authorized=false;if(!x.video.paused)x.video.pause();
    const distance=i-current;
    // Cancel unfinished out-of-budget transfers; keep completed nearby
    // buffers until eviction unless they exceed the Data Saver forward budget.
    if(distance>0&&(distance>depth&&(x.pending||!reelBufferedFor(x.video)||policy.low)||x.pending&&distance>2)){
     recycleBuffer(x);x.prefetchFailed=false;return
    }
    if(x.pending&&distance<0){releaseBuffer(x);x.prefetchFailed=false}
    if(policy.low&&distance===1&&x.loaded&&x.available?.includes('low')&&x.loaded!=='low'){
     recycleBuffer(x);x.prefetchFailed=false
    }
   }
  });
  if(!depth||shared.dialog||!v||v.paused||selected.pending||selected.restore||selected.seekIntent||!reelBufferedFor(v,.5))return;
  // Give the active video half a second of runway before prefetching.
  // The first neighbour gets priority; the second starts only once the
  // first has a usable buffer. Never queue speculative authorization floods.
  for(let offset=1;offset<=depth;offset++){
   const x=entries[current+offset];if(!x)break;
   if(x.pending)break;
   if(!x.loaded&&!x.prefetchFailed){x.prefetchFailed=true;activate(x,false);break}
   if(!x.prefetchFailed&&!reelBufferedFor(x.video,.5))break;
   if(x.loaded&&!reelBufferedFor(x.video,.5))break
  }
 }
 function compact(){if(current<18||entries.length<=24)return;const n=current-12,removed=entries.splice(0,n),height=scroller.clientHeight;for(const x of removed){recycleBuffer(x);removeSlot(x)}current-=n;scroller.scrollTop=Math.max(0,scroller.scrollTop-n*height);/* Keep keys for this route so widening and stale restarts cannot replay earlier slides. */}
 connection?.addEventListener?.('change',networkChange);bufferTimer=setInterval(maintainBuffers,750);
 function algorithmSettings(){
  sheet('Your Algorithm',m=>{const status=node('p','mp-pad','Loading your interests…'),body=node('div','mp-pad');m.append(status,body);
   const reloadFeed=()=>{if(!alive())return;close();shared.reelDispose?.();reelsView(pane,stamp,cfg,true)};
   const save=async(action,data)=>{try{await write(action,data);if(!alive()||!m.isConnected)return;await render();toast('Preference saved')}catch(e){error(e)}};
   async function render(){const r=await get('p_reel_algorithm');if(!alive()||!m.isConnected)return;status.textContent='Manage the recommendations you receive.';body.replaceChildren();
    body.append(node('h3','','Your interests'));
    if(!r.topics.length)body.append(node('p','','No interests learned yet.'));
    for(const topic of r.topics){const row=node('div','mp-pad');row.append(node('p','', '#'+topic.tag+' · '+topic.mode));for(const [label,mode] of [['More','boost'],['Remove','remove'],['Automatic','auto']])row.append(btn(label,()=>save('p_reel_interest',{tag:topic.tag,mode})));body.append(row)}
    body.append(node('h3','','Sensitive content'),node('p','','Sensitive content is excluded in both modes. Strict also excludes content under review.'));
    for(const [label,level] of [['Standard','standard'],['Strict','strict']]){const b=btn(label+(r.sensitive===level?' ✓':''),()=>save('p_reel_sensitive',{level}));b.setAttribute('aria-pressed',String(r.sensitive===level));body.append(b)}
    body.append(node('h3','','Not interested history'));
    for(const f of r.feedback){const row=node('div','mp-pad');row.append(node('span','',f.label+' · '+f.scope),btn('Undo',()=>save('p_reel_feedback_undo',{undo:f.undo})));body.append(row)}
    body.append(btn('Apply and refresh Reels',reloadFeed,'mp-primary'),btn('Reset recommendations',resetRecommendationConfirm));
   }render().catch(e=>{if(m.isConnected)status.textContent=e.message||'Could not load preferences'});
  });
 }
 function resetRecommendations(){if(cfg.reel_controls)algorithmSettings();else resetRecommendationConfirm()}

 function resetRecommendationConfirm(){
  sheet('Reels recommendations',m=>{const text=node('p','mp-pad','Reset your Reel watch-time interests and start fresh. Your likes, follows, hidden posts and existing creator analytics stay unchanged.'),confirm=btn('Reset recommendations',async()=>{confirm.disabled=true;try{const resetResult=await write('p_reel_reset',{});if(!alive())return;watchQueue.retainGeneration(Number(resetResult.generation));for(const x of entries)if(x.watch)x.watch.invalid=true;close();shared.reelDispose?.();reelsView(pane,stamp,cfg,true);toast('Reels recommendations reset')}catch(e){error(e);confirm.disabled=false}},'mp-primary');m.append(text,confirm,btn('Cancel',close))})
 }
 let reelEventRows=[],reelEventTimer=0,reelEventGeneration=null;
 function flushReelEvents(){
  clearTimeout(reelEventTimer);reelEventTimer=0;if(!reelEventRows.length)return;
  const rows=reelEventRows;reelEventRows=[];
  if(shared.accountId!==watchAccount||shared.accountGeneration!==watchAccountGeneration||watchGeneration!==reelEventGeneration)return;
  if(watchQueue.enqueue('p_reel_events',{session:key(),generation:reelEventGeneration,rows}))watchQueue.flush();
 }
 function logReelEvent(x,type){
  if(!cfg.reel_events||!alive()||!x||!Number.isInteger(watchGeneration))return;
  if(reelEventGeneration!==watchGeneration){reelEventRows=[];clearTimeout(reelEventTimer);reelEventTimer=0;reelEventGeneration=watchGeneration;}
  x.eventSession=x.eventSession||key();reelEventRows.push({key:key(),session:x.eventSession,pk:x.p.pk,type,...(type==='impression'&&typeof x.p.rank_token==='string'&&/^[a-f0-9]{32}$/.test(x.p.rank_token)?{rank_token:x.p.rank_token}:{})});
  if(reelEventRows.length>=20)flushReelEvents();else if(!reelEventTimer)reelEventTimer=setTimeout(flushReelEvents,500);
 }
 function eligibleBeforeSeek(x){return !!x&&alive()&&watchAccount===shared.accountId&&watchAccountGeneration===shared.accountGeneration&&entries[current]===x&&x.authorized===true&&!!x.video&&!d.hidden&&!shared.dialog&&!x.video.paused&&x.video.readyState>=2}
 function eligible(x){return eligibleBeforeSeek(x)&&!x.video.seeking&&!x.seekIntent&&!x.restore}
 function beginWatch(x){if(x.watch||watchGeneration===null||!eligible(x))return;const w=x.watch={session:x.eventSession||key(),generation:watchGeneration,watch:0,seq:0,queued:0,lastQueued:0,ready:false,invalid:false,position:null,clock:0,duration:0};
  if(!watchQueue.enqueue('p_reel_watch_start',{pk:x.p.pk,session:w.session,generation:w.generation,src:x.traffic||'unknown'},r=>{if(x.watch!==w||w.invalid)return;if(!r){w.invalid=true;return}w.duration=Number(r.duration_ms);w.ready=Number.isFinite(w.duration)&&w.duration>=250&&w.duration<=120000;w.invalid=!w.ready;w.position=null;w.clock=0;if(w.ready){x.eventSession=w.session;logReelEvent(x,'view_start')}})){x.watch=null;return}watchQueue.flush()
 }
 function flushWatch(x,final=false){const w=x?.watch;if(!w?.ready||w.invalid||watchAccount!==shared.accountId||watchAccountGeneration!==shared.accountGeneration||w.watch-w.queued<250)return;const now=performance.now();if(!final&&now-w.lastQueued<10000)return;
  const amount=Math.floor(w.watch),seq=w.seq+1;if(seq>1000){w.invalid=true;console.warn('Reel watch session sample cap reached');return}
  if(watchQueue.enqueue('p_reel_watch',{session:w.session,generation:w.generation,seq,watch_ms:amount},r=>{if(!r)w.invalid=true})){w.seq=seq;w.queued=amount;w.lastQueued=now;watchQueue.flush()}
 }
 function markFastSkip(x){const w=x?.watch;if(!x||x.fastSkipLogged||!w?.ready||w.invalid||w.watch<250||w.watch>=Math.min(2000,w.duration*.95)||x.failedPlayback||x.failurePending)return;x.fastSkipLogged=true;logReelEvent(x,'fast_skip')}
 function resetWatch(x,flush=true){if(!x?.watch)return;if(flush)flushWatch(x,true);x.watch.position=null;x.watch.clock=0}
 function sampleWatch(){const x=entries[current];if(!x)return;if(!eligible(x)){if(!eligibleBeforeSeek(x))resetWatch(x);return}if(!x.watch){beginWatch(x);return}const w=x.watch;if(!w.ready||w.invalid)return;const now=performance.now(),pos=x.video.currentTime,dt=now-w.clock;
  if(w.position!==null){const delta=reelWatchDelta(w.position,pos,dt,w.duration/1000);w.watch=Math.min(w.duration*5,600000,w.watch+delta);}w.position=pos;w.clock=now;flushWatch(x)
 }
 function pageShow(e){if(e.persisted&&alive()&&!d.hidden)sync(true)}
 function pagehide(){flushReelEvents();checkpoint(true);const selected=entries[current];if(selected&&selected.authorized){const time=selected.seekIntent?.time??selected.resumeAt??selected.restore?.time??selected.video.currentTime;if(Number.isFinite(time)&&time>0)selected.resumeAt=Math.min(120,time)}for(const x of entries)recycleBuffer(x);flushQoe();watchQueue.flush()}
 function seekTo(x,time,retried=false){
  if(!alive()||entries[current]!==x||!x.authorized||d.hidden)return;
  const v=x.video,target=reelSeekTarget(time,v.duration);if(target===null)return;
  resetWatch(x);x.clockProbe=null;x.seekIntent={time:target,started:performance.now(),retried};try{reelApplySeek(v,target)}catch{}
  checkpoint(true);
 }
 function settleSeek(){
  const x=entries[current];if(!x?.seekIntent||!alive()||d.hidden||!x.authorized||x.pending)return;
  const intent=x.seekIntent,v=x.video,status=reelSeekStatus(intent,v,performance.now());
  if(status==='settled'){x.seekIntent=null;x.resumeAt=null;checkpoint(true);playActive(x);x.revealFirstFrame?.();return}
  if(status!=='timeout')return;
  if(!intent.reapplied&&v.readyState>=2){intent.reapplied=true;intent.started=performance.now();try{reelApplySeek(v,intent.time)}catch{}return}if(intent.retried){x.seekIntent=null;x.resumeAt=null;x.retry.hidden=false;checkpoint(true);x.failurePending=true;x.recoveryAttempts=1;return}
  resetWatch(x);releaseBuffer(x);x.resumeAt=intent.time;x.seekRetry=true;
  activate(x,true,true);
 }
 function recoverFrozenClock(){
  const x=entries[current];if(!x?.video)return;const v=x.video;
  const expected=alive()&&!d.hidden&&x.authorized&&!x.pending&&!x.restore&&!x.seekIntent&&!x.pausedByUser()&&!reelSheetBlocks(shared.dialog,v)&&!v.paused&&!v.ended&&!v.error&&v.readyState>=3&&v.playbackRate>0&&v.hasAttribute('src');
  const probe=reelClockProbe(x.clockProbe,v.currentTime,performance.now(),expected);x.clockProbe=probe.state;
  if(probe.stalled){const m=shared.dialog;if(reelSheetClockNudgeAllowed(m,x,d.hidden)){m._mpReelClockNudged=true;x.clockProbe=null;x.failureSince=null;x.failurePosition=null;x.failurePending=false;const target=Math.min(Math.max(.05,v.currentTime+.08),Math.max(.05,v.duration-.1));resetWatch(x);try{v.pause();seekTo(x,target,true);playActive(x)}catch{x.failurePending=true}return}x.failurePending=true;}
 }
 function recoverPlayback(){
  const x=entries[current];if(!x||!alive())return;
  const v=x.video,now=performance.now();
  const ownedSheet=!!shared.dialog&&reelSheetOwns(shared.dialog,v)&&!reelSheetBlocks(shared.dialog,v);
  const blocked=d.hidden||!!shared.dialog&&!ownedSheet||x.pausedByUser()||x.pending||!!x.seekIntent;
  if(blocked){x.failureSince=null;x.failurePosition=null;return}
  if(v&&x.authorized&&v.hasAttribute('src')){
   const position=v.currentTime;
   if(v.error)x.failurePending=true;
   else if(Number.isFinite(position)&&x.failurePosition!==null&&x.failurePosition!==undefined&&Math.abs(position-x.failurePosition)>.05){x.failureSince=now;x.failurePosition=position;x.failurePending=false;consecutiveFailures=0}
   else {if(!Number.isFinite(x.failureSince)){x.failureSince=now;x.failurePosition=position;x.resumeProbe=false}if(v.paused&&!x.restore&&!v.ended&&v.readyState>=2&&!x.resumeProbe){x.resumeProbe=true;playActive(x)}if(now-x.failureSince>=8000)x.failurePending=true}
  }
  if(!x.failurePending)return;
  const hasNext=current+1<entries.length;
  const action=reelFailureDecision({active:true,hidden:d.hidden,blocked:!!shared.dialog&&(!ownedSheet||(x.recoveryAttempts||0)>=1),manual:x.pausedByUser(),attempts:x.recoveryAttempts||0,hasNext,consecutive:consecutiveFailures});
  if(action==='defer')return;
  if(action==='retry'){
   x.recoveryAttempts=1;x.failurePending=false;const pos=x.seekIntent?.time??x.resumeAt??x.restore?.time??v?.currentTime;
   if(v?.error&&x.loaded&&x.available?.some(q=>q!==x.loaded)) {x.failedQualities??=new Set();x.failedQualities.add(x.loaded)}
   const duration=v?.duration;const resume=Number.isFinite(pos)&&pos>0&&(!Number.isFinite(duration)||pos<duration-.15)?pos:null;releaseBuffer(x);x.resumeAt=resume;
   x.retry.hidden=true;activate(x,true,true);return
  }
  // Terminal failure never loops reloads. Keep a manual retry if there is
  // no eligible successor or three consecutive automatic skips.
  x.failurePending=false;releaseBuffer(x);x.retry.hidden=false;x.failedPlayback=true;
  if(action==='skip'){consecutiveFailures++;toast('Video could not play. Skipping to next Reel.');const next=current+1;virtualize(next);slotNode(entries[next]).scrollIntoView({block:'start',behavior:'instant'});sync(false,next)}
  else if(!hasNext&&!done&&!loadBlocked)load()
 }
 watchTimer=setInterval(()=>{settleSeek();recoverFrozenClock();recoverPlayback();qoeTick();sampleWatch();checkpoint()},250);window.addEventListener('pagehide',pagehide);window.addEventListener('pageshow',pageShow);
 function append(p,resume=null,traffic=explorePending?'explore':creatorPending?'profile':social?'following':'for_you'){const m=p.media?.[0];if(!m||Number(m.kind)!==1||p.media.length!==1||Number(p.sensitive)||seen.has(p.pk))return;seen.add(p.pk);const cardEl=node('article','mp-reel');let video=null;cardEl.dataset.pk=p.pk;cardEl.inert=true;cardEl.setAttribute('aria-label','Reel by @'+p.username);
 const cover=node('div','mp-reel-first-frame'),preview=node('img','mp-reel-preview'),posterLayer=node('img','mp-reel-poster');cover.setAttribute('aria-hidden','true');preview.alt=posterLayer.alt='';preview.decoding=posterLayer.decoding='async';preview.draggable=posterLayer.draggable=false;
 const previewData=reelPreviewData(p,m);if(previewData)preview.src=previewData;else preview.hidden=true;posterLayer.hidden=true;cover.append(preview,posterLayer);
 let firstFrameCallback=null,frameTimer=null,frameSequence=0,posterSequence=0;
 function resetFirstFrame(clearPoster=false){
  frameSequence++;clearTimeout(frameTimer);frameTimer=null;
  if(firstFrameCallback!==null&&video?.cancelVideoFrameCallback)try{video.cancelVideoFrameCallback(firstFrameCallback)}catch{}
  firstFrameCallback=null;cardEl.classList.remove('mp-reel-frame-ready');
  if(clearPoster){posterSequence++;posterLayer.hidden=true;posterLayer.onload=posterLayer.onerror=null;posterLayer.removeAttribute('src')}
 }
 function clearPreview(){preview.hidden=true;preview.removeAttribute('src');video?.removeAttribute('poster')}
 function showPoster(){
  if(!alive()||d.hidden)return;const url=media(p,p.media[0],'thumb')+'&reel=1';
  if(posterLayer.getAttribute('src')===url)return;const sequence=++posterSequence;posterLayer.hidden=true;
  posterLayer.onload=()=>{if(alive()&&sequence===posterSequence&&posterLayer.getAttribute('src')===url)posterLayer.hidden=false};
  posterLayer.onerror=()=>{if(sequence===posterSequence)posterLayer.hidden=true};posterLayer.src=url
 }
 function revealFirstFrame(){
  const v=video,token=entry.sourceStarted,sequence=frameSequence;
  if(!v||!reelFrameReady(entry,v,token,alive()&&!d.hidden)||cardEl.classList.contains('mp-reel-frame-ready')||frameTimer!==null||firstFrameCallback!==null)return;
  const reveal=()=>{if(sequence!==frameSequence)return;clearTimeout(frameTimer);frameTimer=null;if(firstFrameCallback!==null&&v.cancelVideoFrameCallback)try{v.cancelVideoFrameCallback(firstFrameCallback)}catch{}firstFrameCallback=null;if(reelFrameReady(entry,v,token,alive()&&!d.hidden)){cardEl.classList.add('mp-reel-frame-ready');reelQoeFrame(entry.qoe,performance.now())}};
  // Prefer a presented frame while playing; a bounded decoded-frame fallback
  // also works on paused preloads and browsers without the presentation API.
  if(typeof v.requestVideoFrameCallback==='function'&&!v.paused)try{firstFrameCallback=v.requestVideoFrameCallback(reveal)}catch{}
  if(firstFrameCallback!==null)frameTimer=setTimeout(reveal,250);else{frameTimer=setTimeout(reveal,32)}
 }
 let reelInteractionBase=interactionState(p),reelSyncTicket=0;Object.assign(p,queuedInteractionState(reelInteractionBase,p.pk,readQueue(shared.accountId)));const info=node('div','mp-reel-info'),profile=author(p),caption=node('div','mp-reel-caption'),credits=node('div','mp-reel-credits');let expandedCaption=false,creditSignature=null;const captionToggle=btn('more',()=>{expandedCaption=!expandedCaption;paintCaption()},'mp-reel-caption-toggle');captionToggle.setAttribute('aria-label','Expand caption');captionToggle.setAttribute('aria-expanded','false');function paintCaption(){const preview=reelCaptionPreview(p.caption);caption.replaceChildren();linkify(caption,expandedCaption?String(p.caption||''):preview.text);caption.hidden=!p.caption;captionToggle.hidden=!preview.shortened;captionToggle.textContent=expandedCaption?'less':'more';captionToggle.setAttribute('aria-label',expandedCaption?'Collapse caption':'Expand caption');captionToggle.setAttribute('aria-expanded',String(expandedCaption))}const creatorRow=node('div','mp-reel-creator-row'),follow=btn('Follow',followCreator,'mp-reel-follow');const remixButton=btn('Remix',openRemix,'mp-reel-remix');remixButton.hidden=!p.can_quote;creatorRow.append(profile,follow,remixButton);const audioButton=btn('',()=>{logReelEvent(entry,'audio_open');if(p.reel_audio?.id&&cfg.reel_audio){checkpoint(true);location.hash='#/audio/'+encodeURIComponent(p.reel_audio.id);return}sheet('Reel audio',m=>{m.append(node('p','mp-pad',p.reel_audio?.title||p.music?.title||'Original audio'),node('p','mp-pad',p.music?.artist||'Audio from this Reel'));if(p.reel_audio)m.append(node('p','mp-pad',String(p.reel_audio.uses_count)+' public Reel'+(p.reel_audio.uses_count===1?'':'s')),node('p','mp-muted',p.reel_audio.can_reuse?'Creator permits original audio reuse. Audio creation tools are not yet available.':'Audio reuse is unavailable.'))},sheetPlayback);afterDialog()},'mp-reel-audio');info.append(creatorRow,credits,caption,captionToggle,audioButton);function paintCredits(){const signature=JSON.stringify([p.caption,p.collabs,p.music?.title,p.music?.artist,p.reel_audio]);if(signature===creditSignature)return;creditSignature=signature;paintCollaborators(credits,p.collabs);paintCaption();audioButton.textContent='♫ '+(p.reel_audio?.title||p.music?.title||'Original audio')+(p.music?.artist?' · '+p.music.artist:'');audioButton.setAttribute('aria-label','Reel audio: '+(p.reel_audio?.title||p.music?.title||'Original audio'));audioButton.title=p.reel_audio?.title||p.music?.title||'Original audio';let attribution=Q('.mp-reel-audio-attribution',info);if(p.reel_audio?.attribution){if(!attribution){attribution=node('small','mp-muted mp-reel-audio-attribution');audioButton.after(attribution)}attribution.textContent=p.reel_audio.attribution}else attribution?.remove()}profile.addEventListener('click',e=>{if(!e.defaultPrevented)logReelEvent(entry,'profile_open')});if(p.reel_rewatch===true)info.prepend(node('span','mp-reel-rewatch','You have seen these'));const sourceLink=node('a','mp-quote-ref');function paintSource(){sourceLink.hidden=!p.quote;if(p.quote){sourceLink.textContent='Response to @'+p.quote.username;sourceLink.href=reelLink(p.quote.pk)}else sourceLink.removeAttribute('href')}info.append(sourceLink);paintSource();const rail=node('div','mp-reel-rail'),heart=btn('',like,'mp-icon'),comment=btn('',()=>{logReelEvent(entry,'comment_open');comments(p,node('article'),null,sheetPlayback);afterDialog()},'mp-icon'),share=btn('',()=>{logReelEvent(entry,'share_open');sharePost(p,sheetPlayback,entry.eventSession||(entry.eventSession=key()));afterDialog()},'mp-icon'),save=btn('',bookmark,'mp-icon'),sound=btn('',toggleSound,'mp-icon'),details=btn('',reelOptions,'mp-reel-details');details.setAttribute('aria-label','Reel options');feedIcon(details,'dots');let manuallyPaused=resume?.paused===true,holding=false,feedbackTimer=null,burstTimer=null,hintTimer=null;const feedback=node('span','mp-reel-feedback'),burst=node('span','mp-reel-heart-burst','♥'),hint=node('span','mp-reel-volume-hint');feedback.hidden=burst.hidden=hint.hidden=true;feedback.setAttribute('aria-hidden','true');burst.setAttribute('aria-hidden','true');hint.setAttribute('role','status');const progress=node('input','mp-reel-progress');progress.type='range';progress.min='0';progress.max='1000';progress.step='1';progress.value='0';progress.disabled=true;progress.setAttribute('aria-label','Seek reel');const fmt=n=>Math.floor(n/60)+':'+String(Math.floor(n%60)).padStart(2,'0');let lastProgressPaint=null;function paintProgress(force=true){const now=performance.now();if(!reelProgressPaintDue(lastProgressPaint,now,force))return;lastProgressPaint=now;const x=(video&&entry.video===video?entry:null);const valid=!!video&&Number.isFinite(video.duration)&&video.duration>0&&x?.authorized&&!x.pending;progress.disabled=!valid;if(!valid){progress.value='0';progress.removeAttribute('aria-valuetext')}if(valid){const time=x.seekIntent?.time??x.restore?.time??video.currentTime;progress.value=String(Math.round(1000*time/video.duration));progress.setAttribute('aria-valuetext',fmt(time)+' of '+fmt(video.duration))}}progress.oninput=()=>{const x=(video&&entry.video===video?entry:null);if(video&&!progress.disabled&&x)seekTo(x,Number(progress.value)*video.duration/1000)};const playback=btn('▶',()=>{unlockSound();togglePlayback()},'mp-reel-play');playback.setAttribute('aria-label','Play reel');function paintPlayback(){const paused=!video||video.paused;playback.textContent=paused?'▶':'Ⅱ';playback.setAttribute('aria-label',paused?'Play reel':'Pause reel')}function togglePlayback(){if(!gestureActive())return;if(video.paused){manuallyPaused=false;const x=entries[current];if(x.authorized)playActive(x);else activate(x,true,true);showFeedback('▶')}else{manuallyPaused=true;video.loop=false;video.pause();showFeedback('Ⅱ')}paintPlayback()}
 function removeReel(){const at=entries.findIndex(e=>e.cardEl===cardEl);if(at<0)return;const selected=entries[current],removed=entries[at];recycleBuffer(removed);entries.splice(at,1);removeSlot(removed);current=selected&&selected.cardEl!==cardEl?entries.indexOf(selected):-1;clearTimeout(viewTimer);if(!entries.length){state.hidden=done;state.textContent='Loading reels…';if(done)showEnd();else load()}else{if(current>=0){virtualize(current);scroller.scrollTop+=slotNode(entries[current]).getBoundingClientRect().top-scroller.getBoundingClientRect().top}sync(true)}}
 const sheetPlayback={get video(){return video},checkpoint:()=>checkpoint(true),valid:()=>!!video&&alive()&&!d.hidden&&entries[current]?.video===video,cancelGesture:()=>cancelGesture()};
 function reelFeedback(){sheet('Not interested',m=>{const status=node('p','mp-pad','Choose what you want to see less of.');m.append(status);const apply=async(scope,topic)=>{try{const r=await write('p_reel_feedback',{pk:p.pk,scope,...(topic?{topic}:{})});if(!alive()||!m.isConnected)return;m.replaceChildren(node('h2','mp-pad','Preference saved'),node('p','mp-pad','Refresh to apply to your feed.'),btn('Undo',async()=>{try{await write('p_reel_feedback_undo',{undo:r.undo});if(!alive())return;close();toast('Feedback removed')}catch(e){error(e)}}),btn('Apply and refresh',()=>{close();shared.reelDispose?.();reelsView(pane,stamp,cfg,true)},'mp-primary'))}catch(e){error(e)}};m.append(btn('This reel',()=>apply('reel')),btn('This creator',()=>apply('creator')));if(p.reel_audio?.id||p.music)m.append(btn('This audio',()=>apply('audio')));for(const tag of (p.reel_topics||[]).filter(x=>typeof x==='string').slice(0,12))m.append(btn('#'+tag,()=>apply('topic',tag)));},sheetPlayback);afterDialog()}
 function reelWhy(){sheet('Why am I seeing this Reel?',m=>{const status=node('p','mp-pad','Loading recommendation details…');m.append(status);if(!p.rank_token){status.textContent='This Reel was opened outside the ranked feed.';return}get('p_reel_why',{pk:p.pk,rank_token:p.rank_token}).then(r=>{if(!m.isConnected)return;status.textContent='Recommendation factors';const labels={tag:'Topics you engage with',creator:'Creator affinity',audio:'Audio affinity',duration:'Preferred video duration',completion:'Completion performance',watch:'Watch-time performance',replay:'Replay performance',share:'Sharing performance',save:'Saving performance',freshness:'Recently published',creator_quality:'Creator quality estimate'};for(const factor of r.reasons)m.append(node('p','mp-pad',labels[factor]||factor));if(r.exploration)m.append(node('p','mp-pad','Exploration: discovering new content'));if(!r.reasons.length&&!r.exploration)m.append(node('p','mp-pad','No detailed ranking factors available.'))}).catch(e=>{if(m.isConnected)status.textContent=e.message||'Recommendation expired'})},sheetPlayback);afterDialog()}
 async function openRemix(){if(!alive()||entries[current]!==entry||!p.can_quote||remixButton.disabled)return;remixButton.disabled=true;const original=p.pk;try{const fresh=await get('p_reel_get',{pk:original});if(!alive()||entries[current]!==entry)return;p.can_quote=fresh.can_quote===true;paint();if(!p.can_quote)return toast('The creator has turned remixing off');close();await composer({reel:true,source:original})}catch(e){if(alive()&&entries[current]===entry){if(e.status===404){p.can_quote=false;paint();cardEl._mpInteractionSync?.()}error(e)}}finally{remixButton.disabled=false}}
 function reelOptions(){sheet('Reel options',m=>{
  m.classList.add('mp-reel-options');const list=node('div','mp-reel-menu-list');m.append(list);let busy=false;const validMenu=()=>alive()&&m.isConnected&&entries[current]===entry;const session=()=>({reel_session:entry.eventSession||(entry.eventSession=key())});
  function action(label,fn,danger=false){const b=btn(label,fn,'mp-reel-menu-action'+(danger?' mp-reel-menu-danger':''));list.append(b);return b}
  async function mutate(fn,success,creator=false){if(busy||!validMenu())return;busy=true;for(const b of A('button',list))b.disabled=true;try{await fn();if(!alive())return;if(validMenu())close();if(creator){if(routeHash!=='#/reels')location.hash='#/reels';else{shared.reelDispose?.();reelsView(pane,stamp,cfg,true)}}else removeReel();toast(success)}catch(e){if(alive())error(e)}finally{busy=false;if(m.isConnected)for(const b of A('button',list))b.disabled=b.dataset.unavailable==='1'}}
  const link=node('input','mp-share-link');link.type='text';link.readOnly=true;link.value=reelPublicUrl(p.pk);link.setAttribute('aria-label','Reel link');link.hidden=true;const copyKey=key();
  action('Copy reel link',async()=>{try{const copied=await copyShareUrl(link.value,()=>{if(validMenu()){link.hidden=false;link.focus();link.select();toast('Select and copy the link')}});if(copied&&alive()){toast('Reel link copied');await writeOrQueue('p_share',{pk:p.pk,client_key:copyKey,reel:true,...session()})}}catch(e){if(alive())error(e)}});
  action('Video quality',qualityMenu);
  const captionChoice=action(captionsWanted?'Captions: on':'Captions: off',()=>{captionsWanted=!captionsWanted;try{localStorage.setItem('mpreelcaptions:'+watchAccount,captionsWanted?'on':'off')}catch{}reelApplyCaptions(video,captionsWanted);captionChoice.textContent=captionsWanted?'Captions: on':'Captions: off';captionChoice.setAttribute('aria-pressed',String(captionsWanted))});
  captionChoice.setAttribute('aria-pressed',String(captionsWanted));if(!reelCaptionTracks(video).length){captionChoice.disabled=true;captionChoice.dataset.unavailable='1';list.append(node('small','mp-muted mp-reel-menu-note','No selectable caption track. Captions embedded in the video cannot be switched off.'))}
  action('Why am I seeing this Reel?',reelWhy);
  if(p.can_quote)action('Create response remix',openRemix);action('View post',()=>{close();location.hash='#/p/'+p.pk});
  if(!p.mine){
   if(!Number(p.reel_follow_rel))action('Follow creator',async()=>{await followCreator();if(validMenu()&&Number(p.reel_follow_rel))close()});
   action('Not interested',()=>cfg.reel_controls?reelFeedback():mutate(()=>write('p_hide',{pk:p.pk,reel_feedback:'not_interested',...session()}),'Reel hidden'));
   action('Hide reel',()=>mutate(()=>write('p_hide',{pk:p.pk,...session()}),'Reel hidden'));
   function confirmCreator(block){sheet(block?'Block creator?':'Mute creator?',n=>{n.append(node('p','mp-pad',block?'Block @'+p.username+' and remove their content from your feed? This also removes follows and ends active calls.':'Hide posts and Reels from @'+p.username+' in your feed? This does not block messages.'),btn(block?'Block creator':'Mute creator',async e=>{const b=e.currentTarget;if(b.disabled||!alive()||!n.isConnected||entries[current]!==entry)return;b.disabled=true;try{if(block){const id=Number(p.reel_creator_id);if(!Number.isSafeInteger(id)||id<1)throw Error('Creator unavailable');await write('block',{id})}else await write('p_mute',{username:p.username,on:true});if(!alive())return;if(n.isConnected)close();if(routeHash!=='#/reels')location.hash='#/reels';else{shared.reelDispose?.();reelsView(pane,stamp,cfg,true)}toast(block?'Creator blocked':'Creator muted')}catch(e){if(alive())error(e)}finally{if(n.isConnected)b.disabled=false}},'mp-primary'),btn('Cancel',()=>{if(n.isConnected)close()}))},sheetPlayback);afterDialog()}
   action('Mute creator',()=>confirmCreator(false));if(Number.isSafeInteger(Number(p.reel_creator_id))&&Number(p.reel_creator_id)>0)action('Block creator',()=>confirmCreator(true),true);
   action('Report reel',()=>{sheet('Report reel',n=>{let reporting=false,selected=null;const choices=node('div','mp-pad'),confirm=btn('Submit report',async()=>{if(reporting||!selected||!alive()||!n.isConnected||entries[current]!==entry)return;reporting=true;A('button',n).forEach(b=>b.disabled=true);try{const result=await write('p_report',{pk:p.pk,reason:selected,reel:true,...session()});if(!alive())return;if(!result.reported||!result.hidden)throw Error('Report could not be confirmed');if(n.isConnected)close();removeReel();toast('Report submitted. This Reel is hidden from your recommendations.')}catch(e){if(alive())error(e)}finally{reporting=false;if(n.isConnected)A('button',n).forEach(b=>b.disabled=false)}},'mp-primary');confirm.disabled=true;
    n.append(node('p','mp-pad','Why are you reporting this Reel? Your report is private.'),choices);
    for(const [reason,label] of [['spam','Spam or scam'],['harassment','Bullying or harassment'],['hate_speech','Hate speech'],['violence','Violence'],['dangerous_acts','Dangerous acts'],['nudity','Nudity or sexual content'],['self_harm','Suicide or self-harm'],['misinformation','False information'],['impersonation','Impersonation'],['copyright','Intellectual property'],['other','Something else']]){const choice=btn(label,()=>{selected=reason;for(const item of choices.children)item.setAttribute('aria-pressed',String(item===choice));confirm.disabled=false});choice.setAttribute('aria-pressed','false');choices.append(choice)}
    n.append(node('p','mp-pad mp-muted','Submitting sends this Reel for review and hides it from your recommendations. Reports do not automatically delete content.'),confirm,btn('Cancel',close));},sheetPlayback);afterDialog()},true)
  }else{
   action('Reel insights',()=>reelInsights(p));
   action('Edit caption or cover',()=>{reelCreatorEdit(p,()=>alive()&&entries[current]===entry,async()=>{clearHomeAnchors();cardEl._mpInteractionSync?.();},sheetPlayback);afterDialog()});
   action(p.pinned_at?'Unpin reel':'Pin reel',()=>mutate(()=>write('p_pin',{pk:p.pk,on:!p.pinned_at}),'Reel updated',true));
   function confirmRemoval(archive){sheet(archive?'Archive reel?':'Delete reel?',n=>{let sending=false;n.append(node('p','mp-pad',archive?'Only you can manage this Reel in Archive.':'You can restore this Reel from Recently deleted for 30 days.'),btn(archive?'Archive reel':'Delete reel',async e=>{if(sending||!n.isConnected||!alive()||entries[current]!==entry)return;sending=true;e.currentTarget.disabled=true;try{await write(archive?'p_archive':'p_del',{pk:p.pk,...(archive?{on:true}:{})});if(!alive())return;clearHomeAnchors();if(n.isConnected)close();removeReel();toast(archive?'Reel archived':'Reel deleted')}catch(e){if(alive())error(e)}finally{sending=false;if(n.isConnected)A('button',n).forEach(b=>b.disabled=false)}},'mp-primary'),btn('Cancel',close))},sheetPlayback);afterDialog()}
   action('Archive reel',()=>confirmRemoval(true));action('Delete reel',()=>confirmRemoval(false),true);
   action('Manage post',()=>{close();location.hash='#/p/'+p.pk})
  }
  list.append(link)
 },sheetPlayback);afterDialog()}
 function afterDialog(){shared.dialog?.addEventListener('mp-close',()=>queueMicrotask(()=>{if(!alive()||!cardEl.isConnected)return;cardEl._mpInteractionSync?.();get('p_reel_sources',{pk:p.pk}).catch(e=>{if(alive()&&cardEl.isConnected&&e.status===404)removeReel()})}),{once:true})}
 cardEl._mpInteractionSync=()=>{const ticket=++reelSyncTicket;if(heart.disabled||save.disabled||followBusy){setTimeout(()=>{if(alive()&&cardEl.isConnected&&ticket===reelSyncTicket)cardEl._mpInteractionSync()},300);return}if(!navigator.onLine){Object.assign(p,queuedInteractionState(reelInteractionBase,p.pk,readQueue(shared.accountId)));paint();return}get('p_reel_get',{pk:p.pk}).then(r=>{if(!alive()||!cardEl.isConnected||ticket!==reelSyncTicket)return;if(heart.disabled||save.disabled||followBusy){cardEl._mpInteractionSync();return}if(Number(r.sensitive)||r.media?.length!==1||Number(r.media[0].kind)!==1){removeReel();return}const oldCover=p.media?.[0]?.cover_rev;Object.assign(p,r);if(oldCover!==p.media[0].cover_rev){const data=reelPreviewData(p,p.media[0]);if(data){preview.src=data;preview.hidden=false;if(video)video.poster=data}else clearPreview();if(entry.authorized)showPoster()}reelInteractionBase=interactionState(r);Object.assign(p,queuedInteractionState(reelInteractionBase,p.pk,readQueue(shared.accountId)));paint()}).catch(e=>{if(alive()&&cardEl.isConnected&&ticket===reelSyncTicket&&e.status===404)removeReel()})};
  function paintFollow(){
  follow.hidden=!!p.mine||!Number.isSafeInteger(Number(p.reel_creator_id))||Number(p.reel_creator_id)<1;
  const rel=Number(p.reel_follow_rel)||0;follow.textContent=rel===2?'Following':rel===1?'Requested':'Follow';
  follow.setAttribute('aria-label',(rel===2?'Following ':rel===1?'Follow requested for ':'Follow ')+p.username);
  follow.setAttribute('aria-pressed',String(rel!==0));follow.disabled=followBusy||rel!==0;
 }
 let followBusy=false;
 async function followCreator(){
  if(followBusy||p.mine||Number(p.reel_follow_rel)||!Number.isSafeInteger(Number(p.reel_creator_id))||Number(p.reel_creator_id)<1)return;
  const old=Number(p.reel_follow_rel)||0;followBusy=true;p.reel_follow_rel=2;paintFollow();
  try{const r=await write('follow',{id:Number(p.reel_creator_id),on:true,reel_pk:p.pk,reel_session:entry.eventSession||(entry.eventSession=key())});if(!alive())return;
   p.reel_follow_rel=Number(r.rel)||0;p.reel_followed=p.reel_follow_rel===2;
   for(const other of entries)if(other!==entry&&Number(other.p.reel_creator_id)===Number(p.reel_creator_id)){other.p.reel_follow_rel=p.reel_follow_rel;other.p.reel_followed=p.reel_followed;other.paint()}
  }catch(e){p.reel_follow_rel=old;if(alive())error(e)}finally{followBusy=false;if(alive()){paintFollow();if(entries[current]===entry)announcement.textContent=p.reel_follow_rel===2?'Following @'+p.username:p.reel_follow_rel===1?'Follow requested for @'+p.username:'Not following @'+p.username}}
 }

 function paint(){paintSource();paintCredits();paintReaction(heart,p);paintFollow();remixButton.hidden=p.can_quote!==true;heart.setAttribute('aria-label','Like reel');heart.setAttribute('aria-pressed',String(!!p.reaction));feedIcon(comment,'comment',p.cmt_c);comment.setAttribute('aria-label','Comments');feedIcon(share,'share');share.setAttribute('aria-label','Share reel');feedIcon(save,'save',null,!!p.saved);save.setAttribute('aria-label',p.saved?'Unsave':'Save');save.setAttribute('aria-pressed',String(!!p.saved));sound.textContent=muted?'🔇':'🔊';sound.setAttribute('aria-label',muted?'Unmute reel':'Mute reel');sound.setAttribute('aria-pressed',String(!muted))}
 async function like(force){if(heart.disabled||force===true&&p.reaction)return;heart.disabled=true;const old=p.reaction,n=p.like_c;const emoji=Number.isInteger(force)&&force>=1&&force<=6?force:(old?0:1);Object.assign(p,reactionTransition(p,emoji));paint();try{const r=await writeOrQueue('p_react',{pk:p.pk,emoji:p.reaction,...(entry.eventSession?{reel_session:entry.eventSession}:{})});if(!r.queued&&r.result){Object.assign(p,r.result);reelInteractionBase.reaction=p.reaction;reelInteractionBase.like_c=p.like_c;}}catch(e){p.reaction=old;p.like_c=n;error(e)}finally{heart.disabled=false;paint();if(alive()&&entries[current]===entry)announcement.textContent=p.reaction?'Reel liked':'Reel not liked'}}
 async function bookmark(){if(save.disabled)return;save.disabled=true;const old=p.saved;p.saved=!old;paint();try{const r=await writeOrQueue('p_save',{pk:p.pk,on:p.saved,...(entry.eventSession?{reel_session:entry.eventSession}:{})});if(!r.queued){p.saved=r.result.saved;reelInteractionBase.saved=p.saved;}}catch(e){p.saved=old;error(e)}finally{save.disabled=false;paint();if(alive()&&entries[current]===entry)announcement.textContent=p.saved?'Reel saved':'Reel not saved'}}
 function gestureActive(){return !!video&&alive()&&!d.hidden&&!shared.dialog&&entries[current]?.video===video}
 function showFeedback(text){clearTimeout(feedbackTimer);feedback.textContent=text;feedback.hidden=false;feedbackTimer=setTimeout(()=>{feedback.hidden=true},550)}
 function showHint(){clearTimeout(hintTimer);hint.textContent=muted?'Sound off':'Sound on';hint.hidden=false;hintTimer=setTimeout(()=>{hint.hidden=true},1200)}
 function unlockSound(){
  if(soundUnlocked||!gestureActive())return;soundUnlocked=true;
  if(soundWanted){const playing=!video.paused;setReelSound(false);if(playing)playActive(entries[current]);showHint()}
 }
 function toggleSound(){if(!gestureActive())return;soundUnlocked=true;const playing=!video.paused;setReelSound(!muted,true);logReelEvent(entry,muted?'mute':'unmute');showHint();if(playing||!manuallyPaused&&!holding)playActive(entries[current])}
 function showHeart(hit){if(matchMedia('(prefers-reduced-motion:reduce)').matches)return;const r=cardEl.getBoundingClientRect();clearTimeout(burstTimer);burst.hidden=true;burst.style.left=Math.max(24,Math.min(r.width-24,hit.x-r.left))+'px';burst.style.top=Math.max(24,Math.min(r.height-24,hit.y-r.top))+'px';void burst.offsetWidth;burst.hidden=false;burstTimer=setTimeout(()=>{burst.hidden=true},650)}
 const gestures=createReelGesture({active:gestureActive,gesture:unlockSound,single:togglePlayback,double:hit=>{showHeart(hit);if(!p.reaction)like(true)},hold:()=>{const resume=!video.paused&&!manuallyPaused;holding=true;video.pause();showFeedback('Ⅱ');return resume},release:(resume,allowed)=>{holding=false;if(resume&&allowed&&gestureActive()&&!manuallyPaused)playActive(entries[current])}});
 function cancelGesture(){gestures.cancel(false);holding=false;clearTimeout(feedbackTimer);clearTimeout(burstTimer);clearTimeout(hintTimer);feedback.hidden=burst.hidden=hint.hidden=true}
 const retry=btn('Retry video',()=>{retry.hidden=true;manuallyPaused=false;const x=entry;if(entries[current]===x){releaseBuffer(x);consecutiveFailures=0;x.recoveryAttempts=0;x.failurePending=false;x.failedPlayback=false;x.stalls=0;x.stallTimes=[];x.stableSince=null;x.failedQualities=null;x.clockRetried=false;x.seekRetry=false;activate(x,true)}},'mp-reel-retry');retry.hidden=true;const listeners=[['pointerdown',gestures.down],['pointermove',gestures.move],['pointerup',gestures.up],['pointercancel',()=>gestures.cancel(true)],['lostpointercapture',e=>{if(e.buttons)gestures.cancel(true)}],['pointerleave',e=>{if(e.pointerType==='mouse'&&e.buttons)gestures.cancel(true)}],['contextmenu',e=>e.preventDefault()]];
 function bindVideo(v){
  video=v;entry.video=v;video.playsInline=true;video.loop=true;video.muted=muted;video.preload='none';video.setAttribute('aria-label',m.alt||'Reel video');video.setAttribute('playsinline','');video.setAttribute('webkit-playsinline','');video.defaultMuted=muted;video.muted=muted;
  for(const [name,fn] of listeners)video.addEventListener(name,fn);
  video.ontimeupdate=()=>paintProgress(false);const restorePosition=()=>{const x=(video&&entry.video===video?entry:null);if(!x?.restore||entries[current]!==x||!x.authorized||!Number.isFinite(video.duration)||video.duration<=0)return false;const time=x.restore.time;x.restore=null;x.resumeAt=null;const retried=!!x.seekRetry;x.seekRetry=false;seekTo(x,time,retried);return true};video.onloadedmetadata=()=>{restorePosition();paintProgress();reelApplyCaptions(video,captionsWanted)};video.onloadeddata=()=>{const x=(video&&entry.video===video?entry:null);if(!restorePosition()&&x&&entries[current]===x&&x.authorized)playActive(x);revealFirstFrame()};video.onseeked=()=>{if(entries[current]?.video===video){settleSeek();checkpoint(true);revealFirstFrame()}};video.onpause=()=>{paintPlayback();const x=(video&&entry.video===video?entry:null);resetWatch(x);const m=shared.dialog;if(!alive()||entries[current]!==x||!reelSheetResumeAllowed(m,x,d.hidden)||m._mpReelPauseRecovery)return;m._mpReelPauseRecovery=true;requestAnimationFrame(()=>{if(alive()&&shared.dialog===m&&entries[current]===x&&reelSheetResumeAllowed(m,x,d.hidden))playActive(x)})};video.onseeking=()=>{const x=(video&&entry.video===video?entry:null),w=x?.watch;if(w?.position!==null&&w?.ready&&eligibleBeforeSeek(x)&&video.currentTime<w.position&&reelWatchDelta(w.position,video.currentTime,performance.now()-w.clock,w.duration/1000)>0)return;resetWatch(x)};video.onplaying=()=>{const x=entries[current];if(x?.video===video){clearTimeout(x.stallTimer);x.stallTimer=0;x.stallEpisode=false;beginWatch(x)}revealFirstFrame()};video.onwaiting=video.onstalled=()=>stall((video&&entry.video===video?entry:null));video.onplay=()=>{if(!alive()||entries[current]?.video!==video||!entries[current]?.authorized||d.hidden||reelSheetBlocks(shared.dialog,video)||holding||manuallyPaused){video.pause();return}if(shared.active&&shared.active!==video)shared.active.pause();shared.active=video;paintPlayback();beginWatch(entries[current])};video.onerror=()=>{if(!alive()||!video||!video.getAttribute('src'))return;const x=entry;if(entries[current]===x){x.failurePending=true;recoverPlayback()}else{x.prefetchFailed=true;recycleBuffer(x)}};
  cardEl.prepend(video);paintProgress();paintPlayback();resetFirstFrame(false);if(preview.getAttribute('src'))video.poster=preview.getAttribute('src')
 }
 function unbindVideo(){
  if(!video)return;cancelGesture();resetFirstFrame(true);const v=video;
  for(const [name,fn] of listeners)v.removeEventListener(name,fn);
  for(const name of ['timeupdate','loadedmetadata','loadeddata','seeked','pause','seeking','playing','waiting','stalled','play','error'])v['on'+name]=null;
  v.remove();video=null;entry.video=null;paintProgress();paintPlayback()
 }
 save.setAttribute('aria-description','Hold to choose a collection');rail.append(heart,comment,share,save,sound,details);cardEl.append(cover,info,rail,retry,playback,progress,feedback,burst,hint);const placeholder=node('div','mp-reel-placeholder');placeholder.dataset.pk=p.pk;placeholder.setAttribute('aria-hidden','true');const entry={p,traffic,placeholder,video:null,bindVideo,unbindVideo,resetFirstFrame,clearPreview,showPoster,revealFirstFrame,cardEl,paint,m,retry,resumeAt:resume?.time>0?resume.time:null,manualPause:()=>manuallyPaused,openComments:focus=>{comments(p,node('article'),focus,sheetPlayback);afterDialog()},pausedByUser:()=>manuallyPaused||holding,cancelGesture,ticket:0,authorized:false,loaded:null,stalls:0};entries.push(entry);bindReactionHold(heart,()=>{if(alive()&&entries[current]===entry){reactionSheet(emoji=>like(emoji),sheetPlayback);afterDialog()}});bindReactionHold(save,()=>{if(alive()&&entries[current]===entry){collectionSheet(p,null,sheetPlayback,(confirmed)=>{if(!alive()||!cardEl.isConnected)return;if(confirmed)reelInteractionBase.saved=p.saved;paint()},entry.eventSession||(entry.eventSession=key()));afterDialog()}});const [lo,hi]=reelVirtualWindow(entries.length,Math.max(0,current));const mount=entries.length-1>=lo&&entries.length-1<hi?cardEl:placeholder;scroller.insertBefore(mount,endCard);slideObserver?.observe(mount);paint()}
 function sync(force=false,observed=null){
  if(!alive()||!initialDone||!entries.length)return;const slot=reelSheetOwns(shared.dialog,entries[current]?.video)?current:Number.isInteger(observed)?observed:slideObserver&&current>=0?current:reelVisibleSlot(scroller,entries,endCard);if(endCard&&slot>=entries.length){const prev=entries[current];markFastSkip(prev);resetWatch(prev);if(prev){prev.cancelGesture?.();prev.authorized=false;prev.video?.pause()}current=-1;announcement.textContent='You are all caught up';clearTimeout(viewTimer);for(const x of entries)recycleBuffer(x);virtualize(entries.length-1);return}const best=Math.max(0,Math.min(entries.length-1,slot)),changed=best!==current;
  if(changed){const prev=entries[current];markFastSkip(prev);finishQoe(prev);resetWatch(prev);if(prev){prev.cancelGesture?.();prev.authorized=false;prev.video?.pause();if(prev.pending)releaseBuffer(prev)}current=best;announcement.textContent='Reel by @'+entries[current].p.username+(entries[current].p.caption?'. '+reelCaptionPreview(entries[current].p.caption).text:'');entries[current].qoeSelectedAt=performance.now();entries[current].recoveryAttempts=0;entries[current].failurePending=false;entries[current].failedPlayback=false;entries[current].clockProbe=null;entries[current].clockRetried=false;entries[current].seekRetry=false;entries[current].stallTimes=[];entries[current].stableSince=null;entries[current].stallEpisode=false}
  virtualize(current);const x=entries[current];if(changed)quality.title='Current quality: '+reelQualityLabel(x.loaded);if(d.hidden){maintainBuffers();return}if(!acquireBuffer(x))return;
  if(reelSheetBlocks(shared.dialog,x.video)){x.cancelGesture?.();x.video.pause()}else if(!x.failedPlayback&&(changed||force||!x.loaded&&!x.pending&&x.retry.hidden)){if(changed||!x.authorized)activate(x,true);else playActive(x)}
  maintainBuffers();if(changed){clearTimeout(viewTimer);viewTimer=setTimeout(()=>{if(alive()&&!d.hidden&&entries[current]===x&&x.video&&!x.video.paused)record(x.p.pk)},1700)}
  compact();if(current>=entries.length-(cfg.reel_session_adapt?4:3)&&!done&&!loadBlocked){if(cfg.reel_session_adapt){flushWatch(entries[current],true);flushReelEvents()}load()}
 }
 function visibility(){if(d.hidden)pagehide();else if(!entries.length)load();sync(!d.hidden)}function scroll(){if(!frame)frame=requestAnimationFrame(()=>{frame=0;if(!alive()||d.hidden)return;if(!slideObserver){sync();return}const slot=reelSnapSlot(scroller,entries,endCard);if(slot!==null&&slot!==current)sync(false,slot)})}scroller.addEventListener('scroll',scroll,{passive:true});d.addEventListener('visibilitychange',visibility);
 function reelKeydown(e){
  const action=reelShortcut(e.key,!alive()||d.hidden||!!shared.dialog||e.target!==scroller||e.defaultPrevented||e.ctrlKey||e.altKey||e.metaKey||e.shiftKey||e.isComposing||e.repeat||!!Q('#sv,.story-layer,.story-view,.sview,.lock-panel,.sh,.fx,.cl,dialog[open],[aria-modal=true]'));
  if(!action)return;
  if(action==='next'||action==='previous'){
   const index=current<0&&endCard?entries.length:current,at=index+(action==='next'?1:-1);
   if(at<0||at>=entries.length+(endCard?1:0)){if(action==='next'&&!done&&!loadBlocked)load();e.preventDefault();return}
   e.preventDefault();if(at<entries.length)virtualize(at);const target=at===entries.length?endCard:slotNode(entries[at]);target.scrollIntoView({block:'start',behavior:'instant'});sync(false,at);return
  }
  const selected=entries[current];if(!selected)return;
  const selector={play:'.mp-reel-play',mute:'button[aria-label="Mute reel"],button[aria-label="Unmute reel"]',like:'button[aria-label="Like reel"]',comments:'button[aria-label="Comments"]'}[action],button=Q(selector,selected.cardEl);
  if(button&&!button.disabled){e.preventDefault();button.click()}
 }
 scroller.addEventListener('keydown',reelKeydown);
 function unavailableLink(){if(!alive())return;loadBlocked=true;initialDone=true;state.hidden=false;state.replaceChildren(node('span','','This reel is unavailable. '),btn(exploreToken?'Refresh Explore':'Browse Reels',()=>{try{history.replaceState(reelHistoryPatch(history.state,{mpReelReturn:null,mpCommentReturn:null}),'',location.href)}catch{}if(exploreToken){location.hash='#/explore';return}if(routeHash!=='#/reels')location.hash='#/reels';else{shared.reelDispose?.();reelsView(pane,stamp,cfg,true)}}));}
 function showEnd(){
  if(endCard)return;
  state.hidden=true;endCard=node('article','mp-reel mp-reel-end');endCard.setAttribute('aria-label','You are all caught up');
  endCard.append(node('h2','','You are all caught up'),node('p','',exploreToken?'No more Reels in this Explore session. Return to Explore to refresh.':profileContext?'No more public Reels in this creator’s grid.':social?'No more public Reels from '+(feedTab==='friends'?'mutual follows':'accounts you follow')+'.':'No more eligible reels in this session. Explore something new, create a reel, or refresh your interests.'));
  if(social)endCard.append(btn('For You',()=>switchFeed('for_you')));
  endCard.append(btn('Take a break',()=>location.hash='#/chats'),btn('Explore',()=>location.hash='#/explore'),btn('Create a reel',()=>composer({reel:true})),btn('Reset recommendations',resetRecommendations));scroller.append(endCard);slideObserver?.observe(endCard);
 }
 async function load(){if(!alive()||busy||done||d.hidden||loadBlocked)return;busy=true;
  try{
   if(!initialDone){
    if(!initialKey||!reelLink(initialKey)){unavailableLink();return}
    let item;try{item=await reelLoadWithRetry(()=>get('p_reel_get',{pk:initialKey,...(exploreToken?{explore:exploreToken}:{}),...(social?{feed:feedTab}:{})}),()=>{},()=>alive()&&!d.hidden)}catch(e){if(e.status===404&&social&&routeHash==='#/reels'){initialDone=true;initialKey=null;returnState=null}else if(e.status===404){unavailableLink();return}else throw e}
    if(!alive()||d.hidden)return;if(item){if(item.pk!==initialKey||item.media?.length!==1||Number(item.media[0].kind)!==1||Number(item.sensitive)){unavailableLink();return}
    if(exploreToken){title.textContent='Explore Reels';title.classList.remove('mp-reel-title-hidden');header.prepend(btn('‹ Explore',()=>location.hash='#/explore','mp-icon'))}if(profileContext){creatorName=item.username;title.textContent='@'+creatorName+' · Reels';title.classList.remove('mp-reel-title-hidden');header.prepend(btn('‹ Profile',()=>{location.hash='#/u/'+encodeURIComponent(creatorName)},'mp-icon'))}initialDone=true;append(item,returnState?.pk===item.pk?returnState:null,initialTraffic);state.hidden=true;sync(true);}
    if(item&&(commentBack?.pk===item.pk||reelRouteComment(routeHash))){try{history.replaceState(reelHistoryPatch(history.state,{mpCommentReturn:null}),'',location.href)}catch{}const focus=reelRouteComment(routeHash)||(typeof commentBack?.parent==='string'&&/^[1-9]\d{0,18}$/.test(commentBack.parent)?commentBack.parent:null);entries[0]?.openComments(focus)}
   }
   const r=await reelLoadWithRetry(async()=>{
    if(explorePending)return get('p_reel_explore',{cursor:exploreCursor,...(exploreCursor===exploreToken+':0'?{after:initialKey}:{})});if(creatorPending)return get('p_reel_profile',{pk:requested,...(creatorCursor?{cursor:creatorCursor}:{})});if(social)return get('p_reels_recent',{feed:feedTab,...(cursor?{cursor}:{})});
    if(mode==='ranked'&&!started){const session=await write('p_reels_start',{});if(!alive()||d.hidden)return null;
     const nextGeneration=Number(session.generation);if(watchGeneration!==nextGeneration){watchQueue.retainGeneration(nextGeneration);for(const x of entries)if(x.watch&&x.watch.generation!==nextGeneration){x.watch.invalid=true;x.watch=null;}}
     cursor=session.cursor;watchGeneration=nextGeneration;started=true;
    }
    return get(mode==='ranked'?'p_reels':'p_reels_recent',{...(cursor?{cursor}:{}),...(mode!=='ranked'&&cfg.reel_feed_widen?{stage:mode,...(feedAnchor!==null?{anchor:feedAnchor}:{})}:{})})
   },()=>{if(mode==='ranked'){started=false;cursor=null}},()=>alive()&&!d.hidden);
   if(!r||!alive()||d.hidden)return;
   if(explorePending){if(r.context!=='explore'||!Number.isSafeInteger(r.generation))throw Error('Invalid Explore page');if(watchGeneration!==r.generation){watchQueue.retainGeneration(r.generation);watchGeneration=r.generation}for(const p of r.items)append(p);exploreCursor=r.cursor;explorePending=!!exploreCursor;done=!explorePending;state.hidden=entries.length>0;if(done)showEnd();queueMicrotask(()=>{if(alive()){sync();if(!done&&entries.length<3)load()}});return}
   if(creatorPending){if(r.creator!==creatorName||!Number.isSafeInteger(r.generation))throw Error('Invalid creator Reel page');if(watchGeneration!==r.generation){watchQueue.retainGeneration(r.generation);watchGeneration=r.generation}for(const p of r.items)append(p);creatorCursor=r.cursor;creatorPending=!!creatorCursor;done=!creatorPending;state.hidden=entries.length>0;if(done)showEnd();queueMicrotask(()=>{if(alive()){sync();if(!done&&entries.length<3)load()}});return}
   if(social){if(r.feed!==feedTab||!Number.isSafeInteger(r.generation))throw Error('Invalid social Reel page');if(watchGeneration!==r.generation){watchQueue.retainGeneration(r.generation);for(const x of entries)if(x.watch&&x.watch.generation!==r.generation){x.watch.invalid=true;x.watch=null}watchGeneration=r.generation}}
   if(!social&&mode!=='ranked'&&cfg.reel_feed_widen){if(!Number.isSafeInteger(r.anchor)||r.stage!==mode||feedAnchor!==null&&r.anchor!==feedAnchor)throw Error('Invalid reel feed page');feedAnchor=r.anchor}
   for(const p of r.items)append(p);cursor=r.cursor;if(!cursor){const next=social?null:reelFallbackNext(mode,!!cfg.reel_feed_widen);if(next){mode=next;done=false}else done=true}
   state.classList.remove('mp-reel-load-error');state.hidden=entries.length>0;if(done)showEnd();
   queueMicrotask(()=>{if(!alive())return;sync();if(!done&&entries.length<3)load();const x=entries[current];if(x?.failedPlayback&&entries[current+1]&&consecutiveFailures<3&&!shared.dialog&&!d.hidden&&!x.pausedByUser()){x.failurePending=true;recoverPlayback()}})
  }catch(e){if(alive()){loadBlocked=true;state.hidden=false;state.classList.toggle('mp-reel-load-error',entries.length>0);state.replaceChildren(node('span','','Could not load more. '),btn('Retry',()=>{loadBlocked=false;state.classList.remove('mp-reel-load-error');state.textContent='Loading reels…';state.hidden=entries.length>0;load()}));console.warn(e)}}
  finally{busy=false}
 }load()
}
return reelsView;
}
window.MVReelViewer=Object.freeze({createViewer});
})();
