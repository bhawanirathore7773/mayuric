/* Stateful camera capture; dependencies injected by the account-bound Posts composer. */
(()=>{
'use strict';
function studioRecorderMime(recorder){
 if(typeof recorder?.isTypeSupported!=='function')return null;
 return ['video/mp4;codecs=avc1.42E01E,mp4a.40.2','video/mp4','video/webm;codecs=vp8,opus','video/webm;codecs=vp9,opus','video/webm'].find(t=>{try{return recorder.isTypeSupported(t)}catch{return false}})||null;
}
function studioCaptureBudget(config,edit){
 const total=(edit?.clips||[]).reduce((n,x)=>n+Math.max(0,(Number(x.end)-Number(x.start)||0)/(Number(x.speed)||1)),0),used=(edit?.clips||[]).reduce((n,x)=>n+(x.blob?.size||0),(edit?.music?.size||0)+(edit?.voice?.size||0));
 const cap=Math.max(0,Math.min(Number(config.video_bytes)||0,config.reel_editor?Number(config.max_bytes)||0:Infinity));
 return {seconds:Math.max(0,Math.min(60,Number(config.video_seconds)||60)-total),bytes:Math.max(0,cap-used),slots:Math.max(0,5-(edit?.clips?.length||0))};
}
function createCapture({d,node,btn,select}){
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

return studioCapture;
}
window.MVReelStudio=Object.freeze({createCapture,studioRecorderMime,studioCaptureBudget});
})();
