/* Mayuric posts: isolated UI, text nodes for user content. */
(()=>{
'use strict';
const d=document,Q=(s,r=d)=>r.querySelector(s),A=(s,r=d)=>[...r.querySelectorAll(s)];
const node=(tag,cls,text)=>{const e=d.createElement(tag);if(cls)e.className=cls;if(text!==undefined)e.textContent=String(text);return e};
const btn=(t,f,cls='mp-btn')=>{const b=node('button',cls,t);b.type='button';b.onclick=f;return b};
// Bind JSON requests and late responses to the initiating account generation.
let accountGeneration=0,reelTrafficIntent=null;
function markReelTraffic(a,pk,src){a.addEventListener('click',e=>{if(!e.defaultPrevented&&e.button===0&&!e.metaKey&&!e.ctrlKey&&!e.shiftKey&&!e.altKey)reelTrafficIntent={pk,src,account:me?.id,generation:accountGeneration,at:Date.now()} });}
async function postRequest(a,p){
 const id=me?.id,generation=accountGeneration;if(!id)throw Error('Please log in');
 const same=()=>me?.id===id&&accountGeneration===generation;
 const options={credentials:'same-origin',cache:'no-store',headers:{'X-Req':'1','X-Posts-Account':String(id),'X-Mayuric-Account':String(id)}};
 if(p!==undefined){options.method='POST';options.headers['Content-Type']='application/json';options.body=JSON.stringify(p)}
 const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),25000);options.signal=controller.signal;
 let response,data;try{response=await fetch('api.php?a='+a,options);data=await response.json()}catch(e){if(!same())throw Error('Account changed');throw Error('No connection. Check your internet.')}finally{clearTimeout(timeout)}
 if(!same())throw Error('Account changed');
 if(!response.ok){if(response.status===401||(response.status===409&&data.error==='Account changed. Refresh and try again.')){window.MVPosts?.logout({preservePending:response.status===401});me=null;location.reload()}throw Object.assign(Error(data.error||'Something went wrong'),{status:response.status,code:typeof data.code==='string'?data.code:undefined})}
 return data;
}
const get=(a,p={})=>postRequest(a+Object.entries(p).map(([k,v])=>'&'+encodeURIComponent(k)+'='+encodeURIComponent(v)).join(''));
const write=(a,p)=>postRequest(a,p),key=()=>Array.from(crypto.getRandomValues(new Uint8Array(16)),v=>v.toString(16).padStart(2,'0')).join('');
const valid=s=>typeof s==='string'&&/^[A-Za-z0-9]{11}$/.test(s),media=(p,s,v='feed')=>'api.php?a=p_media&pk='+p.pk+'&pos='+Number(s.pos)+'&v='+v+'&account='+encodeURIComponent(String(me?.id??''))+((v==='thumb'||v==='full')&&/^[a-f0-9]{24}$/.test(s.cover_rev||'')?'&rev='+s.cover_rev:'');
const emojis=['','❤️','😂','😮','😢','🔥','👍'],audiences=['Public','Followers','Close Friends','Only me'];
let cfg=null,who=null,pending=null,epoch=0,feed=null,home=null,dialog=null,active=null,timer=0,views=new Set(),viewTimer=0,draft=null;
function error(e){console.warn('Posts',e);toast(e?.message||'Please try again')}
function pause(){stopPostAudio();if(active){active.pause();active=null}}
function sheetViewportState(height,width){return {short:Number.isFinite(height)&&height>0&&height<460,narrow:Number.isFinite(width)&&width>0&&width<=380}}
function bindSheetViewport(m){
 if(typeof window==='undefined')return ()=>{};
 const vv=window.visualViewport;let frame=0,disposed=false;
 function update(){frame=0;if(disposed||!m.isConnected)return;const height=Math.min(vv?.height||window.innerHeight,window.innerHeight),width=Math.min(vv?.width||window.innerWidth,window.innerWidth),s=sheetViewportState(height,width);m.style.setProperty('--mp-sheet-vh',Math.max(1,height)+'px');m.style.setProperty('--mp-sheet-top',Math.max(0,vv?.offsetTop||0)+'px');m.classList.toggle('mp-sheet-short',s.short);m.classList.toggle('mp-sheet-narrow',s.narrow)}
 function schedule(){if(!disposed&&!frame)frame=requestAnimationFrame(update)}
 update();vv?.addEventListener('resize',schedule);vv?.addEventListener('scroll',schedule);window.addEventListener('resize',schedule);
 return ()=>{disposed=true;cancelAnimationFrame(frame);vv?.removeEventListener('resize',schedule);vv?.removeEventListener('scroll',schedule);window.removeEventListener('resize',schedule)};
}
function sheetDragDecision(dy,dt,height,cancelled){return !cancelled&&(dy>Math.min(115,height*.22)||(dy>45&&dt<220))}
let sheetSequence=0,reelStudio=null,reelStudioIntent=null,reelStudioOrigin=null;
const reelStudioHash='#/create/reel';
function studioReturn(){const origin=reelStudioOrigin;return origin?.account===me?.id&&origin.generation===accountGeneration&&/^#\/(?:home|reels(?:\/[A-Za-z0-9]{11}(?:\/[1-9]\d{0,18})?)?|p\/[A-Za-z0-9]{11}(?:\/[1-9]\d{0,18})?|explore|audio\/(?:saved|catalogue|original%3A[A-Za-z0-9]{11}|catalogue%3Al%3A[A-Za-z0-9_.-]{1,60}))$/.test(origin.hash)?origin.hash:'#/reels'}
function disposeStudio(){const studio=reelStudio;if(!studio)return;reelStudio=null;studio.dispatchEvent(new Event('mp-close'));studio._mpViewport?.();A('.mp-editor',studio).forEach(x=>x._mpCleanup?.());for(const el of A('video,audio',studio)){el.pause();el.removeAttribute('src');el.load()}studio.remove()}
function close(){if(dialog){dialog._mpBeforeClose?.();dialog.dispatchEvent(new Event('mp-close'))}else if(reelStudio){disposeStudio();if(location.hash===reelStudioHash)location.hash=studioReturn()}else pause()}
function studioPage(pane,root){const m=node('section','mp-composer-dialog mp-reel-studio'),h=node('header','mp-head'),heading=node('h2','','New reel'),back=btn('✕',close);heading.id='mp-studio-'+(++sheetSequence);m.setAttribute('aria-labelledby',heading.id);back.setAttribute('aria-label','Close New post');h.append(heading,back);m.append(h,root);pane.replaceChildren(m);reelStudio=m;m._mpViewport=bindSheetViewport(m);return m}
let nextSettingsPage=null,reelSheetLifecycle=null;
function reelSheetOwns(m,v){return !!m&&!!v&&m._mpReelPlayback?.video===v&&m._mpReelPlayback.valid()===true}
function reelSheetBlocks(m,v){return !!m&&(!reelSheetOwns(m,v)||!!m._mpReelRecording||A('audio,video',m).some(el=>!el.paused&&!el.ended))}
function reelSheetResumeAllowed(m,x,hidden){return !hidden&&!!x&&x.authorized===true&&reelSheetOwns(m,x.video)&&!reelSheetBlocks(m,x.video)&&!x.pausedByUser()&&x.video.paused&&!x.video.ended&&!x.video.error&&!x.restore}
function reelSheetClockNudgeAllowed(m,x,hidden){const v=x?.video;return !hidden&&!!v&&x.authorized===true&&reelSheetOwns(m,v)&&!reelSheetBlocks(m,v)&&!x.pausedByUser()&&!x.pending&&!x.restore&&!x.seekIntent&&!m._mpReelClockNudged&&!v.paused&&!v.ended&&!v.error&&v.readyState>=3&&Number.isFinite(v.duration)&&v.duration>.25&&Number.isFinite(v.currentTime)}
function notifyReelSheet(){const callback=reelSheetLifecycle;if(callback)queueMicrotask(()=>{if(callback===reelSheetLifecycle)callback()})}
function sheet(title,build,playback=null){const full=nextSettingsPage;nextSettingsPage=null;
 const preserve=!full&&playback?.valid()===true;
 const opener=dialog?dialog._mpOpener:d.activeElement;if(dialog)close();if(preserve){playback.cancelGesture();stopPostAudio()}else pause();
 const m=node('dialog','mp-dialog'),h=node('header','mp-head'),heading=node('h2','',title),dismiss=btn('✕',close);
 heading.id='mp-sheet-'+(++sheetSequence);m.setAttribute('aria-labelledby',heading.id);dismiss.setAttribute('aria-label','Close '+title);m._mpOpener=opener;if(preserve){m._mpReelPlayback=playback;m.classList.add('mp-reel-playing-sheet');m.addEventListener('click',()=>playback.checkpoint?.(),true);m.addEventListener('play',()=>{if(reelSheetOwns(m,playback.video))playback.video.pause()},true);for(const name of ['pause','ended','emptied','error'])m.addEventListener(name,notifyReelSheet,true)}
 h.append(heading,dismiss);m.append(h);d.body.append(m);dialog=m;
 let disposeViewport=()=>{};m.addEventListener('mp-close',()=>{if(dialog!==m)return;dialog=null;disposeViewport();A('.mp-editor',m).forEach(x=>x._mpCleanup?.());A('.mp-gif-picker,.mp-voice-record',m).forEach(x=>x._dispose?.());for(const el of A('audio,video',m)){el.pause();el.removeAttribute('src');el.removeAttribute('poster');el.load()}const keep=reelSheetOwns(m,m._mpReelPlayback?.video);m.close();m.remove();if(!keep)pause();notifyReelSheet();if(opener?.isConnected)opener.focus({preventScroll:true})});
 m.addEventListener('cancel',e=>{e.preventDefault();close()});
 try{build(m);if(full){m.classList.add('mp-settings-page');dismiss.textContent='‹';dismiss.setAttribute('aria-label','Back');dismiss.onclick=()=>close();m.addEventListener('mp-close',()=>{if(location.hash==='#/me')full.restore()},{once:true})}else if(!m.classList.contains('mp-composer-dialog')){enableSheetDrag(m,h);if(m.classList.contains('mp-comment-sheet')||m.classList.contains('mp-share-sheet'))dismiss.hidden=true}m.showModal();disposeViewport=bindSheetViewport(m);if(m.classList.contains('mp-comment-sheet')||m.classList.contains('mp-share-sheet')){m.tabIndex=-1;m.focus({preventScroll:true})}if(preserve)notifyReelSheet()}catch(e){close();throw e}return m
}
function enableSheetDrag(m,h){
 m.classList.add('mp-drag-sheet');const handle=btn('',e=>{if(!suppress||e?.detail===0)requestClose()},'mp-sheet-handle');handle.setAttribute('aria-label','Dismiss sheet');h.prepend(handle);
 let drag=null,closing=false,timer=0,suppress=false,suppressTimer=0;
 function requestClose(){if(closing||dialog!==m)return;m._mpBeforeClose?.();closing=true;m.classList.add('mp-sheet-dismissing');timer=setTimeout(()=>{if(dialog===m)close()},matchMedia('(prefers-reduced-motion:reduce)').matches?0:180)}
 function start(e){if(closing||drag||e.button!==0||e.isPrimary===false||e.target.closest('button')&&e.target!==handle)return;const target=e.target===handle?handle:h;try{target.setPointerCapture(e.pointerId)}catch{return}drag={id:e.pointerId,y:e.clientY,last:e.clientY,t:performance.now(),moved:false,target};m.classList.add('mp-sheet-dragging')}
 function move(e){if(!drag||e.pointerId!==drag.id)return;const dy=Math.max(0,e.clientY-drag.y);drag.last=e.clientY;if(Math.abs(e.clientY-drag.y)>6)drag.moved=true;m.style.setProperty('--mp-drag',dy+'px')}
 function end(e){if(!drag||e.pointerId!==drag.id)return;const prior=drag;drag=null;const cancelled=e.type==='pointercancel'||e.type==='lostpointercapture';const dy=Math.max(0,(cancelled?prior.last:e.clientY)-prior.y),dt=performance.now()-prior.t;m.classList.remove('mp-sheet-dragging');try{if(prior.target.hasPointerCapture?.(prior.id))prior.target.releasePointerCapture(prior.id)}catch{}if(sheetDragDecision(dy,dt,m.clientHeight,cancelled))requestClose();else m.style.setProperty('--mp-drag','0px');if(prior.moved||cancelled){suppress=true;clearTimeout(suppressTimer);suppressTimer=setTimeout(()=>suppress=false,350)}}
 function click(e){if(suppress&&e.detail!==0){e.preventDefault();e.stopImmediatePropagation();suppress=false;clearTimeout(suppressTimer)}}
 h.addEventListener('pointerdown',start);h.addEventListener('pointermove',move);h.addEventListener('pointerup',end);h.addEventListener('pointercancel',end);h.addEventListener('lostpointercapture',end);h.addEventListener('click',click,true);m.addEventListener('mp-close',()=>{clearTimeout(timer);clearTimeout(suppressTimer);if(drag){const prior=drag;drag=null;try{if(prior.target.hasPointerCapture?.(prior.id))prior.target.releasePointerCapture(prior.id)}catch{}}},{once:true});
}
function ask(title,body,fn){sheet(title,m=>{m.append(node('p','mp-pad',body),btn('Continue',async()=>{try{await fn();close()}catch(e){error(e)}},'mp-primary'),btn('Cancel',close))})}
async function config(){if(!me)return null;if(who!==me.id){stopReelWatchChannel();accountGeneration++;stopVoiceSync();stopPublishing();who=me.id;cfg=null;pending=null;reelCommentPositions.clear();clearTimeout(viewTimer);viewTimer=0;views.clear();recordedViews.clear();homeMode='p_feed';homeAnchors.clear();homeAnchor=homeOwner=null;resetWellbeing();disposeDraft(draft);draft=null}if(cfg)return cfg;if(!pending){const w=who,g=accountGeneration;pending=get('p_config').then(c=>{if(w!==who||g!==accountGeneration||w!==me?.id)return null;cfg=c;return c}).catch(e=>{console.warn(e);return null}).finally(()=>{if(w===who&&g===accountGeneration)pending=null})}return pending}
function stop(){clearTimeout(timer);if(feed){feed.io?.disconnect();feed.vo?.disconnect();feed.cleanup?.();feed=null}pause()}
let homeAnchor=null,homeOwner=null,homeAnchors=new Map(),lastHash=location.hash||'#/home',viewerOrigin=null,viewerKeys=[],viewerObserver=null,viewerSource=null,viewerLoadObserver=null,viewerCardObserver=null;
let viewerGridIntent=null;
let reelDispose=null;function leave(){resetWellbeingClock();disposeStudio();reelDispose?.();reelDispose=null;viewerLeaving=false;const next=location.hash||'#/home';if(next!==lastHash){if(next.startsWith('#/p/')&&!lastHash.startsWith('#/p/')){viewerOrigin=lastHash;const intent=viewerGridIntent;viewerGridIntent=null;viewerKeys=intent?.target===next&&intent.origin===lastHash&&intent.generation===accountGeneration?intent.keys:feed?.root?.isConnected?Array.from(new Set(A('.mp-slot:not([hidden]),.mp-tile[href]',feed.root).map(x=>x.dataset.pk||x.getAttribute('href')?.split('/')[2]).filter(valid))):[];viewerSource=intent?.target===next&&intent.origin===lastHash&&intent.generation===accountGeneration?intent.source:feed?.grid&&feed.root?.isConnected?{action:feed.action,params:{...feed.params},cursor:feed.cursor,account:me?.id}:null}else if(!next.startsWith('#/p/')){viewerGridIntent=null;viewerOrigin=null;viewerKeys=[];viewerSource=null}lastHash=next}viewerObserver?.disconnect();viewerObserver=null;viewerLoadObserver?.disconnect();viewerLoadObserver=null;viewerCardObserver?.disconnect();viewerCardObserver=null;rememberHomeAnchor();epoch++;stop();if(dialog)dialog.dispatchEvent(new Event('mp-close'));home=null;d.body.removeAttribute('data-post-route');clearTimeout(viewTimer);viewTimer=0;views.clear()}
function rememberHomeAnchor(){if(feed?.restoring||!home?.isConnected||!['p_feed','p_for_you','p_close_feed'].includes(feed?.action))return;const list=Q('#list');if(!list)return;const edge=list.getBoundingClientRect().top,first=A('.mp-slot',home).find(x=>!x.hidden&&x.getBoundingClientRect().bottom>edge);if(first){if(homeOwner!==me?.id)homeAnchors.clear();homeOwner=me?.id;homeAnchor={pk:first.dataset.pk,offset:first.getBoundingClientRect().top-edge,...(feed.snapshot?.()||{})};homeAnchors.set(feed.action,homeAnchor)}}
let recordedViews=new Set();
function feedAutoplayMode(){try{const value=localStorage.getItem('mp-autoplay:'+me?.id);return ['wifi','always','never'].includes(value)?value:'wifi'}catch{return 'wifi'}}
function feedAutoplay(){const mode=feedAutoplayMode();return mode==='always'||mode==='wifi'&&!constrainedNetwork()}
function feedSettings(){sheet('Feed playback',m=>{const root=node('div','mp-pad'),modes=['wifi','always','never'],choice=select(root,'Autoplay muted feed videos',['Normal connection only','Any connection','Never'],modes.indexOf(feedAutoplayMode()));root.append(node('p','mp-muted','This setting applies to feed videos on this device. Reels and videos you manually play are separate.'));root.append(btn('Save playback preference',()=>{try{localStorage.setItem('mp-autoplay:'+me.id,modes[+choice.value]);pause();close();toast('Playback preference saved')}catch(e){error(e)}},'mp-primary'));m.append(root)})}
function constrainedNetwork(){const c=navigator.connection;return !!c&&(c.saveData||['slow-2g','2g','3g'].includes(c.effectiveType)||(c.downlink>0&&c.downlink<1.5)||c.rtt>300)}
function record(pk){if(!valid(pk)||recordedViews.has(pk))return;views.add(pk);if(!viewTimer)viewTimer=setTimeout(flush,1400)}
function flush(){clearTimeout(viewTimer);viewTimer=0;const keys=[...views].slice(0,20);keys.forEach(k=>views.delete(k));if(!keys.length||!me?.id)return;const id=me.id,g=accountGeneration;
 fetch('api.php?a=p_view',{method:'POST',credentials:'same-origin',cache:'no-store',headers:{'X-Req':'1','X-Posts-Account':String(id),'X-Mayuric-Account':String(id),'Content-Type':'application/json'},body:JSON.stringify({keys}),keepalive:true}).then(r=>{if(r.ok&&id===me?.id&&g===accountGeneration){for(const k of keys)recordedViews.add(k);while(recordedViews.size>1000)recordedViews.delete(recordedViews.values().next().value)}}).catch(e=>console.debug(e));if(views.size)viewTimer=setTimeout(flush,1500)
}
d.addEventListener('visibilitychange',()=>{if(d.hidden){pause();flush();clearTimeout(timer)}else if(home?.isConnected)pollNew()});
function mentionAt(value,caret){const match=String(value).slice(0,caret).match(/(?<![\p{L}\p{M}\p{N}_.@])@([A-Za-z0-9_.]{1,20})$/u);return match&&{name:match[1],start:caret-match[0].length,end:caret}}
function linkify(root,t){const value=String(t||'');let end=0;for(const m of value.matchAll(/(?<![\p{L}\p{M}\p{N}_.@])@[A-Za-z0-9_.]{1,20}(?![A-Za-z0-9_.])|#[\p{L}\p{M}\p{N}_]{1,60}(?![\p{L}\p{M}\p{N}_])/gu)){if(m.index>end)root.append(d.createTextNode(value.slice(end,m.index)));const s=m[0],a=node('a','mp-link',s);a.href=(s[0]==='#'?'#/tag/':'#/u/')+encodeURIComponent(s[0]==='@'?s.slice(1).toLowerCase():s.slice(1));root.append(a);end=m.index+s.length}if(end<value.length)root.append(d.createTextNode(value.slice(end)))}
function paintCollaborators(line,users){const names=[...new Set((Array.isArray(users)?users:[]).filter(u=>typeof u==='string'&&/^[A-Za-z0-9_.]{1,20}$/.test(u)))].slice(0,3);line.replaceChildren();line.hidden=!names.length;if(!names.length)return;line.append(d.createTextNode('With '));names.forEach((u,i)=>{if(i)line.append(d.createTextNode(' · '));const link=node('a','mp-link','@'+u);link.href='#/u/'+encodeURIComponent(u);line.append(link)})}
function reelCaptionPreview(value){const t=String(value||''),lines=t.split('\n'),chars=Array.from(lines.slice(0,2).join('\n'));if(lines.length<=2&&chars.length<=120)return {text:t,shortened:false};let short=chars.slice(0,120).join('');if(chars.length>120&&/\S/u.test(chars[120]||'')&&/\S/u.test(short.slice(-1))){const boundary=short.search(/\s\S*$/u);if(boundary>0)short=short.slice(0,boundary)}return {text:short.trimEnd()+'…',shortened:true}}
function author(p){const a=node('a','mp-author'),v=node('span','mp-av');a.href='#/u/'+encodeURIComponent(p.username);v.innerHTML=av({name:p.name,username:p.username,avatar:p.avatar});if(tray.some(t=>t.username===p.username)){v.classList.add('mp-ring');v.onclick=e=>{e.preventDefault();openStory(p.username,v)}}a.append(v,node('strong','',p.username));return a}
const feedGlyphs={heart:'<path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8l1.1 1.1L12 21l7.8-7.5a5.5 5.5 0 0 0 1-8.9Z"/>',comment:'<path d="M21 11.5a8.5 8.5 0 0 1-8.5 8.5 9 9 0 0 1-4-.9L3 21l1.9-5.5A8.5 8.5 0 1 1 21 11.5Z"/>',share:'<path d="m22 2-7 20-4-9-9-4 20-7ZM22 2 11 13"/>',save:'<path d="M6 3h12a1 1 0 0 1 1 1v17l-7-5-7 5V4a1 1 0 0 1 1-1Z"/>',dots:'<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>',react:'<circle cx="12" cy="12" r="9"/><path d="M8 14s1 3 4 3 4-3 4-3M9 9h.01M15 9h.01"/>'};
function feedIcon(b,name,count=null,filled=false){b.replaceChildren();const g=node('span','mp-feed-glyph');g.innerHTML=ic(feedGlyphs[name]);g.setAttribute('aria-hidden','true');if(filled)g.classList.add('mp-filled');b.append(g);if(count!==null&&Number(count)>0)b.append(node('span','mp-action-count',compactCount(count)))}
function compactCount(n){n=Math.max(0,Number(n)||0);return n<1000?String(n):new Intl.NumberFormat('en',{notation:'compact',maximumFractionDigits:1}).format(n)}
// Shared optimistic transition for Posts and Reels, including reaction changes.
function reactionTransition(p,emoji){
 const old=Number(p.reaction)||0;return {reaction:emoji,like_c:p.like_c===null?null:Math.max(0,(Number(p.like_c)||0)+(emoji&&!old?1:!emoji&&old?-1:0))};
}
function paintReaction(button,p){feedIcon(button,'heart',p.like_c,!!p.reaction);if(Number(p.reaction)>1){const glyph=Q('.mp-feed-glyph',button);glyph.textContent=emojis[p.reaction];glyph.classList.add('mp-emoji-glyph')}}
function reactionSheet(select,playback=null){
 return sheet('React',m=>{const row=node('div','mp-actions mp-reaction-picker');emojis.slice(1).forEach((symbol,index)=>{const b=btn(symbol,()=>{close();select(index+1)});b.setAttribute('aria-label',['Heart','Laugh','Surprised','Sad','Fire','Thumbs up'][index]);row.append(b)});m.append(row)},playback);
}
// A hold must not also trigger the normal click; cancel for scroll/move, pointer loss or disposal.
function bindReactionHold(button,open){
 let timer=0,start=null,suppressUntil=0;
 const cancel=()=>{clearTimeout(timer);timer=0;start=null};
 button.addEventListener('pointerdown',e=>{cancel();if(button.disabled||e.isPrimary===false||e.button!==0)return;suppressUntil=0;start={id:e.pointerId,x:e.clientX,y:e.clientY};timer=setTimeout(()=>{if(!start||!button.isConnected||button.disabled){cancel();return}suppressUntil=performance.now()+900;cancel();open()},450)});
 button.addEventListener('pointermove',e=>{if(start&&e.pointerId===start.id&&Math.hypot(e.clientX-start.x,e.clientY-start.y)>10)cancel()});
 for(const name of ['pointerup','pointercancel','pointerleave','lostpointercapture'])button.addEventListener(name,cancel);
 button.addEventListener('click',e=>{if(e.detail!==0&&performance.now()<suppressUntil){e.preventDefault();e.stopImmediatePropagation();suppressUntil=0}},true);
 button.addEventListener('contextmenu',e=>{e.preventDefault();cancel();if(button.disabled||performance.now()<suppressUntil)return;suppressUntil=performance.now()+900;open()});
}

function likerSheet(p){sheet('Reactions',m=>{const list=node('div','mp-liker-list'),state=node('p','mp-state','Loading…'),more=btn('More',()=>load());more.hidden=true;m.append(list,state,more);let before=0,busy=false;async function load(){if(busy)return;busy=true;more.disabled=true;try{const r=await get('p_likers',{pk:p.pk,...(before?{before}:{})});if(!m.isConnected)return;for(const u of r.items){const a=node('a','mp-liker-person');a.href='#/u/'+encodeURIComponent(u.username);const face=node('span','mp-liker-face');face.innerHTML=av(u);a.append(face,node('strong','',u.username),node('span','mp-muted',emojis[u.emoji]||''));list.append(a)}before=r.before;more.hidden=!before;state.textContent=list.children.length?'':'No visible reactions';state.hidden=!!list.children.length}catch(e){state.hidden=false;state.textContent='Reactions unavailable';more.hidden=false;more.textContent='Retry'}finally{busy=false;more.disabled=false}}load()})}

function ensureVideoPoster(v){if(v.dataset.lazyPoster){v.poster=v.dataset.lazyPoster;delete v.dataset.lazyPoster}}
function releaseFeedMedia(c){clearTimeout(c._mpRefreshTimer);for(const v of A('video',c)){v.pause();if(active===v)active=null;v.removeAttribute('src');v.removeAttribute('poster');v.load()}for(const im of A('img',c))im.removeAttribute('src');}
function observe(c){if(!feed?.vo)return;feed.vo.observe(c);A('video',c).forEach(v=>feed.vo.observe(v))}
function unobserve(c){if(!feed?.vo)return;feed.vo.unobserve(c);A('video',c).forEach(v=>{feed.vo.unobserve(v);v.pause();if(active===v)active=null})}
function slideMotion(){return matchMedia('(prefers-reduced-motion:reduce)').matches?'auto':'smooth'}
function mediaIndex(left,width,count){return Math.max(0,Math.min(Math.max(0,count-1),Math.round(left/Math.max(1,width))))}
function isMediaTap(start,end){return !!start&&start.id===end.pointerId&&end.isPrimary!==false&&Math.hypot(start.x-end.clientX,start.y-end.clientY)<=12&&end.timeStamp-start.t<=350}
function mediaPlaceholder(el,p,s){
 const value=s?.lqip;if(Number(p.sensitive)||typeof value!=='string'||value.length>600||!/^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/.test(value))return;
 el.style.backgroundImage='url("'+value+'")';el.style.backgroundSize='cover';el.style.backgroundPosition='center';
}
function mediaView(p){
 const w=node('div','mp-media'),r=node('div','mp-carousel'),sensitive=Number(p.sensitive)===1;let index=0;
 r.tabIndex=0;r.setAttribute('role','region');r.setAttribute('aria-roledescription','carousel');r.setAttribute('aria-label','Post media');
 const defer=(el,attr,url)=>{if(sensitive)el.dataset[attr]=url;else el.setAttribute(attr,url)};
 p.media.forEach((s,i)=>{
  const slide=node('div','mp-slide');mediaPlaceholder(slide,p,s);slide.style.aspectRatio=String(Math.max(.6,Math.min(1.9,Number(s.w)/Math.max(1,Number(s.h))||1)));
  slide.setAttribute('role','group');slide.setAttribute('aria-roledescription','slide');slide.setAttribute('aria-label','Media '+(i+1)+' of '+p.media.length);
  if(+s.kind===1){const v=node('video');defer(v,'src',media(p,s));if(sensitive)defer(v,'poster',media(p,s,'full'));else v.dataset.lazyPoster=media(p,s,'full');v.muted=true;v.playsInline=true;v.controls=true;v.preload='none';v.setAttribute('aria-label',s.alt||'Post video');v.onplay=()=>{if(active&&active!==v)active.pause();active=v;delete v.dataset.userPaused};v.addEventListener('pointerdown',()=>{if(!v.paused)v.dataset.userPaused='1'});slide.append(v)}
  else{const im=node('img');defer(im,'src',media(p,s));im.alt=s.alt||'Post image';im.loading='lazy';im.decoding='async';im.draggable=false;im.addEventListener('load',()=>{slide.style.backgroundImage=''}, {once:true});slide.append(im)}
  if(!sensitive&&+s.kind!==1&&s.tags?.length){const toggle=btn('Tags',()=>{const showing=toggle.getAttribute('aria-pressed')==='true';toggle.setAttribute('aria-pressed',String(!showing));pins.hidden=showing;if(!showing)fitPins()},'mp-photo-tag-toggle'),pins=node('div','mp-photo-pins');pins.hidden=true;const image=Q('img',slide);function fitPins(){if(!image?.naturalWidth||!image.naturalHeight)return;const rect=image.getBoundingClientRect(),box=slide.getBoundingClientRect(),scale=Math.min(rect.width/image.naturalWidth,rect.height/image.naturalHeight),w=image.naturalWidth*scale,ht=image.naturalHeight*scale;pins.style.inset='auto';pins.style.left=(rect.left-box.left+(rect.width-w)/2)+'px';pins.style.top=(rect.top-box.top+(rect.height-ht)/2)+'px';pins.style.width=w+'px';pins.style.height=ht+'px'}image?.addEventListener('load',fitPins,{once:true});toggle.setAttribute('aria-pressed','false');toggle.setAttribute('aria-label','Show photo tags');for(const name of s.tags){const p=s.tag_points?.[name]||{x:5000,y:5000},pin=node('a','mp-tag-position','@'+name);pin.href='#/u/'+encodeURIComponent(name);pin.dataset.tag=name;pin.style.left=Math.max(0,Math.min(100,p.x/100))+'%';pin.style.top=Math.max(0,Math.min(100,p.y/100))+'%';pins.append(pin)}slide.append(toggle,pins)}r.append(slide)
 });w.append(r);
 const notes=node('div','mp-media-notes'),hasNotes=!sensitive&&p.media.some(s=>s.media_caption||s.tags?.length);function paintNotes(i){if(!hasNotes)return;notes.replaceChildren();const s=p.media[i];if(!s||sensitive)return;notes.hidden=!s.media_caption&&!s.tags?.length;if(s.media_caption)notes.append(node('p','mp-media-caption',s.media_caption));for(const name of s.tags||[]){if(!/^[a-z0-9_.]{3,20}$/.test(name))continue;const link=node('a','mp-media-tag','@'+name);link.href='#/u/'+encodeURIComponent(name);notes.append(link);if(p.mine||name===me?.username){const remove=btn('×',async()=>{try{await write('p_media_tag_remove',{pk:p.pk,pos:Number(s.pos),username:name});s.tags=s.tags.filter(t=>t!==name);for(const pin of A('.mp-photo-pins [data-tag]',r.children[i]))if(pin.dataset.tag===name)pin.remove();paintNotes(i)}catch(e){error(e)}},'mp-media-untag');remove.setAttribute('aria-label','Remove tag '+name);notes.append(remove)}}}if(hasNotes){w.append(notes);paintNotes(0)}
 let controls=null;
 const go=(i,behavior=slideMotion())=>{index=Math.max(0,Math.min(Math.max(0,p.media.length-1),i));r.scrollTo({left:r.clientWidth*index,behavior})};
 w._mpMediaIndex=()=>mediaIndex(r.scrollLeft,r.clientWidth,p.media.length);
 w._mpMediaGo=go;
 if(p.media.length>1){
  controls=node('div','mp-carousel-controls');const prev=btn('‹',()=>go(w._mpMediaIndex()-1),'mp-carousel-arrow'),next=btn('›',()=>go(w._mpMediaIndex()+1),'mp-carousel-arrow'),count=node('span','mp-slide-count','1 / '+p.media.length),dots=node('div','mp-slide-dots');
  prev.setAttribute('aria-label','Previous media');next.setAttribute('aria-label','Next media');count.setAttribute('aria-live','polite');
  const buttons=p.media.map((_,i)=>{const b=btn('',()=>go(i),'mp-slide-dot');b.setAttribute('aria-label','Go to media '+(i+1));dots.append(b);return b});
  controls.append(prev,dots,count,next);w.append(controls);
  const update=()=>{const currentIndex=w._mpMediaIndex();if(hasNotes&&Number(notes.dataset.pos)!==currentIndex){notes.dataset.pos=String(currentIndex);paintNotes(currentIndex)}index=currentIndex;const label=(index+1)+' / '+p.media.length;if(count.textContent!==label)count.textContent=label;prev.disabled=index===0;next.disabled=index===p.media.length-1;buttons.forEach((b,k)=>b.setAttribute('aria-current',String(k===index)))};
  update();r.addEventListener('scroll',update,{passive:true});r.onkeydown=e=>{if(e.target!==r)return;if(['ArrowLeft','ArrowRight','Home','End'].includes(e.key)){e.preventDefault();go(e.key==='Home'?0:e.key==='End'?p.media.length-1:w._mpMediaIndex()+(e.key==='ArrowRight'?1:-1))}};
 }
 if(sensitive){w.classList.add('mp-sensitive');r.inert=true;r.setAttribute('aria-hidden','true');r.tabIndex=-1;if(controls)controls.hidden=true;
  const b=btn('Sensitive content · Show',()=>{w.classList.remove('mp-sensitive');r.inert=false;r.removeAttribute('aria-hidden');r.tabIndex=0;if(controls)controls.hidden=false;
   for(const el of A('[data-src],[data-poster]',r)){for(const attr of ['src','poster'])if(el.dataset[attr]){el.setAttribute(attr,el.dataset[attr]);delete el.dataset[attr]}}
   b.remove();r.focus({preventScroll:true})
  },'mp-reveal');w.append(b)
 }return w
}

let queueBusy=false;
function queueKey(action,data){
 if(!valid(data?.pk))return null;
 const attempt=typeof data.client_key==='string'&&/^[a-f0-9]{32}$/.test(data.client_key);
 if(action==='p_react'&&Number.isInteger(data.emoji)&&data.emoji>=0&&data.emoji<=6)return action+':'+data.pk;
 if(action==='p_save'&&typeof data.on==='boolean')return action+':'+data.pk;
 if(action==='p_poll_vote'&&Number.isInteger(data.pos)&&data.pos>=0&&data.pos<=3)return action+':'+data.pk;
 if(['p_cmt_like','p_cmt_pin'].includes(action)&&Number.isSafeInteger(Number(data.comment))&&Number(data.comment)>0&&typeof data.on==='boolean')return action+':'+data.pk+':'+data.comment;
 if(action==='p_cmt_add'&&attempt&&typeof data.body==='string'&&data.body.trim()&&data.body.length<=2000&&Number.isSafeInteger(Number(data.parent))&&Number(data.parent)>=0)return action+':'+data.client_key;
 if(action==='p_cmt_edit'&&Number.isSafeInteger(Number(data.comment))&&Number(data.comment)>0&&typeof data.body==='string'&&data.body.trim()&&data.body.length<=2000&&typeof data.expected_body==='string'&&data.expected_body.length<=2000&&Number.isSafeInteger(data.expected_edited_at)&&data.expected_edited_at>=0)return action+':'+data.pk+':'+data.comment;
 if(action==='p_cmt_del'&&Number.isSafeInteger(Number(data.comment))&&Number(data.comment)>0)return action+':'+data.pk+':'+data.comment;
 if(action==='p_col_item'&&valid(data.collection)&&typeof data.on==='boolean')return action+':'+data.pk+':'+data.collection;
 if(['p_share','p_story'].includes(action)&&attempt)return action+':'+data.client_key;
 return null
}
function readQueue(id){if(!id||id!==me?.id)return [];try{const a=JSON.parse(localStorage.getItem('mpqueue:'+id)||'[]');return Array.isArray(a)?a.filter(x=>x&&typeof x.stamp==='string'&&queueKey(x.action,x.data)).slice(0,80):[]}catch(e){console.warn(e);return []}}
function hasQueue(id){return readQueue(id).some(x=>!x.failed)}
function saveQueue(id,q){try{localStorage.setItem('mpqueue:'+id,JSON.stringify(q));return true}catch(e){console.warn(e);return false}}
function enqueue(action,data,id=me?.id){const identity=queueKey(action,data);if(!id||id!==me?.id||!identity)return false;const q=readQueue(id).filter(x=>queueKey(x.action,x.data)!==identity);if(q.length>=80){toast('Offline queue full. Reconnect before adding more actions.');return false}q.push({action,data,stamp:key()});return saveQueue(id,q)}
// One account ordering lock for direct writes, durable enqueue, replay and discard.
async function fallbackQueueLease(id,token,release=false){
 const db=await dbDraft();return new Promise((ok,no)=>{const t=db.transaction('drafts','readwrite'),s=t.objectStore('drafts'),k='action-lock:'+id,r=s.get(k);let granted=false;
 r.onsuccess=()=>{const old=r.result,now=Date.now();if(release){if(old?.token===token)s.delete(k);granted=true}else if(!old||Number(old.until)<=now){s.put({token,until:now+90000},k);granted=true}};
 t.oncomplete=()=>ok(granted);t.onerror=t.onabort=()=>no(t.error||Error('Post action lock unavailable'))});
}
async function queueLock(id,kind,fn){
 if(navigator.locks?.request)return navigator.locks.request('mayuric-post-order:'+id,fn);
 const token=key(),until=Date.now()+35000;
 while(!await fallbackQueueLease(id,token)){if(Date.now()>=until)throw Error('Another tab is syncing. Retry shortly.');await new Promise(ok=>setTimeout(ok,200))}
 try{return await fn()}finally{await fallbackQueueLease(id,token,true).catch(e=>console.warn('Post action lock release',e))}
}
async function mutateQueue(id,fn){const g=accountGeneration;if(!id||id!==me?.id)return false;try{return await queueLock(id,'mutate',()=>id===me?.id&&g===accountGeneration?fn():false)}catch(e){console.warn('Post queue lock unavailable',e);return false}}
function enqueueLocked(action,data,id=me?.id){return mutateQueue(id,()=>enqueue(action,data,id))}
function offlineError(e){return !navigator.onLine||/No connection|network error/i.test(e?.message||'')}
function publishInteraction(id,pk){if(id!==me?.id||!valid(pk))return;try{localStorage.setItem('mpaction-event:'+id,JSON.stringify({pk,nonce:key()}))}catch(e){console.debug(e)}}
function notifyInteraction(pk){if(!valid(pk))return;window.dispatchEvent(new CustomEvent('mp-queue-sync',{detail:pk}));for(const cardEl of A('.mp-card[data-pk="'+pk+'"],.mp-reel[data-pk="'+pk+'"]')){if(cardEl._mpInteractionSync){cardEl._mpInteractionSync();continue}if(!cardEl._mpPost)continue;if(navigator.onLine)refresh(cardEl._mpPost,cardEl).catch(()=>{});else cardEl._mpOfflinePaint?.()}}
function queueChangedKeys(oldValue,newValue){const keys=new Set();for(const value of [oldValue,newValue]){try{const rows=JSON.parse(value||'[]');if(Array.isArray(rows))for(const x of rows.slice(0,80))if(valid(x?.data?.pk))keys.add(x.data.pk)}catch{}}return keys}
// Desired state and stable attempt keys can be replayed after a lost response.
async function writeOrQueue(action,data){
 const id=me?.id,g=accountGeneration;if(!id||!queueKey(action,data))throw Error('Invalid offline action');
 const same=()=>id===me?.id&&g===accountGeneration;
 const result=await queueLock(id,'write',async()=>{
  if(!same())throw Error('Account changed');
  try{if(!navigator.onLine||hasQueue(id))throw Error('No connection');const result=await write(action,data);if(!same())throw Error('Account changed');publishInteraction(id,data.pk);return {queued:false,result}}
  catch(e){if(same()&&offlineError(e)&&enqueue(action,data,id))return {queued:true};throw e}
 });
 if(result.queued){publishInteraction(id,data.pk);notifyInteraction(data.pk);syncQueue()}return result;
}
async function syncQueue(){
 if(queueBusy||!me||!navigator.onLine||!cfg?.enabled)return;const id=me.id,g=accountGeneration,same=()=>me?.id===id&&g===accountGeneration;queueBusy=true;
 try{for(const item of readQueue(id)){
  if(item.failed||!same()||!navigator.onLine)continue;
  const outcome=await queueLock(id,'replay',async()=>{
   if(!same()||!navigator.onLine)return 'stop';
   if(!readQueue(id).some(x=>x.stamp===item.stamp&&!x.failed))return 'skip';
   let rejected=false;try{await write(item.action,item.data)}catch(e){if(!same()||offlineError(e)||e.status===429||e.status===503||e.status>=500||(e.status===409&&/Account changed/i.test(e.message)))return 'stop';console.warn('Queued post action rejected',e);rejected=true}
   if(!same())return 'stop';
   const current=readQueue(id),keep=rejected&&['p_cmt_add','p_cmt_edit','p_cmt_del','p_cmt_like','p_cmt_pin'].includes(item.action);
   const next=keep?current.map(x=>x.stamp===item.stamp?{...x,failed:true}:x):current.filter(x=>x.stamp!==item.stamp);
   if(!saveQueue(id,next))return 'stop';publishInteraction(id,item.data.pk);return rejected?'rejected':'sent';
  });
  if(outcome==='stop')break;if(outcome==='skip')continue;if(outcome==='rejected')toast(['p_cmt_add','p_cmt_edit','p_cmt_del','p_cmt_like','p_cmt_pin'].includes(item.action)?'Comment could not sync. Open comments to review or discard.':'An offline action could not be applied');notifyInteraction(item.data.pk);
 }}catch(e){console.warn('Post queue replay unavailable',e)}finally{queueBusy=false}
}
window.addEventListener('online',()=>syncQueue());
window.addEventListener('storage',e=>{const id=me?.id;if(!id||!cfg?.enabled)return;if(e.key==='mpqueue:'+id){for(const pk of queueChangedKeys(e.oldValue,e.newValue))notifyInteraction(pk);syncQueue()}else if(e.key==='mpaction-event:'+id&&e.newValue){try{const v=JSON.parse(e.newValue);if(valid(v.pk)&&typeof v.nonce==='string'&&/^[a-f0-9]{32}$/.test(v.nonce))notifyInteraction(v.pk)}catch{}}});

function interactionState(p){return {reaction:p.reaction,like_c:p.like_c,saved:p.saved,vote:p.vote,poll:(p.poll||[]).map(o=>({...o}))}}
function queuedInteractionState(base,pk,items){const p=interactionState(base);for(const x of items){if(x.failed||x.data.pk!==pk)continue;if(x.action==='p_save')p.saved=x.data.on;if(x.action==='p_col_item'&&x.data.on)p.saved=true;if(x.action==='p_poll_vote'&&p.vote===null){p.vote=x.data.pos;const option=p.poll.find(o=>+o.pos===p.vote);if(option)option.votes=Number(option.votes)+1}if(x.action==='p_react'){const old=p.reaction,n=x.data.emoji;if(p.like_c!==null)p.like_c=Math.max(0,Number(p.like_c)+(n&&!old?1:!n&&old?-1:0));p.reaction=n}}return p}
function card(source,split=false){const p={...source,poll:(source.poll||[]).map(o=>({...o}))};let interactionBase=interactionState(source);Object.assign(p,queuedInteractionState(interactionBase,p.pk,readQueue(me?.id)));const c=node('article','mp-card mp-feed-card');c._mpPost=p;c._mpSource=source;c.dataset.pk=p.pk;c.tabIndex=-1;const h=node('header','mp-head');const options=btn('',()=>menu(p,c),'mp-icon mp-post-options');options.setAttribute('aria-label','Post options');feedIcon(options,'dots');const a=author(p),identity=node('div','mp-post-identity'),avatar=Q('.mp-av',a),name=Q('strong',a);identity.append(name);const meta=[p.place,p.vibe,Number(p.audience)!==0?audiences[p.audience]:''].filter(Boolean).join(' · ');if(meta)identity.append(node('small','mp-post-meta',meta));a.append(identity);h.classList.add('mp-post-header');h.append(a,options);c.append(h);if(p.collabs?.length){const line=node('div','mp-collab-line');paintCollaborators(line,p.collabs);if(!line.hidden)c.append(line)}if(p.collab_state===0){const row=node('div','mp-actions');row.append(node('small','mp-muted','You have a collaboration invitation'),btn('Accept',async()=>{try{await write('p_collab_accept',{pk:p.pk});await refresh(p,c);toast('Collaboration accepted')}catch(e){error(e)}}),btn('Decline',async()=>{try{await write('p_collab_leave',{pk:p.pk});await refresh(p,c)}catch(e){error(e)}}));c.append(row)}if(p.why)c.append(node('small','mp-why',p.why==='interest'?'Suggested · Related to topics you reacted to':'Suggested · Recent public post'));if(p.quote){const q=node('a','mp-quote-ref','↗ Quoting @'+p.quote.username+' · View original');q.href='#/p/'+p.quote.pk;c.append(q)}if(p.music){const b=btn('♫ '+p.music.title,e=>{e.preventDefault();e.stopPropagation();playPostAudio(p.music,b)},'mp-music-btn mp-header-music');b.setAttribute('aria-pressed','false');identity.after(b);a.classList.add('mp-author-music');b.remove();const musicRow=node('div','mp-post-music-wrap');musicRow.append(b);h.append(musicRow)}
 if(p.expires&&Number(p.expires)>Date.now()/1000)c.append(node('small','mp-expiry','◷ Auto-archives '+new Date(Number(p.expires)*1000).toLocaleString()));const v=mediaView(p),text=node('div',p.media.length?'mp-caption':'mp-text');if(p.media.length&&p.caption){const nameLink=node('a','mp-caption-author',p.username);nameLink.href='#/u/'+encodeURIComponent(p.username);text.append(nameLink,d.createTextNode(' '));}const captionBody=node('span','mp-caption-body');linkify(captionBody,p.caption);text.append(captionBody);if(p.media.length)c.append(v);else if(Number(p.sensitive)){const reveal=btn('Sensitive post · Show',()=>reveal.replaceWith(text));c.append(reveal)}else c.append(text);
 const bar=node('div','mp-actions mp-card-actions'),like=btn('',()=>react(p.reaction?0:1),'mp-icon mp-like-action'),save=btn('',bookmark,'mp-icon mp-save'),count=btn('',()=>likerSheet(p),'mp-count mp-liked-by');like.setAttribute('aria-label','Like');save.setAttribute('aria-label','Save');count.setAttribute('aria-label','View reactions');
 let repaintPoll=()=>{},voting=false;const rememberInteractionBase=(fields)=>{for(const field of fields){interactionBase[field]=p[field];source[field]=p[field]}};
 c._mpBusy=()=>like.disabled||save.disabled||voting;c._mpOfflinePaint=()=>{if(c._mpBusy())return;Object.assign(p,queuedInteractionState(interactionBase,p.pk,readQueue(me?.id)));paint();repaintPoll()};
 let interactionTicket=0;
 c._mpInteractionSync=()=>{const ticket=++interactionTicket,id=me?.id,g=accountGeneration;const current=()=>c.isConnected&&ticket===interactionTicket&&id===me?.id&&g===accountGeneration;
 const update=async()=>{if(!current())return;if(c._mpBusy()){setTimeout(update,300);return}if(!navigator.onLine){c._mpOfflinePaint();return}
 try{const fresh=await get('p_get',{pk:p.pk});if(!current())return;if(c._mpBusy()){setTimeout(update,300);return}
 if(fresh.edited_at!==p.edited_at||Number(fresh.audience)!==Number(p.audience)||Number(fresh.sensitive)!==Number(p.sensitive)||fresh.caption!==p.caption||fresh.pinned_at!==p.pinned_at){refresh(p,c).catch(()=>{});return}
 interactionBase=interactionState(fresh);Object.assign(source,interactionBase);Object.assign(p,queuedInteractionState(interactionBase,p.pk,readQueue(id)));p.cmt_c=fresh.cmt_c;p.liker_profile=fresh.liker_profile;p.followed_liker=fresh.followed_liker;paint();repaintPoll();feedIcon(comment,'comment',p.cmt_c);
 }catch(e){if(current()&&e.status===404)refresh(p,c).catch(()=>{})}};update()};
 const paint=()=>{paintReaction(like,p);feedIcon(save,'save',null,!!p.saved);count.replaceChildren();const n=Number(p.like_c)||0,profile=p.liker_profile,username=profile?.username||p.followed_liker;count.hidden=p.like_c===null||n===0;count.disabled=Number(p.audience)!==0||Number(p.sensitive)!==0||Number(p.hide_likes)!==0;if(!count.hidden){if(username){if(profile){const face=node('span','mp-liked-avatar');face.innerHTML=av(profile);count.append(face)}const line=node('span','mp-liked-copy');line.append(d.createTextNode('Liked by '),node('strong','',username));if(n>1)line.append(d.createTextNode(' and '),node('strong','',String(n-1)+' '+(n===2?'other':'others')));count.append(line)}else count.append(node('strong','',String(n)+(n===1?' reaction':' reactions')))}like.setAttribute('aria-pressed',String(!!p.reaction));save.setAttribute('aria-pressed',String(!!p.saved));save.setAttribute('aria-label',p.saved?'Unsave':'Save')};
 async function react(emoji){if(like.disabled)return;like.disabled=true;const old=p.reaction,n=p.like_c;Object.assign(p,reactionTransition(p,emoji));paint();try{navigator.vibrate?.(8);const r=await writeOrQueue('p_react',{pk:p.pk,emoji});if(r.queued)toast('Reaction queued');else{Object.assign(p,r.result);rememberInteractionBase(['reaction','like_c'])}paint()}catch(e){p.reaction=old;p.like_c=n;paint();error(e)}finally{like.disabled=false}}
 async function bookmark(){if(save.disabled)return;save.disabled=true;const old=p.saved;p.saved=!old;paint();try{const r=await writeOrQueue('p_save',{pk:p.pk,on:p.saved});if(r.queued)toast('Bookmark queued');else{p.saved=r.result.saved;rememberInteractionBase(['saved'])}paint()}catch(e){p.saved=old;paint();error(e)}finally{save.disabled=false}}
 let tap=null,down=null;
 v.addEventListener('pointerdown',e=>{if(e.isPrimary===false||e.button!==0||e.target.closest('video,button,a,input,textarea,select,audio')||v.classList.contains('mp-sensitive')){down=tap=null;return}down={id:e.pointerId,x:e.clientX,y:e.clientY,t:e.timeStamp}});
 v.addEventListener('pointercancel',()=>{down=tap=null});
 v.addEventListener('pointerup',e=>{const start=down;down=null;if(!isMediaTap(start,e)||e.target.closest('video,button,a,input,textarea,select,audio')||v.classList.contains('mp-sensitive')){tap=null;return}const n=e.timeStamp;
 if(tap&&n-tap.t<300&&Math.hypot(tap.x-e.clientX,tap.y-e.clientY)<30){if(!p.reaction)react(1);if(!matchMedia('(prefers-reduced-motion:reduce)').matches){const heart=node('span','mp-burst','♥');heart.setAttribute('aria-hidden','true');v.append(heart);setTimeout(()=>heart.remove(),650)}tap=null}else tap={t:n,x:e.clientX,y:e.clientY}
 });
 const reaction=btn('',()=>reactionSheet(react),'mp-icon');reaction.setAttribute('aria-label','Choose reaction');feedIcon(reaction,'react');reaction.classList.add('mp-reaction-choice');bindReactionHold(like,()=>reaction.click());
 const comment=btn('',()=>comments(p,c),'mp-icon');comment.setAttribute('aria-label','Comments');feedIcon(comment,'comment',p.cmt_c);const share=btn('',()=>sharePost(p),'mp-icon');share.setAttribute('aria-label','Share');feedIcon(share,'share');
 bar.append(like,comment,share,reaction,save);if(p.poll.length){const poll=node('div','mp-poll');
 const paintPoll=()=>{poll.replaceChildren();const total=p.poll.reduce((n,o)=>n+Number(o.votes),0);for(const o of p.poll){const b=btn(o.label+(p.vote!==null?' · '+(total?Math.round(o.votes/total*100):0)+'%':''),async()=>{
 if(voting||p.vote!==null)return;voting=true;const old=p.vote,oldCount=o.votes;p.vote=+o.pos;o.votes=Number(o.votes)+1;paintPoll();
 try{const result=await writeOrQueue('p_poll_vote',{pk:p.pk,pos:+o.pos});if(result.queued)toast('Vote queued');else{p.vote=Number(result.result.vote);rememberInteractionBase(['vote','poll']);c._mpInteractionSync?.()}}
 catch(e){p.vote=old;o.votes=oldCount;paintPoll();error(e)}finally{voting=false;paintPoll()}
 });b.disabled=voting||p.vote!==null||+o.ends<=Date.now()/1000;b.setAttribute('aria-pressed',String(p.vote===+o.pos));poll.append(b)}};
 repaintPoll=paintPoll;paintPoll();c.append(poll)}
 c.append(bar,count);if(p.media.length&&p.caption){c.append(text);if(String(p.caption).length>120||String(p.caption).includes('\n')){text.classList.add('mp-caption-clamped');const more=btn('more',()=>{const open=text.classList.toggle('mp-caption-clamped');more.textContent=open?'more':'less';more.setAttribute('aria-expanded',String(!open))},'mp-caption-more');more.setAttribute('aria-expanded','false');c.append(more)}}const commentLink=btn(p.cmt_c?'View '+p.cmt_c+' '+(Number(p.cmt_c)===1?'comment':'comments'):'Add a comment',()=>comments(p,c),'mp-link mp-inline mp-view-comments');const timestamp=node('time','mp-time',ago2(p.publish_at)+(p.edited_at?' · edited':''));if(Number(p.publish_at)>0)timestamp.dateTime=new Date(Number(p.publish_at)*1000).toISOString();if(Number(p.cmt_c)>0)c.append(commentLink);if(!Number(p.sensitive)&&p.comment_preview&&typeof p.comment_preview.body==='string'){const cp=p.comment_preview,preview=btn('',()=>comments(p,c,cp.id),'mp-link mp-inline mp-comment-preview'),face=node('span','mp-comment-preview-face');face.innerHTML=av(cp);const line=node('span','mp-comment-preview-line');line.append(node('strong','',cp.username),d.createTextNode(' '+cp.body));preview.append(face,line);c.append(preview)}c.append(timestamp);paint();if(split&&p.media.length){const detail=node('div','mp-viewer-detail');for(const child of [...c.children])if(child!==v)detail.append(child);c.classList.add('mp-split-card');c.prepend(detail)}return c}
const refreshTickets=new WeakMap();
async function refresh(p,c){if(!c.isConnected)return;const id=me?.id,g=accountGeneration,ticket=(refreshTickets.get(c)||0)+1;refreshTickets.set(c,ticket);let r;try{r=await get('p_get',{pk:p.pk})}catch(e){if(e.status===404&&id===me?.id&&g===accountGeneration&&refreshTickets.get(c)===ticket&&c.isConnected){unobserve(c);viewerCardObserver?.unobserve(c);for(const v of A('video',c))viewerObserver?.unobserve(v);releaseFeedMedia(c);const slot=c.closest('.mp-slot');if(slot){slot.hidden=true;slot.replaceChildren()}else c.replaceWith(node('p','mp-state','This post is no longer available'))}throw e}if(id!==me?.id||g!==accountGeneration||refreshTickets.get(c)!==ticket||!c.isConnected)return;if(c._mpBusy?.()){clearTimeout(c._mpRefreshTimer);c._mpRefreshTimer=setTimeout(()=>{if(c.isConnected&&id===me?.id&&g===accountGeneration&&refreshTickets.get(c)===ticket)refresh(p,c).catch(()=>{})},300);return}Object.assign(p,r);const source=c._mpSource||p;Object.assign(source,r);if(c.isConnected){const viewer=c.closest('.mp-post-viewer'),oldMedia=Q('.mp-media',c),index=oldMedia?._mpMediaIndex?.()||0;const n=card(source,!!viewer&&!viewer.classList.contains('mp-continuous-viewer')&&matchMedia('(min-width:861px)').matches);unobserve(c);if(viewerObserver)A('video',c).forEach(v=>{viewerObserver.unobserve(v);v.pause();if(active===v)active=null});releaseFeedMedia(c);c.replaceWith(n);if(!Number(p.sensitive)&&index)Q('.mp-media',n)?._mpMediaGo?.(index,'auto');observe(n);if(viewerObserver)A('video',n).forEach(v=>viewerObserver.observe(v));viewerCardObserver?.unobserve(c);if(viewer?.classList.contains('mp-continuous-viewer'))viewerCardObserver?.observe(n)}}
function tile(p,profileReel=false){const a=node('a','mp-tile'+(profileReel?' mp-profile-reel-tile':''));a.href=profileReel?'#/reels/'+p.pk+(profileReel==='search'?'':'/profile'):'#/p/'+p.pk;if(p.media.length&&!Number(p.sensitive)){mediaPlaceholder(a,p,p.media[0]);const im=node('img');im.src=media(p,p.media[0],'thumb');im.alt=p.media[0].alt||'Post';im.loading='lazy';im.decoding='async';im.addEventListener('load',()=>{a.style.backgroundImage=''}, {once:true});a.append(im)}else a.append(node('span','',Number(p.sensitive)?'Sensitive post':p.caption.slice(0,120)));if(p.pinned_at||p.media.length>1||p.poll.length)a.append(node('small','mp-mark',p.pinned_at?'📌':p.poll.length?'▥':'▣'));if(profileReel){const views=Math.max(0,Number(p.reel_view_count)||0);a.append(node('small','mp-profile-reel-views','▶ '+views.toLocaleString()));a.setAttribute('aria-label','Play Reel · '+views+' views'+(p.pinned_at?' · Pinned':''))}return a}
function skeleton(grid=false){const box=node('div',grid?'mp-skeleton mp-skeleton-grid':'mp-skeleton');box.setAttribute('aria-hidden','true');for(let i=0;i<(grid?6:2);i++){const item=node('div','mp-skeleton-item');if(!grid)item.append(node('div','mp-skeleton-line'),node('div','mp-skeleton-media'),node('div','mp-skeleton-line mp-skeleton-short'));box.append(item)}return box}
// Appends are incremental. Hidden/revoked slots invalidate the cached order
// only on mutation, not on every scroll frame.
function feedSlotIndex(){
 const records=[],byKey=new Map();let visible=[],dirty=false;
 return {records,byKey,add(entry){records.push(entry);byKey.set(entry.p.pk,entry);if(!dirty&&!entry.slot.hidden)visible.push(entry)},invalidate(){dirty=true},visible(){if(dirty){visible=records.filter(x=>!x.slot.hidden);dirty=false}return visible}};
}
function visibleWindow(visible,lo,hi){
 if(!visible.length)return [0,0];
 let low=0,high=visible.length;
 while(low<high){const mid=(low+high)>>1;if(visible[mid].slot.getBoundingClientRect().bottom<lo)low=mid+1;else high=mid}
 const from=Math.max(0,Math.min(visible.length-1,low)-10);let left=low,right=visible.length;
 while(left<right){const mid=(left+right)>>1;if(visible[mid].slot.getBoundingClientRect().top<=hi)left=mid+1;else right=mid}
 return [from,Math.min(visible.length,Math.max(from+30,left))]
}
// Account-local in-memory keys/geometry only; every restored card is authorized again.
function homeSnapshotRecords(records){
 if(records.length>600)return {keys:[],heights:{}};
 const keys=[],heights={};for(const {slot,p} of records){if(slot.hidden)continue;keys.push(p.pk);heights[p.pk]=Math.max(40,Math.min(4000,Math.ceil(slot.getBoundingClientRect().height)||400))}
 return {keys,heights};
}
function restoredHomeAnchor(keys,anchor,available){
 if(available.has(anchor))return anchor;
 const at=keys.indexOf(anchor);if(at<0)return null;
 for(let i=at+1;i<keys.length;i++)if(available.has(keys[i]))return keys[i];
 for(let i=at-1;i>=0;i--)if(available.has(keys[i]))return keys[i];
 return null;
}
function mount(root,action='p_feed',params={},grid=false){stop();const stamp=epoch,items=node('div',grid?'mp-grid':'mp-items'),state=node('p','mp-state','Loading posts…'),more=btn('Load more',()=>{if(more.textContent==='Refresh'&&home?.contains(root))renderHome(action);else load()}),placeholder=skeleton(grid);state.setAttribute('role','status');more.hidden=true;root.append(items,placeholder,state,more);if(action==='p_reel_explore')items.classList.add('mp-explore-mosaic');const rootScroll=root.closest('dialog')||(Q('#list')?.contains(root)?Q('#list'):null);let cursor=null,busy=false,done=false,started=false;const seen=new Set();const f=feed={action,root,latest:0,grid,params:{...params},cursor:null};// A settings sheet can replace the global feed while the original profile grid remains mounted.
 if(grid){const owner=me?.id,generation=accountGeneration;items.addEventListener('click',e=>{const a=e.target.closest('.mp-tile[href]');if(!a||!items.contains(a)||e.defaultPrevented||e.button!==0||e.ctrlKey||e.metaKey||e.shiftKey||e.altKey||owner!==me?.id||generation!==accountGeneration)return;const target=a.getAttribute('href');if(!target?.startsWith('#/p/')||!valid(target.split('/')[2]))return;viewerGridIntent={target,origin:location.hash||'#/home',generation,keys:Array.from(new Set(A('.mp-tile[href]',items).map(x=>x.getAttribute('href')?.split('/')[2]).filter(valid))),source:{action,params:{...params},cursor:f.cursor,account:owner}}})}
 const slotIndex=feedSlotIndex(),records=slotIndex.records,mounted=new Set();let frame=0,restore=!grid&&home?.contains(root)&&homeOwner===me?.id?homeAnchors.get(action):null,restorePages=0;let restoreKeys=restore?.keys?.includes(restore.pk)?restore.keys.slice():[];f.restoring=!!restore;if(restoreKeys.length)items.hidden=true;f.snapshot=()=>({...homeSnapshotRecords(records),cursor:f.cursor,latest:f.latest,boundary:f.boundary,complete:done});
 const viewport=rootScroll||Q('#pane');let pull=null;const pullHint=node('div','mp-pull','');pullHint.hidden=true;if(['p_feed','p_for_you','p_close_feed'].includes(action)&&rootScroll?.id==='list'&&lm==='home'){root.prepend(pullHint);const start=e=>{if(viewport.scrollTop<=1&&e.touches.length===1&&!e.target.closest('button,input,textarea,select,video,audio,a,.mp-carousel,[contenteditable]'))pull={x:e.touches[0].clientX,y:e.touches[0].clientY,ready:false};else pull=null};const move=e=>{if(!pull)return;const t=e.touches[0],dy=t.clientY-pull.y,dx=t.clientX-pull.x;if(dy<0||Math.abs(dx)>45||viewport.scrollTop>2){pull=null;pullHint.hidden=true;return}pull.ready=dy>78;pullHint.hidden=dy<22;pullHint.textContent=pull.ready?'Release to refresh':'Pull to refresh'};const end=()=>{const ready=pull?.ready;pull=null;pullHint.hidden=true;if(ready&&feed===f)renderHome()};const cancel=()=>{pull=null;pullHint.hidden=true};viewport.addEventListener('touchstart',start,{passive:true});viewport.addEventListener('touchmove',move,{passive:true});viewport.addEventListener('touchend',end,{passive:true});viewport.addEventListener('touchcancel',cancel,{passive:true});f.pullCleanup=()=>{viewport.removeEventListener('touchstart',start);viewport.removeEventListener('touchmove',move);viewport.removeEventListener('touchend',end);viewport.removeEventListener('touchcancel',cancel)}}
 // Binary search over monotonic visible slots, then touch only the near range
 // and previously mounted cards. Hidden slots have no geometry and are excluded.
 function windowCards(){frame=0;if(grid||restore||feed!==f||!root.isConnected||(records.length<30&&mounted.size===records.length))return;
  const box=viewport.getBoundingClientRect(),visible=slotIndex.visible();
  if(!visible.length)return;
  const lo=box.top-1000,hi=box.bottom+1000;
  const [from,to]=visibleWindow(visible,lo,hi);
  const wanted=new Set(visible.slice(from,to));const remove=[];
  for(const entry of mounted){const {slot}=entry;if(wanted.has(entry)||slot.contains(d.activeElement)||slot.firstChild?._mpBusy?.())continue;const c=slot.firstChild;if(c)remove.push({entry,c,height:Math.ceil(slot.getBoundingClientRect().height)});else mounted.delete(entry)}
  for(const {entry,c,height} of remove){entry.slot.style.height=height+'px';entry.mediaIndex=Number(entry.p.sensitive)?0:Q('.mp-media',c)?._mpMediaIndex?.()||0;unobserve(c);releaseFeedMedia(c);c.remove();mounted.delete(entry)}
  for(const entry of wanted){const {slot,p}=entry;if(!slot.firstChild){slot.style.height='';const c=card(p);if(['p_feed','p_for_you','p_close_feed'].includes(action)&&!p.mine&&!p.seen)c.prepend(node('div','mp-unseen','New to you'));slot.append(c);if(entry.mediaIndex&&!Number(p.sensitive))Q('.mp-media',c)?._mpMediaGo?.(entry.mediaIndex,'auto');observe(c)}mounted.add(entry)}
 }
 function scheduleWindow(){if(!frame)frame=requestAnimationFrame(windowCards)}
 const slotChanges=!grid&&typeof MutationObserver!=='undefined'?new MutationObserver(es=>{if(es.some(e=>e.target.classList.contains('mp-slot'))){slotIndex.invalidate();scheduleWindow()}}):null;slotChanges?.observe(items,{subtree:true,attributes:true,attributeFilter:['hidden']});
 viewport.addEventListener('scroll',scheduleWindow,{passive:true});window.addEventListener('resize',scheduleWindow,{passive:true});f.cleanup=()=>{viewport.removeEventListener('scroll',scheduleWindow);window.removeEventListener('resize',scheduleWindow);slotChanges?.disconnect();cancelAnimationFrame(frame);f.pullCleanup?.()};
 f.vo=new IntersectionObserver(es=>{for(const e of es){const n=e.target;if(!n.isConnected||feed!==f||!root.contains(n))continue;if(n.tagName==='VIDEO'){if(e.isIntersecting)ensureVideoPoster(n);if(e.intersectionRatio>=.6&&!d.hidden&&!dialog&&!restore&&feedAutoplay()&&!n.closest('.mp-sensitive')&&n.muted&&!n.dataset.userPaused){if(active&&active!==n)active.pause();active=n;n.play().catch(x=>console.debug(x))}else if(e.intersectionRatio<.6||d.hidden||dialog)n.pause()}else if(e.intersectionRatio>=.6&&!d.hidden&&!restore){record(n.dataset.pk);const entry=slotIndex.byKey.get(n.dataset.pk);if(entry){entry.p.seen=true;entry.slot.querySelector('.mp-unseen')?.remove()}}}},{root:rootScroll,threshold:[0,.6]});
 async function load(){if(busy||done||stamp!==epoch||feed!==f||!root.isConnected)return;busy=true;more.disabled=true;items.setAttribute('aria-busy','true');state.textContent=restoreKeys.length?'Restoring your feed…':started?'Loading more…':'Loading posts…';try{let r;const restoringBatch=restoreKeys.length>0;if(restoringBatch){const keys=restoreKeys.slice(0,12);r=await get('p_home_restore',{mode:action,keys:keys.join(',')});if(stamp!==epoch||feed!==f||!root.isConnected)return;restoreKeys.splice(0,keys.length);r.cursor=restore.cursor;r.now=restore.latest;f.latest=restore.latest;f.boundary=restore.boundary;}else{if((action==='p_for_you'||action==='p_reel_explore')&&!cursor){const session=await write(action==='p_reel_explore'?'p_reel_explore_start':'p_discover_start',{});if(stamp!==epoch||feed!==f)return;cursor=session.cursor}r=await get(action,{...params,...(cursor?{cursor}:{})})}if(stamp!==epoch||feed!==f||!root.isConnected)return;if(!restoreKeys.length){placeholder.remove();items.hidden=false}cursor=r.cursor;f.cursor=cursor;if(!f.latest){f.latest=r.items[0]?.publish_at||r.now;f.boundary=r.items[0]?.pk||'';}for(const p of r.items){if(seen.has(p.pk))continue;seen.add(p.pk);if(grid){const a=tile(p,action==='p_reel_search'||action==='p_reel_explore'?'search':action==='p_user'&&params.kind==='reels');if(action==='p_reel_search')markReelTraffic(a,p.pk,params.mode==='tag'?'hashtag':'search');if(action==='p_reel_explore'){const token=String(p.rank_token||'');if(!/^[a-f0-9]{32}$/.test(token))continue;a.href='#/reels/'+p.pk+'/explore/'+token;}items.append(a)}else{const slot=node('div','mp-slot');slot.dataset.pk=p.pk;items.append(slot);const entry={slot,p};slotIndex.add(entry);if(restoringBatch){slot.style.height=(restore.heights?.[p.pk]||400)+'px'}else{const c=card(p);if(['p_feed','p_for_you','p_close_feed'].includes(action)&&!p.mine&&!p.seen){const unread=node('div','mp-unseen','New to you');c.prepend(unread)}slot.append(c);mounted.add(entry);observe(c)}}}started=true;done=!cursor&&!restoreKeys.length;if(done&&!seen.size&&action==='p_for_you'&&(root.classList.contains('mp-search-discovery')||root.classList.contains('mp-search-grid'))){root.replaceChildren();mount(root,'p_explore',{},true);return}more.textContent='Load more';more.hidden=done||!!restoreKeys.length;if(restoreKeys.length){setTimeout(load,0)}else if(restore){const key=restoredHomeAnchor(restore.keys||[],restore.pk,new Set(records.map(x=>x.p.pk))),slot=slotIndex.byKey.get(key)?.slot;if(slot){const offset=key===restore.pk?restore.offset:0;restore=null;f.restoring=false;homeAnchors.delete(action);requestAnimationFrame(()=>{if(feed===f&&slot.isConnected){const align=()=>{viewport.scrollTop+=slot.getBoundingClientRect().top-viewport.getBoundingClientRect().top-offset};align();windowCards();align();scheduleWindow();for(const entry of mounted){const c=entry.slot.firstChild;if(c){f.vo.unobserve(c);f.vo.observe(c)}}}})}else if(!done&&restorePages++<8){setTimeout(load,0)}else{restore=null;f.restoring=false;homeAnchors.delete(action)}}scheduleWindow();state.hidden=grid&&seen.size>0&&done;state.textContent=restoreKeys.length?'Restoring your feed…':done?(seen.size?"You're all caught up":action==='p_feed'?'Your feed is ready for your first post.':action==='p_for_you'?'No new recommendations right now. Try Explore or Following.':action==='p_close_feed'?'No close friends posts right now.':'Nothing here yet'):'';if(done&&!seen.size&&['p_feed','p_for_you','p_close_feed'].includes(action)){state.classList.add('mp-empty-state');state.append(btn('Explore posts',()=>location.hash='#/explore'),btn('Create post',()=>composer()));if(!grid&&action!=='p_close_feed')homeSuggestions(state,f)}else state.classList.remove('mp-empty-state')}catch(e){if(stamp!==epoch||feed!==f||!root.isConnected)return;placeholder.remove();console.warn(e);if(action==='p_reel_explore'&&/Refresh Explore/.test(e.message)){cursor=null;state.textContent='Explore session expired. Reopen Explore to refresh.';more.textContent='Refresh';more.onclick=()=>{root.replaceChildren();mount(root,action,params,true)}}else if(action==='p_for_you'&&/Refresh For You/.test(e.message)){cursor=null;state.textContent='Discovery session expired. Refresh to see more.';more.textContent='Refresh'}else state.textContent='Could not load posts. Check your connection and retry.';more.textContent='Retry';more.hidden=false}finally{busy=false;items.removeAttribute('aria-busy');more.disabled=false}}
 f.io=new IntersectionObserver(es=>{if(started&&more.textContent==='Load more'&&!constrainedNetwork()&&es.some(e=>e.isIntersecting))load()},{root:rootScroll,rootMargin:'250px'});f.io.observe(more);load()}
async function homeSuggestions(state,f){
 const id=me?.id,g=accountGeneration;try{const r=await get('p_home_suggestions');if(feed!==f||!state.isConnected||id!==me?.id||g!==accountGeneration||!r.people?.length)return;const list=node('div','mp-pad mp-home-suggestions');list.append(node('strong','','Accounts to discover'));for(const u of r.people){const a=node('a','mp-link','@'+u.username+(u.name?' · '+u.name:''));a.href='#/u/'+encodeURIComponent(u.username);list.append(a)}state.append(list)}catch(e){console.debug(e)}
}
function pollNew(){syncQueue();scheduleVoiceSync();clearTimeout(timer);
 if(!home?.isConnected||d.hidden||!navigator.onLine||feed?.action!=='p_feed')return;
 const f=feed,b=Q('.mp-new',home);if(!b||!b.hidden)return;
 timer=setTimeout(async()=>{if(feed!==f||d.hidden||!navigator.onLine)return;try{if(f.latest){const r=await get('p_feed_new',{since:f.latest,boundary:f.boundary||''});if(feed===f&&r.new)b.hidden=false}}catch(e){console.debug(e)}if(feed===f)pollNew()},constrainedNetwork()?60000:25000)
}
window.addEventListener('online',()=>{if(home?.isConnected)pollNew()});

let wellbeing=null,wellbeingOwner=null,wellbeingPending=null,wellbeingSeconds=0,wellbeingTick=0,wellbeingShown=false,wellbeingWasActive=false,wellbeingReelActive=null;
function resetWellbeingClock(){wellbeingTick=0;wellbeingWasActive=false}
function resetWellbeing(){wellbeing=null;wellbeingOwner=null;wellbeingPending=null;wellbeingSeconds=0;wellbeingShown=false;resetWellbeingClock();wellbeingReelActive=null}
async function getWellbeing(){const id=me?.id;if(!id)return null;if(wellbeingOwner!==id){resetWellbeing();wellbeingOwner=id}if(wellbeing)return wellbeing;if(!wellbeingPending){const generation=accountGeneration,current=()=>wellbeingOwner===id&&me?.id===id&&generation===accountGeneration;wellbeingPending=get('p_wellbeing_get').then(x=>{if(!current())return null;wellbeing=x;return x}).catch(e=>{console.warn('Wellbeing preferences',e);return null}).finally(()=>{if(current())wellbeingPending=null})}return wellbeingPending}
function wellbeingSettings(){sheet('Your wellbeing',m=>{const root=node('div','mp-pad'),loading=node('p','mp-muted','Loading preferences…');m.append(root);root.append(loading);const owner=me?.id,generation=accountGeneration;get('p_wellbeing_get').then(w=>owner===me?.id&&generation===accountGeneration?w:null).catch(()=>null).then(w=>{if(!m.isConnected)return;if(!w){loading.textContent='Preferences unavailable';root.append(btn('Retry',wellbeingSettings));return}loading.remove();const memories=check(root,'Show my private memories',w.memories),prompts=check(root,'Show optional daily prompts',w.prompts),hide=check(root,'Hide reaction counts on other people’s posts',w.hide_counts),durations=[0,15,30,45,60,90,120],remind=select(root,'Take a break reminder',['Off','15 min','30 min','45 min','1 hour','90 min','2 hours'],Math.max(0,durations.indexOf(Number(w.reminder))));root.append(node('p','mp-muted','Reminders count active time in the posts area and playing Reels on this device. Paused Reels and background time are not counted. No streaks or penalties.'));const save=btn('Save preferences',async()=>{save.disabled=true;try{const id=me?.id,generation=accountGeneration,patch={};for(const [key,value] of Object.entries({memories:memories.checked,prompts:prompts.checked,hide_counts:hide.checked,reminder:durations[+remind.value]}))if(value!==w[key])patch[key]=value;const r=await write('p_wellbeing_set',patch);if(id!==me?.id||generation!==accountGeneration)return;wellbeing=r;wellbeingSeconds=0;wellbeingShown=false;resetWellbeingClock();close();if(home?.isConnected)renderHome();toast('Preferences saved')}catch(e){error(e)}finally{save.disabled=false}},'mp-primary');root.append(save)})})}
function memoriesSheet(){sheet('On this day',m=>{const body=node('div','mp-comments');m.append(body);body.append(node('p','mp-state','Loading memories…'));get('p_memories').then(r=>{if(!m.isConnected)return;body.replaceChildren();for(const p of r.items){const row=node('div','mp-comment'),a=node('a','mp-link','View your post · '+new Date(Number(p.publish_at)*1000).toLocaleDateString());a.href='#/p/'+p.pk;row.append(a);if(p.media.length){const im=node('img','mp-memory-thumb');im.src=media(p,p.media[0],'thumb');im.alt=p.media[0].alt||'Your memory';im.loading='lazy';row.append(im)}if(p.caption)row.append(node('p','',p.caption.slice(0,180)));row.append(btn('Share memory',()=>sharePost(p)));body.append(row)}if(!r.items.length)body.append(node('p','mp-state','No memories from this date yet.'))}).catch(e=>{if(m.isConnected){body.replaceChildren(node('p','mp-state','Memories unavailable'),btn('Retry',memoriesSheet))}console.warn(e)})})}
async function homeExtras(root){const account=me?.id,n=epoch,w=await getWellbeing();if(!w||!root.isConnected||account!==me?.id||n!==epoch)return;if(w.memories){const b=btn('On this day · Your memories',memoriesSheet,'mp-compose');root.append(b)}if(w.prompts){try{const r=await get('p_prompt');if(!root.isConnected||account!==me?.id||n!==epoch||!r.prompt)return;const box=node('div','mp-prompt');box.append(node('strong','','Optional daily prompt'),node('p','',r.prompt.text),btn('Create a post',()=>composer(r.prompt)),btn('Not today',()=>box.remove()));root.append(box)}catch(e){console.warn('Daily prompt',e)}}}
// Count only consecutive eligible samples; discard background and long timer gaps.
function wellbeingElapsed(previous,now,wasActive,isActive){
 const delta=now-previous;return previous>0&&wasActive&&isActive&&Number.isFinite(delta)&&delta>0&&delta<=10000?delta/1000:0;
}
function tickWellbeing(){
 const now=performance.now(),route=d.body.dataset.postRoute;
 const eligible=!!(cfg?.enabled&&me&&wellbeingOwner===me.id&&wellbeing?.reminder>0&&!d.hidden&&!dialog&&route&&route!=='studio'&&(route!=='reels'||wellbeingReelActive?.()));
 const delta=wellbeingElapsed(wellbeingTick,now,wellbeingWasActive,eligible);wellbeingTick=now;wellbeingWasActive=eligible;
 if(!eligible)return;wellbeingSeconds+=delta;
 if(!wellbeingShown&&wellbeingSeconds>=wellbeing.reminder*60){
  wellbeingShown=true;const owner=me.id,generation=accountGeneration;
  const reminder=sheet('Time for a break?',m=>{
   m.append(node('p','mp-pad','You’ve spent about '+wellbeing.reminder+' minutes actively browsing posts and Reels. Take a break whenever you like.'),btn('Back to chats',()=>{close();location.hash='#/chats'},'mp-primary'),btn('Continue browsing',close));
  });
  reminder.addEventListener('mp-close',()=>{if(me?.id===owner&&accountGeneration===generation){wellbeingSeconds=0;wellbeingShown=false;resetWellbeingClock()}},{once:true});
 }
}
setInterval(tickWellbeing,5000);
d.addEventListener('visibilitychange',resetWellbeingClock);window.addEventListener('pagehide',resetWellbeingClock);

let homeMode='p_feed';
function renderHome(mode=homeMode){if(!home?.isConnected)return;if(typeof mode!=='string')mode=homeMode;if(feed?.root?.isConnected){if(mode!==homeMode)rememberHomeAnchor();else homeAnchors.delete(homeMode);const list=Q('#list');if(list)list.scrollTop=0;}homeMode=['p_feed','p_for_you','p_close_feed'].includes(mode)?mode:'p_feed';home.replaceChildren();const h=node('div','mp-actions mp-home-toolbar'),f=node('section'),tabs=node('div','mp-actions mp-feed-tabs');tabs.setAttribute('role','group');tabs.setAttribute('aria-label','Choose feed');h.append(btn('Explore',()=>location.hash='#/explore'),btn('Playback settings',feedSettings));if(matchMedia('(pointer:fine)').matches){const shortcuts=btn('?',shortcutSheet);shortcuts.setAttribute('aria-label','Keyboard shortcuts');h.append(shortcuts)}for(const [value,label] of [['p_feed','Following'],['p_for_you','For You'],['p_close_feed','Close Friends']]){const b=btn(label,()=>renderHome(value),'mp-btn'+(value===homeMode?' mp-selected':''));b.setAttribute('aria-pressed',String(value===homeMode));tabs.append(b)}const newer=btn('New posts ↑',()=>renderHome(),'mp-new');newer.hidden=true;const extras=node('div','mp-home-extras');const pendingArea=node('div','mp-publish-area');home.append(h,tabs,pendingArea,extras,newer,f);paintPublishing();recoverPublishing().catch(console.warn);homeExtras(extras);mount(f,homeMode);pollNew()}
async function homeHook(saved){const n=epoch,c=await config();if(!c?.enabled||n!==epoch||lm!=='home')return;d.body.dataset.postRoute='home';nav();if(saved&&saved._mpOwner===me?.id&&saved._mpEpoch===epoch){const list=Q('#list');list.append(saved);home=saved;const anchor=saved._mpTrayAnchor;if(anchor?.slot?.isConnected)list.scrollTop+=anchor.slot.getBoundingClientRect().top-list.getBoundingClientRect().top-anchor.offset;paintPublishing();return}if(home?.isConnected)return;home=node('section','mp-home');Q('#list').append(home);renderHome()}

function reorderGrid(){sheet('Reorder profile grid',m=>{const root=node('div','mp-pad'),list=node('div','mp-reorder'),state=node('p','mp-muted','Loading your unpinned posts…');m.append(root);root.append(node('p','mp-muted','Pinned posts stay first. Reorder up to 100 of your own posts.'),state,list);let posts=[],drag=-1,version=null;const save=btn('Save order',async()=>{save.disabled=true;try{await write('p_grid_order',{keys:posts.map(p=>p.pk),version});close();toast('Grid order saved');if(curProf)profileRefreshGrid()}catch(e){error(e);save.disabled=false}},'mp-primary'),reset=btn('Reset to chronological',()=>ask('Reset grid order?','Pinned posts will stay first.',async()=>{await write('p_grid_order',{keys:[],version});toast('Grid reset');profileRefreshGrid()}));save.disabled=true;root.append(save,reset);
 function draw(){list.replaceChildren();posts.forEach((p,i)=>{const r=node('div','mp-order-row');r.draggable=true;r.ondragstart=e=>{drag=i;e.dataTransfer.setData('text/plain',String(i))};r.ondragover=e=>e.preventDefault();r.ondrop=e=>{e.preventDefault();if(drag<0||drag===i)return;posts.splice(i,0,posts.splice(drag,1)[0]);drag=-1;draw()};r.ondragend=()=>drag=-1;const visual=tile(p);visual.removeAttribute('href');visual.setAttribute('aria-label','Post '+(i+1));r.append(visual,node('span','',(i+1)+'. '+(p.caption||'Media post').slice(0,50)));const up=btn('↑',()=>{if(i){[posts[i-1],posts[i]]=[posts[i],posts[i-1]];draw()}}),down=btn('↓',()=>{if(i<posts.length-1){[posts[i+1],posts[i]]=[posts[i],posts[i+1]];draw()}});up.disabled=!i;down.disabled=i===posts.length-1;up.setAttribute('aria-label','Move post up');down.setAttribute('aria-label','Move post down');r.append(up,down);list.append(r)});save.disabled=!posts.length}
 get('p_grid_get').then(r=>{if(!m.isConnected)return;posts=r.items;version=r.version;state.textContent=posts.length?'Drag or use the arrows to reorder.':'No unpinned posts';draw()}).catch(e=>{state.textContent='Could not load posts';error(e)})})}
function profileRefreshGrid(){const r=Q('.mp-profile');if(r&&curProf&&+curProf.id===+me?.id){r.remove();profile(curProf)}}
function moderation(){sheet('Report review',m=>{const root=node('div','mp-pad'),filter=select(root,'Queue',['Open','Dismissed','Quarantined'],0),type=select(root,'Report type',['All reports','Posts','Comments','Accounts'],0),list=node('div','mp-comments');root.append(node('p','mp-muted','Restricted operator tools. Reports are signals, not proof. Review available public content before quarantine. Private content, reporter identities and raw voice recordings are not exposed.'),list);const more=btn('Load more cases',()=>load(true)),reload=btn('Refresh queue',()=>load());more.hidden=true;root.append(more,reload);m.append(root);let seq=0,cursor=null,busy=false;const seen=new Set();
 async function load(append=false){if(append&&(busy||!cursor))return;const n=++seq;busy=true;more.disabled=true;if(!append){cursor=null;seen.clear();more.hidden=true;list.replaceChildren(node('p','mp-state','Loading cases…'))}try{const r=await get('p_review_list',{state:filter.value,type:[3,0,1,2][Number(type.value)],...(append?{cursor}:{})});if(n!==seq||!m.isConnected)return;if(!append)list.replaceChildren();cursor=r.cursor||null;for(const x of r.items){if(seen.has(x.case_key))continue;seen.add(x.case_key);const row=node('div','mp-comment');row.append(node('strong','',(['Post','Comment','Account'][Number(x.target_type)]||'Report')+' · '+x.reports+' reports'),node('p','mp-muted',x.reasons.map(v=>v.reason+' ('+v.count+')').join(' · ')));if(x.preview!==null&&x.preview!==undefined)row.append(node('p','mp-pad',x.preview||'Public media post'));if(x.pk&&Number(x.state)!==2){const link=node('a','mp-link','Open public post');link.href='#/p/'+encodeURIComponent(x.pk);row.append(link)}else row.append(node('small','mp-muted',Number(x.state)===2?'Content quarantined':'No public review link'));if(x.history?.length)row.append(node('small','mp-muted',x.history.map(h=>['Reopened','Dismissed','Quarantined'][Number(h.state)]+' · '+ago2(h.created)).join(' | ')));if(!x.can_decide){row.append(node('p','mp-muted','Decision unavailable: privacy or conflict of interest'));list.append(row);continue}const reason=field(row,'Decision reason');reason.maxLength=200;const action=(label,value)=>btn(label,async()=>{if(!reason.value.trim())return toast('Enter a decision reason');if(row.dataset.busy)return;row.dataset.busy='1';try{await write('p_review_decide',{case_key:x.case_key,state:value,reason:reason.value,version:x.version});await load();toast('Decision recorded')}catch(e){error(e);if(e.status===409)await load()}finally{delete row.dataset.busy}});if(Number(x.state)!==1)row.append(action('Dismiss',1));if(Number(x.state)!==0)row.append(action('Reopen / restore',0));if(Number(x.target_type)!==2&&x.pk&&x.preview!==null&&Number(x.state)!==2)row.append(action(Number(x.target_type)?'Quarantine comment':'Quarantine post',2));list.append(row)}if(!seen.size)list.append(node('p','mp-state','No cases in this queue'));more.hidden=!cursor}catch(e){if(n===seq&&m.isConnected){if(append){more.hidden=false;toast('Could not load more cases. Retry.')}else list.replaceChildren(btn('Retry',()=>load()));error(e)}}finally{if(n===seq){busy=false;more.disabled=false}}}filter.onchange=type.onchange=()=>load();load()})}

function reportAccount(u){sheet('Report account',m=>{const box=node('div','mp-pad');box.append(node('p','mp-muted','Choose a reason. Your report is private and will be reviewed.'));for(const reason of ['spam','harassment','violence','nudity','other'])box.append(btn(reason,async()=>{if(box.dataset.busy)return;box.dataset.busy='1';try{await write('p_account_report',{username:u.username,reason});if(m.isConnected)close();toast('Report submitted')}catch(e){error(e)}finally{delete box.dataset.busy}}));m.append(box)})}
async function profile(u){const n=epoch,c=await config();if(!c?.enabled||n!==epoch||curProf!==u||!Q('.pf')||Q('.mp-profile'))return;
 const r=node('section','mp-profile'),tabs=node('div','mp-profile-tabs'),body=node('div','mp-profile-grid-body');Q('.pf').append(r);r.append(tabs,body);const mine=+u.id===+me.id,allowed=(u.can_view||mine)&&!Number(u.blocked),choices=[];
 function open(kind){if(!allowed)return;for(const [name,b] of choices)b.setAttribute('aria-pressed',String(name===kind));body.replaceChildren();mount(body,kind==='tagged'?'p_tagged':'p_user',kind==='tagged'?{u:u.username}:{u:u.username,kind},true)}
 for(const [kind,label] of [['all','Posts'],...(c.reels?[['reels','Reels']]:[]),['quotes','Quotes'],['tagged','Tagged']]){const b=btn(label,()=>open(kind),'mp-profile-tab');b.setAttribute('aria-label',label);b.setAttribute('aria-pressed',String(kind==='all'));b.disabled=!allowed;choices.push([kind,b]);tabs.append(b)}
 const actions=node('div','mp-actions mp-profile-tools');if(mine)actions.append(btn('Tag requests',tagSettings),btn('Reorder grid',reorderGrid),btn('Creator dashboard',creatorDashboard));else actions.append(btn('Report account',()=>reportAccount(u),'mp-profile-report'));r.insertBefore(actions,body);if(mine){const pending=node('div','mp-publish-area');pending.dataset.publishOwner=String(me.id);r.insertBefore(pending,body);paintPublishing();recoverPublishing().catch(console.warn);r._mpRefreshPublished=()=>{if(r.isConnected&&curProf===u&&n===epoch)open(choices.find(([,b])=>b.getAttribute('aria-pressed')==='true')?.[0]||'all')}}
 if(allowed){open('all');get('p_profile_count',{u:u.username}).then(x=>{if(r.isConnected&&curProf===u&&n===epoch){const count=Q('#mp-post-count');if(count)count.textContent=String(x.count)}}).catch(()=>{})}else body.append(node('p','mp-state','Follow to see posts'))
}
function creatorDashboard(){sheet('Creator dashboard',m=>{const root=node('div','mp-pad'),period=select(root,'Published within',['7 days','30 days','90 days'],1),body=node('div','mp-creator-summary');root.append(body);m.append(root);let seq=0;const account=me?.id,g=accountGeneration;
 async function load(){const ticket=++seq;body.replaceChildren(node('p','mp-state','Loading insights…'));try{const r=await get('p_creator_summary',{days:[7,30,90][Number(period.value)]});if(ticket!==seq||!m.isConnected||account!==me?.id||g!==accountGeneration)return;body.replaceChildren(node('p','mp-muted','Current totals for your available posts published in this period. Views are post-level counts, not unique account reach.'));const metrics=node('div','mp-reel-metrics');for(const [key,label] of [['posts','Posts'],['views','Views'],['likes','Reactions'],['comments','Comments'],['saves','Saves'],['shares','Shares']]){const metric=node('div','mp-creator-metric');metric.append(node('strong','',Number(r.totals[key]||0).toLocaleString()),node('small','mp-muted',label));metrics.append(metric)}body.append(metrics,node('h3','','Top posts by interactions'));for(const p of r.items){const link=node('a','mp-creator-row');link.href='#/p/'+encodeURIComponent(p.pk);link.append(node('strong','',p.caption||'Media post'),node('small','mp-muted',Number(p.like_c)+' reactions · '+Number(p.cmt_c)+' comments · '+Number(p.save_c)+' saves · '+Number(p.share_c)+' shares'));body.append(link)}if(!r.items.length)body.append(node('p','mp-state','No available posts in this period'))}catch(e){if(ticket===seq&&m.isConnected)body.replaceChildren(node('p','mp-state','Insights unavailable'),btn('Retry',load))}}
 period.onchange=load;load()
})}

function reelDataExport(){
 sheet('Download Reel data',m=>{
  const box=node('div','mp-pad'),sections=['preferences','reels','creator_stats','watches','events','views','reactions','saved_reels','comments','comment_likes','shares','hidden_reels','audio_saves','milestones','discovery','reports'];
  const labels=['Preferences','My Reels and metadata','Watch history','Interaction events','Counted views','Reactions','Saved Reels','My comments','Comment likes','Shares','Hidden Reels','Saved audio','Milestones','Discovery session history','Reports I submitted'];
  box.append(node('p','mp-muted','Download retained account data as JSON, one section at a time. Media files, other viewers’ identities and anonymous aggregate telemetry are not included. Keep downloads private.'));
  const choice=select(box,'Data section',labels),status=node('p','mp-muted','Choose a section to download.');status.setAttribute('role','status');
  let offset=0;const owner=me?.id,generation=accountGeneration,current=()=>m.isConnected&&owner===me?.id&&generation===accountGeneration;
  const download=btn('Download JSON',async()=>{if(!current())return;download.disabled=true;choice.disabled=true;const section=sections[Number(choice.value)],start=offset;
   try{const result=await get('p_reel_data_export',{section,offset:String(start)});if(!current())return;
    if(result.section!==section||!Array.isArray(result.items)||result.next_offset!==null&&result.next_offset!==start+100)throw Error('Invalid export response');
    const blob=new Blob([JSON.stringify({exported_at:new Date().toISOString(),...result},null,2)],{type:'application/json;charset=utf-8'}),url=URL.createObjectURL(blob),link=node('a');link.href=url;link.download='mayuric-reel-'+section+'-'+start+'.json';d.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
    offset=result.next_offset??0;status.textContent=result.next_offset===null?'Last page downloaded.':'Page downloaded. Download the next page for remaining records.';download.textContent=result.next_offset===null?'Download again':'Download next page';
   }catch(e){if(current())status.textContent=e.message||'Export unavailable';}finally{if(current()){choice.disabled=false;download.disabled=false;}}
  },'mp-primary');
  choice.addEventListener('change',()=>{offset=0;download.textContent='Download JSON';status.textContent='Choose a section to download.'});box.append(download,status);m.append(box);
 })
}
function profileSettings(root,dismiss,screen){if(!cfg?.enabled||!me||!root)return;const heading=node('h3','','How you use Mayuric');root.append(heading);const row=(label,path,action)=>{const b=btn('',()=>{const restore=()=>{if(screen?.isConnected){screen.hidden=false;screen.classList.add('mp-settings-resumed');b.focus({preventScroll:true})}};if(!screen){dismiss();return action()}screen.classList.add('mp-settings-resumed');screen.hidden=true;nextSettingsPage={restore};try{action();if(nextSettingsPage)restore()}finally{nextSettingsPage=null}},'srow mp-setting-action');const glyph=node('span','sic');glyph.innerHTML=ic(path);glyph.setAttribute('aria-hidden','true');const copy=node('div');copy.append(node('b','',label));b.append(glyph,copy,node('em','','›'));root.append(b)};
 row('Saved',feedGlyphs.save,savedPage);if(cfg.reel_audio){row('Music catalogue',feedGlyphs.save,()=>location.hash='#/audio/catalogue');row('Saved audio',feedGlyphs.save,()=>location.hash='#/audio/saved');}
 row('Photo tags',feedGlyphs.react,tagSettings);
 row('Feed playback',feedGlyphs.react,feedSettings);
 row('Archive','<circle cx="12" cy="12" r="9"/><path d="M12 7v5l4 2"/>',()=>manage('archive'));
 row('Recently deleted','<path d="M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14"/>',()=>manage('deleted'));
 row('Scheduled posts','<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4M17 3v4M3 10h18"/>',()=>manage('scheduled'));
 row('Post privacy','<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>',prefs);
 row('Wellbeing','<circle cx="12" cy="12" r="9"/><path d="M12 6v6l4 2"/>',wellbeingSettings);
 row('Download Reel data','<path d="M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5"/>',reelDataExport);
 row('Collaborations','<circle cx="9" cy="8" r="3"/><path d="M3 20v-2a6 6 0 0 1 12 0v2M16 5a3 3 0 0 1 0 6M18 14a5 5 0 0 1 3 5"/>',collabInbox);
 row('Reorder grid','<path d="M4 6h16M4 12h16M4 18h16"/>',reorderGrid);
 row('Creator dashboard',feedGlyphs.react,creatorDashboard);
 if(cfg.moderator)row('Report review','<path d="M5 21V4l14 3-14 5"/>',moderation)
}

let viewerLeaving=false;function viewerBack(){if(viewerLeaving)return;viewerLeaving=true;if(viewerOrigin){history.back()}else location.replace('#/home')}
function viewerStep(delta){const cards=A('.mp-post-viewer .mp-feed-card'),pane=Q('#pane');if(!pane||cards.length<2)return false;const edge=pane.getBoundingClientRect().top+80;let i=cards.findIndex(x=>x.getBoundingClientRect().bottom>edge);if(i<0)i=cards.length-1;const next=cards[i+delta];if(!next)return false;next.scrollIntoView({block:'start',behavior:slideMotion()});return true}
function viewerGesture(h){let start=null;h.addEventListener('touchstart',e=>{if(e.touches.length===1&&!e.target.closest('button,a'))start={x:e.touches[0].clientX,y:e.touches[0].clientY};else start=null},{passive:true});h.addEventListener('touchcancel',()=>start=null,{passive:true});h.addEventListener('touchend',e=>{if(!start)return;const t=e.changedTouches[0],dx=t.clientX-start.x,dy=t.clientY-start.y;start=null;if(dy>85&&Math.abs(dx)<45)viewerBack()},{passive:true})}
async function route(v,x,commentId){const n=epoch,c=await config(),pane=Q('#pane');if(n!==epoch||!pane)return;if(v==='reels'){nav();reelsView(pane,n,c);return}if(v==='audio'){audioPage(pane,n,x,c);return}if(v==='create'&&x==='reel'&&location.hash===reelStudioHash){d.body.dataset.postRoute='studio';pane.scrollTop=0;const loading=node('section','mp-studio-loading');loading.append(btn('‹ Back',()=>location.hash=studioReturn()),node('p','mp-state',c?.reels?'Opening Reel studio…':'Reels unavailable'));pane.replaceChildren(loading);if(!c?.reels){reelStudioIntent=null;return}const intent=reelStudioIntent;reelStudioIntent=null;const source=intent?.account===me?.id&&intent.generation===accountGeneration&&valid(intent.source)?intent.source:null;const audio=intent?.account===me?.id&&intent.generation===accountGeneration&&valid(intent.audio)?intent.audio:null;const catalogue=intent?.account===me?.id&&intent.generation===accountGeneration&&typeof intent.catalogue==='string'?intent.catalogue:null;await composer({reel:true,studioRoute:true,...(source?{source}:{}),...(audio?{audio}:{}),...(catalogue?{catalogue}:{})});if(n===epoch&&loading.isConnected)Q('p',loading).textContent='Studio unavailable. Return to your draft or try again.';return}d.body.dataset.postRoute='page';pane.scrollTop=0;const r=node('section','mp-page'),h=node('header','mp-head mp-viewer-head');h.append(btn('‹ Back',v==='p'?viewerBack:()=>location.hash='#/home'),node('h2','',v==='p'?'Post':v==='tag'?'Hashtag':'Explore'));r.append(h);pane.replaceChildren(r);if(!c?.enabled){r.append(node('p','mp-state','Posts are unavailable'));return}
 if(v==='p'){
   r.classList.add('mp-post-viewer');viewerGesture(h);const source=viewerSource?.account===me?.id&&viewerKeys.includes(x)?viewerSource:null;if(source){r.classList.add('mp-continuous-viewer');Q('h2',h).textContent='Posts'}
   const state=node('p','mp-state','Loading post…'),placeholder=skeleton();state.setAttribute('role','status');r.append(placeholder,state);
   try{if(!valid(x))throw Object.assign(Error('Unavailable'),{unavailable:true});const item=await get('p_get',{pk:x});if(n!==epoch||!r.isConnected)return;placeholder.remove();state.remove();const article=card(item,!source&&matchMedia('(min-width:861px)').matches);r.append(article);record(x);viewerObserver=new IntersectionObserver(entries=>{for(const e of entries){const v=e.target;if(e.isIntersecting)ensureVideoPoster(v);if(e.intersectionRatio>=.6&&!d.hidden&&!dialog&&!constrainedNetwork()&&!v.closest('.mp-sensitive')){if(active&&active!==v)active.pause();active=v;v.play().catch(err=>console.debug(err))}else v.pause()}},{root:pane,threshold:[0,.6]});A('video',article).forEach(v=>viewerObserver.observe(v));if(source)continueViewer(r,pane,source,x,n);if(typeof commentId==='string'&&/^[1-9]\d{0,18}$/.test(commentId))comments(item,article,commentId)}
   catch(e){console.warn(e);if(n===epoch&&r.isConnected){placeholder.remove();state.classList.add('mp-empty-state');state.textContent=e.status===404||e.unavailable?"This post isn't available":'Could not load this post. Check your connection.';if(e.status!==404&&!e.unavailable)state.append(btn('Retry',()=>route(v,x)));state.append(btn('Back to feed',viewerBack))}}
 }else{let tag='';try{tag=decodeURIComponent(x||'')}catch(e){console.debug(e)}const body=node('section');if(tag)r.append(node('h3','','#'+tag));r.append(body);if(v==='explore'&&c.reels){const tabs=node('div','mp-actions mp-explore-tabs'),open=kind=>{body.replaceChildren();for(const b of tabs.children)b.setAttribute('aria-pressed',String(b.dataset.kind===kind));mount(body,kind==='reels'?'p_reel_explore':'p_explore',{},true)};for(const [kind,label] of [['reels','Reels'],['posts','Posts']]){const b=btn(label,()=>open(kind));b.dataset.kind=kind;tabs.append(b)}r.insertBefore(tabs,body);open('reels')}else if(v==='tag'&&c.reels){const tabs=node('div','mp-actions'),open=kind=>{body.replaceChildren();for(const b of tabs.children)b.setAttribute('aria-pressed',String(b.dataset.kind===kind));mount(body,kind==='reels'?'p_reel_search':'p_tag',kind==='reels'?{mode:'tag',q:tag}:{tag},true)};for(const [kind,label] of [['reels','Reels'],['posts','Posts']]){const b=btn(label,()=>open(kind));b.dataset.kind=kind;tabs.append(b)}r.insertBefore(tabs,body);open('reels')}else mount(body,v==='tag'?'p_tag':'p_explore',v==='tag'?{tag}:{},true)}
}
function continueViewer(root,pane,source,first,stamp){
 viewerCardObserver=new IntersectionObserver(es=>{for(const e of es)if(e.intersectionRatio>=.6)record(e.target.dataset.pk)},{root:pane,threshold:[.6]});const seen=new Set([first]),pending=viewerKeys.slice(viewerKeys.indexOf(first)+1),tail=node('div','mp-viewer-tail'),more=btn('Load more posts',()=>load(),'mp-btn');tail.append(more);root.append(tail);let cursor=source.cursor,busy=false,done=false,observer;
 const alive=()=>stamp===epoch&&root.isConnected&&source.account===me?.id;
 function append(item){if(seen.has(item.pk)||!alive())return;seen.add(item.pk);const a=card(item);tail.before(a);A('video',a).forEach(v=>viewerObserver?.observe(v));viewerCardObserver?.observe(a)}
 async function load(){if(busy||done||!alive())return;busy=true;more.disabled=true;more.textContent='Loading…';try{if(pending.length){const keys=pending.splice(0,3);for(const pk of keys){try{const item=await get('p_get',{pk});if(!alive())return;append(item)}catch(e){if(e.status!==404){pending.unshift(pk,...keys.slice(keys.indexOf(pk)+1));throw e}}}}else if(cursor){const page=await get(source.action,{...source.params,cursor});if(!alive())return;cursor=page.cursor;for(const item of page.items)append(item)}done=!pending.length&&!cursor;more.hidden=done;more.textContent='Load more posts';if(done){tail.textContent='';observer?.disconnect()}}catch(e){more.textContent='Retry loading posts'}finally{busy=false;more.disabled=false;if(!done&&alive()&&more.textContent==='Load more posts')requestAnimationFrame(()=>{if(alive()&&tail.getBoundingClientRect().top<pane.getBoundingClientRect().bottom+450)load()})}}
 observer=new IntersectionObserver(es=>{if(es.some(e=>e.isIntersecting)&&more.textContent!=='Retry loading posts')load()},{root:pane,rootMargin:'450px'});viewerLoadObserver=observer;observer.observe(tail);load()
}
const shortcutMap=[['J / K','Next / previous post'],['L','Like or unlike'],['C','Open comments'],['S','Save or unsave'],['N','Create (Home only)'],['?','Show shortcuts']];
function shortcutSheet(){sheet('Keyboard shortcuts',m=>{const list=node('div','mp-pad mp-shortcuts');for(const [keys,label] of shortcutMap){const r=node('div'),k=node('kbd','',keys);r.append(k,node('span','',label));list.append(r)}m.append(list)})}
function currentFeedSlots(){const root=feed?.root;if(!root?.isConnected||!['p_feed','p_for_you','p_close_feed'].includes(feed.action))return [];return A('.mp-slot',root).filter(x=>!x.hidden)}
function closestPost(nodes){const scroll=Q('#list'),line=(scroll?.getBoundingClientRect().top||0)+80;let index=0,best=Infinity;for(let i=0;i<nodes.length;i++){const rect=nodes[i].getBoundingClientRect();const distance=rect.top<=line&&rect.bottom>=line?0:Math.min(Math.abs(rect.top-line),Math.abs(rect.bottom-line));if(distance<best){best=distance;index=i}}return index}
d.addEventListener('keydown',e=>{
 if(!cfg?.enabled||!me||dialog||e.defaultPrevented||e.ctrlKey||e.metaKey||e.altKey||e.isComposing||e.repeat||!matchMedia('(pointer:fine)').matches)return;
 const target=e.target;if(target?.closest?.('input,textarea,select,button,a,[contenteditable],video,audio,[role=dialog]'))return;
 const route=location.hash.split('/')[1];if(!['home','p'].includes(route)||!d.body.dataset.postRoute)return;
 // Keep legacy story overlays and other modal surfaces in control of their own keys.
 if(Q('#sv,.story-layer,.story-view,.sview,.lock-panel,.sh,.fx,.cl,dialog[open],[aria-modal=true]'))return;
 const k=e.key.toLowerCase();if(route==='p'&&k==='escape'){e.preventDefault();viewerBack();return}if(route==='p'&&['j','k','arrowdown','arrowup'].includes(k)&&viewerStep(k==='j'||k==='arrowdown'?1:-1)){e.preventDefault();return}if(k==='?'){e.preventDefault();shortcutSheet();return}if(k==='n'&&route==='home'){e.preventDefault();createMenu();return}
 const slots=route==='home'?currentFeedSlots():[],i=closestPost(slots);
 if((k==='j'||k==='k')&&slots.length){e.preventDefault();const at=Math.min(slots.length-1,Math.max(0,i+(k==='j'?1:-1)));slots[at].scrollIntoView({block:'start',behavior:matchMedia('(prefers-reduced-motion:reduce)').matches?'instant':'smooth'});return}
 const c=route==='home'?Q('.mp-card',slots[i]||d):Q('.mp-page .mp-card');if(!c)return;if(route==='p'&&['arrowleft','arrowright'].includes(k)){const carousel=Q('.mp-carousel',c);if(carousel&&carousel.children.length>1){e.preventDefault();carousel.scrollBy({left:carousel.clientWidth*(k==='arrowright'?1:-1),behavior:slideMotion()});return}}
 const actions={l:'Like',c:'Comments',s:'Save'},label=actions[k];if(!label)return;const b=Q('button[aria-label="'+label+'"]',c);if(b&&!b.disabled){e.preventDefault();b.click()}
});


// Count plausible continuous media progress, including natural loop boundaries.
// Explicit slider seeks clear the sample anchor before changing currentTime.
// REELS BEGIN: viewer, watch signals and insights (shared Posts closure)
function reelWatchDelta(previous,current,elapsed,duration){
 if(![previous,current,elapsed,duration].every(Number.isFinite)||duration<.25||previous<0||current<0||previous>duration+.1||current>duration+.1||elapsed<=0||elapsed>2000)return 0;
 let moved=current-previous;
 if(moved<0&&previous>=duration*.5&&current<=duration*.5)moved+=duration;
 const delta=moved*1000;return delta>0&&delta<=elapsed*1.4+100?Math.min(delta,elapsed):0;
}
function reelCsvCell(value){let text=String(value??'');if(/^[\s\u0000-\u001f]*[=+\-@]/.test(text))text="'"+text;return '"'+text.replace(/"/g,'""')+'"'}
function reelInsights(p){
 const account=me?.id,g=accountGeneration;
 sheet('Reel insights',m=>{const box=node('div','mp-pad mp-reel-insights'),status=node('p','mp-muted','Loading insights…');box.append(status);m.append(box);const current=()=>m.isConnected&&account===me?.id&&g===accountGeneration;
 get('p_reel_insights',{pk:p.pk}).then(r=>{if(!current())return;box.replaceChildren(node('p','mp-muted','Last '+r.window_days+' days · estimated active viewing · excludes your own plays'));const metrics=node('div','mp-reel-metrics'),pct=n=>r.plays?Math.round(100*n/r.plays):0;
 const values=[['Plays',r.plays],['Reach (unique viewers)',r.reach],['Total watch time',Math.round(r.watch_ms/1000)+' s'],['Average watch time',(r.average_watch_ms/1000).toFixed(1)+' s'],['Average watch ratio',Math.round(r.average_watch_ratio*100)+'%'],['Completion estimate',r.completed===null?'Not enough viewers':pct(r.completed)+'%'],['Full replay equivalents',r.replays],...Object.entries(r.engagement||{}).map(([k,v])=>[k[0].toUpperCase()+k.slice(1),v])];
 for(const [label,value] of values){const item=node('div','mp-reel-metric');item.append(node('strong','',value),node('small','mp-muted',label));metrics.append(item)}box.append(metrics);if(!r.engagement_tracking)box.append(node('p','mp-muted','Engagement event tracking is currently disabled; historical counts may be incomplete.'));
 const csv=[['metric','value'],['Reel',p.pk],['Window days',r.window_days],...values];
 const suppressed=()=>node('p','mp-muted','Not enough viewers to show this breakdown privately (minimum '+r.privacy_min_viewers+' per nonempty group).');
 box.append(node('h3','','Audience retention'));
 if(Array.isArray(r.retention)){
  const ns='http://www.w3.org/2000/svg',svg=d.createElementNS(ns,'svg');svg.setAttribute('viewBox','0 0 320 144');svg.setAttribute('role','img');svg.setAttribute('aria-label','Audience retention by active watch duration');svg.style.cssText='width:100%;max-height:240px;display:block';const add=(tag,attrs,text)=>{const el=d.createElementNS(ns,tag);for(const [k,v] of Object.entries(attrs))el.setAttribute(k,String(v));if(text!==undefined)el.textContent=text;svg.append(el)};
  for(const y of [0,50,100]){const py=114-y*.96;add('line',{x1:36,y1:py,x2:306,y2:py,stroke:'currentColor',opacity:.16});add('text',{x:1,y:py+4,fill:'currentColor','font-size':10},y+'%')}
  add('polyline',{points:r.retention.map((x,i)=>(36+i*30)+','+(114-x.rate*.96)).join(' '),fill:'none',stroke:'#777bff','stroke-width':3,'stroke-linejoin':'round'});
  r.retention.forEach((x,i)=>{add('circle',{cx:36+i*30,cy:114-x.rate*.96,r:3,fill:'#777bff'});if(i===0||i===4||i===9)add('text',{x:36+i*30,y:132,fill:'currentColor','font-size':10,'text-anchor':'middle'},x.percent+'%');csv.push(['Retention '+x.percent+'%',x.rate])});box.append(svg);
  const details=node('details'),summary=node('summary','','Retention values');details.append(summary);for(const x of r.retention)details.append(node('p','mp-muted',x.percent+'% of duration · '+x.rate+'% of measured plays'));box.append(details)
 }else box.append(suppressed());
 const sources={unknown:'Unknown',for_you:'For You',following:'Following / Friends',profile:'Profile',hashtag:'Hashtag',audio:'Audio',shared_link:'Shared link',explore:'Explore',search:'Search'};
 function breakdown(title,rows,labels){box.append(node('h3','',title));if(!Array.isArray(rows)){box.append(suppressed());return}for(const x of rows){const label=labels(x.key),row=node('div','mp-reel-retention'),bar=node('progress');bar.max=Math.max(1,r.plays);bar.value=x.plays;bar.setAttribute('aria-label',label+' plays');row.append(node('span','',label),bar,node('strong','',x.plays));box.append(row);csv.push([title+' '+label+' plays',x.plays],[title+' '+label+' viewers',x.viewers])}}
 breakdown('Traffic sources',r.traffic_sources,k=>sources[k]||'Unknown');breakdown('Active hours (UTC)',r.active_hours_utc,k=>String(k).padStart(2,'0')+':00');
 box.append(node('p','mp-muted','Retention and replay counts estimate active viewing duration, not exact watched positions. Sources are app context hints; activity hours use session start in UTC. Engagement counts are recorded actions, not necessarily current totals. Offline reports may be missing.'));
 box.append(btn('Export CSV',()=>{if(!current())return;const blob=new Blob([csv.map(row=>row.map(reelCsvCell).join(',')).join('\r\n')+'\r\n'],{type:'text/csv;charset=utf-8'}),url=URL.createObjectURL(blob),a=node('a');a.href=url;a.download='mayuric-reel-'+p.pk+'-insights.csv';d.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000)},'mp-primary'));
 }).catch(e=>{if(current())status.textContent=e.message||'Insights unavailable'})})
}

function reelQuality(available,preference,connection,stalls=0){
 const allowed=['low','medium','original'].filter(q=>available.includes(q));if(!allowed.length)return null;
 if(preference!=='auto'&&allowed.includes(preference))return preference;
 const net=connection||{},weak=net.saveData||['slow-2g','2g','3g'].includes(net.effectiveType)||(net.downlink>0&&net.downlink<1.5)||net.rtt>300;
 if(weak||stalls>=2)return allowed[0];if(stalls||net.downlink>0&&net.downlink<4)return allowed.includes('medium')?'medium':allowed[0];
 return allowed[allowed.length-1];
}
function reelBufferPlan(index,current,weak,hidden,ready){
 if(hidden||current<0)return 'none';
 if(index===current)return 'active';
 if(!weak&&ready&&index===current+1)return 'next';
 if(!weak&&index===current-1)return 'previous';
 return 'none';
}

// Only real transferred media bytes inform the route-local estimate. Tiny
// Range probes, cache hits and invalid/stale timing entries are excluded.
function reelThroughputSample(previous,timing,now){
 const bytes=Number(timing?.transferSize),duration=Number(timing?.responseEnd)-Number(timing?.responseStart),end=Number(timing?.responseEnd);
 if(!Number.isFinite(now)||!Number.isFinite(bytes)||bytes<32768||!Number.isFinite(duration)||duration<15||duration>15000||!Number.isFinite(end)||end>now||now-end>45000||(previous&&end<=previous.at))return previous;
 const mbps=Math.min(100,Math.max(.1,bytes*8/(duration*1000)));
 return {mbps:previous&&end-previous.at<=45000?.65*previous.mbps+.35*mbps:mbps,at:end};
}
function reelPreloadPolicy(connection,sample,now,preference='auto',online=true){
 const n=connection||{},measured=sample&&Number.isFinite(sample.mbps)&&now>=sample.at&&now-sample.at<=45000?sample.mbps:null;
 const weak=!!(n.saveData||preference==='low'||['slow-2g','2g','3g'].includes(n.effectiveType)||(n.downlink>0&&n.downlink<1.5)||n.rtt>300||measured!==null&&measured<1.5);
 const fast=!weak&&(measured!==null?measured>=4:n.effectiveType==='4g'&&n.downlink>=4&&!(n.rtt>150));
 return {depth:online?(fast?2:1):0,low:weak};
}
function reelBufferedFor(video,seconds=.5){
 if(!video||video.readyState<2||!Number.isFinite(video.currentTime))return false;
 const remaining=Number.isFinite(video.duration)?Math.max(0,video.duration-video.currentTime):seconds;
 const needed=Math.min(seconds,Math.max(.05,remaining));
 try{for(let i=0;i<video.buffered.length;i++)if(video.buffered.start(i)<=video.currentTime+.02&&video.buffered.end(i)-video.currentTime>=needed-.01)return true}catch{}
 return false;
}

// Quality is an actual server rendition, not a promise to transcode on demand.
function reelRenditions(available){return ['low','medium','original'].filter(q=>Array.isArray(available)&&available.includes(q))}
function reelQualityLabel(q){return ({low:'360p',medium:'540p',original:'Original'})[q]||'Loading'}
function reelNetworkQuality(available,preference,connection,sample,now,metadata){
 const allowed=reelRenditions(available);if(!allowed.length)return null;
 if(preference==='low')return allowed[0];
 if(preference==='original')return allowed[allowed.length-1];
 const n=connection||{},policy=reelPreloadPolicy(n,sample,now),measured=sample&&Number.isFinite(sample.mbps)&&now>=sample.at&&now-sample.at<=45000?sample.mbps:null;
 const speed=measured??(Number.isFinite(n.downlink)&&n.downlink>0?n.downlink:null);
 if(policy.low||speed!==null&&speed<1.5)return allowed[0];
 // Original may have a much higher bitrate; allow headroom when known.
 const bytes=Number(metadata?.bytes),duration=Number(metadata?.duration_ms),bitrate=bytes>0&&duration>0?bytes*8/duration/1000:null;
 const strong=policy.depth===2&&speed!==null&&speed>=Math.max(4,bitrate===null?6:bitrate*1.6);
 if(strong)return allowed[allowed.length-1];
 return allowed.includes('medium')?'medium':allowed[0];
}
function reelRecentStalls(times,now){return (Array.isArray(times)?times:[]).filter(t=>Number.isFinite(t)&&t<=now&&now-t<=10000).slice(-8)}
function reelAdaptDecision({available,loaded,preference,connection,sample,now,metadata,stallTimes,stableSince,lastSwitch,active,buffered}){
 if(!active||preference!=='auto')return null;
 const allowed=reelRenditions(available),at=allowed.indexOf(loaded);if(at<0||allowed.length<2)return null;
 const target=reelNetworkQuality(allowed,'auto',connection,sample,now,metadata),to=allowed.indexOf(target),recent=reelRecentStalls(stallTimes,now);
 if(recent.length>=2&&at>0)return allowed[Math.min(at-1,to<0?at-1:to)];
 if(Number.isFinite(lastSwitch)&&now-lastSwitch<2000)return null;
 if(to<at)return target;
 // Upgrade at most one step after eight seconds of continuous healthy
 // playback and no stalls in ten seconds; never on an unknown/weak link.
 if(to>at&&buffered&&!recent.length&&Number.isFinite(stableSince)&&now-stableSince>=8000&&reelPreloadPolicy(connection,sample,now).depth===2)return allowed[at+1];
 return null
}

async function reelLoadWithRetry(task,restart,alive,delay=ms=>new Promise(resolve=>setTimeout(resolve,ms))){
 let retries=0,restarted=false;
 while(alive()){
  try{return await task()}
  catch(e){
   if(!alive())return null;
   if(e?.status===404&&e.code==='stale_feed'&&!restarted){restarted=true;restart();continue}
   if(retries>=2||[400,401,403,404,409].includes(e?.status))throw e;
   await delay(400*2**retries++);
  }
 }
 return null;
}

function reelFallbackNext(mode,widen){
 const stages=widen?['ranked','recent','older14','older30','all','rewatch']:['ranked','recent'];
 return stages[stages.indexOf(mode)+1]||null;
}

// Coalesce cumulative samples per session; retain unacknowledged events on transient failure.
function reelWatchRetryDelay(attempt,retryAfter,now){
 const raw=typeof retryAfter==='string'?retryAfter.trim():'',seconds=/^\d{1,8}$/.test(raw)?Number(raw)*1000:raw?Date.parse(raw)-now:0;
 return Math.max(Math.min(1800000,Math.max(0,Number.isFinite(seconds)?seconds:0)),Math.min(60000,1000*2**Math.min(6,Math.max(0,attempt-1))));
}
// QoE remains transient, separate from watch history. No Reel/user IDs.
function reelQoeNetwork(connection,sample,now){
 const policy=reelPreloadPolicy(connection,sample,now);
 if(policy.low)return 'slow';if(policy.depth===2)return 'fast';
 return connection?.effectiveType||connection?.downlink>0||sample&&now-sample.at<=45000?'normal':'unknown';
}
function reelQoeNew(quality,network,now,selectedAt=now){
 return {quality,network,started:Math.min(now,Math.max(now-30000,selectedAt)),first:null,stalls:0,stallMs:0,stallAt:null,frames:0,dropped:0,lastFrames:null,lastDropped:null}
}
function reelQoeFrame(s,now){if(s&&s.first===null)s.first=Math.max(0,Math.min(30000,Math.round(now-s.started)))}
function reelQoeTick(s,now,eligible,buffering,quality){
 if(!s)return;
 if(s.stallAt!==null&&(!eligible||!buffering)){s.stallMs=Math.min(600000,s.stallMs+Math.max(0,Math.min(30000,now-s.stallAt)));s.stallAt=null}
 if(eligible&&buffering&&s.stallAt===null&&s.stalls<20){s.stalls++;s.stallAt=now}
 const total=quality?.totalVideoFrames,dropped=quality?.droppedVideoFrames;
 if(Number.isFinite(total)&&Number.isFinite(dropped)&&total>=0&&dropped>=0){
  if(eligible&&s.lastFrames!==null&&total>=s.lastFrames&&dropped>=s.lastDropped){
   const delta=Math.min(72000-s.frames,Math.max(0,total-s.lastFrames));s.frames+=delta;s.dropped+=Math.min(delta,Math.max(0,dropped-s.lastDropped))
  }
  s.lastFrames=total;s.lastDropped=dropped
 }
}
function reelQoeRow(s,now){
 reelQoeTick(s,now,false,false,null);
 return {quality:s.quality,network:s.network,plays:1,first_frames:s.first===null?0:1,ttff_ms:s.first??0,stalls:s.stalls,stall_ms:Math.round(s.stallMs),frames:Math.round(s.frames),dropped:Math.round(s.dropped)}
}
function reelQoeMerge(a,b){
 if(!a)return {...b};const out={...a};
 for(const k of ['plays','first_frames','ttff_ms','stalls','stall_ms','frames','dropped'])out[k]+=b[k];
 return out
}
function createReelWatchQueue({send,now=Date.now,online=()=>true,same=()=>true,persist=()=>{},report=()=>{},initial=[]}){
 const pending=new Map();let running=false,blockedUntil=0,disposed=false;
 const eventKey=e=>e.action+':'+e.body.session;
 function validEvent(e){
  const b=e?.body;if(e?.action==='p_reel_events')return !!b&&typeof b.session==='string'&&/^[a-f0-9]{32}$/.test(b.session)&&Number.isInteger(b.generation)&&b.generation>=0&&b.generation<=4294967295&&Array.isArray(b.rows)&&b.rows.length>0&&b.rows.length<=20&&b.rows.every(r=>r&&typeof r.key==='string'&&/^[a-f0-9]{32}$/.test(r.key)&&typeof r.session==='string'&&/^[a-f0-9]{32}$/.test(r.session)&&typeof r.pk==='string'&&/^[A-Za-z0-9]{11}$/.test(r.pk)&&typeof r.type==='string')&&Number.isFinite(e.created)&&e.created<=now()+1000&&e.created>now()-1800000;if(e?.action==='p_reel_qoe')return !!b&&typeof b.session==='string'&&/^[a-f0-9]{32}$/.test(b.session)&&Number.isInteger(b.generation)&&Array.isArray(b.rows)&&b.rows.length>0&&b.rows.length<=12&&Number.isFinite(e.created)&&e.created>now()-1800000;return !!b&&typeof b.session==='string'&&/^[a-f0-9]{32}$/.test(b.session)&&Number.isInteger(b.generation)&&b.generation>=0&&b.generation<=4294967295&&Number.isFinite(e.created)&&e.created<=now()+1000&&e.created>now()-1800000&&
   (e.action==='p_reel_watch_start'&&typeof b.pk==='string'&&/^[A-Za-z0-9]{11}$/.test(b.pk)||e.action==='p_reel_watch'&&Number.isInteger(b.seq)&&b.seq>=1&&b.seq<=1000&&Number.isInteger(b.watch_ms)&&b.watch_ms>=0&&b.watch_ms<=600000);
 }
 for(const e of (Array.isArray(initial)?initial:[]).slice(0,256)){if(e.action==='p_reel_qoe'||!validEvent(e))continue;pending.set(eventKey(e),{action:e.action,body:{...e.body},created:e.created,attempt:Math.max(0,Math.min(30,Number(e.attempt)||0)),retryAt:Math.min(now()+1800000,Math.max(0,Number(e.retryAt)||0))})}
 function save(){if(!disposed&&same())persist([...pending.values()].filter(e=>e.action!=='p_reel_qoe').map(({action,body,created,attempt,retryAt})=>({action,body,created,attempt,retryAt})))}
 function remove(k,e,reason){if(pending.get(k)!==e)return;pending.delete(k);if(reason){report(reason);e.complete?.(null)}}
 function prune(){for(const [k,e] of pending)if(e.created<=now()-1800000)remove(k,e,'watch event expired');save()}
 function enqueue(action,body,complete){
  if(disposed||!same())return false;const candidate={action,body:{...body},created:now(),attempt:0,retryAt:0,complete};
  if(!validEvent(candidate))return false;
  prune();const k=eventKey(candidate),old=pending.get(k);
  if(old){if(action==='p_reel_events'||action==='p_reel_watch_start'||old.body.seq>=body.seq)return true;candidate.created=old.created;candidate.attempt=old.attempt;candidate.retryAt=old.retryAt}
  else if(pending.size>=256){report('watch queue full; sampling paused for this event');return false}
  pending.set(k,candidate);save();return true;
 }
 async function flush(){
  if(disposed||running||!same()||!online()||now()<blockedUntil)return;
  const due=now();if(![...pending.values()].some(e=>e.created<=due-1800000||e.retryAt<=due&&(e.action!=='p_reel_watch'||!pending.has('p_reel_watch_start:'+e.body.session))))return;
  running=true;
  try{prune();for(let i=0;i<12&&same()&&online()&&!disposed&&now()>=blockedUntil;i++){
   const next=[...pending.entries()].find(([,e])=>e.retryAt<=now()&&(e.action!=='p_reel_watch'||!pending.has('p_reel_watch_start:'+e.body.session)));
   if(!next)break;const [k,e]=next;
   try{
    const data=await send(e.action,e.body);if(disposed||!same())break;
    if(pending.get(k)===e){pending.delete(k);e.complete?.(data)}
    save();
   }catch(ex){
    if(disposed||!same())break;const current=pending.get(k);if(!current)continue;
    if(e.action==='p_reel_qoe'){remove(k,current,null);save();continue}
    if(ex?.status===429||!ex?.status||ex.status>=500){
     current.attempt++;const wait=reelWatchRetryDelay(current.attempt,ex?.retryAfter,now());current.retryAt=now()+wait;
     // The hard per-post/day cap is not a global throttle for unrelated Reels.
     if(ex?.code!=='watch_post_limit')blockedUntil=current.retryAt;
     save();if(ex?.code!=='watch_post_limit')break;
    }else{
     remove(k,current,'watch event rejected ('+ex.status+')');
     if(e.action==='p_reel_watch_start'){const sk='p_reel_watch:'+e.body.session,sample=pending.get(sk);if(sample)remove(sk,sample,'watch start rejected')}
     save();
    }
   }
  }}finally{running=false}
 }
 function retainGeneration(g){for(const [k,e] of pending)if(e.body.generation!==g)remove(k,e,'watch generation changed');save()}
 function dispose(){disposed=true;pending.clear()}
 return {enqueue,flush,retainGeneration,dispose,size:()=>pending.size};
}
let reelWatchChannel=null;
function stopReelWatchChannel(preserve=false){
 const q=reelWatchChannel;reelWatchChannel=null;if(!q)return;clearInterval(q.timer);q.queue.dispose();
 if(!preserve)try{sessionStorage.removeItem(q.storage)}catch(e){console.debug(e)}
}
function reelWatchChannelFor(account,generation){
 if(reelWatchChannel?.account===account&&reelWatchChannel.generation===generation)return reelWatchChannel.queue;
 stopReelWatchChannel();const storage='mpreelwatch:'+account,same=()=>me?.id===account&&accountGeneration===generation;
 let initial=[];try{initial=JSON.parse(sessionStorage.getItem(storage)||'[]')}catch(e){console.debug(e)}
 const queue=createReelWatchQueue({initial,same,online:()=>navigator.onLine!==false,persist:items=>{try{if(items.length)sessionStorage.setItem(storage,JSON.stringify(items));else sessionStorage.removeItem(storage)}catch(e){console.debug('Reel watch checkpoint unavailable',e)}},report:reason=>console.warn('Reel watch queue:',reason),
 send:async(action,body)=>{
  if(!same())throw Object.assign(Error('Account changed'),{status:409});
  const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),15000);
  try{
   const r=await fetch('api.php?a='+action,{method:'POST',credentials:'same-origin',cache:'no-store',keepalive:d.hidden===true,signal:controller.signal,headers:{'X-Req':'1','X-Posts-Account':String(account),'X-Mayuric-Account':String(account),'Content-Type':'application/json'},body:JSON.stringify(body)});
   if(!same())throw Object.assign(Error('Account changed'),{status:409});
   let data;try{data=await r.json()}catch(e){if(r.ok)throw e;data={}}
   if(!r.ok)throw Object.assign(Error('Watch request failed'),{status:r.status,code:data.code,retryAfter:r.headers.get('Retry-After')});
   return data;
  }finally{clearTimeout(timeout)}
 }});
 reelWatchChannel={account,generation,storage,queue,timer:setInterval(()=>{if(!same()){stopReelWatchChannel();return}if(queue.size())queue.flush()},1000)};
 return queue;
}

// Independent pointer state machine: preserve native vertical scrolling.
function createReelGesture({active,single,double,hold,release,gesture=()=>{},now=()=>performance.now(),schedule=(fn,ms)=>setTimeout(fn,ms),unschedule=id=>clearTimeout(id)}){
 let pointer=null,tap=null,holdTimer=null,tapTimer=null;
 function clearTap(){if(tapTimer!==null)unschedule(tapTimer);tapTimer=null;tap=null}
 function clearHold(){if(holdTimer!==null)unschedule(holdTimer);holdTimer=null}
 function cancel(resume=false){clearTap();clearHold();const old=pointer;pointer=null;if(old?.held)release(old.resume,resume&&active())}
 function down(e){
  if(e.isPrimary===false){cancel(true);return}
  if(e.button!==0||!active())return;
  if(pointer)cancel(true);
  const p=pointer={id:e.pointerId,x:e.clientX,y:e.clientY,time:now(),held:false,resume:false};
  holdTimer=schedule(()=>{holdTimer=null;if(pointer!==p||!active())return;clearTap();p.held=true;p.resume=hold()===true},250);
 }
 function move(e){if(pointer?.id===e.pointerId&&Math.hypot(e.clientX-pointer.x,e.clientY-pointer.y)>12)cancel(true)}
 function up(e){
  const p=pointer;if(!p||p.id!==e.pointerId)return;clearHold();pointer=null;
  if(!active()){clearTap();if(p.held)release(p.resume,false);return}
  if(Math.hypot(e.clientX-p.x,e.clientY-p.y)>12){clearTap();if(p.held)release(p.resume,true);return}
  gesture();
  if(p.held){release(p.resume,true);return}
  if(now()-p.time>=250){clearTap();return}
  const hit={x:e.clientX,y:e.clientY,time:now()};
  if(tap&&hit.time-tap.time<=250&&Math.hypot(hit.x-tap.x,hit.y-tap.y)<=72){clearTap();double(hit);return}
  if(tap){clearTap();if(active())single()}
  tap=hit;tapTimer=schedule(()=>{tapTimer=null;tap=null;if(active())single()},250)
 }
 return {down,move,up,cancel};
}
function reelSoundRead(account,storage){try{return storage().getItem('mpreelsound:'+account)==='on'}catch{return false}}
function reelSoundWrite(account,on,storage){try{storage().setItem('mpreelsound:'+account,on?'on':'off')}catch{}}
function reelCaptionTracks(v){return Array.from(v?.textTracks||[]).filter(t=>t.kind==='captions'||t.kind==='subtitles')}
function reelApplyCaptions(v,on){const tracks=reelCaptionTracks(v);const chosen=tracks.find(t=>t.mode==='showing')||tracks[0];for(const t of tracks)t.mode=on&&t===chosen?'showing':'disabled';return tracks.length}
async function copyShareUrl(url,fallback){try{if(!navigator.clipboard?.writeText)throw Error('Clipboard unavailable');await navigator.clipboard.writeText(url);return true}catch(e){if(fallback){fallback();return false}throw e}}

// Route and history data carry only an opaque key and a bounded playback checkpoint.
function reelFeedChoice(raw){return ['for_you','following','friends'].includes(raw)?raw:'for_you'}
function reelFeedRead(account,storage){try{return reelFeedChoice(storage().getItem('mpreelfeed:'+account))}catch{return 'for_you'}}
function reelFeedWrite(account,feed,storage){try{storage().setItem('mpreelfeed:'+account,reelFeedChoice(feed))}catch{}}
function reelRouteKey(hash){if(hash==='#/reels')return null;const m=/^#\/reels\/([A-Za-z0-9]{11})(?:\/([1-9]\d{0,18})|\/profile|\/explore\/[a-f0-9]{32})?$/.exec(hash);return m?m[1]:undefined}
function reelRouteComment(hash){const m=/^#\/reels\/[A-Za-z0-9]{11}\/([1-9]\d{0,18})$/.exec(hash);return m?m[1]:null}
function reelReturnState(state,route,account,generation,now){
 const r=state?.mpReelReturn;if(!r||r.route!==route||r.account!==account||r.generation!==generation||typeof r.pk!=='string'||!/^[A-Za-z0-9]{11}$/.test(r.pk)||!Number.isFinite(r.time)||r.time<0||r.time>120||typeof r.paused!=='boolean'||!Number.isFinite(r.saved)||r.saved>now||now-r.saved>1800000)return null;
 return {pk:r.pk,time:r.time,paused:r.paused};
}
function reelHistoryPatch(state,patch){return {...(state&&typeof state==='object'?state:{}),...patch}}
function reelLink(pk){return typeof pk==='string'&&/^[A-Za-z0-9]{11}$/.test(pk)?'#/reels/'+pk:null}
function reelPublicUrl(pk){if(!reelLink(pk))throw Error('Invalid Reel link');const url=new URL('r.php',location.href);url.searchParams.set('pk',pk);return url.href}

// Choose the actual nearest card after viewport or slide height changes.
// A browser can report paused=false and HAVE_ENOUGH_DATA while its media
// clock is frozen (including a stuck loop seek). Observe real progress,
// never synthesize watch time, and allow at most one reload per activation.
// Explicit user seeks and restored positions share a bounded settlement policy.
function reelSeekTarget(time,duration){return Number.isFinite(time)&&Number.isFinite(duration)&&duration>0?Math.max(0,Math.min(time,Math.max(0,duration-.05))):null}
// Disable native looping while seeking: a pending loop rewind can override a paused seek.
function reelApplySeek(video,time){video.loop=false;video.currentTime=time}
function reelSeekStatus(intent,video,now){
 if(!intent)return 'idle';
 if(video.readyState>=2&&!video.seeking&&Math.abs(video.currentTime-intent.time)<=.15)return 'settled';
 return now-intent.started>=2500?'timeout':'pending';
}
function reelClockProbe(state,position,now,eligible){
 if(!eligible||!Number.isFinite(position)||!Number.isFinite(now))return {state:null,stalled:false};
 if(!state||Math.abs(position-state.position)>=.01||now<state.since||now-state.last>1000)return {state:{position,since:now,last:now},stalled:false};
 return {state:{position:state.position,since:state.since,last:now},stalled:now-state.since>=2500};
}
// Four reusable media elements per Reel route. Ownership is explicit; a caller
// must clear sources, detach listeners and release an owner before reassignment.
// Reuse the tiny, server-reencoded poster PNG; reject arbitrary image URLs.
function reelPreviewData(p,m){
 const value=m?.lqip;
 return !Number(p?.sensitive)&&typeof value==='string'&&value.length<=600&&/^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/.test(value)?value:null
}
function reelFrameReady(x,v,token,alive){
 return !!x&&alive&&x.video===v&&x.sourceStarted===token&&Number.isFinite(token)&&v.readyState>=2&&!v.error&&v.hasAttribute('src')&&!x.restore&&!x.seekIntent
}
function createReelVideoPool(make,limit=4){
 const all=[],free=[],owners=new Map();
 return Object.freeze({
  acquire(owner){if(owners.has(owner))return owners.get(owner);let v=free.pop();if(!v){if(all.length>=limit)return null;v=make();all.push(v)}owners.set(owner,v);return v},
  release(owner){const v=owners.get(owner);if(!v)return false;owners.delete(owner);free.push(v);return true},
  get size(){return all.length},get count(){return owners.size}
 });
}
function reelPoolVictim(entries,current,wanted){
 // Prefer the furthest entry outside previous/current/next/next+1.
 return entries.map((x,i)=>({x,i})).filter(({x,i})=>x.video&&i!==current&&x!==wanted)
  .sort((a,b)=>Number(a.i>=current-1&&a.i<=current+2)-Number(b.i>=current-1&&b.i<=current+2)||Math.abs(b.i-current)-Math.abs(a.i-current))[0]?.x||null;
}
// Keep seven rich cards around the selected slot; lightweight snap anchors
// retain the geometry of detached cards and allow backward/fast scrolling.
function reelVirtualWindow(length,center){const start=Math.max(0,Math.min(Math.max(0,length-7),Math.max(0,center-3)));return [start,Math.min(length,start+7)]}
function reelObservedSlot(records,lookup){let slot=null,best=.6;for(const r of records){if(!r.isIntersecting||r.intersectionRatio<best)continue;const n=lookup(r.target);if(Number.isInteger(n)&&n>=0){slot=n;best=r.intersectionRatio}}return slot}
function reelFailureDecision({active,hidden,blocked,manual,attempts,hasNext,consecutive}){
 if(!active||hidden||blocked||manual)return 'defer';
 if(attempts<1)return 'retry';
 return hasNext&&consecutive<3?'skip':'stop';
}
function reelProgressPaintDue(last,now,force=false){return force||!Number.isFinite(last)||now<last||now-last>=200}
// A scroll frame can select an already visible snap without waiting for a
// later IntersectionObserver delivery. Verify actual geometry before switching.
function reelSnapSlot(scroller,entries,endCard){
 const h=scroller.clientHeight,count=entries.length+(endCard?1:0);if(!h||!count)return null;
 const index=Math.max(0,Math.min(count-1,Math.round(scroller.scrollTop/h)));
 const x=entries[index],el=index===entries.length?endCard:(x.cardEl.isConnected===false?x.placeholder:x.cardEl);
 if(!el)return null;const top=scroller.getBoundingClientRect().top,r=el.getBoundingClientRect();
 const overlap=Math.max(0,Math.min(top+h,r.bottom)-Math.max(top,r.top));
 return r.bottom>r.top&&overlap>=.6*(r.bottom-r.top)?index:null;
}
function reelVisibleSlot(scroller,entries,endCard){
 const top=scroller.getBoundingClientRect().top;let best=0,distance=Infinity;
 for(let i=0;i<entries.length+(endCard?1:0);i++){const el=i===entries.length?endCard:(entries[i].cardEl.isConnected===false&&entries[i].placeholder?entries[i].placeholder:entries[i].cardEl);const dist=Math.abs(el.getBoundingClientRect().top-top);if(dist<distance){distance=dist;best=i}}
 return best;
}

// Character shortcuts are active only on the focused Reel surface, never on
// native controls, editable content, another route, or an open modal.
function reelShortcut(key,blocked=false){
 if(blocked||typeof key!=='string')return null;
 return ({arrowdown:'next',j:'next',arrowup:'previous',k:'previous',' ':'play',m:'mute',l:'like',c:'comments'})[key.toLowerCase()]||null
}
function reelsView(pane,stamp,cfg,fresh=false){
 d.body.dataset.postRoute='reels';const root=node('section','mp-reels'),header=node('header','mp-reels-head'),title=node('h2','','Reels'),reload=btn('↻',()=>{reelDispose?.();reelsView(pane,stamp,cfg,true)},'mp-icon');reload.setAttribute('aria-label','Refresh reels');const reset=btn('⋯',resetRecommendations,'mp-icon');reset.setAttribute('aria-label','Reels recommendation settings');const actions=node('div','mp-actions'),quality=btn('Auto',qualityMenu,'mp-reel-quality');quality.setAttribute('aria-label','Reel video quality');const wellbeingButton=btn('◷',wellbeingSettings,'mp-icon');wellbeingButton.setAttribute('aria-label','Reel wellbeing');actions.append(quality,wellbeingButton,reset,reload);header.append(title,actions);const scroller=node('div','mp-reel-scroll'),state=node('p','mp-reel-state','Loading reels…');state.setAttribute('role','status');const announcement=node('p','mp-reel-sr'),help=node('p','mp-reel-sr','Use Up or Down, J or K to change Reel; Space to play or pause, M to mute, L to like, C for comments. Tab moves to controls. Escape closes a dialog.');announcement.setAttribute('role','status');announcement.setAttribute('aria-live','polite');announcement.setAttribute('aria-atomic','true');help.id='mp-reel-shortcuts';scroller.tabIndex=0;scroller.setAttribute('role','region');scroller.setAttribute('aria-label','Reel feed');scroller.setAttribute('aria-describedby',help.id);scroller.setAttribute('aria-keyshortcuts','ArrowUp ArrowDown J K Space M L C');root.append(header,scroller,state,help,announcement);pane.replaceChildren(root);if(!cfg?.reels){state.textContent='Reels are not enabled yet';return}
 let cursor=null,mode='ranked',busy=false,done=false,closed=false,current=-1,muted=true,soundUnlocked=false,started=false,viewTimer=0,frame=0,watchGeneration=null,watchTimer=0,bufferTimer=0,preference='auto',loadBlocked=false,feedAnchor=null,endCard=null;const watchAccount=me?.id,watchAccountGeneration=accountGeneration,routeHash=location.hash,requested=reelRouteKey(routeHash);const feedTab=cfg.reel_tabs&&routeHash==='#/reels'?reelFeedRead(watchAccount,()=>localStorage):'for_you';const social=feedTab!=='for_you',profileContext=/^#\/reels\/[A-Za-z0-9]{11}\/profile$/.test(routeHash);const exploreToken=/^#\/reels\/[A-Za-z0-9]{11}\/explore\/([a-f0-9]{32})$/.exec(routeHash)?.[1]||null;const intent=reelTrafficIntent;reelTrafficIntent=null;const initialTraffic=exploreToken?'explore':profileContext?'profile':social?'following':intent?.pk===requested&&intent.account===watchAccount&&intent.generation===watchAccountGeneration&&Date.now()-intent.at<10000?intent.src:requested?'shared_link':'for_you';let explorePending=!!exploreToken,exploreCursor=exploreToken?exploreToken+':0':null,creatorPending=profileContext,creatorCursor=null,creatorName=null;let returnState=fresh||routeHash==='#/reels'&&(history.state?.mpReelReturn?.feed||'for_you')!==feedTab?null:reelReturnState(history.state,routeHash,watchAccount,watchAccountGeneration,Date.now());const commentBack=!fresh&&(!social||!!returnState)&&history.state?.mpCommentReturn?.route===routeHash&&history.state.mpCommentReturn.account===watchAccount&&valid(history.state.mpCommentReturn.pk)?history.state.mpCommentReturn:null;let initialKey=requested===undefined?undefined:(exploreToken?(commentBack?.pk||returnState?.pk||requested):(requested||commentBack?.pk||returnState?.pk)),initialDone=requested!==undefined&&!initialKey,lastCheckpoint=0;if(fresh)try{history.replaceState(reelHistoryPatch(history.state,{mpReelReturn:null,mpCommentReturn:null}),'',location.href)}catch{}let soundWanted=reelSoundRead(watchAccount,()=>localStorage),captionsWanted=false;try{captionsWanted=localStorage.getItem('mpreelcaptions:'+watchAccount)==='on'}catch{}const entries=[],seen=new Set(),pool=createReelVideoPool(()=>node('video','mp-reel-video')),connection=navigator.connection,watchQueue=reelWatchChannelFor(watchAccount,watchAccountGeneration);const alive=()=>!closed&&epoch===stamp&&root.isConnected&&location.hash===routeHash&&me?.id===watchAccount&&accountGeneration===watchAccountGeneration;
 const wellbeingActive=()=>alive()&&eligible(entries[current]);wellbeingReelActive=wellbeingActive;resetWellbeingClock();getWellbeing();
 let throughput=null,mediaTimingObserver=null,slideObserver=null,consecutiveFailures=0;const qoeRows=new Map();let qoeLastFlush=performance.now(),qoeDebug=null;
 const preloadPolicy=()=>reelPreloadPolicy(connection,throughput,performance.now(),preference,navigator.onLine!==false);
 function switchFeed(value){
  if(!alive()||!cfg.reel_tabs)return;value=reelFeedChoice(value);
  if(value===feedTab&&routeHash==='#/reels')return;
  reelFeedWrite(watchAccount,value,()=>localStorage);
  if(dialog)close();
  if(routeHash!=='#/reels'){location.hash='#/reels';return}
  reelDispose?.();reelsView(pane,stamp,cfg,true)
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
   const eligible=alive()&&x.authorized&&!d.hidden&&!x.pausedByUser()&&!reelSheetBlocks(dialog,v)&&!v.paused&&!v.seeking&&!x.seekIntent&&!x.restore;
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
  if(!cfg.reel_qoe||me?.id!==watchAccount||accountGeneration!==watchAccountGeneration)return;
  // At-most-once attempt: uncertain delivery is dropped rather than counted twice.
  if(watchQueue.enqueue('p_reel_qoe',{session:key(),generation:watchGeneration??0,rows}))watchQueue.flush()
 }
 const resumeSheet=()=>{if(!alive())return;const x=entries[current];if(x&&reelSheetOwns(dialog,x.video)&&!dialog._mpRecoveryBudgetInitialized){dialog._mpRecoveryBudgetInitialized=true;x.recoveryAttempts=0;x.clockProbe=null}sync(true)};
 const slotNode=x=>x.cardEl.isConnected?x.cardEl:x.placeholder;
 const slotIndex=el=>el===endCard?entries.length:entries.findIndex(x=>slotNode(x)===el);
 if(typeof IntersectionObserver==='function')try{slideObserver=new IntersectionObserver(records=>{
  if(!alive()||d.hidden)return;const slot=reelObservedSlot(records,slotIndex);if(slot!==null&&slot===reelSnapSlot(scroller,entries,endCard))sync(false,slot)
 },{root:scroller,threshold:[.6]})}catch{slideObserver=null}
 function virtualize(center){
  const [lo,hi]=reelVirtualWindow(entries.length,Math.max(0,center));
  entries.forEach((x,i)=>{
   const mounted=x.cardEl.isConnected,wanted=i>=lo&&i<hi,selected=i===current;
   if(!selected&&x.cardEl.contains(d.activeElement)&&!dialog)scroller.focus({preventScroll:true});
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
 const checkpointClick=()=>checkpoint(true);root.addEventListener('click',checkpointClick,true);reelSheetLifecycle=resumeSheet;const resizeReels=()=>{if(!alive())return;const x=entries[current];if(x){virtualize(current);scroller.scrollTop+=slotNode(x).getBoundingClientRect().top-scroller.getBoundingClientRect().top}sync(true)};window.addEventListener('resize',resizeReels);
 reelDispose=()=>{if(closed)return;if(wellbeingReelActive===wellbeingActive){wellbeingReelActive=null;resetWellbeingClock()}flushReelEvents();checkpoint(true);for(const x of entries)finishQoe(x);flushQoe();if(reelSheetLifecycle===resumeSheet)reelSheetLifecycle=null;for(const x of entries)flushWatch(x,true);watchQueue.flush();closed=true;slideObserver?.disconnect();slideObserver=null;mediaTimingObserver?.disconnect();mediaTimingObserver=null;throughput=null;clearInterval(watchTimer);clearInterval(bufferTimer);connection?.removeEventListener?.('change',networkChange);window.removeEventListener('pagehide',pagehide);window.removeEventListener('pageshow',pageShow);window.removeEventListener('resize',resizeReels);clearTimeout(viewTimer);cancelAnimationFrame(frame);d.removeEventListener('visibilitychange',visibility);scroller.removeEventListener('scroll',scroll);scroller.removeEventListener('keydown',reelKeydown);root.removeEventListener('click',checkpointClick,true);for(const x of entries)recycleBuffer(x);if(active&&root.contains(active))active=null;entries.length=0;seen.clear();qoeRows.clear()};


 function qualityMenu(){
  sheet('Reel video quality',m=>{
   const selected=entries[current],available=reelRenditions(selected?.available);
   m.append(node('p','mp-pad','Current quality: '+reelQualityLabel(selected?.loaded)+'. '+(available.length===1?'Only '+reelQualityLabel(available[0])+' is available for this Reel. Data saver still limits preloading.':'Available: '+(available.length?available.map(reelQualityLabel).join(', '):'checking')+'. Auto adapts to connection and buffering.')));
   for(const [value,label,short] of [['auto','Auto (recommended)','Auto'],['low','Data saver','Data'],['original','High quality','High']]){
    const b=btn(label,()=>{preference=value;quality.textContent=short;close();const x=entries[current];if(x){x.stallTimes=[];x.stableSince=null;if(x.pending){x.ticket++;x.pending=false;x.pendingKind=null}activate(x,true,true)}maintainBuffers()},'mp-btn');
    b.setAttribute('aria-pressed',String(preference===value));m.append(b)
   }
  });
  dialog?.addEventListener('mp-close',()=>queueMicrotask(()=>sync(true)),{once:true})
 }
 function releaseBuffer(x){
  if(!x)return;finishQoe(x);x.cancelGesture?.();x.ticket=(x.ticket||0)+1;x.authorized=false;x.pending=false;x.pendingKind=null;clearTimeout(x.stallTimer);x.stallTimer=0;x.restore=null;x.seekIntent=null;x.clockProbe=null;x.sourceStarted=null;x.failureSince=null;x.failurePosition=null;x.stableSince=null;x.stallEpisode=false;x.resetFirstFrame?.(true);const v=x.video;if(!v){x.loaded=null;return}v.pause();if(v.hasAttribute('src')){v.removeAttribute('src');v.load()}v.removeAttribute('poster');x.loaded=null;
 }
 function recycleBuffer(x){if(!x)return;resetWatch(x);releaseBuffer(x);const v=x.video;if(!v)return;if(active===v)active=null;x.unbindVideo();pool.release(x)}
 function acquireBuffer(x){if(!x)return null;if(x.video)return x.video;let v=pool.acquire(x);if(!v){const victim=reelPoolVictim(entries,current,x);if(victim){recycleBuffer(victim);victim.prefetchFailed=false;v=pool.acquire(x)}}if(v)x.bindVideo(v);return v}
 function setReelSound(next,remember=false){muted=next;if(remember){soundWanted=!muted;reelSoundWrite(watchAccount,soundWanted,()=>localStorage)}for(const e of entries){if(e.video)e.video.muted=muted;e.paint()}}
 function playActive(x){if(alive()&&entries[current]===x&&x.authorized&&x.video&&!d.hidden&&!reelSheetBlocks(dialog,x.video)&&!x.pausedByUser()&&x.video.hasAttribute('src')&&!x.restore&&!x.seekIntent){x.video.loop=true;x.video.play().catch(()=>{})}}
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
  if(!v||!alive()||entries[current]!==x||d.hidden||dialog||navigator.onLine===false||!x.authorized||x.pending||x.restore||x.seekIntent||x.pausedByUser()||v.paused||v.seeking||v.error)return;
  const buffered=reelBufferedFor(v,1.5);
  if(buffered&&!x.stallEpisode){if(!Number.isFinite(x.stableSince))x.stableSince=now}else x.stableSince=null;
  x.stallTimes=reelRecentStalls(x.stallTimes,now);
  const next=reelAdaptDecision({available:x.available?.filter(q=>!x.failedQualities?.has(q)),loaded:x.loaded,preference,connection,sample:throughput,now,metadata:x.p.reel_sources,stallTimes:x.stallTimes,stableSince:x.stableSince,lastSwitch:x.lastSwitch,active:true,buffered});
  if(next&&next!==x.loaded){x.stallTimes=[];x.stableSince=null;activate(x,true,true,next)}
 }
 function networkChange(){if(!alive())return;maybeAdapt(entries[current]);maintainBuffers()}
 function stall(x){
  if(!x?.video||x.stallTimer||x.stallEpisode||!alive()||entries[current]!==x||!x.authorized||x.pausedByUser()||d.hidden||reelSheetBlocks(dialog,x.video))return;
  x.stableSince=null;x.stallTimer=setTimeout(()=>{
   x.stallTimer=0;const v=x.video;
   if(!alive()||entries[current]!==x||!v||v.paused||v.seeking||v.readyState>=3||d.hidden||x.pending||x.restore||x.seekIntent||x.pausedByUser()||reelSheetBlocks(dialog,v))return;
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
  if(!depth||dialog||!v||v.paused||selected.pending||selected.restore||selected.seekIntent||!reelBufferedFor(v,.5))return;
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
   const reloadFeed=()=>{if(!alive())return;close();reelDispose?.();reelsView(pane,stamp,cfg,true)};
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
  sheet('Reels recommendations',m=>{const text=node('p','mp-pad','Reset your Reel watch-time interests and start fresh. Your likes, follows, hidden posts and existing creator analytics stay unchanged.'),confirm=btn('Reset recommendations',async()=>{confirm.disabled=true;try{const resetResult=await write('p_reel_reset',{});if(!alive())return;watchQueue.retainGeneration(Number(resetResult.generation));for(const x of entries)if(x.watch)x.watch.invalid=true;close();reelDispose?.();reelsView(pane,stamp,cfg,true);toast('Reels recommendations reset')}catch(e){error(e);confirm.disabled=false}},'mp-primary');m.append(text,confirm,btn('Cancel',close))})
 }
 let reelEventRows=[],reelEventTimer=0,reelEventGeneration=null;
 function flushReelEvents(){
  clearTimeout(reelEventTimer);reelEventTimer=0;if(!reelEventRows.length)return;
  const rows=reelEventRows;reelEventRows=[];
  if(me?.id!==watchAccount||accountGeneration!==watchAccountGeneration||watchGeneration!==reelEventGeneration)return;
  if(watchQueue.enqueue('p_reel_events',{session:key(),generation:reelEventGeneration,rows}))watchQueue.flush();
 }
 function logReelEvent(x,type){
  if(!cfg.reel_events||!alive()||!x||!Number.isInteger(watchGeneration))return;
  if(reelEventGeneration!==watchGeneration){reelEventRows=[];clearTimeout(reelEventTimer);reelEventTimer=0;reelEventGeneration=watchGeneration;}
  x.eventSession=x.eventSession||key();reelEventRows.push({key:key(),session:x.eventSession,pk:x.p.pk,type,...(type==='impression'&&typeof x.p.rank_token==='string'&&/^[a-f0-9]{32}$/.test(x.p.rank_token)?{rank_token:x.p.rank_token}:{})});
  if(reelEventRows.length>=20)flushReelEvents();else if(!reelEventTimer)reelEventTimer=setTimeout(flushReelEvents,500);
 }
 function eligibleBeforeSeek(x){return !!x&&alive()&&watchAccount===me?.id&&watchAccountGeneration===accountGeneration&&entries[current]===x&&x.authorized===true&&!!x.video&&!d.hidden&&!dialog&&!x.video.paused&&x.video.readyState>=2}
 function eligible(x){return eligibleBeforeSeek(x)&&!x.video.seeking&&!x.seekIntent&&!x.restore}
 function beginWatch(x){if(x.watch||watchGeneration===null||!eligible(x))return;const w=x.watch={session:x.eventSession||key(),generation:watchGeneration,watch:0,seq:0,queued:0,lastQueued:0,ready:false,invalid:false,position:null,clock:0,duration:0};
  if(!watchQueue.enqueue('p_reel_watch_start',{pk:x.p.pk,session:w.session,generation:w.generation,src:x.traffic||'unknown'},r=>{if(x.watch!==w||w.invalid)return;if(!r){w.invalid=true;return}w.duration=Number(r.duration_ms);w.ready=Number.isFinite(w.duration)&&w.duration>=250&&w.duration<=120000;w.invalid=!w.ready;w.position=null;w.clock=0;if(w.ready){x.eventSession=w.session;logReelEvent(x,'view_start')}})){x.watch=null;return}watchQueue.flush()
 }
 function flushWatch(x,final=false){const w=x?.watch;if(!w?.ready||w.invalid||watchAccount!==me?.id||watchAccountGeneration!==accountGeneration||w.watch-w.queued<250)return;const now=performance.now();if(!final&&now-w.lastQueued<10000)return;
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
  const expected=alive()&&!d.hidden&&x.authorized&&!x.pending&&!x.restore&&!x.seekIntent&&!x.pausedByUser()&&!reelSheetBlocks(dialog,v)&&!v.paused&&!v.ended&&!v.error&&v.readyState>=3&&v.playbackRate>0&&v.hasAttribute('src');
  const probe=reelClockProbe(x.clockProbe,v.currentTime,performance.now(),expected);x.clockProbe=probe.state;
  if(probe.stalled){const m=dialog;if(reelSheetClockNudgeAllowed(m,x,d.hidden)){m._mpReelClockNudged=true;x.clockProbe=null;x.failureSince=null;x.failurePosition=null;x.failurePending=false;const target=Math.min(Math.max(.05,v.currentTime+.08),Math.max(.05,v.duration-.1));resetWatch(x);try{v.pause();seekTo(x,target,true);playActive(x)}catch{x.failurePending=true}return}x.failurePending=true;}
 }
 function recoverPlayback(){
  const x=entries[current];if(!x||!alive())return;
  const v=x.video,now=performance.now();
  const ownedSheet=!!dialog&&reelSheetOwns(dialog,v)&&!reelSheetBlocks(dialog,v);
  const blocked=d.hidden||!!dialog&&!ownedSheet||x.pausedByUser()||x.pending||!!x.seekIntent;
  if(blocked){x.failureSince=null;x.failurePosition=null;return}
  if(v&&x.authorized&&v.hasAttribute('src')){
   const position=v.currentTime;
   if(v.error)x.failurePending=true;
   else if(Number.isFinite(position)&&x.failurePosition!==null&&x.failurePosition!==undefined&&Math.abs(position-x.failurePosition)>.05){x.failureSince=now;x.failurePosition=position;x.failurePending=false;consecutiveFailures=0}
   else {if(!Number.isFinite(x.failureSince)){x.failureSince=now;x.failurePosition=position;x.resumeProbe=false}if(v.paused&&!x.restore&&!v.ended&&v.readyState>=2&&!x.resumeProbe){x.resumeProbe=true;playActive(x)}if(now-x.failureSince>=8000)x.failurePending=true}
  }
  if(!x.failurePending)return;
  const hasNext=current+1<entries.length;
  const action=reelFailureDecision({active:true,hidden:d.hidden,blocked:!!dialog&&(!ownedSheet||(x.recoveryAttempts||0)>=1),manual:x.pausedByUser(),attempts:x.recoveryAttempts||0,hasNext,consecutive:consecutiveFailures});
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
 let reelInteractionBase=interactionState(p),reelSyncTicket=0;Object.assign(p,queuedInteractionState(reelInteractionBase,p.pk,readQueue(me?.id)));const info=node('div','mp-reel-info'),profile=author(p),caption=node('div','mp-reel-caption'),credits=node('div','mp-reel-credits');let expandedCaption=false,creditSignature=null;const captionToggle=btn('more',()=>{expandedCaption=!expandedCaption;paintCaption()},'mp-reel-caption-toggle');captionToggle.setAttribute('aria-label','Expand caption');captionToggle.setAttribute('aria-expanded','false');function paintCaption(){const preview=reelCaptionPreview(p.caption);caption.replaceChildren();linkify(caption,expandedCaption?String(p.caption||''):preview.text);caption.hidden=!p.caption;captionToggle.hidden=!preview.shortened;captionToggle.textContent=expandedCaption?'less':'more';captionToggle.setAttribute('aria-label',expandedCaption?'Collapse caption':'Expand caption');captionToggle.setAttribute('aria-expanded',String(expandedCaption))}const creatorRow=node('div','mp-reel-creator-row'),follow=btn('Follow',followCreator,'mp-reel-follow');const remixButton=btn('Remix',openRemix,'mp-reel-remix');remixButton.hidden=!p.can_quote;creatorRow.append(profile,follow,remixButton);const audioButton=btn('',()=>{logReelEvent(entry,'audio_open');if(p.reel_audio?.id&&cfg.reel_audio){checkpoint(true);location.hash='#/audio/'+encodeURIComponent(p.reel_audio.id);return}sheet('Reel audio',m=>{m.append(node('p','mp-pad',p.reel_audio?.title||p.music?.title||'Original audio'),node('p','mp-pad',p.music?.artist||'Audio from this Reel'));if(p.reel_audio)m.append(node('p','mp-pad',String(p.reel_audio.uses_count)+' public Reel'+(p.reel_audio.uses_count===1?'':'s')),node('p','mp-muted',p.reel_audio.can_reuse?'Creator permits original audio reuse. Audio creation tools are not yet available.':'Audio reuse is unavailable.'))},sheetPlayback);afterDialog()},'mp-reel-audio');info.append(creatorRow,credits,caption,captionToggle,audioButton);function paintCredits(){const signature=JSON.stringify([p.caption,p.collabs,p.music?.title,p.music?.artist,p.reel_audio]);if(signature===creditSignature)return;creditSignature=signature;paintCollaborators(credits,p.collabs);paintCaption();audioButton.textContent='♫ '+(p.reel_audio?.title||p.music?.title||'Original audio')+(p.music?.artist?' · '+p.music.artist:'');audioButton.setAttribute('aria-label','Reel audio: '+(p.reel_audio?.title||p.music?.title||'Original audio'));audioButton.title=p.reel_audio?.title||p.music?.title||'Original audio';let attribution=Q('.mp-reel-audio-attribution',info);if(p.reel_audio?.attribution){if(!attribution){attribution=node('small','mp-muted mp-reel-audio-attribution');audioButton.after(attribution)}attribution.textContent=p.reel_audio.attribution}else attribution?.remove()}profile.addEventListener('click',e=>{if(!e.defaultPrevented)logReelEvent(entry,'profile_open')});if(p.reel_rewatch===true)info.prepend(node('span','mp-reel-rewatch','You have seen these'));const sourceLink=node('a','mp-quote-ref');function paintSource(){sourceLink.hidden=!p.quote;if(p.quote){sourceLink.textContent='Response to @'+p.quote.username;sourceLink.href=reelLink(p.quote.pk)}else sourceLink.removeAttribute('href')}info.append(sourceLink);paintSource();const rail=node('div','mp-reel-rail'),heart=btn('',like,'mp-icon'),comment=btn('',()=>{logReelEvent(entry,'comment_open');comments(p,node('article'),null,sheetPlayback);afterDialog()},'mp-icon'),share=btn('',()=>{logReelEvent(entry,'share_open');sharePost(p,sheetPlayback,entry.eventSession||(entry.eventSession=key()));afterDialog()},'mp-icon'),save=btn('',bookmark,'mp-icon'),sound=btn('',toggleSound,'mp-icon'),details=btn('',reelOptions,'mp-reel-details');details.setAttribute('aria-label','Reel options');feedIcon(details,'dots');let manuallyPaused=resume?.paused===true,holding=false,feedbackTimer=null,burstTimer=null,hintTimer=null;const feedback=node('span','mp-reel-feedback'),burst=node('span','mp-reel-heart-burst','♥'),hint=node('span','mp-reel-volume-hint');feedback.hidden=burst.hidden=hint.hidden=true;feedback.setAttribute('aria-hidden','true');burst.setAttribute('aria-hidden','true');hint.setAttribute('role','status');const progress=node('input','mp-reel-progress');progress.type='range';progress.min='0';progress.max='1000';progress.step='1';progress.value='0';progress.disabled=true;progress.setAttribute('aria-label','Seek reel');const fmt=n=>Math.floor(n/60)+':'+String(Math.floor(n%60)).padStart(2,'0');let lastProgressPaint=null;function paintProgress(force=true){const now=performance.now();if(!reelProgressPaintDue(lastProgressPaint,now,force))return;lastProgressPaint=now;const x=(video&&entry.video===video?entry:null);const valid=!!video&&Number.isFinite(video.duration)&&video.duration>0&&x?.authorized&&!x.pending;progress.disabled=!valid;if(!valid){progress.value='0';progress.removeAttribute('aria-valuetext')}if(valid){const time=x.seekIntent?.time??x.restore?.time??video.currentTime;progress.value=String(Math.round(1000*time/video.duration));progress.setAttribute('aria-valuetext',fmt(time)+' of '+fmt(video.duration))}}progress.oninput=()=>{const x=(video&&entry.video===video?entry:null);if(video&&!progress.disabled&&x)seekTo(x,Number(progress.value)*video.duration/1000)};const playback=btn('▶',()=>{unlockSound();togglePlayback()},'mp-reel-play');playback.setAttribute('aria-label','Play reel');function paintPlayback(){const paused=!video||video.paused;playback.textContent=paused?'▶':'Ⅱ';playback.setAttribute('aria-label',paused?'Play reel':'Pause reel')}function togglePlayback(){if(!gestureActive())return;if(video.paused){manuallyPaused=false;const x=entries[current];if(x.authorized)playActive(x);else activate(x,true,true);showFeedback('▶')}else{manuallyPaused=true;video.loop=false;video.pause();showFeedback('Ⅱ')}paintPlayback()}
 function removeReel(){const at=entries.findIndex(e=>e.cardEl===cardEl);if(at<0)return;const selected=entries[current],removed=entries[at];recycleBuffer(removed);entries.splice(at,1);removeSlot(removed);current=selected&&selected.cardEl!==cardEl?entries.indexOf(selected):-1;clearTimeout(viewTimer);if(!entries.length){state.hidden=done;state.textContent='Loading reels…';if(done)showEnd();else load()}else{if(current>=0){virtualize(current);scroller.scrollTop+=slotNode(entries[current]).getBoundingClientRect().top-scroller.getBoundingClientRect().top}sync(true)}}
 const sheetPlayback={get video(){return video},checkpoint:()=>checkpoint(true),valid:()=>!!video&&alive()&&!d.hidden&&entries[current]?.video===video,cancelGesture:()=>cancelGesture()};
 function reelFeedback(){sheet('Not interested',m=>{const status=node('p','mp-pad','Choose what you want to see less of.');m.append(status);const apply=async(scope,topic)=>{try{const r=await write('p_reel_feedback',{pk:p.pk,scope,...(topic?{topic}:{})});if(!alive()||!m.isConnected)return;m.replaceChildren(node('h2','mp-pad','Preference saved'),node('p','mp-pad','Refresh to apply to your feed.'),btn('Undo',async()=>{try{await write('p_reel_feedback_undo',{undo:r.undo});if(!alive())return;close();toast('Feedback removed')}catch(e){error(e)}}),btn('Apply and refresh',()=>{close();reelDispose?.();reelsView(pane,stamp,cfg,true)},'mp-primary'))}catch(e){error(e)}};m.append(btn('This reel',()=>apply('reel')),btn('This creator',()=>apply('creator')));if(p.reel_audio?.id||p.music)m.append(btn('This audio',()=>apply('audio')));for(const tag of (p.reel_topics||[]).filter(x=>typeof x==='string').slice(0,12))m.append(btn('#'+tag,()=>apply('topic',tag)));},sheetPlayback);afterDialog()}
 function reelWhy(){sheet('Why am I seeing this Reel?',m=>{const status=node('p','mp-pad','Loading recommendation details…');m.append(status);if(!p.rank_token){status.textContent='This Reel was opened outside the ranked feed.';return}get('p_reel_why',{pk:p.pk,rank_token:p.rank_token}).then(r=>{if(!m.isConnected)return;status.textContent='Recommendation factors';const labels={tag:'Topics you engage with',creator:'Creator affinity',audio:'Audio affinity',duration:'Preferred video duration',completion:'Completion performance',watch:'Watch-time performance',replay:'Replay performance',share:'Sharing performance',save:'Saving performance',freshness:'Recently published',creator_quality:'Creator quality estimate'};for(const factor of r.reasons)m.append(node('p','mp-pad',labels[factor]||factor));if(r.exploration)m.append(node('p','mp-pad','Exploration: discovering new content'));if(!r.reasons.length&&!r.exploration)m.append(node('p','mp-pad','No detailed ranking factors available.'))}).catch(e=>{if(m.isConnected)status.textContent=e.message||'Recommendation expired'})},sheetPlayback);afterDialog()}
 async function openRemix(){if(!alive()||entries[current]!==entry||!p.can_quote||remixButton.disabled)return;remixButton.disabled=true;const original=p.pk;try{const fresh=await get('p_reel_get',{pk:original});if(!alive()||entries[current]!==entry)return;p.can_quote=fresh.can_quote===true;paint();if(!p.can_quote)return toast('The creator has turned remixing off');close();await composer({reel:true,source:original})}catch(e){if(alive()&&entries[current]===entry){if(e.status===404){p.can_quote=false;paint();cardEl._mpInteractionSync?.()}error(e)}}finally{remixButton.disabled=false}}
 function reelOptions(){sheet('Reel options',m=>{
  m.classList.add('mp-reel-options');const list=node('div','mp-reel-menu-list');m.append(list);let busy=false;const validMenu=()=>alive()&&m.isConnected&&entries[current]===entry;const session=()=>({reel_session:entry.eventSession||(entry.eventSession=key())});
  function action(label,fn,danger=false){const b=btn(label,fn,'mp-reel-menu-action'+(danger?' mp-reel-menu-danger':''));list.append(b);return b}
  async function mutate(fn,success,creator=false){if(busy||!validMenu())return;busy=true;for(const b of A('button',list))b.disabled=true;try{await fn();if(!alive())return;if(validMenu())close();if(creator){if(routeHash!=='#/reels')location.hash='#/reels';else{reelDispose?.();reelsView(pane,stamp,cfg,true)}}else removeReel();toast(success)}catch(e){if(alive())error(e)}finally{busy=false;if(m.isConnected)for(const b of A('button',list))b.disabled=b.dataset.unavailable==='1'}}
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
   function confirmCreator(block){sheet(block?'Block creator?':'Mute creator?',n=>{n.append(node('p','mp-pad',block?'Block @'+p.username+' and remove their content from your feed? This also removes follows and ends active calls.':'Hide posts and Reels from @'+p.username+' in your feed? This does not block messages.'),btn(block?'Block creator':'Mute creator',async e=>{const b=e.currentTarget;if(b.disabled||!alive()||!n.isConnected||entries[current]!==entry)return;b.disabled=true;try{if(block){const id=Number(p.reel_creator_id);if(!Number.isSafeInteger(id)||id<1)throw Error('Creator unavailable');await write('block',{id})}else await write('p_mute',{username:p.username,on:true});if(!alive())return;if(n.isConnected)close();if(routeHash!=='#/reels')location.hash='#/reels';else{reelDispose?.();reelsView(pane,stamp,cfg,true)}toast(block?'Creator blocked':'Creator muted')}catch(e){if(alive())error(e)}finally{if(n.isConnected)b.disabled=false}},'mp-primary'),btn('Cancel',()=>{if(n.isConnected)close()}))},sheetPlayback);afterDialog()}
   action('Mute creator',()=>confirmCreator(false));if(Number.isSafeInteger(Number(p.reel_creator_id))&&Number(p.reel_creator_id)>0)action('Block creator',()=>confirmCreator(true),true);
   action('Report reel',()=>{sheet('Report reel',n=>{let reporting=false,selected=null;const choices=node('div','mp-pad'),confirm=btn('Submit report',async()=>{if(reporting||!selected||!alive()||!n.isConnected||entries[current]!==entry)return;reporting=true;A('button',n).forEach(b=>b.disabled=true);try{const result=await write('p_report',{pk:p.pk,reason:selected,reel:true,...session()});if(!alive())return;if(!result.reported||!result.hidden)throw Error('Report could not be confirmed');if(n.isConnected)close();removeReel();toast('Report submitted. This Reel is hidden from your recommendations.')}catch(e){if(alive())error(e)}finally{reporting=false;if(n.isConnected)A('button',n).forEach(b=>b.disabled=false)}},'mp-primary');confirm.disabled=true;
    n.append(node('p','mp-pad','Why are you reporting this Reel? Your report is private.'),choices);
    for(const [reason,label] of [['spam','Spam or scam'],['harassment','Bullying or harassment'],['hate_speech','Hate speech'],['violence','Violence'],['dangerous_acts','Dangerous acts'],['nudity','Nudity or sexual content'],['self_harm','Suicide or self-harm'],['misinformation','False information'],['impersonation','Impersonation'],['copyright','Intellectual property'],['other','Something else']]){const choice=btn(label,()=>{selected=reason;for(const item of choices.children)item.setAttribute('aria-pressed',String(item===choice));confirm.disabled=false});choice.setAttribute('aria-pressed','false');choices.append(choice)}
    n.append(node('p','mp-pad mp-muted','Submitting sends this Reel for review and hides it from your recommendations. Reports do not automatically delete content.'),confirm,btn('Cancel',close));},sheetPlayback);afterDialog()},true)
  }else{
   action('Reel insights',()=>reelInsights(p));
   action('Edit caption or cover',()=>{reelCreatorEdit(p,()=>alive()&&entries[current]===entry,async()=>{homeAnchors.clear();cardEl._mpInteractionSync?.();},sheetPlayback);afterDialog()});
   action(p.pinned_at?'Unpin reel':'Pin reel',()=>mutate(()=>write('p_pin',{pk:p.pk,on:!p.pinned_at}),'Reel updated',true));
   function confirmRemoval(archive){sheet(archive?'Archive reel?':'Delete reel?',n=>{let sending=false;n.append(node('p','mp-pad',archive?'Only you can manage this Reel in Archive.':'You can restore this Reel from Recently deleted for 30 days.'),btn(archive?'Archive reel':'Delete reel',async e=>{if(sending||!n.isConnected||!alive()||entries[current]!==entry)return;sending=true;e.currentTarget.disabled=true;try{await write(archive?'p_archive':'p_del',{pk:p.pk,...(archive?{on:true}:{})});if(!alive())return;homeAnchors.clear();if(n.isConnected)close();removeReel();toast(archive?'Reel archived':'Reel deleted')}catch(e){if(alive())error(e)}finally{sending=false;if(n.isConnected)A('button',n).forEach(b=>b.disabled=false)}},'mp-primary'),btn('Cancel',close))},sheetPlayback);afterDialog()}
   action('Archive reel',()=>confirmRemoval(true));action('Delete reel',()=>confirmRemoval(false),true);
   action('Manage post',()=>{close();location.hash='#/p/'+p.pk})
  }
  list.append(link)
 },sheetPlayback);afterDialog()}
 function afterDialog(){dialog?.addEventListener('mp-close',()=>queueMicrotask(()=>{if(!alive()||!cardEl.isConnected)return;cardEl._mpInteractionSync?.();get('p_reel_sources',{pk:p.pk}).catch(e=>{if(alive()&&cardEl.isConnected&&e.status===404)removeReel()})}),{once:true})}
 cardEl._mpInteractionSync=()=>{const ticket=++reelSyncTicket;if(heart.disabled||save.disabled||followBusy){setTimeout(()=>{if(alive()&&cardEl.isConnected&&ticket===reelSyncTicket)cardEl._mpInteractionSync()},300);return}if(!navigator.onLine){Object.assign(p,queuedInteractionState(reelInteractionBase,p.pk,readQueue(me?.id)));paint();return}get('p_reel_get',{pk:p.pk}).then(r=>{if(!alive()||!cardEl.isConnected||ticket!==reelSyncTicket)return;if(heart.disabled||save.disabled||followBusy){cardEl._mpInteractionSync();return}if(Number(r.sensitive)||r.media?.length!==1||Number(r.media[0].kind)!==1){removeReel();return}const oldCover=p.media?.[0]?.cover_rev;Object.assign(p,r);if(oldCover!==p.media[0].cover_rev){const data=reelPreviewData(p,p.media[0]);if(data){preview.src=data;preview.hidden=false;if(video)video.poster=data}else clearPreview();if(entry.authorized)showPoster()}reelInteractionBase=interactionState(r);Object.assign(p,queuedInteractionState(reelInteractionBase,p.pk,readQueue(me?.id)));paint()}).catch(e=>{if(alive()&&cardEl.isConnected&&ticket===reelSyncTicket&&e.status===404)removeReel()})};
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
 function gestureActive(){return !!video&&alive()&&!d.hidden&&!dialog&&entries[current]?.video===video}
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
  video.ontimeupdate=()=>paintProgress(false);const restorePosition=()=>{const x=(video&&entry.video===video?entry:null);if(!x?.restore||entries[current]!==x||!x.authorized||!Number.isFinite(video.duration)||video.duration<=0)return false;const time=x.restore.time;x.restore=null;x.resumeAt=null;const retried=!!x.seekRetry;x.seekRetry=false;seekTo(x,time,retried);return true};video.onloadedmetadata=()=>{restorePosition();paintProgress();reelApplyCaptions(video,captionsWanted)};video.onloadeddata=()=>{const x=(video&&entry.video===video?entry:null);if(!restorePosition()&&x&&entries[current]===x&&x.authorized)playActive(x);revealFirstFrame()};video.onseeked=()=>{if(entries[current]?.video===video){settleSeek();checkpoint(true);revealFirstFrame()}};video.onpause=()=>{paintPlayback();const x=(video&&entry.video===video?entry:null);resetWatch(x);const m=dialog;if(!alive()||entries[current]!==x||!reelSheetResumeAllowed(m,x,d.hidden)||m._mpReelPauseRecovery)return;m._mpReelPauseRecovery=true;requestAnimationFrame(()=>{if(alive()&&dialog===m&&entries[current]===x&&reelSheetResumeAllowed(m,x,d.hidden))playActive(x)})};video.onseeking=()=>{const x=(video&&entry.video===video?entry:null),w=x?.watch;if(w?.position!==null&&w?.ready&&eligibleBeforeSeek(x)&&video.currentTime<w.position&&reelWatchDelta(w.position,video.currentTime,performance.now()-w.clock,w.duration/1000)>0)return;resetWatch(x)};video.onplaying=()=>{const x=entries[current];if(x?.video===video){clearTimeout(x.stallTimer);x.stallTimer=0;x.stallEpisode=false;beginWatch(x)}revealFirstFrame()};video.onwaiting=video.onstalled=()=>stall((video&&entry.video===video?entry:null));video.onplay=()=>{if(!alive()||entries[current]?.video!==video||!entries[current]?.authorized||d.hidden||reelSheetBlocks(dialog,video)||holding||manuallyPaused){video.pause();return}if(active&&active!==video)active.pause();active=video;paintPlayback();beginWatch(entries[current])};video.onerror=()=>{if(!alive()||!video||!video.getAttribute('src'))return;const x=entry;if(entries[current]===x){x.failurePending=true;recoverPlayback()}else{x.prefetchFailed=true;recycleBuffer(x)}};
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
  if(!alive()||!initialDone||!entries.length)return;const slot=reelSheetOwns(dialog,entries[current]?.video)?current:Number.isInteger(observed)?observed:slideObserver&&current>=0?current:reelVisibleSlot(scroller,entries,endCard);if(endCard&&slot>=entries.length){const prev=entries[current];markFastSkip(prev);resetWatch(prev);if(prev){prev.cancelGesture?.();prev.authorized=false;prev.video?.pause()}current=-1;announcement.textContent='You are all caught up';clearTimeout(viewTimer);for(const x of entries)recycleBuffer(x);virtualize(entries.length-1);return}const best=Math.max(0,Math.min(entries.length-1,slot)),changed=best!==current;
  if(changed){const prev=entries[current];markFastSkip(prev);finishQoe(prev);resetWatch(prev);if(prev){prev.cancelGesture?.();prev.authorized=false;prev.video?.pause();if(prev.pending)releaseBuffer(prev)}current=best;announcement.textContent='Reel by @'+entries[current].p.username+(entries[current].p.caption?'. '+reelCaptionPreview(entries[current].p.caption).text:'');entries[current].qoeSelectedAt=performance.now();entries[current].recoveryAttempts=0;entries[current].failurePending=false;entries[current].failedPlayback=false;entries[current].clockProbe=null;entries[current].clockRetried=false;entries[current].seekRetry=false;entries[current].stallTimes=[];entries[current].stableSince=null;entries[current].stallEpisode=false}
  virtualize(current);const x=entries[current];if(changed)quality.title='Current quality: '+reelQualityLabel(x.loaded);if(d.hidden){maintainBuffers();return}if(!acquireBuffer(x))return;
  if(reelSheetBlocks(dialog,x.video)){x.cancelGesture?.();x.video.pause()}else if(!x.failedPlayback&&(changed||force||!x.loaded&&!x.pending&&x.retry.hidden)){if(changed||!x.authorized)activate(x,true);else playActive(x)}
  maintainBuffers();if(changed){clearTimeout(viewTimer);viewTimer=setTimeout(()=>{if(alive()&&!d.hidden&&entries[current]===x&&x.video&&!x.video.paused)record(x.p.pk)},1700)}
  compact();if(current>=entries.length-(cfg.reel_session_adapt?4:3)&&!done&&!loadBlocked){if(cfg.reel_session_adapt){flushWatch(entries[current],true);flushReelEvents()}load()}
 }
 function visibility(){if(d.hidden)pagehide();else if(!entries.length)load();sync(!d.hidden)}function scroll(){if(!frame)frame=requestAnimationFrame(()=>{frame=0;if(!alive()||d.hidden)return;if(!slideObserver){sync();return}const slot=reelSnapSlot(scroller,entries,endCard);if(slot!==null&&slot!==current)sync(false,slot)})}scroller.addEventListener('scroll',scroll,{passive:true});d.addEventListener('visibilitychange',visibility);
 function reelKeydown(e){
  const action=reelShortcut(e.key,!alive()||d.hidden||!!dialog||e.target!==scroller||e.defaultPrevented||e.ctrlKey||e.altKey||e.metaKey||e.shiftKey||e.isComposing||e.repeat||!!Q('#sv,.story-layer,.story-view,.sview,.lock-panel,.sh,.fx,.cl,dialog[open],[aria-modal=true]'));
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
 function unavailableLink(){if(!alive())return;loadBlocked=true;initialDone=true;state.hidden=false;state.replaceChildren(node('span','','This reel is unavailable. '),btn(exploreToken?'Refresh Explore':'Browse Reels',()=>{try{history.replaceState(reelHistoryPatch(history.state,{mpReelReturn:null,mpCommentReturn:null}),'',location.href)}catch{}if(exploreToken){location.hash='#/explore';return}if(routeHash!=='#/reels')location.hash='#/reels';else{reelDispose?.();reelsView(pane,stamp,cfg,true)}}));}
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
   queueMicrotask(()=>{if(!alive())return;sync();if(!done&&entries.length<3)load();const x=entries[current];if(x?.failedPlayback&&entries[current+1]&&consecutiveFailures<3&&!dialog&&!d.hidden&&!x.pausedByUser()){x.failurePending=true;recoverPlayback()}})
  }catch(e){if(alive()){loadBlocked=true;state.hidden=false;state.classList.toggle('mp-reel-load-error',entries.length>0);state.replaceChildren(node('span','','Could not load more. '),btn('Retry',()=>{loadBlocked=false;state.classList.remove('mp-reel-load-error');state.textContent='Loading reels…';state.hidden=entries.length>0;load()}));console.warn(e)}}
  finally{busy=false}
 }load()
}
// REELS END: viewer, watch signals and insights
window.addEventListener('online',()=>reelWatchChannel?.queue.flush());
window.addEventListener('pagehide',()=>reelWatchChannel?.queue.flush());
d.addEventListener('visibilitychange',()=>reelWatchChannel?.queue.flush());
function createMenu(){
 if(!me||!cfg?.enabled||Q('#scomp')||(location.hash||'#/home')!=='#/home')return;
 sheet('Create',m=>{
  m.classList.add('mp-create-menu');const list=node('div','mp-create-options');
  function option(label,description,path,action){const b=btn('',()=>{close();action()},'mp-create-option');const glyph=node('span','mp-create-glyph');glyph.innerHTML=ic(path);glyph.setAttribute('aria-hidden','true');const copy=node('span','mp-create-copy');copy.append(node('strong','',label),node('small','',description));b.append(glyph,copy,node('span','mp-create-chevron','›'));b.setAttribute('aria-label',label);list.append(b)}
  option('Post',publishCurrent(publishJob)?'View your pending upload':'Photos, videos, text or a poll','<rect x="3" y="3" width="18" height="18" rx="4"/><circle cx="9" cy="9" r="1.5"/><path d="m3 17 5-5 4 4 4-6 5 7"/>',()=>composer(undefined,true));
  if(cfg.reels)option('Reel','Share a short video','<rect x="3" y="3" width="18" height="18" rx="4"/><path d="M3 9h18m-13-6 4 6m3-6 4 6m-9 4 5 3-5 3z"/>',()=>composer({reel:true},true));
  option('Story','Share a moment for 24 hours','<circle cx="12" cy="12" r="9" stroke-dasharray="4 3"/><path d="M12 8v8M8 12h8"/>',()=>storyComposer(true));
  m.append(list)
 })
}
function nav(){
 const nav=Q('#nav');if(!nav)return;A('[data-mp-create],.mp-nav,[data-mp-reels]',nav).forEach(b=>b.remove());if(cfg?.reels){const a=node('a',(location.hash==='#/reels'||location.hash.startsWith('#/reels/'))?'on':'');a.href='#/reels';a.dataset.mpReels='1';a.innerHTML=ic('<rect x="3" y="3" width="18" height="18" rx="4"/><path d="M3 9h18m-13-6 4 6m3-6 4 6m-9 4 5 3-5 3z"/>')+'<span>Reels</span>';if(location.hash==='#/reels'||location.hash.startsWith('#/reels/'))a.setAttribute('aria-current','page');Q('a[href="#/search"]',nav)?.before(a)}
 const isHome=(location.hash||'#/home')==='#/home'&&lm==='home',header=isHome?Q('#list .hh'):null;
 if(!header){A('#list .mp-top-create,#list .mp-header-actions').forEach(b=>b.remove());return}
 if(!cfg?.enabled){Q('.mp-top-create',header)?.remove();const fallback=Q('.mp-story-fallback',header);if(fallback)fallback.hidden=false;updateHomeBell();return}
 const fallback=Q('.mp-story-fallback',header);if(fallback)fallback.hidden=true;
 if(!Q('.mp-top-create',header)){const create=btn('＋',createMenu,'mp-top-create');create.dataset.mpCreate='1';create.setAttribute('aria-label','Create');create.setAttribute('aria-haspopup','dialog');const logo=Q('.logo2',header);if(logo)logo.after(create);else header.prepend(create)}
 updateHomeBell();paintPublishing()
}
function searchHistoryClean(rows){return Array.isArray(rows)?[...new Set(rows.filter(x=>typeof x==='string'&&x.trim()===x&&x.length>0&&[...x].length<=80))].slice(0,12):[]}
function searchHistory(id){try{return searchHistoryClean(JSON.parse(localStorage.getItem('mpsearch:'+id)||'[]'))}catch{return []}}
function rememberSearch(id,term){if(!id||id!==me?.id)return;try{localStorage.setItem('mpsearch:'+id,JSON.stringify(searchHistoryClean([term,...searchHistory(id)])))}catch{}}
function search(){const n=epoch,account=me?.id;config().then(c=>{const sr=Q('#sr'),input=Q('#si');if(!c?.enabled||n!==epoch||account!==me?.id||!sr||!input||Q('.mp-search-discovery'))return;
 input.maxLength=80;input.placeholder='Search accounts, posts, Reels, audio or hashtags';const panel=node('section','mp-search-discovery'),tabs=node('div','mp-actions mp-search-tabs'),recent=node('div','mp-search-recent'),trends=node('div','mp-search-trends'),tags=node('div','mp-search-tags'),grid=node('section','mp-search-grid');let mode='people',timer=0,seq=0,last='';const alive=()=>n===epoch&&account===me?.id&&panel.isConnected;
 function choose(term){input.value=term;input.dispatchEvent(new Event('input',{bubbles:true}));input.focus()}
 function save(){const term=input.value.trim();if(term)rememberSearch(account,term)}
 function history(){recent.replaceChildren();const rows=searchHistory(account);if(!rows.length)return;recent.append(node('strong','','Recent searches'),btn('Clear history',()=>{try{localStorage.removeItem('mpsearch:'+account)}catch{}history()}));const chips=node('div','mp-actions');for(const term of rows)chips.append(btn(term,()=>choose(term)));recent.append(chips)}
 const controls=(c.reels?[['people','Accounts'],['reels','Reels'],['audio','Audio'],['tags','Hashtags'],['posts','Posts']]:[['people','People'],['posts','Posts'],['tags','Tags']]).map(([value,label])=>{const b=btn(label,()=>{mode=value;save();update(true)});tabs.append(b);return [value,b]});panel.append(tabs,recent,trends,tags,grid);sr.after(panel);
 async function loadList(term,ticket,target,kind){let cursor=null,busy=false;const list=node('div','mp-search-result-list'),more=btn('Load more',()=>load());more.hidden=true;target.replaceChildren(list,more);
 async function load(){if(busy||!alive()||ticket!==seq)return;busy=true;more.disabled=true;try{const r=c.reels?await get('p_reel_search',{mode:kind,q:term,...(cursor?{cursor}:{})}):await get('p_suggest',{q:term.replace(/^#/,'')});if(!alive()||ticket!==seq)return;const rows=c.reels?r.items:r.tags.map(tag=>({tag}));for(const x of rows){const tag=kind==='hashtags',audio=kind==='audio',label=tag?'#'+x.tag:audio?x.title:'@'+x.username+(x.name?' · '+x.name:'')+(Number(x.priv)?' · Private':'');const link=node('a','mp-btn',label);link.href=tag?'#/tag/'+encodeURIComponent(x.tag):audio?'#/audio/'+encodeURIComponent(x.id):'#/u/'+encodeURIComponent(x.username);link.onclick=save;list.append(link)}cursor=r.cursor||null;more.hidden=!cursor;more.textContent='Load more';if(!list.children.length)list.append(node('p','mp-state','No matching '+(kind==='hashtags'?'hashtags':kind)))}catch(e){if(alive()&&ticket===seq){more.textContent='Retry';more.hidden=false}}finally{busy=false;more.disabled=false}}
 await load()}
 function update(force=false){if(!alive())return;const term=input.value.trim(),empty=!term;clearTimeout(timer);const ticket=++seq;if(term!==last&&!force&&term.startsWith('#'))mode='tags';last=term;
 tabs.hidden=empty&&!c.reels;for(const [value,b] of controls){b.classList.toggle('mp-selected',mode===value);b.setAttribute('aria-pressed',String(mode===value))}
 sr.hidden=empty||mode!=='people'||c.reels;recent.hidden=!empty;trends.hidden=!empty;tags.hidden=mode!=='tags';grid.hidden=!empty&&mode==='tags';
 stop();grid.replaceChildren();tags.replaceChildren();
 if(empty){history();if(mode==='audio'&&c.reels){grid.hidden=false;grid.append(btn('Music catalogue',()=>location.hash='#/audio/catalogue'));const body=node('div');grid.append(body);loadList('',ticket,body,'audio');return}if(mode==='tags'){tags.hidden=true;grid.hidden=false}mount(grid,'p_for_you',{},true);return}
 if(mode==='people'&&!c.reels)return;
 if(mode==='tags'){timer=setTimeout(()=>loadList(term,ticket,tags,'hashtags'),250);return}
 if(mode==='audio'||mode==='people'){timer=setTimeout(()=>{if(alive()&&ticket===seq)loadList(term,ticket,grid,mode==='audio'?'audio':'accounts')},250);return}
 if([...term].length<2){grid.append(node('p','mp-state','Enter at least two characters'));return}
 timer=setTimeout(()=>{if(alive()&&ticket===seq){grid.append(node('small','mp-muted',mode==='reels'?'Public Reels from the last 30 days':'Public posts from the last 30 days'));mount(grid,mode==='reels'?'p_reel_search':'p_search_posts',mode==='reels'?{mode:'reels',q:term}:{q:term},true)}},300);
 }
 input.addEventListener('input',()=>update());input.addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();save();update(true)}});sr.addEventListener('click',e=>{if(e.target.closest('a[href^="#/u/"]'))save()});grid.addEventListener('click',e=>{if(e.target.closest('a'))save()});
 trends.append(node('strong','','Trending hashtags · last 7 days'));get('p_search_trending',c.reels?{kind:'reels'}:{}).then(r=>{if(!alive())return;const chips=node('div','mp-actions');for(const item of r.items){const a=node('a','mp-btn','#'+item.tag);a.href='#/tag/'+encodeURIComponent(item.tag);a.onclick=()=>rememberSearch(account,'#'+item.tag);chips.append(a)}trends.append(chips);if(!r.items.length)trends.hidden=true}).catch(()=>{if(alive())trends.hidden=true});update();
 })}

function collectionSheet(p,c,playback=null,changed=()=>{},session=null){const account=me?.id,g=accountGeneration,same=()=>account===me?.id&&g===accountGeneration;
 sheet('Save to collection',m=>{const list=node('div','mp-comments'),form=node('form','mp-pad'),name=field(form,'New collection name');name.maxLength=60;const create=node('button','mp-primary','Create collection');create.type='submit';form.append(create);m.append(list,form);let busy=false,rows=[];const current=()=>same()&&m.isConnected;
 const data=(collection,on)=>({pk:p.pk,collection,on,...(session?{reel_session:session}:{})});
 function updateSaved(value,confirmed){if(!same())return;p.saved=value;changed(confirmed);if(confirmed&&c?.isConnected)refresh(p,c).catch(error)}
 function render(){if(!current())return;list.replaceChildren();if(!rows.length)list.append(node('p','mp-state','Create a private collection for your saved posts.'));for(const x of rows){const pending=readQueue(account).find(z=>!z.failed&&z.action==='p_col_item'&&z.data.pk===p.pk&&z.data.collection===x.ck);let member=pending?pending.data.on:!!Number(x.member);const b=btn('',async()=>{if(busy||!current())return;busy=true;b.disabled=true;create.disabled=true;const prior=member,old=p.saved,next=!member;member=next;paint();if(next)updateSaved(true,false);try{const r=await writeOrQueue('p_col_item',data(x.ck,next));if(!same())return;if(r.queued){x.member=next;toast('Collection change queued')}else{x.member=next;updateSaved(r.result.saved,true)}}catch(e){if(same()){member=prior;updateSaved(old,false);paint();error(e)}}finally{busy=false;if(current()){create.disabled=!navigator.onLine;render()}}});b.dataset.collection=x.ck;const paint=()=>{b.textContent=(member?'✓ ':'＋ ')+x.name;b.setAttribute('aria-label',x.name);b.setAttribute('aria-pressed',String(member))};paint();list.append(b)}}
 async function load(){if(!current())return;create.disabled=!navigator.onLine;list.replaceChildren(node('p','mp-state','Loading collections…'));try{const r=await get('p_collections',{pk:p.pk});if(!current())return;rows=r.items;render()}catch(e){if(current()){list.replaceChildren(node('p','mp-state',navigator.onLine?'Collections unavailable.':'Reconnect to load your private collections.'),btn('Retry collections',load));error(e)}}}
 form.onsubmit=async e=>{e.preventDefault();if(busy||create.disabled||!name.value.trim()||!current())return;busy=true;create.disabled=true;try{const collectionName=name.value.trim(),r=await write('p_col_create',{name:collectionName});if(!same())return;const result=await writeOrQueue('p_col_item',data(r.ck,true));if(!same())return;updateSaved(result.queued?true:result.result.saved,!result.queued);if(current()){name.value='';rows.push({ck:r.ck,name:collectionName,member:1});await load()}}catch(e){if(same())error(e)}finally{busy=false;if(current())create.disabled=!navigator.onLine}};
 const connection=()=>{if(current()&&!busy)create.disabled=!navigator.onLine};window.addEventListener('online',connection);window.addEventListener('offline',connection);m.addEventListener('mp-close',()=>{window.removeEventListener('online',connection);window.removeEventListener('offline',connection)},{once:true});load()
 },playback)
}
function savedPage(){sheet('Saved',m=>{
 m.classList.add('mp-saved-page');const header=Q('.mp-head',m),add=btn('+',()=>editCollection(null),'mp-saved-add');add.setAttribute('aria-label','New collection');header.append(add);
 const filters=node('div','mp-saved-filters'),all=btn('All',()=>{mode='all';selected=null;paint();gridLoad()},'mp-btn'),collections=btn('Collections',()=>{mode='collections';selected=null;paint();gridLoad()},'mp-btn');filters.append(all,collections);
 const title=node('h3','','Collections'),list=node('div','mp-saved-collections'),editor=node('div','mp-saved-editor'),gridTitle=node('h3','','Saved posts'),grid=node('section','mp-saved-grid');m.append(filters,title,list,editor,gridTitle,grid);let items=[],mode='all',selected=null,busy=false;
 function gridLoad(){grid.replaceChildren();grid.hidden=mode==='collections'&&!selected;gridTitle.hidden=grid.hidden;gridTitle.textContent=selected?.name||'Saved posts';if(!grid.hidden)mount(grid,'p_saved',selected?{collection:selected.ck}:{},true)}
 function paint(){all.classList.toggle('mp-selected',mode==='all');collections.classList.toggle('mp-selected',mode==='collections');list.replaceChildren();if(!items.length)list.append(node('p','mp-muted','No collections yet'));for(const x of items){const row=node('div','mp-saved-collection'),open=btn('',()=>{mode='collections';selected=x;paint();gridLoad()},'mp-collection-open'),glyph=node('span','mp-collection-symbol');glyph.innerHTML=ic(feedGlyphs.save);const copy=node('span','mp-collection-copy');copy.append(node('strong','',x.name),node('small','mp-muted','Private'));open.append(glyph,copy);const edit=btn('•••',()=>editCollection(x),'mp-icon');edit.setAttribute('aria-label','Manage '+x.name);row.append(open,edit);list.append(row)}}
 async function load(){try{const data=await get('p_collections');if(!m.isConnected)return;items=data.items;paint()}catch(e){if(m.isConnected){list.replaceChildren(btn('Retry collections',load));error(e)}}}
 function editCollection(x){editor.replaceChildren();const input=field(editor,x?'Collection name':'New collection','text',x?.name||'');const save=btn(x?'Rename':'Create',async()=>{if(busy||!input.value.trim())return;busy=true;save.disabled=true;try{await write(x?'p_col_rename':'p_col_create',x?{collection:x.ck,name:input.value}:{name:input.value});if(!m.isConnected)return;editor.replaceChildren();if(x&&selected?.ck===x.ck)selected={...x,name:input.value};await load();gridLoad()}catch(e){error(e)}finally{busy=false;save.disabled=false}},'mp-primary');editor.append(save,btn('Cancel',()=>editor.replaceChildren()));if(x)editor.append(btn('Delete collection',()=>{editor.replaceChildren(node('p','','Delete this collection? Saved posts will stay saved.'));editor.append(btn('Delete',async()=>{if(busy)return;busy=true;try{await write('p_col_del',{collection:x.ck});if(!m.isConnected)return;selected=null;editor.replaceChildren();await load();gridLoad()}catch(e){error(e)}finally{busy=false}}),btn('Cancel',()=>editor.replaceChildren()))}));input.focus()}
 paint();gridLoad();load()
})}
function savedCollections(root,show){const controls=node('div','mp-actions'),grid=node('div');root.replaceChildren(controls,grid);const load=async()=>{try{const r=await get('p_collections');if(!controls.isConnected)return;controls.replaceChildren(btn('All saved',()=>show('p_saved',{})));for(const x of r.items){const b=btn(x.name,()=>{grid.replaceChildren();mount(grid,'p_saved',{collection:x.ck},true)});controls.append(b,btn('•••',()=>sheet(x.name,m=>{const name=field(m,'Collection name','text',x.name);m.append(btn('Rename',async()=>{try{await write('p_col_rename',{collection:x.ck,name:name.value});close();load()}catch(e){error(e)}}),btn('Delete collection',()=>ask('Delete collection?','Your saved posts will stay saved.',async()=>{await write('p_col_del',{collection:x.ck});if(root.isConnected)savedCollections(root,show)})))}),'mp-icon'))}controls.append(btn('＋ New',()=>sheet('New collection',m=>{const name=field(m,'Name');m.append(btn('Create',async()=>{try{await write('p_col_create',{name:name.value});close();load()}catch(e){error(e)}},'mp-primary'))})))}catch(e){controls.replaceChildren(btn('Retry collections',load));error(e)}};load();mount(grid,'p_saved',{},true)}
let postAudio=null,postAudioTimer=0,postAudioButton=null;
function stopPostAudio(){clearInterval(postAudioTimer);if(postAudio){postAudio.pause();postAudio.removeAttribute('src');postAudio.load();postAudio=null}if(postAudioButton){postAudioButton.setAttribute('aria-pressed','false');postAudioButton=null}}
function playPostAudio(track,b,loop=true){if(postAudioButton===b){stopPostAudio();return}if(!track||!/^l:[A-Za-z0-9_-][A-Za-z0-9_.-]{0,55}\.(mp3|m4a|aac|ogg|wav)$/i.test(track.id))return toast('Track unavailable');stopPostAudio();if(active)active.muted=true;const a=new Audio('music/'+encodeURIComponent(track.id.slice(2)));postAudio=a;postAudioButton=b;b.setAttribute('aria-pressed','true');const start=Math.max(0,Number(track.start)||0);let segment=0;a.preload='metadata';a.onloadedmetadata=()=>{if(postAudio!==a)return;segment=Math.min(start,Math.max(0,a.duration-.1));a.currentTime=segment};a.onended=()=>{if(postAudio!==a)return;if(loop){a.currentTime=segment;a.play().catch(e=>{stopPostAudio();error(e)})}else stopPostAudio()};a.onerror=()=>{if(postAudio===a){stopPostAudio();toast('Track unavailable')}};postAudioTimer=setInterval(()=>{if(postAudio!==a)return;if(!b.isConnected||d.hidden){stopPostAudio();return}if(a.currentTime>=segment+15){if(loop)a.currentTime=segment;else stopPostAudio()}},250);a.play().catch(e=>{if(postAudio===a){stopPostAudio();error(e)}})}
function audioPage(pane,stamp,raw,c){
 d.body.dataset.postRoute='page';pane.scrollTop=0;const root=node('section','mp-page mp-audio-page'),header=node('header','mp-head mp-viewer-head'),body=node('div','mp-pad');header.append(btn('‹ Back',()=>history.length>1?history.back():location.replace('#/reels')),node('h2','','Audio'));root.append(header,body);pane.replaceChildren(root);const account=me?.id,g=accountGeneration,current=()=>root.isConnected&&epoch===stamp&&me?.id===account&&g===accountGeneration;
 let id;try{id=decodeURIComponent(raw||'')}catch{id=''};const validKey=/^(?:original:[A-Za-z0-9]{11}|catalogue:l:[A-Za-z0-9_-][A-Za-z0-9_.-]{0,55}\.(?:mp3|m4a|aac|ogg|wav))$/i;
 if(!c?.reels||!c.reel_audio||id!=='saved'&&id!=='catalogue'&&!validKey.test(id)){body.append(node('p','mp-state','Audio unavailable'));return}
 const status=node('p','mp-state','Loading audio…');body.append(status);
 if(id==='catalogue'){
  const controls=node('div','mp-actions'),results=node('div'),search=node('input'),mode=node('select');search.type='search';search.maxLength=80;search.placeholder='Search track titles';search.setAttribute('aria-label','Search track titles');mode.setAttribute('aria-label','Catalogue filter');for(const [value,title] of [['trending','Trending (7 days)'],['all','All tracks'],['saved','Saved music']]){const o=node('option','',title);o.value=value;mode.append(o)}let timer,ticket=0;const load=async()=>{const seq=++ticket;results.replaceChildren(node('p','mp-state','Loading music…'));try{const r=await get('p_audio_catalogue',{q:search.value.trim(),mode:mode.value});if(!current()||seq!==ticket)return;results.replaceChildren();for(const item of r.items){const row=node('div','mp-pad'),link=node('a','mp-link',item.title+' · '+item.artist);link.href='#/audio/'+encodeURIComponent(item.audio_id);const preview=btn('Preview',()=>playPostAudio(item,preview,false));preview.setAttribute('aria-pressed','false');row.append(link,node('p','mp-muted',item.attribution),node('p','mp-muted',item.recent_uses+' public Reels in 7 days'),preview);results.append(row)}if(!r.items.length)results.append(node('p','mp-state','No approved tracks available'))}catch(e){if(current()&&seq===ticket)results.replaceChildren(node('p','mp-state','Music catalogue unavailable'),btn('Retry',load))}};
  search.oninput=()=>{stopPostAudio();clearTimeout(timer);++ticket;timer=setTimeout(load,300)};mode.onchange=()=>{stopPostAudio();clearTimeout(timer);load()};controls.append(search,mode,btn('Saved audio',()=>location.hash='#/audio/saved'));body.replaceChildren(controls,results);load();return
 }
 if(id==='saved'){get('p_audio_saved').then(r=>{if(!current())return;body.replaceChildren(node('h3','','Saved audio'),btn('Music catalogue',()=>location.hash='#/audio/catalogue'));for(const item of r.items){const a=node('a','mp-link',item.title+' · '+item.uses_count+' Reels');a.href='#/audio/'+encodeURIComponent(item.id);body.append(node('p','', ''),a)}if(!r.items.length)body.append(node('p','mp-state','No available saved audio'))}).catch(()=>{if(current())status.textContent='Audio unavailable'});return}
 let cursor=null,busy=false,meta=null;const grid=node('div','mp-grid'),more=btn('Load more',()=>load());more.hidden=true;
 async function load(){if(busy||!current())return;busy=true;more.disabled=true;try{const r=await get('p_audio_get',{id,...(cursor?{before:cursor}:{})});if(!current())return;if(!meta){meta=r.audio;body.replaceChildren(node('h3','',meta.title),node('p','mp-muted',meta.creator?(meta.kind==='original'?'@':'')+meta.creator:''),node('p','',meta.uses_count+' public Reel'+(meta.uses_count===1?'':'s')));const save=btn(meta.saved?'Unsave audio':'Save audio',async()=>{save.disabled=true;try{const result=await write('p_audio_save',{id,on:!meta.saved});if(!current())return;meta.saved=result.saved;save.textContent=meta.saved?'Unsave audio':'Save audio'}catch(e){if(current())error(e)}finally{if(current())save.disabled=false}}),use=btn('Use this audio',()=>{if(!meta.can_reuse)return;composer(meta.kind==='catalogue'?{reel:true,catalogue:id.slice(10)}:{reel:true,audio:id.slice(9)})},'mp-primary'),saved=btn('Saved audio',()=>location.hash='#/audio/saved');use.disabled=!meta.can_reuse;body.append(save,use,saved,btn('Music catalogue',()=>location.hash='#/audio/catalogue'));if(meta.kind==='catalogue'){const preview=btn('Preview',()=>playPostAudio({id:id.slice(10)},preview,false));preview.setAttribute('aria-pressed','false');body.append(node('p','mp-muted',meta.attribution||''),preview)}if(use.disabled)body.append(node('p','mp-muted','Audio reuse unavailable.'));body.append(grid,more)}
  for(const p of r.items){const a=tile(p);a.href=reelLink(p.pk);markReelTraffic(a,p.pk,'audio');grid.append(a)}cursor=r.before;more.hidden=!cursor;if(!grid.children.length)grid.append(node('p','mp-state','No public Reels using this audio'))
 }catch(e){if(current()){body.replaceChildren(node('p','mp-state','Audio unavailable'),btn('Retry',()=>{meta=null;cursor=null;grid.replaceChildren();load()}))}}finally{busy=false;more.disabled=false}}
 load()
}
// Decode only an authorized bounded source in the browser; store mono PCM WAV,
// never the source video or a public storage path. No FFmpeg requirement.
async function loadOriginalAudio(pk,account,signal){
 const response=await fetch('api.php?a=p_audio_source&id='+encodeURIComponent('original:'+pk)+'&account='+encodeURIComponent(account),{credentials:'same-origin',cache:'no-store',signal,headers:{'X-Posts-Account':String(account)}});
 if(!response.ok)throw Error('Original audio is unavailable or reuse was disabled');const len=Number(response.headers.get('Content-Length'));if(!Number.isSafeInteger(len)||len<1||len>24000000)throw Error('Audio source exceeds browser limit');
 const raw=await response.arrayBuffer();if(raw.byteLength!==len)throw Error('Audio source incomplete');const C=window.OfflineAudioContext||window.webkitOfflineAudioContext;if(!C)throw Error('Audio decoding unavailable on this browser');
 const context=new C(1,16000,16000);const decoded=await reelLocalAwait(context.decodeAudioData(raw),signal,30000);if(!decoded.length||decoded.duration>120||decoded.numberOfChannels>8)throw Error('Audio source exceeds limits');
 const count=Math.min(decoded.length,16000*60),out=new ArrayBuffer(44+count*2),v=new DataView(out),str=(at,s)=>{for(let i=0;i<s.length;i++)v.setUint8(at+i,s.charCodeAt(i))};str(0,'RIFF');v.setUint32(4,36+count*2,true);str(8,'WAVE');str(12,'fmt ');v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,1,true);v.setUint32(24,16000,true);v.setUint32(28,32000,true);v.setUint16(32,2,true);v.setUint16(34,16,true);str(36,'data');v.setUint32(40,count*2,true);
 const channels=Array.from({length:decoded.numberOfChannels},(_,i)=>decoded.getChannelData(i));for(let i=0;i<count;i++){const sample=channels.reduce((n,ch)=>n+ch[i],0)/channels.length;v.setInt16(44+i*2,Math.round(Math.max(-1,Math.min(1,sample))*32767),true)}return new Blob([out],{type:'audio/wav'})
}
function musicDetails(root,p){let selected=(typeof p.music==='string'?p.music:p.music?.id)||'',start=Number(p.music?.start??p.music_start)||0;const box=node('div','mp-music-field'),label=node('p','mp-muted','Music · optional 15-second clip'),choose=node('select'),l=node('label','mp-field','Start (seconds)'),offset=node('input');offset.type='number';offset.min=0;offset.max=3600;offset.value=String(start);l.append(offset);const preview=btn('Preview',()=>{const track=tracks.find(t=>t.id===selected);if(track)playPostAudio({...track,start:+offset.value||0},preview,false)},'mp-btn');let tracks=[];choose.disabled=true;choose.setAttribute('aria-label','Post music');const first=node('option','','Loading music…');first.value='';choose.append(first);const credit=node('p','mp-muted');box.append(label,choose,l,preview,credit);root.append(box);preview.disabled=true;offset.disabled=true;
 choose.onchange=()=>{selected=choose.value;credit.textContent=tracks.find(t=>t.id===selected)?.attribution||'';preview.disabled=offset.disabled=!selected;stopPostAudio();root.dispatchEvent(new Event('input'))};offset.onchange=()=>stopPostAudio();get('p_music').then(r=>{if(!box.isConnected)return;tracks=r.tracks;choose.replaceChildren();const none=node('option','','No music');none.value='';choose.append(none);for(const t of tracks){const o=node('option','',t.title+(t.artist?' · '+t.artist:''));o.value=t.id;choose.append(o)}if(selected&&!tracks.some(t=>t.id===selected)){selected='';label.textContent='Previously selected track is no longer available'}else if(!tracks.length)label.textContent='Music library has no available tracks';choose.value=selected;credit.textContent=tracks.find(t=>t.id===selected)?.attribution||'';choose.disabled=!tracks.length;preview.disabled=offset.disabled=!selected}).catch(e=>{console.warn(e);label.textContent='Music library unavailable — existing selection kept'});return ()=>({music:selected,music_start:Math.min(3600,Math.max(0,Math.trunc(+offset.value||0)))})}
function gifToken(body){return /^\[\[gif:(local|giphy):([A-Za-z0-9_-]{1,64})\]\]$/.exec(body||'')}
function commentContent(root,body){if(gifToken(body)){const t=gifToken(body),v=node('div','gif-render mp-comment-gif','Loading GIF…');v.dataset.provider=t[1];v.dataset.gid=t[2];root.append(v)}else linkify(root,body)}
function commentGifPicker(host,onChoose){const existing=Q('.mp-gif-picker',host);if(existing){existing._dispose?.();return}const panel=node('section','mp-gif-picker'),search=node('input'),cats=node('div','mp-actions'),grid=node('div','mp-gif-grid'),state=node('p','mp-muted','Loading GIFs…');search.type='search';search.placeholder='Search GIFs · Hinglish';search.setAttribute('aria-label','Search GIFs');panel.append(search,cats,state,grid);host.append(panel);let ctl=null,timer=0,seq=0,config=null;panel._dispose=()=>{seq++;clearTimeout(timer);ctl?.abort();panel.remove()};let selected='';
 const choose=(provider,id)=>{if(!/^[A-Za-z0-9_-]{1,64}$/.test(id))return;panel._dispose();onChoose('[[gif:'+provider+':'+id+']]')};
 function append(provider,id,src,title){if(!src)return;const b=btn('',()=>choose(provider,id),'mp-gif-tile'),im=node('img');im.src=src;im.alt=title||'GIF';im.loading='lazy';b.setAttribute('aria-label',title||'Select GIF');b.append(im);grid.append(b)}
 async function load(){const n=++seq;ctl?.abort();ctl=new AbortController();grid.replaceChildren();state.textContent='Loading GIFs…';try{config=config||await gifConfig();if(!panel.isConnected||n!==seq)return;const q=hinglishGif(search.value.trim()||selected),words=q.toLowerCase().split(/\s+/).filter(Boolean);for(const item of config.local.filter(x=>!words.length||words.some(w=>JSON.stringify(x).toLowerCase().includes(w))).slice(0,30))if(/^[a-z0-9_-]{1,64}$/.test(item.id))append('local',item.id,'gifs/'+item.id+'.gif',item.title);if(config.key){const r=await gifRequest(config.key,q?'search':'trending',q?{q,limit:24,rating:'pg-13',lang:'en'}:{limit:24,rating:'pg-13'},ctl.signal);if(!panel.isConnected||n!==seq)return;for(const item of r.data||[])append('giphy',item.id,gifSafeUrl(item.images?.fixed_width_small?.url||item.images?.fixed_width?.url),item.title);state.textContent=grid.children.length?'Powered by GIPHY · Local originals':'No matching GIFs'}else state.textContent=grid.children.length?'Local originals':'No matching local GIFs'}catch(e){if(e.name!=='AbortError'&&n===seq&&panel.isConnected){console.warn(e);state.textContent=grid.children.length?'Online GIFs unavailable; local results shown':'GIFs unavailable. Search again to retry.'}}}
 for(const [name,q] of GIF_CATS)cats.append(btn(name,()=>{selected=q;search.value='';load()}));search.oninput=()=>{clearTimeout(timer);timer=setTimeout(load,300)};load()
}
function storyCard(story,root,go){const token=/^\[\[(post|reel):([A-Za-z0-9]{11})\]\]$/.exec(story?.text||'');if(story?.kind!=='txt'||!token)return;const box=Q('.stxt',root);if(!box)return;const reel=token[1]==='reel',pk=token[2],account=me?.id,g=accountGeneration,same=()=>b.isConnected&&account===me?.id&&g===accountGeneration;box.replaceChildren();const b=btn((reel?'Shared reel':'Shared post')+' · Checking…',()=>{},'mp-story-card');b.disabled=true;box.append(b);for(const event of ['pointerdown','pointerup','pointercancel'])b.addEventListener(event,e=>e.stopPropagation());const unavailable=()=>{if(same())b.textContent=reel?"This reel isn't available":"This post isn't available"};(reel?get('p_reel_get',{pk}):get('p_preview',{keys:pk}).then(r=>r.items?.find(x=>x.pk===pk))).then(post=>{if(!same())return;if(!post||post.pk!==pk){unavailable();return}b.disabled=false;b.textContent=(reel?'▶ Reel by @':'▣ Post by @')+post.username+(reel?' · View reel':' · View post');b.onclick=e=>{e.stopPropagation();if(same())go(pk,reel)}}).catch(e=>{console.warn(e);unavailable()})}


// One bounded, account-scoped recording. Keep bytes in the existing private-to-origin
// IndexedDB store, not in the JSON action queue or any service-worker cache.
function voiceDraftRecordValid(r,now=Date.now()){
 return !!r&&valid(r.pk)&&typeof r.key==='string'&&/^[a-f0-9]{32}$/.test(r.key)&&Number.isSafeInteger(r.parent)&&r.parent>=0&&Number.isFinite(r.created)&&r.created<=now+60000&&r.created>=now-86400000&&r.bytes instanceof ArrayBuffer&&r.bytes.byteLength>0&&r.bytes.byteLength<=1000000&&typeof r.mime==='string'&&/^(?:audio|video)\/(?:webm|mp4|ogg)(?:;[a-z0-9=., _-]{1,80})?$/i.test(r.mime);
}
// Atomic transaction transitions also work in browsers without Web Locks.
function voiceDraftTransition(old,mode,value,expected,now=Date.now()){
 const state=old?.state||'draft',leased=state==='queued'&&Number(old?.leaseUntil)>now;
 if(mode==='queue'&&old&&old.key===expected&&!leased&&['draft','failed'].includes(state))return {...old,state:'queued',tries:0,nextAt:now,lease:null,leaseUntil:0,problem:''};
 if(mode==='claim'&&state==='queued'&&!leased&&Number(old.nextAt||0)<=now){
  if(Number(old.tries||0)>=5)return {...old,state:'failed',lease:null,leaseUntil:0,problem:'Retry limit reached'};
  return {...old,tries:Number(old.tries||0)+1,lease:value,leaseUntil:now+90000};
 }
 if(mode==='settle'&&old?.key===expected&&old.lease===value.lease&&state==='queued'){
  if(value.ok)return null;
  const retry=value.retry&&Number(old.tries)<5;
  return {...old,state:retry?'queued':'failed',lease:null,leaseUntil:0,nextAt:retry?now+Math.min(600000,Math.max(5000*2**(old.tries-1),value.delay||0)):0,problem:retry?'':value.problem||'Could not send'};
 }
 return undefined;
}
function voiceRetryPolicy(status,message,retryAfter){
 const delay=/^\d+$/.test(retryAfter||'')?Math.min(600000,Number(retryAfter)*1000):0;
 return {retry:status===0||status===408||status===429&&!/storage limit/i.test(message)||status>=500,delay,problem:status===403?'Voice comments are no longer permitted':status===404?'Post or reply no longer available':status===409?'Comment attempt conflicts with an existing recording':status===429&&/storage limit/i.test(message)?'Voice storage limit reached':'Could not send voice comment'};
}
async function voiceDraftAccess(account,mode,value=null,expected=null,current=()=>true){
 if(!account)throw Error('Account unavailable');
 const db=await dbDraft();if(!current())throw Error('Account changed');
 return new Promise((ok,no)=>{const tx=db.transaction('drafts','readwrite'),s=tx.objectStore('drafts'),storageKey='voice:'+account,r=s.get(storageKey);let result=null;
  r.onsuccess=()=>{if(!current()){tx.abort();return}const old=voiceDraftRecordValid(r.result)?r.result:null;
   if(mode==='get'){result=old;if(r.result&&!old)s.delete(storageKey)}
   else if(mode==='clear'){if(expected!==null&&old?.key===expected&&old.state==='queued'&&Number(old.leaseUntil)>Date.now()){result=false;return}if(expected===null||r.result?.key===expected)s.delete(storageKey);result=true}
   else if(mode==='put'){if(!voiceDraftRecordValid(value)){tx.abort();return}if(old){result=false;return}s.put({...value,state:'draft'},storageKey);result=true}
   else{const next=voiceDraftTransition(old,mode,value,expected);if(next===undefined){result=false;return}if(next===null)s.delete(storageKey);else s.put(next,storageKey);result=mode==='settle'?true:next;}
  };
  tx.oncomplete=()=>ok(result);tx.onerror=tx.onabort=()=>no(tx.error||Error('Voice draft storage unavailable'));
 });
}
const clearVoiceDraft=(account,expected=null)=>voiceDraftAccess(account,'clear',null,expected);
let voiceSyncJob=null,voiceSyncTimer=0;
function voiceCurrent(account,g){return account===me?.id&&g===accountGeneration&&!!cfg?.enabled}
function stopVoiceSync(){clearTimeout(voiceSyncTimer);voiceSyncTimer=0;const job=voiceSyncJob;voiceSyncJob=null;job?.controller.abort()}
function voiceChanged(account,pk,attempt,state){
 if(account!==me?.id)return;const detail={account,pk,attempt,state};window.dispatchEvent(new CustomEvent('mp-voice-change',{detail}));
 try{localStorage.setItem('mpvoice-event:'+account,JSON.stringify({...detail,nonce:key()}))}catch{}
 if(state==='sent'){window.dispatchEvent(new CustomEvent('mp-queue-sync',{detail:pk}));const cardEl=Q('.mp-card[data-pk="'+pk+'"]');if(cardEl?._mpPost)refresh(cardEl._mpPost,cardEl).catch(()=>{})}
}
function scheduleVoiceSync(delay=0){clearTimeout(voiceSyncTimer);voiceSyncTimer=setTimeout(()=>{voiceSyncTimer=0;syncVoiceDraft()},Math.max(0,delay))}
async function uploadVoiceRecord(account,record,signal){
 const form=new FormData();form.append('pk',record.pk);form.append('parent',String(record.parent));form.append('client_key',record.key);form.append('voice',new Blob([record.bytes],{type:record.mime}),'voice');
 const r=await fetch('api.php?a=p_voice_add',{method:'POST',headers:{'X-Req':'1','X-Posts-Account':String(account)},body:form,credentials:'same-origin',cache:'no-store',signal});
 const data=await r.json().catch(()=>null);
 if(!r.ok||!data?.ok)throw Object.assign(Error(data?.error||'Voice upload response unavailable'),{status:r.ok?0:r.status,retryAfter:r.headers.get('Retry-After')});
}
async function syncVoiceDraft(){
 if(voiceSyncJob||!me||!cfg?.enabled||!navigator.onLine||d.hidden)return;
 const account=me.id,g=accountGeneration,current=()=>voiceCurrent(account,g),job={controller:new AbortController()};voiceSyncJob=job;let timeout=0;
 try{
  const lease=key(),record=await voiceDraftAccess(account,'claim',lease,null,current);
  if(!current()||voiceSyncJob!==job)return;
  if(!record||record.state!=='queued'||record.lease!==lease){const saved=await voiceDraftAccess(account,'get',null,null,current);if(!current())return;if(saved?.state==='queued')scheduleVoiceSync(Math.max(1000,Number(saved.leaseUntil||0)-Date.now(),Number(saved.nextAt||0)-Date.now()));else if(saved?.state==='failed')voiceChanged(account,saved.pk,saved.key,'failed');return}
  voiceChanged(account,record.pk,record.key,'sending');timeout=setTimeout(()=>job.controller.abort(),30000);
  let outcome={lease,ok:true};
  try{await uploadVoiceRecord(account,record,job.controller.signal)}catch(e){
   if(!current()||voiceSyncJob!==job)return;
   if(e.status===401||e.status===409&&/Account changed/i.test(e.message)){window.MVPosts?.logout({preservePending:e.status===401});me=null;location.reload();return}
   outcome={lease,ok:false,...voiceRetryPolicy(e.status||0,e.message,e.retryAfter)};
  }
  if(!current()||voiceSyncJob!==job)return;
  if(!await voiceDraftAccess(account,'settle',outcome,record.key,current))return;
  if(outcome.ok){voiceChanged(account,record.pk,record.key,'sent');toast('Voice comment sent')}
  else{const pending=await voiceDraftAccess(account,'get',null,null,current);if(!current()||pending?.key!==record.key)return;voiceChanged(account,record.pk,record.key,pending.state);if(pending.state==='queued')scheduleVoiceSync(Math.max(1000,pending.nextAt-Date.now()));else toast('Voice comment could not sync. Open comments to retry or discard.')}
 }catch(e){if(current()){console.warn('Voice sync unavailable',e);/* An uncertain transaction or storage fault must not cause a tight retry loop. */scheduleVoiceSync(90000)}}finally{clearTimeout(timeout);if(voiceSyncJob===job)voiceSyncJob=null}
}
window.addEventListener('online',()=>scheduleVoiceSync());d.addEventListener('visibilitychange',()=>{if(!d.hidden)scheduleVoiceSync()});
window.addEventListener('storage',e=>{if(!me||e.key!=='mpvoice-event:'+me.id||!e.newValue)return;try{const detail=JSON.parse(e.newValue);if(detail.account!==me.id||!valid(detail.pk)||!/^[a-f0-9]{32}$/.test(detail.attempt)||!['queued','sending','sent','failed','discarded'].includes(detail.state))return;window.dispatchEvent(new CustomEvent('mp-voice-change',{detail}));if(detail.state==='sent'){window.dispatchEvent(new CustomEvent('mp-queue-sync',{detail:detail.pk}));const cardEl=Q('.mp-card[data-pk="'+detail.pk+'"]');if(cardEl?._mpPost)refresh(cardEl._mpPost,cardEl).catch(()=>{})}if(detail.state==='queued'||detail.state==='sending')scheduleVoiceSync(1000)}catch{}});
function voiceCommentRecorder(host,p,thread,onSent){
 const box=node('div','mp-voice-record'),status=node('p','mp-muted','Checking saved recording…'),record=btn('Record voice',start),preview=node('audio'),discard=btn('Discard',discardRecording),send=btn('Send voice',publish,'mp-primary'),otherLink=node('a','mp-link','Open saved recording');preview.controls=true;preview.hidden=discard.hidden=send.hidden=otherLink.hidden=true;record.disabled=true;box.append(status,record,preview,otherLink,discard,send);host.append(box);
 const account=me?.id,generation=accountGeneration,current=()=>account===me?.id&&generation===accountGeneration;
 let stream=null,rec=null,blob=null,url=null,timer=0,closed=false,requesting=false,attempt=null,reply=0,uploading=false,startTime=0,saving=false,persisted=false,recovered=false,syncState='draft';
 function release(){clearInterval(timer);if(stream){stream.getTracks().forEach(t=>t.stop());stream=null}const m=box.closest('dialog');if(m?._mpReelRecording===box){m._mpReelRecording=null;notifyReelSheet()}}
 function reset(){if(uploading||saving)return;if(rec?.state==='recording'){rec.onstop=null;rec.stop()}release();rec=null;blob=null;attempt=null;reply=0;persisted=recovered=false;syncState='draft';send.textContent='Send voice';send.disabled=discard.disabled=false;if(url)URL.revokeObjectURL(url);url=null;preview.pause();preview.removeAttribute('src');preview.load();preview.hidden=discard.hidden=send.hidden=otherLink.hidden=true;record.disabled=false;record.textContent='Record voice';status.textContent='Record up to 30 seconds'}
 async function discardRecording(){if(uploading||saving||!current())return;discard.disabled=true;try{if(attempt){if(!await clearVoiceDraft(account,attempt)){status.textContent='Upload in progress. Review again when it finishes.';return}voiceChanged(account,p.pk,attempt,'discarded')}if(!closed&&current())reset()}catch(e){if(!closed)status.textContent='Could not discard saved recording — retry'}finally{discard.disabled=false}}
 function showPreview(){if(url)URL.revokeObjectURL(url);url=URL.createObjectURL(blob);preview.src=url;preview.hidden=discard.hidden=send.hidden=false;record.disabled=true;otherLink.hidden=true}
 function showSyncState(saved){syncState=saved.state||'draft';const leased=syncState==='queued'&&Number(saved.leaseUntil)>Date.now();send.textContent=syncState==='failed'?'Retry voice':'Send voice';send.disabled=syncState==='queued';discard.disabled=leased;if(syncState==='queued')status.textContent=leased?'Sending voice…':'Voice queued · sends automatically when online';else if(syncState==='failed')status.textContent=(saved.problem||'Could not send')+' · retry or discard';else status.textContent=reply?'Saved voice reply · sends to the original thread':'Saved recording · ready to retry'}
 async function restore(){try{const saved=await voiceDraftAccess(account,'get',null,null,current);if(closed||!current())return;if(!saved){reset();return}attempt=saved.key;reply=saved.parent;persisted=recovered=true;syncState=saved.state||'draft';if(saved.pk!==p.pk){otherLink.href='#/p/'+saved.pk+(reply?'/'+reply:'');otherLink.hidden=discard.hidden=false;status.textContent='A recording is saved for another post. Open it or discard it.';discard.disabled=syncState==='queued'&&Number(saved.leaseUntil)>Date.now();return}if(saved.bytes.byteLength>Number(cfg?.voice_bytes||0)){discard.hidden=false;status.textContent='Saved recording exceeds the current upload limit. Discard it to record again.';return}blob=new Blob([saved.bytes],{type:saved.mime});showPreview();showSyncState(saved);if(syncState==='queued')scheduleVoiceSync()}catch(e){if(!closed&&current()){reset();status.textContent='Voice draft storage unavailable. New recordings may be session-only.'}}}
 const onVoiceChange=async e=>{const event=e.detail;if(closed||!current()||event?.account!==account||event.attempt!==attempt||!persisted)return;if(event.state==='sent'||event.state==='discarded'){uploading=false;reset();return}try{const saved=await voiceDraftAccess(account,'get',null,null,current);if(closed||!current()||attempt!==event.attempt)return;if(saved?.key===attempt){if(saved.pk===p.pk)showSyncState(saved);else discard.disabled=saved.state==='queued'&&Number(saved.leaseUntil)>Date.now()}}catch{}};window.addEventListener('mp-voice-change',onVoiceChange);
 const onHidden=()=>{if(d.hidden&&rec?.state==='recording'){record.disabled=true;rec.stop()}};d.addEventListener('visibilitychange',onHidden);box._dispose=()=>{closed=true;window.removeEventListener('mp-voice-change',onVoiceChange);d.removeEventListener('visibilitychange',onHidden);if(rec?.state==='recording'){rec.onstop=null;rec.stop()}release();if(url)URL.revokeObjectURL(url);preview.pause();preview.removeAttribute('src');preview.load()};
 async function start(){if(closed||!current()||requesting||uploading||saving)return;if(rec?.state==='recording'){record.disabled=true;rec.stop();return}if(!navigator.mediaDevices?.getUserMedia||!window.MediaRecorder)return toast('Voice recording is not supported here');requesting=true;record.disabled=true;const m=box.closest('dialog');if(m?._mpReelPlayback){m._mpReelRecording=box;m._mpReelPlayback.video.pause()}try{stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true}});if(closed||!current()||!box.isConnected){release();return}const mt=['audio/mp4','audio/webm;codecs=opus','audio/webm','audio/ogg;codecs=opus'].find(x=>MediaRecorder.isTypeSupported(x));rec=new MediaRecorder(stream,mt?{mimeType:mt,audioBitsPerSecond:64000}:{audioBitsPerSecond:64000});const chunks=[];let bytes=0;reply=Number(thread()||0);attempt=key();rec.ondataavailable=e=>{if(e.data.size){chunks.push(e.data);bytes+=e.data.size;if(bytes>cfg.voice_bytes&&rec?.state==='recording')rec.stop()}};rec.onerror=e=>{release();reset();error(e.error||Error('Recording failed'))};rec.onstop=async()=>{release();if(closed||!current())return;blob=new Blob(chunks,{type:rec.mimeType||'audio/webm'});rec=null;if(!blob.size||blob.size>cfg.voice_bytes){reset();toast('Recording is empty or too large');return}showPreview();saving=true;send.disabled=discard.disabled=true;status.textContent='Saving recording on this device…';try{const data={pk:p.pk,parent:reply,key:attempt,created:Date.now(),bytes:await blob.arrayBuffer(),mime:blob.type};persisted=await voiceDraftAccess(account,'put',data,null,current);if(!closed&&current())status.textContent=persisted?'Recording saved on this device':'Another recording is saved; this recording is session-only'}catch(e){if(!closed&&current())status.textContent='Storage unavailable — recording is session-only'}finally{saving=false;if(!closed&&current())send.disabled=discard.disabled=false}};rec.start(250);startTime=performance.now();record.disabled=false;record.textContent='Stop';timer=setInterval(()=>{const sec=Math.floor((performance.now()-startTime)/1000);status.textContent='Recording · '+sec+'s / 30s';if(sec>=30&&rec?.state==='recording'){record.disabled=true;rec.stop()}},250)}catch(e){release();if(!closed&&current()){reset();error(Error('Microphone unavailable or permission denied'))}}finally{requesting=false}}
 async function publish(){if(uploading||saving||!blob||closed||!current())return;if(!recovered&&Number(thread()||0)!==reply)return toast('Return to the original reply thread, or discard this recording');if(persisted){if(syncState==='queued')return;saving=true;send.disabled=discard.disabled=true;try{const saved=await voiceDraftAccess(account,'queue',null,attempt,current);if(!current())return;if(!saved){if(!closed){status.textContent='Recording changed in another tab. Reopen comments.';await restore()}return}if(!closed)showSyncState(saved);voiceChanged(account,saved.pk,saved.key,'queued');scheduleVoiceSync()}catch(e){if(!closed&&current())status.textContent='Could not queue recording — retry'}finally{saving=false;if(!closed&&current()&&syncState!=='queued')send.disabled=discard.disabled=false}return}if(!navigator.onLine){status.textContent='Offline · recording is session-only';return}uploading=true;send.disabled=discard.disabled=true;status.textContent='Sending voice…';const sentKey=attempt;try{const form=new FormData();form.append('pk',p.pk);form.append('parent',String(reply));form.append('client_key',sentKey);form.append('voice',blob,'voice');const r=await fetch('api.php?a=p_voice_add',{method:'POST',headers:{'X-Req':'1','X-Posts-Account':String(account)},body:form,credentials:'same-origin',cache:'no-store'});const data=await r.json();if(!current())return;if(r.status===401||(r.status===409&&data.error==='Account changed. Refresh and try again.')){window.MVPosts?.logout({preservePending:r.status===401});me=null;location.reload();return}if(!r.ok||data.error)throw Error(data.error||'Voice comment failed');try{await clearVoiceDraft(account,sentKey)}catch(e){console.warn('Voice receipt cleanup unavailable',e)}uploading=false;if(!closed&&current()){reset();onSent()}}catch(e){if(!closed&&current()){status.textContent=persisted?'Could not send · saved for retry':'Could not send · retry or discard';error(e)}}finally{uploading=false;if(!closed&&current())send.disabled=discard.disabled=false}}
 restore();return box;
}

// Reel comment reading positions are session-only, bounded and scoped to the account epoch.
const reelCommentPositions=new Map();
function reelCommentPositionKey(account,generation,pk){return String(account)+':'+generation+':'+pk}
function reelCommentPositionSave(cache,key,state){
 cache.delete(key);cache.set(key,state);while(cache.size>24)cache.delete(cache.keys().next().value);
}
function commentScrollSnapshot(list){
 const edge=list.getBoundingClientRect().top;
 const row=A('[data-comment-id]',list).find(el=>el.getBoundingClientRect().bottom>edge);
 return {top:Math.max(0,list.scrollTop),anchor:row?.dataset.commentId??null,offset:row?row.getBoundingClientRect().top-edge:0};
}
function commentScrollRestore(list,state){
 const row=state.anchor?A('[data-comment-id]',list).find(el=>el.dataset.commentId===state.anchor):null;
 const top=row?list.scrollTop+row.getBoundingClientRect().top-list.getBoundingClientRect().top-state.offset:state.top;
 list.scrollTop=Math.max(0,Math.min(Math.max(0,list.scrollHeight-list.clientHeight),Number(top)||0));
}
function comments(p,c,focus=null,playback=null){const reel=!!playback,account=me?.id,generation=accountGeneration,positionKey=reelCommentPositionKey(account,generation,p.pk);const remembered=reel&&!focus?reelCommentPositions.get(positionKey):null;
 let parent=0,before=null,attempt=null,sort=remembered?.sort==='new'?'new':'top',loadSeq=0,focused=false,loadedParent=null,loadedSort=null,threadRoot=remembered?.root||0;
 const expanded=new Set(remembered?.expanded||[]);sheet('Comments',m=>{m.classList.add('mp-comment-sheet');if(reel)m.classList.add('mp-reel-comments');m.addEventListener('click',e=>{const link=e.target.closest('a[href^="#/u/"]');if(link&&location.hash){const state=history.state&&typeof history.state==='object'?history.state:{};history.replaceState({...state,mpCommentReturn:{pk:p.pk,account:me?.id,route:location.hash,parent:String(threadRoot||0)}},'',location.href)}},{capture:true});const list=node('div','mp-comments'),form=node('form','mp-pad mp-comment-composer'),input=node('textarea'),send=node('button','mp-primary','Send'),hint=node('small','mp-muted'),quick=node('div','mp-actions mp-comment-quick'),count=node('small','mp-muted','0 / 1000');input.maxLength=1000;input.placeholder='Add a comment…';input.setAttribute('aria-label','Write a comment');send.type='submit';send.hidden=true;input.rows=1;quick.setAttribute('role','group');quick.setAttribute('aria-label','Quick emojis');
 [['❤️','Heart'],['🙌','Celebrate'],['🔥','Fire'],['👏','Clap'],['😢','Sad'],['😍','Love'],['😮','Surprised'],['😂','Laugh']].forEach(([emoji,label])=>{const b=btn(emoji,()=>{if(busy)return;if(gifToken(input.value))input.value=emoji;else{const start=input.selectionStart??input.value.length,end=input.selectionEnd??start;if(input.value.length-(end-start)+emoji.length>input.maxLength)return;input.setRangeText(emoji,start,end,'end')}input.dispatchEvent(new Event('input'));input.focus({preventScroll:true})});b.setAttribute('aria-label','Insert '+label+' emoji');quick.append(b)});const mention=node('div','mp-actions'),chosenGif=node('div','mp-selected-gif');let mentionTimer=0,mentionSeq=0;input.oninput=()=>{send.hidden=!input.value.trim();gif.hidden=!!input.value.trim();input.style.height='auto';input.style.height=Math.min(92,Math.max(40,input.scrollHeight))+'px';const token=gifToken(input.value);count.textContent=token?'GIF selected':([...input.value].length+' / 1000');chosenGif.replaceChildren();if(token){commentContent(chosenGif,input.value);chosenGif.append(btn('Remove GIF',()=>{input.value='';input.dispatchEvent(new Event('input'));input.focus()}));hydrateGifs(chosenGif)}input.classList.toggle('mp-gif-input',!!token);clearTimeout(mentionTimer);const seq=++mentionSeq;mention.replaceChildren();const match=token?null:mentionAt(input.value,input.selectionStart);if(match)mentionTimer=setTimeout(async()=>{try{const r=await get('p_suggest',{q:match.name});if(!m.isConnected||seq!==mentionSeq)return;for(const u of r.people)mention.append(btn('@'+u.username,()=>{const current=mentionAt(input.value,input.selectionStart);if(!current||current.start!==match.start||current.end!==match.end||current.name!==match.name){mention.replaceChildren();return}let end=current.end;while(end<input.value.length&&/[A-Za-z0-9_.]/.test(input.value[end]))end++;input.setRangeText('@'+u.username+' ',current.start,end,'end');input.dispatchEvent(new Event('input'));input.focus()}))}catch(e){console.warn(e)}},250)};const gif=btn('GIF',()=>commentGifPicker(form,token=>{input.value=token;input.dispatchEvent(new Event('input'))}),'mp-comment-gif-button');gif.setAttribute('aria-label','GIF');const composerRow=node('div','mp-comment-input-row'),selfAvatar=node('span','mp-comment-self-avatar');selfAvatar.innerHTML=av(me);const inputPill=node('div','mp-comment-input-pill');inputPill.append(input,gif,send);composerRow.append(selfAvatar,inputPill);send.addEventListener('pointerdown',e=>{if(d.activeElement===input)e.preventDefault()});count.classList.add('mp-comment-count');hint.classList.add('mp-comment-hint');const cancelReply=btn('×',()=>{parent=0;hint.textContent='';cancelReply.hidden=true;input.focus({preventScroll:true})},'mp-reply-cancel');cancelReply.hidden=true;cancelReply.setAttribute('aria-label','Cancel reply');form.append(hint,cancelReply,quick,chosenGif,mention,composerRow,count);const sortBar=node('div','mp-actions mp-comment-sort'),top=btn('Top',()=>{sort='top';load()},'mp-btn mp-selected'),recent=btn('Newest',()=>{sort='new';load()});sortBar.append(top,recent);m.append(sortBar,list,form);let busy=false,commentMutations=0,pagesLoaded=0,restoring=!!remembered,restoreTouched=false,restoreSnapshot=remembered,lastReading=null,closingReading=null,readingSaved=false,restoreFrame=0;
 // User interaction cancels auto-restoration; never fight a touch scroll or keyboard navigation.
 for(const name of ['pointerdown','wheel','touchstart','keydown'])m.addEventListener(name,()=>{restoreTouched=true;restoreSnapshot=null;cancelAnimationFrame(restoreFrame)},{capture:true,passive:true});
 const currentAccount=()=>account===me?.id&&generation===accountGeneration;
 function restoreReading(){if(restoreSnapshot&&!restoreTouched&&m.isConnected&&currentAccount()){commentScrollRestore(list,restoreSnapshot);lastReading=commentScrollSnapshot(list)}}
 list.addEventListener('scroll',()=>{if(restoring||!m.isConnected||list.clientHeight<=0)return;if(restoreSnapshot&&!restoreTouched){restoreSnapshot=null;cancelAnimationFrame(restoreFrame)}if(!closingReading){lastReading=commentScrollSnapshot(list);if(reel&&currentAccount()&&pagesLoaded)reelCommentPositionSave(reelCommentPositions,positionKey,{...lastReading,sort,root:threadRoot,expanded:[...expanded].slice(0,40),pages:Math.min(5,pagesLoaded)})}},{passive:true});
 m.addEventListener('pointerdown',e=>{if(e.target.closest('.mp-head')&&list.clientHeight>0&&pagesLoaded){closingReading=commentScrollSnapshot(list);if(closingReading.top===0&&lastReading?.top>0)closingReading=lastReading}else closingReading=null},{capture:true});m.addEventListener('mousedown',e=>{if(reel&&e.target.closest('.mp-sheet-handle'))e.preventDefault()},{capture:true});
 function saveReading(){if(readingSaved||!reel||!currentAccount()||!pagesLoaded||restoring&&!restoreTouched)return;readingSaved=true;
  reelCommentPositionSave(reelCommentPositions,positionKey,{...(closingReading||(list.clientHeight>0?commentScrollSnapshot(list):lastReading)||{top:0,anchor:null,offset:0}),sort,root:threadRoot,expanded:[...expanded].slice(0,40),pages:Math.min(5,pagesLoaded)});
 }
 const failures=node('div','mp-pad mp-comment-failures');failures.hidden=true;failures.setAttribute('role','status');m.insertBefore(failures,list);
 function paintFailures(){failures.replaceChildren();const items=readQueue(me?.id).filter(x=>x.failed&&x.data.pk===p.pk&&['p_cmt_add','p_cmt_edit','p_cmt_del','p_cmt_like','p_cmt_pin'].includes(x.action));failures.hidden=!items.length;for(const item of items){const row=node('div','mp-comment'),label=({p_cmt_add:'Comment',p_cmt_edit:'Edit',p_cmt_del:'Deletion',p_cmt_like:'Reaction',p_cmt_pin:'Pin change'})[item.action];row.append(node('p','mp-muted',label+' could not sync. Refresh or discard if no longer allowed.'));for(const [name,retry] of [['Retry failed action',true],['Discard failed action',false]])row.append(btn(name,async()=>{if(queueBusy)return toast('Sync in progress');const id=me?.id;if(!await mutateQueue(id,()=>saveQueue(id,retry?readQueue(id).map(z=>z.stamp===item.stamp?{...z,failed:false}:z):readQueue(id).filter(z=>z.stamp!==item.stamp))))return toast('Could not update pending action');paintFailures();if(retry)syncQueue();else{toast('Retry discarded; a committed change may still appear.');load()}}));failures.append(row)}}
 function paintPins(){const pins=readQueue(me?.id).filter(z=>!z.failed&&z.action==='p_cmt_pin'&&z.data.pk===p.pk);for(const button of A('[data-pin-comment]',list)){let on=button.dataset.pinBase==='1';for(const z of pins){if(z.data.on)on=String(z.data.comment)===button.dataset.pinComment;else if(String(z.data.comment)===button.dataset.pinComment)on=false}button.textContent=on?'Unpin':'Pin';button.setAttribute('aria-pressed',String(on));const label=Q('.mp-thread-time',button.closest('.mp-thread-row'));if(label)label.textContent=label.dataset.pinBaseText+(on?' · Pinned':'')}}
 function paintQueued(){paintFailures();paintPins();for(const row of A('.mp-thread-row',list))row._mpQueuePaint?.();A('.mp-queued-comment',list).forEach(x=>x.remove());for(const item of readQueue(me?.id)){if(item.action!=='p_cmt_add'||item.data.pk!==p.pk )continue;const target=String(item.data.parent||0)===String(threadRoot)?list:A('.mp-inline-replies',list).find(el=>el.dataset.parent===String(item.data.parent));if(!target)continue;const row=node('div','mp-comment mp-pending mp-queued-comment');row.append(node('p','',gifToken(item.data.body)?'GIF':item.data.body),node('small','mp-muted',item.failed?'Could not sync · review or discard':'Waiting to sync'),btn('Discard queued retry',async()=>{const id=me?.id;if(queueBusy)return toast('Sync in progress');if(!await mutateQueue(id,()=>saveQueue(id,readQueue(id).filter(x=>x.stamp!==item.stamp))))return toast('Could not cancel pending comment');row.remove();toast('Retry discarded. An already-sent comment may still appear.')}));if(item.failed)row.append(btn('Retry pending comment',async()=>{if(queueBusy)return toast('Sync in progress');const id=me?.id;if(!await mutateQueue(id,()=>saveQueue(id,readQueue(id).map(x=>x.stamp===item.stamp?{...x,failed:false}:x))))return toast('Could not retry pending comment');paintQueued();syncQueue()}));target.prepend(row)}}
 const onSync=e=>{if(!m.isConnected||e.detail!==p.pk)return;paintQueued();if(busy||commentMutations>0||!navigator.onLine||readQueue(me?.id).some(x=>!x.failed&&x.data.pk===p.pk)||Q('textarea:not([aria-label="Write a comment"])',list))return;load()};window.addEventListener('mp-queue-sync',onSync);m._mpBeforeClose=()=>{cancelAnimationFrame(restoreFrame);saveReading()};m.addEventListener('mp-close',()=>{loadSeq++;mentionSeq++;window.removeEventListener('mp-queue-sync',onSync);clearTimeout(mentionTimer)}, {once:true});
 function renderRow(x,root=0){const depth=Number(x.depth)||0,nested=!!cfg?.nested_comments,canReply=depth<(nested?3:1),legacyReply=!nested&&depth===1&&!!root;const row=node('div','mp-comment mp-thread-row'),text=node('p','mp-thread-text');if(x.voice){if(x.voice_available){const a=node('audio','mp-voice-player');a.controls=true;a.preload='none';a.src='api.php?a=p_voice_media&pk='+encodeURIComponent(p.pk)+'&comment='+encodeURIComponent(x.id)+'&account='+encodeURIComponent(String(me?.id??''));a.setAttribute('aria-label','Voice comment');a.onplay=()=>{A('.mp-voice-player',m).forEach(v=>{if(v!==a)v.pause()})};text.append(a)}else text.textContent='Voice comment unavailable'}else commentContent(text,x.body);row.dataset.commentId=x.id;row.append(author(x),text,node('small','mp-muted mp-thread-time',ago2(x.created)+(x.creator?' · Creator':'')+(x.edited_at?' · edited':'')+(Number(x.pinned)?' · Pinned':'')+(Number(x.creator_liked)?' · Creator liked':'')+(Number(x.creator_replied)?' · Creator replied':'')+(Number(x.hidden)?' · Only visible to you':'')));const bar=node('div','mp-actions');const reaction=btn((x.liked?'♥ ':'♡ ')+x.like_c,async()=>{if(reaction.disabled)return;reaction.disabled=true;commentMutations++;loadSeq++;const old=!!Number(x.liked),count=Number(x.like_c),desired=!old;x.liked=desired;x.like_c=Math.max(0,count+(old?-1:1));reaction.textContent=(x.liked?'♥ ':'♡ ')+x.like_c;reaction.setAttribute('aria-pressed',String(!!x.liked));try{const r=await writeOrQueue('p_cmt_like',{pk:p.pk,comment:x.id,on:desired});if(r.queued)toast('Comment reaction queued');else{reactionBase.liked=desired;reactionBase.count=Math.max(0,count+(desired?1:-1));load()}}catch(e){x.liked=old;x.like_c=count;reaction.textContent=(old?'♥ ':'♡ ')+count;reaction.setAttribute('aria-pressed',String(old));error(e)}finally{commentMutations--;reaction.disabled=false;row._mpQueuePaint?.();if(!row.isConnected&&m.isConnected)paintQueued()}});const reactionBase={liked:!!Number(x.liked),count:Number(x.like_c)};row._mpQueuePaint=()=>{if(reaction.disabled)return;const q=readQueue(me?.id).find(z=>!z.failed&&z.action==='p_cmt_like'&&z.data.pk===p.pk&&String(z.data.comment)===String(x.id));const desired=q?q.data.on:reactionBase.liked;x.liked=desired;x.like_c=Math.max(0,reactionBase.count+(desired===reactionBase.liked?0:desired?1:-1));reaction.textContent=(desired?'♥ ':'♡ ')+x.like_c;reaction.setAttribute('aria-pressed',String(desired))};row._mpQueuePaint();if(!Number(x.hidden)){bar.append(reaction);if(canReply||legacyReply)bar.append(btn('Reply',()=>{parent=legacyReply?root:x.id;hint.textContent='Replying to @'+x.username;cancelReply.hidden=false;if(legacyReply&&!input.value.trim()){input.value='@'+x.username+' ';input.dispatchEvent(new Event('input'))}if(!legacyReply){expanded.add(String(x.id));showReplies()}input.focus({preventScroll:true})}))}if(x.mine&&!x.voice&&!gifToken(x.body)&&Date.now()/1000-Number(x.created)<900)bar.append(btn('Edit',()=>{if(readQueue(me?.id).some(z=>z.data.pk===p.pk&&String(z.data.comment)===String(x.id)&&['p_cmt_edit','p_cmt_del'].includes(z.action)))return toast('Resolve the pending change first');const edit=node('textarea');edit.value=x.body;edit.maxLength=1000;const save=btn('Save edit',async()=>{if(save.disabled||!edit.value.trim())return;save.disabled=true;try{const r=await writeOrQueue('p_cmt_edit',{pk:p.pk,comment:x.id,body:edit.value,expected_body:x.body,expected_edited_at:Number(x.edited_at||0)});if(r.queued){text.replaceChildren(node('span','',edit.value));bar.replaceChildren(node('small','mp-muted','Edit queued'),btn('Refresh',()=>load()));toast('Edit queued')}else load()}catch(e){error(e);save.disabled=false}});text.replaceChildren(edit,save)}));if(x.mine||p.mine)bar.append(btn('Delete',async e=>{const b=e.currentTarget;if(b.disabled)return;b.disabled=true;try{const r=await writeOrQueue('p_cmt_del',{pk:p.pk,comment:x.id});if(r.queued){text.textContent='Comment deletion queued';bar.replaceChildren(node('small','mp-muted','Waiting to sync'),btn('Refresh',()=>load()));toast('Deletion queued')}else load()}catch(e){error(e);b.disabled=false}}));if(p.mine&&depth===0&&!Number(x.hidden)){const pin=btn(Number(x.pinned)?'Unpin':'Pin',async()=>{if(pin.disabled)return;pin.disabled=true;commentMutations++;loadSeq++;const on=pin.getAttribute('aria-pressed')!=='true';pin.textContent=on?'Unpin':'Pin';pin.setAttribute('aria-pressed',String(on));try{const r=await writeOrQueue('p_cmt_pin',{pk:p.pk,comment:x.id,on});if(r.queued){paintQueued();toast('Pin change queued')}else await load()}catch(e){paintPins();error(e)}finally{commentMutations--;pin.disabled=false;paintQueued()}});pin.dataset.pinComment=String(x.id);pin.dataset.pinBase=Number(x.pinned)?'1':'0';pin.setAttribute('aria-pressed',String(!!Number(x.pinned)));const stamp=Q('.mp-thread-time',row);stamp.dataset.pinBaseText=stamp.textContent.replace(' · Pinned','');bar.append(pin)}if(!x.mine)bar.append(btn('Report',()=>{const existing=Q('.mp-report-reasons',row);if(existing){existing.remove();return}const reasons=node('div','mp-actions mp-report-reasons');for(const reason of ['spam','harassment','violence','nudity','other'])reasons.append(btn(reason,async()=>{if(reasons.dataset.busy)return;reasons.dataset.busy='1';try{await write('p_report',{pk:p.pk,comment:x.id,reason});reasons.remove();toast('Report submitted')}catch(e){error(e)}finally{delete reasons.dataset.busy}}));row.append(reasons)}));const mutation=readQueue(me?.id).filter(z=>z.data.pk===p.pk&&String(z.data.comment)===String(x.id)&&['p_cmt_edit','p_cmt_del'].includes(z.action)).at(-1);if(mutation){if(!mutation.failed)text.replaceChildren(node('span','',mutation.action==='p_cmt_del'?'Comment deletion queued':mutation.data.body));bar.replaceChildren(node('small','mp-muted',mutation.failed?'Change rejected · discard and refresh':'Waiting to sync'),btn('Discard pending change',async()=>{if(queueBusy)return toast('Sync in progress');const id=me?.id;if(!await mutateQueue(id,()=>saveQueue(id,readQueue(id).filter(z=>z.stamp!==mutation.stamp))))return toast('Could not discard change');toast('Retry discarded; a committed change may still appear.');load()}))}const head=Q('.mp-author',row),time=Q('.mp-thread-time',row),identity=node('div','mp-thread-identity'),face=Q('.mp-av',head),username=Q('strong',head);if(head&&time&&face&&username){identity.append(username,time);head.append(identity)}reaction.classList.add('mp-thread-like');reaction.setAttribute('aria-label','Like comment');reaction.setAttribute('aria-pressed',String(!!Number(x.liked)));row.append(bar);const wrap=node('div',depth?'mp-inline-reply-item':'mp-comment-group');wrap.append(row);const replies=node('div','mp-inline-replies'),toggle=btn('',()=>{if(expanded.has(String(x.id))){expanded.delete(String(x.id));replies.hidden=true;toggle.textContent=label();toggle.setAttribute('aria-expanded','false')}else{expanded.add(String(x.id));showReplies()}},'mp-replies-toggle');replies.dataset.parent=String(x.id);replies.hidden=true;let loaded=false,loading=false,cursor=null;function label(){const n=Number(x.reply_count)||0;return 'View '+n+(n===1?' reply':' replies')}toggle.textContent=label();toggle.setAttribute('aria-expanded','false');toggle.hidden=!Number(x.reply_count);async function showReplies(more=false){if(depth>=3||!m.isConnected)return;replies.hidden=false;toggle.hidden=false;toggle.textContent='Hide replies';toggle.setAttribute('aria-expanded','true');if(loading||loaded&&!more)return;loading=true;if(!more)replies.replaceChildren(node('p','mp-muted','Loading replies…'));else Q('.mp-replies-more',replies)?.remove();try{const rr=await get('p_cmt_list',{pk:p.pk,parent:x.id,sort:'new',...(more&&cursor?{before:cursor}:{})});if(!wrap.isConnected)return;if(!more)replies.replaceChildren();const group=rr.items.map(child=>renderRow(child,x.id)).reverse();if(more)replies.prepend(...group);else replies.append(...group);cursor=rr.before;loaded=true;if(cursor)replies.prepend(btn('View more replies',()=>showReplies(true),'mp-replies-more'));hydrateGifs(replies);paintQueued();if(reel&&!restoring)restoreReading()}catch(e){if(wrap.isConnected){replies.replaceChildren(btn('Retry replies',()=>showReplies(),'mp-replies-more'));loaded=false;paintQueued()}}finally{loading=false}}if(depth<3&&!Number(x.hidden)){wrap.append(toggle,replies);if(expanded.has(String(x.id)))queueMicrotask(()=>{if(wrap.isConnected)showReplies()})}return wrap}
 async function load(append=false){const seq=++loadSeq;top.classList.toggle('mp-selected',sort==='top');recent.classList.toggle('mp-selected',sort==='new');top.setAttribute('aria-pressed',String(sort==='top'));recent.setAttribute('aria-pressed',String(sort==='new'));try{const r=await get('p_cmt_list',{pk:p.pk,parent:threadRoot,sort,...(focus?{focus}:{}),...(append&&before?{before}:{})});if(!m.isConnected||seq!==loadSeq||!currentAccount())return false;if(focus){threadRoot=r.parent||0;focus=null;focused=true;hint.textContent='Linked comment'}const previousReading=reel&&!append&&pagesLoaded&&loadedParent===threadRoot&&loadedSort===sort?commentScrollSnapshot(list):null;if(!append)list.replaceChildren();else A('.mp-comment-more,.mp-thread-back',list).forEach(n=>n.remove());loadedParent=threadRoot;loadedSort=sort;before=r.before;pagesLoaded=append?pagesLoaded+1:1;const existingVoice=Q('.mp-voice-record',form);if(r.voice_allowed&&cfg?.voice_bytes>0&&!existingVoice)voiceCommentRecorder(form,p,()=>parent,()=>{load();if(c.isConnected)refresh(p,c).catch(error)});if(!r.voice_allowed&&existingVoice){existingVoice._dispose?.();existingVoice.remove()}for(const x of r.items)list.append(renderRow(x,threadRoot));if(threadRoot||focused)list.prepend(btn('‹ All comments',()=>{parent=0;threadRoot=0;focused=false;focus=null;hint.textContent='';cancelReply.hidden=true;load()},'mp-btn mp-thread-back'));if(before)list.append(btn('More',()=>load(true),'mp-btn mp-comment-more'));if(!list.children.length)list.append(node('p','mp-state','No comments yet'));hydrateGifs(list);paintQueued();if(previousReading){commentScrollRestore(list,previousReading);lastReading=commentScrollSnapshot(list)}return true}catch(e){console.warn(e);if(seq===loadSeq&&m.isConnected){if(!offlineError(e)||loadedParent!==threadRoot||loadedSort!==sort)list.replaceChildren(node('p','mp-state','Comments unavailable'),btn('Retry',()=>load()));else toast('Offline · showing last loaded comments');paintQueued()}return false}}
 form.onsubmit=async e=>{e.preventDefault();if(busy||!input.value.trim())return;input.focus({preventScroll:true});busy=true;send.disabled=true;const body=input.value;attempt=attempt&&attempt.body===body&&attempt.parent===parent?attempt:{body,parent,key:key()};const pending=node('div','mp-comment mp-pending',(gifToken(body)?'GIF':body)+' · Sending…');const submittedParent=parent,target=String(parent||0)===String(threadRoot)?list:A('.mp-inline-replies',list).find(el=>el.dataset.parent===String(parent));(target||list).append(pending);try{const result=await writeOrQueue('p_cmt_add',{pk:p.pk,body,parent:submittedParent,client_key:attempt.key});pending.remove();attempt=null;if(input.value===body){input.value='';input.dispatchEvent(new Event('input'))}if(!submittedParent){sort='new';list.scrollTop=0}else expanded.add(String(submittedParent));if(String(parent)===String(submittedParent)){parent=0;hint.textContent='';cancelReply.hidden=true}if(result.queued){paintQueued();toast('Comment queued')}else{await load();if(c.isConnected)refresh(p,c).catch(error)}}catch(e){pending.remove();error(e)}finally{busy=false;send.disabled=false}};
 async function initialLoad(){
  const ok=await load();if(!ok){restoring=false;restoreSnapshot=null;return}
  if(remembered&&!restoreTouched){for(let page=1;page<Math.min(5,remembered.pages||1)&&before&&!restoreTouched&&m.isConnected&&currentAccount();page++){if(!await load(true))break}}
  restoring=false;restoreReading();if(reel&&restoreSnapshot)restoreFrame=requestAnimationFrame(()=>{restoreReading();restoreSnapshot=null});
 }
 initialLoad().catch(error)},playback)}
function sharePost(p,playback=null,reelSession=null){const reel=!!playback&&!!reelLink(p.pk);sheet('Share post',m=>{
 m.classList.add('mp-share-sheet');const url=reel?reelPublicUrl(p.pk):location.origin+location.pathname+'#/p/'+p.pk,attempt=key(),selected=new Set(),sent=new Set(),uncertain=new Set();let rows=[],busy=false;
 const searchBox=node('div','mp-share-search'),searchIcon=node('span');searchIcon.innerHTML=ic('<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/>');const search=node('input');search.type='search';search.placeholder='Search chats';search.setAttribute('aria-label','Search chats');searchBox.append(searchIcon,search);
 const list=node('div','mp-share-people'),state=node('p','mp-muted mp-share-state','Loading chats…'),footer=node('div','mp-share-footer'),actions=node('div','mp-share-actions'),send=btn('Send',sendSelected,'mp-primary mp-share-send');send.hidden=true;footer.append(actions,send);m.append(searchBox,list,state,footer);
  const account=me?.id,generation=accountGeneration,same=()=>account===me?.id&&generation===accountGeneration;
 const context=()=>reel?{reel:true,...(typeof reelSession==='string'&&/^[a-f0-9]{32}$/.test(reelSession)?{reel_session:reelSession}:{})}:{};
 const count=async(client_key)=>{if(!same())return;try{await writeOrQueue('p_share',{pk:p.pk,client_key,...context()})}catch(e){console.warn('Share count unavailable',e)}};
 const linkAttempt=key(),systemAttempt=key(),deliveryAttempts=new Map();
 if(reel){const link=node('input','mp-share-link');link.type='text';link.readOnly=true;link.value=url;link.setAttribute('aria-label','Reel link');link.addEventListener('focus',()=>link.select());link.hidden=true;footer.prepend(link);m._mpCopyFallback=()=>{link.hidden=false;link.focus();link.select();toast('Select and copy the link')}}

 function action(label,path,fn){const b=btn('',fn,'mp-share-action'),icon=node('span','mp-share-action-circle');icon.innerHTML=ic(path);b.append(icon,node('span','',label));b.setAttribute('aria-label',label);actions.append(b);return b}
 const story=action('Add to story','<circle cx="12" cy="12" r="9" stroke-dasharray="3 3"/><path d="M12 8v8M8 12h8"/>',async()=>{story.disabled=true;try{const r=await writeOrQueue('p_story',{pk:p.pk,client_key:attempt,...context()});if(!same())return;toast(r.queued?'Story queued':'Shared to your story');if(!r.queued)loadTray()}catch(e){story.disabled=false;error(e)}});
 action('Copy link','<path d="m10 13 4-4M8 16l-2 2a4 4 0 0 1-6-6l5-5a4 4 0 0 1 6 0M16 8l2-2a4 4 0 0 1 6 6l-5 5a4 4 0 0 1-6 0" transform="translate(1 1) scale(.9)"/>',async()=>{try{const copied=await copyShareUrl(url,reel?()=>{if(m.isConnected&&same())m._mpCopyFallback()}:null);if(copied&&same()){toast('Link copied');await count(linkAttempt)}}catch(e){if(same())error(e)}});
 if(navigator.share)action('Share…','<path d="M12 15V3m-5 5 5-5 5 5M4 13v8h16v-8"/>',async()=>{try{await navigator.share({url});if(same())await count(systemAttempt)}catch(e){if(same()&&e.name!=='AbortError')error(e)}});
 const id=r=>r.g?'g:'+r.tk:'u:'+r.id;
 function paint(){if(!m.isConnected)return;const q=search.value.trim().toLowerCase();list.replaceChildren();for(const r of rows.filter(r=>!q||[r.name,r.username].some(s=>String(s||'').toLowerCase().includes(q)))){const k=id(r),b=btn('',()=>{if(busy||sent.has(k)||uncertain.has(k))return;selected.has(k)?selected.delete(k):selected.add(k);paint()},'mp-share-person');const face=node('span','mp-share-face');face.innerHTML=av(r);face.append(node('span','mp-share-check',uncertain.has(k)?'!':'✓'));b.append(face,node('span','mp-share-name',r.name||r.username||'Chat'));b.setAttribute('aria-label',(r.name||r.username||'Chat')+(sent.has(k)?' · Sent':uncertain.has(k)?' · Check chat before retrying':''));b.setAttribute('aria-pressed',String(selected.has(k)));b.disabled=busy||sent.has(k)||uncertain.has(k);if(sent.has(k))b.classList.add('mp-share-sent');if(uncertain.has(k))b.classList.add('mp-share-uncertain');list.append(b)}state.hidden=!!list.children.length&&!uncertain.size;state.textContent=uncertain.size?'Some deliveries could not be confirmed. Check the chat before sending again.':q?'No matching chats':'No chats yet';send.hidden=!selected.size;send.disabled=busy;send.textContent=busy?'Sending…':'Send'+(selected.size>1?' · '+selected.size:'')}
 async function sendSelected(){if(busy||!selected.size)return;busy=true;paint();const account=me?.id;let delivered=0;for(const r of rows.filter(r=>selected.has(id(r)))){if(!same()||!m.isConnected)break;const k=id(r);if(!deliveryAttempts.has(k))deliveryAttempts.set(k,key());try{await write(r.g?'g_send':'send',r.g?{gk:r.tk,body:'[['+(reel?'reel':'post')+':'+p.pk+']]'}:{to:r.id,body:'[['+(reel?'reel':'post')+':'+p.pk+']]'});if(!same())break;sent.add(k);selected.delete(k);delivered++;await count(deliveryAttempts.get(k))}catch(e){selected.delete(k);if(!e.status||e.status>=500||e.status===408)uncertain.add(k);else toast(e.message||'Could not send')}}busy=false;paint();if(same()&&delivered)toast('Sent to '+delivered+(delivered===1?' chat':' chats'))}
 search.oninput=paint;get('inbox').then(r=>{if(!m.isConnected)return;rows=r.filter(x=>!Number(x.blk));paint()}).catch(()=>{if(m.isConnected)state.textContent='Could not load chats. Close and try again.'})
},playback)}
function quoteComposer(p){sheet('Quote post',m=>{const root=node('div','mp-pad'),caption=field(root,'Your thought','textarea'),audience=select(root,'Audience',audiences,0),attempt=key(),send=btn('Publish quote',publish,'mp-primary');caption.maxLength=2200;root.prepend(node('p','mp-muted','Quoting @'+p.username+'. The original author controls access to the reference.'));root.append(send);m.append(root);async function publish(){if(send.disabled||!caption.value.trim())return;send.disabled=true;try{const r=await write('p_quote_create',{source:p.pk,client_key:attempt,caption:caption.value,audience:+audience.value});if(m.isConnected)close();toast('Quote published');location.hash='#/p/'+r.pk}catch(e){error(e);send.disabled=false}}})}
function manageQuotes(p){sheet('Quotes of your post',m=>{const list=node('div','mp-comments');m.append(node('p','mp-pad','Remove an individual visible quote, or turn quoting off in Edit post to detach all references.'),list);async function load(){try{const r=await get('p_quotes',{pk:p.pk});if(!m.isConnected)return;list.replaceChildren();for(const x of r.items){const row=node('div','mp-comment'),link=node('a','mp-link','@'+x.username);link.href='#/p/'+x.pk;row.append(link,btn('Remove reference',async()=>{try{await write('p_quote_remove',{pk:p.pk,quote:x.pk});row.remove();toast('Reference removed')}catch(e){error(e)}}));list.append(row)}if(!list.children.length)list.append(node('p','mp-state','No visible quotes'))}catch(e){error(e)}}load()})}


function collabManager(p,c){sheet('Collaborators',m=>{const root=node('div','mp-pad'),list=node('div','mp-comments'),name=field(root,'Public account username'),send=btn('Invite collaborator',invite,'mp-primary');name.maxLength=20;root.append(send);m.append(node('p','mp-pad','Invite up to three public accounts. They must accept before this post appears on their profiles. You retain ownership.'),root,list);
 async function load(){try{const r=await get('p_collab_list',{pk:p.pk});if(!m.isConnected)return;list.replaceChildren();for(const x of r.items){const row=node('div','mp-comment');row.append(node('strong','','@'+x.username),node('p','mp-muted',!Number(x.eligible)?'Inactive — privacy changed':Number(x.status)?'Accepted':'Invitation pending'),btn('Remove',async()=>{try{await write('p_collab_remove',{pk:p.pk,username:x.username});await load();if(c?.isConnected)refresh(p,c).catch(error)}catch(e){error(e)}}));list.append(row)}if(!r.items.length)list.append(node('p','mp-state','No collaborators yet'))}catch(e){error(e)}}
 async function invite(){if(send.disabled||!name.value.trim())return;send.disabled=true;try{await write('p_collab_invite',{pk:p.pk,username:name.value.trim().replace(/^@/,'')});name.value='';await load();toast('Invitation sent')}catch(e){error(e)}finally{send.disabled=false}}load()})}
function collabInbox(){sheet('Collaboration invitations',m=>{const list=node('div','mp-comments');m.append(list);async function load(){try{const r=await get('p_collab_inbox');if(!m.isConnected)return;list.replaceChildren();for(const x of r.items){const row=node('div','mp-comment');if(x.username){const link=node('a','mp-link','Post by @'+x.username);link.href='#/p/'+x.pk;row.append(link,node('p','mp-muted',Number(x.status)?'Collaborating':'Invitation pending'))}else row.append(node('p','mp-muted','This collaboration is no longer available'));if(x.username&&!Number(x.status))row.append(btn('Accept',async()=>{try{await write('p_collab_accept',{pk:x.pk});await load()}catch(e){error(e)}}));row.append(btn(Number(x.status)?'Leave':'Decline',async()=>{try{await write('p_collab_leave',{pk:x.pk});await load()}catch(e){error(e)}}));list.append(row)}if(!r.items.length)list.append(node('p','mp-state','No active invitations or collaborations'))}catch(e){error(e)}}load()})}

function menu(p,c){sheet('Post options',m=>{m.append(btn('Save to collection',()=>collectionSheet(p,c)));if(p.can_quote)m.append(btn('Quote post',()=>quoteComposer(p)));if(p.mine)m.append(btn('Manage quotes',()=>manageQuotes(p)),btn('Collaborators',()=>collabManager(p,c)));if(p.collab_state!==null&&p.collab_state!==undefined)m.append(btn(Number(p.collab_state)?'Leave collaboration':'Decline invitation',async()=>{try{await write('p_collab_leave',{pk:p.pk});close();await refresh(p,c)}catch(e){error(e)}}));const act=(label,a,data)=>m.append(btn(label,async()=>{try{await write(a,{pk:p.pk,...data});close();unobserve(c);if(c.parentElement?.classList.contains('mp-slot')){c.parentElement.hidden=true}c.remove();toast('Updated')}catch(e){error(e)}}));if(p.mine){if(cfg?.reels&&p.media?.length===1&&Number(p.media[0].kind)===1)m.append(btn('Reel insights',()=>reelInsights(p)));m.append(btn('Edit',()=>edit(p,c)));if(cfg?.reels&&p.media?.length===1&&Number(p.media[0].kind)===1)m.append(btn('Edit caption or cover',()=>reelCreatorEdit(p,()=>c.isConnected,()=>refresh(p,c))));act(p.pinned_at?'Unpin':'Pin','p_pin',{on:!p.pinned_at});act('Archive','p_archive',{on:true});m.append(btn('Delete',()=>ask('Delete post?','Restore within 30 days.',async()=>{await write('p_del',{pk:p.pk});unobserve(c);if(c.parentElement?.classList.contains('mp-slot'))c.parentElement.hidden=true;c.remove()})));m.append(btn('Insights',async()=>{try{const r=await get('p_insights',{pk:p.pk});sheet('Insights',n=>{for(const [k,v] of Object.entries(r))n.append(node('p','mp-pad',k.replace('_c','')+': '+v))})}catch(e){error(e)}}))}else{act('Not interested','p_hide',{});act('Mute @'+p.username,'p_mute',{username:p.username,on:true});m.append(btn('Report',()=>sheet('Report post',n=>{for(const reason of ['spam','harassment','violence','nudity','other'])n.append(btn(reason,async()=>{try{await write('p_report',{pk:p.pk,reason});close();unobserve(c);if(c.parentElement?.classList.contains('mp-slot'))c.parentElement.hidden=true;c.remove();toast('Report submitted')}catch(e){error(e)}}))})))}})}
function field(root,label,type='text',value=''){const l=node('label','mp-field',label),n=node(type==='textarea'?'textarea':'input');if(type!=='textarea')n.type=type;n.value=value;l.append(n);root.append(l);return n}
function select(root,label,opts,value=0){const l=node('label','mp-field',label),n=node('select');opts.forEach((t,i)=>{const o=node('option','',t);o.value=String(i);n.append(o)});n.value=String(value);n.setAttribute('aria-label',label);l.append(n);root.append(l);return n}
function check(root,label,on=false){const l=node('label','mp-check'),n=node('input');n.type='checkbox';n.checked=!!Number(on);l.append(n,d.createTextNode(label));root.append(l);return n}
// Shared Posts/Reels caption completion; never apply a stale response or cursor.
function captionCompletion(value,start,end=start){
 if(typeof value!=='string'||!Number.isInteger(start)||start!==end||start<0||start>value.length)return null;
 const m=value.slice(0,start).match(/(?:^|[^\p{L}\p{M}\p{N}_@#])(#([\p{L}\p{M}\p{N}_]{1,30})|@([A-Za-z0-9_]{1,20}))$/u);
 if(!m||/^[\p{L}\p{M}\p{N}_]/u.test(value.slice(start)))return null;
 return {mark:m[1][0],query:m[2]||m[3],from:start-m[1].length,to:start}
}
function captionCompletionApply(value,selection,choice){
 if(!selection||typeof choice!=='string'||!(selection.mark==='@'?/^[A-Za-z0-9_]{1,20}$/:/^[\p{L}\p{M}\p{N}_]{1,40}$/u).test(choice))return null;
 const insert=selection.mark+choice+' ',next=value.slice(0,selection.from)+insert+value.slice(selection.to);
 return next.length<=2200?{value:next,at:selection.from+insert.length}:null
}
function reelDetailsPrivacy(audience,privateAccount){
 if(Number(privateAccount)===1||privateAccount===true)return 'Public Reels require a public account. Your draft is retained; change privacy in Settings only if you want a public account.';
 if(Number(audience)!==0)return 'Choose Public audience to share a Reel. Your restricted draft has not been changed.';
 return ''
}
function composerTagField(root,s,currentAccount,onChange=()=>{}){
 const tags=field(root,'Tag accounts (comma separated)','text',(s.tags||[]).join(', '));tags.maxLength=115;tags.setAttribute('aria-label','Tag accounts (comma separated)');const suggestions=node('div','mp-actions');suggestions.setAttribute('aria-label','Account tag suggestions');root.append(suggestions);let timer=0,seq=0;
 const parse=()=>[...new Set(tags.value.toLowerCase().split(',').map(x=>x.trim().replace(/^@/,'')).filter(Boolean))];
 tags.oninput=()=>{if(!currentAccount()||!tags.isConnected)return;s.tags=parse();s.tag_points=Object.fromEntries(Object.entries(s.tag_points||{}).filter(([name])=>s.tags.includes(name)));tags.setCustomValidity(s.tags.length>5||s.tags.some(n=>!/^[a-z0-9_.]{3,20}$/.test(n))?'Enter up to five valid usernames':'');onChange();clearTimeout(timer);suggestions.replaceChildren();const ticket=++seq,term=tags.value.split(',').pop().trim().toLowerCase().replace(/^@/,'');
  if(!/^[a-z0-9_.]{1,20}$/.test(term)||s.tags.length>5)return;const typed=tags.value;timer=setTimeout(async()=>{try{const r=await get('p_tag_suggest',{q:term});if(!currentAccount()||!suggestions.isConnected||ticket!==seq||tags.value!==typed)return;for(const u of (r.people||[]).slice(0,8)){if(!/^[a-z0-9_.]{3,20}$/.test(u.username))continue;const choice=btn('@'+u.username,()=>{if(!currentAccount()||!tags.isConnected||ticket!==seq||tags.value!==typed)return;const names=tags.value.split(',');names[names.length-1]=u.username;const next=[...new Set(names.map(x=>x.trim().toLowerCase().replace(/^@/,'')).filter(Boolean))];if(next.length>5)return;tags.value=next.join(', ');tags.dispatchEvent(new Event('input',{bubbles:true}));clearTimeout(timer);seq++;suggestions.replaceChildren();tags.focus()});suggestions.append(choice)}}catch(e){console.debug(e)}},300)
 };return tags
}
function details(root,p={},reel=false){const caption=field(root,'Caption','textarea',p.caption||'');caption.maxLength=2200;caption.rows=4;const count=node('small','mp-muted'),suggest=node('div','mp-actions');suggest.setAttribute('aria-label','Caption suggestions');root.append(count,suggest);let t,seq=0;const account=me?.id,generation=accountGeneration,current=()=>account===me?.id&&generation===accountGeneration;
 caption.oninput=()=>{count.textContent=[...caption.value].length+' / 2200';clearTimeout(t);const ticket=++seq;suggest.replaceChildren();const typed=caption.value,m=captionCompletion(typed,caption.selectionStart,caption.selectionEnd);if(m)t=setTimeout(async()=>{try{const r=await get('p_suggest',{q:m.query});if(!current()||!suggest.isConnected||ticket!==seq||caption.value!==typed)return;const choices=m.mark==='@'?(r.people||[]).map(x=>x.username):(r.tags||[]);for(const v of choices.slice(0,8)){if(!captionCompletionApply(typed,m,v))continue;suggest.append(btn(m.mark+v,()=>{if(!current()||!suggest.isConnected||ticket!==seq||caption.value!==typed||caption.selectionStart!==m.to||caption.selectionEnd!==m.to){suggest.replaceChildren();return}const result=captionCompletionApply(typed,m,v);if(!result)return;caption.value=result.value;caption.setSelectionRange(result.at,result.at);caption.dispatchEvent(new Event('input',{bubbles:true}));suggest.replaceChildren();caption.focus()}))}}catch(e){console.debug(e)}},300)};caption.oninput();const place=field(root,'Location','text',p.place||'');place.maxLength=60;place.placeholder='Search or enter location';const places=node('div','mp-place-suggestions');place.closest('label').after(places);let placeTimer=0,placeSeq=0;place.addEventListener('input',()=>{clearTimeout(placeTimer);const ticket=++placeSeq,term=place.value.trim();places.replaceChildren();if(term.length<2)return;placeTimer=setTimeout(async()=>{try{const data=await get('p_places',{q:term});if(ticket!==placeSeq||!places.isConnected)return;for(const label of data.items){const option=btn(label,()=>{place.value=label;places.replaceChildren();root.dispatchEvent(new Event('input',{bubbles:true}))},'mp-place-option');places.append(option)}}catch(e){console.debug(e)}},260)});const vibe=field(root,'Vibe','text',p.vibe||'');vibe.maxLength=24;const audience=select(root,'Audience',audiences,p.audience||0),cm=select(root,'Comments',['Everyone','Followers','Off'],p.comments_mode||0),hide=check(root,'Hide reaction count',p.hide_likes),sensitive=check(root,'Sensitive content',p.sensitive),music=musicDetails(root,p),remix=check(root,reel?'Allow others to remix this public Reel':'Allow others to quote this public post',p.allow_remix);const audioReuse=reel&&cfg?.reel_audio?check(root,'Allow others to reuse my original audio',p.allow_audio_reuse??p.reel_audio?.allow_audio_reuse??true):null;if(audioReuse)root.append(node('p','mp-muted','Public original audio only. Reuse is disabled for restricted or sensitive Reels. Only share audio you have rights to.'));return ()=>({...music(),...(audioReuse?{allow_audio_reuse:audioReuse.checked}:{}),allow_remix:remix.checked,caption:caption.value,place:place.value,vibe:vibe.value,audience:+audience.value,comments_mode:+cm.value,hide_likes:hide.checked,sensitive:sensitive.checked})}
function reelCreatorEdit(p,validView,updated,playback=null){
 const account=me?.id,generation=accountGeneration;let staged=null,selected=null,busy=false,previewUrl=null;
 sheet('Edit reel',m=>{const form=node('div','mp-pad'),caption=field(form,'Caption','textarea',p.caption||'');caption.maxLength=2200;
 const cover=field(form,'Replace cover (optional)','file');cover.accept='image/jpeg,image/png,image/webp';const preview=node('img');preview.alt='Reel cover preview';preview.style.cssText='display:block;max-width:100%;max-height:240px;object-fit:contain;margin:auto';preview.src=media(p,p.media[0],'full');form.append(preview);
 const status=node('p','mp-muted');status.setAttribute('role','status');form.append(status);const current=()=>m.isConnected&&me?.id===account&&accountGeneration===generation&&validView();
 function clearPreview(){if(previewUrl){URL.revokeObjectURL(previewUrl);previewUrl=null}}
 cover.onchange=()=>{clearPreview();staged=null;selected=cover.files?.[0]||null;if(selected){previewUrl=URL.createObjectURL(selected);preview.src=previewUrl}else preview.src=media(p,p.media[0],'full')};
 m.addEventListener('mp-close',clearPreview,{once:true});
 const save=btn('Save changes',async()=>{if(busy||!current())return;busy=true;save.disabled=cover.disabled=caption.disabled=true;try{if(selected&&!staged){status.textContent='Uploading cover…';staged=await upload({blob:selected,video:false},v=>{if(current())status.textContent='Uploading cover '+Math.round(v*100)+'%'})}if(!current())return;status.textContent='Saving…';await write('p_edit',{pk:p.pk,caption:caption.value,...(staged?{cover_token:staged}:{})});if(!current())return;homeAnchors.clear();close();await updated();toast('Reel updated')}catch(e){if(current()){status.textContent=e.message||'Could not save changes';if(e.status===409)staged=null;error(e)}}finally{busy=false;if(current())save.disabled=cover.disabled=caption.disabled=false}},'mp-primary');
 m.append(form,save)
 },playback)
}
function edit(p,c){sheet('Edit post',m=>{const r=node('div','mp-pad'),read=details(r,p,!!(cfg?.reel_audio&&p.media?.length===1&&Number(p.media[0].kind)===1));m.append(r,btn('Save changes',async()=>{try{await write('p_edit',{pk:p.pk,...read()});close();await refresh(p,c)}catch(e){error(e)}},'mp-primary'))})}
function manage(mode){sheet(mode==='deleted'?'Recently deleted':mode==='scheduled'?'Scheduled posts':'Archive',m=>{let cursor=null,busy=false;const list=node('div','mp-comments'),more=btn('More',load);m.append(list,more);async function load(){if(busy)return;busy=true;more.disabled=true;try{const r=await get('p_manage',{mode,...(cursor?{cursor}:{})});if(!m.isConnected)return;for(const p of r.items){const row=node('div','mp-comment');row.append(node('p','',p.caption||'Media post'));if(mode==='scheduled'){row.append(node('small','mp-muted','Publishes '+new Date(Number(p.publish_at)*1000).toLocaleString()),btn('Cancel scheduled post',()=>{const confirm=node('div','mp-actions');confirm.append(node('p','','Move this scheduled post to Recently deleted?'),btn('Keep',()=>confirm.remove()),btn('Cancel post',async()=>{try{await write('p_del',{pk:p.pk});row.remove();toast('Scheduled post cancelled')}catch(e){error(e)}}));row.append(confirm)}))}else{if(p.expires&&Number(p.expires)<=Date.now()/1000)row.append(node('small','mp-muted','Auto-archived'));row.append(btn('Restore',async()=>{try{await write('p_restore',{pk:p.pk});row.remove();toast('Post restored')}catch(e){error(e)}}));if(mode==='deleted')row.append(btn('Delete forever',()=>ask('Delete forever?','This cannot be undone.',()=>write('p_purge',{pk:p.pk}))))}list.append(row)}cursor=r.cursor;more.hidden=!cursor;if(!list.children.length)list.append(node('p','mp-state','Nothing here yet'))}catch(e){error(e)}finally{busy=false;more.disabled=false}}load()})}

function prefs(){sheet('Post privacy',m=>{const r=node('div','mp-pad'),words=field(r,'Hidden words (comma separated)','textarea'),quiet=check(r,'Quiet notifications'),voice=check(r,'Allow voice comments on my posts (unavailable when hidden words are set)'),u=field(r,'Close friend / muted username');const milestone=check(r,'Reel view milestones');const categories=[['Likes',1],['Comments and replies',2],['Mentions',4],['Quotes and remixes',8],['Collaboration invitations',16]].map(([label,bit])=>({bit,control:check(r,label)}));const save=btn('Save preferences',()=>write('p_prefs',{hidden_words:words.value,quiet:quiet.checked,voice_comments:voice.checked,reel_milestones:milestone.checked,notif_mask:categories.reduce((mask,x)=>mask|(x.control.checked?x.bit:0),0)}).then(()=>toast('Saved')).catch(error));save.disabled=true;m.append(r,save,btn('Add close friend',()=>write('p_cf',{username:u.value,on:true}).then(()=>toast('Added')).catch(error)),btn('Remove close friend',()=>write('p_cf',{username:u.value,on:false}).then(()=>toast('Removed')).catch(error)),btn('Unmute',()=>write('p_mute',{username:u.value,on:false}).then(()=>toast('Unmuted')).catch(error)));Promise.all([get('p_prefs_get'),get('p_wellbeing_get')]).then(([x,w])=>{if(!m.isConnected)return;words.value=x.hidden_words;quiet.checked=!!Number(x.quiet);voice.checked=!!w.voice_comments;milestone.checked=x.reel_milestones!==false;for(const c of categories)c.control.checked=!!(Number(x.notif_mask??31)&c.bit);save.disabled=false}).catch(error)})}
async function image(f){if(f.size>30000000)throw Error('Choose an image under 30 MB');let im;try{im=await createImageBitmap(f,{imageOrientation:'from-image'})}catch(e){throw Error('Convert the image to JPEG or PNG first')}try{const scale=Math.min(1,1440/Math.max(im.width,im.height)),c=node('canvas');c.width=Math.max(1,Math.round(im.width*scale));c.height=Math.max(1,Math.round(im.height*scale));const ctx=c.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,c.width,c.height);ctx.drawImage(im,0,0,c.width,c.height);return await new Promise((ok,no)=>c.toBlob(b=>b?ok(b):no(Error('Image failed')),'image/jpeg',.82))}finally{im.close()}}
const reelVideoAccept='video/*,.mp4,.mov,.m4v,.webm,.mkv,.avi,.3gp,.3g2,.mpeg,.mpg,.wmv,.flv,.ogv,.mts,.m2ts';
function reelVideoFile(f){return /^video\//i.test(f.type||'')||(!f.type||f.type==='application/octet-stream')&&/\.(mp4|mov|m4v|webm|mkv|avi|3gp|3g2|mpeg|mpg|wmv|flv|ogv|mts|m2ts)$/i.test(f.name||'')}
function standardVideoFile(f){return f.type==='video/mp4'||(!f.type||f.type==='application/octet-stream')&&/\.mp4$/i.test(f.name||'')}
async function importReelVideo(f,c,account,current,signal,status){
 if(!reelVideoFile(f))throw Error('Choose a video from your gallery.');
 const max=Number(c.video_bytes||c.max_bytes)||0,importMax=Number(c.max_bytes)||0;
 if(!f.size)throw Error('This video is empty. Choose another video.');
 if(f.size>max)throw Error('Video exceeds the '+(max/1000000).toFixed(1)+' MB upload limit. Trim or compress it and try again.');
 const direct=standardVideoFile(f);
 // A renderer-equipped host normalizes phone codecs too, not merely file extensions.
 if(c.reel_editor&&f.size<=importMax){
  status('Preparing a compatible video…');
  const form=new FormData();form.append('clip0',f,f.name||'video');
  const response=await fetch('api.php?a=p_reel_import',{method:'POST',body:form,credentials:'same-origin',cache:'no-store',signal,headers:{'X-Req':'1','X-Posts-Account':String(account),'X-Mayuric-Account':String(account)}});
  if(!current()||signal.aborted)throw Error('Video selection cancelled');
  if(!response.ok){const data=await response.json().catch(()=>({}));if(response.status===401||response.status===409&&data.error==='Account changed. Refresh and try again.'){window.MVPosts?.logout({preservePending:response.status===401});me=null;location.reload()}throw Error(data.error||'Video conversion failed. Try a shorter video.')}
  const blob=await response.blob();if(blob.type!=='video/mp4'||!blob.size||blob.size>max)throw Error('Converted video is invalid or exceeds the upload limit.');
  return {blob,poster:await poster(blob)};
 }
 if(!direct){if(c.reel_editor)throw Error('This video exceeds the conversion limit of '+(importMax/1000000).toFixed(1)+' MB. Trim or compress it first.');throw Error('This format needs conversion. Open Browser timeline and add the source, or choose an unedited H.264 MP4.')}
 status('Reading your video…');
 const blob=f.type==='video/mp4'?f:new Blob([f],{type:'video/mp4'});
 if(!await reelPlainMp4(blob,Number(c.video_seconds)||120))throw Error('Choose a non-fragmented standard MP4 or open Browser timeline to re-encode your source.');
 return {blob,poster:await poster(blob)};
}
async function poster(f,at=0){const v=node('video'),u=URL.createObjectURL(f);v.muted=true;v.playsInline=true;try{await new Promise((ok,no)=>{const t=setTimeout(()=>no(Error('Video cannot be decoded')),10000);v.onloadeddata=()=>{clearTimeout(t);ok()};v.onerror=()=>{clearTimeout(t);no(Error('Video cannot be decoded'))};v.preload='auto';v.src=u});if(!v.videoWidth||v.duration>120)throw Error('Choose a standard MP4 under 2 minutes');if(at>0&&Number.isFinite(v.duration)){const target=Math.min(at,Math.max(0,v.duration-.05));if(target>.01)await reelLocalMediaEvent(v,new AbortController().signal,()=>!v.seeking&&v.readyState>=2&&Math.abs(v.currentTime-target)<.1,()=>{v.currentTime=target})}const c=node('canvas'),s=Math.min(1,1080/Math.max(v.videoWidth,v.videoHeight));c.width=Math.round(v.videoWidth*s);c.height=Math.round(v.videoHeight*s);c.getContext('2d').drawImage(v,0,0,c.width,c.height);return await new Promise((ok,no)=>c.toBlob(b=>b?ok(b):no(Error('Poster failed')),'image/jpeg',.8))}finally{v.removeAttribute('src');v.load();URL.revokeObjectURL(u)}}
function upload(s,progress){return new Promise((ok,no)=>{const x=new XMLHttpRequest(),f=new FormData();f.append('media',s.blob,s.video?'video.mp4':'photo.jpg');if(s.uploadAttempt)f.append('attempt',s.uploadAttempt);if(s.poster)f.append('poster',s.poster,'poster.jpg');x.open('POST','api.php?a=p_up');x.setRequestHeader('X-Req','1');x.setRequestHeader('X-Posts-Account',String(me?.id??''));x.timeout=180000;x.upload.onprogress=e=>{if(e.lengthComputable)progress(e.loaded/e.total)};x.onload=()=>{try{const r=JSON.parse(x.responseText);if(x.status>=200&&x.status<300&&r.token)ok(r.token);else no(Object.assign(Error(r.error||'Upload failed'),{status:x.status}))}catch(e){no(Error('Upload response invalid'))}};x.onerror=x.ontimeout=()=>no(Error('Network error — retry'));x.onabort=()=>no(Error('Upload cancelled'));s.xhr=x;x.send(f)})}

function chunkRequest(s,action,form,progress){return new Promise((resolve,reject)=>{const x=new XMLHttpRequest();x.open('POST','api.php?a='+action);x.setRequestHeader('X-Req','1');x.setRequestHeader('X-Posts-Account',String(me?.id??''));x.timeout=90000;s.xhr=x;x.upload.onprogress=e=>{if(e.lengthComputable)progress?.(e.loaded/e.total)};x.onload=()=>{let r;try{r=JSON.parse(x.responseText)}catch(e){reject(Object.assign(Error('Upload response invalid'),{status:x.status}));return}if(x.status>=200&&x.status<300)resolve(r);else reject(Object.assign(Error(r.error||'Upload failed'),{status:x.status}))};x.onerror=x.ontimeout=()=>reject(Error('Network error — retry'));x.onabort=()=>reject(Error('Upload cancelled'));x.send(form)})}
function uploadOffset(status,size,chunk){const offset=Number(status?.received);if(!Number.isSafeInteger(offset)||offset<0||offset>size||offset!==size&&offset%chunk!==0||status?.total!=null&&Number(status.total)!==size||status?.completed&&offset!==size)throw Error('Invalid upload position');return offset}
function uploadToken(value,expected=null){if(typeof value!=='string'||!/^[a-f0-9]{32}$/.test(value)||expected!==null&&value!==expected)throw Error('Invalid upload receipt');return value}
async function resumeVideo(s,progress,checkpoint,stopped){
 const chunk=Number(cfg.chunk_bytes),size=s.blob.size;if(!Number.isSafeInteger(chunk)||chunk<65536||chunk>524288)throw Error('Invalid server chunk limit');if(!Number.isSafeInteger(size)||size<1||size>24000000||!(s.poster instanceof Blob)||!s.poster.size)throw Error('Video or cover unavailable');
 const check=()=>{if(stopped())throw Error('Upload cancelled')};
 const hadSession=!!s.session;if(!hadSession){s.session=key();await checkpoint()}else uploadToken(s.session);
 check();let status;
 if(hadSession){try{status=await get('p_chunk_status',{token:s.session})}catch(e){if(e.status!==404)throw e}}
 check();if(!status){try{status=await write('p_chunk_start',{token:s.session,total:size})}catch(e){if(e.status!==404||!/session (?:expired or )?unavailable/i.test(e.message))throw e;s.session=key();await checkpoint();check();status=await write('p_chunk_start',{token:s.session,total:size})}}
 check();let offset=uploadOffset(status,size,chunk);progress(offset/size*.94);
 while(offset<size){check();const form=new FormData();form.append('token',s.session);form.append('offset',String(offset));const end=Math.min(size,offset+chunk);form.append('chunk',s.blob.slice(offset,end),'chunk.bin');
   let result,attempt=0;while(true){check();try{result=await chunkRequest(s,'p_chunk_put',form,v=>progress((offset+(end-offset)*v)/size*.94));break}catch(e){if(stopped()||!navigator.onLine||e.status&&e.status<500||++attempt>=3)throw e;await new Promise(ok=>setTimeout(ok,500*2**attempt))}}
   check();const next=uploadOffset(result,size,chunk);if(next<end)throw Error('Invalid upload position');offset=next;progress(offset/size*.94)
 }
 check();const form=new FormData();form.append('token',s.session);form.append('poster',s.poster,'poster.jpg');
 try{const r=await chunkRequest(s,'p_chunk_finish',form,v=>progress(.94+.06*v));check();const token=uploadToken(r.token,s.session);progress(1);return token}catch(e){if(/Upload expired or unavailable/.test(e.message)){s.session=null;await checkpoint()}throw e}
}
let cloudBusy=false;
async function draftBlob(token,v){const id=me?.id,g=accountGeneration;const r=await fetch('api.php?a=p_draft_media&token='+encodeURIComponent(token)+'&v='+v,{cache:'no-store',credentials:'same-origin',headers:{'X-Posts-Account':String(id??'')}});if(!r.ok)throw Error('Draft media expired or unavailable');const blob=await r.blob();if(id!==me?.id||g!==accountGeneration)throw Error('Account changed');return blob}
async function hydrateCloudDraft(r,account,stamp){const data=r.data,slides=[];try{for(const x of data.media||[]){if(!x.available)throw Error('Some cloud media expired. Recover the local draft or reselect those files.');if(me?.id!==account||epoch!==stamp)throw Error('Draft recovery cancelled');const video=Number(x.kind)===1,blob=await draftBlob(x.token,video?'feed':'full'),poster=video?await draftBlob(x.token,'full'):null;slides.push({blob,original:blob,video,poster,preview:URL.createObjectURL(poster||blob),alt:x.alt,media_caption:x.media_caption||'',tags:x.tags||[],tag_points:x.tag_points||{},token:x.token,tokenAt:Number(x.created)*1000,catalogueMix:video&&typeof data.music==='string'?data.music:null})}const {media,poll,poll_days,schedule,...details}=data;return {key:r.client_key,details,slides,poll:poll||[],days:Math.max(0,[1,3,7].indexOf(Number(poll_days))),schedule:schedule||'',cloudRevision:r.revision}}catch(e){disposeDraft({slides});throw e}}

function store(k,v){try{if(v===null)localStorage.removeItem(k);else localStorage.setItem(k,JSON.stringify(v))}catch(e){console.debug(e)}}

/* Persistent drafts store blobs, not object URLs or expired staging credentials. */
let draftDB, draftWrites=Promise.resolve(), draftBinary=false;
function dbDraft(){if(!draftDB)draftDB=new Promise((ok,no)=>{const r=indexedDB.open('mayuric-post-drafts',1);r.onupgradeneeded=()=>r.result.createObjectStore('drafts');r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error)}).catch(e=>{draftDB=null;throw e});return draftDB}
async function draftOp(type,id,value){const db=await dbDraft();return new Promise((ok,no)=>{const t=db.transaction('drafts',type==='get'?'readonly':'readwrite'),s=t.objectStore('drafts'),r=type==='get'?s.get(String(id)):type==='put'?s.put(value,String(id)):s.delete(String(id));t.oncomplete=()=>ok(r.result);t.onerror=t.onabort=()=>no(t.error||r.error||Error('Draft storage unavailable'))})}
// Some WebKit storage contexts reject structured-cloned Blob values. Keep the
// same account-scoped IndexedDB record, using typed binary data if needed.
async function draftEncodeBlob(blob){return blob instanceof Blob?{bytes:await blob.arrayBuffer(),mime:blob.type}:null}
function draftDecodeBlob(value){if(value instanceof Blob)return value;if(value?.bytes instanceof ArrayBuffer&&typeof value.mime==='string')return new Blob([value.bytes],{type:value.mime});return null}
async function draftBinarySnapshot(snapshot){
 const slides=[];
 for(const s of snapshot.slides){const blob=await draftEncodeBlob(s.blob);if(!blob)throw Error('Media draft unavailable');
  const original=s.original===s.blob?blob:await draftEncodeBlob(s.original);
  slides.push({...s,blob,original:original||blob,poster:await draftEncodeBlob(s.poster)});
 }
 const reelEdit=snapshot.reelEdit?{...snapshot.reelEdit,clips:await Promise.all(snapshot.reelEdit.clips.map(async x=>({...x,blob:await draftEncodeBlob(x.blob)}))),music:await draftEncodeBlob(snapshot.reelEdit.music),voice:await draftEncodeBlob(snapshot.reelEdit.voice),layers:(snapshot.reelEdit.layers||[]).map(x=>({...x}))}:null;
 return {...snapshot,slides,reelEdit};
}
async function putDraftSnapshot(id,snapshot){
 if(!draftBinary){
  try{return await draftOp('put',id,snapshot)}
  catch(e){if((!snapshot.slides.length&&!snapshot.reelEdit?.clips.length&&!snapshot.reelEdit?.music)||e?.name==='QuotaExceededError')throw e;console.warn('Native media draft write failed; trying binary format',e)}
 }
 const result=await draftOp('put',id,await draftBinarySnapshot(snapshot));draftBinary=true;return result;
}
function persistDraft(id,model){const snapshot={key:model.key,intent:model.intent?{...model.intent}:null,details:{...model.details},poll:[...model.poll],days:model.days||0,schedule:model.schedule||'',cloudRevision:model.cloudRevision??null,reelEdit:model.reelEdit?{...model.reelEdit,clips:model.reelEdit.clips.map(x=>({...x})),layers:(model.reelEdit.layers||[]).map(x=>({...x}))}:null,slides:model.slides.map(s=>({blob:s.blob,original:s.original||s.blob,video:s.video,poster:s.poster,alt:s.alt,media_caption:s.media_caption||'',tags:[...(s.tags||[])],tag_points:JSON.parse(JSON.stringify(s.tag_points||{})),uploadAttempt:s.uploadAttempt||null,edit:s.edit||null,token:s.token||null,tokenAt:s.tokenAt||0,session:s.session||null,catalogueMix:s.catalogueMix??null}))};draftWrites=draftWrites.catch(e=>console.warn(e)).then(()=>putDraftSnapshot(id,snapshot));return draftWrites}
function clearDraft(id,expectedKey=null){draftWrites=draftWrites.catch(e=>console.warn(e)).then(async()=>{
 if(expectedKey===null)return draftOp('delete',id);
 const db=await dbDraft();return new Promise((ok,no)=>{const t=db.transaction('drafts','readwrite'),s=t.objectStore('drafts'),k=String(id),r=s.get(k);r.onsuccess=()=>{if(r.result?.key===expectedKey)s.delete(k)};t.oncomplete=ok;t.onerror=t.onabort=()=>no(t.error||Error('Draft storage unavailable'))})
 });return draftWrites}
function disposeDraft(m){m?.slides?.forEach(s=>{URL.revokeObjectURL(s.preview);s.xhr?.abort()})}
function cancelUpload(s,account){if(s.session&&!s.token&&account===me?.id&&navigator.onLine)write('p_chunk_cancel',{token:s.session}).catch(e=>console.warn('Upload cancellation deferred to expiry',e))}
async function restoreDraft(id){await draftWrites.catch(e=>console.warn(e));try{const r=await draftOp('get',id);if(r){if(r.reelEdit){r.reelEdit.clips=(r.reelEdit.clips||[]).map(x=>({...x,blob:draftDecodeBlob(x.blob)}));if(r.reelEdit.clips.some(x=>!x.blob))throw Error('Stored Reel clips unavailable');r.reelEdit.music=draftDecodeBlob(r.reelEdit.music);r.reelEdit.voice=draftDecodeBlob(r.reelEdit.voice)}r.slides=(r.slides||[]).map(s=>{const blob=draftDecodeBlob(s.blob),original=draftDecodeBlob(s.original),poster=draftDecodeBlob(s.poster);if(!blob)throw Error('Stored draft media unavailable');return {...s,blob,original:original||blob,poster,preview:URL.createObjectURL(poster||blob),token:Date.now()-(s.tokenAt||0)<23*3600000?s.token:null}});return r}}catch(e){console.warn('Persistent media draft unavailable',e)}let r={};try{r=JSON.parse(localStorage.getItem('mpdraft:'+id)||'{}')}catch(e){console.debug(e)}return {key:r.key||key(),details:r.details||{},slides:[],poll:r.poll||[],days:r.days||0,schedule:r.schedule||'',cloudRevision:r.cloudRevision??null}}

/* Author-only publishing job. Persist intent before leaving the composer;
 * a final request can be ambiguous, so never claim it was cancelled. */
let publishJob=null,publishRecovery=null;
function publishCurrent(j){return !!j&&publishJob===j&&me?.id===j.account&&accountGeneration===j.generation}
function stopPublishing(){const j=publishJob;publishJob=null;publishRecovery=null;if(j){j.stopped=true;j.model.slides.forEach(s=>s.xhr?.abort())}paintPublishing()}
function publishCanCancel(j){return !!j.model.intent&&!j.returning&&j.state!=='done'&&j.state!=='saving'&&(!j.model.intent.committing||!j.running)}
function publishLabel(j){return ({saving:'Saving draft…',queued:'Ready to publish',uploading:'Uploading media',offline:'Waiting for connection',committing:'Publishing — checking server',failed:'Could not publish',recovered:'Unfinished post',cancelled:'Draft retained',done:'Post saved'})[j.state]||'Publishing'}
function paintPublishing(){
 const j=publishCurrent(publishJob)?publishJob:null;
 for(const navButton of A('[data-mp-create]')){navButton.textContent='＋';navButton.dataset.pending=j?'1':'0';navButton.setAttribute('aria-label',j?'Create, post upload pending':'Create')}
 for(const host of A('.mp-publish-area')){
  if(!j||host.dataset.publishOwner&&host.dataset.publishOwner!==String(j.account)){host.replaceChildren();host.hidden=true;continue}
  host.hidden=false;
  let card=Q('.mp-publish-card',host);
  if(!card||card.dataset.attempt!==j.model.key){
   card=node('article','mp-card mp-publish-card');card.dataset.attempt=j.model.key;const header=node('div','mp-head'),label=node('strong','',j.model.intent?.reel?'Your pending Reel':'Your pending post');header.append(label,node('small','mp-muted','Only you can see this'));card.append(header);
   const sl=j.model.slides[0];if(sl?.preview){const im=node('img','mp-publish-preview');im.src=sl.preview;im.alt=sl.alt||'Your draft media preview';card.append(im)}else card.append(node('div','mp-publish-preview mp-publish-text','Aa'));
   const caption=node('p','mp-publish-caption',j.model.details.caption|| (j.model.slides.length?'Media post':'Poll post'));card.append(caption);
   if(j.model.intent?.publishAt>Math.floor(Date.now()/1000))card.append(node('small','mp-muted','Scheduled · '+new Date(j.model.intent.publishAt*1000).toLocaleString()));
   const state=node('p','mp-publish-state');state.setAttribute('role','status');state.setAttribute('aria-live','polite');
   const bar=node('progress','mp-publish-progress');bar.max=1;bar.setAttribute('aria-label','Upload progress');
   const actions=node('div','mp-actions'),retry=btn('Retry',()=>runPublishing(j),'mp-primary'),cancel=btn('Cancel · keep draft',()=>cancelPublishing(j));
   retry.dataset.publishRetry='1';cancel.dataset.publishCancel='1';actions.append(retry,cancel);card.append(state,bar,actions);host.replaceChildren(card);
  }
  const p=Q('.mp-publish-progress',card),state=Q('.mp-publish-state',card);
  const value=Math.max(0,Math.min(1,j.progress||0));if(j.state==='committing')p.removeAttribute('value');else p.value=value;
  const label=(j.model.intent?.reel&&j.state==='uploading'?'Posting Reel…':publishLabel(j))+(j.state==='uploading'?' · '+Math.round(value*100)+'%':j.state==='committing'&&j.model.slides.length?' · Media 100% uploaded':'')+(j.error?' · '+j.error:'');
  if(state.textContent!==label)state.textContent=label;
  Q('[data-publish-retry]',card).hidden=j.running||j.returning||!['failed','offline','recovered','queued'].includes(j.state);
  Q('[data-publish-cancel]',card).hidden=!publishCanCancel(j);
 }
}
function publishStatusSheet(){if(!publishCurrent(publishJob))return;sheet('Publishing status',m=>{const host=node('div','mp-publish-area');m.append(host);paintPublishing()})}
async function resumeDirect(s,progress,checkpoint,stopped){
 if(!s.uploadAttempt){s.uploadAttempt=key();await checkpoint()}
 if(stopped())throw Error('Upload cancelled');
 for(let n=0;n<3;n++){if(stopped())throw Error('Upload cancelled');try{const token=await upload(s,progress);if(stopped())throw Error('Upload cancelled');return uploadToken(token)}catch(e){if(stopped()||!navigator.onLine||n===2)throw e;if(/Upload attempt expired/.test(e.message)){s.uploadAttempt=key();await checkpoint()}else if(e.status&&e.status<500||!/network|response invalid/i.test(e.message)&&!e.status)throw e;await new Promise(ok=>setTimeout(ok,400*2**n))}}
}
function newPublishJob(model,account,generation,state='queued'){return {model,account,generation,state,progress:0,error:'',running:false,cancel:false,stopped:false}}
async function recoverPublishing(){
 if(publishCurrent(publishJob))return publishJob;
 if(publishRecovery)return publishRecovery;
 if(!me?.id||!cfg?.enabled||draft)return null;
 const account=me.id,g=accountGeneration;
 const promise=(async()=>{const model=await restoreDraft(account);
  if(me?.id!==account||g!==accountGeneration||draft||publishJob){disposeDraft(model);return null}
  if(!model.intent||typeof model.intent.committing!=='boolean'||typeof model.intent.publishAt!=='number'||!Number.isFinite(model.intent.publishAt)||!/^[a-f0-9]{32}$/.test(model.key)){disposeDraft(model);return null}
  draft=model;publishJob=newPublishJob(model,account,g,'recovered');paintPublishing();return publishJob
 })();publishRecovery=promise;try{return await promise}finally{if(publishRecovery===promise)publishRecovery=null}
}
// Cloud checkpoints are rendered/staged media only; raw sources stay in IndexedDB.
// Never replace a different device's draft, even when an old revision is known.
function canCheckpointCloud(existing,key){return !existing||existing.client_key===key}
async function checkpointReelCloud(j,check){
 const model=j.model;if(!model.intent?.reel)return;
 try{check();const response=await get('p_draft_get');check();const existing=response.draft;if(!canCheckpointCloud(existing,model.key))return;
  const data={...model.details,poll:[],poll_days:[1,3,7][model.days]||1,schedule:model.schedule||'',media:model.slides.map(sl=>({token:sl.token,alt:sl.alt,media_caption:sl.media_caption||'',tags:sl.tags||[],tag_points:sl.tag_points||{}}))};
  const saved=await write('p_draft_save',{revision:existing?.revision??null,client_key:model.key,data});check();model.cloudRevision=saved.revision;await publishCheckpoint(j)
 }catch(e){check();console.warn('Reel cloud checkpoint unavailable; local draft retained',e)}
}
async function publishCheckpoint(j){
 if(!publishCurrent(j)||j.stopped)throw Error('Account changed');
 await persistDraft(j.account,j.model);
}
async function returnPublishDraft(j,confirmed=false){
 if(!publishCurrent(j)||j.returning||!j.model.intent||j.state==='done')return;
 j.returning=true;j.state='saving';j.error='';paintPublishing();
 const intent=j.model.intent,oldKey=j.model.key;
 try{
  if(!confirmed){
   if(!navigator.onLine)throw Error('Connect to cancel safely. Your draft is retained.');
   const receipt=await write('p_publish_cancel',{client_key:oldKey});
   if(!publishCurrent(j))return;
   if(receipt.committed){await finishPublishing(j,receipt);return}
   if(receipt.state!=='cancelled')throw Error('Cancellation not confirmed');
  }
  if(!publishCurrent(j))return;
  if(intent.reel&&navigator.onLine){try{const cloud=await get('p_draft_get');if(!publishCurrent(j))return;if(cloud.draft?.client_key===oldKey)await write('p_draft_del',{revision:cloud.draft.revision})}catch(e){console.warn('Cancelled cloud draft cleanup pending',e)}}if(!publishCurrent(j))return;
  j.model.intent=null;j.model.key=key();j.model.publishing=false;j.model.cloudRevision=null;
  await publishCheckpoint(j);
 }catch(e){
  j.model.intent=intent;j.model.key=oldKey;j.returning=false;j.cancel=false;j.state='failed';j.error=e.message||'Could not cancel safely';paintPublishing();return
 }
 if(!publishCurrent(j))return;
 store('mpdraft:'+j.account,{key:j.model.key,details:j.model.details,poll:j.model.poll,days:j.model.days,schedule:j.model.schedule,cloudRevision:j.model.cloudRevision??null});
 publishJob=null;paintPublishing();if(dialog&&Q('.mp-publish-area',dialog))close();toast('Publishing cancelled. Draft retained.')
}
function cancelPublishing(j){
 if(!publishCurrent(j)||!publishCanCancel(j))return;
 j.cancel=true;j.model.slides.forEach(s=>s.xhr?.abort());
 if(!j.running)returnPublishDraft(j).catch(error)
}
async function finishPublishing(j,receipt){
 if(!publishCurrent(j))return;
 // Remove only this attempt, never a later draft with a different key.
 j.state='done';j.model.publishing=false;j.model.intent=null;
 try{await clearDraft(j.account,j.model.key)}catch(e){console.warn('Published draft cleanup pending',e)}
 if(!publishCurrent(j))return;
 try{const old=JSON.parse(localStorage.getItem('mpdraft:'+j.account)||'null');if(old?.key===j.model.key)store('mpdraft:'+j.account,null)}catch(e){console.warn(e)}
 if(draft===j.model)draft=null;disposeDraft(j.model);publishJob=null;paintPublishing();if(dialog&&Q('.mp-publish-area',dialog))close();
 toast(receipt.state==='scheduled'?'Post scheduled':['deleted','removed'].includes(receipt.state)?'Post was already published and deleted':receipt.state==='archived'?'Post was already published and archived':'Post saved');
 if(home?.isConnected&&lm==='home')renderHome();Q('.mp-profile')?._mpRefreshPublished?.()
}
async function runPublishing(j){
 if(!publishCurrent(j)||j.running||j.stopped||j.returning||!j.model.intent)return;
 j.running=true;j.cancel=false;j.error='';j.model.publishing=true;
 const check=()=>{if(!publishCurrent(j)||j.stopped)throw Error('Account changed');if(j.cancel)throw Error('Cancelled')};
 async function work(){
  check();if(!navigator.onLine){j.state='offline';paintPublishing();return}
  // Resolve an earlier commit before consuming quota or staging new media.
  j.state='queued';paintPublishing();
  const receipt=await get('p_publish_status',{client_key:j.model.key});
  if(!publishCurrent(j))return;if(receipt.committed){await finishPublishing(j,receipt);return}if(receipt.state==='cancelled'){await returnPublishDraft(j,true);return}
  check();const model=j.model,total=model.slides.reduce((sum,s)=>sum+Math.max(1,s.blob.size+(s.poster?.size||0)),0)||1;let completedBytes=0;
  for(let i=0;i<model.slides.length;i++){
   check();const slide=model.slides[i];
   if(slide.token&&Date.now()-slide.tokenAt>=23*3600000){slide.token=null;slide.session=null}
   if(!slide.token){
    j.state='uploading';const progress=v=>{if(publishCurrent(j)&&!j.cancel){j.progress=(completedBytes+Math.max(1,slide.blob.size+(slide.poster?.size||0))*v)/total;paintPublishing()}};
    const checkpoint=()=>{check();return publishCheckpoint(j)};
    const token=slide.video&&cfg.chunk_bytes>=65536?await resumeVideo(slide,progress,checkpoint,()=>j.cancel||!publishCurrent(j)):await resumeDirect(slide,progress,checkpoint,()=>j.cancel||!publishCurrent(j));
    if(!publishCurrent(j))return;slide.token=token;slide.tokenAt=Date.now();await publishCheckpoint(j);check();
   }
   completedBytes+=Math.max(1,slide.blob.size+(slide.poster?.size||0));j.progress=completedBytes/total;paintPublishing()
  }
  check();await checkpointReelCloud(j,check);check();model.intent.committing=true;j.state='committing';paintPublishing();await publishCheckpoint(j);check();
  const result=await write('p_create',{...model.details,client_key:model.key,poll:model.poll.map(v=>v.trim()).filter(Boolean),poll_days:[1,3,7][model.days],publish_at:model.intent.publishAt,media:model.slides.map(sl=>({token:sl.token,alt:sl.alt,media_caption:sl.media_caption||'',tags:sl.tags||[],tag_points:sl.tag_points||{}}))});
  if(!publishCurrent(j))return;if(!valid(result.pk))throw Error('Publishing confirmation unavailable');
  await finishPublishing(j,{pk:result.pk,state:result.state||(model.intent.publishAt>Math.floor(Date.now()/1000)?'scheduled':'published')})
 }
 try{
  // Where available, prevent two tabs uploading the same attempt together.
  if(navigator.locks?.request){await navigator.locks.request('mayuric-publish:'+j.account+':'+j.model.key,{ifAvailable:true},async lock=>{if(!lock)throw Error('This post is being published in another tab');await work()})}
  else await work()
 }catch(e){
  if(!publishCurrent(j))return;
  if(j.cancel&&j.model.intent&&!j.model.intent.committing){await returnPublishDraft(j);return}
  j.state=offlineError(e)?'offline':'failed';j.error=e?.message||'Retry to check server status';
  if(/Upload expired or unavailable/.test(j.error)){j.model.slides.forEach(sl=>{sl.token=null;sl.uploadAttempt=null;sl.tokenAt=0;sl.session=null});await publishCheckpoint(j).catch(console.warn)}
 }finally{j.running=false;j.model.publishing=false;if(publishCurrent(j)){paintPublishing();if(j.cancel&&publishCanCancel(j))await returnPublishDraft(j)}}
}
window.addEventListener('online',()=>{const j=publishJob;if(publishCurrent(j)&&j.state==='offline'&&!j.cancel)runPublishing(j)});

const defaultEdit={ratio:'original',filter:'normal',brightness:100,contrast:100,saturation:100,text:'',textSize:5,cx:.5,cy:.5,zoom:1,rotation:0,flip:false,textColor:'white',textY:86,textBackground:false};
async function editImage(blob,options,edge=1440){
 const im=await createImageBitmap(blob,{imageOrientation:'from-image'});try{
 const rotation=[0,90,180,270].includes(options.rotation)?options.rotation:0;let source=im;if(rotation||options.flip){const oriented=node('canvas'),swap=rotation===90||rotation===270;oriented.width=swap?im.height:im.width;oriented.height=swap?im.width:im.height;const oc=oriented.getContext('2d');oc.translate(oriented.width/2,oriented.height/2);oc.rotate(rotation*Math.PI/180);oc.scale(options.flip?-1:1,1);oc.drawImage(im,-im.width/2,-im.height/2);source=oriented}
 const ratios={'1:1':1,'4:5':.8,'16:9':16/9,'9:16':9/16},ratio=ratios[options.ratio]||source.width/source.height;
 let w=source.width,h=source.height;if(w/h>ratio)w=h*ratio;else h=w/ratio;const zoom=Math.max(1,Math.min(3,Number(options.zoom)||1));w/=zoom;h/=zoom;const anchor=(v)=>Number.isFinite(Number(v))?Math.max(0,Math.min(1,Number(v))):.5;const sx=(source.width-w)*anchor(options.cx),sy=(source.height-h)*anchor(options.cy);
 const scale=Math.min(1,edge/Math.max(w,h)),c=node('canvas');c.width=Math.max(1,Math.round(w*scale));c.height=Math.max(1,Math.round(h*scale));const ctx=c.getContext('2d',{alpha:false});
 ctx.fillStyle='#fff';ctx.fillRect(0,0,c.width,c.height);
 const filters={normal:'',mono:' grayscale(1)',warm:' sepia(.22) saturate(1.2)',cool:' hue-rotate(12deg) saturate(.88)'};
 const f='brightness('+Number(options.brightness)+'%) contrast('+Number(options.contrast)+'%) saturate('+Number(options.saturation)+'%)'+(filters[options.filter]||'');
 if('filter' in ctx){ctx.filter=f;ctx.drawImage(source,sx,sy,w,h,0,0,c.width,c.height)}
 else {ctx.drawImage(source,sx,sy,w,h,0,0,c.width,c.height);const data=ctx.getImageData(0,0,c.width,c.height),a=data.data,br=options.brightness/100,co=options.contrast/100,sa=options.filter==='mono'?0:options.saturation/100;for(let i=0;i<a.length;i+=4){let r=a[i],g=a[i+1],b=a[i+2],l=.213*r+.715*g+.072*b;r=(l+(r-l)*sa)*br;g=(l+(g-l)*sa)*br;b=(l+(b-l)*sa)*br;a[i]=(r-128)*co+128+(options.filter==='warm'?10:0);a[i+1]=(g-128)*co+128;a[i+2]=(b-128)*co+128+(options.filter==='cool'?12:0)}ctx.putImageData(data,0,0)}
 if(typeof options.text==='string'&&options.text.trim()){ctx.filter='none';const text=options.text.slice(0,80),size=Math.max(16,c.width*Math.max(2,Math.min(10,Number(options.textSize)||5))/100);ctx.font='700 '+size+'px system-ui, sans-serif';ctx.textAlign='center';ctx.textBaseline='middle';ctx.lineWidth=Math.max(2,size*.08);ctx.strokeStyle='#000b';const y=c.height*Math.max(.1,Math.min(.9,Number(options.textY||86)/100));if(options.textBackground){ctx.fillStyle='#000b';const width=Math.min(c.width*.94,ctx.measureText(text).width+size);ctx.fillRect((c.width-width)/2,y-size*.75,width,size*1.5)}ctx.fillStyle=options.textColor==='yellow'?'#ffe56b':options.textColor==='black'?'#171717':'#fff';ctx.strokeText(text,c.width/2,y,c.width*.9);ctx.fillText(text,c.width/2,y,c.width*.9)}
  return await new Promise((ok,no)=>c.toBlob(b=>b?ok(b):no(Error('Image encoding failed')),'image/jpeg',.82))
 }finally{im.close()}
}

function positionTags(sl,host,onSave){
 const panel=node('div','mp-editor mp-tag-editor'),stage=node('div','mp-tag-stage'),im=node('img'),points=JSON.parse(JSON.stringify(sl.tag_points||{}));im.src=sl.preview;im.alt='Photo to position account tags';stage.append(im);const names=sl.tags||[],choice=select(panel,'Account to position',names,0);const x=field(panel,'Horizontal tag position','range','5000'),y=field(panel,'Vertical tag position','range','5000');for(const el of [x,y]){el.min=0;el.max=10000;el.step=100}function draw(){A('.mp-tag-position',stage).forEach(n=>n.remove());for(const name of names){const p=points[name]||{x:5000,y:5000},pin=node('span','mp-tag-position','@'+name);pin.style.left=p.x/100+'%';pin.style.top=p.y/100+'%';stage.append(pin)}const p=points[names[+choice.value]]||{x:5000,y:5000};x.value=p.x;y.value=p.y}
 function move(a,b){const name=names[+choice.value];if(!name)return;points[name]={x:Math.max(0,Math.min(10000,Math.round(a))),y:Math.max(0,Math.min(10000,Math.round(b)))};draw()}
 stage.onclick=e=>{const rect=im.getBoundingClientRect();if(rect.width&&rect.height)move((e.clientX-rect.left)/rect.width*10000,(e.clientY-rect.top)/rect.height*10000)};choice.onchange=draw;x.oninput=y.oninput=()=>move(+x.value,+y.value);
 const cleanup=()=>panel.remove();panel._mpCleanup=cleanup;panel.prepend(node('h3','','Position photo tags'),stage);panel.append(node('p','mp-muted','Tap the photo or use sliders to place the selected tag. Re-cropping resets positions.'),btn('Save tag positions',()=>{sl.tag_points=points;cleanup();onSave()},'mp-primary'),btn('Cancel',cleanup));host.append(panel);draw();
}
function tagSettings(){
 sheet('Photo tags',m=>{const r=node('div','mp-pad'),status=node('p','mp-muted','Loading…'),policy=select(r,'Who can tag you',['Automatically approve','Approve manually','Do not allow new tags'],0),list=node('div','mp-comments');policy.disabled=true;r.append(status,list);m.append(r);
 const save=btn('Save tag preference',async()=>{save.disabled=true;try{await write('p_tag_policy_set',{mode:+policy.value});toast('Tag preference saved')}catch(e){error(e)}finally{save.disabled=false}},'mp-primary');save.disabled=true;r.prepend(save);
 async function refresh(){try{const data=await get('p_tag_inbox');if(!m.isConnected)return;list.replaceChildren();for(const t of data.items){const row=node('div','mp-comment'),link=node('a','mp-link','@'+t.username+' · media '+(Number(t.pos)+1));link.href='#/p/'+t.pk;row.append(link);for(const [label,approve] of [['Approve',true],['Decline',false]])row.append(btn(label,async()=>{try{await write('p_tag_decide',{pk:t.pk,pos:Number(t.pos),approve});await refresh()}catch(e){error(e)}}));list.append(row)}status.textContent=data.items.length?'Pending tag requests':'No pending tag requests'}catch(e){status.textContent='Could not load requests';error(e)}}
 get('p_tag_policy_get').then(data=>{if(m.isConnected){policy.value=String(data.mode);policy.disabled=save.disabled=false}}).catch(error);refresh()
 })
}

function mediaEditor(sl,host,onSave){
 const panel=node('div','mp-editor'),preview=node('img');preview.alt='Edited photo preview';const original=sl.original||sl.blob,opts={...defaultEdit,...sl.edit};let ticket=0,timer=0,objectURL=null,closed=false;
 const cleanup=()=>{closed=true;clearTimeout(timer);if(objectURL)URL.revokeObjectURL(objectURL);panel.remove()};panel._mpCleanup=cleanup;
 const render=()=>{clearTimeout(timer);const t=++ticket;timer=setTimeout(async()=>{try{const blob=await editImage(original,opts,640);if(closed||t!==ticket||!panel.isConnected)return;if(objectURL)URL.revokeObjectURL(objectURL);objectURL=URL.createObjectURL(blob);preview.src=objectURL}catch(e){error(e)}},90)};
 const top=node('div','mp-edit-top'),cancel=btn('‹',cleanup,'mp-icon'),heading=node('strong','','Edit photo'),done=btn('✓',async()=>{if(done.disabled)return;done.disabled=true;try{const b=await editImage(original,opts);if(b.size>cfg.image_bytes)throw Error('Edited image exceeds upload limit');if(closed||!panel.isConnected)return;URL.revokeObjectURL(sl.preview);sl.original=original;sl.blob=b;sl.preview=URL.createObjectURL(b);if(['ratio','rotation','flip','cx','cy','zoom'].some(k=>opts[k]!==({...defaultEdit,...sl.edit})[k]))sl.tag_points={};sl.edit={...opts};sl.token=null;sl.uploadAttempt=null;sl.tokenAt=0;cleanup();onSave()}catch(e){error(e);done.disabled=false}},'mp-icon');cancel.setAttribute('aria-label','Cancel edit');done.setAttribute('aria-label','Done editing');top.append(cancel,heading,done);panel.append(top,preview);const toolbar=node('div','mp-edit-toolbar'),controls=node('div','mp-edit-controls');panel.append(toolbar,controls);
 const crop=node('section'),filterPanel=node('section'),adjust=node('section'),textPanel=node('section');controls.append(crop,filterPanel,adjust,textPanel);const entries=[['Crop','<rect x="4" y="4" width="16" height="16" rx="1"/><path d="M8 2v14h14"/>',crop],['Filter','<circle cx="8" cy="9" r="5"/><circle cx="16" cy="9" r="5"/><circle cx="12" cy="16" r="5"/>',filterPanel],['Adjust','<path d="M4 7h16M4 12h16M4 17h16"/><circle cx="8" cy="7" r="2"/><circle cx="15" cy="12" r="2"/><circle cx="10" cy="17" r="2"/>',adjust],['Text','<path d="M4 19 10 5l6 14M6 14h8M17 13h5"/>',textPanel]];let active='Crop';
 const selectTool=name=>{active=name;for(const b of A('button',toolbar))b.setAttribute('aria-pressed',String(b.dataset.tool===name));for(const [label,,el] of entries)el.hidden=label!==name};for(const [label,path] of entries){const b=btn('',()=>selectTool(label),'mp-edit-tool');b.dataset.tool=label;const icon=node('span');icon.innerHTML=ic(path);b.append(icon,node('span','',label));toolbar.append(b)}
 const ratio=select(crop,'Aspect ratio',['Original','1:1','4:5','16:9','9:16'],Math.max(0,['original','1:1','4:5','16:9','9:16'].indexOf(opts.ratio)));ratio.onchange=()=>{opts.ratio=['original','1:1','4:5','16:9','9:16'][+ratio.value];render()};const zoom=field(crop,'Crop zoom','range',String(opts.zoom));zoom.min=1;zoom.max=3;zoom.step=.05;zoom.oninput=()=>{opts.zoom=+zoom.value;render()};const orient=node('div','mp-actions'),flip=btn('Flip horizontal',()=>{opts.flip=!opts.flip;flip.setAttribute('aria-pressed',String(opts.flip));render()});flip.setAttribute('aria-pressed',String(opts.flip));orient.append(btn('Rotate left',()=>{opts.rotation=(opts.rotation+270)%360;opts.cx=opts.cy=.5;render()}),btn('Rotate right',()=>{opts.rotation=(opts.rotation+90)%360;opts.cx=opts.cy=.5;render()}),flip);crop.append(orient,node('p','mp-muted','Drag the preview to position your crop.'));let point=null;preview.onpointerdown=e=>{if(active!=='Crop'||e.button!==0)return;preview.setPointerCapture(e.pointerId);point={x:e.clientX,y:e.clientY,cx:opts.cx,cy:opts.cy};e.preventDefault()};preview.onpointermove=e=>{if(!point)return;opts.cx=Math.max(0,Math.min(1,point.cx-(e.clientX-point.x)/Math.max(1,preview.clientWidth)));opts.cy=Math.max(0,Math.min(1,point.cy-(e.clientY-point.y)/Math.max(1,preview.clientHeight)));render()};preview.onpointerup=preview.onpointercancel=()=>point=null;
 const filters=node('div','mp-filter-options');filterPanel.append(filters);for(const [name,value] of [['Natural','normal'],['Mono','mono'],['Warm','warm'],['Cool','cool']]){const b=btn(name,()=>{opts.filter=value;for(const x of A('button',filters))x.setAttribute('aria-pressed',String(x.dataset.filter===value));render()});b.dataset.filter=value;b.setAttribute('aria-pressed',String(opts.filter===value));filters.append(b)}
 for(const k of ['brightness','contrast','saturation']){const l=node('label','mp-field',k[0].toUpperCase()+k.slice(1)),r=node('input');r.type='range';r.min=50;r.max=150;r.value=opts[k];r.oninput=()=>{opts[k]=+r.value;render()};l.append(r);adjust.append(l)}
 const overlay=field(textPanel,'Text overlay','text',opts.text||'');overlay.maxLength=80;overlay.oninput=()=>{opts.text=overlay.value;render()};const size=field(textPanel,'Text size','range',String(opts.textSize||5));size.min=2;size.max=10;size.oninput=()=>{opts.textSize=+size.value;render()};const ink=select(textPanel,'Text color',['White','Yellow','Black'],Math.max(0,['white','yellow','black'].indexOf(opts.textColor)));ink.onchange=()=>{opts.textColor=['white','yellow','black'][+ink.value];render()};const y=field(textPanel,'Text vertical position','range',String(opts.textY));y.min=10;y.max=90;y.value=String(opts.textY);y.oninput=()=>{opts.textY=+y.value;render()};const bg=check(textPanel,'Text background',opts.textBackground);bg.onchange=()=>{opts.textBackground=bg.checked;render()};selectTool('Crop');host.append(panel);render();
}
function videoEditor(sl,host,onSave){
 const panel=node('div','mp-editor'),v=node('video'),u=URL.createObjectURL(sl.blob);v.src=u;v.playsInline=true;v.muted=true;v.controls=true;v.preload='metadata';
 const cleanup=()=>{v.pause();v.removeAttribute('src');v.load();URL.revokeObjectURL(u);panel.remove()};panel._mpCleanup=cleanup;panel.append(v,node('p','mp-muted','Scrub to a frame, then choose it as the cover.'));
 panel.append(btn('Use this frame',async()=>{try{if(v.readyState<2||!v.videoWidth)throw Error('Wait for the video to load');const c=node('canvas'),s=Math.min(1,1080/Math.max(v.videoWidth,v.videoHeight));c.width=Math.round(v.videoWidth*s);c.height=Math.round(v.videoHeight*s);c.getContext('2d').drawImage(v,0,0,c.width,c.height);const b=await new Promise((ok,no)=>c.toBlob(b=>b?ok(b):no(Error('Poster failed')),'image/jpeg',.82));if(!panel.isConnected)return;URL.revokeObjectURL(sl.preview);sl.poster=b;sl.preview=URL.createObjectURL(b);sl.token=null;sl.uploadAttempt=null;sl.tokenAt=0;sl.session=null;cleanup();onSave()}catch(e){error(e)}},'mp-primary'),btn('Cancel',cleanup));host.append(panel);
}



// Phase 5.3: local-only bounded AVC/AAC export. No CDN or remote encoder.
function reelCatalogueDraftIssue(model,data){
 const rendered=model.slides?.[0]?.catalogueMix??model.reelEdit?.catalogueRendered??null;
 const requested=data.music||null;
 if(rendered!==requested)return 'Catalogue audio changed. Open Browser timeline and export from source clips before sharing or saving.';
 return '';
}
function reelAudioFade(duration,fade=0){if(!Number.isFinite(duration)||duration<=0||!Number.isFinite(fade)||fade<0||fade>2)throw Error('Invalid audio fade');return Math.min(fade,duration/2)}
function reelAudioRender(Context,buffer,start,span,speed,gain,fade,frames){
 if(!Number.isInteger(frames)||frames<1||frames>2880000||![start,span,speed,gain].every(Number.isFinite)||start<0||span<=0||speed<.5||speed>2||gain<0||gain>1)throw Error('Invalid audio mix');
 const graph=new Context(2,frames,48000),source=graph.createBufferSource(),volume=graph.createGain(),f=reelAudioFade(span,fade);
 source.buffer=buffer;source.playbackRate.value=speed;source.connect(volume);volume.connect(graph.destination);
 volume.gain.setValueAtTime(f?0:gain,0);if(f){volume.gain.linearRampToValueAtTime(gain,f);volume.gain.setValueAtTime(gain,span-f);volume.gain.linearRampToValueAtTime(0,span)}
 source.start(0,start,Math.min(buffer.duration-start,span*speed));return graph.startRendering();
}
async function reelCatalogueBlob(track,signal,current){
 if(!/^l:[A-Za-z0-9_-][A-Za-z0-9_.-]{0,55}\.(mp3|m4a|aac|ogg|wav)$/i.test(track))throw Error('Track unavailable');
 const validate=async()=>{const r=await reelLocalAwait(get('p_audio_get',{id:'catalogue:'+track}),signal);if(!current()||signal.aborted||r.audio?.id!=='catalogue:'+track||r.audio.kind!=='catalogue'||!r.audio.can_reuse)throw Error('Track unavailable')};
 await validate();const res=await reelLocalAwait(fetch('music/'+encodeURIComponent(track.slice(2)),{credentials:'same-origin',cache:'no-store',redirect:'error',signal}),signal);
 if(!res.ok||!res.body||!/^audio\//i.test(res.headers.get('Content-Type')||'')&&!/^application\/octet-stream/i.test(res.headers.get('Content-Type')||''))throw Error('Track file unavailable');
 const reader=res.body.getReader(),chunks=[];let bytes=0;try{while(true){const {done,value}=await reelLocalAwait(reader.read(),signal);if(done)break;bytes+=value.byteLength;if(bytes>6000000||!current())throw Error('Catalogue track exceeds browser mixing limit or account changed');chunks.push(value)}}finally{reader.cancel().catch(()=>{});reader.releaseLock()}
 if(!bytes)throw Error('Empty track');await validate();return new Blob(chunks,{type:res.headers.get('Content-Type')||'audio/mpeg'})
}
function reelLocalPlan(edit,c){
 const limit=Math.min(Number(c.max_bytes),Number(c.video_bytes||c.max_bytes),24000000),max=Math.min(60,Number(c.video_seconds)||60);
 if(!Number.isFinite(limit)||limit<100000||!Array.isArray(edit.clips)||!edit.clips.length||edit.clips.length>5)throw Error('Invalid export limits or clips');
 const duration=edit.clips.reduce((n,x)=>{
  if(!(x.blob instanceof Blob)||!x.blob.size||![x.start,x.end,x.duration].every(Number.isFinite)||x.start<0||x.end>x.duration+.001||x.end-x.start<.249999||x.duration>120)throw Error('Invalid clip bounds');
  if(!reelEditPresets().includes(x.filter||'original')||!['cut','fade'].includes(x.transition||'cut')||!reelEditValidClip(x))throw Error('Invalid effect or speed');return n+reelEditLength(x)
 },0);
 if(duration<.25||!reelEditValidLayers(edit.layers)||!Number.isFinite(edit.coverAt??0)||(edit.coverAt??0)<0)throw Error('Invalid timeline decorations');
 if(duration>max+.00001||edit.clips.reduce((n,x)=>n+x.blob.size,(edit.music?.size||0)+(edit.voice?.size||0))>24000000||edit.voice&&(!(edit.voice instanceof Blob)||edit.voice.size>6000000||!Number.isFinite(edit.voiceGain??1)||(edit.voiceGain??1)<0||(edit.voiceGain??1)>1)||edit.music&&(!(edit.music instanceof Blob)||edit.music.size>6000000))throw Error('Timeline exceeds local export limits');
 reelAudioFade(duration,edit.audioFade??0);if(![edit.original,edit.musicGain].every(x=>Number.isFinite(x)&&x>=0&&x<=1)||!Number.isFinite(edit.musicStart)||edit.musicStart<0||edit.musicStart>600)throw Error('Invalid audio settings');
 const audioBitrate=96000,budget=Math.floor(limit*.9),bitrate=Math.min(2500000,Math.floor((budget-32768)*8/duration)-audioBitrate);
 if(bitrate<100000)throw Error('Upload limit is too small. Trim the timeline.');
 return {duration,budget,bitrate,audioBitrate,fps:24,width:540,height:960,reduced:bitrate<2500000}
}
// Phase 5.4: bounded local edit data, shared preview and render.
function reelEditPresets(){return ['original','warm','cool','mono','vivid','soft','vintage','dramatic','fade','noir']}
function reelEditLength(x){return (x.end-x.start)/(x.speed??1)}
function reelEditValidClip(x){return [['speed',.5,2,1],['intensity',0,1,1],['brightness',.5,1.5,1],['contrast',.5,1.5,1],['saturation',0,2,1],['warmth',-1,1,0]].every(([k,min,max,def])=>{const n=x[k]??def;return Number.isFinite(n)&&n>=min&&n<=max})}
function reelEditSplit(clips,index,at){const x=clips[index];if(!x||clips.length>=5||!Number.isFinite(at)||at-x.start<.25||x.end-at<.25)return false;clips.splice(index,1,{...x,end:at},{...x,start:at});return true}
function reelEditFilter(x){const a=x.intensity??1,b=x.brightness??1,c=x.contrast??1,s=x.saturation??1,w=x.warmth??0;
 const f={original:[],warm:[['sepia',.25,0],['saturate',1.15,1]],cool:[['hue-rotate',10,0,'deg'],['saturate',.9,1]],mono:[['grayscale',1,0]],vivid:[['saturate',1.35,1],['contrast',1.08,1]],soft:[['contrast',.9,1],['brightness',1.03,1],['saturate',.85,1]],vintage:[['sepia',.65,0],['contrast',.85,1]],dramatic:[['contrast',1.4,1],['saturate',.75,1]],fade:[['contrast',.75,1],['brightness',1.12,1]],noir:[['grayscale',1,0],['contrast',1.45,1]]};
 const parts=(reelEditPresets().includes(x.filter)?f[x.filter]:[]).filter(()=>a!==0).map(([name,to,from,unit=''])=>name+'('+(from+(to-from)*a).toFixed(3)+unit+')');
 if(b!==1)parts.push('brightness('+b+')');if(c!==1)parts.push('contrast('+c+')');if(s!==1)parts.push('saturate('+s+')');if(w>0)parts.push('sepia('+(w*.4)+')');if(w<0)parts.push('hue-rotate('+(-w*15)+'deg)');return parts.join(' ')||'none'}
// Canvas filter is not available on every WebCodecs browser. Compose the
// bounded, generated CSS colour functions into a single RGB matrix for export.
function reelEditColorMatrix(filter){
 const identity=[1,0,0,0,0,1,0,0,0,0,1,0];let out=identity.slice();if(filter==='none')return out;
 for(const token of filter.split(' ')){
  const m=/^(brightness|contrast|saturate|sepia|grayscale|hue-rotate)\((-?\d+(?:\.\d+)?)(deg)?\)$/.exec(token);if(!m)throw Error('Invalid colour filter');
  const n=Number(m[2]),kind=m[1];if(!Number.isFinite(n)||n<0||n>(kind==='hue-rotate'?360:3)||!!m[3]!== (kind==='hue-rotate'))throw Error('Invalid colour filter bounds');
  let a=identity.slice();
  if(kind==='brightness'){a[0]=a[5]=a[10]=n}
  else if(kind==='contrast'){a[0]=a[5]=a[10]=n;a[3]=a[7]=a[11]=127.5*(1-n)}
  else if(kind==='saturate'||kind==='grayscale'||kind==='sepia'){
   const base=kind==='sepia'?[.393,.769,.189,.349,.686,.168,.272,.534,.131]:kind==='grayscale'?[.2126,.7152,.0722,.2126,.7152,.0722,.2126,.7152,.0722]:[.213,.715,.072,.213,.715,.072,.213,.715,.072];
   const amount=kind==='saturate'?1-n:n;
   for(let r=0;r<3;r++)for(let c=0;c<3;c++)a[r*4+c]=(r===c?1:0)*(1-amount)+base[r*3+c]*amount;
  }else{
   const c=Math.cos(n*Math.PI/180),s=Math.sin(n*Math.PI/180);
   a=[.213+.787*c-.213*s,.715-.715*c-.715*s,.072-.072*c+.928*s,0,.213-.213*c+.143*s,.715+.285*c+.140*s,.072-.072*c-.283*s,0,.213-.213*c-.787*s,.715-.715*c+.715*s,.072+.928*c+.072*s,0];
  }
  const next=[];for(let r=0;r<3;r++){for(let c=0;c<3;c++)next.push(a[r*4]*out[c]+a[r*4+1]*out[4+c]+a[r*4+2]*out[8+c]);next.push(a[r*4]*out[3]+a[r*4+1]*out[7]+a[r*4+2]*out[11]+a[r*4+3])}out=next
 }return out
}
function reelEditColorPixels(data,m){for(let i=0;i<data.length;i+=4){const r=data[i],g=data[i+1],b=data[i+2];data[i]=m[0]*r+m[1]*g+m[2]*b+m[3];data[i+1]=m[4]*r+m[5]*g+m[6]*b+m[7];data[i+2]=m[8]*r+m[9]*g+m[10]*b+m[11]}return data}
function reelEditValidLayers(layers){return layers==null||Array.isArray(layers)&&layers.length<=8&&layers.every(x=>x&&['text','caption','sticker'].includes(x.kind)&&typeof x.text==='string'&&x.text.length>0&&x.text.length<=120&&['sans-serif','serif','monospace'].includes(x.font)&&/^#[0-9a-f]{6}$/i.test(x.color)&&typeof x.background==='boolean'&&[x.x,x.y,x.start,x.end].every(Number.isFinite)&&x.x>=.05&&x.x<=.95&&x.y>=.05&&x.y<=.95&&x.start>=0&&x.end>x.start&&x.end<=60)}
function reelEditPaint(ctx,layers,time,w,h){for(const x of layers||[]){if(time<x.start||time>=x.end)continue;ctx.save();const size=Math.max(12,Math.round(w*(x.kind==='sticker'?.12:.055)));ctx.font='600 '+size+'px '+x.font;ctx.textAlign='center';ctx.textBaseline='middle';const max=w*.85,width=Math.min(max,ctx.measureText(x.text).width),px=Math.max(width/2+8,Math.min(w-width/2-8,x.x*w)),py=Math.max(size,Math.min(h-size,x.y*h));if(x.background){ctx.fillStyle='rgba(0,0,0,.7)';ctx.fillRect(px-width/2-6,py-size*.65,width+12,size*1.3)}ctx.fillStyle=x.color;ctx.fillText(x.text,px,py,max);ctx.restore()}}
function reelEditLocalOnly(edit){return !!(edit.catalogueTrack||edit.audioFade>0||edit.voice||edit.layers?.length||edit.coverAt>0||edit.clips.some(x=>(x.speed??1)!==1||(x.intensity??1)!==1||(x.brightness??1)!==1||(x.contrast??1)!==1||(x.saturation??1)!==1||(x.warmth??0)!==0||!reelEditPresets().slice(0,6).includes(x.filter||'original')))}
function reelLocalSupported(env=window){return !!(env.isSecureContext&&env.VideoEncoder?.isConfigSupported&&env.AudioEncoder?.isConfigSupported&&env.VideoFrame&&env.AudioData&&(env.OfflineAudioContext||env.webkitOfflineAudioContext))}
// Probe one native encoder at a time. A rejected/unsupported video codec
// must not launch a second native encoder probe; never retry automatically.
async function reelCodecSupport(env,vc,ac,signal,ms=5000){
 const video=await reelLocalAwait(env.VideoEncoder.isConfigSupported(vc),signal,ms);
 if(video?.supported!==true||signal.aborted)return false;
 const audio=await reelLocalAwait(env.AudioEncoder.isConfigSupported(ac),signal,ms);
 return audio?.supported===true&&!signal.aborted
}
let reelCapabilityPending=null;
function reelLocalCapability(){
 if(!reelLocalSupported())return Promise.resolve(false);
 if(reelCapabilityPending)return reelCapabilityPending;
 const controller=new AbortController();
 reelCapabilityPending=reelCodecSupport(window,
  {codec:'avc1.42E01F',width:540,height:960,bitrate:1400000,framerate:24,latencyMode:'realtime',avc:{format:'avc'}},
  {codec:'mp4a.40.2',sampleRate:48000,numberOfChannels:2,bitrate:96000},
  controller.signal).catch(()=>false).finally(()=>{reelCapabilityPending=null});
 return reelCapabilityPending
}
async function reelPlainMp4(blob,maxSeconds=120){
 if(!(blob instanceof Blob)||blob.size<24||blob.size>24000000)return false;
 const walk=async(start,end)=>{const a=[];for(let at=start;at<end;){if(a.length>=256||end-at<8)throw Error('Invalid MP4');const h=new DataView(await blob.slice(at,at+8).arrayBuffer()),n=h.getUint32(0),type=String.fromCharCode(...new Uint8Array(h.buffer,4,4));if(n<8||n>end-at)throw Error('Invalid MP4');a.push({type,start:at+8,end:at+n});at+=n}return a};
 try{const top=await walk(0,blob.size);if(top[0]?.type!=='ftyp'||top.some(x=>x.type==='moof')||!top.some(x=>x.type==='mdat'))return false;const movies=top.filter(x=>x.type==='moov');if(movies.length!==1)return false;const children=await walk(movies[0].start,movies[0].end);if(children.some(x=>x.type==='mvex'))return false;const mv=children.find(x=>x.type==='mvhd');if(!mv||mv.end-mv.start<20)return false;const h=new DataView(await blob.slice(mv.start,mv.start+20).arrayBuffer()),duration=h.getUint32(16)/h.getUint32(12);return h.getUint8(0)===0&&Number.isFinite(duration)&&duration>=.25&&duration<=maxSeconds&&children.some(x=>x.type==='trak')}catch{return false}
}
// Restricted ISO BMFF writer: ordered AVC samples, AAC-LC, one chunk per track,
// 32-bit offsets (24 MB cap), and front-loaded moov. Reject reordered samples.
function reelLocalMux(video,audio,p){
 const u8=(...a)=>Uint8Array.from(a),u16=n=>u8(n>>>8,n),u32=n=>u8(n>>>24,n>>>16,n>>>8,n),z=n=>new Uint8Array(n),str=s=>u8(...Array.from(s,c=>c.charCodeAt(0)));
 const join=(...a)=>{const out=new Uint8Array(a.reduce((n,x)=>n+x.length,0));let at=0;for(const x of a){out.set(x,at);at+=x.length}return out};
 const box=(name,...a)=>join(u32(8+a.reduce((n,x)=>n+x.length,0)),str(name),...a),full=(name,flags,...a)=>box(name,u32(flags),...a);
 const matrix=join(u32(65536),z(12),u32(65536),z(12),u32(1073741824));
 const desc=(tag,data)=>{let n=data.length,parts=[n&127];while(n>>=7)parts.unshift((n&127)|128);return join(u8(tag,...parts),data)};
 const avc=video.description,asc=audio.description;
 if(!avc||avc.length<7||avc[0]!==1||!asc||asc.length<2||!video.samples.length||!audio.samples.length||!video.samples[0].key)throw Error('Missing MP4 codec configuration');
 const tracks=[{...video,id:1,scale:1000000,video:true},{...audio,id:2,scale:48000,video:false}];
 for(const t of tracks){if(t.samples.length>6000||t.samples.some((s,i)=>!(s.data instanceof Uint8Array)||!s.data.length||!Number.isInteger(s.duration)||s.duration<=0||!Number.isFinite(s.timestamp)||i&&s.timestamp<=t.samples[i-1].timestamp))throw Error('Unsupported sample order');t.duration=t.samples.reduce((n,s)=>n+s.duration,0);t.bytes=t.samples.reduce((n,s)=>n+s.data.length,0);t.ms=Math.ceil(t.duration/t.scale*1000)}
 const length=Math.max(...tracks.map(t=>t.ms));if(length>Math.ceil(p.duration*1000)+100||length<Math.floor(p.duration*1000)-100)throw Error('Encoded duration differs from timeline');
 const ftyp=box('ftyp',str('isom'),u32(512),str('isomiso2avc1mp41'));
 const entry=t=>t.video?box('avc1',z(6),u16(1),z(16),u16(p.width),u16(p.height),u32(4718592),u32(4718592),z(4),u16(1),z(32),u16(24),u16(65535),box('avcC',avc)):
  box('mp4a',z(6),u16(1),z(8),u16(2),u16(16),z(4),u32(48000*65536),full('esds',0,desc(3,join(u16(2),u8(0),desc(4,join(u8(64,21),z(3),u32(p.audioBitrate),u32(p.audioBitrate),desc(5,asc))),desc(6,u8(2))))));
 const track=(t,offset)=>{
  const runs=[];for(const s of t.samples){const last=runs[runs.length-1];if(last?.[1]===s.duration)last[0]++;else runs.push([1,s.duration])}
  const stbl=box('stbl',full('stsd',0,u32(1),entry(t)),full('stts',0,u32(runs.length),...runs.flatMap(r=>r.map(u32))),full('stsc',0,u32(1),u32(1),u32(t.samples.length),u32(1)),full('stsz',0,u32(0),u32(t.samples.length),...t.samples.map(s=>u32(s.data.length))),full('stco',0,u32(1),u32(offset)),...(t.video?[full('stss',0,u32(t.samples.filter(s=>s.key).length),...t.samples.flatMap((s,i)=>s.key?[u32(i+1)]:[]))]:[]));
  const minf=box('minf',t.video?full('vmhd',1,z(8)):full('smhd',0,z(4)),box('dinf',full('dref',0,u32(1),full('url ',1))),stbl);
  const mdia=box('mdia',full('mdhd',0,z(8),u32(t.scale),u32(t.duration),u16(21956),u16(0)),full('hdlr',0,z(4),str(t.video?'vide':'soun'),z(12),str(t.video?'VideoHandler\0':'SoundHandler\0')),minf);
  return box('trak',full('tkhd',7,z(8),u32(t.id),z(4),u32(t.ms),z(8),u16(0),u16(0),u16(t.video?0:256),u16(0),matrix,u32(t.video?p.width*65536:0),u32(t.video?p.height*65536:0)),mdia)
 };
 const movie=offset=>box('moov',full('mvhd',0,z(8),u32(1000),u32(length),u32(65536),u16(256),z(10),matrix,z(24),u32(3)),track(tracks[0],offset),track(tracks[1],offset+tracks[0].bytes));
 let moov=movie(0);moov=movie(ftyp.length+moov.length+8);const bytes=tracks[0].bytes+tracks[1].bytes;
 if(ftyp.length+moov.length+8+bytes>p.budget)throw Error('Export exceeded safe upload size. Shorten the timeline.');
 return new Blob([ftyp,moov,u32(bytes+8),str('mdat'),...tracks.flatMap(t=>t.samples.map(s=>s.data))],{type:'video/mp4'})
}
function reelLocalAwait(promise,signal,ms=30000){
 return new Promise((resolve,reject)=>{if(signal.aborted)return reject(Error('Export cancelled'));let done=false;const finish=(ok,value)=>{if(done)return;done=true;clearTimeout(timer);signal.removeEventListener('abort',cancel);ok?resolve(value):reject(value)},cancel=()=>finish(false,Error('Export cancelled')),timer=setTimeout(()=>finish(false,Error('Export timed out. Try a shorter clip.')),ms);signal.addEventListener('abort',cancel,{once:true});Promise.resolve(promise).then(x=>finish(true,x),e=>finish(false,e))})
}
function reelLocalMediaEvent(v,signal,ready,action){
 return new Promise((resolve,reject)=>{if(signal.aborted)return reject(Error('Export cancelled'));let done=false;const events=['loadedmetadata','loadeddata','seeked','canplay','error'];const finish=e=>{if(done)return;done=true;clearTimeout(timer);events.forEach(n=>v.removeEventListener(n,check));signal.removeEventListener('abort',cancel);e?reject(e):resolve()},check=()=>{if(v.error)finish(Error('Video cannot be decoded'));else if(ready())finish()},cancel=()=>finish(Error('Export cancelled')),timer=setTimeout(()=>finish(Error('Video frame unavailable. Try an indexed MP4 or another browser.')),15000);events.forEach(n=>v.addEventListener(n,check));signal.addEventListener('abort',cancel,{once:true});try{action();check()}catch(e){finish(e)}})
}
async function reelLocalExport(edit,config,signal,current,progress){
 const p=reelLocalPlan(edit,config);
 if(!reelLocalSupported())throw Error('Browser editing requires H.264/AAC WebCodecs. Use an unedited standard MP4 or the server editor.');
 const check=()=>{if(signal.aborted||!current())throw Error('Export cancelled')};check();
 const vc={codec:'avc1.42E01F',width:p.width,height:p.height,bitrate:p.bitrate,framerate:p.fps,latencyMode:'realtime',avc:{format:'avc'}},ac={codec:'mp4a.40.2',sampleRate:48000,numberOfChannels:2,bitrate:p.audioBitrate};
 const support=await reelCodecSupport(window,vc,ac,signal);
 if(!support)throw Error('H.264/AAC encoding unavailable. Use an unedited standard MP4 or server editor.');
 check();progress(0,p.reduced?'Reducing bitrate to fit upload limit.':'Preparing local export…');
 const canvas=document.createElement('canvas');canvas.width=p.width;canvas.height=p.height;const ctx=canvas.getContext('2d',{alpha:false});if(!ctx)throw Error('Canvas rendering unavailable');
 const hasFilter='filter' in ctx;let scratch=null,scratchCtx=null;const video={samples:[],description:null},audio={samples:[],description:null};let encoder,ae,failure=null,encodedBytes=0,v=null,url=null;
 const durations=new Map();
 const collect=(track,scale)=>(chunk,meta)=>{
  if(failure||signal.aborted)return;try{
   const raw=meta?.decoderConfig?.description;if(raw){const b=raw instanceof ArrayBuffer?new Uint8Array(raw):new Uint8Array(raw.buffer,raw.byteOffset,raw.byteLength);if(track.description&&(b.length!==track.description.length||b.some((x,i)=>x!==track.description[i])))throw Error('Encoder configuration changed');track.description=new Uint8Array(b)}
   encodedBytes+=chunk.byteLength;if(encodedBytes>p.budget||track.samples.length>=6000)throw Error('Export exceeded safe upload size');
   const data=new Uint8Array(chunk.byteLength);chunk.copyTo(data);const duration=track===video?durations.get(chunk.timestamp):Math.round((chunk.duration||1024*1000000/48000)*scale/1000000);if(!duration)throw Error('Missing sample duration');track.samples.push({data,timestamp:chunk.timestamp,duration,key:chunk.type==='key'})
  }catch(e){failure=e}
 };
 const fail=e=>{failure=e},active=()=>{check();if(failure)throw failure},flush=async e=>{await reelLocalAwait(e.flush(),signal);active()};
 const release=()=>{if(v){v.pause();v.removeAttribute('src');v.load();v=null}if(url){URL.revokeObjectURL(url);url=null}};
 const AudioContextClass=window.OfflineAudioContext||window.webkitOfflineAudioContext;
 try{
  encoder=new VideoEncoder({output:collect(video,1000000),error:fail});encoder.configure(vc);
  ae=new AudioEncoder({output:collect(audio,48000),error:fail});ae.configure(ac);
  const durationUs=Math.round(p.duration*1000000),frameCount=Math.ceil(durationUs*p.fps/1000000),audioFrames=Math.ceil(durationUs*48000/1000000),left=new Float32Array(audioFrames),right=new Float32Array(audioFrames);
  async function mix(blob,start,duration,offset,gain,speed=1){
   if(!gain)return;active();const decoder=new AudioContextClass(2,1,48000);let buffer;
   try{const raw=await reelLocalAwait(blob.arrayBuffer(),signal);buffer=await reelLocalAwait(decoder.decodeAudioData(raw),signal)}catch(e){active();throw Error('Audio could not be decoded. Explicitly mute this sound or use another browser/server editor.')}
   active();if(buffer.duration>120||buffer.sampleRate!==48000||buffer.numberOfChannels<1||buffer.numberOfChannels>8)throw Error('Audio exceeds local decoding limits');
   const span=Math.min(duration,Math.max(0,(buffer.duration-start)/speed),Math.max(0,p.duration-offset));
   if(span<=0)throw Error('Audio start is outside the selected track');
   const frames=Math.min(audioFrames-Math.round(offset*48000),Math.ceil(span*48000));if(frames<=0)return;
   const mixed=await reelLocalAwait(reelAudioRender(AudioContextClass,buffer,start,span,speed,gain,edit.audioFade??0,frames),signal);active();const l=mixed.getChannelData(0),r=mixed.getChannelData(1),to=Math.round(offset*48000);
   for(let i=0;i<frames;i++){left[to+i]+=l[i];right[to+i]+=r[i]}
  }
  let offset=0,nextFrame=0;
  for(const clip of edit.clips){
   active();const duration=reelEditLength(clip),speed=clip.speed??1,filter=reelEditFilter(clip),matrix=!hasFilter&&filter!=='none'?reelEditColorMatrix(filter):null;v=document.createElement('video');v.muted=true;v.playsInline=true;v.preload='auto';url=URL.createObjectURL(clip.blob);
   await reelLocalMediaEvent(v,signal,()=>v.readyState>=2&&v.videoWidth>0,()=>{v.src=url});
   if(v.videoWidth>3840||v.videoHeight>3840||Number.isFinite(v.duration)&&(v.duration>120.5||clip.end>v.duration+.15))throw Error('Video dimensions or duration outside local limits');
   await mix(clip.blob,clip.start,duration,offset,edit.original,speed);
   while(nextFrame<frameCount&&Math.round(nextFrame*1000000/p.fps)<Math.round((offset+duration)*1000000)){
    active();const timestamp=Math.round(nextFrame*1000000/p.fps),end=Math.min(Math.round((nextFrame+1)*1000000/p.fps),durationUs),local=Math.max(0,nextFrame/p.fps-offset),target=Math.max(clip.start,Math.min(clip.end-.001,clip.start+local*speed));
    if(Math.abs(v.currentTime-target)>.002||v.seeking)await reelLocalMediaEvent(v,signal,()=>!v.seeking&&v.readyState>=2&&Math.abs(v.currentTime-target)<.06,()=>{v.currentTime=target});
    const scale=Math.min(p.width/v.videoWidth,p.height/v.videoHeight),w=v.videoWidth*scale,h=v.videoHeight*scale;
    ctx.globalAlpha=1;ctx.fillStyle='#000';ctx.fillRect(0,0,p.width,p.height);
    if(hasFilter)ctx.filter=filter;if(clip.transition==='fade'){const fade=Math.min(.25,duration/3);ctx.globalAlpha=Math.min(1,local/fade,(duration-local)/fade)}
    if(matrix){if(!scratch){scratch=document.createElement('canvas');scratchCtx=scratch.getContext('2d',{alpha:false,willReadFrequently:true});if(!scratchCtx)throw Error('Colour rendering unavailable')}const sw=Math.max(1,Math.round(w)),sh=Math.max(1,Math.round(h));if(scratch.width!==sw||scratch.height!==sh){scratch.width=sw;scratch.height=sh}scratchCtx.drawImage(v,0,0,sw,sh);const pixels=scratchCtx.getImageData(0,0,sw,sh);reelEditColorPixels(pixels.data,matrix);scratchCtx.putImageData(pixels,0,0);ctx.drawImage(scratch,(p.width-w)/2,(p.height-h)/2,w,h)}else ctx.drawImage(v,(p.width-w)/2,(p.height-h)/2,w,h);ctx.globalAlpha=1;if(hasFilter)ctx.filter='none';reelEditPaint(ctx,edit.layers,timestamp/1000000,p.width,p.height);
    durations.set(timestamp,end-timestamp);const frame=new VideoFrame(canvas,{timestamp,duration:end-timestamp});try{encoder.encode(frame,{keyFrame:nextFrame%48===0})}finally{frame.close()}
    nextFrame++;if(encoder.encodeQueueSize>=8)await flush(encoder);progress(Math.min(.8,nextFrame/frameCount*.8),p.reduced?'Exporting at reduced bitrate…':'Exporting video…')
   }offset+=duration;release()
  }
  await flush(encoder);if(video.samples.length!==frameCount)throw Error('Encoder dropped frames');
  if(edit.music)await mix(edit.music,edit.musicStart,p.duration,0,edit.musicGain);if(edit.voice)await mix(edit.voice,0,p.duration,0,edit.voiceGain??1);
  for(let at=0;at<audioFrames;at+=1024){active();const n=Math.min(1024,audioFrames-at),pcm=new Float32Array(2048);for(let i=0;i<n;i++){pcm[i]=Math.max(-.95,Math.min(.95,left[at+i]));pcm[1024+i]=Math.max(-.95,Math.min(.95,right[at+i]))}const data=new AudioData({format:'f32-planar',sampleRate:48000,numberOfFrames:1024,numberOfChannels:2,timestamp:Math.round(at*1000000/48000),data:pcm});try{ae.encode(data)}finally{data.close()}if(ae.encodeQueueSize>=16)await flush(ae);progress(.8+.17*at/audioFrames,'Encoding audio…')}
  await flush(ae);active();progress(.98,'Building MP4…');const blob=reelLocalMux(video,audio,p);if(!await reelPlainMp4(blob,Math.min(60,Number(config.video_seconds)||60)+.1))throw Error('Exported MP4 failed validation');active();progress(1,'Export complete');return blob
 }finally{release();for(const e of [encoder,ae])try{if(e&&e.state!=='closed')e.close()}catch{}canvas.width=canvas.height=0;if(scratch)scratch.width=scratch.height=0;video.samples.length=audio.samples.length=0}
}

// REELS BEGIN: timeline editor (shared Posts composer closure)
function reelTimeline(model,host,config,account,currentAccount,onSave,onApply,local=false){
 const edit=model.reelEdit||(model.reelEdit={clips:[],music:null,musicName:'',original:1,musicGain:.5,musicStart:0,dirty:false});const catalogue=typeof model.details.music==='string'&&model.details.music?model.details.music:null;let catalogueBlob=null,catalogueController=null;if(catalogue&&edit.catalogueTrack!==catalogue){edit.catalogueTrack=catalogue;edit.musicStart=Number(model.details.music_start)||0;edit.dirty=true}if(!catalogue&&edit.catalogueTrack){delete edit.catalogueTrack;edit.dirty=true}const activeMusic=()=>catalogue?catalogueBlob:edit.music;const panel=node('div','mp-editor mp-reel-editor'),preview=node('video'),audio=node('audio'),list=node('div','mp-reel-timeline'),status=node('p','mp-muted'),message=node('p','mp-muted'),files=node('input'),camera=node('input'),music=node('input');let urls=[],closed=false,busy=false,controller=null,selected=0,capture=null,sequence=false,clipURL=null,musicURL=null,drag=null;edit.musicStart=Number(edit.musicStart)||0;const filters=local?reelEditPresets():['original','warm','cool','mono','vivid','soft'],looks={original:'none',warm:'sepia(.25) saturate(1.15)',cool:'hue-rotate(10deg) saturate(.9)',mono:'grayscale(1)',vivid:'saturate(1.35) contrast(1.08)',soft:'contrast(.9) brightness(1.03) saturate(.85)'};const effects=['cut','fade'];
 preview.controls=true;preview.playsInline=true;preview.preload='metadata';audio.controls=false;audio.hidden=true;status.setAttribute('role','status');message.setAttribute('role','alert');files.type=camera.type=music.type='file';files.multiple=true;files.accept=camera.accept=reelVideoAccept;camera.setAttribute('capture','environment');music.accept='audio/mpeg,audio/mp4,audio/wav,audio/x-m4a';files.hidden=camera.hidden=music.hidden=true;files.setAttribute('aria-label','Timeline clips');camera.setAttribute('aria-label','Capture clip');music.setAttribute('aria-label','Timeline music file');
 const url=b=>{const u=URL.createObjectURL(b);urls.push(u);return u};
 function release(){sequence=false;thumbController?.abort();thumbController=null;for(const el of [preview,audio,voicePreview]){el.onloadedmetadata=el.ontimeupdate=el.onplay=el.onplaying=el.onpause=el.onwaiting=el.onseeking=el.onseeked=el.onended=el.onerror=null;el.pause();el.removeAttribute('src');el.load()}urls.forEach(URL.revokeObjectURL);urls=[];clipURL=musicURL=voiceURL=null}
 function cleanup(){if(closed)return;closed=true;controller?.abort();catalogueController?.abort();catalogueBlob=null;cancelAnimationFrame(layerFrame);stopVoice(true);stopCamera(true);d.removeEventListener('visibilitychange',visibility);window.removeEventListener('pagehide',hide);release();panel.remove()}
 panel._mpCleanup=cleanup;
 const dirty=()=>{edit.dirty=true;onSave()};let layerFrame=0,voiceSession=null,thumbController=null;const voicePreview=node('audio');voicePreview.hidden=true;let voiceURL=null;const thumbCache=new WeakMap();
 const length=x=>local?reelEditLength(x):x.end-x.start,total=()=>edit.clips.reduce((n,x)=>n+length(x),0),maxSeconds=local?Math.min(60,Number(config.video_seconds)||60):60,size=()=>edit.clips.reduce((n,x)=>n+x.blob.size,(edit.music?.size||0)+(local?(edit.voice?.size||0):0));
 const add=btn('Add clips',()=>files.click()),record=btn('Record clip',openCamera),nativeRecord=btn('Device camera',()=>{if(!capture&&!busy)camera.click()}),addMusic=btn('Add music',()=>music.click()),removeMusic=btn('Remove music',()=>{if(busy)return;edit.music=null;edit.musicName='';edit.musicStart=0;delete edit.musicSource;dirty();draw()});
 const original=field(panel,'Original sound','range',edit.original),gain=field(panel,'Music volume','range',edit.musicGain);for(const [input,value] of [[original,edit.original],[gain,edit.musicGain]]){input.min='0';input.max='1';input.step='.05';input.value=String(value)}original.oninput=()=>{edit.original=Number(original.value);preview.volume=edit.original;dirty()};gain.oninput=()=>{edit.musicGain=Number(gain.value);audio.volume=edit.musicGain;dirty()};
 const exportProgress=node('progress');exportProgress.max=1;exportProgress.hidden=true;exportProgress.setAttribute('aria-label','Browser export progress');
 const fadeInput=local?field(panel,'Audio fade in/out (seconds)','range',edit.audioFade??0):null;if(fadeInput){fadeInput.min='0';fadeInput.max='2';fadeInput.step='.1';fadeInput.oninput=()=>{if(busy||capture||voiceSession)return;edit.audioFade=Number(fadeInput.value);dirty()}}
 const render=btn(local?'Export on this device':'Render reel',async()=>{if(busy||capture||voiceSession||!edit.clips.length||total()<.25||total()>maxSeconds+.00001||size()>config.max_bytes)return;if(catalogue&&(edit.music||edit.musicSource))return toast('Remove imported music or deselect the catalogue track first.');if(!local&&(catalogue||reelEditLocalOnly(edit)))return toast('This draft contains browser-only edits. Export using Browser timeline.');busy=true;sequence=false;preview.pause();audio.pause();const controls=A('button,input,select',panel);controls.forEach(x=>x.disabled=true);cancel.disabled=false;message.textContent='Rendering your timeline…';controller=new AbortController();if(local)cancel.textContent='Cancel export';try{if(valid(edit.musicSource)){const source=await get('p_audio_get',{id:'original:'+edit.musicSource});if(!source.audio.can_reuse)throw Error('Creator disabled audio reuse. Remove music or choose another track.');if(closed||!currentAccount()||controller.signal.aborted)return}let blob;if(local){exportProgress.hidden=false;exportProgress.value=0;let background=edit.music;if(catalogue){background=await reelCatalogueBlob(catalogue,controller.signal,()=>!closed&&currentAccount());if(edit.musicGain<=0)throw Error('Choose a positive catalogue music volume or deselect the track');}blob=await reelLocalExport({...edit,music:background},config,controller.signal,()=>!closed&&currentAccount(),(fraction,text)=>{if(!closed){exportProgress.value=fraction;message.textContent=text}})}else{const form=new FormData();form.append('timeline',JSON.stringify({clips:edit.clips.map(({start,end,filter,transition})=>({start,end,filter:filter||'original',transition:transition||'cut'})),original:edit.original,musicGain:edit.musicGain,musicStart:edit.musicStart}));edit.clips.forEach((x,i)=>form.append('clip'+i,x.blob,x.name||'clip.mp4'));if(edit.music)form.append('music',edit.music,edit.musicName||'audio.mp3');const res=await fetch('api.php?a=p_reel_render',{method:'POST',body:form,credentials:'same-origin',cache:'no-store',signal:controller.signal,headers:{'X-Req':'1','X-Posts-Account':String(account)}});if(!res.ok){const data=await res.json().catch(()=>({}));if(currentAccount()&&(res.status===401||res.status===409&&data.error==='Account changed. Refresh and try again.')){window.MVPosts?.logout({preservePending:res.status===401});me=null;location.reload()}throw Error(data.error||'Render failed')}blob=await res.blob()}if(closed||!currentAccount())return;if(blob.type!=='video/mp4'||!blob.size||blob.size>config.video_bytes)throw Error('Invalid rendered video');const cover=await poster(blob,local?Math.min(edit.coverAt||0,Math.max(0,total()-.05)):0);if(closed||!currentAccount()||controller.signal.aborted)return;if(catalogue){const rights=await get('p_audio_get',{id:'catalogue:'+catalogue});if(!rights.audio?.can_reuse)throw Error('Track unavailable');if(closed||!currentAccount()||controller.signal.aborted)return}for(const s of model.slides){cancelUpload(s,account);URL.revokeObjectURL(s.preview)}model.slides=[{blob,original:blob,video:true,poster:cover,preview:URL.createObjectURL(cover),alt:'',token:null,catalogueMix:catalogue||null}];if(valid(edit.musicSource)&&edit.music&&edit.musicGain>0){model.details.audio_source=edit.musicSource;model.details.audio_start_ms=Math.floor(edit.musicStart*1000)}else{delete model.details.audio_source;delete model.details.audio_start_ms}if(catalogue){edit.catalogueRendered=catalogue;edit.catalogueOffset=Math.floor(edit.musicStart)}else{delete edit.catalogueRendered;delete edit.catalogueOffset}edit.dirty=false;cleanup();onApply();toast('Reel rendered. Review before sharing.')}catch(e){if(!closed)message.textContent=e.message||'Render failed. Your draft was retained.'}finally{busy=false;if(!closed){cancel.textContent='Close editor';exportProgress.hidden=true;controls.forEach(x=>x.disabled=false);draw()}}},'mp-primary');
 const cancel=btn('Close editor',()=>{onSave();if(local&&busy&&controller){controller.abort();return}cleanup()});
 const templates=node('div','mp-actions mp-reel-templates');const templateSpecs=[['Quick cuts',1.5,'vivid','cut'],['Cinematic',3,'warm','fade'],['Monochrome',2,'mono','fade']];for(const [name,length,filter,transition] of templateSpecs)templates.append(btn(name,()=>{if(busy||capture||!edit.clips.length)return;for(const clip of edit.clips){clip.end=Math.min(clip.duration,clip.start+length);clip.filter=filter;clip.transition=transition}dirty();draw()}));
 const musicRange=field(panel,'Music segment start','range','0'),musicTime=node('small','mp-muted'),playAll=btn('Play timeline',()=>{if(busy||capture||!edit.clips.length)return;if(sequence){sequence=false;preview.pause();audio.pause();playAll.textContent='Play timeline';return}sequence=true;selected=0;loadClip(true);playAll.textContent='Pause timeline'});musicRange.min='0';musicRange.step=catalogue?'1':'.05';musicRange.max='0';musicRange.oninput=()=>{if(busy||capture)return;edit.musicStart=Number(musicRange.value);dirty();syncMusic(true);paintMusic()};
 function paintMusic(){const dur=audio.duration,valid=!!activeMusic()&&Number.isFinite(dur)&&dur>0;musicRange.closest('label').hidden=!activeMusic();musicTime.hidden=!activeMusic();let max=valid?Math.max(0,dur-Math.min(dur,Math.max(.25,total()))):0;if(catalogue)max=Math.floor(Math.min(600,max));musicRange.max=String(max);if(valid&&edit.musicStart>max){edit.musicStart=max;dirty()}musicRange.value=String(edit.musicStart);musicRange.disabled=!valid||max===0||busy||!!capture;musicTime.textContent=valid?edit.musicStart.toFixed(2)+' – '+Math.min(dur,edit.musicStart+total()).toFixed(2)+' / '+dur.toFixed(2)+' sec':'Loading music duration…';musicRange.setAttribute('aria-valuetext',musicTime.textContent)}
 function position(){const clip=edit.clips[selected];return edit.clips.slice(0,selected).reduce((n,x)=>n+length(x),0)+(clip?Math.max(0,Math.min(length(clip),(preview.currentTime-clip.start)/(local?(clip.speed??1):1))):0)}
 function syncVoice(force=false){if(!local||!edit.voice||voiceSession||!Number.isFinite(voicePreview.duration))return;const at=position();if(at>=voicePreview.duration||preview.paused||preview.seeking||preview.readyState<3||d.hidden){voicePreview.pause();return}if(force||Math.abs(voicePreview.currentTime-at)>.25)try{voicePreview.currentTime=at}catch{}if(voicePreview.paused)voicePreview.play().catch(()=>{})}
 function syncMusic(force=false){syncVoice(force);if(closed||capture||voiceSession||!activeMusic()||!Number.isFinite(audio.duration)||audio.duration<=0)return;const target=edit.musicStart+position();if(target>=audio.duration){audio.pause();return}if(force||Math.abs(audio.currentTime-target)>.25){try{audio.currentTime=target}catch{}}if(preview.paused||preview.seeking||preview.readyState<3||d.hidden){audio.pause();return}if(audio.paused)audio.play().catch(()=>{message.textContent='Music preview could not start on this device. Exported audio is unaffected.'})}
 function loadClip(autoplay=false){preview.pause();audio.pause();if(clipURL){URL.revokeObjectURL(clipURL);urls=urls.filter(u=>u!==clipURL);clipURL=null}const clip=edit.clips[selected];preview.hidden=!clip;A('.mp-reel-clip-select',list).forEach((b,i)=>b.setAttribute('aria-pressed',String(i===selected)));if(!clip)return;clipURL=url(clip.blob);preview.src=clipURL;preview.style.filter=local?reelEditFilter(clip):looks[clip.filter]||'none';preview.playbackRate=local?(clip.speed??1):1;if(local&&'preservesPitch' in preview)preview.preservesPitch=false;preview.style.opacity='1';preview.volume=edit.original;preview.onloadedmetadata=()=>{try{preview.currentTime=clip.start}catch{}syncMusic(true);if(autoplay&&sequence)preview.play().catch(()=>{sequence=false;playAll.textContent='Play timeline';message.textContent='Tap the video to continue preview.'})};preview.onplay=()=>{if(closed||busy||capture||d.hidden){preview.pause();return}if(preview.currentTime<clip.start||preview.currentTime>=clip.end)preview.currentTime=clip.start};preview.onplaying=()=>syncMusic(true);preview.onpause=preview.onwaiting=preview.onseeking=()=>{audio.pause();voicePreview.pause()};preview.onseeked=()=>syncMusic(true);let advancing=false;const next=()=>{if(advancing||closed)return;advancing=true;preview.pause();audio.pause();if(sequence&&selected+1<edit.clips.length){selected++;loadClip(true)}else{sequence=false;playAll.textContent='Play timeline';try{preview.currentTime=clip.start}catch{}syncMusic(true);advancing=false}};preview.onended=next;preview.ontimeupdate=()=>{if(preview.currentTime>=clip.end){next();return}const speed=local?(clip.speed??1):1,elapsed=(preview.currentTime-clip.start)/speed,remaining=(clip.end-preview.currentTime)/speed,fade=Math.min(.25,length(clip)/3);preview.style.opacity=clip.transition==='fade'?String(Math.max(0,Math.min(1,elapsed/fade,remaining/fade))):'1';syncMusic()};if(autoplay)preview.play().catch(()=>{})}
 function visibility(){if(d.hidden)hide()}function hide(){sequence=false;playAll.textContent='Play timeline';preview.pause();audio.pause();voicePreview.pause();stopVoice(true);stopCamera(true)}d.addEventListener('visibilitychange',visibility);window.addEventListener('pagehide',hide);
 function update(){status.textContent=edit.clips.length+' / 5 clips · '+total().toFixed(1)+' / '+maxSeconds+' seconds · '+(size()/1000000).toFixed(1)+' MB'+(size()>config.max_bytes?' — over upload limit':'');render.disabled=busy||!!capture||!!voiceSession||!edit.clips.length||total()<.25||total()>maxSeconds+.00001||size()>config.max_bytes;add.disabled=record.disabled=nativeRecord.disabled=busy||!!capture||edit.clips.length>=5||total()>=maxSeconds-.25;addMusic.disabled=busy||!!capture||!!catalogue;removeMusic.disabled=busy||!!capture;if(fadeInput)fadeInput.disabled=busy||!!capture;removeMusic.hidden=!edit.music;playAll.disabled=busy||!!capture||!edit.clips.length;preview.controls=!busy&&!capture;for(const el of A('button,input,select',list))el.disabled=!!capture||busy||el.dataset.bound==='1';original.disabled=gain.disabled=busy||!!capture;A('button',templates).forEach(b=>b.disabled=busy||!!capture||!edit.clips.length);paintMusic()}
 function draw(){release();if(local)thumbController=new AbortController();playAll.textContent='Play timeline';list.replaceChildren();selected=Math.max(0,Math.min(edit.clips.length-1,selected));edit.clips.forEach((x,i)=>{const row=node('div','mp-reel-clip'),label=btn('Clip '+(i+1)+' · '+length(x).toFixed(1)+'s',()=>{if(!busy&&!capture){selected=i;draw()}});label.classList.add('mp-reel-clip-select');label.setAttribute('aria-pressed',String(i===selected));row.dataset.index=String(i);const start=field(row,'Start (seconds)','number',x.start),end=field(row,'End (seconds)','number',x.end);for(const input of [start,end]){input.step='.05';input.min='0';input.max=String(x.duration)}const change=()=>{const a=Number(start.value),b=Number(end.value);if(busy||capture||!start.value||!end.value||!Number.isFinite(a)||!Number.isFinite(b)||a<0||b>x.duration||b-a<.249999){start.value=x.start;end.value=x.end;trimStart.value=String(x.start);trimEnd.value=String(x.end);return}x.start=a;x.end=b;trimStart.value=String(a);trimEnd.value=String(b);paintTrim();label.textContent='Clip '+(i+1)+' · '+length(x).toFixed(1)+'s';dirty();if(selected===i&&preview.readyState){sequence=false;playAll.textContent='Play timeline';preview.pause();preview.currentTime=a;syncMusic(true)}update()};start.onchange=end.onchange=change;const track=node('div','mp-reel-trim-track'),fill=node('span','mp-reel-trim-fill');track.append(fill);const trimStart=field(track,'Trim start','range',x.start),trimEnd=field(track,'Trim end','range',x.end);for(const input of [trimStart,trimEnd]){input.min='0';input.max=String(x.duration);input.step='.01'}trimStart.value=String(x.start);trimEnd.value=String(x.end);function paintTrim(){fill.style.left=(100*x.start/x.duration)+'%';fill.style.width=(100*(x.end-x.start)/x.duration)+'%'}paintTrim();trimStart.oninput=()=>{start.value=String(Math.min(Number(trimStart.value),x.end-.25));change()};trimEnd.oninput=()=>{end.value=String(Math.max(Number(trimEnd.value),x.start+.25));change()};const actions=node('div','mp-actions'),up=btn('↑',()=>move(i,-1)),down=btn('↓',()=>move(i,1));up.setAttribute('aria-label','Move clip '+(i+1)+' earlier');down.setAttribute('aria-label','Move clip '+(i+1)+' later');actions.append(up,down,btn('Remove clip '+(i+1),()=>{if(busy||capture)return;edit.clips.splice(i,1);dirty();draw()}));up.dataset.bound=i===0?'1':'0';down.dataset.bound=i===edit.clips.length-1?'1':'0';const handle=btn('↕',()=>{},'mp-reel-drag');handle.setAttribute('aria-label','Drag clip '+(i+1)+' to reorder');handle.onpointerdown=e=>{if(busy||capture||e.button!==0)return;drag={id:e.pointerId,from:i,to:i};handle.setPointerCapture(e.pointerId);row.classList.add('mp-dragging')};handle.onpointermove=e=>{if(!drag||drag.id!==e.pointerId)return;const target=d.elementFromPoint(e.clientX,e.clientY)?.closest('.mp-reel-clip');A('.mp-reel-drop',list).forEach(el=>el.classList.remove('mp-reel-drop'));if(target&&list.contains(target)){drag.to=Number(target.dataset.index);target.classList.add('mp-reel-drop')}};const finish=e=>{if(!drag||drag.id!==e.pointerId)return;const old=drag;drag=null;row.classList.remove('mp-dragging');A('.mp-reel-drop',list).forEach(el=>el.classList.remove('mp-reel-drop'));if(e.type==='pointerup')move(old.from,old.to-old.from)};handle.onpointerup=handle.onpointercancel=handle.onlostpointercapture=finish;row.prepend(label,handle);const look=select(row,'Video filter',filters,Math.max(0,filters.indexOf(x.filter||'original'))),effect=select(row,'Transition',effects,Math.max(0,effects.indexOf(x.transition||'cut')));look.onchange=()=>{if(busy||capture)return;x.filter=filters[+look.value];dirty();if(selected===i)preview.style.filter=local?reelEditFilter(x):looks[x.filter]};effect.onchange=()=>{if(busy||capture)return;x.transition=effects[+effect.value];dirty()};if(local){actions.append(btn('Split clip '+(i+1),()=>{if(busy||capture)return;const at=selected===i&&preview.readyState>=2?preview.currentTime:(x.start+x.end)/2;if(!reelEditSplit(edit.clips,i,at))return toast('Choose a split point at least 0.25s from each end; maximum five clips.');selected=i;dirty();draw()}));for(const [k,title,min,max,step,def] of [['speed','Speed',.5,2,.25,1],['intensity','Filter intensity',0,1,.05,1],['brightness','Brightness',.5,1.5,.05,1],['contrast','Contrast',.5,1.5,.05,1],['saturation','Saturation',0,2,.05,1],['warmth','Warmth',-1,1,.05,0]]){const input=field(row,title,'range',x[k]??def);input.min=String(min);input.max=String(max);input.step=String(step);input.value=String(x[k]??def);input.setAttribute('aria-label',title);input.setAttribute('aria-valuetext',String(x[k]??def)+(k==='speed'?'×':''));const value=node('small','mp-muted',String(x[k]??def));value.setAttribute('aria-hidden','true');input.closest('label').append(value);input.oninput=()=>{if(busy||capture)return;const n=Number(input.value);if(!Number.isFinite(n)||n<min||n>max)return;x[k]=n;value.textContent=String(n);input.setAttribute('aria-valuetext',String(n)+(k==='speed'?'×':''));if(selected===i){preview.style.filter=reelEditFilter(x);preview.playbackRate=x.speed??1}dirty();label.textContent='Clip '+(i+1)+' · '+length(x).toFixed(1)+'s';update()}}}if(local){const thumbs=node('div','mp-local-thumbs');thumbs.setAttribute('aria-label','Clip thumbnails');track.prepend(thumbs);const signal=thumbController.signal;const cached=thumbCache.get(x.blob);if(cached)paintThumbs(thumbs,cached);else{thumbQueue=thumbQueue.catch(()=>{}).then(async()=>{if(signal.aborted)return;const frames=await reelThumbs(x,signal);if(!signal.aborted&&frames.length){thumbCache.set(x.blob,frames);paintThumbs(thumbs,frames)}}).catch(()=>{})}}row.append(track,actions);list.append(row)});
 if(local&&edit.voice){voiceURL=url(edit.voice);voicePreview.src=voiceURL;voicePreview.volume=edit.voiceGain??1}if(activeMusic()){musicURL=url(activeMusic());audio.src=musicURL;audio.volume=edit.musicGain;audio.onloadedmetadata=()=>{paintMusic();syncMusic(true)};audio.onerror=()=>{message.textContent='Music cannot be previewed in this browser.'}}loadClip();update()}
 let thumbQueue=Promise.resolve();function paintThumbs(host,frames){host.replaceChildren(...frames.map(src=>{const img=node('img');img.alt='';img.src=src;return img}))}
 async function reelThumbs(clip,signal){const v=node('video'),u=URL.createObjectURL(clip.blob),frames=[];v.muted=true;v.playsInline=true;v.preload='auto';try{await reelLocalMediaEvent(v,signal,()=>v.readyState>=2&&v.videoWidth>0,()=>{v.src=u});const canvas=node('canvas');canvas.width=72;canvas.height=96;const ctx=canvas.getContext('2d');if(!ctx)return frames;for(let i=0;i<4;i++){if(signal.aborted||closed)return [];const at=Math.max(0,Math.min(clip.duration-.05,clip.duration*(i+.5)/4));if(Math.abs(v.currentTime-at)>.02)await reelLocalMediaEvent(v,signal,()=>!v.seeking&&v.readyState>=2&&Math.abs(v.currentTime-at)<.1,()=>{v.currentTime=at});ctx.fillStyle='#000';ctx.fillRect(0,0,72,96);const k=Math.min(72/v.videoWidth,96/v.videoHeight),w=v.videoWidth*k,h=v.videoHeight*k;ctx.drawImage(v,(72-w)/2,(96-h)/2,w,h);frames.push(canvas.toDataURL('image/jpeg',.55))}return frames}catch{return []}finally{v.removeAttribute('src');v.load();URL.revokeObjectURL(u)}}
 function move(i,by){const to=i+by;if(busy||capture||to<0||to>=edit.clips.length||to===i)return;edit.clips.splice(to,0,edit.clips.splice(i,1)[0]);selected=to;dirty();draw()}
 async function duration(blob,recorded=0){const v=node('video'),u=URL.createObjectURL(blob);try{return await new Promise((ok,no)=>{const timeout=setTimeout(()=>no(Error('Cannot read clip')),8000);v.onloadedmetadata=()=>{clearTimeout(timeout);const value=Number.isFinite(v.duration)?v.duration:recorded;if(value>=.25&&value<=120)ok(value);else no(Error('Clip must be 0.25–120 seconds'))};v.onerror=()=>{clearTimeout(timeout);no(Error('Cannot read clip'))};v.preload='metadata';v.src=u})}finally{v.removeAttribute('src');v.load();URL.revokeObjectURL(u)}}
 async function pick(input,recorded=0){if(busy||capture)return;busy=true;update();try{for(const f of [...input.files].slice(0,5-edit.clips.length)){if(f.size+size()>config.max_bytes)throw Error('Combined media exceeds the upload limit');if(total()>=maxSeconds-.25)throw Error('Timeline duration limit reached');const dur=await duration(f,recorded);if(closed||!currentAccount())return;edit.clips.push({blob:f,name:f.name,duration:dur,start:0,end:Math.min(dur,Math.max(.25,maxSeconds-total()))});dirty()}}catch(e){message.textContent=e.message}finally{busy=false;input.value='';if(!closed)draw()}}
 files.onchange=()=>pick(files);camera.onchange=()=>pick(camera);music.onchange=()=>{const f=music.files[0];music.value='';if(!f||busy||capture)return;if(f.size>6000000||size()-(edit.music?.size||0)+f.size>config.max_bytes)return toast('Music exceeds upload limit');edit.music=f;edit.musicName=f.name;edit.musicStart=0;delete edit.musicSource;dirty();draw()};

 const cameraBox=node('section','mp-reel-camera'),live=node('video'),clock=node('p','mp-muted'),shoot=btn('Start recording',beginRecording,'mp-primary'),cancelCamera=btn('Close camera',()=>stopCamera(true));cameraBox.hidden=true;live.muted=true;live.autoplay=true;live.playsInline=true;cameraBox.append(live,clock,shoot,cancelCamera);
 async function openCamera(){
  if(closed||busy||capture||edit.clips.length>=5||total()>=59.75)return;
  if(!navigator.mediaDevices?.getUserMedia||!window.MediaRecorder){message.textContent='Embedded recording is not supported. Use Device camera.';return}
  const session={stream:null,rec:null,timer:0,watchdog:0,chunks:[],bytes:0,discard:false,start:0,stopAt:0};capture=session;sequence=false;playAll.textContent='Play timeline';preview.pause();audio.pause();cameraBox.hidden=false;shoot.disabled=true;clock.textContent='Waiting for camera and microphone permission…';update();
  try{const stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'},width:{ideal:720},height:{ideal:1280},frameRate:{ideal:30,max:30}},audio:true});if(closed||capture!==session||!currentAccount()||d.hidden){stream.getTracks().forEach(t=>t.stop());if(capture===session)stopCamera(true);return}session.stream=stream;live.srcObject=stream;await live.play().catch(()=>{});if(capture!==session)return;clock.textContent='Ready to record';shoot.disabled=false}
  catch(e){if(capture===session){stopCamera(true);message.textContent='Camera or microphone unavailable. Use Device camera or add a video.'}}
 }
 function stopCamera(discard=false){
  const s=capture;if(!s)return;s.discard=s.discard||discard;clearInterval(s.timer);if(!s.stopAt)s.stopAt=performance.now();
  if(s.rec&&s.rec.state!=='inactive'){try{s.rec.stop()}catch{s.discard=true;discard=true}}
  if(!discard&&s.rec){shoot.disabled=true;clock.textContent='Saving clip…';if(!s.watchdog)s.watchdog=setTimeout(()=>{if(capture===s){stopCamera(true);message.textContent='Recording did not finish. Please try again.'}},3000);return}clearTimeout(s.watchdog);
  capture=null;s.stream?.getTracks().forEach(t=>t.stop());live.srcObject=null;cameraBox.hidden=true;shoot.textContent='Start recording';if(!closed)update();
 }
 function beginRecording(){
  const s=capture;if(!s?.stream||closed)return;if(s.rec){stopCamera(false);return}
  const types=['video/mp4;codecs=avc1.42E01E,mp4a.40.2','video/mp4','video/webm;codecs=vp8,opus','video/webm;codecs=vp9,opus','video/webm'];const type=types.find(t=>MediaRecorder.isTypeSupported?.(t));if(!type){stopCamera(true);message.textContent='No compatible recording format. Use Device camera.';return}
  const limit=Math.min(30,maxSeconds-total()),available=config.max_bytes-size();
  if(limit<.25||available<10000){stopCamera(true);message.textContent='Timeline limit reached.';return}
  try{s.rec=new MediaRecorder(s.stream,{mimeType:type,videoBitsPerSecond:1500000,audioBitsPerSecond:96000});s.rec.ondataavailable=e=>{if(!s.discard&&e.data.size){s.bytes+=e.data.size;if(s.bytes>available){s.discard=true;stopCamera(true);message.textContent='Recording exceeded the media limit.'}else s.chunks.push(e.data)}};
   s.rec.onerror=()=>{stopCamera(true);message.textContent='Recording failed. Try Device camera.'};
   s.rec.onstop=()=>{clearInterval(s.timer);clearTimeout(s.watchdog);const elapsed=Math.min(limit,Math.max(0,((s.stopAt||performance.now())-s.start)/1000-.12));const mime=(s.rec.mimeType||type).split(';')[0],blob=new Blob(s.chunks,{type:mime});s.stream?.getTracks().forEach(t=>t.stop());if(capture!==s||closed||s.discard||!currentAccount())return;capture=null;live.srcObject=null;cameraBox.hidden=true;shoot.textContent='Start recording';update();if(elapsed<.25||!blob.size)return;const f=new File([blob],'recorded.'+(mime==='video/mp4'?'mp4':'webm'),{type:mime});pick({files:[f],value:''},elapsed)};
   s.start=performance.now();s.rec.start(200);shoot.textContent='Stop recording';clock.textContent='Recording 0.0s';s.timer=setInterval(()=>{const elapsed=(performance.now()-s.start)/1000;clock.textContent='Recording '+elapsed.toFixed(1)+' / '+limit.toFixed(1)+'s';if(elapsed>=limit)stopCamera(false)},100)
  }catch(e){stopCamera(true);message.textContent='Recording could not start. Use Device camera.'}
 }

 function stopVoice(discard){const v=voiceSession;if(!v)return;v.discard=v.discard||discard;clearTimeout(v.timer);if(discard){voiceSession=null;clearTimeout(v.watchdog);v.stream?.getTracks().forEach(t=>t.stop());if(v.rec?.state==='recording')try{v.rec.stop()}catch{}v.button.textContent='Record voice-over';v.button.disabled=false;v.status.textContent='Voice-over recording cancelled';if(!closed){v.controls?.forEach(x=>x.disabled=false);update()}return}if(!v.rec){stopVoice(true);return}if(v.rec.state==='recording'){v.button.disabled=true;try{v.rec.stop()}catch{stopVoice(true);return}v.watchdog=setTimeout(()=>{if(voiceSession===v)stopVoice(true)},3000)}}
 async function startVoice(button,status){if(!local||closed||busy||capture||voiceSession||!edit.clips.length||total()<.25)return;const R=window.MediaRecorder,type=['audio/mp4;codecs=mp4a.40.2','audio/mp4','audio/webm;codecs=opus','audio/webm'].find(t=>R?.isTypeSupported?.(t));if(!type||!navigator.mediaDevices?.getUserMedia){status.textContent='Voice-over recording unavailable on this browser';return}const budget=Math.min(6000000,config.max_bytes-size()+(edit.voice?.size||0));if(budget<10000){status.textContent='Not enough space for voice-over';return}const v={button,status,stream:null,rec:null,chunks:[],bytes:0,discard:false,controls:A('button,input,select',panel).filter(x=>x!==button)};voiceSession=v;v.controls.forEach(x=>x.disabled=true);button.textContent='Cancel voice-over';status.textContent='Waiting for microphone permission…';preview.pause();audio.pause();voicePreview.pause();
 try{const stream=await navigator.mediaDevices.getUserMedia({audio:true,video:false});if(voiceSession!==v||closed||!currentAccount()||d.hidden){stream.getTracks().forEach(t=>t.stop());if(voiceSession===v)stopVoice(true);return}v.stream=stream;v.rec=new R(stream,{mimeType:type,audioBitsPerSecond:96000});v.rec.ondataavailable=e=>{if(voiceSession!==v||v.discard||!e.data.size)return;v.bytes+=e.data.size;if(v.bytes>budget){stopVoice(true);status.textContent='Voice-over exceeds storage limit';return}v.chunks.push(e.data)};v.rec.onerror=()=>{if(voiceSession===v){stopVoice(true);status.textContent='Voice-over recording failed'}};v.rec.onstop=()=>{clearTimeout(v.timer);clearTimeout(v.watchdog);stream.getTracks().forEach(t=>t.stop());if(voiceSession!==v||closed||!currentAccount()||v.discard)return;voiceSession=null;button.textContent='Record voice-over';button.disabled=false;v.controls.forEach(x=>x.disabled=false);const blob=new Blob(v.chunks,{type:(v.rec.mimeType||type).split(';')[0]});if(blob.size&&blob.size<=budget){edit.voice=blob;edit.voiceGain??=1;dirty();status.textContent='Voice-over saved locally';draw()}else status.textContent='No audio recorded';update()};v.rec.start(200);button.textContent='Stop voice-over';status.textContent='Recording voice-over…';v.timer=setTimeout(()=>{if(voiceSession===v)stopVoice(false)},Math.min(60000,total()*1000));}catch{if(voiceSession===v){stopVoice(true);status.textContent='Microphone permission denied or recording unavailable'}}}
 const actions=node('div','mp-actions');actions.append(add,record,nativeRecord,addMusic,removeMusic);panel.prepend(node('h3','','Reel timeline'),preview,playAll,files,camera,music,actions,cameraBox,node('strong','','Templates'),templates,list,audio);panel.append(musicTime,status,message,exportProgress,render,cancel);if(local)panel.append(node('p','mp-muted','Export is local. Keep this page open; background suspension may pause processing. If codecs are unavailable, choose an unedited non-fragmented MP4.'));if(local){
 const stage=node('div','mp-local-preview'),overlay=node('canvas','mp-local-overlay'),layerBox=node('div','mp-local-layers'),layerRows=node('div');panel.append(voicePreview);overlay.width=540;overlay.height=960;overlay.setAttribute('aria-hidden','true');preview.replaceWith(stage);stage.append(preview,overlay);
 const ctx=overlay.getContext('2d');function paint(){if(closed)return;if(ctx){ctx.clearRect(0,0,540,960);if(edit.clips.length&&reelEditValidLayers(edit.layers))reelEditPaint(ctx,edit.layers,position(),540,960)}layerFrame=requestAnimationFrame(paint)}layerFrame=requestAnimationFrame(paint);
 if(!reelEditValidLayers(edit.layers))edit.layers=[];edit.layers??=[];
 const coverLabel=node('p','mp-muted','Cover: '+(edit.coverAt||0).toFixed(2)+'s'),coverButton=btn('Use current frame as cover',()=>{if(busy||capture||!edit.clips.length||!preview.readyState)return;edit.coverAt=Math.max(0,Math.min(position(),total()-.05));coverLabel.textContent='Cover: '+edit.coverAt.toFixed(2)+'s';dirty()});
 function drawLayers(){layerRows.replaceChildren();for(const [i,x] of edit.layers.entries()){const row=node('section','mp-local-layer');row.append(node('strong','',x.kind==='caption'?'Timed caption':x.kind==='sticker'?'Emoji sticker':'Text overlay'));const content=field(row,'Overlay content','text',x.text);content.maxLength=120;content.onchange=()=>{if(busy||capture)return;if(content.value.trim()){x.text=content.value.trim().slice(0,120);dirty()}else content.value=x.text};const font=select(row,'Font',['sans-serif','serif','monospace'],['sans-serif','serif','monospace'].indexOf(x.font));font.onchange=()=>{if(!busy&&!capture){x.font=['sans-serif','serif','monospace'][+font.value];dirty()}};const color=field(row,'Text colour','color',x.color);color.oninput=()=>{if(!busy&&!capture&&/^#[0-9a-f]{6}$/i.test(color.value)){x.color=color.value;dirty()}};const background=field(row,'Text background','checkbox');background.checked=x.background;background.onchange=()=>{if(!busy&&!capture){x.background=background.checked;dirty()}};
 for(const [k,title,min,max,step] of [['x','Horizontal position',.05,.95,.05],['y','Vertical position',.05,.95,.05],['start','Start time',0,60,.05],['end','End time',.05,60,.05]]){const input=field(row,title,k==='x'||k==='y'?'range':'number',x[k]);input.min=String(min);input.max=String(max);input.step=String(step);input.value=String(x[k]);input.onchange=()=>{if(busy||capture)return;const n=Number(input.value),candidate={...x,[k]:n};if(input.value===''||!reelEditValidLayers([candidate])){input.value=String(x[k]);return}x[k]=n;dirty()}}
 row.append(btn('Remove overlay '+(i+1),()=>{if(busy||capture)return;edit.layers.splice(i,1);dirty();drawLayers()}));layerRows.append(row)}}
 const addLayer=(kind,text)=>{if(busy||capture||edit.layers.length>=8||total()<.25)return toast('Choose clips first; maximum eight overlays.');edit.layers.push({kind,text,font:'sans-serif',color:'#ffffff',background:kind==='caption',x:.5,y:kind==='caption'?.8:.5,start:0,end:Math.min(60,total())});dirty();drawLayers()};const layerActions=node('div','mp-actions');layerActions.append(btn('Add text',()=>addLayer('text','Your text')),btn('Add timed caption',()=>addLayer('caption','Your caption')),btn('Add emoji sticker',()=>addLayer('sticker','🔥')));layerBox.append(node('h3','','Text, stickers and captions'),layerActions,layerRows,coverButton,coverLabel,node('p','mp-muted','Speed changes also change audio pitch. Overlay timing uses the edited timeline.'));const voiceBox=node('section','mp-local-layer'),voiceStatus=node('p','mp-muted',edit.voice?'Voice-over saved':'No voice-over'),voiceButton=btn('Record voice-over',()=>{if(voiceSession){stopVoice(false);return}startVoice(voiceButton,voiceStatus)}),voiceRemove=btn('Remove voice-over',()=>{if(busy||capture||voiceSession)return;edit.voice=null;dirty();voiceStatus.textContent='No voice-over';draw()}),voiceGain=field(voiceBox,'Voice-over volume','range',edit.voiceGain??1);voiceGain.min='0';voiceGain.max='1';voiceGain.step='.05';voiceGain.value=String(edit.voiceGain??1);voiceGain.oninput=()=>{if(busy||capture||voiceSession)return;edit.voiceGain=Number(voiceGain.value);voicePreview.volume=edit.voiceGain;dirty()};voiceBox.prepend(node('h3','','Voice-over'));voiceBox.append(voiceStatus,voiceButton,voiceRemove);layerBox.append(voiceBox);panel.insertBefore(layerBox,exportProgress);drawLayers()
  }host.append(panel);draw();if(catalogue){panel.append(node('p','mp-muted','Catalogue track selected in Reel details. Browser mixing only; remove or change the track in details. Maximum 6 MB for local mixing.'));if(local){catalogueController=new AbortController();const timer=setTimeout(()=>catalogueController?.abort(),45000);reelCatalogueBlob(catalogue,catalogueController.signal,()=>!closed&&currentAccount()).then(blob=>{if(closed||!currentAccount())return;catalogueBlob=blob;if(!busy)draw()}).catch(e=>{if(!closed)message.textContent=e.message||'Catalogue preview unavailable'}).finally(()=>clearTimeout(timer))}}if(!edit.clips.length&&model.slides[0]?.video&&(!edit.dirty||!!catalogue)&&!model.slides[0]?.catalogueMix){const s=model.slides[0];pick({files:[new File([s.blob],'clip.mp4',{type:'video/mp4'})],value:''})}
}


// Capture source recordings locally; they are never an upload-ready slide.
function studioRecorderMime(recorder){
 if(typeof recorder?.isTypeSupported!=='function')return null;
 return ['video/mp4;codecs=avc1.42E01E,mp4a.40.2','video/mp4','video/webm;codecs=vp8,opus','video/webm;codecs=vp9,opus','video/webm'].find(t=>{try{return recorder.isTypeSupported(t)}catch{return false}})||null;
}
function studioCaptureBudget(config,edit){
 const total=(edit?.clips||[]).reduce((n,x)=>n+Math.max(0,(Number(x.end)-Number(x.start)||0)/(Number(x.speed)||1)),0),used=(edit?.clips||[]).reduce((n,x)=>n+(x.blob?.size||0),(edit?.music?.size||0)+(edit?.voice?.size||0));
 const cap=Math.max(0,Math.min(Number(config.video_bytes)||0,config.reel_editor?Number(config.max_bytes)||0:Infinity));
 return {seconds:Math.max(0,Math.min(60,Number(config.video_seconds)||60)-total),bytes:Math.max(0,cap-used),slots:Math.max(0,5-(edit?.clips?.length||0))};
}
function studioCapture(model,host,config,currentAccount,onSave,onDone){
 const panel=node('section','mp-editor mp-studio-capture'),stage=node('div','mp-capture-stage'),live=node('video'),clock=node('p','mp-capture-clock'),status=node('p','mp-muted'),list=node('div','mp-captured-clips'),controls=node('div','mp-actions'),countdown=select(controls,'Countdown',['Off','3 seconds','10 seconds'],1);
 live.autoplay=true;live.muted=true;live.playsInline=true;live.setAttribute('aria-label','Live camera preview');stage.append(live,node('span','mp-capture-frame-guide','9:16'),clock);clock.setAttribute('role','timer');status.setAttribute('role','status');
 let facing='environment',stream=null,rec=null,request=0,state='idle',closed=false,elapsedMs=0,runStart=0,interval=0,countTimer=0,watchdog=0,limit=0,byteLimit=0,bytes=0,chunks=[];
 const current=()=>!closed&&panel.isConnected&&currentAccount()&&!d.hidden;
 const time=()=>elapsedMs+(state==='recording'?performance.now()-runStart:0);
 const release=()=>{const previous=stream;stream=null;if(previous)previous.getTracks().forEach(t=>{try{t.stop()}catch{}});try{live.pause();live.srcObject=null}catch(e){console.debug('Camera preview release',e)}};
 const clearTimers=()=>{clearInterval(interval);clearInterval(countTimer);clearTimeout(watchdog);interval=countTimer=watchdog=0};
 function cancelSegment(message='Recording cancelled. Completed segments are retained.'){
  request++;clearTimers();const old=rec;rec=null;if(old){old.ondataavailable=old.onstop=old.onerror=null;try{if(old.state!=='inactive')old.stop()}catch{}}release();chunks=[];bytes=0;elapsedMs=0;state='idle';status.textContent=message;paint();
 }
 function cleanup(){if(closed)return;closed=true;cancelSegment();d.removeEventListener('visibilitychange',visibility);window.removeEventListener('pagehide',hide);panel.remove()}
 function visibility(){if(d.hidden&&!closed)cancelSegment('Camera stopped because the page is hidden. Completed segments are retained.')}
 function hide(){cleanup()}
 panel._mpCleanup=cleanup;
 const enable=btn('Enable camera',()=>openCamera()),flip=btn('Flip camera',()=>{if(state!=='ready'&&state!=='idle')return;facing=facing==='environment'?'user':'environment';openCamera()}),start=btn('Start recording',startCountdown,'mp-primary'),pauseButton=btn('Pause recording',pauseResume),finish=btn('Finish segment',finishSegment),cancel=btn('Cancel recording',()=>cancelSegment()),done=btn('Done capturing',()=>{cleanup();onDone()});
 controls.append(enable,flip,start,pauseButton,finish,cancel,done);
 function paint(){
  const budget=studioCaptureBudget(config,model.reelEdit),canRecord=budget.slots>0&&budget.seconds>=.25&&budget.bytes>=10000;
  enable.hidden=state!=='idle';enable.disabled=!canRecord;flip.disabled=!['idle','ready'].includes(state);start.disabled=state!=='ready'||!canRecord;countdown.disabled=!['idle','ready'].includes(state);
  pauseButton.hidden=!['recording','paused'].includes(state);pauseButton.textContent=state==='paused'?'Resume recording':'Pause recording';finish.hidden=!['recording','paused'].includes(state);cancel.hidden=state==='idle';done.disabled=!['idle','ready'].includes(state);
  if(state==='idle'||state==='ready')clock.textContent='0.0s';
  list.replaceChildren(node('strong','','Captured clips: '+(model.reelEdit?.clips.length||0)+' / 5'),node('p','mp-muted',budget.seconds.toFixed(1)+'s remaining'));
  for(const [i,clip] of (model.reelEdit?.clips||[]).entries()){
   const row=node('div','mp-actions'),remove=btn('Remove segment '+(i+1),()=>{if(!['idle','ready'].includes(state))return;model.reelEdit.clips.splice(i,1);if(!model.reelEdit.clips.length&&!model.reelEdit.music)model.reelEdit=null;onSave();paint()});remove.disabled=!['idle','ready'].includes(state);row.append(node('span','','Segment '+(i+1)+' · '+(clip.end-clip.start).toFixed(1)+'s'),remove);list.append(row);
  }
 }
 async function openCamera(){
  if(!current()||!['idle','ready'].includes(state)){if(!closed&&d.hidden)status.textContent='Return to this page to enable the camera.';return}
  if(!navigator.mediaDevices?.getUserMedia||!studioRecorderMime(window.MediaRecorder)){status.textContent='In-app recording is unavailable in this browser. Use the device camera or select a video.';return}
  const ticket=++request;release();state='requesting';status.textContent='Requesting camera and microphone permission…';paint();
  try{const next=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:facing},width:{ideal:720},height:{ideal:1280},frameRate:{ideal:30,max:30}},audio:true});
   if(ticket!==request||!current()){next.getTracks().forEach(t=>t.stop());return}stream=next;live.srcObject=stream;state='ready';status.textContent='Camera ready · '+(facing==='user'?'front':'rear')+' camera';paint();try{Promise.resolve(live.play()).catch(()=>{})}catch(e){console.debug('Camera preview play',e)}
  }catch(e){if(ticket===request&&current()){release();state='idle';status.textContent=e?.name==='NotAllowedError'||e?.name==='SecurityError'?'Camera or microphone permission denied. Allow access in your browser settings or use the device camera.':'Camera or microphone unavailable. Try another camera or select a video.';paint()}}
 }
 function startCountdown(){
  if(state!=='ready'||!stream||!current())return;let seconds=[0,3,10][Number(countdown.value)]||0;
  if(!seconds){begin();return}state='countdown';clock.textContent=String(seconds);status.textContent='Recording starts in '+seconds+'s';paint();countTimer=setInterval(()=>{if(!current()){cancelSegment();return}if(--seconds<=0){clearInterval(countTimer);countTimer=0;begin()}else{clock.textContent=String(seconds);status.textContent='Recording starts in '+seconds+'s'}},1000)
 }
 function begin(){
  if(!current()||!stream||!['ready','countdown'].includes(state))return;
  const b=studioCaptureBudget(config,model.reelEdit),type=studioRecorderMime(window.MediaRecorder);if(!type||!b.slots||b.seconds<.25||b.bytes<10000){cancelSegment('Recording limit reached or format unsupported.');return}
  limit=Math.min(30,b.seconds)*1000;byteLimit=b.bytes;chunks=[];bytes=0;elapsedMs=0;
  try{
   const videoRate=Math.max(100000,Math.min(1500000,Math.floor(byteLimit*.85*8/(limit/1000))-96000)),r=new MediaRecorder(stream,{mimeType:type,videoBitsPerSecond:videoRate,audioBitsPerSecond:96000});rec=r;
   r.ondataavailable=e=>{if(rec!==r||!current()||!e.data?.size)return;bytes+=e.data.size;if(bytes>byteLimit){cancelSegment('Recording exceeded the media limit. Earlier segments are retained.');return}chunks.push(e.data)};
   r.onerror=()=>{if(rec===r)cancelSegment('Recording failed. Try again or use the device camera.')};
   r.onstop=()=>{if(rec!==r)return;if(!current()){cancelSegment();return}clearTimers();const duration=Math.min(limit,elapsedMs)/1000,mime=(r.mimeType||type).split(';')[0].toLowerCase(),blob=new Blob(chunks,{type:mime});rec=null;release();state='idle';chunks=[];bytes=0;elapsedMs=0;
    const remaining=studioCaptureBudget(config,model.reelEdit);if(duration>=.25&&blob.size>0&&blob.size<=remaining.bytes&&remaining.slots>0&&duration<=remaining.seconds+.001&&['video/mp4','video/webm'].includes(mime)){
     const edit=model.reelEdit||(model.reelEdit={clips:[],music:null,musicName:'',original:1,musicGain:.5,musicStart:0,dirty:false});edit.clips.push({blob,name:'recorded-'+(edit.clips.length+1)+(mime==='video/mp4'?'.mp4':'.webm'),duration,start:0,end:duration,filter:'original',transition:'cut'});edit.dirty=true;onSave();status.textContent='Segment saved locally. '+(config.reel_editor?'Render the timeline before sharing.':'Open Browser timeline to export before sharing.')
    }else status.textContent='Segment was too short, invalid or exceeded the limit. Earlier clips are retained.';paint()
   };
   r.start(200);state='recording';runStart=performance.now();status.textContent='Recording';paint();interval=setInterval(()=>{if(!current()){cancelSegment();return}clock.textContent=(Math.min(time(),limit)/1000).toFixed(1)+' / '+(limit/1000).toFixed(1)+'s';if(time()>=limit)finishSegment()},100)
  }catch(e){cancelSegment('Recording could not start. Use the device camera or select a video.')}
 }
 function pauseResume(){
  if(!rec||!current())return;try{if(state==='recording'&&rec.state==='recording'){rec.pause();elapsedMs+=performance.now()-runStart;state='paused';clock.textContent=(Math.min(time(),limit)/1000).toFixed(1)+' / '+(limit/1000).toFixed(1)+'s';status.textContent='Recording paused'}else if(state==='paused'&&rec.state==='paused'){rec.resume();runStart=performance.now();state='recording';status.textContent='Recording resumed'}paint()}catch(e){status.textContent='Pause or resume is unavailable. Finish the current segment.'}
 }
 function finishSegment(){
  if(!rec||!['recording','paused'].includes(state))return;elapsedMs=Math.min(limit,time());state='stopping';clearTimers();status.textContent='Saving segment…';paint();try{rec.stop();watchdog=setTimeout(()=>{if(state==='stopping')cancelSegment('Recording did not finish. Try again.')},4000)}catch(e){cancelSegment('Could not save segment. Try again.')}
 }
 panel.append(node('h3','','Camera capture'),stage,status,controls,list);host.append(panel);d.addEventListener('visibilitychange',visibility);window.addEventListener('pagehide',hide);paint();openCamera()
}

// REELS END: timeline editor
function reelCaptionEditor(sl,host,config,account,currentAccount,onSave,onApply){
 const panel=node('div','mp-editor mp-caption-editor'),wrap=node('div','mp-caption-preview'),video=node('video'),overlay=node('div','mp-caption-overlay'),rows=node('div','mp-caption-cues'),state=node('p','mp-muted');let closed=false,busy=false,controller=null,duration=0;
 const source=sl.original||sl.blob,url=URL.createObjectURL(source);video.src=url;video.controls=true;video.playsInline=true;video.preload='metadata';overlay.hidden=true;wrap.append(video,overlay);state.setAttribute('role','status');
 const previous=(sl.edit?.appliedCaptions||[]).map(x=>({...x}));let cues=(sl.edit?.captions||previous).map(x=>({...x}));
 function save(){sl.edit={...sl.edit,captions:cues.map(x=>({...x})),captionDirty:true};onSave();paint()}
 function cleanup(){if(closed)return;closed=true;controller?.abort();video.pause();video.removeAttribute('src');video.load();URL.revokeObjectURL(url);panel.remove()}panel._mpCleanup=cleanup;
 function paint(){const cue=cues.find(x=>video.currentTime>=x.start&&video.currentTime<x.end);overlay.hidden=!cue;overlay.textContent=cue?.text||''}
 video.ontimeupdate=video.onseeked=paint;
 function validate(){let last=0;if(!duration||duration>60.5)throw Error('Choose a Reel up to 60 seconds');if(cues.length>40)throw Error('Maximum 40 captions');for(const x of cues){if(!Number.isFinite(x.start)||!Number.isFinite(x.end)||x.start<last-.001||x.end-x.start<.1||x.end>duration+.05||!x.text.trim()||[...x.text].length>100||/[\x00-\x1F\x7F]/.test(x.text))throw Error('Use non-overlapping caption times, 0.1 seconds or longer, and 1–100 characters');last=x.end}}
 function draw(){rows.replaceChildren();cues.forEach((x,i)=>{const row=node('div','mp-caption-cue'),a=field(row,'Caption '+(i+1)+' start','number',x.start),b=field(row,'Caption '+(i+1)+' end','number',x.end),text=field(row,'Caption '+(i+1)+' text','text',x.text);for(const n of [a,b]){n.min='0';n.max=String(duration||60);n.step='.01'}text.maxLength=100;const change=()=>{if(busy)return;x.start=a.value===''?NaN:Number(a.value);x.end=b.value===''?NaN:Number(b.value);x.text=text.value;save()};a.onchange=b.onchange=change;text.oninput=change;row.append(btn('Preview cue',()=>{if(Number.isFinite(x.start))video.currentTime=Math.max(0,Math.min(duration,x.start))}),btn('Remove caption '+(i+1),()=>{cues.splice(i,1);save();draw()}));rows.append(row)});update()}
 const add=btn('Add caption',()=>{if(busy||!duration||cues.length>=40)return;const start=cues.length?cues[cues.length-1].end:Math.max(0,Math.min(video.currentTime,duration-.5));if(!Number.isFinite(start)||duration-start<.1)return toast('No time left. Adjust existing captions first');cues.push({start:Number(start.toFixed(2)),end:Number(Math.min(duration,start+2).toFixed(2)),text:''});save();draw()});
 const generate=btn('Generate automatic captions',async()=>{if(busy||!config.reel_asr)return;if(cues.length){const question=node('div','mp-discard');question.append(node('p','','Replace current caption edits with a new transcript?'),btn('Keep edits',()=>question.remove()),btn('Replace',()=>{question.remove();run(true)}));panel.append(question)}else await run(true)});
 const apply=btn('Apply captions',()=>run(false),'mp-primary'),cancel=btn('Close captions',cleanup),discard=btn('Discard unapplied changes',()=>{sl.edit={...sl.edit,captions:previous.map(x=>({...x})),captionDirty:false};onSave();cleanup();onApply()});
 function update(){add.disabled=busy||!duration||cues.length>=40;generate.disabled=apply.disabled=busy||!duration||duration>60.5;generate.hidden=!config.reel_asr;discard.disabled=busy;A('input,button',rows).forEach(x=>x.disabled=busy)}
 async function run(asr){if(busy||closed||!currentAccount())return;try{if(!asr)validate();else if(!duration||duration>60.5)throw Error('Choose a Reel up to 60 seconds')}catch(e){state.textContent=e.message;return}busy=true;video.pause();update();controller=new AbortController();state.textContent=asr?'Generating captions locally…':'Applying captions…';try{const form=new FormData();form.append('video',source,'reel.mp4');if(!asr)form.append('cues',JSON.stringify(cues));const response=await fetch('api.php?a='+(asr?'p_reel_transcribe':'p_reel_caption_burn'),{method:'POST',body:form,credentials:'same-origin',cache:'no-store',signal:controller.signal,headers:{'X-Req':'1','X-Posts-Account':String(account)}});if(!response.ok){const data=await response.json().catch(()=>({}));if(currentAccount()&&(response.status===401||response.status===409&&data.error==='Account changed. Refresh and try again.')){window.MVPosts?.logout({preservePending:response.status===401});me=null;location.reload()}throw Error(data.error||'Caption processing failed')}if(asr){const result=await response.json();if(closed||!currentAccount())return;if(!Array.isArray(result.cues))throw Error('Invalid transcript');cues=result.cues.map(x=>({...x}));save();draw();state.textContent=cues.length?'Review the generated transcript before applying.':'No speech detected. Add captions manually if needed.';return}const blob=await response.blob();if(closed||!currentAccount())return;if(blob.type!=='video/mp4'||!blob.size||blob.size>config.video_bytes)throw Error('Invalid captioned video');const cover=await poster(blob);if(closed||!currentAccount())return;cancelUpload(sl,account);URL.revokeObjectURL(sl.preview);sl.original=source;sl.blob=blob;sl.poster=cover;sl.preview=URL.createObjectURL(cover);sl.token=null;sl.uploadAttempt=null;sl.session=null;sl.tokenAt=0;sl.edit={...sl.edit,captions:cues.map(x=>({...x})),appliedCaptions:cues.map(x=>({...x})),captionDirty:false};cleanup();onApply();toast('Captions applied')}catch(e){if(!closed)state.textContent=e.message||'Caption processing failed'}finally{busy=false;if(!closed)update()}}
 video.onloadedmetadata=()=>{if(Number.isFinite(video.duration)&&video.duration>0){duration=video.duration;state.textContent=duration>60.5?'Trim the Reel to 60 seconds first.':'Review captions before applying them.';draw()}};video.onerror=()=>{state.textContent='Video cannot be previewed in this browser.'};
 const actions=node('div','mp-actions');actions.append(add,generate,discard);panel.append(node('h3','','Timed captions'),wrap,node('p','mp-muted',config.reel_asr?'Automatic captions use the configured local speech model. Review every line.':'Automatic captions are unavailable on this server; add timed captions manually.'),rows,actions,state,apply,cancel);host.append(panel);draw();
}

let composerOpening=false;
async function composer(prompt,autoPick=false){
 const reel=prompt?.reel===true;if(reel&&!cfg?.reels)return toast('Reels unavailable');if(reel&&!prompt?.studioRoute){if(!me?.id)return;const source=valid(prompt?.source)?prompt.source:null;if(location.hash!==reelStudioHash){reelStudioOrigin={hash:location.hash||'#/home',account:me.id,generation:accountGeneration};reelStudioIntent={source,audio:valid(prompt?.audio)?prompt.audio:null,catalogue:typeof prompt?.catalogue==='string'?prompt.catalogue:null,account:me.id,generation:accountGeneration};if(dialog)close();location.hash=reelStudioHash;return}prompt={...prompt,studioRoute:true}}if(reel&&location.hash!==reelStudioHash)return;if(composerOpening||cloudBusy||reel&&reelStudio)return;if(publishCurrent(publishJob)){publishStatusSheet();return}if(draft?.publishing)return;composerOpening=true;const account=me?.id,stamp=epoch;let c,g,initial=null;if(autoPick&&!draft&&navigator.userActivation?.isActive){const el=node('input');el.type='file';el.accept=reel?reelVideoAccept:'image/jpeg,image/png,image/webp,video/mp4';el.multiple=!reel;el.hidden=true;initial={el,files:null,deliver:null};d.body.append(el);el.onchange=()=>{initial.files=[...el.files];el.remove();initial.deliver?.()};el.addEventListener('cancel',()=>el.remove(),{once:true});try{el.showPicker?el.showPicker():el.click()}catch(e){el.remove();initial=null;console.debug(e)}}
 try{c=await config();g=accountGeneration;if(!c?.enabled)return toast('Posts unavailable');await recoverPublishing();if(publishCurrent(publishJob)){publishStatusSheet();return}if(!draft){const recovered=await restoreDraft(account);if(stamp!==epoch||account!==me?.id||g!==accountGeneration){disposeDraft(recovered);return}draft=recovered}if(stamp!==epoch||account!==me?.id||g!==accountGeneration)return}finally{composerOpening=false;if(initial&&(!draft||stamp!==epoch||account!==me?.id||g!==accountGeneration||publishCurrent(publishJob))){initial.el.remove();initial.files=null}}
 const currentAccount=()=>account===me?.id&&g===accountGeneration;
 if(!reel&&(draft.reelEdit?.dirty||draft.details.remix_source||draft.details.audio_source)){initial?.el.remove();return toast('Open Create Reel to recover your Reel draft')}if(reel&&(draft.slides.length>1||draft.slides.some(x=>!x.video)||draft.poll.some(x=>x.trim()))){initial?.el.remove();return toast('Finish or discard your existing post draft before creating a reel')}if(reel&&prompt?.source&&valid(prompt.source)&&draft.details.remix_source!==prompt.source&&(draft.slides.length||draft.reelEdit?.dirty||draft.details.caption||draft.details.remix_source)){initial?.el.remove();return toast('Finish or discard your current draft before creating a response remix')}if(reel&&valid(prompt?.source))draft.details.remix_source=prompt.source;if(reel&&valid(prompt?.audio)){if(draft.slides.length||draft.reelEdit?.dirty||draft.details.caption||draft.details.remix_source||draft.details.audio_source){initial?.el.remove();return toast('Finish or discard your current draft before using another audio')}const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),45000);composerOpening=true;try{const music=await loadOriginalAudio(prompt.audio,account,controller.signal);if(!currentAccount()||stamp!==epoch||location.hash!==reelStudioHash)return;draft.reelEdit={clips:[],music,musicName:'Original audio',musicSource:prompt.audio,original:1,musicGain:.5,musicStart:0,dirty:true};await persistDraft(account,draft)}catch(e){if(currentAccount()&&stamp===epoch)toast(e.message||'Audio could not be loaded');return}finally{clearTimeout(timer);composerOpening=false}}if(reel&&prompt?.catalogue){if(draft.slides.length||draft.reelEdit?.dirty||draft.details.caption||draft.details.remix_source||draft.details.audio_source||draft.details.music){initial?.el.remove();return toast('Finish or discard your current draft before selecting another track')}composerOpening=true;try{const result=await get('p_audio_get',{id:'catalogue:'+prompt.catalogue});if(!currentAccount()||stamp!==epoch||location.hash!==reelStudioHash)return;if(!result.audio.can_reuse||result.audio.kind!=='catalogue')throw Error('Track unavailable');draft.details.music=prompt.catalogue;draft.details.music_start=0;await persistDraft(account,draft)}catch(e){if(currentAccount()&&stamp===epoch)toast(e.message||'Track unavailable');return}finally{composerOpening=false}}const maxSlides=reel?1:10;const model=draft,root=node('div','mp-pad mp-composer'),m=reel?studioPage(Q('#pane'),root):sheet('Create post',n=>{n.classList.add('mp-composer-dialog');n.append(root)}),picker=node('input'),camera=node('input');
 picker.type=camera.type='file';picker.accept=reel?reelVideoAccept:'image/jpeg,image/png,image/webp,video/mp4';picker.multiple=!reel;picker.setAttribute('aria-label',reel?'Select Reel video file':'Select post media files');camera.setAttribute('aria-label',reel?'Device camera video file':'Device camera photo file');camera.accept=reel?reelVideoAccept:'image/*';camera.setAttribute('capture','environment');picker.hidden=camera.hidden=true;
 const slides=node('div','mp-slides'),tools=node('div','mp-actions mp-composer-tools'),gallery=btn(reel?'Select video':'Select photos / videos',()=>{if(!Q('.mp-editor',root))picker.click()}),cam=btn('Camera',()=>{if(!Q('.mp-editor',root))camera.click()}),mediaCount=node('small','mp-muted');tools.append(gallery,cam,mediaCount);if(reel){tools.append(btn('Record from camera',()=>{if(busy||picking||Q('.mp-editor',root))return;if(model.slides.length)return toast('Remove the selected video before recording clips');studioCapture(model,slides,c,currentAccount,save,changed)},'mp-tool'))}if(reel){tools.append(btn('Browser timeline',async()=>{if(busy||picking||Q('.mp-editor',root))return;const supported=await reelLocalCapability();if(!currentAccount()||!m.isConnected||busy||picking||Q('.mp-editor',root))return;if(!supported)return toast('Browser editing unavailable. Choose an unedited standard MP4'+(c.reel_editor?' or use the server timeline.':'.'));save();reelTimeline(model,slides,c,account,currentAccount,save,changed,true)},'mp-tool'))}if(reel&&c.reel_editor){tools.append(btn('Advanced timeline',()=>{if(busy||picking||Q('.mp-editor',root))return;if(model.reelEdit&&reelEditLocalOnly(model.reelEdit))return toast('Browser-only edits must be exported in Browser timeline.');save();if(model.details.music)return toast('Catalogue audio mixing requires Browser timeline.');reelTimeline(model,slides,c,account,currentAccount,save,changed)},'mp-tool'))}if(reel){tools.append(btn('Clear timeline',()=>{if(busy||picking||Q('.mp-editor',root)||!model.reelEdit)return;if(model.slides[0]?.catalogueMix||model.reelEdit.catalogueRendered)return toast('Keep source clips for catalogue audio edits, or discard the entire draft.');const confirm=node('div','mp-discard');confirm.append(node('p','','Discard source clips and music? Your rendered video, if any, stays.'),btn('Keep editing',()=>confirm.remove()),btn('Discard timeline',()=>{model.reelEdit=null;confirm.remove();changed()}));root.append(confirm)},'mp-tool'))}const mediaSection=node('section','mp-composer-media');if(reel&&valid(model.reelEdit?.musicSource))mediaSection.append(node('p','mp-muted','Original audio loaded. Open Browser timeline or Advanced timeline, add clips, choose the music segment and export.'));mediaSection.append(picker,camera,slides,tools);root.append(mediaSection);let remixCheck=null;if(reel){const guide=node('div','mp-studio-guide');guide.setAttribute('aria-label','9:16 vertical framing guide');guide.append(node('span','','9:16'),node('span','','Vertical Reel framing guide'));mediaSection.prepend(guide)}if(reel&&valid(model.details.remix_source)){const source=model.details.remix_source,ref=node('div','mp-pad mp-remix-source'),link=node('a','mp-link','Original Reel'),status=node('p','mp-muted','Checking original Reel…');status.setAttribute('role','status');link.hidden=true;const retry=btn('Recheck original',()=>checkOriginal());retry.hidden=true;ref.append(node('strong','','Response remix'),node('p','mp-muted','Record or select your own reply video. No source video is copied.'),status,link,retry,btn('Remove original link',()=>{delete model.details.remix_source;ref.remove();save()}));root.append(ref);
 async function checkOriginal(){const same=()=>currentAccount()&&ref.isConnected&&model.details.remix_source===source;link.hidden=true;link.removeAttribute('href');link.textContent='Original Reel';status.textContent='Checking original Reel…';retry.hidden=true;try{const original=await get('p_reel_get',{pk:source});if(!same())return false;if(original.can_quote!==true){status.textContent='Remixing is no longer allowed. Remove the original link to publish independently.';retry.hidden=false;return false}link.href=reelLink(source);link.textContent='Original Reel by @'+original.username;link.hidden=false;status.textContent='Original Reel attached';return true}catch(e){if(same()){status.textContent=e.status===404?'Original Reel unavailable. Remove the link to publish independently.':'Could not verify the original Reel. Reconnect and retry.';retry.hidden=false}return false}}
 remixCheck=checkOriginal;checkOriginal()
 }const detailsSection=node('section','mp-composer-details');root.append(detailsSection);
 if(prompt&&typeof prompt.tag==='string'&&/^[A-Za-z0-9_]{1,40}$/.test(prompt.tag)){const tag='#'+prompt.tag;if(!model.details.caption)model.details.caption=tag;else if(!model.details.caption.includes(tag)&&model.details.caption.length+tag.length+1<=2200)model.details.caption+=' '+tag;root.append(node('p','mp-muted','Daily prompt · '+prompt.text))}
 const readDetails=details(detailsSection,model.details,reel),advanced=node('details','mp-composer-advanced'),summary=node('summary','',reel?'Schedule and expiry':'Poll, schedule and expiry');advanced.append(summary);detailsSection.append(advanced);const expire=select(advanced,'Auto-archive after publishing',['Never','24 hours','7 days'],[0,1,7].indexOf(Number(model.details.expire_days)||0)),read=()=>{const data=readDetails();if(reel&&model.reelEdit?.catalogueRendered===data.music)data.music_start=model.reelEdit.catalogueOffset??data.music_start;return {...data,...(model.details.remix_source?{remix_source:model.details.remix_source}:{}),...(model.details.audio_source?{audio_source:model.details.audio_source,audio_start_ms:model.details.audio_start_ms||0,music:''}:{}),expire_days:[0,1,7][+expire.value]||0}},opts=[];for(let i=0;i<4;i++){const o=field(advanced,'Poll option '+(i+1),'text',model.poll[i]||'');o.maxLength=40;opts.push(o);if(reel)o.closest('label').remove()}
 const days=select(advanced,'Poll duration',['24 hours','3 days','7 days'],model.days||0),schedule=field(advanced,'Schedule (optional)','datetime-local',model.schedule||''),progress=node('progress'),state=node('p','mp-muted'),send=btn('Next →',advance,'mp-primary'),draftState=node('small','mp-muted');progress.max=1;progress.hidden=true;state.setAttribute('aria-live','polite');const footer=node('div','mp-composer-footer');footer.append(progress,state,draftState,send);root.append(footer);if(reel)days.closest('label').remove();if(model.schedule||model.poll.some(x=>x.trim())||Number(model.details.expire_days))advanced.open=true;
 let busy=false,picking=false,cancel=false,saveTimer=0,discarded=false,step=0,activeSlide=0;const cloudState=node('small','mp-muted');cloudState.setAttribute('aria-live','polite');const cloudBar=node('div','mp-actions');cloudBar.append(btn('Save to cloud',saveCloud),btn('Restore cloud draft',restoreCloud),btn('Delete cloud draft',deleteCloud));detailsSection.append(cloudBar,cloudState);
 let importController=null;const header=Q('.mp-head',m),back=Q('button',header),heading=Q('h2',header),stepLabel=node('small','mp-step-label','1 / 3');header.append(stepLabel);
 const detailPreview=node('div','mp-details-preview');detailsSection.prepend(detailPreview);const captionField=Q('textarea',detailsSection);captionField.placeholder='Add a caption…';
 const more=node('details','mp-composer-advanced');more.append(node('summary','','More options'));for(const el of A('.mp-field,.mp-check',detailsSection).filter(x=>x.parentElement===detailsSection)){if(/^(Vibe|Comments|Hide reaction|Sensitive content)/.test(el.textContent.trim())||!reel&&/^Allow others/.test(el.textContent.trim()))more.append(el)}detailsSection.append(more);
 const quick=node('div','mp-actions mp-details-quick');if(!reel)quick.append(btn('＋ Poll',()=>{advanced.open=true;opts[0].focus()}));const insertMarker=mark=>{captionField.focus();if(captionField.value.length<2200){const at=captionField.selectionStart,prefix=at>0&&!/\s/.test(captionField.value[at-1])?' ':'';if(captionField.value.length+prefix.length+1>2200)return;captionField.setRangeText(prefix+mark,at,captionField.selectionEnd,'end');captionField.dispatchEvent(new Event('input',{bubbles:true}))}};quick.append(btn('@ Mention',()=>insertMarker('@')));if(reel)quick.append(btn('# Hashtag',()=>insertMarker('#')));captionField.closest('label').after(quick);
 const reelPeople=node('section','mp-pad mp-reel-details-people'),visibilityNote=node('p','mp-muted');if(reel){reelPeople.setAttribute('aria-label','Reel people and collaborators');const audience=Q('select',A('.mp-field',detailsSection).find(x=>x.textContent.startsWith('Audience')));visibilityNote.setAttribute('role','status');const paintVisibility=()=>{const message=reelDetailsPrivacy(audience?.value,me?.priv);visibilityNote.textContent=message||'Reels are public. Anyone may discover or share your Reel, subject to account privacy and content safety settings.'};audience?.addEventListener('change',paintVisibility);paintVisibility();audience?.closest('label').after(visibilityNote);detailPreview.after(reelPeople);detailsSection.append(node('p','mp-muted','Collaborators: invite up to three eligible public accounts after publishing, from Reel options → Manage post → Post options → Collaborators. Invitations require acceptance. Adding collaborators before publishing is not supported.'));}
 function setStep(next){if(busy||picking||Q('.mp-editor',root))return toast('Finish the current operation first');step=Math.max(0,Math.min(2,next));root.dataset.step=String(step);mediaSection.hidden=step===2;detailsSection.hidden=step!==2;heading.textContent=step===1?(reel?'Edit reel':'Edit post'):(reel?'New reel':'New post');stepLabel.textContent=(step+1)+' / 3';if(reel){heading.textContent=['Capture or select','Edit reel','Details and share'][step];stepLabel.setAttribute('aria-label','Step '+(step+1)+' of 3');}back.textContent=step?'‹':'✕';back.setAttribute('aria-label',step?'Previous step':'Close New post');send.textContent=step===2?'Share':'Next →';send.disabled=false;root.scrollTop=0;draw()}
 back.onclick=()=>{if(busy||picking)return toast('Finish the current operation first');if(Q('.mp-editor',root)){Q('.mp-editor',root)._mpCleanup?.();return}if(step){save();setStep(step===2&&!model.slides.length?0:step-1)}else close()};
 function advance(){if(model.slides.some(s=>(s.tags||[]).length>5||(s.tags||[]).some(n=>!/^[a-z0-9_.]{3,20}$/.test(n))))return toast('Enter up to five valid account tags per media');if(step>0&&model.slides.some(s=>s.edit?.captionDirty))return toast('Apply or discard caption changes first');if(model.reelEdit?.dirty)return toast(c.reel_editor?'Render your updated timeline first':'Export captured clips using Browser timeline before sharing. Your draft is retained.');if(reel&&(model.slides.length!==1||!model.slides[0].video))return toast('Choose one video first');if(step===2)return publish();if(busy||picking)return;if(Q('.mp-editor',root))return toast('Apply or cancel the media edit first');save();setStep(step===0&&model.slides.length?1:2)}

 function save(){if(discarded||!currentAccount())return;clearTimeout(saveTimer);model.details=read();model.poll=opts.map(x=>x.value);model.days=+days.value;model.schedule=schedule.value;store('mpdraft:'+account,{key:model.key,details:model.details,poll:model.poll,days:model.days,schedule:model.schedule,cloudRevision:model.cloudRevision??null});persistDraft(account,model).then(()=>{draftState.textContent='Draft saved on this device'}).catch(e=>{console.warn(e);draftState.textContent=e?.name==='QuotaExceededError'?'Device storage is full. Keep this page open, free storage, then save again.':'Media draft could not be saved. Keep this page open.'})}
 root.addEventListener('input',()=>{clearTimeout(saveTimer);saveTimer=setTimeout(save,350)});
 async function uploadSlides(){for(let i=0;i<model.slides.length;i++){if(cancel||!currentAccount())throw Error('Cancelled');const s=model.slides[i];if(s.token&&Date.now()-s.tokenAt>=23*3600000){s.token=null;s.session=null}if(!s.token){state.textContent='Uploading '+(i+1)+' / '+model.slides.length;const onProgress=v=>progress.value=(i+v)/model.slides.length,checkpoint=()=>{if(!currentAccount())throw Error('Account changed');return persistDraft(account,model).catch(e=>console.warn(e))};s.token=s.video&&c.chunk_bytes>=65536?await resumeVideo(s,onProgress,checkpoint,()=>cancel||!currentAccount()):await resumeDirect(s,onProgress,checkpoint,()=>cancel||!currentAccount());s.tokenAt=Date.now();await checkpoint()}}}
 function cloudData(){return {...read(),poll:opts.map(x=>x.value),poll_days:[1,3,7][+days.value],schedule:schedule.value,media:model.slides.map(s=>({token:s.token,alt:s.alt,media_caption:s.media_caption||'',tags:s.tags||[],tag_points:s.tag_points||{}}))}}
 async function saveCloud(){if(model.slides.some(s=>s.edit?.captionDirty))return toast('Apply or discard caption changes first');if(model.reelEdit?.dirty)return toast('Render your timeline before saving to cloud');if(reel){const issue=reelCatalogueDraftIssue(model,read());if(issue)return toast(issue)}if(busy||picking||cloudBusy)return;if(Q('.mp-editor',root))return toast('Apply or cancel the media edit first');save();busy=cloudBusy=model.publishing=true;cancel=false;progress.hidden=false;const controls=A('input,textarea,select,button',root);controls.forEach(x=>x.disabled=true);try{await uploadSlides();if(cancel||!currentAccount())throw Error('Cancelled');const r=await write('p_draft_save',{revision:model.cloudRevision??null,client_key:model.key,data:cloudData()});model.cloudRevision=r.revision;save();cloudState.textContent='Cloud draft saved · available for up to 24 hours';toast('Cloud draft saved')}catch(e){cloudState.textContent='Cloud save failed. Local draft retained.';error(e)}finally{busy=cloudBusy=model.publishing=false;controls.forEach(x=>x.disabled=false)}}
 async function restoreCloud(){if(busy||picking||cloudBusy)return;const old=Q('.mp-cloud-confirm',root);if(old)return;const confirm=node('div','mp-discard mp-cloud-confirm');confirm.append(node('p','','Replace this device’s current draft with your cloud draft?'),btn('Keep local draft',()=>confirm.remove()),btn('Restore',async()=>{if(cloudBusy)return;cloudBusy=true;busy=true;cancel=false;const controls=A('input,textarea,select,button',root);controls.forEach(x=>x.disabled=true);try{const r=await get('p_draft_get');if(!r.draft)throw Error('No active cloud draft');const restored=await hydrateCloudDraft(r.draft,account,stamp);if(!m.isConnected||cancel||!currentAccount()){disposeDraft(restored);return}discarded=true;clearTimeout(saveTimer);await persistDraft(account,restored).catch(e=>console.warn(e));disposeDraft(model);draft=restored;if(reel)disposeStudio();else close();cloudBusy=false;busy=false;composer(reel?{reel:true,studioRoute:true}:undefined)}catch(e){error(e)}finally{cloudBusy=false;busy=false;controls.forEach(x=>x.disabled=false)}}));root.append(confirm)}
 async function deleteCloud(){if(busy||picking||cloudBusy)return;const confirm=node('div','mp-discard');confirm.append(node('p','','Delete the cloud copy? Your local draft stays on this device.'),btn('Keep',()=>confirm.remove()),btn('Delete cloud copy',async()=>{if(cloudBusy)return;cloudBusy=true;try{const r=await get('p_draft_get');if(!currentAccount()||!m.isConnected)return;if(r.draft)await write('p_draft_del',{revision:r.draft.revision});model.cloudRevision=null;save();cloudState.textContent='Cloud copy deleted';confirm.remove()}catch(e){error(e)}finally{cloudBusy=false}}));root.append(confirm)}
 function changed(){draw();save()}

 function draw(){
  A('.mp-editor',slides).forEach(x=>x._mpCleanup?.());slides.replaceChildren();detailPreview.replaceChildren();reelPeople.replaceChildren();activeSlide=Math.max(0,Math.min(activeSlide,model.slides.length-1));mediaCount.textContent=model.slides.length+' / '+maxSlides;gallery.disabled=cam.disabled=picking||busy||model.slides.length>=maxSlides||!!(reel&&model.reelEdit?.dirty);
  if(!model.slides.length){if(reel&&model.reelEdit?.clips?.length)slides.append(node('p','mp-muted','Captured clips: '+model.reelEdit.clips.length+' / 5 · '+(c.reel_editor?'Open Advanced timeline to render.':'Open Browser timeline to export before sharing.')));slides.append(btn(reel?'＋ Choose video':'＋ Choose photos or videos',()=>picker.click(),'mp-media-empty mp-empty-picker'),node('p','mp-muted mp-pick-hint',reel?'Select a video or open the advanced timeline.':'Select media from your device, or continue with a text-only post.'));detailPreview.hidden=true;return}
  detailPreview.hidden=false;
  const makePreview=(cls,interactive)=>{const wrap=node('div',cls),rail=node('div','mp-compose-rail');rail.tabIndex=0;rail.setAttribute('aria-label','Selected media, swipe to browse');model.slides.forEach((s,i)=>{const item=node('div','mp-compose-frame'),im=node('img');im.src=s.preview;im.alt=s.alt||('Selected '+(s.video?'video':'photo')+' '+(i+1));item.append(im);if(s.video)item.append(node('span','mp-video-mark','▶ Video'));rail.append(item)});wrap.append(rail);const pos=node('span','mp-compose-position',(activeSlide+1)+' / '+model.slides.length);wrap.append(pos);const go=i=>{rail.scrollLeft=Math.max(0,Math.min(model.slides.length-1,i))*rail.clientWidth};requestAnimationFrame(()=>{if(rail.isConnected)go(activeSlide)});
   rail.onscroll=()=>{if(!rail.clientWidth)return;const next=Math.max(0,Math.min(model.slides.length-1,Math.round(rail.scrollLeft/rail.clientWidth)));pos.textContent=(next+1)+' / '+model.slides.length;if(interactive&&next!==activeSlide&&!Q('.mp-editor',slides)){activeSlide=next;paintTools()}};rail.onkeydown=e=>{if(['ArrowLeft','ArrowRight'].includes(e.key)){e.preventDefault();go(Math.round(rail.scrollLeft/Math.max(1,rail.clientWidth))+(e.key==='ArrowRight'?1:-1))}};return {wrap,go}};
  if(step===2){detailPreview.append(makePreview('mp-final-preview',false).wrap);if(reel){detailPreview.append(btn('Change cover',()=>{save();setStep(1);const cover=A('button',slides).find(x=>x.textContent==='▣ Cover');cover?.click()},'mp-tool'));reelPeople.replaceChildren(node('h3','','Tag people'),node('p','mp-muted','Up to five account tags. Account privacy and approval policies apply.'));composerTagField(reelPeople,model.slides[0],currentAccount)}return}
  const {wrap,go}=makePreview('mp-main-preview',true),thumbs=node('div','mp-selection-grid'),actionArea=node('div','mp-active-tools'),editorHost=node('div','mp-editor-host');slides.append(wrap);
  function paintTools(){thumbs.replaceChildren();actionArea.replaceChildren();model.slides.forEach((s,i)=>{const thumb=btn('',()=>{if(Q('.mp-editor',slides))return toast('Finish editing first');activeSlide=i;go(i);paintTools()},'mp-selection-thumb mp-slide-edit');thumb.setAttribute('aria-label','Select slide '+(i+1));thumb.setAttribute('aria-pressed',String(i===activeSlide));const im=node('img');im.src=s.preview;im.alt='';thumb.append(im,node('span','mp-selection-number',String(i+1)));const slot=node('div','mp-thumb-slot');slot.dataset.slide=String(i);const remove=btn('×',()=>{if(busy||picking||Q('.mp-editor',slides))return;cancelUpload(s,account);URL.revokeObjectURL(s.preview);model.slides.splice(i,1);if(activeSlide>i)activeSlide--;changed()},'mp-thumb-remove');remove.setAttribute('aria-label','Remove slide '+(i+1));slot.append(thumb,remove);thumbs.append(slot);let drag=null;const reorder=to=>{if(Q('.mp-editor',slides)||to<0||to>=model.slides.length||to===i)return;model.slides.splice(to,0,model.slides.splice(i,1)[0]);activeSlide=to;changed()};thumb.onpointerdown=e=>{if(busy||picking||e.button!==0||Q('.mp-editor',slides))return;drag={id:e.pointerId,x:e.clientX,y:e.clientY,to:i,moved:false};thumb.setPointerCapture(e.pointerId)};thumb.onpointermove=e=>{if(!drag||e.pointerId!==drag.id)return;if(Math.hypot(e.clientX-drag.x,e.clientY-drag.y)<12&&!drag.moved)return;drag.moved=true;slot.classList.add('mp-thumb-dragging');const target=d.elementFromPoint(e.clientX,e.clientY)?.closest('.mp-thumb-slot');A('.mp-thumb-target',thumbs).forEach(x=>x.classList.remove('mp-thumb-target'));if(target&&thumbs.contains(target)){drag.to=Number(target.dataset.slide);target.classList.add('mp-thumb-target')}};thumb.onpointerup=e=>{if(!drag)return;const old=drag;drag=null;slot.classList.remove('mp-thumb-dragging');A('.mp-thumb-target',thumbs).forEach(x=>x.classList.remove('mp-thumb-target'));if(old.moved){thumb.onclick=null;reorder(old.to);if(old.to===i)paintTools()}};thumb.onpointercancel=thumb.onlostpointercapture=()=>{drag=null;slot.classList.remove('mp-thumb-dragging');A('.mp-thumb-target',thumbs).forEach(x=>x.classList.remove('mp-thumb-target'))};thumb.onkeydown=e=>{if(e.altKey&&['ArrowLeft','ArrowRight'].includes(e.key)){e.preventDefault();reorder(i+(e.key==='ArrowRight'?1:-1))}}});
   if(model.slides.length<maxSlides)thumbs.append(btn('＋',()=>{if(!Q('.mp-editor',slides))picker.click()},'mp-add-thumb'));
   const s=model.slides[activeSlide];if(!s)return;const edit=()=>{if(Q('.mp-editor',slides))return;s.video?videoEditor(s,editorHost,changed):mediaEditor(s,editorHost,changed);editorHost.scrollIntoView({block:'nearest'})};
   if(step===1)actionArea.append(btn(s.video?'▣ Cover':'◈ Edit',edit,'mp-tool'),btn('Audio',()=>{save();setStep(2);Q('.mp-music-field',detailsSection)?.scrollIntoView({block:'center'})},'mp-tool'),btn('Caption',()=>{save();setStep(2);captionField.focus()},'mp-tool'));

   if(reel&&s.video&&c.reel_captions)actionArea.append(btn('Timed captions',()=>{if(Q('.mp-editor',root))return;reelCaptionEditor(s,editorHost,c,account,currentAccount,save,changed);editorHost.scrollIntoView({block:'nearest'})},'mp-tool'));if(step===1){const alt=field(actionArea,'Alt text','text',s.alt||'');alt.placeholder='Describe this media';alt.maxLength=300;alt.oninput=()=>s.alt=alt.value;const note=field(actionArea,'Media caption','textarea',s.media_caption||'');note.maxLength=500;note.rows=2;note.oninput=()=>s.media_caption=note.value;composerTagField(actionArea,s,currentAccount);if(!s.video)actionArea.append(btn('Place photo tags',()=>{if(Q('.mp-editor',slides))return;if(!(s.tags||[]).length)return toast('Enter account usernames first');positionTags(s,editorHost,changed)},'mp-tool'));if(!reel&&model.slides.length>1){const moves=node('div','mp-actions');moves.append(btn('Move earlier',()=>moveSlide(-1)),btn('Move later',()=>moveSlide(1)));moves.children[0].disabled=activeSlide===0;moves.children[1].disabled=activeSlide===model.slides.length-1;actionArea.append(moves)}function moveSlide(by){if(busy||picking||Q('.mp-editor',slides))return;const to=activeSlide+by;if(to<0||to>=model.slides.length)return;model.slides.splice(to,0,model.slides.splice(activeSlide,1)[0]);activeSlide=to;changed()}}
  }
  slides.append(actionArea,editorHost,node('div','mp-selection-title',step===0?'Selected media':'Carousel order'),thumbs);paintTools()
 }
 async function pick(input){if(busy||picking||Q('.mp-editor',root))return;picking=true;send.disabled=gallery.disabled=cam.disabled=true;state.textContent='';state.classList.remove('mp-import-error');state.setAttribute('role','status');const controller=new AbortController();importController=controller;const deadline=setTimeout(()=>controller.abort(),120000);const alive=()=>!discarded&&currentAccount()&&m.isConnected&&!controller.signal.aborted;const status=message=>{if(alive())state.textContent=message};try{for(const f of [...input.files].slice(0,maxSlides-model.slides.length)){try{const video=reel?reelVideoFile(f):standardVideoFile(f);if(reel&&!video)throw Error('Choose a video from your gallery');if(reel&&model.reelEdit?.dirty)throw Error('Render or discard your advanced timeline first');if(!c.images)throw Error('Media processing is unavailable on this server');if(video&&f.size>(c.video_bytes||c.max_bytes))throw Error('Video exceeds server upload limit. Trim or compress it first.');let blob,p;if(reel){const result=await importReelVideo(f,c,account,alive,controller.signal,status);blob=result.blob;p=result.poster}else{blob=video?f:await image(f);p=video?await poster(f):null}if(!video&&blob.size>c.image_bytes)throw Error('Photo exceeds server upload limit');if(!alive())return;delete model.details.audio_source;delete model.details.audio_start_ms;model.slides.push({blob,original:blob,video,poster:p,preview:URL.createObjectURL(p||blob),alt:'',token:null});changed();state.textContent=''}catch(e){if(discarded||!currentAccount()||!m.isConnected)return;console.warn('Media selection',e);state.classList.add('mp-import-error');state.setAttribute('role','alert');state.textContent=controller.signal.aborted?'Video preparation timed out. Try a shorter video.':(e?.message||'Could not add this media. Please try again.')}}}finally{clearTimeout(deadline);if(importController===controller)importController=null;picking=false;input.value='';if(m.isConnected){send.disabled=false;gallery.disabled=cam.disabled=model.slides.length>=maxSlides}}}
 picker.onchange=()=>pick(picker);camera.onchange=()=>pick(camera);setStep(0);if(reel&&valid(model.details.remix_source))save();if(initial){initial.deliver=()=>{if(!m.isConnected||!currentAccount()||!initial.files?.length)return;const files=initial.files;initial.files=null;pick({files,value:''})};initial.deliver();m.addEventListener('mp-close',()=>{initial.el.remove();initial.files=null;initial.deliver=null},{once:true})}else if(autoPick&&!model.slides.length&&navigator.userActivation?.isActive){try{picker.showPicker?picker.showPicker():picker.click()}catch(e){console.debug('Native picker needs a direct tap',e)}}
 detailsSection.append(btn('Discard draft',()=>{if(busy||picking)return;const old=Q('.mp-discard',root);if(old)return;const confirm=node('div','mp-discard');confirm.append(node('p','','Discard this post and its media?'),btn('Keep editing',()=>confirm.remove()),btn('Discard',()=>{discarded=true;clearTimeout(saveTimer);model.slides.forEach(s=>cancelUpload(s,account));disposeDraft(model);draft=null;store('mpdraft:'+account,null);clearDraft(account).catch(error);close()}));root.append(confirm)}));
 m.addEventListener('mp-close',()=>{importController?.abort();save();if(busy){cancel=true;model.slides.forEach(s=>s.xhr?.abort())}});m.onkeydown=e=>{if((e.ctrlKey||e.metaKey)&&e.key==='Enter'){e.preventDefault();advance()}};
 async function publish(){if(model.slides.some(s=>(s.tags||[]).length>5||(s.tags||[]).some(n=>!/^[a-z0-9_.]{3,20}$/.test(n))))return toast('Enter up to five valid account tags per media');if(model.slides.some(s=>s.edit?.captionDirty))return toast('Apply or discard caption changes first');if(model.reelEdit?.dirty)return toast('Render your updated timeline first');if(reel){const issue=reelCatalogueDraftIssue(model,read());if(issue)return toast(issue)}if(reel&&(model.slides.length!==1||!model.slides[0].video||opts.some(x=>x.value.trim())))return toast('Reels require one video without a poll');
  if(busy||picking||publishCurrent(publishJob))return;if(Q('.mp-editor',root))return toast('Apply or cancel the media edit first');if(reel){const issue=reelDetailsPrivacy(read().audience,me?.priv);if(issue)return toast(issue)}save();
  const poll=model.poll.map(o=>o.trim()).filter(Boolean);if(!model.details.caption.trim()&&!model.slides.length&&!poll.length)return toast('Add text, media or a poll');if(poll.length===1)return toast('Add two poll options');
  if(model.details.remix_source&&model.schedule)return toast('Response remixes must be published now');const publishAt=model.schedule?Math.floor(new Date(model.schedule).getTime()/1000):0;if(!Number.isFinite(publishAt)||publishAt<0)return toast('Choose a valid publishing date');
  busy=true;model.publishing=true;send.disabled=true;model.intent={publishAt,committing:false,reel};
  const controls=A('input,textarea,select,button',root);controls.forEach(b=>b.disabled=true);
  try{if(model.details.remix_source&&(!remixCheck||!await remixCheck())){model.intent=null;if(currentAccount()&&m.isConnected)toast('Verify or remove the original Reel before sharing');return}await persistDraft(account,model);if(cancel||!currentAccount()||!m.isConnected){model.intent=null;if(currentAccount())await persistDraft(account,model);return}
   const job=newPublishJob(model,account,g);publishJob=job;discarded=true;clearTimeout(saveTimer);busy=false;close();if(location.hash!==(reel?'#/me':'#/home'))location.hash=reel?'#/me':'#/home';paintPublishing();toast(reel?'Reel queued for publishing':'Post queued for publishing');runPublishing(job);
  }catch(e){model.intent=null;state.textContent='Could not save the publishing draft. Keep this page open and retry.';error(e)}
  finally{busy=false;model.publishing=false;controls.forEach(b=>b.disabled=false)}
 }

}
function chatToken(body){const r=/^\[\[reel:([A-Za-z0-9]{11})\]\]$/.exec(body||'');if(r)return '<a class="mp-chat-reel mp-chat-post" href="#/reels/'+r[1]+'">▶ Shared reel · View reel</a>';const m=/^\[\[post:([A-Za-z0-9]{11})\]\]$/.exec(body||'');return m?'<a class="mp-chat-post" data-mp-pk="'+m[1]+'" href="#/p/'+m[1]+'">▣ Shared post · View post</a>':null}
function hydrateChat(root){if(!root||!cfg?.enabled)return;const now=Date.now(),account=me?.id,g=accountGeneration,cards=A('.mp-chat-post',root).filter(x=>x.dataset.mpPk&&!x.dataset.busy&&now-Number(x.dataset.checked||0)>30000).slice(0,30);if(!cards.length)return;cards.forEach(x=>x.dataset.busy='1');get('p_preview',{keys:[...new Set(cards.map(x=>x.dataset.mpPk))].join(',')}).then(r=>{if(account!==me?.id||g!==accountGeneration)return;const found=new Map(r.items.map(x=>[x.pk,x]));cards.forEach(x=>{if(!x.isConnected)return;const p=found.get(x.dataset.mpPk);x.replaceChildren();x.dataset.checked=String(now);if(!p){x.append(node('span','mp-chat-unavailable',"This post isn't available"));return}const header=node('span','mp-chat-post-head'),face=node('span','mp-chat-post-avatar');face.innerHTML=av(p);header.append(face,node('strong','',p.username));x.append(header);if(!Number(p.sensitive)&&p.thumb_pos!==null&&p.thumb_pos!==undefined){const box=node('span','mp-chat-post-media'),im=node('img');im.src=media(p,{pos:p.thumb_pos},'thumb');im.alt='Shared post';im.loading='lazy';im.decoding='async';im.onerror=()=>{box.replaceChildren(node('span','mp-chat-unavailable','Preview unavailable'))};box.append(im);if(Number(p.media_count)>1){const mark=node('span','mp-chat-post-mark');mark.innerHTML=ic('<rect x="3" y="3" width="14" height="14" rx="3"/><path d="M7 21h11a3 3 0 0 0 3-3V7"/>');box.append(mark)}x.append(box)}const cap=node('span','mp-chat-post-caption');cap.append(node('strong','',p.username),d.createTextNode(' '+(Number(p.sensitive)?'Sensitive post':p.caption||'View post')));x.append(cap)})}).catch(e=>{console.debug('Post preview',e);cards.forEach(x=>{if(x.isConnected){x.textContent='Shared post · View post';delete x.dataset.checked}})}).finally(()=>cards.forEach(x=>delete x.dataset.busy))}
function groupNotifs(rows){const grouped=[],map=new Map();for(const n of rows){if(n.type==='plike'&&valid(n.data)){const k=n.type+':'+n.data+':'+Boolean(n.r);if(map.has(k)){const old=map.get(k);old.mpLoaded++;old.mpOthers=Math.max(old.mpOthers,old.mpLoaded-1,Number(n.mpOthers)||0);continue}const copy={...n,mpOthers:Math.max(0,Number(n.mpOthers)||0),mpLoaded:1};map.set(k,copy);grouped.push(copy)}else grouped.push(n)}return grouped}
function notif(n){const reel=n.post_reel===true;if(['prview100','prview1000'].includes(n.type)){if(!reel||!valid(n.data))return null;const post='#/reels/'+n.data,amount=n.type==='prview100'?'100':'1,000';return '<div class="nrow mp-post-notif'+(n.new||!n.r?' unr':'')+'"><span class="mp-notif-placeholder" aria-hidden="true">🎉</span><div class="nt"><a class="mp-notif-body" href="'+post+'"><b>Your Reel reached '+amount+' views!</b> <span class="mp-notif-time">'+E(ago2(n.t))+'</span></a></div><a class="mp-notif-open" href="'+post+'" aria-label="Open Reel">'+(n.post_thumb_pos!==null&&n.post_thumb_pos!==undefined&&Number(n.post_thumb_pos)===0?'<img class="mp-notif-thumb" loading="lazy" alt="Reel preview" src="api.php?a=p_media&amp;pk='+E(n.data)+'&amp;pos=0&amp;v=thumb'+(typeof me!=='undefined'&&me?.id?'&amp;account='+encodeURIComponent(String(me.id)):'')+'">':'<span aria-hidden="true">›</span>')+'</a></div>'}const types={plike:reel?'liked your Reel':'liked your post',pcomment:reel?'commented on your Reel':'commented on your post',preply:reel?'replied to a Reel comment':'replied on your post',pmention:reel?'mentioned you in a Reel':'mentioned you in a post',pcmention:'mentioned you in a comment',pquote:reel?'created a response Reel':'quoted your post',pcollab:'invited you to collaborate'};if(!types[n.type]||!valid(n.data))return null;const comment=typeof n.comment_id==='string'&&/^[1-9]\d{0,18}$/.test(n.comment_id)?'/'+n.comment_id:'';const thumb=(reel||!['pcomment','preply','pcmention'].includes(n.type))&&Number.isInteger(Number(n.post_thumb_pos))&&n.post_thumb_pos!==null&&n.post_thumb_pos!==undefined&&Number(n.post_thumb_pos)>=0&&Number(n.post_thumb_pos)<=9?'<img class="mp-notif-thumb" loading="lazy" alt="Post preview" src="api.php?a=p_media&amp;pk='+E(n.data)+'&amp;pos='+Number(n.post_thumb_pos)+'&amp;v=thumb'+(typeof me!=='undefined'&&me?.id?'&amp;account='+encodeURIComponent(String(me.id)):'')+'">':'<span class="mp-notif-placeholder" aria-hidden="true">'+ic(feedGlyphs.comment)+'</span>';const profile='#/u/'+encodeURIComponent(n.username||''),post=(reel?'#/reels/':'#/p/')+n.data+comment;return '<div class="nrow mp-post-notif'+(n.new||!n.r?' unr':'')+'"><a class="mp-notif-profile" href="'+profile+'" aria-label="View profile">'+av({name:n.name,username:n.username,avatar:n.avatar})+'</a><div class="nt"><a class="mp-notif-name" href="'+profile+'"><b>'+E(n.username||n.name||'Someone')+'</b></a> <a class="mp-notif-body" href="'+post+'">'+(n.mpOthers?'and '+Number(n.mpOthers)+' others ':'')+types[n.type]+' <span class="mp-notif-time">'+E(ago2(n.t))+'</span></a></div><a class="mp-notif-open" href="'+post+'" aria-label="'+(reel?'Open Reel':'Open post')+'">'+thumb+'</a></div>'}
async function restoreCommentReturn(){if(location.hash==='#/reels'||location.hash.startsWith('#/reels/'))return;const state=history.state,back=state?.mpCommentReturn;if(!back||back.account!==me?.id||back.route!==location.hash||!valid(back.pk))return;const clean={...state};delete clean.mpCommentReturn;history.replaceState(clean,'',location.href);const stamp=epoch;try{const p=await get('p_get',{pk:back.pk});if(stamp!==epoch||back.account!==me?.id||location.hash!==back.route||dialog)return;const cardEl=A('.mp-feed-card').find(x=>x.dataset.pk===p.pk)||node('article');comments(p,cardEl,back.parent!=='0'?back.parent:null)}catch(e){console.debug(e)}}
window.MVPosts={leave,home:homeHook,profile,settings:profileSettings,route,nav,search,restoreCommentReturn,chatToken,hydrateChat,notif,groupNotifs,storyCard,detachHome(){if(home?.isConnected){const list=Q('#list'),edge=list.getBoundingClientRect().top,slot=A('.mp-slot',home).find(x=>!x.hidden&&x.getBoundingClientRect().bottom>edge);home._mpOwner=me?.id;home._mpEpoch=epoch;home._mpTrayAnchor=slot?{slot,offset:slot.getBoundingClientRect().top-edge}:null;home.remove();return home}return null},start(){config().then(c=>{if(c?.enabled){nav();recoverPublishing().catch(console.warn);syncQueue();scheduleVoiceSync();const v=location.hash.split('/')[1];if(['p','tag','explore','reels','create','audio'].includes(v)&&lm!=='posts'){window.dispatchEvent(new Event('hashchange'));return}if(lm==='home')homeHook();if(['me','u'].includes(v)&&curProf&&!Q('.mp-profile'))profile(curProf);if(v==='search'&&!Q('.mp-search-discovery'))search()}})},logout({preservePending=false}={}){reelStudioIntent=null;reelStudioOrigin=null;reelCommentPositions.clear();const id=me?.id;stopReelWatchChannel(preservePending);if(id&&!preservePending)try{sessionStorage.removeItem('mpreelwatch:'+id)}catch(e){console.debug(e)}accountGeneration++;stopVoiceSync();stopPublishing();leave();recordedViews.clear();viewerGridIntent=null;viewerOrigin=null;viewerKeys=[];viewerSource=null;homeMode='p_feed';resetWellbeing();cfg=null;who=null;disposeDraft(draft);draft=null;homeAnchor=null;homeOwner=null;homeAnchors.clear();// Expiration stops every in-flight generation, but keeps existing account-local checkpoints for reauthentication. Explicit logout and account mismatch purge them.
if(id&&!preservePending){try{localStorage.removeItem('mpvoice-event:'+id);localStorage.removeItem('mpaction-event:'+id);localStorage.removeItem('mpsearch:'+id)}catch{}store('mpdraft:'+id,null);clearDraft(id).catch(e=>console.warn(e));clearVoiceDraft(id).catch(e=>console.warn(e));saveQueue(id,[])}}};
if(typeof me!=='undefined'&&me&&Q('#nav'))window.MVPosts.start();
})();
