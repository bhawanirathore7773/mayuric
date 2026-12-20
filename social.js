'use strict';
let mvBannerTimer=0,mvBannerId=0,mvBannerAccount=null;
function clearMessageBanner(){clearTimeout(mvBannerTimer);$('#mv-message-banner')?.remove()}
function messageBanner(rows){
 if(document.hidden||!me||chatPrivateRoute)return;
 if(mvBannerAccount!==me.id){mvBannerAccount=me.id;mvBannerId=0;clearMessageBanner()}
 const r=(rows||[]).find(x=>Number(x.mid)>mvBannerId&&Number(x.id)!==Number(peer?.id));if(!r)return;
 mvBannerId=Number(r.mid);clearMessageBanner();
 const b=document.createElement('aside');b.id='mv-message-banner';b.className='mv-message-banner';b.setAttribute('role','status');b.innerHTML='<button type="button" class="mv-banner-open">'+av(r)+'<span><b>'+E(r.name||r.username)+'</b><small>'+E(pv(r.body||'')||'New message')+'</small></span></button>';
 b.querySelector('.mv-banner-open').onclick=()=>{clearMessageBanner();if(me?.id===mvBannerAccount)location.hash=safePushRoute('#/dm/'+r.username)};
 swipeBanner(b);
 document.body.append(b);mvBannerTimer=setTimeout(()=>dismissBanner(b),4500);
}
window.addEventListener('hashchange',clearMessageBanner);
window.addEventListener('storage',clearMessageBanner);
document.addEventListener('visibilitychange',()=>{if(document.hidden)clearMessageBanner()});
function dismissBanner(b){
 if(!b.isConnected)return;
 clearTimeout(mvBannerTimer);b.style.pointerEvents='none';
 b.style.translate='0 -160%';b.style.opacity='0';setTimeout(()=>b.remove(),230)
}
function swipeBanner(b){
 let y,dy;
 b.onpointerdown=e=>{if(e.isPrimary){y=e.clientY;dy=0;b.style.transition='none'}};
 b.onpointermove=e=>{
  if(y==null)return;dy=Math.min(0,e.clientY-y);
  if(dy<-6&&!b.hasPointerCapture(e.pointerId))b.setPointerCapture(e.pointerId);
  b.style.translate='0 '+dy+'px';b.style.opacity=String(Math.max(.15,1+dy/140))
 };
 b.onpointerup=b.onpointercancel=e=>{
  y=null;b.style.transition='';
  if(dy<-22&&e.type==='pointerup')dismissBanner(b);
  else{b.style.translate='';b.style.opacity=''}
 };
 b.onkeydown=e=>{if(e.key==='Escape')dismissBanner(b)}
}

