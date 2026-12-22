'use strict';
// Offline test server. The provider, accounts and messages are simulated.
const {chromium,devices}=require('playwright'),assert=require('node:assert/strict'),path=require('node:path');
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROME_BIN||undefined,args:['--no-sandbox','--disable-gpu','--disable-dev-shm-usage']});
 const ctx=await browser.newContext({...devices['iPhone 13'],deviceScaleFactor:1,colorScheme:'dark',serviceWorkers:'block'});
 const page=await ctx.newPage();page.setDefaultTimeout(9000);
 const errors=[],calls=[];
 page.on('pageerror',e=>{console.error(e.stack);errors.push(e.message)});
 page.on('console',m=>{if(m.type()==='error')console.error(m.text().slice(0,150))});
 const self={id:1,username:'tulip',name:'Tulip',bio:'Artist',can_view:1,followers:35,following:19,joined:1713000000,phone_available:true,story_tip:1};
 const other={...self,id:2,username:'parth',name:'Parth',tk:'abcdabcdabcdabcd',body:'Hello!',sender_id:2,t:1713000001,mid:1};
 let signed=false,cleared=false,preview;
 const uploaded=[];
 const timestamp=Math.floor(Date.now()/1000);
 const alerts=[{...other,type:'follow',id:'8',t:timestamp,actor:2,r:timestamp},{id:'7',t:timestamp-10,type:'login_new',actor:0,system:{critical:true}}];
 await page.route('**/*',route=>{
  const req=route.request(),url=new URL(req.url()),a=url.searchParams.get('a');
  if(process.env.DEBUG_MV)console.log('request',url.pathname,a);
  if(url.origin!=='https://example.test')return route.abort();
  if(!a){
   const basename=path.basename(url.pathname)||'index.html';
   return /\.(js|css|html|json)$/.test(basename)?route.fulfill({path:path.join(__dirname,'..',basename)}):route.abort()
  }
  if(a==='img'&&preview)return route.fulfill({body:preview,contentType:'image/png'});
  if(a==='upload'){
   const body=req.postDataBuffer().toString('latin1');
   const album=/name="album"\r\n\r\n([a-f0-9]{32})/.exec(body)?.[1];
   const id=uploaded.length+10;
   const row={id,t:timestamp,s:1,body:'[[img:'+String(id).padStart(20,'0')+'.jpg:450x250]]',album};
   uploaded.push(row);return route.fulfill({json:row})
  }
  const data=req.postData()?JSON.parse(req.postData()):{};
  if(a==='notif_read'&&data.id==='7')alerts[1].r=timestamp;
  calls.push([a,data]);
  if(a==='signup')signed=true;
  if(a==='chat_pref'&&data.action==='clear')cleared=true;
  const result={
   me:{me:signed?self:null,last_id:0},auth_config:{phone_enabled:true,signup_enabled:true,reset_enabled:true,attach_enabled:true,consent_version:'v1',min_age:18,urls:{}},
   auth_user_check:{available:true},auth_otp_challenge:{challenge:'fixture'},auth_otp_send:{request_id:'request',resend_after:30,expires_in:300},auth_otp_verify:{grant:'grant',account:self},
   profile_preview:self,profile:self,sync:{msgs:[],unread:0,banners:[]},s_tray:[],p_config:{enabled:true,reels:true,images:true,image_bytes:5000000},p_music:{tracks:[]},p_tag_suggest:{people:[other]},
   notifs:alerts,notif_read:{nu:0},p_reel_search:{items:Array.from({length:40},(_,i)=>({...other,username:'parth'+i}))},search:[other],
   p_feed:{items:[],now:120},p_for_you:{items:[]},p_user:{items:[]},p_discover_start:{cursor:'fixture'},
   inbox:cleared?[]:[other],messages:{peer:other,can:'ok',msgs:[{id:1,t:1713000010,s:2,body:'Hello!'},...uploaded]},
   s_highlights:{items:[]}
  }[a]||{};
  return route.fulfill({json:result})
 });
 const go=async hash=>{await page.goto('https://example.test/'+hash);await page.waitForTimeout(300)};
 const click=s=>page.locator(s).first().click(),label=t=>page.getByText(t,{exact:true}).first().click();
 const snap=async name=>{if(process.env.SNAP)await page.screenshot({path:'/tmp/'+name+'.png'})};
 try{
  await go('#/u/tulip');await label('Follow');await label('Log in');await page.waitForSelector('#authuser');await snap('login');
  await click('#authforgot');await page.waitForSelector('#wiz-phone');await page.evaluate(()=>{window.mvAuthPow=async()=> '123'});
  await page.fill('#wiz-phone','9876543210');await click('#mv-wiz-next');await page.waitForSelector('.mv-otp-box');
  assert(calls.find(x=>x[0]==='auth_otp_send')[1].identify);
  await page.locator('.mv-otp-box').first().fill('123456');
  await page.waitForTimeout(150);
  if(await page.locator('#mv-wiz-next').textContent()==='Verify code')await click('#mv-wiz-next');
  await page.waitForSelector('#wiz-pass');assert((await page.innerText('.mv-auth-sub')).includes('@tulip'));
  await click('#mv-wiz-cancel');await click('#sw');await page.fill('#wiz-user','tulip');await click('#mv-wiz-next');await label('Skip for now');
  await page.fill('#wiz-name','Tulip');await page.fill('#wiz-dob','1999-05-23');await page.fill('#wiz-pass','fixture2026secure');await click('#mv-wiz-next');
  await page.check('#wiz-consent');await click('#mv-wiz-next');await page.waitForSelector('#shareprofile');
  const payload=calls.find(x=>x[0]==='signup')[1];assert(payload.skip_phone&&!payload.phone&&!payload.grant&&payload.consent);
  await page.waitForSelector('.mp-profile-tab');await label('Quotes');assert.equal(await page.locator('.mp-profile-tab[aria-pressed=true]').textContent(),'Quotes');
  await click('#shareprofile');await page.waitForFunction(()=>window.MVMatrix&&document.querySelector('.mv-code').width===1080);
  await label('✨');await snap('qr');
  await page.addScriptTag({url:'/profile-scan.js'});
  const decoded=await page.evaluate(()=>{const c=document.querySelector('.mv-code');return window.MVDecode(c.getContext('2d').getImageData(0,0,c.width,c.height).data,c.width,c.height)?.data});
  assert.equal(decoded,'https://example.test/#/u/tulip');await click('.mv-back');
  console.log('PASS guest, reset, optional signup, tabs, QR decode')
  await go('#/home');await page.waitForSelector('.mp-feed-tabs');const count=()=>calls.filter(x=>x[0]==='p_feed').length;
  const before=count();await click('#nav a[href="#/home"]');await page.waitForTimeout(550);assert(count()>before);await snap('home');
  await go('#/search');await page.fill('#si','parth');await page.waitForSelector('.mp-search-result-list>*');await page.evaluate(()=>document.querySelector('#list').scrollTop=500);await page.waitForTimeout(250);await snap('search');
  assert(await page.evaluate(()=>{const h=document.querySelector('.mv-search-head'),l=document.querySelector('#list');return l.scrollTop>100&&Math.abs(h.getBoundingClientRect().top-l.getBoundingClientRect().top)<2}));
  console.log('PASS refreshed home, sticky search');
  {
  const photo=await page.evaluate(()=>{const c=document.createElement('canvas');c.width=450;c.height=700;const g=c.getContext('2d');g.fillStyle='orange';g.fillRect(0,0,450,700);g.fillStyle='#55a';g.fillRect(0,0,450,250);return c.toDataURL().split(',')[1]});
  const files=Array.from({length:5},(_,i)=>({name:i+'.png',mimeType:'image/png',buffer:Buffer.from(photo,'base64')}));
  await go('#/home');await click('[data-mp-create]');await label('Post');await page.waitForSelector('.mp-composer-dialog');
  const d=page.locator('.mp-composer-dialog'),but=t=>d.getByRole('button',{name:t,exact:true}).click();
  await d.locator('input[type=file]').first().setInputFiles(files.slice(0,2));
  await page.waitForSelector('.ps-frame canvas');await page.waitForTimeout(250);await snap('pick');
  const header=await d.locator(':scope > header').boundingBox(),next=await d.locator('.ps-next').boundingBox(),back=await d.locator('.ps-back').boundingBox();
  assert(next.x>header.x+header.width*.66&&back.x<header.x+header.width*.25);
  await but('Next →');await but('Select slide 2');await but('Move earlier');await page.waitForSelector('.ps-frame canvas');await snap('studio');
  const toolbar=await d.locator('.ps-tools').boundingBox(),photoFrame=await d.locator('.ps-frame').boundingBox();
  assert(toolbar.y>=photoFrame.y+photoFrame.height-2);
  assert(await d.locator('.ps-tools').evaluate(el=>getComputedStyle(el).display==='grid'));
  await but('Ratio');await but('Portrait');await page.waitForTimeout(250);await snap('ratio');await but('Done');await page.waitForSelector('.ps-sheet',{state:'detached'});
  const canvas=page.locator('.ps-frame canvas');
  const box=await canvas.boundingBox(),x=box.x+box.width/2,y=box.y+box.height/2;
  const cdp=await ctx.newCDPSession(page);
  const touch=(type,arr)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:arr.map(([x,y],id)=>({x,y,id}))});
  await touch('touchStart',[[x-30,y],[x+30,y]]);
  await touch('touchMove',[[x-70,y+10],[x+70,y-10]]);
  await page.waitForSelector('.ps-grid');
  await touch('touchEnd',[]);await page.waitForSelector('.ps-grid',{state:'hidden'});
  await snap('pinch');
  await but('Filter');await but('Amber');await page.waitForTimeout(200);await snap('filters');
  const handle=await page.locator('.ps-handle').boundingBox();
  await touch('touchStart',[[160,handle.y+12]]);await touch('touchMove',[[160,handle.y+118]]);await touch('touchEnd',[]);
  await page.waitForSelector('.ps-sheet',{state:'detached'});
  await but('Filter');assert.equal(await d.getByRole('button',{name:'Amber',exact:true}).getAttribute('aria-pressed'),'true');await but('Cancel');
  await page.waitForSelector('.ps-sheet',{state:'detached'});
  await but('Edit');await but('Rotate right');await but('Flip horizontal');await but('Done');
  await but('Audio');await page.waitForSelector('.ps-tracks');await but('Cancel');
  await but('Text');await d.getByLabel('Text overlay').fill('Golden hour');await but('Done');
  await but('Next →');await page.waitForSelector('.mp-final-preview');await snap('details-photo');
  assert(await page.locator('.mp-final-preview img').first().evaluate(im=>im.naturalWidth/im.naturalHeight===.8));
  await but('Tag people');await click('.ps-tag-area img');await d.getByLabel('Find account').fill('parth');await but('@parth');await page.waitForSelector('.ps-pin');await snap('tags');await but('Done');await page.waitForSelector('.ps-sheet',{state:'detached'});
  await d.getByLabel('Caption',{exact:true}).fill('a new post');await but('Previous step');await page.waitForSelector('.ps-frame canvas');await but('Next →');assert.equal(await d.getByLabel('Caption',{exact:true}).inputValue(),'a new post');
  console.log('PASS picker, edits and cancel, tags and caption');
  console.log('PASS pinch, grid, sheet drag and output proportions');
  }
  await go('#/alerts');await page.waitForSelector('.mv-signin.unr');
  assert(await page.locator('.mv-signin').evaluate(el=>getComputedStyle(el).display==='flex'));
  await snap('alerts');
  assert(await page.evaluate(()=>document.querySelector('.nrow').getBoundingClientRect().top<document.querySelector('.mv-signin').getBoundingClientRect().top));
  await page.waitForSelector('.mv-signin.unr',{state:'detached'});assert.equal(alerts[1].r,timestamp);
  await go('#/alerts');await page.waitForSelector('.mv-signin');assert.equal(await page.locator('.mv-signin.unr').count(),0);
  console.log('PASS sign-in alert order, visible read and reload');
  await go('#/chat/'+other.tk);await click('.who');await snap('details');await label('Mute');await page.waitForSelector('text=Unmute');await click('.mv-options button');assert.equal(await page.locator('.mv-swatch').count(),20);await label('Aurora');await snap('walls');await label('Save chat style');await page.waitForSelector('#ms.mv-paper');
  await click('.who');await click('.mv-options button');
  const photo=await page.evaluate(()=>{const c=document.createElement('canvas');c.width=450;c.height=250;const g=c.getContext('2d');g.fillStyle='orange';g.fillRect(0,0,300,250);return c.toDataURL().split(',')[1]});
  await page.locator('.mv-detail input[type=file]').setInputFiles({name:'sample.png',mimeType:'image/png',buffer:Buffer.from(photo,'base64')});
  await page.waitForSelector('.mv-crop');await page.fill('input[aria-label=Zoom]','2');
  await label('Apply photo');await label('Save chat style');
  assert(await page.evaluate(()=>JSON.parse(localStorage.getItem('mv-style-v1:1:2')).photo.startsWith('data:image/jpeg')));
  console.log('PASS mute, wallpapers, custom crop');
  preview=Buffer.from(photo,'base64');
  const files=Array.from({length:5},(_,i)=>({name:i+'.png',mimeType:'image/png',buffer:preview}));
  for(const selector of ['#chatPhotos','#gifpick','#vm'])assert(await page.locator(selector).isVisible());
  await page.locator('#tx').fill('Hi');
  for(const selector of ['#chatPhotos','#gifpick','#vm','#at'])assert.equal(await page.locator(selector).isVisible(),false);
  assert(await page.locator('#sd').isVisible());await page.locator('#tx').fill('');
  // Focus the empty composer and tap once. Keep the system picker ahead of the review UI.
  await page.locator('#tx').focus();
  const pendingChooser=page.waitForEvent('filechooser');
  await page.locator('#chatPhotos').tap();const chooser=await pendingChooser;
  assert(chooser.isMultiple());assert.equal(await page.locator('.mv-send-gallery[open]').count(),0);
  await chooser.setFiles(files);
  const send=page.locator('.mv-send-button');
  await send.waitFor();await page.waitForFunction(()=>document.querySelector('.mv-send-gallery').getAnimations().length===0);
  const button=await send.boundingBox(),boxHeight=page.viewportSize().height;
  assert(button.y>boxHeight*.75&&button.y+button.height<=boxHeight);
  assert.equal(await send.textContent(),'Send 5');
  await snap('photo-review');
  assert.equal(await page.locator('.mv-send-grid button[aria-pressed=true]').count(),5);
  await click('.mv-send-gallery footer button');
  await page.waitForFunction(()=>document.querySelectorAll('.mv-album img[src*="a=img"]').length===4&&document.querySelectorAll('.mv-album-rest .pic img[src*="a=img"],.mv-album-rest img.pic[src*="a=img"]').length>=4);
  assert.equal(uploaded.length,5);assert(uploaded[0].album&&uploaded.every(x=>x.album===uploaded[0].album));
  await go('#/chat/'+other.tk);await page.waitForSelector('.mv-album[data-count="5"]');
  const album=await page.locator('.mv-album').boundingBox();
  assert(album.width<=205&&album.height<=191);
  assert.equal(await page.locator('.mv-album button').count(),4);assert.equal(await page.locator('.mv-album span').textContent(),'+1');
  await page.waitForFunction(()=>[...document.querySelectorAll('.mv-album img')].every(img=>img.naturalWidth>0));await snap('album');
  await click('.mv-album button');await page.waitForSelector('#vimg');await page.mouse.move(290,350);await page.mouse.down();await page.mouse.move(100,350,{steps:5});await page.mouse.up();
  assert.equal(await page.textContent('#vc'),'2 / 5');await click('#vx');await page.waitForSelector('.vwr',{state:'detached'});
  console.log('PASS typing controls, persisted 5-photo collage and horizontal swipe');
  await page.evaluate(()=>messageBanner([{...peer,id:3,mid:5,body:'Hello'}]));assert.equal(await page.locator('.mv-banner-close').count(),0);
  await page.waitForSelector('#mv-message-banner');await page.mouse.move(160,52);await page.mouse.down();await page.mouse.move(160,4,{steps:4});await page.mouse.up();
  await page.waitForSelector('#mv-message-banner',{state:'detached',timeout:2500});
  await go('#/chats');const box=await page.locator('[data-direct]').boundingBox();
  await page.mouse.move(280,box.y+20);await page.mouse.down();await page.mouse.move(150,box.y+20,{steps:8});await page.mouse.up();await click('.mv-delete');await click('#clear-yes');await page.waitForTimeout(240);assert(cleared);
  assert.deepEqual(errors,[]);console.log('PASS banner dismiss and confirmed delete')
 }catch(e){console.error(e);console.error((await page.locator('body').innerText()).slice(0,400),calls.slice(-10).map(x=>x[0]));throw e}
 finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});

