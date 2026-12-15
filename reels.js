/* Mayuric Reel player geometry and input policy; no account or mutable Posts state. */
(()=>{
'use strict';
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
function createReelVideoPool(make,limit=4){
 const all=[],free=[],owners=new Map();
 return Object.freeze({
  acquire(owner){if(owners.has(owner))return owners.get(owner);let v=free.pop();if(!v){if(all.length>=limit)return null;v=make();all.push(v)}owners.set(owner,v);return v},
  release(owner){const v=owners.get(owner);if(!v)return false;owners.delete(owner);free.push(v);return true},
  get size(){return all.length},get count(){return owners.size}
 });
}
window.MVReelPlayer=Object.freeze({createReelGesture,createReelVideoPool,reelVirtualWindow,reelObservedSlot,reelFailureDecision,reelProgressPaintDue,reelSnapSlot,reelVisibleSlot,reelShortcut});
})();
