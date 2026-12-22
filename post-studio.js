// Loaded only for New post. All coordinates are normalized to the actual output frame.
(()=>{
'use strict';
// Ship these styles with the markup that needs them.
{
 const styles=document.createElement('style');
 styles.id='mayuric-post-studio-styles';
 styles.textContent=`
/* Post studio. Keep the framing surface independent of both scrolling rails. */
.mp-composer-dialog.ps{--tray:min(calc(var(--vh,100dvh) * .42),310px);--ink:#f6f7fc;--tint:#a9baff;--panel:#1c1e25;color:var(--ink);background:#0b0c10;color-scheme:dark}
.mp-composer-dialog.ps [hidden],.ps .mp-step-label{display:none!important}
.mp-composer-dialog.ps>.mp-head{
  grid-template-columns:minmax(52px,1fr) auto minmax(72px,1fr);
  padding:calc(6px + env(safe-area-inset-top)) 14px 8px;
  background:#0b0c10; border-bottom:1px solid #ffffff10;
}
.ps>.mp-head h2{font-size:17px;font-weight:680;white-space:nowrap}
.mp-composer-dialog.ps>.mp-head .ps-back{
  grid-column:1;justify-self:start;border:0;background:#1a1d28;color:#f6f7fc;
  width:40px;min-width:40px;height:40px;min-height:40px;border-radius:14px;font-size:24px
}
.mp-composer-dialog.ps>.mp-head .ps-next{
  grid-column:3;justify-self:end;width:auto;min-height:40px;padding:0 14px;
  white-space:nowrap;font-size:14px;border-radius:13px;border:0;background:#242844;color:#c4ccff;font-weight:700
}
.ps>.mp-head .ps-next:disabled{opacity:.5}
.ps .mp-composer-media{padding:0;gap:0;min-height:0;flex:1 0 auto}
.ps .mp-composer-media .mp-slides{gap:0;min-height:0;flex:auto}
.ps .mp-composer-tools{padding:12px 16px}
.ps .mp-composer-media:has(.ps-stage) .mp-composer-tools{display:none}
.ps[data-view="1"] .mp-composer,.ps.ps-sheet-open .mp-composer{overflow:hidden}
.ps[data-view="1"] .mp-composer-media,.ps.ps-sheet-open .mp-composer-media{flex:1 1 0}
.ps[data-view="1"] .mp-slides,.ps.ps-sheet-open .mp-slides{flex:1 1 0}
.ps:not([data-view="2"]) .mp-composer-footer{background:#0b0c10;min-height:0;border:none;padding:0;flex:none}
.ps:not([data-view="2"]) .mp-composer-footer :is(small,p:empty){display:none}
.ps .mp-composer-footer .mp-import-error{padding:10px}
.ps .ps-stage{position:relative;margin:0 8px;display:grid;place-items:center;grid-template-columns:minmax(0,1fr);grid-template-rows:minmax(0,1fr);min-height:0;flex:1 1 0;background:#030407;overflow:hidden;isolation:isolate}
.ps[data-view="0"]:not(.ps-sheet-open) .ps-stage{flex:none;height:min(calc(var(--vh,100dvh) * .47),560px)}
.ps .ps-stage .mp-compose-frame{flex:none;width:100%;height:100%;position:relative;max-width:100%;max-height:100%;border-radius:0;overflow:hidden;touch-action:none;user-select:none;-webkit-touch-callout:none}
.ps .ps-frame :is(canvas,img,.ps-grid){position:absolute;inset:0;width:100%;height:100%;touch-action:none;object-fit:contain}
.ps .ps-frame .ps-under{opacity:0;pointer-events:none}
.ps .ps-grid{pointer-events:none;background-image:linear-gradient(to right,transparent calc(100% - 1px),#fff8 0),linear-gradient(to bottom,transparent calc(100% - 1px),#fff8 0);background-size:calc(100% / 3) calc(100% / 3);outline:1px solid #fff8;outline-offset:-1px}
.ps-grid:after{content:"";position:absolute;inset:0 50%;border-left:1px solid #60d8ff}
.ps button:is(.ps-tool,.ps-choice,.ps-thumb,.ps-move),.ps .ps-pickrow button{border:0;padding:0;background:transparent;color:inherit;min-width:0;min-height:40px;cursor:pointer;font:inherit}
.ps .ps-stage>.ps-tool,.ps .ps-trash,.ps .ps-index{position:absolute;bottom:12px;left:12px;display:flex;align-items:center;gap:6px;background:#13161ecc;backdrop-filter:blur(10px);padding:0 12px;border-radius:30px;font-size:13px;min-height:42px}
.ps .ps-stage>.ps-fit{left:auto;right:12px}.ps .ps-fit .ps-tool-label:empty{display:none}
.ps .ps-stage .ps-index{left:auto;right:12px;bottom:auto;top:12px;min-height:28px;pointer-events:none;font-variant-numeric:tabular-nums}
.ps .ps-trash{left:50%;transform:translateX(-50%);pointer-events:none;white-space:nowrap;padding:10px 20px}
.ps .ps-trash.hot{background:#bd354b}
.ps .ps-pickrow{display:flex;gap:12px;align-items:center;min-height:56px;padding:0 14px}
.ps .ps-pickrow>span:first-child{margin-right:auto;color:#b6bad0;font-weight:600;font-size:13px}

.ps .ps-pickrow>button{font-size:13px;background:#21232d;border-radius:24px;padding:0 12px}
.ps-library{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:4px;padding:0 8px max(16px,env(safe-area-inset-bottom))}

.ps .ps-slot{position:relative;aspect-ratio:1}
.ps .ps-slot .ps-thumb{position:absolute;inset:0;width:100%;height:100%;overflow:hidden;border-radius:0;display:block}
.ps .ps-thumb img{width:100%;height:100%;object-fit:cover}
.ps .ps-thumb span,.ps .ps-remove{position:absolute;top:5px;left:5px;display:grid;place-items:center;width:24px;height:24px;min-height:0;min-width:0;padding:0;border:1px solid #fffa;border-radius:50%;background:#1119;color:white;font-size:12px}
.ps .ps-remove{left:auto;right:5px;font-size:18px}
.ps .ps-thumb[aria-pressed=true]{outline:3px solid #91adff;outline-offset:-3px}
.ps .ps-thumb[aria-pressed=true] span{background:#3e50f0}
.ps .ps-strip,.ps .ps-tools,.ps .ps-line,.ps .ps-adjust{display:flex;align-items:center;justify-content:safe center;gap:8px;padding:10px 12px;overflow:auto;scrollbar-width:none;flex:none;overscroll-behavior:contain}
.ps .ps-strip .ps-slot,.ps .ps-strip button.ps-choice{width:52px;height:52px;flex:none}
.ps .ps-strip .ps-slot .ps-thumb{border-radius:9px}
.ps .ps-strip .ps-thumb span{font-size:10px;width:16px;height:16px}
.ps .ps-strip .ps-move{flex:0 0 40px;font-size:21px}
.ps .ps-tools{
  display:grid;grid-auto-flow:column;grid-auto-columns:minmax(45px,1fr);
  padding:8px 8px calc(10px + env(safe-area-inset-bottom));
  border-top:1px solid #ffffff14;justify-content:normal;gap:1px;overflow-x:auto
}
.ps .ps-tools .ps-tool{display:grid;grid-template-rows:36px auto;place-items:center;gap:4px;font-size:11px;white-space:nowrap;min-height:52px}
.ps .ps-tool svg{width:24px;height:24px}
.ps .ps-tools svg{box-sizing:content-box;border-radius:12px;width:20px;height:20px;padding:8px;background:#202332}
.ps .ps-tool:active svg{transform:scale(.93);background:#31364b}
.ps-sheet-open:not(.ps-full) .ps-stage~*{display:none}
.ps-sheet-open:not(.ps-full) .mp-composer{margin-bottom:var(--tray)}
.ps .ps-layer{position:absolute;inset:0;display:flex;align-items:flex-end;z-index:1000;background:#0002}.ps .ps-layer.closing{background:transparent}
.ps .ps-sheet{
  display:flex;flex-direction:column;align-items:stretch;width:100%;height:var(--tray);
  background:var(--panel);border-radius:22px 22px 0 0;
  box-sizing:border-box;padding-bottom:env(safe-area-inset-bottom);overflow:hidden;
  box-shadow:0 -12px 32px #0003;
  animation:ps-in .24s cubic-bezier(.18,.75,.3,1);transition:transform .22s cubic-bezier(.24,.7,.35,1)
}
.ps .ps-sheet.dragging{animation:none;transition:none}
.ps.mp-sheet-short{--tray:min(calc(var(--vh,100dvh) * .60),255px)}
@media(prefers-reduced-motion:reduce){.ps .ps-sheet{animation:none;transition:none}}

.ps .full .ps-sheet{height:100%;padding-top:env(safe-area-inset-top);border-radius:0;box-sizing:border-box;background:#101116}
@keyframes ps-in{from{transform:translateY(100%)}}
.ps button.ps-handle{border:0;padding:0;background:none;border-radius:0;display:grid;place-items:center;flex:0 0 32px;width:100%;min-height:32px;touch-action:none;cursor:grab}
.ps .ps-handle:before{content:"";width:44px;height:4px;border-radius:5px;background:#646672}
.ps .ps-body{padding:4px 14px 16px;min-height:0;flex:auto;overflow-y:auto;overscroll-behavior:contain}
.ps .ps-bar{display:grid;grid-template-columns:1fr auto 1fr;align-items:center;text-align:center;flex:none;padding:0 16px;border-bottom:1px solid #ffffff18;margin-bottom:5px;font-size:14px}
.ps .ps-bar button{min-height:42px;text-align:left;color:#bec1d3;font-size:13px}
.ps .ps-bar button:last-child{text-align:right;color:var(--tint);font-weight:700}
.ps .ps-line,.ps .ps-adjust{padding:8px 0}
.ps .ps-body .ps-choice{background:#292c36;border-radius:14px;padding:9px 12px;flex:none;font-size:14px}
.ps .ps-body [aria-pressed=true]{color:#dfe6ff;box-shadow:inset 0 0 0 1.5px var(--tint);background:#30374f}
.ps .ps-ratios .ps-choice{display:grid;justify-items:center;align-items:center;grid-template-rows:54px auto;flex:1 0 80px}
.ps .ps-shape{width:28px;border-radius:4px;box-shadow:0 0 0 2px currentColor}
.ps .ps-filters .ps-choice{padding:6px;background:none;font-size:13px}
.ps .ps-filters canvas{margin-top:6px;display:block;border-radius:9px;width:64px;height:64px}
.ps .ps-level{display:flex;align-items:center;gap:12px;font-size:14px;padding:10px 4px}
.ps .ps-level input{min-width:0;padding:0;flex:1;accent-color:#b4c6ff}
.ps .ps-stickers .ps-choice{font-size:25px}
.ps .ps-input{box-sizing:border-box;width:100%;font-size:16px;background:#252731;color:white;padding:12px;border-radius:12px;border:none}
.ps .ps-tracks .ps-choice{display:block;text-align:left;width:100%;margin:5px 0;min-height:48px}
.ps .ps-tag-area{position:relative;margin:0 auto 8px;width:fit-content;max-width:100%;overflow:hidden}
.ps .ps-tag-area img{display:block;max-width:100%;max-height:42dvh;border-radius:10px}
.ps .ps-pin{position:absolute;transform:translate(-50%,-50%);border-radius:10px;background:#111a;color:white;padding:6px 9px;font-size:13px;border:none}
.ps .ps-strip .ps-choice{padding:4px;overflow:hidden}
.ps .ps-strip img{display:block;width:100%;height:100%;object-fit:cover;border-radius:9px}
.ps .ps-cover:has(.mp-editor){position:absolute;inset:70px 0 0;background:var(--panel);overflow:auto;z-index:2}
.ps .mp-composer-details{padding:8px 16px 24px}
.ps .mp-composer-details .mp-final-preview{width:min(100%,365px);margin:auto;background:transparent}
.ps .mp-final-preview .mp-compose-frame{height:min(32dvh,350px)}
.ps .mp-final-preview .mp-compose-frame img{object-fit:contain}
.ps .mp-composer-details textarea{border:0;min-height:76px;background:transparent;color:inherit;font-size:16px;padding:8px 0}
.ps .mp-details-quick{flex-wrap:nowrap;overflow:auto;scrollbar-width:none}
.ps .mp-details-quick button{font-size:13px;background:#242630;padding:8px 12px;border-radius:12px;border:none;flex:none}
.ps .ps-rows .ps-tool{width:100%;display:flex;gap:14px;align-items:center;text-align:left;min-height:54px;border-radius:0;border-bottom:1px solid #ffffff14}
.ps .ps-rows .ps-tool:after{content:"›";margin-left:auto;font-size:22px;color:#a5abbd}
.ps[data-view="2"] .mp-composer-footer{background:#0b0c10;position:sticky;bottom:0;z-index:3;padding:8px 14px calc(8px + env(safe-area-inset-bottom));border:0}
.ps[data-view="2"] .mp-composer-footer small,.ps[data-view="2"] .mp-composer-footer p:empty{display:none}
.ps[data-view="2"] .mp-composer-footer button{display:block;width:100%;border-radius:14px;min-height:48px;color:#fff;background:#465af1;font-weight:700}


.ps .mp-final-preview .mp-compose-frame img{position:absolute;inset:0;width:100%;height:100%}

.ps .mp-composer-footer small.ps-save-failed{display:block!important;line-height:1.4;color:#ffaba6;padding:6px 14px}
.ps .ps-adjust:has(.ps-level) .ps-level{width:100%}
.ps .ps-move:disabled{opacity:.3}
.ps .mp-empty-picker{
  background:#141621;min-height:clamp(130px,27dvh,280px);
  width:calc(100% - 28px);margin:18px 14px 6px;border:1px solid #292d42;border-radius:20px;
  color:#dce0f9;font-size:16px;padding:0 12px
}
.ps .mp-pick-hint{font-size:13px;margin:8px 16px}
.ps[data-view="0"] .mp-composer-footer{margin-top:auto}
.ps .ps-rows .ps-tool-label{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
`;
 document.head.append(styles)
}

const clamp=(n,a,b)=>Math.max(a,Math.min(b,n));
const copy=o=>JSON.parse(JSON.stringify(o));
const dimensions={'Portrait':.8,'Landscape':16/9,'Square':1};
const presets={
 Normal:[1,1,1,0],Fade:[1.06,.8,.86,0],'Fade warm':[1.06,.83,.93,17],'Fade cool':[1.04,.84,.85,-18],
 Amber:[1.04,1.09,1.15,24],Glacier:[1.02,1.08,.88,-22],Vivid:[1.04,1.14,1.4,0],Noir:[1,1.21,0,0],Silver:[1.08,.9,0,0]
};
const initial=()=>({ratio:'',zoom:1,x:0,y:0,rotate:0,flip:false,fit:false,look:'Normal',intensity:100,light:0,contrast:0,saturation:0,warmth:0,lux:0,layers:[]});
function geometry(im,o){
 const w=o.rotate%2?im.height:im.width,h=o.rotate%2?im.width:im.height;
 const ratio=dimensions[o.ratio]||w/h;
 const k=(o.fit?Math.min:Math.max)(1/w,1/(ratio*h))*o.zoom;
 const width=w*k,height=h*k*ratio;
 const x=Math.abs(width-1)/2,y=Math.abs(height-1)/2;
 o.x=clamp(o.x,-x,x);o.y=clamp(o.y,-y,y);
 return {ratio,width,height,k}
}
// A single cached grade per source keeps pinch and pan out of the pixel loop.
// The same colour math runs on WebKit and Chromium, including browsers without canvas.filter.
function grade(im,o){
 const [gain,contrast,sat,tone]=presets[o.look]||presets.Normal,t=o.intensity/100;
 const br=(1+(gain-1)*t)*(1+o.light/100),co=1+(contrast-1)*t+o.contrast/100;
 const sa=(1+(sat-1)*t)*(1+o.saturation/100),warm=tone*t+o.warmth*.4;
 if(br===1&&co===1&&sa===1&&!warm&&!o.lux)return im;
 const c=document.createElement('canvas');c.width=im.width;c.height=im.height;
 const g=c.getContext('2d',{willReadFrequently:true});g.drawImage(im,0,0);
 const data=g.getImageData(0,0,c.width,c.height),a=data.data;
 for(let i=0;i<a.length;i+=4){
  const y=.2126*a[i]+.7152*a[i+1]+.0722*a[i+2],lift=o.lux*(1-y/255)*.7;
  a[i]=((y+(a[i]-y)*sa)*br-128)*co+128+warm+lift;
  a[i+1]=((y+(a[i+1]-y)*sa)*br-128)*co+128+lift;
  a[i+2]=((y+(a[i+2]-y)*sa)*br-128)*co+128-warm+lift
 }
 g.putImageData(data,0,0);return c
}
function frame(canvas,im,o,edge){
 const {ratio,k}=geometry(im,o),w=Math.max(1,Math.round(edge*Math.min(1,ratio))),h=Math.max(1,Math.round(edge*Math.min(1,1/ratio)));
 if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h}
 const g=canvas.getContext('2d',{alpha:false});g.fillStyle='#080a0f';g.fillRect(0,0,w,h);
 g.save();g.translate((.5+o.x)*w,(.5+o.y)*h);g.scale(o.flip?-1:1,1);g.rotate(o.rotate*Math.PI/2);
 g.drawImage(im,-im.width*w*k/2,-im.height*w*k/2,im.width*w*k,im.height*w*k);g.restore();
 const hits=[];
 for(const t of o.layers){
  const size=w*t.size,tx=t.x*w,ty=t.y*h;
  g.font='700 '+size+'px system-ui,sans-serif';g.textAlign='center';g.textBaseline='middle';
  const max=w*.9,len=Math.min(max,g.measureText(t.text).width);
  const bw=len+size*.52,bh=size*1.38;
  if(t.bg){g.fillStyle='#080910c9';g.fillRect(tx-bw/2,ty-bh/2,bw,bh)}
  g.fillStyle=t.color;g.shadowColor='#0009';g.shadowBlur=w*.005;g.shadowOffsetY=w*.002;g.fillText(t.text,tx,ty,max);
  g.shadowBlur=g.shadowOffsetY=0;hits.push({t,x:tx/w,y:ty/h,w:bw/w,h:bh/h})
 }
 return hits
}
const icons={
 Audio:'M9 18V5l11-2v13M9 18a3 3 0 1 1-3-3h3m11 1a3 3 0 1 1-3-3h3',
 Filter:'M12 2a5 5 0 1 1 0 10 5 5 0 1 1 0-10M7 10a5 5 0 1 1 0 10 5 5 0 1 1 0-10M17 10a5 5 0 1 1 0 10 5 5 0 1 1 0-10',
 Edit:'M3 6h5m4 0h9M3 12h11m4 0h3M3 18h3m4 0h11M8 4v4h4V4H8m6 6v4h4v-4h-4M6 16v4h4v-4H6',
 Ratio:'M6 3h12v18H6zM3 8v8m18-8v8',
 Text:'M4 7V4h16v3M12 4v16m-4 0h8',
 Sticker:'M4 4h16v10l-6 6H4zM14 20v-6h6M8 9h.1m5 0h.1M8 12q2 2 4 0',
 Tag:'M4 20v-2a5 5 0 0 1 5-5h5m2-7a4 4 0 1 1-8 0 4 4 0 0 1 8 0m0 10h6m-3-3v6',
 Cover:'M3 5h18v14H3zM9 9l6 3-6 3z',
 Fit:'M3 9V3h6m6 18h6v-6M9 15l-6 6m18-18-6 6'
};
const icon=k=>'<svg viewBox="0 0 24 24" width="23" height="23" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.7" aria-hidden="true"><path d="'+icons[k]+'"/></svg>';
function source(sl){return createImageBitmap(sl.original||sl.blob,{imageOrientation:'from-image'})}
window.MVPhotoStudio=function({root,m,header,footer,send,slides,tools,gallery,cam,details,more,quick,model,node,btn,get,save,selectSlide,remove,stopPostAudio,videoEditor,onChange,shouldDismiss,valid,limit,notify,caption,advanced,cloud}){
 const q=(s,r=root)=>r.querySelector(s),make=(c,t)=>node('div',c,t);
 const press=(t,f,cls='ps-choice')=>btn(t,f,cls);
 const tool=(key,action,title=key)=>{
  const button=press('',action,'ps-tool');
  button.insertAdjacentHTML('afterbegin',icon(key));
  button.append(node('span','ps-tool-label',title));
  return button
 };
 m.classList.add('ps');
 header.querySelector('button').classList.add('ps-back');
 const draftStatus=q('small',footer);
 const watchSave=new MutationObserver(()=>{
  const error=/storage|could not/i.test(draftStatus.textContent);
  draftStatus.classList.toggle('ps-save-failed',error);
  if(error)draftStatus.setAttribute('role','alert')
 });
 watchSave.observe(draftStatus,{childList:true});let clean=()=>{},dismiss=null,current=0,step=0,rendering=false;
 const alive=()=>m.isConnected&&valid();
 const music=q('.mp-music-field',details),track=q('select',music),offset=q('input',music);
 music.hidden=true;
 const audio=tool('Audio',openMusic,'Add audio'),tags=tool('Tag',()=>tagPage(current),'Tag people');
 tags.setAttribute('aria-label','Tag people');audio.setAttribute('aria-label','Add audio');
 const actions=make('ps-rows');actions.append(audio,tags);quick.after(actions);
 const updateLabels=()=>{
  audio.lastChild.textContent=track.value?track.selectedOptions[0]?.textContent||'Add audio':'Add audio';
  const count=model.slides.reduce((a,x)=>a+(x.tags?.length||0),0)+(model.invites?.length||0);
  tags.lastChild.textContent='Tag people'+(count?' · '+count:'')
 };
 const prompt=press('Prompt',()=>{caption.focus();if(!caption.value){caption.value='What do you think? ';caption.dispatchEvent(new Event('input',{bubbles:true}))}caption.select()});
 quick.append(prompt);more.append(cloud);advanced.open=!!model.schedule||!!model.poll.some(x=>x);
 const back=e=>{if(e.target!==m){e.stopImmediatePropagation();return}if(dismiss){e.preventDefault();e.stopImmediatePropagation();dismiss(true)}};
 m.addEventListener('cancel',back,true);
 m.addEventListener('mp-close',()=>{watchSave.disconnect();dismiss?.(false,true);clean()},{once:true});
 function panel(title,full,accept,rollback){
  if(dismiss)return;
  const previous=document.activeElement;
  const layer=make('ps-layer'+(full?' full':'')),sheet=make('ps-sheet'),body=make('ps-body');
  const handle=press('',()=>exit(true),'ps-handle');
  handle.setAttribute('aria-label','Close '+title);
  const bar=make('ps-bar');
  sheet.setAttribute('role','dialog');sheet.setAttribute('aria-label',title);sheet.setAttribute('aria-modal','true');
  let drag=null,closing=false,closeTimer=0,skipClickUntil=0;
  function finish(){
   clearTimeout(closeTimer);
   layer.remove();m.classList.remove('ps-sheet-open','ps-full');dismiss=null;
   header.inert=root.inert=false;
   if(previous?.isConnected)previous.focus({preventScroll:true})
  }
  function exit(apply,immediate=false){
   if(closing){if(immediate)finish();return}
   if(apply&&accept?.()===false)return;
   closing=true;
   if(!apply)rollback?.();
   if(immediate||!alive()||matchMedia('(prefers-reduced-motion: reduce)').matches){finish();return}
   sheet.classList.remove('dragging');
   sheet.style.transform='translateY(105%)';
   layer.classList.add('closing');
   closeTimer=setTimeout(finish,230)
  }
  dismiss=exit;
  handle.onclick=()=>{if(performance.now()>=skipClickUntil)exit(true)};
  bar.append(press('Cancel',()=>exit(false)),node('strong','',title),press('Done',()=>exit(true)));
  sheet.append(handle,bar,body);layer.append(sheet);m.append(layer);
  header.inert=root.inert=true;
  m.classList.add('ps-sheet-open');m.classList.toggle('ps-full',full);
  layer.onclick=e=>{if(e.target===layer)exit(true)};
  handle.onpointerdown=e=>{
   if(closing||e.button!==0||e.isPrimary===false)return;
   handle.setPointerCapture(e.pointerId);
   drag={id:e.pointerId,y:e.clientY,dy:0,start:performance.now()};
   sheet.classList.add('dragging')
  };
  handle.onpointermove=e=>{
   if(drag?.id!==e.pointerId)return;
   drag.dy=Math.max(0,e.clientY-drag.y);
   sheet.style.transform='translateY('+drag.dy+'px)'
  };
  handle.onpointerup=handle.onpointercancel=handle.onlostpointercapture=e=>{
   if(drag?.id!==e.pointerId)return;
   const {dy,start}=drag;drag=null;
   const cancelled=e.type!=='pointerup';
   sheet.classList.remove('dragging');
   if(dy>6)skipClickUntil=performance.now()+380;
   if(shouldDismiss(dy,performance.now()-start,sheet.clientHeight,cancelled))exit(true);
   else sheet.style.transform=''
  };
  // Give screen readers a position in the sheet while leaving the keyboard closed.
  handle.focus({preventScroll:true});
  return body
 }
 function openMusic(){
  if(dismiss)return;
  const prev=track.value,from=offset.value;
  function restore(){
   ob.disconnect();stopPostAudio();music.hidden=true;details.append(music);updateLabels();if(alive())save()
  }
  const body=panel('Music',true,restore,()=>{if(track.value!==prev){track.value=prev;track.onchange()}offset.value=from;restore()});
  const search=node('input','ps-input'),results=make('ps-tracks');search.type='search';search.placeholder='Search songs or artists';search.setAttribute('aria-label','Find music');
  const draw=()=>{
   results.replaceChildren();
   for(const option of track.options){
    if(!option.textContent.toLowerCase().includes(search.value.trim().toLowerCase()))continue;
    const b=press(option.textContent,()=>{track.value=option.value;track.onchange();offset.value=0;draw();if(track.value)q('button',music).click()});
    b.setAttribute('aria-pressed',String(track.value===option.value));b.disabled=track.disabled;results.append(b)
   }
   if(!results.children.length)results.append(node('p','mp-muted','No matching tracks'))
  };
  track.hidden=true;music.hidden=false;body.append(search,music,results);search.oninput=draw;
  const ob=new MutationObserver(()=>{if(body.isConnected)draw();else ob.disconnect()});
  ob.observe(track,{childList:true,attributes:true});
  draw()
 }
 function tagPage(i){
  if(dismiss||!model.slides.length)return;
  const drafts=model.slides.map(x=>({tags:[...(x.tags||[])],points:copy(x.tag_points||{})})),inv=[...(model.invites||[])];
  const body=panel('Tag people',true,()=>{
   drafts.forEach(({tags,points},i)=>{model.slides[i].tags=tags;model.slides[i].tag_points=points});
   model.invites=inv;updateLabels();save()
  });
  const area=make('ps-tag-area'),thumbs=make('ps-strip'),modes=make('ps-line'),people=make('ps-line'),search=node('input','ps-input'),results=make('ps-tracks'),tip=node('p','mp-muted');
  let invite=false,point,seq=0,timer;
  search.type='search';search.setAttribute('aria-label','Find account');search.placeholder='Search by username';
  body.append(thumbs,area,modes,tip,people,search,results);
  function refresh(){
   const sl=model.slides[i],draft=drafts[i];area.replaceChildren();people.replaceChildren();
   const pic=node('img');pic.src=sl.preview;pic.alt='Tag photo '+(i+1);area.append(pic);
   tip.textContent=invite?'Up to three public accounts. Invitations are sent after publishing a public post.':sl.video?'Search for an account to tag.':'Tap the photo, then choose an account.';
   area.classList.toggle('invite',invite);
   if(!invite&&!sl.video)pic.onclick=e=>{
    const r=pic.getBoundingClientRect();point={x:Math.round((e.clientX-r.left)/r.width*10000),y:Math.round((e.clientY-r.top)/r.height*10000)};
    const mark=make('ps-pin pending','+');area.querySelector('.pending')?.remove();area.append(mark);
    mark.style.left=point.x/100+'%';mark.style.top=point.y/100+'%';search.focus()
   };
   [...modes.children].forEach((b,n)=>b.setAttribute('aria-pressed',String(!!n===invite)));
   [...thumbs.children].forEach((b,n)=>b.setAttribute('aria-pressed',String(n===i)));
   const names=invite?inv:draft.tags;
   for(const name of names){
    const remove=()=>{names.splice(names.indexOf(name),1);if(!invite)delete draft.points[name];refresh()};
    people.append(press('@'+name+' ×',remove));
    if(!invite&&!sl.video){
     const pin=press('@'+name,remove,'ps-pin'),pt=draft.points[name]||{x:5000,y:5000};
     pin.style.left=clamp(pt.x/100,9,91)+'%';pin.style.top=clamp(pt.y/100,5,95)+'%';area.append(pin)
    }
   }
  }
  function clear(){seq++;point=null;search.value='';results.replaceChildren();refresh()}
  for(const [idx,sl] of model.slides.entries()){
   const b=press('',()=>{i=idx;clear()}),im=node('img');im.src=sl.preview;im.alt='Tag slide '+(idx+1);b.append(im);thumbs.append(b)
  }
  thumbs.hidden=model.slides.length<2;
  modes.append(press('Tag people',()=>{invite=false;clear()}),press('Invite collaborators',()=>{invite=true;clear()}));
  search.oninput=()=>{
   clearTimeout(timer);const term=search.value.replace(/^@/,'').trim().toLowerCase(),n=++seq;results.replaceChildren();
   if(!/^[a-z0-9_.]{1,20}$/.test(term))return;
   timer=setTimeout(async()=>{
    try{
     const data=await get('p_tag_suggest',{q:term});
     if(!body.isConnected||seq!==n||!alive())return;
     for(const u of data.people||[]){
      if(!/^[a-z0-9_.]{3,20}$/.test(u.username))continue;
      results.append(press('@'+u.username,()=>{
       const arr=invite?inv:drafts[i].tags;
       if(!arr.includes(u.username)){
        if(arr.length>=(invite?3:5)){tip.textContent='No more slots available.';return}
        arr.push(u.username)
       }
       if(!invite&&point)drafts[i].points[u.username]=point;clear()
      }))
     }
     if(!results.childElementCount)results.textContent='No matching accounts.'
    }catch{results.textContent='Could not search. Try again.'}
   },220)
  };
  refresh()
 }


 function draw(next,idx){
  clean();clean=()=>{};step=next;current=idx;
  if(step===2)footer.append(send);else header.append(send);
  send.classList.toggle('ps-next',step!==2);m.dataset.view=String(next);
  tools.hidden=step!==0;tags.hidden=!model.slides.length;updateLabels();
  if(!model.slides.length){
   gallery.textContent='Photo library';cam.textContent='Camera';
   tools.prepend(gallery,cam);return
  }
  if(step===2)return;
  const sl=model.slides[idx],multi=model.slides.length>1;
  const stage=make('ps-stage'),frameBox=make('mp-compose-frame ps-frame'),im=node('img'),canvas=node('canvas'),grid=make('ps-grid'),bin=make('ps-trash','Drag here to delete');
  const bar=make('ps-tools'),strip=make(step?'ps-strip':'ps-library');
  im.alt='Selected '+(sl.video?'video':'photo')+' '+(idx+1);im.src=sl.preview;
  frameBox.append(im);stage.append(frameBox);slides.append(stage);
  if(!step){
   gallery.textContent='Add photos';cam.textContent='Camera';
   const count=node('span','','Selected · '+model.slides.length);
   const row=make('ps-pickrow');row.append(count,cam,gallery);
   slides.append(row,strip)
  }else{
   if(multi)slides.append(strip);slides.append(bar)
  }
  for(const [i,item] of model.slides.entries()){
   const slot=make('ps-slot'),b=press('',()=>selectSlide(i),'mp-slide-edit ps-thumb'),thumb=node('img');
   thumb.src=item.preview;thumb.alt='';b.setAttribute('aria-label','Select slide '+(i+1));b.setAttribute('aria-pressed',String(i===idx));
   b.append(thumb,node('span','',String(i+1)));slot.append(b);
   if(!step){
    const del=press('×',()=>remove(i),'ps-remove');del.setAttribute('aria-label','Remove slide '+(i+1));slot.append(del)
   }
   strip.append(slot)
  }

  if(multi){
   const count=make('ps-index',(idx+1)+' / '+model.slides.length);
   stage.append(count);requestAnimationFrame(()=>{if(strip.isConnected)step&&strip.querySelectorAll('.ps-slot')[idx]?.scrollIntoView({block:'nearest',inline:'nearest'})})
  }
  if(sl.video){
   stage.classList.add('video');
   if(step)bar.append(tool('Cover',()=>{
    const host=make('ps-cover');slides.append(host);
    videoEditor(sl,host,onChange);
    if(!host.firstChild)host.remove()
   }))
  }
  if(step)bar.append(tool('Audio',openMusic));
  if(step&&multi){
   const move=by=>{model.slides.splice(idx+by,0,model.slides.splice(idx,1)[0]);selectSlide(idx+by);save()};
   const prev=press('←',()=>move(-1),'ps-move'),next=press('→',()=>move(1),'ps-move');
   for(const [b,label,off] of [[prev,'Move earlier',idx===0],[next,'Move later',idx===model.slides.length-1]]){
    b.disabled=off;b.setAttribute('aria-label',label)
   }
   strip.prepend(prev);strip.append(next)
  }
  if(sl.video)return;
  let opts=sl.photo?copy(sl.photo):initial(),bitmap,graded,lastGrade='',queued=0,hits=[],drag=null,live=true;
  const active=()=>live&&alive()&&frameBox.isConnected;
  grid.hidden=bin.hidden=true;canvas.setAttribute('aria-label','Photo canvas. Drag to position, pinch to resize.');canvas.tabIndex=0;
  const fit=tool('Fit',()=>{opts.fit=!opts.fit;Object.assign(opts,{x:0,y:0,zoom:1});commit(true)},'');
  fit.setAttribute('aria-label','Fit or fill frame');fit.classList.add('ps-fit');
  function paint(){
   queued=0;if(!bitmap||!active())return;
   const key=[opts.look,opts.intensity,opts.light,opts.contrast,opts.saturation,opts.warmth,opts.lux].join(',');
   if(key!==lastGrade){graded=grade(bitmap,opts);lastGrade=key}
   const {ratio}=geometry(bitmap,opts),w=Math.min(stage.clientWidth,stage.clientHeight*ratio);
   frameBox.style.width=w+'px';frameBox.style.height=w/ratio+'px';
   hits=frame(canvas,graded,opts,Math.min(1440,Math.max(420,Math.max(w,w/ratio)*Math.min(2,window.devicePixelRatio||1))));
   fit.hidden=!opts.ratio;fit.setAttribute('aria-pressed',String(opts.fit))
  }
  function schedule(){if(!queued)queued=requestAnimationFrame(paint)}
  function commit(geometryChanged=false){
   if(!active()||rendering)return;
   if(geometryChanged)sl.tag_points={};
   opts.pending=true;sl.photo=copy(opts);schedule();save()
  }
  const observer=new ResizeObserver(schedule);
  clean=()=>{live=false;observer.disconnect();cancelAnimationFrame(queued);bitmap?.close();graded=null};
  source(sl).then(result=>{
   if(!active()){result.close();return}
   bitmap=result;frameBox.append(canvas,grid);stage.append(fit,bin);observer.observe(stage);
   paint();im.classList.add('ps-under')
  }).catch(()=>{if(active())notify('Could not load photo. Reselect it from Recents.')});
  const points=new Map();
  function point(e){
   const r=frameBox.getBoundingClientRect();return {x:(e.clientX-r.left)/r.width,y:(e.clientY-r.top)/r.height,px:e.clientX,py:e.clientY}
  }
  function centroid(){
   const [a,b=a]=points.values();
   return {x:(a.x+b.x)/2,y:(a.y+b.y)/2,d:Math.max(2,Math.hypot(a.px-b.px,a.py-b.py))}
  }
  function overBin(e){const r=bin.getBoundingClientRect();return e.clientX>=r.left-20&&e.clientX<=r.right+20&&e.clientY>=r.top-14&&e.clientY<=r.bottom+14}
  canvas.onpointerdown=e=>{
   if(rendering||dismiss||e.button!==0||!bitmap||points.size>=2)return;
   const p=point(e);points.set(e.pointerId,p);canvas.setPointerCapture(e.pointerId);
   if(!drag){
    const hit=[...hits].reverse().find(h=>Math.abs(p.x-h.x)<=h.w/2&&Math.abs(p.y-h.y)<=h.h/2);
    drag={target:hit?.t,moved:false,start:p,origin:[opts.x,opts.y,opts.zoom]}
   }
   if(points.size===2)drag.pinch=true
  };
  canvas.onpointermove=e=>{
   if(!points.has(e.pointerId)||!drag)return;
   const a=centroid(),p=point(e);points.set(e.pointerId,p);
   if(!drag.moved&&!drag.pinch&&Math.hypot(p.px-drag.start.px,p.py-drag.start.py)<3)return;
   drag.moved=true;grid.hidden=false;
   const b=centroid(),t=drag.target;
   if(t){
    t.x=clamp(t.x+b.x-a.x,.02,.98);t.y=clamp(t.y+b.y-a.y,.02,.98);
    t.size=clamp(t.size*b.d/a.d,.035,.45);
    bin.hidden=false;bin.classList.toggle('hot',overBin(e))
   }else{
    const z=clamp(opts.zoom*b.d/a.d,.65,5);
    opts.x=(opts.x+.5-a.x)*z/opts.zoom+b.x-.5;opts.y=(opts.y+.5-a.y)*z/opts.zoom+b.y-.5;
    opts.zoom=z;geometry(bitmap,opts)
   }
   schedule()
  };
  canvas.onlostpointercapture=canvas.onpointerup=canvas.onpointercancel=e=>{
   if(!points.delete(e.pointerId)||points.size||!drag)return;
   const {target,moved,pinch,start,origin}=drag;drag=null;
   if(target&&moved&&e.type==='pointerup'&&overBin(e))opts.layers.splice(opts.layers.indexOf(target),1);
   bin.hidden=grid.hidden=true;
   if(moved){
    const dx=e.clientX-start.px;
    if(!target&&!pinch&&multi&&Math.abs(dx)>62&&Math.abs(e.clientY-start.py)<45&&geometry(bitmap,opts).width<=1.001){
     const other=idx+(dx>0?-1:1);
     if(model.slides[other]){selectSlide(other);return}
    }
    if(target||origin.some((n,i)=>n!==[opts.x,opts.y,opts.zoom][i]))commit(!target)
   }else if(target&&e.type==='pointerup')textTool(target)
  };
  canvas.onkeydown=e=>{
   const dir={ArrowLeft:[-.025,0],ArrowRight:[.025,0],ArrowUp:[0,-.025],ArrowDown:[0,.025]}[e.key];
   if(!dir&&!['+','-','='].includes(e.key)||rendering||dismiss)return;
   e.preventDefault();if(dir){opts.x+=dir[0];opts.y+=dir[1]}else opts.zoom=clamp(opts.zoom+(e.key==='-'?-.12:.12),.65,5);
   geometry(bitmap,opts);commit(true)
  };
  canvas.ondblclick=()=>{if(dismiss)return;Object.assign(opts,{x:0,y:0,zoom:opts.zoom===1?1.6:1});commit(true)};
  function settings(title){
   if(!bitmap||dismiss||rendering)return;
   const old=copy(opts);opts=copy(opts);
   return panel(title,false,()=>{
    opts.layers=opts.layers.filter(t=>t.text.trim());
    if(JSON.stringify(old)===JSON.stringify(opts))return;
    geometry(bitmap,opts);
    const changed=['ratio','rotate','flip','zoom','x','y','fit'].some(k=>old[k]!==opts[k]);
    commit(changed)
   },()=>{opts=old;schedule()})
  }
  function slider(body,title,o,key,min,max,step=1){
   const label=node('label','ps-level',title),r=node('input'),value=node('output','',Math.round(o[key]*100)/100);
   r.type='range';r.setAttribute('aria-label',title);r.min=min;r.max=max;r.step=step;r.value=o[key];
   r.oninput=()=>{value.value=r.value;o[key]=Number(r.value);schedule()};
   label.append(r,value);body.append(label)
  }
  function modes(body,labels,active,select){
   const row=make('ps-line');body.append(row);
   for(const name of labels){
    const b=press(name,()=>{select(name);for(const el of row.children)el.setAttribute('aria-pressed',String(el===b));schedule()});
    b.setAttribute('aria-pressed',String(active===name));row.append(b)
   }
   return row
  }
  function ratios(){
   const body=settings('Ratio');if(!body)return;
   const row=modes(body,Object.keys(dimensions),opts.ratio,name=>Object.assign(opts,{ratio:name,fit:false,zoom:1,x:0,y:0}));
   row.classList.add('ps-ratios');
   for(const b of row.children){
    const card=make('ps-shape');card.style.aspectRatio=dimensions[b.textContent];b.prepend(card)
   }
   body.append(press('Restore original frame',()=>{Object.assign(opts,{ratio:'',fit:false,zoom:1,x:0,y:0});for(const b of row.children)b.setAttribute('aria-pressed','false');schedule()}))
  }
  function filters(){
   const body=settings('Filter');if(!body)return;
   const row=modes(body,Object.keys(presets),opts.look,k=>opts.look=k);row.classList.add('ps-filters');
   const c=node('canvas');c.width=c.height=108;const g=c.getContext('2d'),side=Math.min(bitmap.width,bitmap.height);
   g.drawImage(bitmap,(bitmap.width-side)/2,(bitmap.height-side)/2,side,side,0,0,108,108);
   for(const b of row.children){
    const thumb=grade(c,{...initial(),look:b.textContent});
    b.append(thumb)
   }
   slider(body,'Strength',opts,'intensity',0,100)
  }
  function adjust(){
   const body=settings('Edit');if(!body)return;
   const ui=make('ps-adjust'),row=modes(body,['Adjust','Lux','Brightness','Contrast','Saturation','Warmth'],'Adjust',name=>{
    ui.replaceChildren();if(name==='Adjust')return turn();
    slider(ui,name,opts,name==='Brightness'?'light':name.toLowerCase(),-80,80)
   });
   row.classList.add('ps-adjustments');body.append(ui);
   function turn(){
    const flip=press('Flip horizontal',()=>{opts.flip=!opts.flip;flip.setAttribute('aria-pressed',String(opts.flip));opts.x*=-1;schedule()});
    flip.setAttribute('aria-pressed',String(opts.flip));
    ui.append(press('Rotate right',()=>{opts.rotate=(opts.rotate+1)%4;opts.x=opts.y=0;schedule()}),flip,
     press('Reset edits',()=>{opts={...initial(),layers:opts.layers};flip.setAttribute('aria-pressed','false');schedule()}))
   }
   turn()
  }
  function textTool(existing=null,sticker=false){
   if(!existing&&opts.layers.length>=8)return notify('Up to eight text or sticker layers per photo.');
   const i=opts.layers.indexOf(existing),body=settings(sticker?'Stickers':'Text');if(!body)return;
   const t=opts.layers[i]||{x:.5,y:.5,size:sticker ? .2 : .08,color:'#ffffff',text:'',bg:false};
   if(i===-1)opts.layers.push(t);
   const input=node('input','ps-input');input.setAttribute('aria-label','Text overlay');input.maxLength=80;input.placeholder='Type something…';input.value=t.text;
   input.oninput=()=>{t.text=input.value;schedule()};
   if(sticker){
    const group=modes(body,['✨','❤️','🌻','🔥','🥹','🫶','🦋','🌙','💯','🪩','😎','💜','📍','🥳','🧿','🪷'],'',v=>t.text=v);
    group.classList.add('ps-stickers')
   }else{
    const colors=node('input');colors.type='color';colors.setAttribute('aria-label','Text colour');colors.value=t.color;colors.oninput=()=>{t.color=colors.value;schedule()};
    const bg=press('Background',()=>{t.bg=!t.bg;bg.setAttribute('aria-pressed',String(t.bg));schedule()});
    bg.setAttribute('aria-pressed',String(t.bg));const row=make('ps-line');row.append(colors,bg);
    if(existing)row.append(press('Delete',()=>{t.text='';dismiss(true)}));
    body.append(input,row);input.focus()
   }
   slider(body,'Size',t,'size',.035,.45,.005)
  }
  if(step)bar.append(tool('Text',()=>textTool()),tool('Sticker',()=>textTool(null,true),'Stickers'),tool('Filter',filters),tool('Edit',adjust),tool('Ratio',ratios));
  else stage.append(tool('Ratio',ratios))
 }
 async function prepare(){
  rendering=true;clean();
  try{
   for(const s of model.slides){
    if(!s.photo?.pending||s.video)continue;
    const bitmap=await source(s),canvas=node('canvas');
    try{
     if(!alive())throw Error('Editor closed');
     frame(canvas,grade(bitmap,s.photo),s.photo,Math.max(1,Math.min(1440,Math.max(bitmap.width,bitmap.height))));
     const blob=await new Promise((res,rej)=>canvas.toBlob(b=>b?res(b):rej(Error('Could not prepare this photo.')),'image/jpeg',.9));
     if(blob.size>limit)throw Error('Edited photo exceeds the upload limit.');
     if(!alive())throw Error('Editor closed');
     URL.revokeObjectURL(s.preview);
     Object.assign(s,{preview:URL.createObjectURL(blob),blob,uploadAttempt:null,session:null,token:null,tokenAt:0});
     s.photo.pending=false
    }finally{bitmap.close();canvas.width=canvas.height=0}
   }
  }finally{rendering=false}
 }
 return {draw,prepare,blocked:()=>!!dismiss||rendering}
}
})();