window.MVSocial=(()=>{
 const make=(tag,cls='',label)=>{const el=document.createElement(tag);el.className=cls;if(label!=null)el.textContent=label;return el};
 function button(title,click,cls='mv-command'){
  const b=make('button',cls,title);b.type='button';b.onclick=click;return b
 }
 function glyph(title,path,click){
  const b=button(title,click,'mv-tool');b.insertAdjacentHTML('afterbegin',ic(path));return b
 }
 const paths={
  bell:'<path d="M18 8a6 6 0 1 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/>',
  more:'<path d="M4 12h1m6 0h1m6 0h1" stroke-width="3.5"/>',
  download:'<path d="M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5"/>',
  share:'<path d="M12 16V3M7 8l5-5 5 5M5 11H3v10h18V11h-2"/>',
  copy:'<rect x="8" y="8" width="13" height="13" rx="3"/><path d="M15 5V3H3v12h2"/>',
  scan:'<path d="M3 8V3h5m8 0h5v5m0 8v5h-5m-8 0H3v-5m1-4h16"/>'
 };
 let panel,dispose;
 function close(){
  dispose?.();dispose=null;
  if(panel){panel.close();panel.remove();panel=null}
 }
 function page(title,back=close,cls=''){
  close();
  const el=panel=make('dialog','mv-detail '+cls),head=make('header'),body=make('section','mv-detail-body');
  el.setAttribute('aria-label',title);
  const up=button('',back,'mv-back');up.innerHTML=ic(BK);up.setAttribute('aria-label','Back');
  head.append(up,make('strong','',title));el.append(head,body);document.body.append(el);
  el.oncancel=e=>{e.preventDefault();back()};el.showModal();return body
 }
 window.addEventListener('hashchange',close);
 window.addEventListener('storage',e=>{if(e.key===authEventKey)close()});
 document.addEventListener('visibilitychange',()=>{if(document.hidden&&(chatPrivateRoute||panel?.querySelector('video')))close()});
 document.addEventListener('click',e=>{
  if(e.target.closest('#nav a[href="#/home"]')&&lm==='home'&&['','#/home'].includes(location.hash)){
   e.preventDefault();window.MVPosts?.refreshHome()
  }
 },true);
 let slide,open;
 function resetRow(){
  if(!open)return;
  const {row,del}=open;row.style.transform='';row.style.transition='';del.remove();open=null
 }
 function reveal(row){
  const c=inbox.find(x=>!x.g&&x.tk===row.dataset.chatKey);
  if(!c)return;
  const del=button('Delete',()=>{
   resetRow();if(!row.isConnected||!inbox.some(z=>z.tk===c.tk&&!z.g))return;
   chatMenu(c);$('.chat-menu [data-act="clear"]')?.click()
  },'mv-delete');
  row.before(del);del.style.height=row.offsetHeight+'px';del.style.top=row.offsetTop+'px';open={row,del}
 }
 document.addEventListener('pointerdown',e=>{
  if(open&&!e.target.closest('.mv-delete'))resetRow();
  const row=e.target.closest('#list [data-direct]');
  slide=row&&e.isPrimary&&e.button===0?{row,x:e.clientX,y:e.clientY,id:e.pointerId}:null
 },true);
 document.addEventListener('pointermove',e=>{
  const g=slide;if(!g||g.id!==e.pointerId||!g.row.isConnected)return;
  const dx=e.clientX-g.x,dy=e.clientY-g.y;
  if(!g.moving){
   if(Math.abs(dy)>10||dx>12){slide=null;return}
   if(dx>-12)return;
   cancelNativeHold();g.moving=true;g.row.setPointerCapture(e.pointerId);reveal(g.row)
  }
  g.dx=Math.max(-96,Math.min(0,dx));g.row.style.transition='none';g.row.style.transform='translateX('+g.dx+'px)'
 },true);
 function finishSlide(e){
  if(!slide||slide.id!==e.pointerId)return;
  const g=slide;slide=null;if(!g.moving)return;
  nativeSuppress=Date.now()+400;g.row.style.transition='transform .22s ease-out';
  if(g.dx<-45&&e.type!=='pointercancel'&&open)g.row.style.transform='translateX(-88px)';
  else resetRow()
 }
 document.addEventListener('pointerup',finishSlide,true);document.addEventListener('pointercancel',finishSlide,true);
 window.addEventListener('hashchange',()=>{slide=null;resetRow()});
 const modules=new Map();
 function load(file){
  if(!modules.has(file))modules.set(file,new Promise((resolve,reject)=>{
   const s=make('script');s.src=file+'.js?v=1';s.onload=resolve;s.onerror=()=>{modules.delete(file);s.remove();reject(Error('Could not load the QR tool.'))};document.head.append(s)
  }));
  return modules.get(file)
 }
 const profileHash=/^#\/u\/([a-z0-9_.]{3,20})$/;
 function guest(){
  const match=profileHash.exec(location.hash);if(!match||me)return false;
  const root=make('main','mv-guest'),card=make('section','mv-card'),title=make('strong','mv-word','Mayuric');
  mvAuthViewSequence++;$('#app').replaceChildren(root);root.append(title,card);
  const signIn=()=>authView('login'),join=()=>authView('signup');
  card.append(make('p','','Loading profile…'));
  api('profile_preview&u='+encodeURIComponent(match[1])).then(u=>{
   if(!root.isConnected||me)return;
   card.innerHTML=av(u);card.append(make('h1','',u.name),make('strong','','@'+u.username),make('p','',+u.priv?'Private account':u.bio));
   const controls=make('div','mv-segment'),gate=make('div','mv-gate');gate.hidden=true;
   function promptAuth(action){
    gate.hidden=false;gate.replaceChildren(make('p','','Log in or create an account to '+action+'.'),button('Log in',signIn,'btn'),button('Create account',join,'btn ghost'));gate.querySelector('button').focus()
   }
   controls.append(button(+u.priv?'Request to follow':'Follow',()=>promptAuth('follow @'+u.username),'btn'),button('Message',()=>promptAuth('send a message'),'btn ghost'));
   card.append(controls,gate)
  }).catch(e=>{card.replaceChildren(make('p','',e.message),button('Sign in',signIn,'btn'))});
  root.append(button('Log in to Mayuric',signIn,'mv-plain'));return true
 }
 const colours=[['#3744dc','#008876','#19328b'],['#ff9c35','#e02f75','#9a1547'],['#702dce','#d944b3','#521391'],['#163c48','#17a385','#0a5548']];
 function drawCard(c,name,url,theme,emoji){
  const g=c.getContext('2d'),col=colours[theme];c.width=1080;c.height=1350;
  const grad=g.createLinearGradient(0,0,980,1350);grad.addColorStop(0,col[0]);grad.addColorStop(1,col[1]);
  g.fillStyle=grad;g.fillRect(0,0,c.width,c.height);g.textAlign='center';
  if(emoji){
   g.font='62px sans-serif';g.globalAlpha=.48;
   for(let i=0;i<96;i++)g.fillText(emoji,23+(i%8)*150+Math.floor(i/8)%2*70,65+Math.floor(i/8)*125);
   g.globalAlpha=1
  }
  g.fillStyle='white';g.beginPath();if(g.roundRect)g.roundRect(96,140,888,1070,68);else g.rect(96,140,888,1070);g.fill();
  g.fillStyle=col[2];g.font='800 54px system-ui';g.fillText('Mayuric',540,252);
  const matrix=window.MVMatrix(url,{errorCorrectionLevel:'Q'}).modules;
  const unit=Math.floor(800/(matrix.size+8)),x0=Math.floor((1080-unit*matrix.size)/2),y0=Math.floor(666-unit*matrix.size/2);
  for(let y=0;y<matrix.size;y++)for(let x=0;x<matrix.size;x++)if(matrix.get(y,x))g.fillRect(x0+x*unit,y0+y*unit,unit,unit);
  g.font='bold 60px system-ui';g.fillText('@'+name,540,1120,790)
 }
 async function share(u){
  const root=page('Share profile',close,'mv-qr'),url=new URL('./#/u/'+encodeURIComponent(u.username),location.href).href,canvas=make('canvas','mv-code'),tools=make('div','mv-tools'),themes=make('div','mv-segment'),hint=make('p','','Preparing your QR…');
  let theme=0,emoji='',file=null;
  canvas.setAttribute('aria-label','Scan to open @'+u.username);canvas.setAttribute('role','img');
  async function copy(){
   try{await navigator.clipboard.writeText(url);hint.textContent='Profile link copied.'}catch{hint.textContent=url;hint.style.userSelect='text'}
  }
  function paint(){
   drawCard(canvas,u.username,url,theme,emoji);file=null;
   const rev=theme+emoji;
   canvas.toBlob(blob=>{if(blob&&rev===theme+emoji)file=new File([blob],'mayuric-'+u.username+'.png',{type:'image/png'})});
   hint.textContent='Scan to open @'+u.username
  }
  const download=glyph('Save QR',paths.download,()=>{
   const a=make('a');a.href=canvas.toDataURL('image/png');a.download='mayuric-'+u.username+'.png';a.click()
  });
  tools.append(glyph('Share',paths.share,async()=>{
   if(!navigator.share)return copy();
   try{const files=[file];await navigator.share(file&&navigator.canShare?.({files})?{files,title:u.name,text:url}:{title:u.name,url})}catch(e){if(e.name!=='AbortError')copy()}
  }),glyph('Copy link',paths.copy,copy),download,glyph('Scan',paths.scan,()=>scan(u)));
  download.disabled=true;root.append(themes,canvas,tools,hint);
  try{await load('profile-qr');if(!root.isConnected)return;paint();download.disabled=false;
   themes.append(button('Colour',()=>{theme=(theme+1)%colours.length;emoji='';paint()}));
   for(const icon of ['✨','🌻','🪩','💜'])themes.append(button(icon,()=>{emoji=icon;paint()}))
  }catch{canvas.hidden=true;hint.textContent='Could not load QR. You can still share the link.'}
 }
 async function scan(u){
  const root=page('Scan profile QR',()=>share(u)),video=make('video','mv-camera'),c=make('canvas'),ctx=c.getContext('2d',{willReadFrequently:true}),file=make('input'),hint=make('p','','Allow camera access or choose a QR image.');
  file.type='file';file.accept='image/*';file.hidden=true;video.muted=true;video.playsInline=true;
  let stream,timer;dispose=()=>{clearTimeout(timer);stream?.getTracks().forEach(t=>t.stop());video.srcObject=null};
  function read(source,w,h){
   if(!root.isConnected||!w||!h)return false;
   const scale=Math.min(1,920/Math.max(w,h));c.width=w*scale;c.height=h*scale;ctx.drawImage(source,0,0,c.width,c.height);
   const data=window.MVDecode(ctx.getImageData(0,0,c.width,c.height).data,c.width,c.height,{inversionAttempts:'dontInvert'})?.data;
   if(!data)return false;
   try{
    const dest=new URL(data),base=new URL('./',location.href);
    if(dest.origin!==base.origin||dest.pathname!==base.pathname||!profileHash.test(dest.hash))throw Error();
    close();location.hash=dest.hash;return true
   }catch{hint.textContent='Please scan a Mayuric profile code.';return false}
  }
  function tick(){if(root.isConnected&&!read(video,video.videoWidth,video.videoHeight))timer=setTimeout(tick,350)}
  const choose=button('Choose QR image',()=>file.click(),'btn');choose.disabled=true;
  root.append(video,hint,file,choose);
  file.onchange=async()=>{
   const f=file.files[0];if(!f)return;const img=new Image(),url=URL.createObjectURL(f);
   try{img.src=url;await img.decode();if(!read(img,img.naturalWidth,img.naturalHeight))hint.textContent='No Mayuric profile code found.'}
   catch{hint.textContent='Choose a clear QR image.'}finally{URL.revokeObjectURL(url);file.value=''}
  };
  try{await load('profile-scan');if(!root.isConnected)return;choose.disabled=false;
   stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:'environment'},audio:false});
   if(!root.isConnected){stream.getTracks().forEach(t=>t.stop());return}
   video.srcObject=stream;await video.play();tick()
  }catch{video.hidden=true;hint.textContent=choose.disabled?'Scanner unavailable. Try again later.':'Camera unavailable. Choose a QR image instead.'}
 }

 // Message history and per-viewer presentation. Never publish a wallpaper as chat media.
 const key=p=>'mv-style-v1:'+me.id+':'+p.id;
 function prefs(p){
  try{return JSON.parse(localStorage.getItem(key(p)))||{}}catch{return {}}
 }
 const tones=['#4048dc','#137260','#91315c','#514090'],fonts=['inherit','Georgia,serif','ui-monospace,monospace'];
 function save(p,v){
  if(peer!==p||!me)return false;
  try{localStorage.setItem(key(p),JSON.stringify(v));apply(p,v);return true}
  catch{if(panel)panel.querySelector('header strong').textContent='Storage full. Try a smaller photo.';return false}
 }
 function paintChat(m,v){
  const src=collection[v.style]?backdrop(collection[v.style]):/^data:image\/jpeg;base64,[a-z0-9+/=]+$/i.test(v.photo||'')?v.photo:'';
  const dim=Math.max(.28,Math.min(.85,Number(v.dim)||.5));
  m.classList.toggle('mv-paper',!!src);
  m.style.backgroundImage=src?`linear-gradient(rgb(7 10 19 / ${dim}),rgb(7 10 19 / ${dim})),url("${src}")`:'';
  m.style.setProperty('--bubble',tones[v.tone]||tones[0]);
  m.style.setProperty('--chat-font',fonts[v.font]||'inherit')
 }
 function apply(p,v=prefs(p)){
  const m=$('#ms');if(!m||peer!==p)return;
  paintChat(m,v);const title=$('#pane .who b');if(title)title.textContent=v.nick||p.name
 }
 function chat(p){
  close();apply(p);
  $('#pane .who').onclick=e=>{e.preventDefault();if(peer===p)details(p)}
 }
 function expire(p,now){
  if(!+p.auto_clear||!now)return;
  const hidden=new Set(msgs.filter(m=>m.id&&+m.t>=+p.clear_from&&+m.t+Number(p.auto_clear)<=now).map(m=>String(m.id)));
  if(!hidden.size)return;
  msgs=msgs.filter(m=>{
   if(hidden.has(String(m.id))){m.el?.remove();return false}
   if(hidden.has(String(m.rt))){m.rb='';m.sig=''}
   return true
  });
  if(hidden.has(String(replyTo?.id))){replyTo=null;$('#rp')?.classList.remove('on')}
  if(panel?.querySelector('.mv-results'))close();
  drawMsgs(3)
 }
 function details(p){
  if(p!==peer)return close();
  const root=page('Chat details'),hero=make('div','mv-contact'),opts=prefs(p);
  hero.innerHTML=av(p);hero.append(make('h2','',opts.nick||p.name),make('small','','@'+p.username));
  const tools=make('div','mv-tools'),rows=make('div','mv-options');
  const openProfile=()=>{close();location.hash='#/u/'+encodeURIComponent(p.username)};
  const mute=glyph(+p.muted?'Unmute':'Mute',paths.bell,async()=>{
   mute.disabled=true;
   try{const on=!+p.muted;await api('chat_pref',{tk:p.tk,action:'mute',on});p.muted=Number(on);if(root.isConnected)details(p)}
   catch(e){if(root.isConnected){close();toast(e.message)}}finally{mute.disabled=false}
  });
  tools.append(glyph('Profile',P,openProfile),glyph('Search',S,()=>historyView(p,'Search')),mute,glyph('Options',paths.more,()=>{close();chatMenu(p)}));
  const opt=(title,small,action)=>{
   const b=button(title,action);if(small)b.append(make('small','',small));rows.append(b)
  };
  opt('Customise','Wallpaper, bubble colour and font',()=>customise(p));
  opt('Nickname',opts.nick||'Only on this device',()=>{
   const box=page('Nickname',()=>details(p)),field=make('input','mv-text');
   field.maxLength=32;field.placeholder=p.name;field.value=opts.nick||'';field.setAttribute('aria-label','Nickname');
   box.append(field,make('p','','Only you see this on this device. Leave it empty to reset.'),button('Save',()=>{if(save(p,{...opts,nick:field.value.trim()}))details(p)},'btn'));field.focus()
  });
  const times={0:'Off',86400:'24 hours',604800:'7 days',2592000:'30 days'};
  opt('Disappearing messages',times[p.auto_clear]||'Off',()=>{
   const box=page('Disappearing messages',()=>details(p));
   box.append(make('p','','New messages disappear from your view only. The other person keeps their copy. Changing this timer starts a new period. Previously hidden messages stay hidden.'));
   for(const [n,t] of Object.entries(times))box.append(button((+n===+(p.auto_clear||0)?'✓  ':'')+t,async()=>{
    if(+n===+(p.auto_clear||0))return details(p);
    box.querySelectorAll('button').forEach(b=>b.disabled=true);
    try{const r=await api('chat_pref',{tk:p.tk,action:'auto_clear',seconds:+n});p.auto_clear=+n;p.clear_from=r.since;if(box.isConnected)details(p)}
    catch(e){if(box.isConnected){close();toast(e.message)}}
   }))
  });
  opt('Privacy and safety','Chat lock, block and reporting',()=>{
   const box=page('Privacy and safety',()=>details(p));
   box.append(button('Manage chat lock',()=>{close();chatMenu(p)}),button('Block '+p.name,()=>{close();blockSheet(p.id,p.name)}),button('Report from profile',openProfile))
  });
  opt('Create a group chat','',()=>{close();groupSheet('new',null,p)});
  opt('Report a problem','support@mayuric.com',()=>{location.href='mailto:support@mayuric.com?subject=Mayuric%20chat%20support'});
  const shared=make('div','mv-segment');
  for(const t of ['Posts','Media','Links'])shared.append(button(t,()=>historyView(p,t)));
  shared.firstChild.setAttribute('aria-pressed','true');
  root.append(hero,tools,rows,shared);historyResults(root,p,'Posts')
 }
 function historyView(p,mode){
  const root=page(mode==='Search'?'Search chat':'Shared '+mode.toLowerCase(),()=>details(p));
  if(mode==='Search'){
   const field=make('input','mv-text');field.placeholder='Find a message';field.type='search';field.setAttribute('aria-label','Search messages');root.append(field);field.focus()
  }
  historyResults(root,p,mode)
 }
 function historyResults(root,p,mode){
  const field=root.querySelector('input'),list=make('div','mv-results'),next=button('Load earlier messages',async()=>{
   next.disabled=true;const len=msgs.length;await loadOlder();
   if(p!==peer||!root.isConnected)return;
   next.disabled=false;draw();if(more&&len===msgs.length)next.textContent='Retry loading earlier messages'
  });
  function draw(){
   list.replaceChildren();const term=field?.value.toLowerCase().trim()||'';
   for(const m of [...msgs].reverse()){
    if(!m.id||m.d||!m.body)continue;
    const post=/^\[\[(?:reel|post):([A-Za-z0-9]{11})\]\]$/.exec(m.body);
    const media=IM.test(m.body)||VO.test(m.body)||GIFR.test(m.body);
    const link=m.body.match(/https?:\/\/[^\s<>]+/i);
    if(mode==='Search'&&(!term||!pv(m.body).toLowerCase().includes(term))||mode==='Posts'&&!post||mode==='Media'&&!media||mode==='Links'&&!link)continue;
    const b=button(post?'View '+pv(m.body).toLowerCase():link&&mode==='Links'?link[0]:pv(m.body),()=>{
     close();if(m.d||peer!==p||!msgs.includes(m))return;
     if(post){location.hash='#/p/'+post[1];return}
     if(link&&mode==='Links'){window.open(link[0],'_blank','noopener,noreferrer');return}
     if(m.el?.isConnected){m.el.scrollIntoView({block:'center',behavior:'smooth'});m.el.classList.add('fl');setTimeout(()=>m.el?.classList.remove('fl'),1100)}
    });
    const img=m.el?.querySelector('img');if(img&&IM.test(m.body)){const thumb=img.cloneNode();thumb.className='mv-thumb';b.prepend(thumb)}
    b.append(make('small','',new Date(m.t*1000).toLocaleDateString()));list.append(b)
   }
   if(!list.childElementCount)list.append(make('p','',field&&!term?'Type to search this conversation.':'Nothing found in loaded messages.'));
   next.hidden=!more
  }
  if(field)field.oninput=draw;root.append(list,next);draw()
 }
 const collection=[
 ['Night','Midnight','#111528','#354066','stars'],['Night','Eclipse','#201433','#844899','moon'],
 ['Night','Blue hour','#00192a','#275c85','city'],['Night','Obsidian','#101217','#303138','grid'],
 ['Nature','Pine valley','#183e3b','#88b89b','hills'],['Nature','Dune','#a5573e','#efbf82','hills'],
 ['Nature','Ocean','#164168','#58bcc4','waves'],['Nature','Lavender','#604578','#c0abdf','hills'],
 ['Light','Peach milk','#ef9788','#ffe9b6','rings'],['Light','Mint tea','#62b5a4','#d4efdc','leaves'],
 ['Light','Cloud','#8ab4de','#f2edf7','cloud'],['Light','Rosewater','#d992ad','#ffdad9','hearts'],
 ['Colour','Afterglow','#8a2967','#ff8055','sun'],['Colour','Aurora','#224e90','#66e2c2','waves'],
 ['Colour','Electric grape','#28246a','#a75deb','rings'],['Colour','Chilli','#8c1436','#df5460','grid'],
 ['Patterns','Scribbles','#2e315f','#926ba9','doodle'],['Patterns','Orbit','#17304e','#366b86','rings'],
 ['Patterns','Stardust','#22363a','#418781','stars'],['Patterns','Love notes','#52223d','#c9769d','hearts']
 ];
 const papers=new Map();
 function backdrop(item){
  if(papers.has(item))return papers.get(item);
  const [,,a,b,kind]=item,c=make('canvas'),g=c.getContext('2d');c.width=540;c.height=1080;
  const grad=g.createLinearGradient(0,100,480,1000);grad.addColorStop(0,a);grad.addColorStop(1,b);g.fillStyle=grad;g.fillRect(0,0,540,1080);
  g.fillStyle='#ffffff37';g.strokeStyle='#ffffff29';g.lineWidth=2;
  const disc=(x,y,r)=>{g.beginPath();g.arc(x,y,r,0,Math.PI*2);g.fill()};
  if(['hills','waves','sun'].includes(kind)){
   disc(360,325,88);g.fillStyle='#131a3438';
   for(let i=0;i<6;i++){g.beginPath();g.moveTo(0,1080);for(let x=0;x<=540;x+=3)g.lineTo(x,490+i*92+Math.sin(i*2+x/(kind==='waves'?49:110))*(kind==='waves'?24:85));g.lineTo(540,1080);g.fill()}
  }else if(kind==='city'){
   disc(146,308,80);for(let i=0;i<15;i++){const h=260+Math.abs(Math.sin(i*61))*300;g.fillStyle='#08152a60';g.fillRect(i*38,1080-h,36,h);g.fillStyle='#ffd79e70';for(let j=0;j<8;j++)g.fillRect(i*38+9,1100-h+j*30,6,9)}
  }else if(kind==='moon'){disc(280,426,167);g.fillStyle=a;disc(330,380,150)}
  else if(kind==='rings'){for(let i=1;i<28;i++){g.beginPath();g.arc(115,462,i*26,0,Math.PI*2);g.stroke()}}
  else if(kind==='grid'){for(let i=-1100;i<1500;i+=80){g.beginPath();g.moveTo(i,0);g.lineTo(i+1080,1080);g.moveTo(i,0);g.lineTo(i-1080,1080);g.stroke()}}
  else{
   g.font='32px system-ui';g.textAlign='center';
   const symbols={stars:'✧✦·',doodle:'☼♡☆♫',leaves:'❧',hearts:'♡',cloud:'☁'}[kind]||'·';
   for(let i=0;i<120;i++){g.save();g.translate(i%8*76+Math.floor(i/8)%2*38,Math.floor(i/8)*78+22);g.rotate(Math.sin(i)*.45);g.fillText(symbols[i%symbols.length],0,0);g.restore()}
  }
  papers.set(item,c.toDataURL('image/jpeg',.85));c.width=c.height=0;return papers.get(item)
 }
 function customise(p,v=prefs(p)){
  const root=page('Customise',()=>details(p)),preview=make('div','mv-preview'),gallery=make('div','mv-gallery'),filters=make('div','mv-segment'),hint=make('p','','Only on this device. Your photo stays here.');
  preview.append(make('span','','Are we still on for tonight?'),make('span','','Yes, see you there!'));
  function render(){
   paintChat(preview,v);
   for(const b of gallery.children)b.setAttribute('aria-pressed',String(+b.dataset.index===v.style))
  }
  function fill(kind){
   gallery.replaceChildren();
   for(const [i,item] of collection.entries()){
    if(kind!=='All'&&item[0]!==kind)continue;
    const b=button(item[1],()=>{v.style=i;delete v.photo;render();preview.scrollIntoView({block:'nearest',behavior:'smooth'})},'mv-swatch');
    b.dataset.index=i;gallery.append(b);
    requestAnimationFrame(()=>{if(b.isConnected)b.style.backgroundImage='url('+backdrop(item)+')'})
   }
   for(const b of filters.children)b.setAttribute('aria-pressed',String(b.textContent===kind));render()
  }
  for(const kind of ['All',...new Set(collection.map(x=>x[0]))])filters.append(button(kind,()=>fill(kind)));
  const file=make('input');file.type='file';file.accept='image/*';file.hidden=true;
  file.onchange=async()=>{
   const f=file.files?.[0];file.value='';if(!f)return;
   try{
    if(f.size>25*1024*1024)throw Error();
    const image=new Image(),url=URL.createObjectURL(f);
    try{image.src=url;await image.decode()}finally{URL.revokeObjectURL(url)}
    if(root.isConnected)crop(p,image,v)
   }catch{hint.textContent='Choose a supported photo under 25 MB.';hint.scrollIntoView()}
  };
  const bar=make('div','mv-segment');
  bar.append(button('Your photo',()=>file.click()),button('Reset',()=>{delete v.style;delete v.photo;v.dim=.5;v.tone=v.font=0;dim.value=.5;render();chooseStyles()}));
  const dim=make('input');dim.type='range';dim.min='.28';dim.max='.85';dim.step='.01';dim.value=v.dim||.5;dim.oninput=()=>{v.dim=+dim.value;render()};
  const label=make('label','mv-range','Dim wallpaper');label.append(dim);
  const tone=make('div','mv-segment'),font=make('div','mv-segment');
  function chooseStyles(){
   for(const [key,group,choices] of [['tone',tone,['Blue','Jade','Rose','Iris']],['font',font,['System','Serif','Mono']]]){
    group.replaceChildren();
    choices.forEach((name,i)=>{
     const b=button(name,()=>{v[key]=i;render();chooseStyles()});
     b.setAttribute('aria-pressed',String(i===Number(v[key]||0)));if(key==='tone')b.style.borderBottomColor=tones[i];group.append(b)
    })
   }
  }
  chooseStyles();fill('All');
  root.append(preview,bar,file,label,tone,font,filters,gallery,hint,button('Save chat style',()=>{if(save(p,v))close()},'btn mv-sticky'))
 }
 function crop(p,image,v){
  const root=page('Adjust photo',()=>customise(p,v)),canvas=make('canvas','mv-crop'),ctx=canvas.getContext('2d');
  const m=$('#ms'),ratio=Math.max(.32,Math.min(2,m.clientWidth/Math.max(1,m.clientHeight)));
  canvas.width=Math.round(1300*Math.min(1,ratio));canvas.height=Math.round(canvas.width/ratio);
  const base=Math.max(canvas.width/image.naturalWidth,canvas.height/image.naturalHeight),touches=new Map();
  let x=0,y=0,z=1,raf=0;
  const zoom=make('input');zoom.type='range';zoom.min='1';zoom.max='5';zoom.step='.01';zoom.value='1';zoom.setAttribute('aria-label','Zoom');
  function paint(){
   raf=0;const w=image.naturalWidth*base*z,h=image.naturalHeight*base*z;
   const limit=(n,max)=>Math.max(-max,Math.min(n,max));
   x=limit(x,(w-canvas.width)/2);y=limit(y,(h-canvas.height)/2);
   ctx.drawImage(image,(canvas.width-w)/2+x,(canvas.height-h)/2+y,w,h)
  }
  function move(nx,ny,scale,ax=0,ay=0){
   const nz=Math.min(5,Math.max(1,scale));x=(x-ax)*nz/z+ax+nx;y=(y-ay)*nz/z+ay+ny;z=nz;zoom.value=z;
   if(!raf)raf=requestAnimationFrame(paint)
  }
  function point(e){const r=canvas.getBoundingClientRect();return [(e.clientX-r.left-r.width/2)*canvas.width/r.width,(e.clientY-r.top-r.height/2)*canvas.height/r.height]}
  function pair(){const [a,b=a]=touches.values();return [(a[0]+b[0])/2,(a[1]+b[1])/2,Math.max(1,Math.hypot(a[0]-b[0],a[1]-b[1]))]}
  canvas.onpointerdown=e=>{canvas.setPointerCapture(e.pointerId);touches.set(e.pointerId,point(e))};
  canvas.onpointermove=e=>{
   if(!touches.has(e.pointerId))return;
   const a=pair();touches.set(e.pointerId,point(e));const b=pair();move(b[0]-a[0],b[1]-a[1],z*b[2]/a[2],a[0],a[1])
  };
  canvas.onlostpointercapture=canvas.onpointerup=canvas.onpointercancel=e=>touches.delete(e.pointerId);
  zoom.oninput=()=>move(0,0,+zoom.value);
  root.append(canvas,make('p','','Drag to move. Pinch or use the slider to zoom.'),zoom,
   button('Apply photo',()=>{paint();delete v.style;v.photo=canvas.toDataURL('image/jpeg',.8);customise(p,v)},'btn'),
   button('Reset position',()=>{x=y=0;move(0,0,1)}));
  paint();dispose=()=>cancelAnimationFrame(raf)
 }
 return {chat,guest,share,expire}
})();
