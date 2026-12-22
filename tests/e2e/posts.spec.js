const {test,expect}=require('@playwright/test');
const crypto=require('node:crypto');
const attempt=()=>crypto.randomBytes(16).toString('hex');
const password='Disposable!123';
const base='http://127.0.0.1:8765';
const networkFixture=(...args)=>require('node:child_process').execFileSync('php',[require('node:path').join(__dirname,'fixture.php'),...args],{encoding:'utf8'});
const networkStatus=()=>JSON.parse(networkFixture('reel-network-status'));
test.beforeEach(()=>{networkFixture('test-rate-boundary');networkFixture('reel-network-clear')});
const apiUrl=(a,params={})=>'/api.php?'+new URLSearchParams({a,...params});
const testAccountIds=new WeakMap();
async function req(ctx,a,{data,params={},status=200,headers={},accountHeader=true,multipart}={}){
 const options={headers:{'X-Req':'1',...headers}};
 // Test the actual authenticated account assertion. Cache only per test context;
 // explicitly bypass for negative missing-header tests.
 if(['login','signup','logout'].includes(a))testAccountIds.delete(ctx);
 if(accountHeader&&a.startsWith('p_')&&(data!==undefined||multipart||a==='p_reel_data_export')&&!Object.hasOwn(headers,'X-Posts-Account')){
  if(!testAccountIds.has(ctx)){const identity=await ctx.request.get('/api.php?a=me');const info=await identity.json();if(info.me?.id)testAccountIds.set(ctx,String(info.me.id));}
  if(testAccountIds.has(ctx))options.headers['X-Posts-Account']=testAccountIds.get(ctx);
 }
 const r=(data!==undefined||multipart)?await ctx.request.post(apiUrl(a,params),{...options,...(multipart?{multipart}:{data})}):await ctx.request.get(apiUrl(a,params),options);
 expect(r.status(),a+': '+(r.status()!==status?await r.text():'' )).toBe(status);
 return r;
}
async function account(browser,name){
 const ctx=await browser.newContext({baseURL:base});
 await req(ctx,'login',{data:{username:name,password}});
 return ctx;
}
const routedContexts=new WeakSet();
async function restrictExternal(ctx){
 if(routedContexts.has(ctx))return;routedContexts.add(ctx);
 try{await ctx.route('**/*',async r=>{try{if(new URL(r.request().url()).origin===base)await r.continue();else await r.abort()}catch(e){
 // Chromium may resolve a range/media request while an inner page route is
 // falling back. Only an already-resolved route is safe to ignore.
 if(!String(e?.message).includes('Route is already handled!'))throw e;
 }});}catch(e){routedContexts.delete(ctx);throw e;}
}
const post=(caption,extra={})=>({caption,client_key:attempt(),media:[],poll:[],audience:0,comments_mode:0,...extra});
let uiCookies=null;
async function uiLogin(page,reuse=true){
 await restrictExternal(page.context());if(reuse&&uiCookies){await page.context().addCookies(uiCookies);const current=await (await req(page.context(),'me')).json();if(current.me?.username==='e2e_owner'){await page.goto('/#/home');await expect(page.locator('.mp-home')).toBeVisible();uiCookies=await page.context().cookies();return}await page.context().clearCookies();uiCookies=null}await page.goto('/#/home');
 await page.locator('[name=username]').fill('e2e_owner');
 await page.locator('[name=password]').fill(password);
 await page.getByRole('button',{name:'Log in',exact:true}).click();
 await expect(page.locator('.mp-home')).toBeVisible();if(reuse)uiCookies=await page.context().cookies();
}
// Test the app's actual capability result once. A page crash or timeout
// remains a failure; only the explicit unsupported UI is a valid fallback.
async function timelineDecision(page,editor){
 const fallback=page.getByText(/Browser editing unavailable/);
 await expect.poll(async()=>await editor.isVisible()?'supported':await fallback.isVisible()?'unsupported':'pending',{timeout:15000}).not.toBe('pending');
 const supported=await editor.isVisible();
 console.log('REEL_CODEC_DECISION '+JSON.stringify({supported,browser:page.context().browser()?.browserType().name()}));
 return supported
}
// Structural axe checks, not full WCAG certification.
async function auditReelSurface(page,selector,name){
 if(!await page.evaluate(()=>!!window.axe))await page.addScriptTag({path:require.resolve('axe-core')});
 const violations=await page.evaluate(async selector=>(await axe.run(document.querySelector(selector),{runOnly:{type:'rule',values:['button-name','image-alt','aria-valid-attr','aria-valid-attr-value','aria-allowed-role','aria-hidden-focus','label']}})).violations.map(v=>({id:v.id,targets:v.nodes.map(n=>n.target)})),selector);
 expect(violations,name).toEqual([]);console.log('REEL_AXE '+name);
}
async function png(page){
 return Buffer.from(await page.evaluate(()=>{const c=document.createElement('canvas');c.width=64;c.height=64;const x=c.getContext('2d');x.fillStyle='#287961';x.fillRect(0,0,64,64);return c.toDataURL('image/png').split(',')[1]}),'base64');
}
test('real login, CSRF, session revocation and cross-account access',async({browser,page})=>{
 await uiLogin(page,false);const ctx=page.context();
 const me=await (await req(ctx,'me')).json();expect(me.me.username).toBe('e2e_owner');
 const cookies=await ctx.cookies();expect(cookies.find(c=>c.name==='gs_rt').httpOnly).toBe(true);
 expect(cookies.find(c=>c.name==='gs_rt').sameSite).toBe('Lax');
 await req(ctx,'p_config',{headers:{'X-Posts-Account':'9999'},status:409});
 await req(ctx,'p_reel_data_export',{accountHeader:false,status:409});
 await req(ctx,'p_reel_data_export',{headers:{'X-Posts-Account':'9999'},status:409});
 const exportResponse=await req(ctx,'p_reel_data_export',{params:{section:'preferences'}});expect(exportResponse.headers()['cache-control']).toContain('no-store');expect(await exportResponse.json()).toMatchObject({section:'preferences',next_offset:null});
 await req(ctx,'p_reel_data_export',{params:{section:'preferences',user_id:'9999'},status:400});
 await req(ctx,'p_create',{data:post('Missing header must not publish'),accountHeader:false,status:409});
 await req(ctx,'p_create',{data:post('Stale header must not publish'),headers:{'X-Posts-Account':'9999'},status:409});
 await req(ctx,'p_config',{headers:{'Sec-Fetch-Site':'cross-site'},status:403});
 await req(ctx,'p_config',{data:{},status:405});
 await req(ctx,'p_create',{data:post('CSRF denied'),headers:{'X-Req':'0'},status:403});
 const outsider=await account(browser,'e2e_outsider');
 try{
  const bytes=await png(page);
  const upload=await (await req(ctx,'p_up',{multipart:{media:{name:'photo.png',mimeType:'image/png',buffer:bytes}}})).json();
  await req(outsider,'p_create',{data:post('Foreign stage',{media:[{token:upload.token,alt:'test'}]}),status:409});
  const data=post('Private HTTP fixture',{audience:3,place:'Mayuric fixture Jaipur',media:[{token:upload.token,alt:'Fixture image'}]});
  const created=await (await req(ctx,'p_create',{data})).json();
  const meta=await (await req(ctx,'p_get',{params:{pk:created.pk}})).json();
  expect(meta.media[0].lqip).toMatch(/^data:image\/png;base64,[A-Za-z0-9+/]+=*$/);
  expect(meta.media[0].lqip.length).toBeLessThanOrEqual(600);
  const dims=await page.evaluate(async value=>{const im=new Image();im.src=value;await im.decode();return [im.naturalWidth,im.naturalHeight]},meta.media[0].lqip);
  expect(dims).toEqual([12,12]);
  await req(ctx,'p_edit',{data:{pk:created.pk,sensitive:true}});
  expect((await (await req(ctx,'p_get',{params:{pk:created.pk}})).json()).media[0].lqip).toBeNull();
  await req(ctx,'p_edit',{data:{pk:created.pk,sensitive:false}});
  const url={pk:created.pk,pos:0,v:'feed'};
  const media=await req(ctx,'p_media',{params:url});
  expect(media.headers()['cache-control']).toContain('no-store');expect(media.headers()['cross-origin-resource-policy']).toBe('same-origin');
  expect((await media.body()).length).toBeGreaterThan(0);
  await req(outsider,'p_get',{params:{pk:created.pk},status:404});expect((await (await req(outsider,'p_preview',{params:{keys:created.pk}})).json()).items).toEqual([]);
  await req(outsider,'p_media',{params:url,status:404});
  const receipt=await (await req(outsider,'p_publish_status',{params:{client_key:data.client_key}})).json();expect(receipt.committed).toBe(false);
  await req(ctx,'p_edit',{data:{...data,pk:created.pk,audience:0}});
  await req(outsider,'p_media',{params:url});const preview=(await (await req(outsider,'p_preview',{params:{keys:created.pk}})).json()).items[0];expect(preview.username).toBe('e2e_owner');expect(Number(preview.thumb_pos)).toBe(0);expect(preview.caption).toBe('Private HTTP fixture');expect((await (await req(outsider,'p_places',{params:{q:'fixture Jaipur'}})).json()).items).toContain('Mayuric fixture Jaipur');await req(ctx,'p_edit',{data:{pk:created.pk,sensitive:true}});const sensitive=(await (await req(outsider,'p_preview',{params:{keys:created.pk}})).json()).items[0];expect(sensitive.pk).toBe(created.pk);expect(sensitive.thumb_pos).toBeNull();expect(sensitive.caption).toBeNull();await req(ctx,'p_edit',{data:{...data,pk:created.pk,audience:3,sensitive:false}});
  await req(outsider,'p_media',{params:url,status:404});
  const queueName='mpqueue:'+me.me.id;const queued={action:'p_save',data:{pk:created.pk,on:true},stamp:attempt()};await page.evaluate(({name,item})=>localStorage.setItem(name,JSON.stringify([item])),{name:queueName,item:queued});const old=await ctx.cookies();await req(ctx,'logout',{data:{}});
  const stale=await browser.newContext({baseURL:base});try{await stale.addCookies(old);await req(stale,'p_config',{status:401})}finally{await stale.close()}
  await page.evaluate(()=>api('inbox').catch(()=>{})).catch(()=>{});await expect(page.getByRole('button',{name:'Log in',exact:true})).toBeVisible();expect(await page.evaluate(name=>JSON.parse(localStorage.getItem(name)||'[]'),queueName)).toEqual([queued]);await uiLogin(page,false);await expect.poll(()=>page.evaluate(name=>JSON.parse(localStorage.getItem(name)||'[]').length,queueName)).toBe(0);expect(!!(await (await req(ctx,'p_get',{params:{pk:created.pk}})).json()).saved).toBe(true);
 }finally{await outsider.close()}
});
test('real responsive viewer, sensitive reveal, keyboard and accessibility',async({page})=>{
 await uiLogin(page);const ctx=page.context(),bytes=await png(page),slides=[];
 for(let i=0;i<2;i++){const r=await (await req(ctx,'p_up',{multipart:{media:{name:'slide.png',mimeType:'image/png',buffer:bytes}}})).json();slides.push({token:r.token,alt:'Image '+(i+1),media_caption:'Media note '+(i+1),tags:['e2e_owner']})}
 const marker='<img src=x onerror=alert(123)> browser fixture';
 const r=await (await req(ctx,'p_create',{data:post(marker,{sensitive:true,media:slides})})).json();
 await page.goto('/#/p/'+r.pk);const viewer=page.locator('.mp-post-viewer');
 await expect(viewer.locator('.mp-feed-card')).toBeVisible();
 await expect(viewer.locator('.mp-caption-body')).toHaveText(marker);
 await expect(viewer.locator('img[src="x"]')).toHaveCount(0);const sensitiveCard=await (await req(ctx,'p_get',{params:{pk:r.pk}})).json();expect(sensitiveCard.media.every(m=>m.media_caption===null&&!m.tags.length)).toBe(true);
 const carousel=viewer.locator('.mp-carousel');
 await expect(carousel).toHaveAttribute('aria-hidden','true');
 await expect(carousel.locator('img[src]')).toHaveCount(0);
 await viewer.getByRole('button',{name:'Sensitive content · Show'}).click();
 await expect(carousel).not.toHaveAttribute('aria-hidden','true');
 await expect(carousel.locator('img[src]')).toHaveCount(2);
 await expect.poll(()=>carousel.locator('img').first().evaluate(x=>x.complete&&x.naturalWidth>0)).toBe(true);
 await viewer.getByRole('button',{name:'Next media'}).click();
 await expect(viewer.locator('.mp-slide-count')).toHaveText('2 / 2');
 await carousel.focus();await carousel.press('Home');await expect(viewer.locator('.mp-slide-count')).toHaveText('1 / 2');
 if((page.viewportSize()?.width||0)>=1000)expect(await viewer.locator('.mp-split-card').evaluate(el=>getComputedStyle(el).display)).toBe('grid');
 for(const width of [320,390,768,1280]){
  await page.setViewportSize({width,height:800});
  await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2)).toBe(true);
 }
 await page.addScriptTag({path:require.resolve('axe-core')});
 const violations=await page.evaluate(async()=> (await axe.run(document.querySelector('.mp-post-viewer'),{runOnly:{type:'rule',values:['button-name','image-alt','aria-valid-attr','aria-valid-attr-value','aria-allowed-role']}})).violations);
 expect(violations).toEqual([]);await req(ctx,'p_edit',{data:{pk:r.pk,sensitive:false}});await page.reload();await expect(viewer.locator('.mp-media-caption')).toHaveText('Media note 1');await viewer.getByRole('button',{name:'Next media'}).click();await expect(viewer.locator('.mp-media-caption')).toHaveText('Media note 2');await expect(viewer.locator('.mp-media-tag')).toHaveAttribute('href','#/u/e2e_owner');await viewer.getByRole('button',{name:'Remove tag e2e_owner'}).click();await expect(viewer.locator('.mp-media-tag')).toHaveCount(0);const updated=await (await req(ctx,'p_get',{params:{pk:r.pk}})).json();expect(updated.media[0].tags).toEqual(['e2e_owner']);expect(updated.media[1].tags).toEqual([]);
});
test('actual upload, lost acknowledgement, IndexedDB reload and retry',async({page})=>{
 page.on('pageerror',e=>console.log('E2E_PAGE_ERROR '+e.name+': '+e.message));
 page.on('console',m=>{if(['warning','error'].includes(m.type()))console.log('E2E_BROWSER '+m.type()+' '+m.text().slice(0,500))});
 await uiLogin(page);const ctx=page.context(),bytes=await png(page);
 await page.getByRole('button',{name:'Create',exact:true}).click();await page.getByRole('dialog',{name:'Create',exact:true}).getByRole('button',{name:'Post',exact:true}).click();
 const dialog=page.locator('.mp-composer-dialog');await expect(dialog).toBeVisible();
 const caption='E2E recovery '+attempt();
 await dialog.locator('input[type=file]').first().setInputFiles({name:'photo.png',mimeType:'image/png',buffer:bytes});
 await expect(dialog.locator('.mp-slide-edit')).toHaveCount(1);await expect(dialog.locator('.mp-compose-frame img')).toBeVisible();await dialog.getByRole('button',{name:'Next →',exact:true}).click();await expect(dialog.getByRole('heading',{name:'Edit post'})).toBeVisible();await dialog.getByRole('button',{name:'Next →',exact:true}).click();await dialog.getByLabel('Caption',{exact:true}).fill(caption);
 // Intercept at the actual application fetch acknowledgement boundary rather
 // than Playwright route.fetch/abort, which behaved differently in WebKit.
 // The original fetch still makes the real authenticated HTTP request.
 await page.evaluate(()=>{
  const native=window.fetch.bind(window);
  window.__e2ePublishAck=null;
  window.fetch=async(input,options)=>{
   const url=new URL(typeof input==='string'?input:input.url,location.href);
   if(url.origin!==location.origin||url.pathname!=='/api.php'||url.searchParams.get('a')!=='p_create'||options?.method!=='POST')return native(input,options);
   const response=await native(input,options),body=await response.clone().json();
   window.__e2ePublishAck={status:response.status,receipt:body,attemptKey:JSON.parse(options.body).client_key};
   if(response.ok)throw new TypeError('E2E simulated lost publishing acknowledgement');
   return response;
  };
 });
 await dialog.getByRole('button',{name:'Share',exact:true}).click();
 const pending=page.locator('.mp-publish-card');
 try{await expect(pending).toBeVisible()}catch(e){
  console.log('E2E_COMPOSER_STATE '+JSON.stringify(await page.evaluate(()=>({open:!!document.querySelector('dialog[open]'),footer:document.querySelector('.mp-composer-footer')?.innerText,button:document.querySelector('.mp-composer-footer button')?.disabled,home:!!document.querySelector('.mp-home'),online:navigator.onLine,toast:document.querySelector('#toast')?.innerText}))));
  throw e;
 }
 try{await expect.poll(()=>page.evaluate(()=>window.__e2ePublishAck?.receipt?.pk||'')).toMatch(/^[A-Za-z0-9]{11}$/)}catch(e){
  console.log('E2E_PUBLISH_STATE '+JSON.stringify(await page.evaluate(()=>({pending:document.querySelector('.mp-publish-state')?.innerText,locks:typeof navigator.locks?.request,online:navigator.onLine,httpStatus:window.__e2ePublishAck?.status}))));
  throw e;
 }
 const {receipt,attemptKey,status:ackStatus}=await page.evaluate(()=>window.__e2ePublishAck);
 expect(ackStatus).toBe(200);
 const committed=await (await req(ctx,'p_publish_status',{params:{client_key:attemptKey}})).json();
 expect(committed.committed).toBe(true);expect(committed.pk).toBe(receipt.pk);
 await expect(pending.getByRole('button',{name:'Retry',exact:true})).toBeVisible();
 await page.reload();await expect(pending).toBeVisible();
 await expect(pending).toContainText('Unfinished post');
 await expect(pending.locator('img.mp-publish-preview')).toBeVisible();
 await expect.poll(()=>pending.locator('img.mp-publish-preview').evaluate(im=>im.complete&&im.naturalWidth>0)).toBe(true);
 // Real browser offline mode. No request is allowed to complete while offline.
 await ctx.setOffline(true);await pending.getByRole('button',{name:'Retry',exact:true}).click();
 await expect(pending).toContainText('Waiting for connection');
 await ctx.setOffline(false);
 await expect(pending).toHaveCount(0);
 const status=await (await req(ctx,'p_publish_status',{params:{client_key:attemptKey}})).json();
 expect(status.pk).toBe(receipt.pk);expect(status.committed).toBe(true);
 const feed=await (await req(ctx,'p_feed')).json();expect(feed.items.filter(x=>x.pk===receipt.pk)).toHaveLength(1);
});

test('real signup, remember-cookie rehydration and cancellation fence',async({browser,page})=>{
 await restrictExternal(page.context());await page.goto('/#/home');
 await page.getByRole('button',{name:'Create new account'}).click();
 const username='e2e_new_'+attempt().slice(0,8);
 await page.locator('#wiz-user').fill(username);
 await page.getByRole('button',{name:'Continue',exact:true}).click();
 const phone='9'+String(crypto.randomInt(0,1000000000)).padStart(9,'0');
 await page.locator('#wiz-phone').fill(phone);await page.getByRole('button',{name:'Send code',exact:true}).click();
 await expect(page.locator('.mv-otp-box').first()).toBeVisible({timeout:30000});
 const otpLog=require('node:path').join(process.env.RUNNER_TEMP,'mayuric-private','otp-test.log');
 const otp=JSON.parse(require('node:fs').readFileSync(otpLog,'utf8').trim().split('\n').reverse().find(line=>JSON.parse(line).phone==='+91'+phone)).code;
 await page.locator('.mv-otp-box').first().fill(otp);
 await expect(page.locator('#wiz-name')).toBeVisible();await page.locator('#wiz-name').fill('Disposable New User');await page.locator('#wiz-dob').fill('1995-05-01');await page.locator('#wiz-pass').fill(password);
 await page.getByRole('button',{name:'Continue',exact:true}).click();await page.locator('#wiz-consent').check();
 await page.getByRole('button',{name:'Create account',exact:true}).click();await expect(page.locator('.mp-home')).toBeVisible();
 const ctx=page.context(),remember=(await ctx.cookies()).filter(c=>c.name==='gs_rt');
 expect(remember).toHaveLength(1);
 const restored=await browser.newContext({baseURL:base});
 try{
  await restored.addCookies(remember);expect((await (await req(restored,'me')).json()).me.username).toBe(username);
  const data=post('Cancelled browser attempt');
  expect((await (await req(restored,'p_publish_cancel',{data:{client_key:data.client_key}})).json()).state).toBe('cancelled');
  await req(restored,'p_create',{data,status:409});
  // A verified reset invalidates both the original browser and remember-cookie session.
  const recovery=await browser.newContext({baseURL:base});
  try{
   const page2=await recovery.newPage();await restrictExternal(recovery);await page2.goto('/#/home');
   await page2.getByRole('button',{name:'Forgot password?'}).click();await page2.locator('#wiz-phone').fill(phone);
   // Resend cooldown is global for the number. Move the disposable test request outside the window.
   networkFixture('auth-otp-age',phone);
   await page2.getByRole('button',{name:'Send code',exact:true}).click();
   await expect(page2.locator('.mv-otp-box').first()).toBeVisible({timeout:30000});
   const resetOtp=JSON.parse(require('node:fs').readFileSync(otpLog,'utf8').trim().split('\n').reverse().find(line=>JSON.parse(line).phone==='+91'+phone)).code;
   const wrong=resetOtp==='000000'?'111111':'000000';
   await page2.locator('.mv-otp-box').first().fill(wrong);await expect(page2.locator('#mv-wiz-status')).toContainText('4 tries left');
   await page2.locator('.mv-otp-box').first().fill(resetOtp);await expect(page2.locator('#wiz-pass')).toBeVisible();
   await expect(page2.locator('.mv-auth-sub')).toContainText('@'+username);await page2.locator('#wiz-pass').fill('Replacement!456');await page2.getByRole('button',{name:'Reset password'}).click();await expect(page2.locator('.mp-home')).toBeVisible();
   await req(ctx,'p_config',{status:401});await req(restored,'p_config',{status:401});
   await req(recovery,'logout',{data:{}});await req(recovery,'login',{data:{username:'+91'+phone,password:'Replacement!456'}});
   expect((await (await req(recovery,'me')).json()).me.username).toBe(username);
  }finally{await recovery.close()}
 }finally{await restored.close()}
});
test('Chromium actual network throttling and usable feed',async({page,browserName})=>{
 test.skip(browserName!=='chromium','CDP network emulation is Chromium-only; other engines run offline recovery');
 await uiLogin(page);
 const cdp=await page.context().newCDPSession(page);
 try{
  await cdp.send('Network.enable');
  await cdp.send('Network.emulateNetworkConditions',{offline:false,latency:250,downloadThroughput:150000,uploadThroughput:75000,connectionType:'cellular4g'});
  const m=await page.evaluate(async()=>{const start=performance.now();const r=await fetch('api.php?a=p_feed',{cache:'no-store',credentials:'same-origin'});const data=await r.json();return {status:r.status,ms:performance.now()-start,count:data.items.length}});
  expect(m.status).toBe(200);expect(m.count).toBeLessThanOrEqual(12);expect(m.ms).toBeGreaterThanOrEqual(100);
  console.log('BROWSER_BENCH slow4g '+JSON.stringify(m));
  await expect(page.getByRole('button',{name:'Refresh feed'})).toHaveCount(0);await page.reload();
  await expect(page.locator('.mp-home')).toBeVisible();
  await expect(page.locator('.mp-home .mp-items')).not.toHaveAttribute('aria-busy','true');
 }finally{await cdp.send('Network.emulateNetworkConditions',{offline:false,latency:0,downloadThroughput:-1,uploadThroughput:-1});await cdp.detach()}
});

test('offline poll and comment recovery, account reports and comment notification links',async({browser,page})=>{
 await uiLogin(page);const ctx=page.context(),owner=await account(browser,'e2e_follower');
 try{
  const created=await (await req(owner,'p_create',{data:post('Offline poll '+attempt(),{poll:['First choice','Second choice']})})).json();
  await page.goto('/#/p/'+created.pk);const card=page.locator('.mp-post-viewer .mp-card');await expect(card).toBeVisible();
  await ctx.setOffline(true);
  try{
   await card.getByRole('button',{name:'First choice',exact:true}).click();
   await expect(card.getByRole('button',{name:/First choice/})).toHaveAttribute('aria-pressed','true');
   await card.getByRole('button',{name:'Comments',exact:true}).click();
   const dialog=page.getByRole('dialog',{name:'Comments'});await expect(dialog).toBeVisible();
   const body='Offline comment '+attempt();await dialog.getByRole('textbox',{name:'Write a comment'}).fill(body);
   await dialog.getByRole('button',{name:'Send',exact:true}).click();
   await expect(dialog.locator('.mp-queued-comment')).toContainText(body);
   await ctx.setOffline(false);
   await expect.poll(async()=>{const res=await (await req(owner,'p_cmt_list',{params:{pk:created.pk}})).json();return res.items.filter(x=>x.body===body).length}).toBe(1);
   await expect(dialog.locator('.mp-queued-comment')).toHaveCount(0);
   const items=(await (await req(owner,'p_cmt_list',{params:{pk:created.pk}})).json()).items;
   const id=items.find(x=>x.body===body).id;
   const me=(await (await req(ctx,'p_get',{params:{pk:created.pk}})).json());expect(me.vote).toBe(0);
   require('node:child_process').execFileSync('php',[require('node:path').join(__dirname,'fixture.php'),'seed-reactions',created.pk],{stdio:'pipe'});
   const alerts=await (await req(owner,'notifs')).json();
   const groups=alerts.filter(n=>n.type==='plike'&&n.data===created.pk);
   expect(groups).toHaveLength(1);expect(Number(groups[0].mpOthers)).toBe(82);
   const n=alerts.find(n=>n.type==='pcomment'&&n.data===created.pk);
   expect(n.comment_id).toBe(String(id));
   const secondBody='Second exact event '+attempt();await req(ctx,'p_cmt_add',{data:{pk:created.pk,parent:0,body:secondBody,client_key:attempt()}});const secondId=(await (await req(owner,'p_cmt_list',{params:{pk:created.pk}})).json()).items.find(x=>x.body===secondBody).id;const both=(await (await req(owner,'notifs')).json()).filter(x=>x.type==='pcomment'&&x.data===created.pk);expect(both.map(x=>x.comment_id).sort()).toEqual([String(id),String(secondId)].sort());await req(ctx,'p_cmt_del',{data:{pk:created.pk,comment:secondId}});const remaining=(await (await req(owner,'notifs')).json()).filter(x=>x.type==='pcomment'&&x.data===created.pk);expect(remaining.map(x=>x.comment_id)).toEqual([String(id)]);
   const ownerPage=await owner.newPage();await restrictExternal(owner);
   await ownerPage.goto('/#/p/'+created.pk+'/'+id);
   await expect(ownerPage.getByRole('dialog',{name:'Comments'})).toContainText(body);
   await req(ctx,'p_account_report',{data:{username:'e2e_follower',reason:'spam'}});
   await req(ctx,'p_account_report',{data:{username:'e2e_owner',reason:'spam'},status:404});
  }finally{await ctx.setOffline(false)}
 }finally{await owner.close()}
});

// Exercise the new conditional edit and tombstone replay on a real loaded thread.
test('loaded comment can be edited and deleted offline then reconciled',async({browser,page})=>{
 await uiLogin(page);const ctx=page.context(),owner=await account(browser,'e2e_follower');
 try{
  const created=await (await req(owner,'p_create',{data:post('Offline mutation '+attempt())})).json();
  const body='Original '+attempt(),edited='Edited '+attempt();await req(ctx,'p_cmt_add',{data:{pk:created.pk,parent:0,body,client_key:attempt()}});
  await page.goto('/#/p/'+created.pk);const card=page.locator('.mp-post-viewer .mp-card');await expect(card).toBeVisible();await card.getByRole('button',{name:'Comments',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'Comments'}),row=dialog.locator('.mp-comment').filter({hasText:body});await expect(row).toBeVisible();
  await ctx.setOffline(true);await row.getByRole('button',{name:'Edit',exact:true}).click();await dialog.locator('.mp-comment textarea').fill(edited);await dialog.getByRole('button',{name:'Save edit',exact:true}).click();await expect(dialog).toContainText('Edit queued');
  await ctx.setOffline(false);await expect.poll(async()=>{const x=await (await req(owner,'p_cmt_list',{params:{pk:created.pk}})).json();return x.items.some(v=>v.body===edited)}).toBe(true);
  const editedRow=dialog.locator('.mp-comment').filter({hasText:edited});await expect(editedRow.getByRole('button',{name:'Delete',exact:true})).toBeVisible();
  await ctx.setOffline(true);await editedRow.getByRole('button',{name:'Delete',exact:true}).click();await expect(dialog).toContainText('Comment deletion queued');
  await ctx.setOffline(false);await expect.poll(async()=>{const x=await (await req(owner,'p_cmt_list',{params:{pk:created.pk}})).json();return x.items.length}).toBe(0);await expect(dialog).toContainText('No comments yet');
 }finally{await ctx.setOffline(false);await owner.close()}
});

test('offline comment pin replacement and unpin reconcile with the server',async({page})=>{
 await uiLogin(page);const ctx=page.context(),created=await (await req(ctx,'p_create',{data:post('Offline pin '+attempt())})).json();const bodyA='First root '+attempt(),bodyB='Second root '+attempt();for(const body of [bodyA,bodyB])await req(ctx,'p_cmt_add',{data:{pk:created.pk,parent:0,body,client_key:attempt()}});
 await page.goto('/#/p/'+created.pk);await page.getByRole('button',{name:'Comments',exact:true}).click();const dialog=page.getByRole('dialog',{name:'Comments'}),a=dialog.locator('.mp-thread-row').filter({hasText:bodyA}),b=dialog.locator('.mp-thread-row').filter({hasText:bodyB});await expect(a).toBeVisible();await expect(b).toBeVisible();
 try{await ctx.setOffline(true);await a.getByRole('button',{name:'Pin',exact:true}).click();await expect(a.getByRole('button',{name:'Unpin',exact:true})).toBeVisible();await b.getByRole('button',{name:'Pin',exact:true}).click();await expect(b.getByRole('button',{name:'Unpin',exact:true})).toBeVisible();await expect(a.getByRole('button',{name:'Pin',exact:true})).toBeVisible();await ctx.setOffline(false);await expect.poll(async()=>{const x=await (await req(ctx,'p_cmt_list',{params:{pk:created.pk,sort:'top'}})).json();return x.items.filter(z=>Number(z.pinned)).map(z=>z.body)}).toEqual([bodyB]);await expect(b.getByRole('button',{name:'Unpin',exact:true})).toBeVisible();await ctx.setOffline(true);await b.getByRole('button',{name:'Unpin',exact:true}).click();await expect(b.getByRole('button',{name:'Pin',exact:true})).toBeVisible();await ctx.setOffline(false);await expect.poll(async()=>{const x=await (await req(ctx,'p_cmt_list',{params:{pk:created.pk,sort:'top'}})).json();return x.items.filter(z=>Number(z.pinned)).length}).toBe(0)}finally{await ctx.setOffline(false)}
});

test('completed voice recording survives reload and can be discarded',async({page},testInfo)=>{
 test.skip(testInfo.project.name!=='chromium','Synthetic audio MediaRecorder exercised on desktop Chromium');
 await uiLogin(page);const ctx=page.context();await req(ctx,'p_voice_policy',{data:{enabled:true}});const created=await (await req(ctx,'p_create',{data:post('Voice recovery '+attempt())})).json();
 await page.addInitScript(()=>{if(!navigator.mediaDevices||!window.AudioContext)return;Object.defineProperty(navigator.mediaDevices,'getUserMedia',{configurable:true,value:async()=>{const audio=new AudioContext(),destination=audio.createMediaStreamDestination(),tone=audio.createOscillator();tone.connect(destination);tone.start();await audio.resume();const track=destination.stream.getAudioTracks()[0],stop=track.stop.bind(track);track.stop=()=>{stop();try{tone.stop()}catch{}audio.close().catch(()=>{})};return destination.stream}})});
 try{await page.goto('/#/p/'+created.pk);await page.reload();await page.getByRole('button',{name:'Comments',exact:true}).click();let dialog=page.getByRole('dialog',{name:'Comments'});const recorder=dialog.locator('.mp-voice-record');await expect(recorder.getByRole('button',{name:'Record voice'})).toBeEnabled();await recorder.getByRole('button',{name:'Record voice'}).click();await expect(recorder).toContainText('Recording · 1s');await recorder.getByRole('button',{name:'Stop',exact:true}).click();await expect(recorder).toContainText('Recording saved on this device');await expect(recorder.getByRole('button',{name:'Send voice'})).toBeEnabled();await page.reload();await page.getByRole('button',{name:'Comments',exact:true}).click();dialog=page.getByRole('dialog',{name:'Comments'});await expect(dialog.locator('.mp-voice-record')).toContainText('Saved recording · ready to retry');await expect(dialog.locator('.mp-voice-record audio')).toBeVisible();await dialog.locator('.mp-voice-record').getByRole('button',{name:'Discard',exact:true}).click();await expect(dialog.getByRole('button',{name:'Record voice'})).toBeEnabled();await page.reload();await page.getByRole('button',{name:'Comments',exact:true}).click();await expect(page.getByRole('dialog',{name:'Comments'}).getByRole('button',{name:'Record voice'})).toBeEnabled()}finally{await req(ctx,'p_voice_policy',{data:{enabled:false}})}
});

test('explicit offline voice send reconnects across tabs and replays lost acknowledgement once',async({page},testInfo)=>{
 test.skip(testInfo.project.name!=='chromium','Synthetic audio fixture on Chromium');await uiLogin(page);const ctx=page.context();await req(ctx,'p_voice_policy',{data:{enabled:true}});const created=await (await req(ctx,'p_create',{data:post('Voice sync '+attempt())})).json();const accountId=(await (await req(ctx,'me')).json()).me.id;
 const {execFileSync}=require('node:child_process'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');const dir=fs.mkdtempSync(path.join(os.tmpdir(),'mv-voice-'));const audio=path.join(dir,'voice.webm');let other,uploads=0;
 try{execFileSync('ffmpeg',['-v','error','-f','lavfi','-i','sine=frequency=440:duration=1','-c:a','libopus','-y',audio]);const bytes=Array.from(fs.readFileSync(audio));await page.goto('/#/p/'+created.pk);
 await page.evaluate(async({bytes,pk,accountId,key})=>{const db=await new Promise((ok,no)=>{const r=indexedDB.open('mayuric-post-drafts',1);r.onupgradeneeded=()=>r.result.createObjectStore('drafts');r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error)});await new Promise((ok,no)=>{const t=db.transaction('drafts','readwrite');t.objectStore('drafts').put({pk,key,parent:0,created:Date.now(),bytes:new Uint8Array(bytes).buffer,mime:'audio/webm',state:'draft'},'voice:'+accountId);t.oncomplete=ok;t.onerror=no});db.close()},{bytes,pk:created.pk,accountId,key:attempt()});
 await page.getByRole('button',{name:'Comments',exact:true}).click();const sheet=page.getByRole('dialog',{name:'Comments'});await expect(sheet.locator('.mp-voice-record')).toContainText('Saved recording · ready to retry');
 await ctx.route('**/api.php?a=p_voice_add',async route=>{uploads++;const response=await route.fetch();if(uploads===1){expect(response.ok()).toBe(true);await route.fulfill({status:503,contentType:'application/json',body:'{"error":"Lost acknowledgement"}'})}else await route.fulfill({response})});
 await ctx.setOffline(true);await sheet.getByRole('button',{name:'Send voice',exact:true}).click();await expect(sheet.locator('.mp-voice-record')).toContainText('Voice queued');expect(uploads).toBe(0);await ctx.setOffline(false);other=await ctx.newPage();await other.goto('/#/home');await expect.poll(()=>uploads,{timeout:20000}).toBe(2);
 await expect.poll(async()=>{const r=await (await req(ctx,'p_cmt_list',{params:{pk:created.pk}})).json();return r.items.filter(x=>x.voice).length}).toBe(1);await expect(sheet.getByRole('button',{name:'Record voice'})).toBeEnabled({timeout:15000});expect(uploads).toBe(2);
 }finally{await ctx.setOffline(false);await other?.close();await req(ctx,'p_voice_policy',{data:{enabled:false}});fs.rmSync(dir,{recursive:true,force:true})}
});

 test('three-step composer retains selected media and caption across navigation',async({page})=>{
  await uiLogin(page);await expect(page.locator('.mp-top-alerts')).toBeVisible();await page.getByRole('button',{name:'Create',exact:true}).click();await page.getByRole('dialog',{name:'Create',exact:true}).getByRole('button',{name:'Post',exact:true}).click();const dialog=page.locator('.mp-composer-dialog');await expect(dialog).toBeVisible();const bytes=await png(page);await dialog.locator('input[type=file]').first().setInputFiles([{name:'a.png',mimeType:'image/png',buffer:bytes},{name:'b.png',mimeType:'image/png',buffer:bytes}]);await expect(dialog.locator('.mp-slide-edit')).toHaveCount(2);await expect(dialog.getByRole('button',{name:'Remove slide 1'})).toBeVisible();await expect(dialog.getByRole('button',{name:/Move ›|‹ Move/})).toHaveCount(0);await expect(dialog.getByRole('button',{name:'Select slide 1'})).toHaveAttribute('aria-pressed','true');await dialog.getByRole('button',{name:'Next →',exact:true}).click();await dialog.getByRole('button',{name:'Select slide 2'}).click();await expect(dialog.getByRole('button',{name:'Select slide 2'})).toHaveAttribute('aria-pressed','true');
  const action=async name=>{
   await dialog.getByRole('button',{name,exact:true}).click();
   if(name==='Done'||name==='Cancel')await expect(dialog.locator('.ps-sheet')).toHaveCount(0)
  };
  await expect(dialog.getByLabel('Alt text')).toHaveCount(0);
  await expect(dialog.getByLabel('Media caption')).toHaveCount(0);
  await action('Move earlier');await expect(dialog.locator('.ps-frame canvas')).toBeVisible();
  await action('Ratio');await action('Portrait');await action('Done');
  await action('Edit');await action('Rotate right');await action('Flip horizontal');
  await expect(dialog.getByRole('button',{name:'Flip horizontal'})).toHaveAttribute('aria-pressed','true');
  await action('Done');await action('Filter');await action('Amber');await action('Cancel');
  await action('Filter');await expect(dialog.getByRole('button',{name:'Normal',exact:true})).toHaveAttribute('aria-pressed','true');await action('Done');
  await action('Text');await dialog.getByLabel('Text overlay').fill('Sunset');await action('Done');
  await action('Next →');await action('Tag people');
  await dialog.locator('.ps-tag-area img').click();await dialog.getByLabel('Find account').fill('e2e_owner');
  await action('@e2e_owner');await expect(dialog.locator('.ps-pin')).toHaveCount(1);await action('Done');
  await action('Tag people');await expect(dialog.locator('.ps-pin')).toHaveText('@e2e_owner');await action('Cancel');
  await action('Previous step');
  await dialog.getByRole('button',{name:'Next →',exact:true}).click();await expect(dialog.getByRole('button',{name:'Share',exact:true})).toBeVisible();await dialog.getByLabel('Caption',{exact:true}).fill('Draft persists');await dialog.getByRole('button',{name:'Previous step'}).click();await expect(dialog.getByRole('heading',{name:'Edit post'})).toBeVisible();await dialog.getByRole('button',{name:'Next →',exact:true}).click();await expect(dialog.getByLabel('Caption',{exact:true})).toHaveValue('Draft persists');await expect(dialog.locator('.mp-final-preview .mp-compose-frame')).toHaveCount(2);await expect(page.locator('.mp-publish-card')).toHaveCount(0);
 });

test('home plus beside brand opens unified post and story menu',async({page})=>{
 await uiLogin(page);const header=page.locator('#list .hh');const plus=header.getByRole('button',{name:'Create',exact:true});await expect(plus).toBeVisible();
 await expect(header.getByRole('button',{name:'Add story',exact:true})).toHaveCount(0);
 expect(await header.locator('.logo2 + .mp-top-create').count()).toBe(1);
 await expect(header.getByRole('link',{name:/Notifications/})).toBeVisible();
 await plus.click();const menu=page.getByRole('dialog',{name:'Create',exact:true});await expect(menu.getByRole('button',{name:'Post',exact:true})).toBeVisible();await menu.getByRole('button',{name:'Story',exact:true}).click();
 await expect(page.locator('#scomp')).toBeVisible();await expect(page.locator('#scomp').getByRole('heading',{name:'Create story'})).toBeVisible();await page.locator('#scomp').getByRole('button',{name:'Close',exact:true}).click();
 await expect(plus).toBeVisible();await plus.click();await menu.getByRole('button',{name:'Post',exact:true}).click();await expect(page.locator('.mp-composer-dialog')).toBeVisible();
});

 test('create plus is restricted to Home header across primary navigation',async({page})=>{
  await uiLogin(page);const top=page.locator('#list .hh .mp-top-create'),nav=page.locator('#nav');await expect(top).toBeVisible();await expect(nav.locator('[data-mp-create],.mp-nav')).toHaveCount(0);await expect(nav.locator('a')).toHaveText(['Home','Chats','Search','Profile']);
  for(const route of ['chats','search','alerts','me']){if(route==='alerts')await page.locator('.mp-top-alerts').click();else await nav.locator('a[href="#/'+route+'"]').click();await expect(page).toHaveURL(new RegExp('#/'+route+'$'));await expect(nav.locator('a')).toHaveText(['Home','Chats','Search','Profile']);await expect(nav.locator('[data-mp-create],.mp-nav')).toHaveCount(0);await expect(page.locator('[data-mp-create]')).toHaveCount(0);await nav.locator('a[href="#/home"]').click();await expect(top).toBeVisible();await expect(top).toHaveCount(1);await expect(nav.locator('[data-mp-create],.mp-nav')).toHaveCount(0);}
 });

 test('core navigation hides a stale injected create button',async({page})=>{await uiLogin(page);await page.evaluate(()=>{const b=document.createElement('button');b.className='mp-nav';b.dataset.mpCreate='1';b.textContent='+';document.querySelector('#nav').append(b)});await expect(page.locator('#nav .mp-nav')).toBeHidden();await expect(page.locator('#nav a')).toHaveText(['Home','Chats','Search','Profile']);});

test('feed card uses compact header, outline actions and visible reaction list',async({page,browser})=>{await uiLogin(page);const other=await account(browser,'e2e_follower');try{const created=await (await req(other,'p_create',{data:post('Compact feed '+attempt())})).json();await req(page.context(),'p_react',{data:{pk:created.pk,emoji:1}});await page.goto('/#/p/'+created.pk);const card=page.locator('.mp-post-viewer .mp-feed-card[data-pk="'+created.pk+'"]');await expect(card).toBeVisible();await expect(card.locator('.mp-post-header .mp-post-options')).toBeVisible();await expect(card.locator('.mp-card-actions .mp-like-action svg')).toBeVisible();await expect(card.getByRole('button',{name:'View reactions'})).toBeVisible();await card.getByRole('button',{name:'View reactions'}).click();await expect(page.getByRole('dialog',{name:'Reactions'})).toContainText('e2e_owner');}finally{await other.close()}});

 test('profile settings and continuous grid viewer',async({page})=>{await uiLogin(page);const ctx=page.context();const first=await (await req(ctx,'p_create',{data:post('Profile first '+attempt())})).json();const second=await (await req(ctx,'p_create',{data:post('Profile second '+attempt())})).json();await page.goto('/#/me');await expect(page.locator('.mp-profile-info')).toBeVisible();await expect(page.getByRole('button',{name:'Share profile'})).toBeVisible();await expect(page.locator('#mp-post-count')).not.toHaveText('—');await page.getByRole('button',{name:'Settings',exact:true}).click();const settings=page.getByRole('dialog',{name:'Settings and activity'});await expect(settings.getByRole('button',{name:'Saved'})).toBeVisible();await settings.getByRole('button',{name:'Saved'}).click();const saved=page.getByRole('dialog',{name:'Saved',exact:true});await expect(saved).toHaveClass(/mp-settings-page/);await expect(saved.getByRole('button',{name:'New collection'})).toBeVisible();await saved.getByRole('button',{name:'Back'}).click();await expect(settings).toBeVisible();await settings.getByRole('button',{name:'Back',exact:true}).click();await expect(settings).toHaveCount(0);await page.locator('.mp-tile[href="#/p/'+second.pk+'"]').click();await expect(page.locator('.mp-continuous-viewer .mp-feed-card[data-pk="'+second.pk+'"]')).toBeVisible();await expect(page.locator('.mp-continuous-viewer .mp-feed-card[data-pk="'+first.pk+'"]')).toBeAttached();await expect(page.locator('.mp-viewer-nav')).toHaveCount(0);});
 test('comments keep input focus and dismiss through drag handle',async({page})=>{await uiLogin(page);const ctx=page.context(),created=await (await req(ctx,'p_create',{data:post('Comment UX '+attempt())})).json();await page.goto('/#/p/'+created.pk);await page.getByRole('button',{name:'Comments',exact:true}).click();const sheet=page.getByRole('dialog',{name:'Comments'}),input=sheet.getByRole('textbox',{name:'Write a comment'});await expect(sheet).toBeVisible();await expect(sheet.locator('[aria-label="Close Comments"]')).toBeHidden();if((page.viewportSize()?.width||0)<=620)await expect.poll(async()=>Math.abs((await sheet.boundingBox()).width-page.viewportSize().width)).toBeLessThan(2);await expect(sheet.getByRole('button',{name:'GIF',exact:true})).toBeVisible();await input.fill('New comment '+attempt());const body=await input.inputValue();await sheet.getByRole('button',{name:'Send',exact:true}).click();await expect(sheet.locator('.mp-comments')).toContainText(body);const row=sheet.locator('.mp-thread-row').filter({hasText:body});await expect(row).toBeVisible();await expect.poll(async()=> (await row.boundingBox()).height).toBeLessThan(170);await expect(input).toBeFocused();await expect(input).toHaveValue('');const handle=sheet.getByRole('button',{name:'Dismiss sheet'});await input.blur();const box=await handle.boundingBox();await page.mouse.move(box.x+box.width/2,box.y+box.height/2);await page.mouse.down();await page.mouse.move(box.x+box.width/2,box.y+box.height/2+160,{steps:12});await page.mouse.up();await expect(sheet).toHaveCount(0);});

test('same-account tabs converge on direct interactions and offline desired state',async({page})=>{
 await uiLogin(page);const ctx=page.context();const created=await (await req(ctx,'p_create',{data:post('Cross tab '+attempt(),{poll:['One','Two']})})).json();const other=await ctx.newPage();try{
 await Promise.all([page.goto('/#/p/'+created.pk),other.goto('/#/p/'+created.pk)]);const first=page.locator('.mp-post-viewer .mp-card'),second=other.locator('.mp-post-viewer .mp-card');await expect(first).toBeVisible();await expect(second).toBeVisible();await first.getByRole('button',{name:'Like',exact:true}).click();await expect(second.getByRole('button',{name:'Like',exact:true})).toHaveAttribute('aria-pressed','true');await second.getByRole('button',{name:'Save',exact:true}).click();await expect(first.getByRole('button',{name:'Unsave',exact:true})).toBeVisible();
 await ctx.setOffline(true);await first.getByRole('button',{name:'Like',exact:true}).click();await expect(second.getByRole('button',{name:'Like',exact:true})).toHaveAttribute('aria-pressed','false');await second.getByRole('button',{name:'Like',exact:true}).click();await expect(first.getByRole('button',{name:'Like',exact:true})).toHaveAttribute('aria-pressed','true');await ctx.setOffline(false);await expect.poll(async()=>Number((await (await req(ctx,'p_get',{params:{pk:created.pk}})).json()).reaction)).toBe(1);
 await first.getByRole('button',{name:'Two',exact:true}).click();await expect.poll(async()=>Number((await (await req(ctx,'p_get',{params:{pk:created.pk}})).json()).vote)).toBe(1);await expect(first.getByRole('button',{name:/^Two/})).toHaveAttribute('aria-pressed','true');await expect(second.getByRole('button',{name:/^Two/})).toHaveAttribute('aria-pressed','true');
 await first.getByRole('button',{name:'Comments',exact:true}).click();await second.getByRole('button',{name:'Comments',exact:true}).click();const a=page.getByRole('dialog',{name:'Comments'}),b=other.getByRole('dialog',{name:'Comments'}),body='Cross tab comment '+attempt();await a.getByRole('textbox',{name:'Write a comment'}).fill(body);await a.getByRole('button',{name:'Send',exact:true}).click();await expect(b.getByText(body,{exact:true})).toBeVisible();const ar=a.locator('.mp-thread-row').filter({hasText:body}),br=b.locator('.mp-thread-row').filter({hasText:body});await expect(ar).toBeVisible();await expect(a.getByRole('textbox',{name:'Write a comment'})).toHaveValue('');const commentId=await ar.getAttribute('data-comment-id');const geometry=async()=>a.evaluate(el=>({top:el.getBoundingClientRect().top,height:el.getBoundingClientRect().height}));await a.getByRole('textbox',{name:'Write a comment'}).focus();const focusedGeometry=await geometry();await ar.getByRole('button',{name:'Like comment'}).focus();const blurredGeometry=await geometry();expect(Math.abs(focusedGeometry.top-blurredGeometry.top),'Comment sheet must not jump when focus transfers').toBeLessThanOrEqual(1);expect(Math.abs(focusedGeometry.height-blurredGeometry.height)).toBeLessThanOrEqual(1);await a.getByRole('textbox',{name:'Write a comment'}).focus();await ctx.setOffline(true);await ar.getByRole('button',{name:'Like comment'}).click();expect(commentId).toMatch(/^\d+$/);const queuedLike=({pk,comment})=>Object.keys(localStorage).filter(k=>k.startsWith('mpqueue:')).flatMap(k=>JSON.parse(localStorage.getItem(k)||'[]')).some(x=>!x.failed&&x.action==='p_cmt_like'&&x.data.pk===pk&&String(x.data.comment)===comment&&x.data.on===true);await expect.poll(()=>page.evaluate(queuedLike,{pk:created.pk,comment:commentId}),{message:'Origin tab must durably enqueue the offline comment like'}).toBe(true);await expect.poll(()=>other.evaluate(queuedLike,{pk:created.pk,comment:commentId}),{message:'Receiving tab must see the same queued comment like'}).toBe(true);await expect(ar.getByRole('button',{name:'Like comment'})).toHaveAttribute('aria-pressed','true');await expect(br.getByRole('button',{name:'Like comment'})).toHaveAttribute('aria-pressed','true');await ar.getByRole('button',{name:'Pin',exact:true}).click();await expect(br.getByRole('button',{name:'Unpin',exact:true})).toBeVisible();await ctx.setOffline(false);await expect.poll(async()=>{const r=await (await req(ctx,'p_cmt_list',{params:{pk:created.pk}})).json();const item=r.items.find(x=>x.body===body);return [Number(item.liked),Number(item.pinned)]}).toEqual([1,1]);
 }finally{await ctx.setOffline(false);await other.close()}
});
test('inline replies expand and collapse without leaving parent comments',async({page})=>{
 await uiLogin(page);const ctx=page.context(),created=await (await req(ctx,'p_create',{data:post('Inline replies '+attempt())})).json();
 await req(ctx,'p_cmt_add',{data:{pk:created.pk,body:'Parent comment',parent:0,client_key:attempt()}});
 const list=await (await req(ctx,'p_cmt_list',{params:{pk:created.pk,parent:0}})).json(),parent=list.items[0].id;
 for(let i=1;i<=3;i++)await req(ctx,'p_cmt_add',{data:{pk:created.pk,body:'Inline reply '+i,parent,client_key:attempt()}});
 await page.goto('/#/p/'+created.pk);await page.getByRole('button',{name:'Comments',exact:true}).click();const sheet=page.getByRole('dialog',{name:'Comments'});
 await expect(sheet.getByText('Parent comment',{exact:true})).toBeVisible();
 const toggle=sheet.getByRole('button',{name:'View 3 replies',exact:true});await toggle.click();
 await expect(sheet.getByText('Inline reply 1',{exact:true})).toBeVisible();
 await expect(sheet.getByText('Parent comment',{exact:true})).toBeVisible();
 await sheet.getByRole('button',{name:'Hide replies',exact:true}).click();
 await expect(sheet.getByText('Inline reply 1',{exact:true})).toBeHidden();
});
test('nested replies retain immediate parent and open from deep link',async({page})=>{
 const fixture=mode=>require('node:child_process').execFileSync('php',[require('node:path').join(__dirname,'fixture.php'),mode]);fixture('nested-enable');
 try{await uiLogin(page);const ctx=page.context(),created=await (await req(ctx,'p_create',{data:post('Nested browser '+attempt())})).json();const add=async(parent,body)=>{await req(ctx,'p_cmt_add',{data:{pk:created.pk,parent,body,client_key:attempt()}});return (await (await req(ctx,'p_cmt_list',{params:{pk:created.pk,parent}})).json()).items.find(x=>x.body===body).id};const root=await add(0,'Nested root'),child=await add(root,'Nested child');await page.goto('/#/p/'+created.pk);await page.getByRole('button',{name:'Comments',exact:true}).click();const sheet=page.getByRole('dialog',{name:'Comments'});await sheet.getByRole('button',{name:'View 1 reply',exact:true}).click();const row=sheet.locator('.mp-thread-row').filter({hasText:'Nested child'});await row.getByRole('button',{name:'Reply',exact:true}).click();const body='Nested grandchild '+attempt();await sheet.getByRole('textbox',{name:'Write a comment'}).fill(body);await sheet.getByRole('button',{name:'Send',exact:true}).click();await expect(sheet.getByText(body,{exact:true})).toBeVisible();const children=(await (await req(ctx,'p_cmt_list',{params:{pk:created.pk,parent:child}})).json()).items;const grand=children.find(x=>x.body===body);expect(Number(grand.depth)).toBe(2);await page.goto('/#/p/'+created.pk+'/'+grand.id);await expect(page.getByRole('dialog',{name:'Comments'})).toContainText(body)}finally{fixture('nested-disable')}
});
test('share sheet has searchable recipient grid and no visible cross',async({page})=>{await uiLogin(page);const ctx=page.context(),created=await (await req(ctx,'p_create',{data:post('Share UX '+attempt())})).json();await page.goto('/#/p/'+created.pk);await page.getByRole('button',{name:'Share',exact:true}).click();const sheet=page.getByRole('dialog',{name:'Share post'});await expect(sheet).toBeVisible();await expect(sheet.locator('[aria-label="Close Share post"]')).toBeHidden();await expect(sheet.getByRole('searchbox',{name:'Search chats'})).toBeVisible();await expect(sheet.getByRole('button',{name:'Copy link'})).toBeVisible();if((page.viewportSize()?.width||0)<=620)await expect.poll(async()=>Math.abs((await sheet.boundingBox()).width-page.viewportSize().width)).toBeLessThan(2);await sheet.getByRole('button',{name:'Dismiss sheet'}).click();await expect(sheet).toHaveCount(0)});

test('post alerts expose separate profile and post destinations',async({page})=>{
 await uiLogin(page);const markup=await page.evaluate(()=>window.MVPosts.notif({type:'plike',data:'AbC12345678',username:'e2e_follower',name:'Follower',avatar:'',post_thumb_pos:0,t:Math.floor(Date.now()/1000),r:1}));await page.evaluate(html=>{const host=document.createElement('div');host.id='notif-test-fixture';host.innerHTML=html;document.body.append(host)},markup);const row=page.locator('#notif-test-fixture .mp-post-notif');await expect(row.locator('.mp-notif-profile')).toHaveAttribute('href','#/u/e2e_follower');await expect(row.locator('.mp-notif-name')).toHaveAttribute('href','#/u/e2e_follower');await expect(row.locator('.mp-notif-open')).toHaveAttribute('href','#/p/AbC12345678');
});
test('Extracted Reel runtime modules load and missing viewer fails visibly',async({page})=>{
 try{networkFixture('reels-enable');await uiLogin(page);
  const modules=()=>page.evaluate(()=>[window.MVReelPlayer,window.MVReelViewer,window.MVReelStudio].map(m=>!!m&&Object.isFrozen(m)));
  expect(await modules()).toEqual([true,true,true]);
  // Inject the missing module state in the current document, rather than relying
  // on WebKit reload/cache interception. The actual app route guard must run.
  expect(await page.evaluate(()=>Reflect.deleteProperty(window,'MVReelViewer'))).toBe(true);
  expect(await modules()).toEqual([true,false,true]);
  await page.locator('#nav a[href="#/reels"]').click();
  await expect(page.getByRole('status').filter({hasText:'Reels unavailable. Refresh the app'})).toBeVisible();
  await expect(page.locator('.mp-reels')).toHaveCount(0);
  await page.reload();await expect(page.locator('.mp-reels')).toBeVisible();expect(await modules()).toEqual([true,true,true]);
  await page.goto('/#/home');await expect(page.locator('.mp-home')).toBeVisible();await expect(page.locator('.mp-reel-video')).toHaveCount(0);
 }finally{networkFixture('reels-disable')}
});

test('Reels feature gate is disabled on a clean install',async({page})=>{
 await uiLogin(page);const cfg=await (await req(page.context(),'p_config')).json();expect(cfg.reels).toBe(false);await req(page.context(),'p_reels_recent',{status:503});await req(page.context(),'p_reels_start',{data:{},status:503});await expect(page.locator('#nav a[href="#/reels"]')).toHaveCount(0);
});


test('authorized public Reel media cache validates ranges, revocation and account isolation',async({browser,page})=>{
 const {execFileSync}=require('node:child_process'),path=require('node:path'),fs=require('node:fs'),os=require('node:os');
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'mv-cache-'));let owner,viewer;
 try{
  networkFixture('reels-enable');networkFixture('reel-cache-mode','disabled');
  owner=await account(browser,'e2e_owner');viewer=await account(browser,'e2e_follower');
  const ownerId=(await (await req(owner,'me')).json()).me.id,viewerId=(await (await req(viewer,'me')).json()).me.id;
  await page.goto('/');const filename=path.join(tmp,'fixture.mp4');
  execFileSync('ffmpeg',['-hide_banner','-loglevel','error','-f','lavfi','-i','testsrc2=s=320x480:r=24:d=2','-c:v','libx264','-pix_fmt','yuv420p','-movflags','+faststart','-y',filename]);
  const bytes=fs.readFileSync(filename),poster=await png(page);
  const up=await (await req(owner,'p_up',{multipart:{media:{name:'fixture.mp4',mimeType:'video/mp4',buffer:bytes},poster:{name:'poster.png',mimeType:'image/png',buffer:poster}}})).json();
  const p=await (await req(owner,'p_create',{data:post('Cache public Reel fixture',{media:[{token:up.token,alt:'Cache test'}]})})).json();
  const params={pk:p.pk,pos:0,v:'feed',reel:1,account:viewerId};
  let r=await req(viewer,'p_media',{params,headers:{Range:'bytes=0-31'},status:206});expect(r.headers()['cache-control']).toContain('no-store');expect(r.headers().etag).toBeUndefined();expect(r.headers()['x-sendfile']).toBeUndefined();expect(r.headers()['x-litespeed-location']).toBeUndefined();
  r=await req(viewer,'p_media',{params,headers:{Range:'bytes=-32'},status:206});expect(await r.body()).toEqual(bytes.subarray(-32));expect(r.headers()['content-range']).toBe('bytes '+(bytes.length-32)+'-'+(bytes.length-1)+'/'+bytes.length);
  r=await req(viewer,'p_media',{params,headers:{Range:'bytes='+(bytes.length-32)+'-'},status:206});expect(await r.body()).toEqual(bytes.subarray(-32));
  await req(viewer,'p_media',{params,headers:{Range:'bytes=0-1,4-5'},status:416});
  networkFixture('reel-cache-mode','enabled');
  r=await req(viewer,'p_media',{params});expect(r.headers()['cache-control']).toBe('private, max-age=120');const etag=r.headers().etag;expect(etag).toMatch(/^"[a-f0-9]{64}"$/);expect(await r.body()).toEqual(bytes);
  r=await req(viewer,'p_media',{params,headers:{'If-None-Match':'W/'+etag},status:304});expect(r.headers().etag).toBe(etag);expect((await r.body()).length).toBe(0);
  r=await req(viewer,'p_media',{params,headers:{Range:'bytes=0-31','If-Range':etag},status:206});expect(r.headers()['content-range']).toBe('bytes 0-31/'+bytes.length);expect(await r.body()).toEqual(bytes.subarray(0,32));
  r=await req(viewer,'p_media',{params,headers:{Range:'bytes=0-31','If-Range':'"stale"'}});expect(await r.body()).toEqual(bytes);
  r=await req(viewer,'p_media',{params,headers:{Range:'bytes='+bytes.length+'-'},status:416});expect(r.headers()['content-range']).toBe('bytes */'+bytes.length);expect(r.headers()['cache-control']).toContain('no-store');
  r=await req(viewer,'p_media',{params,headers:{Range:'bytes=-0'},status:416});expect(r.headers()['cache-control']).toContain('no-store');
  r=await req(owner,'p_media',{params:{...params,account:ownerId},headers:{'If-None-Match':etag}});expect(r.headers().etag).not.toBe(etag);
  await req(owner,'p_media',{params,headers:{'If-None-Match':etag},status:404});
  r=await req(viewer,'p_media',{params:{pk:p.pk,pos:0,account:viewerId},headers:{'If-None-Match':etag}});expect(r.headers()['cache-control']).toContain('no-store');expect(r.headers().etag).toBeUndefined();
  r=await req(viewer,'p_media',{params:{...params,v:'thumb'}});expect(r.headers()['cache-control']).toContain('no-store');
  networkFixture('reel-cache-mode','zero');r=await req(viewer,'p_media',{params,headers:{'If-None-Match':etag}});expect(r.headers()['cache-control']).toContain('no-store');expect(r.headers().etag).toBeUndefined();
  networkFixture('reel-cache-mode','enabled');
  await req(owner,'p_edit',{data:{pk:p.pk,audience:3}});
  for(const headers of [{'If-None-Match':etag},{Range:'bytes=0-31','If-Range':etag},{'If-None-Match':'*'}]){r=await req(viewer,'p_media',{params,headers,status:404});expect(r.headers()['cache-control']).toContain('no-store');expect(r.headers().etag).toBeUndefined()}
  r=await req(owner,'p_media',{params:{pk:p.pk,pos:0,account:ownerId}});expect(r.headers()['cache-control']).toContain('no-store');
 }finally{networkFixture('reel-cache-mode','disabled');networkFixture('reels-disable');if(viewer)await viewer.close();if(owner)await owner.close();fs.rmSync(tmp,{recursive:true,force:true})}
});

test('enabled Reels uses public single video, private gate and playback controls',async({page,browser})=>{
 const {execFileSync}=require('node:child_process'),path=require('node:path'),fs=require('node:fs'),os=require('node:os');const fixture=mode=>execFileSync('php',[path.join(__dirname,'fixture.php'),mode]);const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'mv-reel-'));let other;try{fixture('reels-enable');fixture('reel-meta-disable');await uiLogin(page);const ctx=page.context();other=await account(browser,'e2e_follower');const filename=path.join(tmp,'fixture.mp4');execFileSync('ffmpeg',['-hide_banner','-loglevel','error','-f','lavfi','-i','testsrc2=s=720x1280:r=24:d=2','-c:v','libx264','-preset','ultrafast','-crf','12','-pix_fmt','yuv420p','-movflags','+faststart','-y',filename]);const poster=await png(page);const upload=async()=> (await (await req(other,'p_up',{multipart:{media:{name:'fixture.mp4',mimeType:'video/mp4',buffer:fs.readFileSync(filename)},poster:{name:'poster.png',mimeType:'image/png',buffer:poster}}})).json()).token;const visible=await (await req(other,'p_create',{data:post('Public reel fixture',{allow_remix:true,media:[{token:await upload(),alt:'Blue fixture'}]})})).json();const hidden=await (await req(other,'p_create',{data:post('Private reel fixture',{audience:3,media:[{token:await upload(),alt:'Private fixture'}]})})).json();const sources=async(pk)=> (await (await req(ctx,'p_reel_sources',{params:{pk}})).json()).qualities;expect(await sources(visible.pk)).toEqual(['original']);const tool=path.join(__dirname,'../../tools/reel-variants.php'),env={...process.env,MV_APP_DIR:path.join(process.env.RUNNER_TEMP,'mayuric-web'),MV_EXPECT_DB:'mayuric_e2e'};const capabilities=JSON.parse(execFileSync('php',[tool,'--check-capabilities'],{env,timeout:30000}));expect(capabilities).toMatchObject({renderer_configured:true,avc_aac:true,faststart:true,variants_configured:true,asr_configured:true});const generated=JSON.parse(execFileSync('php',[tool,'--generate',visible.pk],{env,timeout:90000}));expect(generated.qualities).toContain('low');expect(await sources(visible.pk)).toContain('low');const batch=JSON.parse(execFileSync('php',[tool,'--run-batch','1'],{env,timeout:90000}));expect(batch.scanned).toBeLessThanOrEqual(50);expect(batch.jobs).toBeLessThanOrEqual(1);expect(batch.failures).toBe(0);await req(ctx,'p_reel_sources',{params:{pk:hidden.pk},status:404});await req(ctx,'p_reel_get',{params:{pk:hidden.pk},status:404});await req(other,'p_reel_get',{params:{pk:hidden.pk},status:404});await req(ctx,'p_reel_get',{params:{pk:'bad'},status:404});expect((await (await req(ctx,'p_reel_get',{params:{pk:visible.pk}})).json()).pk).toBe(visible.pk);fixture('reel-meta-enable');const checkpoint=execFileSync('php',[path.join(__dirname,'fixture.php'),'reel-meta-checkpoint',visible.pk]).toString().trim();const backfill=JSON.parse(execFileSync('php',[path.join(__dirname,'../../tools/reel-backfill-meta.php'),checkpoint],{env,timeout:30000}));expect(backfill.scanned).toBeGreaterThanOrEqual(1);expect(backfill.scanned).toBe(backfill.written+backfill.skipped);const viewer=(await (await req(ctx,'me')).json()).me.id;const card=(await (await req(ctx,'p_reels_recent')).json()).items.find(x=>x.pk===visible.pk);expect(card.reel_sources).toMatchObject({duration_ms:2000,width:720,height:1280,moov_first:true});expect(card.reel_sources.qualities).toContain('low');expect(card.reel_sources.url).toContain('&account='+viewer+'&reel=1');await req(ctx,'p_media',{params:{pk:visible.pk,pos:0,reel:1,account:viewer}});await req(ctx,'p_media',{params:{pk:visible.pk,pos:0,reel:1},status:404});const original=await req(ctx,'p_media',{params:{pk:visible.pk,pos:0}}),low=await req(ctx,'p_media',{params:{pk:visible.pk,pos:0,quality:'low'}});expect((await low.body()).length).toBeLessThan((await original.body()).length);expect(low.headers()['cache-control']).toContain('no-store');const partial=await req(ctx,'p_media',{params:{pk:visible.pk,pos:0,quality:'low'},headers:{Range:'bytes=0-31'},status:206});expect(partial.headers()['content-range']).toMatch(/^bytes 0-31\//);expect(await partial.body()).toEqual((await low.body()).subarray(0,32));await req(ctx,'p_media',{params:{pk:visible.pk,pos:0,quality:'low',account:'9999999'},status:404});await req(ctx,'p_media',{params:{pk:visible.pk,pos:0,quality:'../bad'},status:404});await req(ctx,'p_media',{params:{pk:hidden.pk,pos:0,quality:'low'},status:404});const recent=await (await req(ctx,'p_reels_recent')).json();expect(recent.items.some(x=>x.pk===visible.pk)).toBe(true);expect(recent.items.some(x=>x.pk===hidden.pk)).toBe(false);await req(ctx,'p_media',{params:{pk:hidden.pk,pos:0},status:404});await page.reload();await expect(page.locator('#nav a[href="#/reels"]')).toBeVisible();networkFixture('reel-network-arm','stale');let agedCursor;try{await page.locator('#nav a[href="#/reels"]').click();await expect.poll(()=>networkStatus().restarted===true,{message:'Real client must restart a server-aged discovery cursor'}).toBe(true);await expect(page.locator('.mp-reel').first()).toBeVisible();agedCursor=networkStatus().agedCursor;expect(agedCursor).toMatch(/^[a-f0-9]{32}:\d{1,3}$/)}finally{networkFixture('reel-network-clear')}const staleResponse=await req(ctx,'p_reels',{params:{cursor:agedCursor},status:404});expect((await staleResponse.json()).code).toBe('stale_feed');const reel=page.locator('.mp-reel').filter({hasText:'Public reel fixture'});await expect(page.locator('.mp-reel-scroll [data-pk="'+visible.pk+'"]').first()).toBeAttached();await expect.poll(()=>page.locator('.mp-reel:not(.mp-reel-end)').count()).toBeLessThanOrEqual(7);
 await page.goto('/#/reels/'+visible.pk);await expect(page.locator('.mp-reel').first()).toHaveAttribute('data-pk',visible.pk);await expect(reel.getByRole('slider',{name:'Seek reel'})).toBeAttached();await expect(reel.getByRole('button',{name:/Play reel|Pause reel/})).toBeAttached();await expect(reel.getByRole('button',{name:'Reel options'})).toBeAttached();const player=reel.locator('video');const cover=reel.locator('.mp-reel-first-frame');await expect(cover).toHaveAttribute('aria-hidden','true');await expect(reel.locator('.mp-reel-poster')).toHaveAttribute('src',/v=thumb.*reel=1/);await expect(player).toHaveAttribute('src',/reel=1/);await expect.poll(()=>player.evaluate(v=>JSON.stringify({ready:v.readyState>=2,state:v.readyState,network:v.networkState,mediaError:v.error?.code??null,h264:v.canPlayType('video/mp4; codecs="avc1.42E01E"')})),{message:'Public Reel must decode in the real browser'}).toContain('"ready":true');await expect(reel).toHaveClass(/mp-reel-frame-ready/);await expect(cover).toHaveCSS('opacity','0');if(await player.evaluate(v=>v.paused))await reel.getByRole('button',{name:'Play reel',exact:true}).click();await expect.poll(()=>player.evaluate(v=>v.paused)).toBe(false);
 const rect=await player.boundingBox();if(!rect)throw Error('Reel player unavailable');const x=rect.x+rect.width*.40,y=rect.y+rect.height*.45;
 const touch=await page.evaluate(()=>navigator.maxTouchPoints>0);const tap=()=>touch?page.touchscreen.tap(x,y):page.mouse.click(x,y);await tap();await tap();await expect(reel.getByRole('button',{name:'Like reel',exact:true})).toHaveAttribute('aria-pressed','true');await page.waitForTimeout(300);expect(await player.evaluate(v=>v.paused)).toBe(false);
 await tap();await tap();await page.waitForTimeout(300);await expect(reel.getByRole('button',{name:'Like reel',exact:true})).toHaveAttribute('aria-pressed','true');expect(await player.evaluate(v=>v.paused)).toBe(false);
 await tap();await expect.poll(()=>player.evaluate(v=>v.paused)).toBe(true);await tap();await expect.poll(()=>player.evaluate(v=>v.paused)).toBe(false);
 await page.mouse.move(x,y);await page.mouse.down();try{await expect.poll(()=>player.evaluate(v=>v.paused)).toBe(true)}finally{await page.mouse.up()}await expect.poll(()=>player.evaluate(v=>v.paused)).toBe(false);
 const soundButton=reel.getByRole('button',{name:'Unmute reel'});await expect(soundButton).toBeVisible();await soundButton.click();await expect(reel.getByRole('button',{name:'Mute reel'})).toHaveAttribute('aria-pressed','true');expect(await player.evaluate(v=>v.muted)).toBe(false);expect(await page.evaluate(id=>localStorage.getItem('mpreelsound:'+id),viewer)).toBe('on');await reel.getByRole('button',{name:'Mute reel'}).click();expect(await player.evaluate(v=>v.muted)).toBe(true);
 // Exercise native event delivery and privacy-aware recovery on all projects.
 // Visibility and BFCache are simulated here; actual OS suspension is manual.
 await player.evaluate(v=>{Object.defineProperty(document,'hidden',{configurable:true,get:()=>true});document.dispatchEvent(new Event('visibilitychange'))});
 try{await expect(page.locator('.mp-reel-video')).toHaveCount(0)}finally{await page.evaluate(()=>{delete document.hidden;document.dispatchEvent(new Event('visibilitychange'))})}
 await expect.poll(()=>player.evaluate(v=>v.readyState>=2&&!v.paused)).toBe(true);
 const lifecycle=await page.evaluate(()=>{window.dispatchEvent(new PageTransitionEvent('pagehide',{persisted:true}));const released=document.querySelectorAll('.mp-reel-video').length;window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true}));return released});
 expect(lifecycle).toBe(0);await expect.poll(()=>player.evaluate(v=>v.readyState>=2&&!v.paused)).toBe(true);
 await expect(reel).toHaveAttribute('data-pk',visible.pk);
 console.log('REEL_LIFECYCLE '+JSON.stringify({browser:page.context().browser()?.browserType().name(),visibility:'pass',persistedPageShow:'pass'}));
 // Check actual clock advancement before opening a sheet too: paused=false alone is insufficient.
 const beforeSheet=await player.evaluate(v=>v.currentTime);await expect.poll(()=>player.evaluate((v,start)=>JSON.stringify({advancing:!v.paused&&Math.abs(v.currentTime-start)>.05,at:v.currentTime,paused:v.paused,ready:v.readyState,seeking:v.seeking,ended:v.ended,muted:v.muted,duration:v.duration}),beforeSheet),{message:'Video clock must advance after gesture and sound toggles, before opening Comments'}).toContain('"advancing":true');
 // A real playing video must remain active under explicitly allowed sheets.
 for(const [control,title] of [['Comments','Comments'],['Share reel','Share post'],['Reel options','Reel options']]){
  await reel.getByRole('button',{name:control,exact:true}).click();const dialog=page.getByRole('dialog',{name:title,exact:true});await expect(dialog).toBeVisible();
  if(title==='Share post')await auditReelSurface(page,'dialog[open]','Share sheet');if(title==='Comments'){await expect(dialog).toHaveClass(/mp-reel-comments/);await expect(dialog.getByRole('group',{name:'Quick emojis'})).toBeVisible();const height=await dialog.evaluate(el=>el.clientHeight/(window.visualViewport?.height||innerHeight));expect(height).toBeGreaterThan(.60);expect(height).toBeLessThan(.70);}
  const at=await player.evaluate(v=>v.currentTime);await expect.poll(()=>player.evaluate((v,start)=>JSON.stringify({advancing:!v.paused&&Math.abs(v.currentTime-start)>.05,paused:v.paused,at:v.currentTime,ready:v.readyState,network:v.networkState,hidden:document.hidden,seeking:v.seeking,ended:v.ended,muted:v.muted,duration:v.duration,error:v.error?.code??null,sheet:document.querySelector('.mp-dialog[open]')?.className,scroll:document.querySelector('.mp-reel-scroll')?.scrollTop}),at),{message:title+' sheet must preserve actual video playback'}).toContain('"advancing":true');
  await dialog.getByRole('button',{name:'Dismiss sheet',exact:true}).click();await expect(dialog).toHaveCount(0);await expect.poll(()=>player.evaluate(v=>v.paused)).toBe(false)
 }
 // Long press the save rail, toggle a private collection and confirm the normal save state.
 const collectionName='Reel collection '+visible.pk;const collection=(await (await req(ctx,'p_col_create',{data:{name:collectionName}})).json()).ck;const initialCollections=await (await req(ctx,'p_collections',{params:{pk:visible.pk}})).json();expect(initialCollections.items.find(x=>x.ck===collection)).toMatchObject({name:collectionName});expect(Number(initialCollections.items.find(x=>x.ck===collection).member)).toBe(0);
 const saveButton=reel.locator('button[aria-description="Hold to choose a collection"]');await expect(saveButton).toHaveAttribute('aria-label','Save');await expect(saveButton).toBeVisible();const saveRect=await saveButton.boundingBox();if(!saveRect)throw Error('Save rail unavailable');
 await page.mouse.move(saveRect.x+saveRect.width/2,saveRect.y+saveRect.height/2);await page.mouse.down();try{await expect(page.getByRole('dialog',{name:'Save to collection'})).toBeVisible()}finally{await page.mouse.up()}
 const picker=page.getByRole('dialog',{name:'Save to collection'}),option=picker.locator('button[data-collection="'+collection+'"]');await expect(option).toBeVisible();expect(await saveButton.getAttribute('aria-pressed')).toBe('false');await option.click();await expect(option).toHaveAttribute('aria-pressed','true');await expect.poll(async()=>{const r=await (await req(ctx,'p_collections',{params:{pk:visible.pk}})).json();return Number(r.items.find(x=>x.ck===collection)?.member)}).toBe(1);
 await option.click();await expect(option).toHaveAttribute('aria-pressed','false');await expect.poll(async()=>{const r=await (await req(ctx,'p_collections',{params:{pk:visible.pk}})).json();return Number(r.items.find(x=>x.ck===collection)?.member)}).toBe(0);await ctx.setOffline(true);try{await option.click();await expect(option).toHaveAttribute('aria-pressed','true');await expect.poll(()=>page.evaluate(({id,pk,ck})=>JSON.parse(localStorage.getItem('mpqueue:'+id)||'[]').some(x=>x.action==='p_col_item'&&x.data.pk===pk&&x.data.collection===ck&&x.data.on===true),{id:viewer,pk:visible.pk,ck:collection})).toBe(true)}finally{await ctx.setOffline(false)}await expect.poll(async()=>{const r=await (await req(ctx,'p_collections',{params:{pk:visible.pk}})).json();return Number(r.items.find(x=>x.ck===collection)?.member)}).toBe(1);await picker.getByRole('button',{name:'Dismiss sheet',exact:true}).click();await expect(picker).toHaveCount(0);await expect(reel.getByRole('button',{name:'Unsave',exact:true})).toHaveAttribute('aria-pressed','true');await reel.getByRole('button',{name:'Unsave',exact:true}).click();await expect(saveButton).toHaveAttribute('aria-pressed','false');await req(ctx,'p_col_del',{data:{collection}});
 // Seed a bounded thread and verify reopening restores the same reading position.
 for(let n=0;n<10;n++)await req(other,'p_cmt_add',{data:{pk:visible.pk,body:'Reading position fixture '+n+' — '+('comment text '.repeat(8)),parent:0,client_key:require('node:crypto').randomBytes(16).toString('hex')}});
 await reel.getByRole('button',{name:'Comments',exact:true}).click();const reading=page.getByRole('dialog',{name:'Comments',exact:true});const list=reading.locator('.mp-comments');await expect(list.locator('[data-comment-id]')).toHaveCount(10);
 const savedScroll=await list.evaluate(el=>{el.scrollTop=Math.min(160,el.scrollHeight-el.clientHeight);return el.scrollTop});expect(savedScroll).toBeGreaterThan(0);
 await reading.getByRole('button',{name:'Dismiss sheet',exact:true}).click();await expect(reading).toHaveCount(0);await reel.getByRole('button',{name:'Comments',exact:true}).click();await expect(list.locator('[data-comment-id]')).toHaveCount(10);await expect.poll(()=>list.evaluate((el,expected)=>Math.abs(el.scrollTop-expected),savedScroll)).toBeLessThan(12);
 await reading.getByRole('button',{name:'Insert Fire emoji'}).click();await expect(reading.getByRole('textbox',{name:'Write a comment'})).toHaveValue('🔥');await reading.getByRole('textbox',{name:'Write a comment'}).fill('');await reading.getByRole('button',{name:'Dismiss sheet',exact:true}).click();await expect(reading).toHaveCount(0);
 await reel.getByRole('button',{name:'Pause reel',exact:true}).click();await reel.getByRole('button',{name:'Comments',exact:true}).click();await expect(page.getByRole('dialog',{name:'Comments',exact:true})).toBeVisible();expect(await player.evaluate(v=>v.paused)).toBe(true);await page.getByRole('dialog',{name:'Comments',exact:true}).getByRole('button',{name:'Dismiss sheet',exact:true}).click();await expect(page.getByRole('dialog',{name:'Comments',exact:true})).toHaveCount(0);expect(await player.evaluate(v=>v.paused)).toBe(true);await reel.getByRole('button',{name:'Play reel',exact:true}).click();
 await page.getByRole('button',{name:'Reel video quality'}).click();await expect(page.getByRole('dialog',{name:'Reel video quality'})).toBeVisible();await expect(page.getByText('Current quality:',{exact:false})).toBeVisible();await expect(page.getByRole('button',{name:'High quality',exact:true})).toBeVisible();await expect.poll(()=>player.evaluate(v=>v.paused)).toBe(true);await page.getByRole('button',{name:'Data saver',exact:true}).click();await expect(page.getByRole('button',{name:'Reel video quality'})).toHaveText('Data');await expect(player).toHaveAttribute('src',/quality=low/);await expect.poll(()=>page.locator('.mp-reel-video').count()).toBeLessThanOrEqual(4);const ownToken=await (await req(ctx,'p_up',{multipart:{media:{name:'fixture.mp4',mimeType:'video/mp4',buffer:fs.readFileSync(filename)},poster:{name:'poster.png',mimeType:'image/png',buffer:poster}}})).json();const response=await (await req(ctx,'p_create',{data:post('Response remix fixture',{remix_source:visible.pk,media:[{token:ownToken.token,alt:'Response'}]})})).json();const linked=await (await req(ctx,'p_get',{params:{pk:response.pk}})).json();expect(linked.quote.pk).toBe(visible.pk);await req(other,'p_edit',{data:{pk:visible.pk,allow_remix:false}});const detached=await (await req(ctx,'p_get',{params:{pk:response.pk}})).json();expect(detached.quote).toBeNull();await req(ctx,'p_create',{data:post('Rejected remix',{remix_source:visible.pk,media:[{token:ownToken.token}]}),status:404});await page.goto('/#/explore');await expect(page.locator('.mp-reel-video')).toHaveCount(0);await page.goto('/#/reels/'+visible.pk);await expect(page.locator('.mp-reel').first()).toHaveAttribute('data-pk',visible.pk);await expect(page.locator('.mp-reel-video').first()).toHaveAttribute('src',/reel=1/);
 const linkedPlayer=page.locator('.mp-reel[data-pk="'+visible.pk+'"]').locator('video');await expect.poll(()=>linkedPlayer.evaluate(v=>JSON.stringify({playing:!v.paused&&v.readyState>=2,at:v.currentTime,ready:v.readyState,seeking:v.seeking,muted:v.muted,error:v.error?.code??null})),{message:'Linked Reel must resume actual playback after quality change'}).toContain('"playing":true');const linkedStart=await linkedPlayer.evaluate(v=>v.currentTime);await expect.poll(()=>linkedPlayer.evaluate((v,start)=>!v.paused&&Math.abs(v.currentTime-start)>.05,linkedStart),{message:'Linked Reel media clock must advance'}).toBe(true);
 await page.locator('.mp-reel').first().getByRole('button',{name:'Pause reel',exact:true}).click();await expect.poll(()=>linkedPlayer.evaluate(v=>v.readyState)).toBeGreaterThanOrEqual(2);const seek=page.locator('.mp-reel').first().getByRole('slider',{name:'Seek reel'});await expect(seek).toBeEnabled();await seek.evaluate(el=>{const v=el.closest('.mp-reel').querySelector('video');el.value=String(Math.round(750/v.duration));el.dispatchEvent(new Event('input',{bubbles:true}))});await expect.poll(()=>linkedPlayer.evaluate(v=>JSON.stringify({settled:!v.seeking&&Math.abs(v.currentTime-.75)<=.15,at:v.currentTime,seeking:v.seeking,paused:v.paused,ready:v.readyState,network:v.networkState,duration:v.duration,error:v.error?.code??null})),{message:'User seek must actually settle at the selected playback position'}).toContain('"settled":true');expect(await linkedPlayer.evaluate(v=>v.paused)).toBe(true);
 await expect.poll(()=>page.evaluate(()=>history.state?.mpReelReturn?.time||0)).toBeGreaterThan(.5);await expect.poll(()=>page.evaluate(()=>history.state?.mpReelReturn?.paused)).toBe(true);
 await page.goto('/#/explore');await page.goBack();await expect(page.locator('.mp-reel').first()).toHaveAttribute('data-pk',visible.pk);await expect.poll(()=>linkedPlayer.evaluate(v=>!v.seeking&&v.readyState>=2&&Math.abs(v.currentTime-.75)<=.15),{message:'Back navigation must restore decoded position, not just history metadata'}).toBe(true);expect(await linkedPlayer.evaluate(v=>v.paused)).toBe(true);
 await req(other,'send',{data:{to:viewer,body:'[[reel:'+hidden.pk+']]'},status:404});await req(other,'send',{data:{to:viewer,body:'[[reel:bad]]'},status:404});
 await req(other,'p_edit',{data:{pk:visible.pk,audience:3}});await req(ctx,'p_reel_get',{params:{pk:visible.pk},status:404});await page.goto('/#/reels/'+hidden.pk);await expect(page.getByText('This reel is unavailable.',{exact:false})).toBeVisible();await expect(page.locator('.mp-reel-video')).toHaveCount(0);const creator=(await (await req(other,'me')).json()).me.id;await req(other,'p_media',{params:{pk:visible.pk,pos:0,reel:1,account:creator},status:404});await req(other,'p_media',{params:{pk:visible.pk,pos:0,account:creator}});await req(ctx,'p_reel_sources',{params:{pk:visible.pk},status:404});await req(ctx,'p_media',{params:{pk:visible.pk,pos:0,quality:'low'},headers:{Range:'bytes=0-31'},status:404});await req(other,'p_edit',{data:{pk:visible.pk,audience:0}});await page.goto('/#/home');await expect(page.locator('.mp-reel-video')).toHaveCount(0);}finally{fixture('reel-meta-disable');fixture('reels-disable');if(other)await other.close();fs.rmSync(tmp,{recursive:true,force:true})}
});


test('Reel Remix button attaches authorized source and hides after revocation',async({page,browser})=>{
 const {execFileSync}=require('node:child_process'),path=require('node:path'),fs=require('node:fs'),os=require('node:os');const fixture=mode=>execFileSync('php',[path.join(__dirname,'fixture.php'),mode]);const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'mv-remix-'));let owner;
 try{fixture('reels-enable');await uiLogin(page);const ctx=page.context();owner=await account(browser,'e2e_follower');const filename=path.join(tmp,'fixture.mp4');execFileSync('ffmpeg',['-hide_banner','-loglevel','error','-f','lavfi','-i','testsrc2=s=320x480:r=24:d=2','-c:v','libx264','-pix_fmt','yuv420p','-movflags','+faststart','-y',filename]);const poster=await png(page);
 const upload=async context=>(await (await req(context,'p_up',{multipart:{media:{name:'fixture.mp4',mimeType:'video/mp4',buffer:fs.readFileSync(filename)},poster:{name:'poster.png',mimeType:'image/png',buffer:poster}}})).json()).token;
 const original=await (await req(owner,'p_create',{data:post('Remix permission fixture',{allow_remix:true,media:[{token:await upload(owner),alt:'Source'}]})})).json();
 await page.goto('/#/home');await expect(page.locator('.mp-home')).toBeVisible();await page.goto('/#/reels/'+original.pk);const card=page.locator('.mp-reel[data-pk="'+original.pk+'"]'),remix=card.getByRole('button',{name:'Remix',exact:true});await expect(remix).toBeVisible();await remix.click();
 const composer=page.locator('.mp-composer-dialog');await expect(composer).toBeVisible();await expect(composer.getByText('Original Reel attached',{exact:true})).toBeVisible();await expect(composer.getByRole('link',{name:/Original Reel by @/})).toHaveAttribute('href','#/reels/'+original.pk);
 await req(owner,'p_edit',{data:{pk:original.pk,allow_remix:false}});await composer.getByRole('button',{name:'Remove original link',exact:true}).click();await expect(composer.locator('.mp-remix-source')).toHaveCount(0);await composer.getByRole('button',{name:'Close New post',exact:true}).click();await expect(composer).toHaveCount(0);
 await page.goto('/#/home');await expect(page.locator('.mp-home')).toBeVisible();await page.goto('/#/reels/'+original.pk);await expect(card).toBeVisible();await expect(remix).toHaveCount(0);
 const token=await upload(ctx);await req(ctx,'p_create',{data:post('Denied response',{remix_source:original.pk,media:[{token,alt:'Reply'}]}),status:404});
 await req(owner,'p_edit',{data:{pk:original.pk,allow_remix:true}});await page.goto('/#/home');await expect(page.locator('.mp-home')).toBeVisible();await page.goto('/#/reels/'+original.pk);await expect(remix).toBeVisible();await req(owner,'p_edit',{data:{pk:original.pk,allow_remix:false}});await remix.click();await expect(remix).toHaveCount(0);await expect(composer).toHaveCount(0);
 }finally{fixture('reels-disable');if(owner)await owner.close();fs.rmSync(tmp,{recursive:true,force:true})}
});

test('Reel credits show accepted collaborators and safe expandable linkified captions',async({page,browser})=>{
 const {execFileSync}=require('node:child_process'),path=require('node:path'),fs=require('node:fs'),os=require('node:os');const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'mv-credits-'));let owner,collab;
 try{networkFixture('reels-enable');await uiLogin(page);const ctx=page.context();owner=await account(browser,'e2e_follower');collab=await account(browser,'e2e_outsider');const filename=path.join(tmp,'fixture.mp4');execFileSync('ffmpeg',['-hide_banner','-loglevel','error','-f','lavfi','-i','testsrc2=s=320x480:r=24:d=2','-c:v','libx264','-pix_fmt','yuv420p','-movflags','+faststart','-y',filename]);const cover=await png(page),token=(await (await req(owner,'p_up',{multipart:{media:{name:'fixture.mp4',mimeType:'video/mp4',buffer:fs.readFileSync(filename)},poster:{name:'poster.png',mimeType:'image/png',buffer:cover}}})).json()).token;
 const caption='Credits fixture #reelcredits @e2e_owner '+('Long caption words '.repeat(12))+' <img data-credit-probe=1> #captionend';const p=await (await req(owner,'p_create',{data:post(caption,{media:[{token,alt:'Credits fixture'}]})})).json();
 await req(owner,'p_collab_invite',{data:{pk:p.pk,username:'e2e_owner'}});await req(owner,'p_collab_invite',{data:{pk:p.pk,username:'e2e_outsider'}});await req(collab,'p_collab_accept',{data:{pk:p.pk}});
 const payload=await (await req(ctx,'p_reel_get',{params:{pk:p.pk}})).json();expect(payload.collabs).toContain('e2e_outsider');expect(payload.collabs).not.toContain('e2e_owner');
 await page.reload();await page.goto('/#/reels/'+p.pk);const card=page.locator('.mp-reel[data-pk="'+p.pk+'"]'),credits=card.locator('.mp-reel-credits'),text=card.locator('.mp-reel-caption');await expect(credits.getByRole('link',{name:'@e2e_outsider'})).toHaveAttribute('href','#/u/e2e_outsider');await expect(credits.getByRole('link',{name:'@e2e_owner'})).toHaveCount(0);
 await expect(text.getByRole('link',{name:'#reelcredits'})).toHaveAttribute('href','#/tag/reelcredits');await expect(text.getByRole('link',{name:'@e2e_owner'})).toHaveAttribute('href','#/u/e2e_owner');await expect(text.getByRole('link',{name:'#captionend'})).toHaveCount(0);
 await card.getByRole('button',{name:'Expand caption'}).click();await expect(card.getByRole('button',{name:'Collapse caption'})).toHaveAttribute('aria-expanded','true');await expect(text.getByRole('link',{name:'#captionend'})).toHaveAttribute('href','#/tag/captionend');await expect(text).toContainText('<img data-credit-probe=1>');await expect(text.locator('[data-credit-probe]')).toHaveCount(0);await card.getByRole('button',{name:'Collapse caption'}).click();await expect(text.getByRole('link',{name:'#captionend'})).toHaveCount(0);
 await expect(card.getByRole('button',{name:'Reel audio: Original audio - @e2e_follower'})).toBeVisible();await req(owner,'p_collab_remove',{data:{pk:p.pk,username:'e2e_outsider'}});await page.reload();await page.goto('/#/reels/'+p.pk);await expect(credits).toBeHidden();
 }finally{networkFixture('reels-disable');if(collab)await collab.close();if(owner)await owner.close();fs.rmSync(tmp,{recursive:true,force:true})}
});

test('Reel More menu offers quality, caption availability, safe copy, mute and block confirmation',async({page,browser})=>{
 const {execFileSync}=require('node:child_process'),path=require('node:path'),fs=require('node:fs'),os=require('node:os');const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'mv-more-'));let owner;
 try{networkFixture('reels-enable');await uiLogin(page);const ctx=page.context();owner=await account(browser,'e2e_follower');const filename=path.join(tmp,'fixture.mp4');execFileSync('ffmpeg',['-hide_banner','-loglevel','error','-f','lavfi','-i','testsrc2=s=320x480:r=24:d=2','-c:v','libx264','-preset','ultrafast','-pix_fmt','yuv420p','-movflags','+faststart','-y',filename]);const cover=await png(page),token=(await (await req(owner,'p_up',{multipart:{media:{name:'fixture.mp4',mimeType:'video/mp4',buffer:fs.readFileSync(filename)},poster:{name:'poster.png',mimeType:'image/png',buffer:cover}}})).json()).token;
 const source=await (await req(owner,'p_create',{data:post('More menu fixture',{media:[{token,alt:'Menu fixture'}]})})).json();await page.reload();await page.goto('/#/reels/'+source.pk);const card=page.locator('.mp-reel[data-pk="'+source.pk+'"]'),menu=page.getByRole('dialog',{name:'Reel options',exact:true});const open=async()=>{await card.getByRole('button',{name:'Reel options'}).click();await expect(menu).toBeVisible()};
 await open();await auditReelSurface(page,'dialog[open]','More menu');for(const name of ['Copy reel link','Video quality','Why am I seeing this Reel?','Not interested','Hide reel','Mute creator','Block creator','Report reel'])await expect(menu.getByRole('button',{name,exact:true})).toBeVisible();await expect(menu.getByRole('button',{name:'Captions: off'})).toBeDisabled();
 await menu.getByRole('button',{name:'Block creator'}).click();const block=page.getByRole('dialog',{name:'Block creator?'});await expect(block).toBeVisible();await block.getByRole('button',{name:'Cancel',exact:true}).click();await expect(block).toHaveCount(0);await req(ctx,'p_reel_get',{params:{pk:source.pk}});
 await open();await menu.getByRole('button',{name:'Video quality'}).click();const quality=page.getByRole('dialog',{name:'Reel video quality'});await expect(quality.getByRole('button',{name:'Data saver'})).toBeVisible();await quality.getByRole('button',{name:'Dismiss sheet'}).click();await expect(quality).toHaveCount(0);
 await open();await menu.getByRole('button',{name:'Mute creator'}).click();const mute=page.getByRole('dialog',{name:'Mute creator?'});await expect(mute).toBeVisible();await mute.getByRole('button',{name:'Mute creator',exact:true}).click();await expect.poll(async()=>{const r=await ctx.request.get(apiUrl('p_reel_get',{pk:source.pk}),{headers:{'X-Req':'1'}});return r.status()}).toBe(404);await req(ctx,'p_mute',{data:{username:'e2e_follower',on:false}});await req(ctx,'p_reel_get',{params:{pk:source.pk}});
 }finally{try{await req(page.context(),'p_mute',{data:{username:'e2e_follower',on:false}})}catch{}networkFixture('reels-disable');if(owner)await owner.close();fs.rmSync(tmp,{recursive:true,force:true})}
});

test('anonymous public Reel share preview is escaped and revocable',async({page,browser})=>{
 const {execFileSync}=require('node:child_process'),path=require('node:path'),fs=require('node:fs'),os=require('node:os');const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'mv-public-share-'));let owner,anonymous;
 try{networkFixture('reels-enable');await uiLogin(page);owner=await account(browser,'e2e_follower');anonymous=await browser.newContext({baseURL:base});const filename=path.join(tmp,'fixture.mp4');execFileSync('ffmpeg',['-hide_banner','-loglevel','error','-f','lavfi','-i','testsrc2=s=320x480:r=24:d=2','-c:v','libx264','-preset','ultrafast','-pix_fmt','yuv420p','-movflags','+faststart','-y',filename]);const cover=await png(page),token=(await (await req(owner,'p_up',{multipart:{media:{name:'fixture.mp4',mimeType:'video/mp4',buffer:fs.readFileSync(filename)},poster:{name:'poster.png',mimeType:'image/png',buffer:cover}}})).json()).token;
 const p=await (await req(owner,'p_create',{data:post('Public preview <img data-preview-probe=1> & "quoted"',{media:[{token,alt:'Poster'}]})})).json();const url='/r.php?pk='+p.pk,image=url+'&image=1';const getPublic=(url,options={})=>anonymous.request.get(url,options);
 const good=await getPublic(url);expect(good.status()).toBe(200);expect(good.headers()['cache-control']).toContain('no-store');const body=await good.text();expect(body).toContain('property="og:title"');expect(body).toContain('name="twitter:card"');expect(body).toContain('&lt;img data-preview-probe=1&gt;');expect(body).not.toContain('<img data-preview-probe=1>');expect(body).toContain('./#/reels/'+p.pk);expect(body).toContain('https://preview.example.test/r.php?pk='+p.pk);expect(good.headers()['set-cookie']).toBeUndefined();const spoofed=await getPublic(url,{headers:{'X-Forwarded-Host':'attacker.invalid','X-Forwarded-Proto':'http'}});expect(spoofed.status()).toBe(200);expect(await spoofed.text()).not.toContain('attacker.invalid');
 const poster=await getPublic(image);expect(poster.status()).toBe(200);expect(poster.headers()['content-type']).toMatch(/^image\/(jpeg|webp)/);expect(poster.headers()['cache-control']).toContain('no-store');expect((await poster.body()).length).toBeGreaterThan(0);expect(body).toContain('property="og:image"');
 const head=await anonymous.request.head(url);expect(head.status()).toBe(200);expect((await head.body()).length).toBe(0);const imageHead=await anonymous.request.head(image);expect(imageHead.status()).toBe(200);expect((await imageHead.body()).length).toBe(0);expect(imageHead.headers()['content-type']).toMatch(/^image\/(jpeg|webp)/);expect((await anonymous.request.post(url)).status()).toBe(405);
 for(const bad of ['/r.php','/r.php?pk=bad','/r.php?pk[]=x',url+'&image[]=1','/r.php?pk=00000000000'])expect((await getPublic(bad)).status()).toBe(404);
 const deny=async()=>{for(const target of [url,image]){const response=await getPublic(target);expect(response.status()).toBe(404);expect(await response.text()).not.toContain('Public preview')}};
 await req(owner,'set_priv',{data:{priv:true}});try{await deny()}finally{await req(owner,'set_priv',{data:{priv:false}})}expect((await getPublic(url)).status()).toBe(200);networkFixture('reels-disable');try{await deny()}finally{networkFixture('reels-enable')}await req(owner,'p_edit',{data:{pk:p.pk,audience:3}});await deny();await req(owner,'p_edit',{data:{pk:p.pk,audience:0,sensitive:true}});await deny();await req(owner,'p_edit',{data:{pk:p.pk,sensitive:false}});await req(owner,'p_archive',{data:{pk:p.pk,on:true}});await deny();await req(owner,'p_archive',{data:{pk:p.pk,on:false}});expect((await getPublic(url)).status()).toBe(200);
 const text=await (await req(owner,'p_create',{data:post('Not a Reel '+attempt())})).json();expect((await getPublic('/r.php?pk='+text.pk)).status()).toBe(404);
 await req(owner,'p_del',{data:{pk:p.pk}});await deny();
 }finally{networkFixture('reels-disable');if(anonymous)await anonymous.close();if(owner)await owner.close();fs.rmSync(tmp,{recursive:true,force:true})}
});

test('Reel notifications reuse existing groups, exact comments and privacy gates',async({page,browser})=>{
 const {execFileSync}=require('node:child_process'),path=require('node:path'),fs=require('node:fs'),os=require('node:os');const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'mv-reel-notifs-'));let actor,peer,pk,prefs;
 try{networkFixture('reels-enable');await uiLogin(page);const ctx=page.context();prefs=await (await req(ctx,'p_prefs_get')).json();await req(ctx,'p_prefs',{data:{hidden_words:prefs.hidden_words,quiet:false,notif_mask:31}});actor=await account(browser,'e2e_follower');peer=await account(browser,'e2e_outsider');const filename=path.join(tmp,'fixture.mp4');execFileSync('ffmpeg',['-hide_banner','-loglevel','error','-f','lavfi','-i','testsrc2=s=320x480:r=24:d=2','-c:v','libx264','-preset','ultrafast','-pix_fmt','yuv420p','-movflags','+faststart','-y',filename]);const cover=await png(page),token=(await (await req(ctx,'p_up',{multipart:{media:{name:'fixture.mp4',mimeType:'video/mp4',buffer:fs.readFileSync(filename)},poster:{name:'poster.png',mimeType:'image/png',buffer:cover}}})).json()).token;
 pk=(await (await req(ctx,'p_create',{data:post('Reel notification fixture '+attempt(),{media:[{token,alt:'Notification Reel'}]})})).json()).pk;
 await req(actor,'p_react',{data:{pk,emoji:1}});await req(peer,'p_react',{data:{pk,emoji:1}});const events=async()=>(await (await req(ctx,'notifs')).json()).filter(n=>n.data===pk);
 let likes=(await events()).filter(n=>n.type==='plike');expect(likes).toHaveLength(1);expect(Number(likes[0].mpOthers)).toBe(1);expect(likes[0].post_reel).toBe(true);
 const body='Exact Reel comment '+attempt();await req(actor,'p_cmt_add',{data:{pk,parent:0,body,client_key:attempt()}});const comment=(await (await req(ctx,'p_cmt_list',{params:{pk}})).json()).items.find(x=>x.body===body);const event=(await events()).find(n=>n.type==='pcomment');expect(event.comment_id).toBe(String(comment.id));expect(event.post_reel).toBe(true);expect(Number(event.post_thumb_pos)).toBe(0);
 await page.goto('/#/alerts');const row=page.locator('.mp-post-notif').filter({has:page.locator('a.mp-notif-body[href="#/reels/'+pk+'/'+comment.id+'"]')});await expect(row).toHaveCount(1);await expect(row.locator('.mp-notif-body')).toContainText('commented on your Reel');await expect(row.locator('.mp-notif-profile')).toHaveAttribute('href','#/u/e2e_follower');await expect(row.locator('.mp-notif-open img')).toHaveAttribute('src',/a=p_media/);await row.locator('.mp-notif-body').click();await expect(page.getByRole('dialog',{name:'Comments'})).toContainText(body);
 await req(ctx,'p_edit',{data:{pk,sensitive:true}});const restricted=(await events()).find(n=>n.type==='pcomment');expect(restricted).toBeTruthy();expect(restricted.post_reel).toBeUndefined();expect(restricted.post_thumb_pos).toBeUndefined();await req(ctx,'p_edit',{data:{pk,sensitive:false}});
 await req(actor,'p_cmt_del',{data:{pk,comment:comment.id}});expect((await events()).some(n=>n.type==='pcomment')).toBe(false);
 await req(peer,'p_react',{data:{pk,emoji:0}});likes=(await events()).filter(n=>n.type==='plike');expect(likes).toHaveLength(1);expect(Number(likes[0].mpOthers)).toBe(0);
 await req(ctx,'p_del',{data:{pk}});expect(await events()).toHaveLength(0);pk=null;
 }finally{if(pk)try{await req(page.context(),'p_del',{data:{pk}})}catch{}if(prefs)await req(page.context(),'p_prefs',{data:{hidden_words:prefs.hidden_words,quiet:!!Number(prefs.quiet),notif_mask:Number(prefs.notif_mask??31)}});networkFixture('reels-disable');if(peer)await peer.close();if(actor)await actor.close();fs.rmSync(tmp,{recursive:true,force:true})}
});

test('Phase 4 acceptance: inline follow, reaction rollback and copied public Reel link',async({page,browser})=>{
 const {execFileSync}=require('node:child_process'),path=require('node:path'),fs=require('node:fs'),os=require('node:os');const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'mv-social-accept-'));let owner,pk,creator,priorRel;
 const ctx=page.context();
 try{
  networkFixture('reels-enable');await uiLogin(page);owner=await account(browser,'e2e_follower');creator=Number((await (await req(owner,'me')).json()).me.id);
  const file=path.join(tmp,'source.mp4');execFileSync('ffmpeg',['-hide_banner','-loglevel','error','-f','lavfi','-i','testsrc2=s=320x480:r=24:d=2','-c:v','libx264','-preset','ultrafast','-pix_fmt','yuv420p','-movflags','+faststart','-y',file]);
  const token=(await (await req(owner,'p_up',{multipart:{media:{name:'source.mp4',mimeType:'video/mp4',buffer:fs.readFileSync(file)},poster:{name:'poster.png',mimeType:'image/png',buffer:await png(page)}}})).json()).token;
  pk=(await (await req(owner,'p_create',{data:post('Social acceptance '+attempt(),{media:[{token,alt:'Social acceptance'}]})})).json()).pk;
  const read=async()=> (await (await req(ctx,'p_reel_get',{params:{pk}})).json());
  priorRel=Number((await read()).reel_follow_rel)||0;if(priorRel)await req(ctx,'follow',{data:{id:creator,on:false}});
  await page.reload();await page.goto('/#/reels/'+pk);const card=page.locator('.mp-reel[data-pk="'+pk+'"]');
  const follow=card.getByRole('button',{name:'Follow e2e_follower',exact:true});await expect(follow).toBeVisible();await follow.click();
  await expect(card.getByRole('button',{name:'Following e2e_follower',exact:true})).toHaveAttribute('aria-pressed','true');await expect.poll(async()=>Number((await read()).reel_follow_rel)).toBe(2);await expect(page.locator('.mp-reel-sr[role=status]')).toHaveText('Following @e2e_follower');expect(new URL(page.url()).hash).toBe('#/reels/'+pk);
  const like=card.getByRole('button',{name:'Like reel',exact:true});const baseline=Number((await read()).like_c);await expect(like).toHaveAttribute('aria-pressed','false');
  networkFixture('reel-network-arm','reject-reaction',pk);try{await like.click();await expect.poll(()=>networkStatus().rejected===true).toBe(true);await expect(like).toBeEnabled();await expect(like).toHaveAttribute('aria-pressed','false');expect(Number((await read()).like_c)).toBe(baseline)}finally{networkFixture('reel-network-clear')}
  await like.click();await expect(like).toHaveAttribute('aria-pressed','true');await expect.poll(async()=>Number((await read()).like_c)).toBe(baseline+1);await expect(like).toBeEnabled();
  await like.click();await expect(like).toHaveAttribute('aria-pressed','false');await expect.poll(async()=>Number((await read()).like_c)).toBe(baseline);await expect(like).toBeEnabled();
  const save=card.getByRole('button',{name:'Save',exact:true});await save.click();await expect(page.locator('.mp-reel-sr[role=status]')).toHaveText('Reel saved');await card.getByRole('button',{name:'Unsave',exact:true}).click();await expect(page.locator('.mp-reel-sr[role=status]')).toHaveText('Reel not saved');
  // Clipboard adapter is deterministic across browser permission models; public navigation is real.
  await page.evaluate(()=>{window.__mvCopied=null;Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async()=>{throw Error('Clipboard denied')}}})});
  await card.getByRole('button',{name:'Share reel',exact:true}).click();const share=page.getByRole('dialog',{name:'Share post',exact:true});await share.getByRole('button',{name:'Copy link',exact:true}).click();const fallback=share.getByRole('textbox',{name:'Reel link'});await expect(fallback).toBeVisible();await expect(fallback).toHaveValue(base+'/r.php?pk='+pk);
  await page.evaluate(()=>{Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async text=>{window.__mvCopied=text}}})});
  await share.getByRole('button',{name:'Copy link',exact:true}).click();await expect.poll(()=>page.evaluate(()=>window.__mvCopied)).toBe(base+'/r.php?pk='+pk);
  const copied=await page.evaluate(()=>window.__mvCopied);await share.getByRole('button',{name:'Dismiss sheet'}).click();await page.goto(copied);await expect.poll(()=>new URL(page.url()).hash).toBe('#/reels/'+pk);await expect(card).toBeVisible();await expect(card.locator('video')).toHaveAttribute('src',/reel=1/);
 }finally{networkFixture('reel-network-clear');if(creator&&priorRel!==undefined)try{await req(ctx,'follow',{data:{id:creator,on:priorRel>0}})}catch{}if(owner&&pk)try{await req(owner,'p_del',{data:{pk}})}catch{}networkFixture('reels-disable');if(owner)await owner.close();fs.rmSync(tmp,{recursive:true,force:true})}
});

test('Phase 5.1 Reel studio is a route, preserves media and details across steps and reload',async({page})=>{
 const {execFileSync}=require('node:child_process'),path=require('node:path'),fs=require('node:fs'),os=require('node:os');const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'mv-studio-'));
 try{networkFixture('reels-enable');await uiLogin(page);await page.getByRole('button',{name:'Create',exact:true}).click();await page.getByRole('dialog',{name:'Create',exact:true}).getByRole('button',{name:'Reel',exact:true}).click();const studio=page.locator('section.mp-reel-studio');await expect(studio).toBeVisible();expect(new URL(page.url()).hash).toBe('#/create/reel');await expect(page.locator('dialog.mp-composer-dialog')).toHaveCount(0);await expect(studio.getByRole('heading',{name:'Capture or select'})).toBeVisible();await expect(studio.getByLabel('9:16 vertical framing guide')).toBeVisible();await auditReelSurface(page,'.mp-reel-studio','Studio capture');
 const filename=path.join(tmp,'fixture.mp4');execFileSync('ffmpeg',['-hide_banner','-loglevel','error','-f','lavfi','-i','testsrc2=s=320x480:r=24:d=2','-c:v','libx264','-preset','ultrafast','-pix_fmt','yuv420p','-movflags','+faststart','-y',filename]);await studio.locator('input[type=file]').first().setInputFiles({name:'fixture.mp4',mimeType:'video/mp4',buffer:fs.readFileSync(filename)});await expect(studio.locator('.mp-slide-edit')).toHaveCount(1);
 await studio.getByRole('button',{name:'Next →',exact:true}).click();await expect(studio.getByRole('heading',{name:'Edit reel'})).toBeVisible();await auditReelSurface(page,'.mp-reel-studio','Studio edit');await studio.getByLabel('Alt text',{exact:true}).fill('Studio draft alt');await studio.getByRole('button',{name:'Next →',exact:true}).click();await expect(studio.getByRole('heading',{name:'Details and share'})).toBeVisible();await auditReelSurface(page,'.mp-reel-studio','Studio details');await studio.getByLabel('Caption',{exact:true}).fill('Studio draft caption');await expect(studio.getByText(/Reels are public/)).toBeVisible();await expect(studio.getByRole('button',{name:'＋ Poll',exact:true})).toHaveCount(0);await expect(studio.getByLabel('Poll option 1',{exact:true})).toHaveCount(0);await expect(studio.getByLabel('Poll duration',{exact:true})).toHaveCount(0);await expect(studio.getByText(/Adding collaborators before publishing is not supported/)).toBeVisible();await expect(studio.getByRole('button',{name:'Change cover',exact:true})).toBeVisible();await studio.getByLabel('Tag accounts (comma separated)',{exact:true}).fill('e2e_follower');await studio.getByLabel('Audience',{exact:false}).selectOption('3');await studio.getByRole('button',{name:'Share',exact:true}).click();await expect(page.getByText(/Choose Public audience to share a Reel/).first()).toBeVisible();await expect(studio).toBeVisible();await studio.getByLabel('Audience',{exact:false}).selectOption('0');await studio.getByRole('button',{name:'Previous step'}).click();await expect(studio.getByLabel('Alt text',{exact:true})).toHaveValue('Studio draft alt');await expect(studio.getByLabel('Tag accounts (comma separated)',{exact:true})).toHaveCount(1);await expect(studio.getByLabel('Tag accounts (comma separated)',{exact:true})).toHaveValue('e2e_follower');await studio.getByRole('button',{name:'Next →',exact:true}).click();await expect(studio.getByLabel('Caption',{exact:true})).toHaveValue('Studio draft caption');await expect(studio.getByText('Draft saved on this device')).toBeVisible();
 await page.reload();await expect(studio.getByRole('heading',{name:'Capture or select'})).toBeVisible();await expect(studio.locator('.mp-slide-edit')).toHaveCount(1);await studio.getByRole('button',{name:'Next →',exact:true}).click();await expect(studio.getByLabel('Alt text',{exact:true})).toHaveValue('Studio draft alt');await studio.getByRole('button',{name:'Next →',exact:true}).click();await expect(studio.getByLabel('Caption',{exact:true})).toHaveValue('Studio draft caption');await expect(studio.getByLabel('Tag accounts (comma separated)',{exact:true})).toHaveValue('e2e_follower');await studio.getByRole('button',{name:'Discard draft',exact:true}).click();await studio.getByRole('button',{name:'Discard',exact:true}).click();await expect(studio).toHaveCount(0);
 networkFixture('reels-disable');await page.reload();await page.goto('/#/create/reel');await expect(page.getByText('Reels unavailable',{exact:true})).toBeVisible();await expect(studio).toHaveCount(0);
 }finally{networkFixture('reels-disable');fs.rmSync(tmp,{recursive:true,force:true})}
});

test('Phase 5.2 studio capture handles denial, countdown, flip, pause, segment drafts and route cleanup',async({page})=>{
 try{
  networkFixture('reels-enable');await uiLogin(page);await page.goto('/#/create/reel');const studio=page.locator('section.mp-reel-studio');await expect(studio).toBeVisible();
  await page.evaluate(()=>{window.__studioCameraCalls=[];window.__studioStops=0;window.__studioDeny=true;window.__studioLate=false;window.__studioRelease=null;
   const devices=navigator.mediaDevices;Object.defineProperty(navigator,'mediaDevices',{configurable:true,get:()=>devices});Object.defineProperty(devices,'getUserMedia',{configurable:true,value:async opts=>{window.__studioCameraCalls.push(opts.video.facingMode.ideal);if(window.__studioDeny)throw new DOMException('Denied','NotAllowedError');const s=new MediaStream();Object.defineProperty(s,'getTracks',{value:()=>[{stop(){window.__studioStops++}}]});if(window.__studioLate)await new Promise(ok=>window.__studioRelease=ok);return s}});
   const nativePlay=HTMLMediaElement.prototype.play;HTMLMediaElement.prototype.play=function(){return this.closest('.mp-studio-capture')?Promise.resolve():nativePlay.call(this)};
   Object.defineProperty(window,'MediaRecorder',{configurable:true,writable:true,value:class {static isTypeSupported(t){return t==='video/webm'}constructor(s,o){this.state='inactive';this.mimeType=o.mimeType}start(){this.state='recording'}pause(){this.state='paused'}resume(){this.state='recording'}stop(){this.state='inactive';setTimeout(()=>{this.ondataavailable?.({data:new Blob(['synthetic source only'],{type:'video/webm'})});this.onstop?.()},10)}}});
  });
  await page.bringToFront();expect(await page.evaluate(()=>window.__studioCameraCalls.length)).toBe(0);await studio.getByRole('button',{name:'Record from camera'}).click();const camera=studio.locator('.mp-studio-capture');await expect(camera.getByText(/permission denied/)).toBeVisible();await auditReelSurface(page,'.mp-studio-capture','Studio camera controls');
  await page.evaluate(()=>window.__studioDeny=false);await camera.getByRole('button',{name:'Enable camera'}).click();await expect(camera.getByText(/rear camera/)).toBeVisible();
  await camera.getByRole('button',{name:'Flip camera'}).click();await expect(camera.getByText(/front camera/)).toBeVisible();expect(await page.evaluate(()=>window.__studioCameraCalls)).toEqual(['environment','environment','user']);expect(await page.evaluate(()=>window.__studioStops)).toBe(1);
  await camera.getByLabel('Countdown').selectOption('1');await camera.getByRole('button',{name:'Start recording'}).click();await expect(camera.getByText(/Recording starts in/)).toBeVisible();await expect(camera.getByRole('button',{name:'Pause recording'})).toBeVisible();await expect.poll(()=>camera.getByRole('timer').textContent()).toMatch(/^[01]\.[3-9] \/|^[1-9]\./);
  await camera.getByRole('button',{name:'Pause recording'}).click();await expect(camera.getByText('Recording paused',{exact:true})).toBeVisible();const paused=await camera.getByRole('timer').textContent();await page.waitForTimeout(300);await expect(camera.getByRole('timer')).toHaveText(paused);await camera.getByRole('button',{name:'Resume recording'}).click();await camera.getByRole('button',{name:'Finish segment'}).click();await expect(camera.getByText('Captured clips: 1 / 5',{exact:true})).toBeVisible();
  await camera.getByRole('button',{name:'Enable camera'}).click();await expect(camera.getByText(/Camera ready/)).toBeVisible();await expect(camera.getByRole('button',{name:'Start recording'})).toBeEnabled();await camera.getByLabel('Countdown').selectOption('0');await camera.getByRole('button',{name:'Start recording'}).click();await expect.poll(()=>camera.getByRole('timer').textContent()).toMatch(/^[01]\.[3-9] \/|^[1-9]\./);await camera.getByRole('button',{name:'Finish segment'}).click();await expect(camera.getByText('Captured clips: 2 / 5',{exact:true})).toBeVisible();
  await camera.getByRole('button',{name:'Done capturing'}).click();await expect(studio.getByText(/Captured clips: 2 \/ 5/)).toBeVisible();await expect(studio.getByText('Draft saved on this device')).toBeVisible();await studio.getByRole('button',{name:'Next →'}).click();await expect(page.getByText(/Render your updated timeline first|Captured clips need browser export/)).toBeVisible();
  await page.evaluate(()=>window.__studioLate=true);await studio.getByRole('button',{name:'Record from camera'}).click();await expect.poll(()=>page.evaluate(()=>typeof window.__studioRelease==='function')).toBe(true);const stopped=await page.evaluate(()=>window.__studioStops);await page.goto('/#/home');await expect(studio).toHaveCount(0);await page.evaluate(()=>window.__studioRelease());await expect.poll(()=>page.evaluate(()=>window.__studioStops)).toBe(stopped+1);await page.goto('/#/create/reel');await expect(studio.getByText(/Captured clips: 2 \/ 5/)).toBeVisible();await page.reload();await expect(studio.getByText(/Captured clips: 2 \/ 5/)).toBeVisible();await studio.getByRole('button',{name:'Clear timeline'}).click();await studio.getByRole('button',{name:'Discard timeline'}).click();await expect(studio.getByText(/Captured clips: 2 \/ 5/)).toHaveCount(0);
 }finally{networkFixture('reels-disable')}
});

test('Reel playback stress: measured preloaded frame, 200 selections, retry and skip',async({page,browser},testInfo)=>{
 test.skip(testInfo.project.name!=='chromium','Long media benchmark runs on desktop Chromium');test.setTimeout(300000);
 const {execFileSync}=require('node:child_process'),path=require('node:path'),fs=require('node:fs'),os=require('node:os');
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'mv-reel-stress-')),prefix=crypto.randomBytes(3).toString('hex');
 let owner,cdp,source,routeInstalled=false;
 try{
  networkFixture('reels-enable');networkFixture('reel-meta-disable');await uiLogin(page);
  owner=await account(browser,'e2e_follower');const file=path.join(tmp,'source.mp4');
  execFileSync('ffmpeg',['-hide_banner','-loglevel','error','-f','lavfi','-i','testsrc2=s=160x240:r=24:d=3','-c:v','libx264','-pix_fmt','yuv420p','-movflags','+faststart','-y',file]);
  const bytes=fs.readFileSync(file),poster=await png(page);
  const token=(await (await req(owner,'p_up',{multipart:{media:{name:'source.mp4',mimeType:'video/mp4',buffer:bytes},poster:{name:'poster.png',mimeType:'image/png',buffer:poster}}})).json()).token;
  source=(await (await req(owner,'p_create',{data:post('Reel stress source',{media:[{token,alt:'Stress source'}]})})).json()).pk;
  networkFixture('seed-reel-stress',prefix,source);
  // Track route-owned listeners only; WeakMap does not retain detached targets.
  await page.evaluate(()=>{
   const proto=EventTarget.prototype,add=proto.addEventListener,remove=proto.removeEventListener,tracked=new WeakMap(),counts={route:0,video:0};
   const bucket=(target,fn)=>target?.classList?.contains('mp-reel-video')?'video':(target===window||target===document||target===navigator.connection)&&['resizeReels','visibility','pagehide','pageShow','networkChange'].includes(fn?.name)?'route':null;
   const capture=o=>typeof o==='boolean'?o:!!o?.capture;
   proto.addEventListener=function(type,fn,opts){const result=add.call(this,type,fn,opts),kind=bucket(this,fn);if(kind&&fn){let items=tracked.get(this);if(!items){items=[];tracked.set(this,items)}if(!items.some(x=>x.type===type&&x.fn===fn&&x.capture===capture(opts))){items.push({type,fn,capture:capture(opts),kind});counts[kind]++}}return result};
   proto.removeEventListener=function(type,fn,opts){const result=remove.call(this,type,fn,opts),items=tracked.get(this);if(items){const i=items.findIndex(x=>x.type===type&&x.fn===fn&&x.capture===capture(opts));if(i>=0){counts[items[i].kind]--;items.splice(i,1)}}return result};
   window.__mvPerf={counts,restore(){proto.addEventListener=add;proto.removeEventListener=remove}};
  });
  await page.goto('/#/reels/R'+prefix+'0000');
  await expect(page.locator('.mp-reel').first()).toHaveAttribute('data-pk','R'+prefix+'0000');
  const scroll=page.locator('.mp-reel-scroll');
  await expect.poll(()=>page.locator('.mp-reel-scroll > [data-pk]').count()).toBeGreaterThanOrEqual(8);
  await expect.poll(()=>page.locator('.mp-reel').first().locator('video').evaluate(v=>!v.paused&&v.readyState>=2)).toBe(true);
  cdp=await page.context().newCDPSession(page);await cdp.send('Network.enable');
  await cdp.send('Network.emulateNetworkConditions',{offline:false,latency:150,downloadThroughput:150000,uploadThroughput:75000,connectionType:'cellular4g'});
  const slow=await page.evaluate(async()=>{const start=performance.now();const r=await fetch('api.php?a=p_config',{cache:'no-store'});await r.json();return {ms:performance.now()-start,status:r.status}});
  expect(slow.status).toBe(200);expect(slow.ms).toBeGreaterThanOrEqual(100);
  await cdp.send('Network.emulateNetworkConditions',{offline:false,latency:0,downloadThroughput:-1,uploadThroughput:-1});
  await cdp.send('HeapProfiler.collectGarbage');
  const heapBefore=await cdp.send('Runtime.getHeapUsage'),domBefore=await cdp.send('Memory.getDOMCounters');
  await page.evaluate(()=>{
   const probe=window.__mvPerf;probe.tasks=[];probe.supported=PerformanceObserver.supportedEntryTypes.includes('longtask');if(probe.supported){probe.observer=new PerformanceObserver(list=>{for(const task of list.getEntries())probe.tasks.push(task.duration)});probe.observer.observe({type:'longtask'})}
  });
  let maxVideos=0,maxCards=0,maxNodes=0,maxVideoListeners=0;const warm=[],cold=[];const started=Date.now();
  // Repeated forward/backward selections cover both eviction and reuse.
  for(let i=0;i<200;i++){
   const index=(Math.floor(i/7)%2===0?i%7+1:7-i%7-1);
   const m=await scroll.evaluate(async(el,index)=>{
    const target=[...el.children].filter(x=>x.dataset.pk)[index];if(!target)throw Error('Missing Reel snap anchor');
    const pk=target.dataset.pk,old=target.querySelector('video'),preloaded=!!old&&old.readyState>=2;
    const start=performance.now();el.scrollTop+=target.getBoundingClientRect().top-el.getBoundingClientRect().top;
    return await new Promise((resolve,reject)=>{
     function tick(){
      const card=[...el.children].find(x=>x.dataset.pk===pk),v=card?.querySelector('video'),elapsed=performance.now()-start;
      if(card?.classList.contains('mp-reel-frame-ready')&&v&&v.readyState>=2&&!v.paused&&Math.abs(card.getBoundingClientRect().top-el.getBoundingClientRect().top)<5){
       resolve({ms:elapsed,preloaded,videos:el.querySelectorAll('video').length,cards:el.querySelectorAll('.mp-reel:not(.mp-reel-end)').length,nodes:el.querySelectorAll('*').length,videoListeners:window.__mvPerf.counts.video});return
      }
      if(elapsed>8000){reject(Error('Reel selection timeout '+JSON.stringify({pk,ready:v?.readyState,paused:v?.paused,elapsed})));return}requestAnimationFrame(tick)
     }tick()
    })
   },index);
   maxVideos=Math.max(maxVideos,m.videos);maxCards=Math.max(maxCards,m.cards);(m.preloaded?warm:cold).push(m.ms);
   maxNodes=Math.max(maxNodes,m.nodes);maxVideoListeners=Math.max(maxVideoListeners,m.videoListeners);expect(m.videos).toBeLessThanOrEqual(4);expect(m.cards).toBeLessThanOrEqual(7);
   // Real shared read/media limits remain enabled; spread the stress workload.
   await page.waitForTimeout(400)
  }
  const percentile=(a,p)=>a.length?Math.round([...a].sort((x,y)=>x-y)[Math.ceil(a.length*p)-1]*10)/10:null;
  console.log('REEL_BENCH '+JSON.stringify({selections:200,elapsedMs:Date.now()-started,maxVideos,maxCards,preloadedSamples:warm.length,preloadedP50:percentile(warm,.5),preloadedP95:percentile(warm,.95),coldSamples:cold.length,coldP95:percentile(cold,.95),slowRequestMs:slow.ms}));
  const taskReport=await page.evaluate(()=>{const p=window.__mvPerf;if(p.observer){for(const task of p.observer.takeRecords())p.tasks.push(task.duration);p.observer.disconnect()}return {supported:p.supported,tasks:p.tasks,routeListeners:p.counts.route}});
  await cdp.send('HeapProfiler.collectGarbage');
  const heapAfter=await cdp.send('Runtime.getHeapUsage'),domAfter=await cdp.send('Memory.getDOMCounters');
  const heapGrowth=heapAfter.usedSize-heapBefore.usedSize;
  console.log('REEL_FRONTEND_BENCH '+JSON.stringify({selections:200,heapBefore:heapBefore.usedSize,heapAfter:heapAfter.usedSize,heapGrowth,domBefore,domAfter,maxNodes,maxVideoListeners,routeListeners:taskReport.routeListeners,longTaskSupported:taskReport.supported,longTasks:taskReport.tasks.length,longTaskTotalMs:taskReport.tasks.reduce((a,b)=>a+b,0),longTaskP95Ms:percentile(taskReport.tasks,.95)}));
  expect(taskReport.supported).toBe(true);expect(taskReport.routeListeners).toBeGreaterThanOrEqual(3);
  expect(maxNodes,'mounted Reel subtree nodes').toBeLessThanOrEqual(1200);
  expect(maxVideoListeners,'seven explicit pointer/context listeners per pooled video').toBeLessThanOrEqual(28);
  expect(heapGrowth,'post-GC JS heap growth after 200 selections').toBeLessThan(16*1024*1024);
  if(taskReport.tasks.length)expect(percentile(taskReport.tasks,.95),'long-task p95 budget on CI runner').toBeLessThan(300);
  expect(warm.length,'real preloaded selections must be observed').toBeGreaterThan(0);
  expect(percentile(warm,.95),'preloaded first-frame p95 target').toBeLessThan(200);
  // Accessibility checks after timing collection so instrumentation does not affect benchmarks.
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.addScriptTag({path:require.resolve('axe-core')});
  const audit=async selector=>page.evaluate(async selector=>(await axe.run(document.querySelector(selector),{runOnly:{type:'rule',values:['button-name','image-alt','aria-valid-attr','aria-valid-attr-value','aria-allowed-role','aria-hidden-focus','region','label']}})).violations.map(v=>({id:v.id,targets:v.nodes.map(n=>n.target)})),selector);
  expect(await audit('.mp-reels')).toEqual([]);
  const selected=()=>scroll.evaluate(el=>[...el.children].find(x=>x.dataset.pk&&Math.abs(x.getBoundingClientRect().top-el.getBoundingClientRect().top)<5)?.dataset.pk);
  const oldPk=await selected();await scroll.focus();await page.keyboard.press('ArrowDown');await expect.poll(selected).not.toBe(oldPk);
  await page.keyboard.press('k');await expect.poll(selected).toBe(oldPk);await page.keyboard.press('j');await expect.poll(selected).not.toBe(oldPk);await page.keyboard.press('ArrowUp');await expect.poll(selected).toBe(oldPk);
  const keyCard=page.locator('.mp-reel[data-pk="'+oldPk+'"]'),player=keyCard.locator('video');
  await expect.poll(()=>player.evaluate(v=>!v.paused&&v.readyState>=2)).toBe(true);
  await expect(page.locator('.mp-reel-sr[role=status]')).toContainText('Reel by @');
  await page.keyboard.press('Space');await expect.poll(()=>player.evaluate(v=>v.paused)).toBe(true);
  await page.keyboard.press('Space');await expect.poll(()=>player.evaluate(v=>v.paused)).toBe(false);
  const mute=await player.evaluate(v=>v.muted);await page.keyboard.press('m');await expect.poll(()=>player.evaluate(v=>v.muted)).not.toBe(mute);await page.keyboard.press('m');
  const like=keyCard.getByRole('button',{name:'Like reel'}),prior=await like.getAttribute('aria-pressed');await page.keyboard.press('l');await expect(like).toHaveAttribute('aria-pressed',prior==='true'?'false':'true');await expect(page.locator('.mp-reel-sr[role=status]')).toHaveText(prior==='true'?'Reel not liked':'Reel liked');
  await page.keyboard.press('c');const sheet=page.getByRole('dialog',{name:'Comments'});await expect(sheet).toBeVisible();
  expect(await audit('dialog[open]')).toEqual([]);
  await page.keyboard.press('Escape');await expect(sheet).toHaveCount(0);await expect(scroll).toBeFocused();
  // Sheet closure and media reauthorization are asynchronous. Do not send a
  // page-level key until the enabled slider actually owns focus.
  const slider=keyCard.getByRole('slider',{name:'Seek reel'});
  await expect.poll(selected).toBe(oldPk);
  await expect(slider).toBeEnabled();
  await slider.evaluate(el=>el.focus({preventScroll:true}));
  await expect(slider).toBeFocused();
  expect(await selected()).toBe(oldPk);
  await slider.press('ArrowDown');
  // Observe through scroll/IntersectionObserver delivery, not just the key event.
  await scroll.evaluate(async el=>{for(let i=0;i<4;i++)await new Promise(requestAnimationFrame)});
  expect(await selected()).toBe(oldPk);
  await scroll.focus();await page.emulateMedia({reducedMotion:'no-preference'});
  // Kill only one real Reel media URL; all auth/source requests stay real.
  const failed=await scroll.evaluate(el=>{const children=[...el.children].filter(x=>x.dataset.pk),at=children.findIndex(x=>Math.abs(x.getBoundingClientRect().top-el.getBoundingClientRect().top)<5);return children[at+1]?.dataset.pk});
  expect(failed).toBeTruthy();let failures=0;
  const abortMedia=async route=>{const u=new URL(route.request().url());if(u.searchParams.get('a')==='p_media'&&u.searchParams.get('pk')===failed&&u.searchParams.get('reel')==='1'&&u.searchParams.get('v')!=='thumb'){failures++;await route.abort('failed')}else await route.fallback()};
  await page.route('**/api.php?**',abortMedia);routeInstalled=true;
  // Re-open a linked failed Reel so an already-buffered copy cannot mask failure.
  await page.goto('/#/reels/'+failed);
  await expect.poll(()=>failures,{timeout:20000}).toBeGreaterThanOrEqual(2);
  await expect.poll(()=>scroll.evaluate(el=>{const x=[...el.children].find(c=>c.dataset.pk&&Math.abs(c.getBoundingClientRect().top-el.getBoundingClientRect().top)<5);return x?.dataset.pk}),{timeout:25000}).not.toBe(failed);
  expect(await page.locator('.mp-reel-video').count()).toBeLessThanOrEqual(4);
  await page.unroute('**/api.php?**',abortMedia);routeInstalled=false;
  await page.goto('/#/home');await expect(page.locator('.mp-reel-video')).toHaveCount(0);
  await expect.poll(()=>page.evaluate(()=>({...window.__mvPerf.counts}))).toEqual({route:0,video:0});
  await cdp.send('HeapProfiler.collectGarbage');console.log('REEL_FRONTEND_EXIT '+JSON.stringify({heap:await cdp.send('Runtime.getHeapUsage'),dom:await cdp.send('Memory.getDOMCounters')}));
  await page.evaluate(()=>window.__mvPerf.restore());
 }finally{
  await page.evaluate(()=>{window.__mvPerf?.observer?.disconnect();window.__mvPerf?.restore()}).catch(()=>{});
  if(routeInstalled)await page.unroute('**/api.php?**').catch(()=>{});
  if(cdp){await cdp.send('Network.emulateNetworkConditions',{offline:false,latency:0,downloadThroughput:-1,uploadThroughput:-1}).catch(()=>{});await cdp.detach().catch(()=>{})}
  await page.goto('/#/home').catch(()=>{});networkFixture('clear-reel-stress',prefix);
  if(owner){if(source)await req(owner,'p_delete',{data:{pk:source}}).catch(()=>{});await owner.close()}
  networkFixture('reels-disable');fs.rmSync(tmp,{recursive:true,force:true})
 }
});


test('Reel feed tabs persist per account and keep social empty state separate',async({page})=>{
 networkFixture('reels-enable');networkFixture('reel-tabs-enable');
 try{
  await uiLogin(page);await page.goto('/#/reels');
  const group=page.getByRole('group',{name:'Reel feeds'});await expect(group).toBeVisible();
  await expect(group.getByRole('button',{name:'For You',exact:true})).toHaveAttribute('aria-pressed','true');
  const following=page.waitForRequest(r=>{const u=new URL(r.url());return u.searchParams.get('a')==='p_reels_recent'&&u.searchParams.get('feed')==='following'});
  await group.getByRole('button',{name:'Following',exact:true}).click();await following;
  await expect(group.getByRole('button',{name:'Following',exact:true})).toHaveAttribute('aria-pressed','true');
  await page.reload();await expect(group.getByRole('button',{name:'Following',exact:true})).toHaveAttribute('aria-pressed','true');
  const friends=page.waitForRequest(r=>{const u=new URL(r.url());return u.searchParams.get('a')==='p_reels_recent'&&u.searchParams.get('feed')==='friends'});
  await group.getByRole('button',{name:'Friends',exact:true}).click();await friends;await expect(group.getByRole('button',{name:'Friends',exact:true})).toHaveAttribute('aria-pressed','true');
  await group.getByRole('button',{name:'For You',exact:true}).click();await expect(group.getByRole('button',{name:'For You',exact:true})).toHaveAttribute('aria-pressed','true');
 }finally{await page.goto('/#/home').catch(()=>{});networkFixture('reel-tabs-disable');networkFixture('reels-disable')}
});

test('advanced Reel renderer validates trim and produces standard mixed MP4',async({page})=>{
 const {execFileSync}=require('node:child_process'),path=require('node:path'),fs=require('node:fs'),os=require('node:os');const fixture=mode=>execFileSync('php',[path.join(__dirname,'fixture.php'),mode]);const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'mv-render-'));try{fixture('reels-enable');await uiLogin(page);const ctx=page.context();expect((await (await req(ctx,'p_config')).json()).reel_editor).toBe(true);const clip=path.join(tmp,'clip.mp4'),music=path.join(tmp,'music.mp3');execFileSync('ffmpeg',['-hide_banner','-loglevel','error','-f','lavfi','-i','color=c=red:s=64x64:r=10:d=2','-c:v','libx264','-pix_fmt','yuv420p','-y',clip]);execFileSync('ffmpeg',['-hide_banner','-loglevel','error','-f','lavfi','-i','sine=frequency=440:duration=2','-af','adelay=1000:all=1','-y',music]);const file={name:'clip.mp4',mimeType:'video/mp4',buffer:fs.readFileSync(clip)},audio={name:'music.mp3',mimeType:'audio/mpeg',buffer:fs.readFileSync(music)};const timeline={clips:[{start:0.25,end:1.25,filter:'mono',transition:'fade'},{start:0.5,end:1.5,filter:'warm',transition:'cut'}],original:0.5,musicGain:0.3,musicStart:1};await req(ctx,'p_reel_render',{multipart:{timeline:JSON.stringify({...timeline,clips:[{start:1,end:0}]}),clip0:file},status:400});await req(ctx,'p_reel_render',{multipart:{timeline:JSON.stringify(timeline),clip0:file,clip1:file,music:audio},headers:{'X-Posts-Account':'99999999'},status:409});const res=await req(ctx,'p_reel_render',{multipart:{timeline:JSON.stringify(timeline),clip0:file,clip1:file,music:audio}});expect(res.headers()['content-type']).toContain('video/mp4');expect(res.headers()['cache-control']).toContain('no-store');const result=path.join(tmp,'result.mp4');fs.writeFileSync(result,await res.body());const probe=JSON.parse(execFileSync('ffprobe',['-v','error','-show_entries','format=duration:stream=codec_type','-of','json',result]));expect(Number(probe.format.duration)).toBeCloseTo(2,0);expect(probe.streams.map(s=>s.codec_type).sort()).toEqual(['audio','video']);const pcm=execFileSync('ffmpeg',['-v','error','-i',result,'-t','0.3','-vn','-ac','1','-f','s16le','-']);let energy=0;for(let i=0;i+1<pcm.length;i+=2)energy+=pcm.readInt16LE(i)**2;expect(Math.sqrt(energy/(pcm.length/2))).toBeGreaterThan(100);const pixels=execFileSync('ffmpeg',['-v','error','-ss','0.5','-i',result,'-vf','scale=1:1','-frames:v','1','-pix_fmt','rgb24','-f','rawvideo','-']);expect(Math.max(...pixels)-Math.min(...pixels)).toBeLessThan(12);await req(ctx,'p_reel_render',{multipart:{timeline:JSON.stringify({...timeline,clips:[{start:0,end:1,filter:'invalid'}]}),clip0:file},status:400});const recorded=path.join(tmp,'recorded.webm');execFileSync('ffmpeg',['-hide_banner','-loglevel','error','-f','lavfi','-i','color=c=blue:s=64x64:r=15:d=2','-c:v','libvpx','-live','1','-y',recorded]);const webm={name:'recorded.webm',mimeType:'video/webm',buffer:fs.readFileSync(recorded)};const rendered=await req(ctx,'p_reel_render',{multipart:{timeline:JSON.stringify({clips:[{start:0,end:1}],musicStart:0}),clip0:webm}});expect(rendered.headers()['content-type']).toContain('video/mp4');await req(ctx,'p_reel_render',{multipart:{timeline:JSON.stringify({...timeline,musicStart:600}),clip0:file,clip1:file,music:audio},status:422});const poster=await png(page);await req(ctx,'p_up',{multipart:{media:{name:'result.mp4',mimeType:'video/mp4',buffer:fs.readFileSync(result)},poster:{name:'poster.png',mimeType:'image/png',buffer:poster}}});}finally{fixture('reels-disable');fs.rmSync(tmp,{recursive:true,force:true})}
});

test('Reel source timeline survives reload and blocks unrendered publishing',async({page})=>{
 const {execFileSync}=require('node:child_process'),path=require('node:path'),fs=require('node:fs'),os=require('node:os');const fixture=mode=>execFileSync('php',[path.join(__dirname,'fixture.php'),mode]);const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'mv-timeline-'));try{fixture('reels-enable');await uiLogin(page);const file=path.join(tmp,'clip.mp4');execFileSync('ffmpeg',['-hide_banner','-loglevel','error','-f','lavfi','-i','color=c=red:s=64x64:r=10:d=2','-c:v','libx264','-pix_fmt','yuv420p','-y',file]);const bytes=fs.readFileSync(file);const open=async()=>{await page.getByRole('button',{name:'Create',exact:true}).click();await page.getByRole('dialog',{name:'Create',exact:true}).getByRole('button',{name:'Reel',exact:true}).click();await page.getByRole('button',{name:'Advanced timeline'}).click()};await open();const editor=page.locator('.mp-reel-editor');await expect(editor).toBeVisible();const supported=await page.evaluate(()=>!!document.createElement('video').canPlayType('video/mp4; codecs="avc1.42E01E"'));test.skip(!supported,'Browser build lacks H.264 decoding');await editor.getByLabel('Timeline clips').setInputFiles([{name:'a.mp4',mimeType:'video/mp4',buffer:bytes},{name:'b.mp4',mimeType:'video/mp4',buffer:bytes}]);await expect(editor.locator('.mp-reel-clip')).toHaveCount(2);await expect(editor.getByLabel('Reel timeline preview')).toBeVisible();await auditReelSurface(page,'.mp-reel-editor','Studio timeline');const moveLater=editor.getByRole('button',{name:'Move clip 1 later'});await moveLater.focus();await moveLater.press('Enter');await expect(editor.locator('.mp-reel-clip-select').nth(1)).toBeFocused();const moveEarlier=editor.getByRole('button',{name:'Move clip 2 earlier'});await moveEarlier.focus();await moveEarlier.press('Enter');await expect(editor.locator('.mp-reel-clip-select').first()).toBeFocused();await editor.getByRole('button',{name:'Monochrome',exact:true}).click();await expect(editor.getByLabel('Video filter').first()).toHaveValue('3');await expect(editor.getByLabel('Transition').first()).toHaveValue('1');await editor.getByLabel('Trim start',{exact:true}).first().evaluate(el=>{el.value='0.5';el.dispatchEvent(new Event('input',{bubbles:true}))});await expect(editor.getByLabel('Start (seconds)').first()).toHaveValue('0.5');await page.evaluate(()=>{const rows=[...document.querySelectorAll('.mp-reel-clip')],handle=rows[0].querySelector('.mp-reel-drag'),original=document.elementFromPoint;handle.setPointerCapture=()=>{};document.elementFromPoint=()=>rows[1];try{for(const type of ['pointerdown','pointermove','pointerup'])handle.dispatchEvent(new PointerEvent(type,{pointerId:91,button:0,clientX:10,clientY:10,bubbles:true}))}finally{document.elementFromPoint=original}});await expect(editor.getByLabel('Start (seconds)').nth(1)).toHaveValue('0.5');const music=path.join(tmp,'music.wav');execFileSync('ffmpeg',['-v','error','-f','lavfi','-i','sine=frequency=440:duration=8','-y',music]);await editor.getByLabel('Timeline music file').setInputFiles({name:'music.wav',mimeType:'audio/wav',buffer:fs.readFileSync(music)});const offset=editor.getByLabel('Music segment start');await expect(offset).toBeEnabled();await offset.evaluate(el=>{el.value='1';el.dispatchEvent(new Event('input',{bubbles:true}))});await expect(offset).toHaveValue('1');await expect.poll(()=>editor.locator('audio').evaluate(a=>a.currentTime)).toBeGreaterThan(2.5);await editor.getByRole('button',{name:'Close editor'}).click();await expect(page.getByText('Draft saved on this device')).toBeVisible();await page.reload();await expect(page.locator('section.mp-reel-studio')).toBeVisible();expect(new URL(page.url()).hash).toBe('#/create/reel');await page.getByRole('button',{name:'Advanced timeline'}).click();await expect(editor.locator('.mp-reel-clip')).toHaveCount(2);await expect(editor.getByLabel('Start (seconds)').nth(1)).toHaveValue('0.5');await expect(editor.getByLabel('Music segment start')).toBeEnabled();await expect(editor.getByLabel('Music segment start')).toHaveValue('1');await expect(editor.getByLabel('Video filter').first()).toHaveValue('3');await expect(editor.getByLabel('Transition').first()).toHaveValue('1');await editor.getByRole('button',{name:'Close editor'}).click();await page.getByRole('button',{name:'Next →'}).click();await expect(page.getByText('Render your updated timeline first')).toBeVisible();await page.getByRole('button',{name:'Clear timeline',exact:true}).click();await page.getByRole('button',{name:'Discard timeline',exact:true}).click();await page.getByRole('button',{name:'Close New post',exact:true}).click();}finally{fixture('reels-disable');fs.rmSync(tmp,{recursive:true,force:true})}
});

test('embedded Reel camera requests permission only on action and releases tracks on close',async({page})=>{
 const fixture=mode=>require('node:child_process').execFileSync('php',[require('node:path').join(__dirname,'fixture.php'),mode]);try{fixture('reels-enable');await uiLogin(page);
 const supported=await page.evaluate(()=>!!navigator.mediaDevices&&typeof MediaRecorder==='function'&&typeof HTMLCanvasElement.prototype.captureStream==='function');test.skip(!supported,'Browser build lacks embedded camera recording primitives');
 await page.evaluate(()=>{window.__reelCameraCalls=0;window.__reelCameraTracks=[];navigator.mediaDevices.getUserMedia=async()=>{window.__reelCameraCalls++;const canvas=document.createElement('canvas');canvas.width=64;canvas.height=64;const ctx=canvas.getContext('2d');ctx.fillRect(0,0,64,64);const stream=canvas.captureStream(15);window.__reelCameraTracks.push(...stream.getTracks());return stream}});
 await page.getByRole('button',{name:'Create',exact:true}).click();await page.getByRole('dialog',{name:'Create',exact:true}).getByRole('button',{name:'Reel',exact:true}).click();await page.getByRole('button',{name:'Advanced timeline'}).click();const editor=page.locator('.mp-reel-editor');await expect(editor).toBeVisible();expect(await page.evaluate(()=>window.__reelCameraCalls)).toBe(0);
 await editor.getByRole('button',{name:'Record clip',exact:true}).click();await expect(editor.getByRole('button',{name:'Start recording'})).toBeVisible();await expect.poll(()=>page.evaluate(()=>window.__reelCameraCalls)).toBe(1);
 await editor.getByRole('button',{name:'Close camera'}).click();await expect(editor.locator('.mp-reel-camera')).toBeHidden();await expect.poll(()=>page.evaluate(()=>window.__reelCameraTracks.every(t=>t.readyState==='ended'))).toBe(true);
 await editor.getByRole('button',{name:'Record clip',exact:true}).click();await expect.poll(()=>page.evaluate(()=>window.__reelCameraCalls)).toBe(2);await editor.getByRole('button',{name:'Close editor'}).click();await expect(editor).toHaveCount(0);await expect.poll(()=>page.evaluate(()=>window.__reelCameraTracks.every(t=>t.readyState==='ended'))).toBe(true);
 }finally{fixture('reels-disable')}
});

test('embedded recorder retains two synthetic camera clips on supported Chromium',async({page},testInfo)=>{
 test.skip(testInfo.project.name!=='chromium','Real MediaRecorder synthetic fixture is exercised once on desktop Chromium');
 const fixture=mode=>require('node:child_process').execFileSync('php',[require('node:path').join(__dirname,'fixture.php'),mode]);try{fixture('reels-enable');await uiLogin(page);
 const supported=await page.evaluate(()=>!!navigator.mediaDevices&&typeof MediaRecorder==='function'&&typeof HTMLCanvasElement.prototype.captureStream==='function'&&['video/mp4;codecs=avc1.42E01E,mp4a.40.2','video/mp4','video/webm;codecs=vp8,opus','video/webm;codecs=vp9,opus','video/webm'].some(t=>MediaRecorder.isTypeSupported(t)));test.skip(!supported,'No supported MediaRecorder format');
 await page.evaluate(()=>{window.__recordTracks=[];navigator.mediaDevices.getUserMedia=async()=>{const canvas=document.createElement('canvas');canvas.width=64;canvas.height=64;const ctx=canvas.getContext('2d');let frame=0;const draw=()=>{ctx.fillStyle=frame++%2?'red':'blue';ctx.fillRect(0,0,64,64)};draw();const stream=canvas.captureStream(15),track=stream.getVideoTracks()[0];window.__recordTracks.push(track);const timer=setInterval(()=>{if(track.readyState==='ended')clearInterval(timer);else draw()},65);return stream}});
 await page.getByRole('button',{name:'Create',exact:true}).click();await page.getByRole('dialog',{name:'Create',exact:true}).getByRole('button',{name:'Reel',exact:true}).click();await page.getByRole('button',{name:'Advanced timeline'}).click();const editor=page.locator('.mp-reel-editor');
 for(let n=1;n<=2;n++){await editor.getByRole('button',{name:'Record clip',exact:true}).click();await expect(editor.getByRole('button',{name:'Start recording'})).toBeEnabled();await editor.getByRole('button',{name:'Start recording'}).click();await expect(editor.getByText(/Recording 1\.\d/)).toBeVisible();await editor.getByRole('button',{name:'Stop recording'}).click();await expect(editor.locator('.mp-reel-clip')).toHaveCount(n);await expect.poll(()=>page.evaluate(()=>window.__recordTracks.every(t=>t.readyState==='ended'))).toBe(true)}
 await editor.getByRole('button',{name:'Close editor'}).click();await expect(page.getByText('Draft saved on this device')).toBeVisible();await page.getByRole('button',{name:'Advanced timeline'}).click();await expect(editor.locator('.mp-reel-clip')).toHaveCount(2);
 }finally{fixture('reels-disable')}
});

test('Reel caption endpoints validate cues, isolate account and burn literal text',async({page})=>{
 const {execFileSync}=require('node:child_process'),path=require('node:path'),fs=require('node:fs'),os=require('node:os');const fixture=mode=>execFileSync('php',[path.join(__dirname,'fixture.php'),mode]);const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'mv-captions-'));try{fixture('reels-enable');await uiLogin(page);const ctx=page.context(),cfg=await (await req(ctx,'p_config')).json();expect(cfg.reel_captions).toBe(true);expect(cfg.reel_asr).toBe(true);const input=path.join(tmp,'input.mp4');execFileSync('ffmpeg',['-v','error','-f','lavfi','-i','color=c=blue:s=540x960:r=15:d=2','-f','lavfi','-i','sine=frequency=440:duration=2','-c:v','libx264','-pix_fmt','yuv420p','-c:a','aac','-shortest','-y',input]);const video={name:'reel.mp4',mimeType:'video/mp4',buffer:fs.readFileSync(input)};const transcript=await (await req(ctx,'p_reel_transcribe',{multipart:{video}})).json();expect(transcript.cues).toEqual([{start:0.1,end:0.9,text:'Synthetic caption'}]);await req(ctx,'p_reel_transcribe',{multipart:{video},headers:{'X-Posts-Account':'99999999'},status:409});await req(ctx,'p_reel_caption_burn',{multipart:{video,cues:JSON.stringify([{start:0,end:3,text:'invalid'}])},status:422});const res=await req(ctx,'p_reel_caption_burn',{multipart:{video,cues:JSON.stringify([{start:0.1,end:0.9,text:"Literal %{pts} : ' : [x]"}])}});expect(res.headers()['content-type']).toContain('video/mp4');expect(res.headers()['cache-control']).toContain('no-store');const result=path.join(tmp,'output.mp4');fs.writeFileSync(result,await res.body());const frame=f=>execFileSync('ffmpeg',['-v','error','-ss','0.5','-i',f,'-frames:v','1','-pix_fmt','rgb24','-f','rawvideo','-'],{maxBuffer:4*1024*1024});const before=frame(input),after=frame(result);expect(before.length).toBe(after.length);let white=0;for(let i=0;i<after.length;i+=3)if(after[i]>190&&after[i+1]>190&&after[i+2]>190)white++;expect(white).toBeGreaterThan(20);const supported=await page.evaluate(()=>!!document.createElement('video').canPlayType('video/mp4; codecs="avc1.42E01E"'));if(supported){await page.getByRole('button',{name:'Create',exact:true}).click();await page.getByRole('dialog',{name:'Create',exact:true}).getByRole('button',{name:'Reel',exact:true}).click();const composer=page.locator('section.mp-reel-studio');await expect(composer).toBeVisible();await expect(composer.getByRole('button',{name:'Select video',exact:true})).toBeEnabled();await composer.getByLabel('Select Reel video file',{exact:true}).setInputFiles(video);await expect.poll(async()=>{const count=await composer.locator('.mp-slide-edit').count();const status=await composer.locator('.mp-composer-footer [role=status],.mp-composer-footer [role=alert]').allTextContents();return JSON.stringify({count,status})},{timeout:125000,message:'Caption source must finish the real video import'}).toContain('"count":1');await composer.getByRole('button',{name:'Timed captions'}).click();const editor=page.locator('.mp-caption-editor');await expect(editor.getByRole('button',{name:'Generate automatic captions'})).toBeEnabled();await editor.getByRole('button',{name:'Generate automatic captions'}).click();await expect(editor.getByLabel('Caption 1 text')).toHaveValue('Synthetic caption');await editor.getByLabel('Caption 1 text').fill('Edited caption');await editor.getByRole('button',{name:'Apply captions'}).click();await expect(editor).toHaveCount(0,{timeout:30000});await expect(composer.locator('.mp-slide-edit')).toHaveCount(1);}}finally{fixture('reels-disable');fs.rmSync(tmp,{recursive:true,force:true})}
});

test('Reel watch metrics are bounded, idempotent, owner-only and reset-safe',async({page,browser})=>{
 const {execFileSync}=require('node:child_process'),path=require('node:path'),fs=require('node:fs'),os=require('node:os');const fixture=mode=>execFileSync('php',[path.join(__dirname,'fixture.php'),mode]);const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'mv-watch-'));let creator;try{fixture('reels-enable');await uiLogin(page);const ctx=page.context();creator=await account(browser,'e2e_outsider');const filename=path.join(tmp,'fixture.mp4');execFileSync('ffmpeg',['-v','error','-f','lavfi','-i','color=c=green:s=64x64:r=10:d=1','-c:v','libx264','-pix_fmt','yuv420p','-movflags','+faststart','-y',filename]);const poster=await png(page);const make=async(caption,audience=0)=>{const upload=await (await req(creator,'p_up',{multipart:{media:{name:'fixture.mp4',mimeType:'video/mp4',buffer:fs.readFileSync(filename)},poster:{name:'poster.png',mimeType:'image/png',buffer:poster}}})).json();return (await (await req(creator,'p_create',{data:post(caption,{audience,media:[{token:upload.token}]})})).json()).pk};
 const pk=await make('Watch fixture #reelwatchfixture'),hidden=await make('Private watch fixture',3);execFileSync('ffmpeg',['-v','error','-f','lavfi','-i','testsrc2=s=64x64:r=15:d=8','-c:v','libx264','-pix_fmt','yuv420p','-movflags','+faststart','-y',filename]);const related=await make('Related #reelwatchfixture');const ranked=await (await req(ctx,'p_reels_start',{data:{}})).json();const generation=ranked.generation,session=attempt();const start={pk,session,generation,src:'for_you'};
 await req(ctx,'p_reel_watch_start',{data:{...start,src:'invalid',session:attempt()},status:400});
 await req(ctx,'p_reel_watch_start',{data:{...start,pk:hidden,session:attempt()},status:404});const metadata=await (await req(ctx,'p_reel_watch_start',{data:start})).json();expect(metadata.duration_ms).toBe(1000);await req(ctx,'p_reel_watch_start',{data:start});await req(creator,'p_reel_watch_start',{data:start,status:404});await req(ctx,'p_reel_watch',{data:{session,generation,seq:1,watch_ms:600000},status:400});await new Promise(r=>setTimeout(r,2100));await req(ctx,'p_reel_watch',{data:{session,generation,seq:1,watch_ms:2000}});await req(ctx,'p_reel_watch',{data:{session,generation,seq:1,watch_ms:2000}});await req(ctx,'p_reel_watch',{data:{session,generation,seq:2,watch_ms:500},status:400});await req(ctx,'p_reel_insights',{params:{pk},status:404});const metrics=await (await req(creator,'p_reel_insights',{params:{pk}})).json();expect(metrics).toMatchObject({plays:1,viewers:1,reach:1,watch_ms:2000,average_watch_ms:2000,average_watch_ratio:1,r25:null,r50:null,r75:null,completed:null,replays:1,retention:null,traffic_sources:null,active_hours_utc:null});const learned=await (await req(ctx,'p_reels_start',{data:{}})).json();const items=(await (await req(ctx,'p_reels',{params:{cursor:learned.cursor}})).json()).items;expect(items.find(x=>x.pk===related)?.why).toBe('interest');expect(items.some(x=>x.pk===pk)).toBe(false);const reset=await (await req(ctx,'p_reel_reset',{data:{}})).json();expect(reset.generation).toBe(generation+1);await req(ctx,'p_reels',{params:{cursor:learned.cursor},status:404});await req(ctx,'p_reel_watch',{data:{session,generation,seq:3,watch_ms:2000},status:409});await req(ctx,'p_reel_watch_start',{data:{...start,session:attempt()},status:409});const fresh=await (await req(ctx,'p_reels_start',{data:{}})).json();const freshItems=(await (await req(ctx,'p_reels',{params:{cursor:fresh.cursor}})).json()).items;expect(freshItems.find(x=>x.pk===related)?.why).toBe('recent');expect(freshItems.some(x=>x.pk===pk)).toBe(true);expect((await (await req(creator,'p_reel_insights',{params:{pk}})).json()).watch_ms).toBe(2000);await page.goto('/#/reels');await expect(page.getByRole('button',{name:'Reels recommendation settings'})).toBeVisible();await page.getByRole('button',{name:'Reels recommendation settings'}).click();const recommendations=page.getByRole('dialog',{name:'Reels recommendations',exact:true});await expect(recommendations.getByRole('button',{name:'Reset recommendations',exact:true})).toBeVisible();await recommendations.getByRole('button',{name:'Cancel',exact:true}).click();
 // Real player queue: inject one HTTP 429 in the CI-only server and verify
 // the subsequent authenticated sample reached the actual database.
 networkFixture('reel-network-arm','watch',related);
 try{await page.goto('/?reel-e2e='+attempt()+'#/reels/'+related);const card=page.locator('.mp-reel').first(),video=card.locator('video');await expect(card).toHaveAttribute('data-pk',related);await expect.poll(()=>video.evaluate(v=>JSON.stringify({ready:v.readyState>=2,state:v.readyState,network:v.networkState,mediaError:v.error?.code??null,h264:v.canPlayType('video/mp4; codecs="avc1.42E01E"')})),{message:'Watch retry fixture must decode in the real browser'}).toContain('"ready":true');if(await video.evaluate(v=>v.paused))await card.getByRole('button',{name:'Play reel',exact:true}).click();await expect.poll(()=>video.evaluate(v=>v.paused)).toBe(false);await expect.poll(()=>networkStatus().session||null,{timeout:20000,message:'Real watch start must reach the test server'}).not.toBeNull();await expect.poll(()=>!!networkStatus().blocked,{timeout:30000,message:'Real watch sample must receive injected 429'}).toBe(true);const blocked=networkStatus().blocked;await expect.poll(()=>{const state=networkStatus();return state.session===blocked.session&&state.ack?.seq>=blocked.seq&&state.ack?.watch_ms>=blocked.watch_ms&&state.ack?.generation===state.generation},{timeout:30000,message:'Retry must persist the same session and cumulative sample in MySQL'}).toBe(true)}finally{networkFixture('reel-network-clear')}
 }finally{fixture('reels-disable');if(creator)await creator.close();fs.rmSync(tmp,{recursive:true,force:true})}
});

test('direct media attempt retries exact bytes and cloud notes survive until publish',async({page})=>{
 await uiLogin(page);const ctx=page.context(),bytes=await png(page),id=attempt(),file={name:'photo.png',mimeType:'image/png',buffer:bytes};
 const first=await (await req(ctx,'p_up',{multipart:{attempt:id,media:file}})).json();expect(first.token).toBe(id);
 const second=await (await req(ctx,'p_up',{multipart:{attempt:id,media:file}})).json();expect(second.token).toBe(id);
 const changed=Buffer.from(bytes);changed[changed.length-1]^=1;await req(ctx,'p_up',{multipart:{attempt:id,media:{...file,buffer:changed}},status:409});
 const client=attempt(),media=[{token:id,alt:'accessible image',media_caption:'Photo-specific caption',tags:['e2e_owner']}];const existing=await (await req(ctx,'p_draft_get')).json();const save=await (await req(ctx,'p_draft_save',{data:{revision:existing.draft?.revision??null,client_key:client,data:{caption:'Cloud caption',media}}})).json();const restored=await (await req(ctx,'p_draft_get')).json();expect(restored.draft.revision).toBe(save.revision);expect(restored.draft.data.media[0]).toMatchObject(media[0]);const created=await (await req(ctx,'p_create',{data:post('Publish photo metadata',{client_key:client,media})})).json();const card=await (await req(ctx,'p_get',{params:{pk:created.pk}})).json();expect(card.media[0]).toMatchObject({alt:'accessible image',media_caption:'Photo-specific caption',tags:['e2e_owner']});expect((await (await req(ctx,'p_draft_get')).json()).draft).toBeNull();
});

test('photo tag approvals, positioned tags and ordered home restore respect current visibility',async({page,browser})=>{
 await uiLogin(page);const ctx=page.context(),other=await account(browser,'e2e_follower');try{
 const prior=await (await req(ctx,'p_tag_policy_get')).json();await req(ctx,'p_tag_policy_set',{data:{mode:1}});
 try{
  const bytes=await png(page),up=await (await req(other,'p_up',{multipart:{media:{name:'tag.png',mimeType:'image/png',buffer:bytes}}})).json();
  const payload=post('Tag approval regression',{media:[{token:up.token,tags:['e2e_owner'],tag_points:{e2e_owner:{x:2500,y:7500}}}]});
  await req(other,'p_create',{data:{...payload,media:[{...payload.media[0],tag_points:{e2e_owner:{x:10001,y:5000}}}]},status:400});
  const created=await (await req(other,'p_create',{data:payload})).json(),pk=created.pk;
  expect((await (await req(other,'p_get',{params:{pk}})).json()).media[0].tags).toEqual([]);
  expect((await (await req(ctx,'p_tag_inbox')).json()).items.some(x=>x.pk===pk)).toBe(true);
  await req(other,'p_tag_decide',{data:{pk,pos:0,approve:true}});
  expect((await (await req(other,'p_get',{params:{pk}})).json()).media[0].tags).toEqual([]);
  await req(ctx,'p_tag_decide',{data:{pk,pos:0,approve:true}});
  const card=await (await req(ctx,'p_get',{params:{pk}})).json();expect(card.media[0].tag_points.e2e_owner).toEqual({x:2500,y:7500});expect(card.media[0].tags).toEqual(['e2e_owner']);
  const tagged=await (await req(ctx,'p_tagged',{params:{u:'e2e_owner'}})).json();expect(tagged.items.some(x=>x.pk===pk)).toBe(true);
  const second=(await (await req(other,'p_create',{data:post('Second restore fixture')})).json()).pk;
  const restore=async()=> (await (await req(ctx,'p_home_restore',{params:{mode:'p_feed',keys:pk+','+second}})).json()).items;
  // Follower account may not be followed by owner; verify on the creator's own Following feed.
  const ownRestore=async()=> (await (await req(other,'p_home_restore',{params:{mode:'p_feed',keys:pk+','+second}})).json()).items;
  expect((await ownRestore()).map(x=>x.pk)).toEqual([pk,second]);await req(other,'p_view',{data:{keys:[pk]}});expect((await ownRestore())[0].seen).toBe(true);
  await req(other,'p_edit',{data:{pk,audience:3}});expect((await (await req(ctx,'p_tagged',{params:{u:'e2e_owner'}})).json()).items.some(x=>x.pk===pk)).toBe(false);expect((await restore()).some(x=>x.pk===pk)).toBe(false);
  await req(other,'p_edit',{data:{pk,audience:0}});await req(other,'p_archive',{data:{pk,on:true}});expect((await ownRestore()).map(x=>x.pk)).toEqual([second]);
  await req(other,'p_archive',{data:{pk,on:false}});await req(ctx,'p_media_tag_remove',{data:{pk,pos:0,username:'e2e_owner'}});expect((await (await req(other,'p_get',{params:{pk}})).json()).media[0].tags).toEqual([]);
 }finally{await req(ctx,'p_tag_policy_set',{data:{mode:prior.mode}})}
 await page.goto('/#/home');
 await expect(page.locator('.mp-feed-tabs')).toBeVisible();
 await expect(page.getByRole('button',{name:'Playback settings',exact:true})).toHaveCount(0);
 await page.goto('/#/me');await expect(page.locator('.mp-profile-tabs')).toBeVisible();await page.locator('#stg').click();await page.getByRole('button',{name:'Playback settings',exact:true}).click();await page.getByLabel('Autoplay muted feed videos').selectOption('2');await page.getByRole('button',{name:'Save playback preference'}).click();await page.reload();await expect(page.locator('.mp-profile-tabs')).toBeVisible();await page.locator('#stg').click();await page.getByRole('button',{name:'Playback settings',exact:true}).click();await expect(page.getByLabel('Autoplay muted feed videos')).toHaveValue('2');await page.getByLabel('Autoplay muted feed videos').selectOption('0');await page.getByRole('button',{name:'Save playback preference'}).click();
 }finally{await other.close()}
});

test('500-post feed keeps mounted cards bounded and restores a deep anchor',async({page},testInfo)=>{
 test.skip(testInfo.project.name!=='chromium','Long feed benchmark runs once on desktop Chromium');test.setTimeout(180000);
 await uiLogin(page);const prefix=crypto.randomBytes(3).toString('hex'),fixture=mode=>require('node:child_process').execFileSync('php',[require('node:path').join(__dirname,'fixture.php'),mode,prefix]);fixture('seed-scroll');
 try{await page.goto('/#/home');await page.getByRole('button',{name:'Following',exact:true}).click();const slots=page.locator('.mp-home .mp-slot'),cards=page.locator('.mp-home .mp-slot>.mp-card');await expect(slots.first()).toBeAttached();let maxMounted=0,started=Date.now();
 for(let i=0;i<65;i++){const count=await slots.count();if(count>=504)break;await page.locator('#list').evaluate(el=>{el.scrollTop=el.scrollHeight});const more=page.locator('.mp-home').getByRole('button',{name:'Load more',exact:true});if(await more.isVisible()&&await more.isEnabled())await more.click().catch(()=>{});await expect.poll(()=>slots.count(),{timeout:10000}).toBeGreaterThan(count);await page.evaluate(()=>new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(ok))));maxMounted=Math.max(maxMounted,await cards.count())}
 expect(await slots.count()).toBeGreaterThanOrEqual(504);await page.locator('#list').evaluate(el=>{el.scrollTop=el.scrollHeight*.72});await page.evaluate(()=>new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(ok))));expect(await cards.count()).toBeLessThanOrEqual(65);
 const anchor=await page.evaluate(()=>{const edge=document.querySelector('#list').getBoundingClientRect().top,slot=[...document.querySelectorAll('.mp-home .mp-slot:not([hidden])')].find(x=>x.getBoundingClientRect().bottom>edge);return {pk:slot.dataset.pk,offset:slot.getBoundingClientRect().top-edge}});await page.evaluate(pk=>{location.hash='#/p/'+pk},anchor.pk);await expect(page.locator('.mp-post-viewer .mp-card')).toBeVisible();await page.evaluate(()=>{location.hash='#/home'});await expect.poll(async()=>page.evaluate(({pk,offset})=>{const list=document.querySelector('#list'),slot=document.querySelector('.mp-home .mp-slot[data-pk="'+pk+'"]');if(!list||!slot||!slot.firstChild||slot.closest('[hidden]'))return 99999;return Math.abs(slot.getBoundingClientRect().top-list.getBoundingClientRect().top-offset)},anchor),{timeout:90000}).toBeLessThanOrEqual(8);expect(await cards.count()).toBeLessThanOrEqual(65);console.log('BENCH_BROWSER '+JSON.stringify({slots:await slots.count(),maxMounted,elapsedMs:Date.now()-started,restoredPk:anchor.pk}));
 }finally{fixture('clear-scroll')}
});

test('compact keyboard-height and interrupted sheet drag preserve the comment composer',async({page},testInfo)=>{
 test.skip(!['android','webkit','chromium'].includes(testInfo.project.name),'Mobile layout coverage plus Chromium desktop regression');await uiLogin(page);const ctx=page.context(),created=await (await req(ctx,'p_create',{data:post('Compact sheet '+attempt())})).json();await page.goto('/#/p/'+created.pk);const opener=page.getByRole('button',{name:'Comments',exact:true});await opener.click();const sheet=page.getByRole('dialog',{name:'Comments'}),input=sheet.getByRole('textbox',{name:'Write a comment'});await input.fill('Keep this draft');
 const viewport=page.viewportSize();try{await page.setViewportSize({width:375,height:390});await expect(sheet).toHaveClass(/mp-sheet-short/);await expect(input).toBeVisible();await expect.poll(async()=>{const box=await input.boundingBox();return !!box&&box.y>=0&&box.y+box.height<=395}).toBe(true);await expect(input).toHaveValue('Keep this draft');
 // Synthetic cancellation tests event semantics; actual touch/IME requires a physical device.
 await sheet.locator('.mp-head').evaluate(el=>{const handle=el.querySelector('.mp-sheet-handle');handle.setPointerCapture=()=>{};for(const [type,y] of [['pointerdown',40],['pointermove',220],['pointercancel',220]])handle.dispatchEvent(new PointerEvent(type,{pointerId:42,clientY:y,button:0,isPrimary:true,bubbles:true}))});await expect(sheet).toBeVisible();await expect(input).toHaveValue('Keep this draft');await expect(sheet).not.toHaveClass(/mp-sheet-dragging/);await expect.poll(()=>sheet.evaluate(el=>el.style.getPropertyValue('--mp-drag'))).toBe('0px');await sheet.getByRole('button',{name:'Dismiss sheet'}).focus();await page.keyboard.press('Enter');await expect(sheet).toHaveCount(0);
 }finally{if(viewport)await page.setViewportSize(viewport)}
});

test('legacy share writes reject stale Posts account assertion and logout event clears sibling tab',async({page})=>{
 await uiLogin(page,false);const ctx=page.context(),me=(await (await req(ctx,'me')).json()).me;const other=await ctx.newPage();try{await other.goto('/#/home');await expect(other.locator('.mp-home')).toBeVisible();await req(ctx,'send',{data:{to:me.id,body:'stale-account fixture'},headers:{'X-Posts-Account':String(Number(me.id)+1)},status:409});await req(ctx,'g_send',{data:{gk:'0000000000000000',body:'stale-account fixture'},headers:{'X-Posts-Account':String(Number(me.id)+1)},status:409});await req(ctx,'logout',{data:{}});await page.evaluate(()=>localStorage.setItem('mv-auth-change-v1',JSON.stringify({kind:'logout',nonce:'a'.repeat(32)})));await expect(other.locator('[name=password]')).toBeVisible();await expect(other.locator('.mp-home')).toHaveCount(0);
 }finally{await other.close()}
});

test('notification snapshot acknowledgement preserves arrivals and category choices',async({browser,page})=>{
 await uiLogin(page);const ctx=page.context(),actor=await account(browser,'e2e_follower');const prefs=await (await req(ctx,'p_prefs_get')).json();const update=mask=>req(ctx,'p_prefs',{data:{hidden_words:prefs.hidden_words,quiet:false,notif_mask:mask}});try{
 await update(31);const created=await (await req(ctx,'p_create',{data:post('Notification snapshot '+attempt())})).json();const add=body=>req(actor,'p_cmt_add',{data:{pk:created.pk,parent:0,body,client_key:attempt()}});await add('First '+attempt());const first=(await (await req(ctx,'notifs')).json()).find(n=>n.type==='pcomment'&&n.data===created.pk);expect(first).toBeTruthy();
 await add('Second '+attempt());await req(ctx,'notif_read',{data:{through:String(first.id)}});const events=(await (await req(ctx,'notifs')).json()).filter(n=>n.type==='pcomment'&&n.data===created.pk);expect(events).toHaveLength(2);expect(events.find(n=>String(n.id)===String(first.id)).r).toBeTruthy();expect(events.find(n=>String(n.id)!==String(first.id)).r).toBeNull();
 await req(ctx,'notif_read',{data:{through:'1junk'},status:400});await update(29);expect((await (await req(ctx,'notifs')).json()).filter(n=>n.type==='pcomment'&&n.data===created.pk)).toHaveLength(0);await update(31);await page.goto('/#/alerts');const matching=page.locator('.mp-post-notif').filter({has:page.locator('a.mp-notif-body[href^="#/p/'+created.pk+'/"]')});await expect(matching).toHaveCount(2);await expect(matching.first()).toBeVisible();
 }finally{await req(ctx,'p_prefs',{data:{hidden_words:prefs.hidden_words,quiet:!!Number(prefs.quiet),notif_mask:Number(prefs.notif_mask??31)}});await actor.close()}
});

test('search tabs find public caption and hashtag, retain and clear recent searches',async({browser,page})=>{
 await uiLogin(page);const ctx=page.context(),actor=await account(browser,'e2e_follower');try{const term='Search'+attempt().slice(0,12),created=await (await req(actor,'p_create',{data:post(term+' #'+term.toLowerCase())})).json();await page.goto('/#/search');const input=page.locator('#si');await input.fill(term);await page.getByRole('button',{name:'Posts',exact:true}).click();await expect(page.locator('.mp-search-grid a[href="#/p/'+created.pk+'"]')).toBeVisible();await page.getByRole('button',{name:'Tags',exact:true}).click();await expect(page.locator('.mp-search-tags').getByRole('link',{name:'#'+term.toLowerCase()})).toBeVisible();await input.fill('');await expect(page.locator('.mp-search-recent').getByRole('button',{name:term,exact:true})).toBeVisible();await page.getByRole('button',{name:'Clear history',exact:true}).click();await expect(page.locator('.mp-search-recent').getByRole('button',{name:term,exact:true})).toHaveCount(0);
 await req(actor,'p_edit',{data:{pk:created.pk,audience:3}});await input.fill(term);await page.getByRole('button',{name:'Posts',exact:true}).click();await expect(page.locator('.mp-search-grid')).toContainText('Nothing here yet');await expect(page.locator('.mp-search-grid a[href="#/p/'+created.pk+'"]')).toHaveCount(0);
 }finally{await actor.close()}
});

test('owner profile exposes creator dashboard and quote tab',async({page})=>{
 await uiLogin(page);const ctx=page.context(),created=await (await req(ctx,'p_create',{data:post('Dashboard fixture '+attempt())})).json();
 await page.goto('/#/me');await expect(page.getByRole('button',{name:'Quotes',exact:true})).toBeVisible();await expect(page.locator('.mp-profile-tools')).toHaveCount(0);await page.locator('#stg').click();await page.getByRole('button',{name:'Creator dashboard',exact:true}).click();const sheet=page.getByRole('dialog',{name:'Creator dashboard'});await expect(sheet).toContainText('Current totals for your available posts');await expect(sheet.locator('.mp-creator-row[href="#/p/'+created.pk+'"]')).toBeVisible();await sheet.getByRole('button',{name:'Back',exact:true}).click();await expect(sheet).toHaveCount(0);await page.locator('#settingsback').click();await page.getByRole('button',{name:'Quotes',exact:true}).click();await expect(page.locator('.mp-profile-grid-body')).not.toContainText('Dashboard fixture');
});

test('Reel fallback uses disjoint age bands, labels aged rewatches and denies private reels',async({page,browser})=>{
 const {execFileSync}=require('node:child_process'),path=require('node:path'),fs=require('node:fs'),os=require('node:os');const fixture=(...args)=>execFileSync('php',[path.join(__dirname,'fixture.php'),...args]);const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'mv-reel-widen-'));let creator;const keys=[];
 try{
  fixture('reels-enable');fixture('reel-widen-enable');await uiLogin(page);const ctx=page.context();creator=await account(browser,'e2e_outsider');
  const file=path.join(tmp,'clip.mp4');execFileSync('ffmpeg',['-v','error','-f','lavfi','-i','color=c=green:s=64x64:r=10:d=1','-c:v','libx264','-pix_fmt','yuv420p','-movflags','+faststart','-y',file]);const poster=await png(page);
  async function make(days,audience=0){const upload=await (await req(creator,'p_up',{multipart:{media:{name:'clip.mp4',mimeType:'video/mp4',buffer:fs.readFileSync(file)},poster:{name:'poster.png',mimeType:'image/png',buffer:poster}}})).json();const pk=(await (await req(creator,'p_create',{data:post('Widen fixture '+days,{audience,media:[{token:upload.token}]})})).json()).pk;keys.push(pk);fixture('reel-widen-age',pk,String(days));return pk}
  const ten=await make(10),twenty=await make(20),old=await make(45),watched=await make(10),secret=await make(10,3);fixture('reel-widen-watch',watched);
  let anchor;async function stage(name){let cursor,items=[],pages=0;do{const r=await (await req(ctx,'p_reels_recent',{params:{stage:name,...(anchor?{anchor}:{}),...(cursor?{cursor}:{})}})).json();anchor=r.anchor;expect(r.stage).toBe(name);items.push(...r.items);cursor=r.cursor;expect(++pages).toBeLessThan(50)}while(cursor);return items}
  const a=await stage('older14'),b=await stage('older30'),c=await stage('all'),d=await stage('rewatch');
  expect(a.map(x=>x.pk)).toContain(ten);expect(a.map(x=>x.pk)).not.toContain(watched);expect(a.map(x=>x.pk)).not.toContain(secret);expect(b.map(x=>x.pk)).toContain(twenty);expect(c.map(x=>x.pk)).toContain(old);expect(d.find(x=>x.pk===watched)?.reel_rewatch).toBe(true);
  const all=[...a,...b,...c,...d].map(x=>x.pk);expect(new Set(all).size).toBe(all.length);expect(all).not.toContain(secret);
  await req(ctx,'p_reels_recent',{params:{stage:'invalid'},status:400});await req(ctx,'p_reels_recent',{params:{stage:'recent',cursor:'bad'},status:400});
  fixture('reel-widen-disable');await req(ctx,'p_reels_recent',{params:{stage:'recent'},status:503});
 }finally{try{for(const pk of keys)await req(creator,'p_del',{data:{pk}})}finally{fixture('reel-widen-disable');fixture('reels-disable');await creator?.close();fs.rmSync(tmp,{recursive:true,force:true})}}
});


test('Phase 5.3 muxer accepts real AVC/AAC packets and PHP parser verifies faststart',async({},{project})=>{
 test.skip(project.name!=='chromium','Run codec fixture once');
 const {execFileSync}=require('node:child_process'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'mv-local-mux-'));try{
  const input=path.join(tmp,'source.mp4'),out=path.join(tmp,'export.mp4'),root=path.resolve(__dirname,'../..');
  execFileSync('ffmpeg',['-v','error','-f','lavfi','-i','color=c=green:s=540x960:r=24:d=1','-f','lavfi','-i','sine=frequency=440:sample_rate=48000:duration=1','-c:v','libx264','-profile:v','baseline','-bf','0','-pix_fmt','yuv420p','-c:a','aac','-ar','48000','-ac','2','-shortest','-y',input]);
  const probe=JSON.parse(execFileSync('ffprobe',['-v','error','-show_streams','-show_packets','-show_data','-of','json',input],{maxBuffer:8*1024*1024}));
  const parseHex=x=>new Uint8Array(Buffer.from(x.trim().split('\n').map(l=>l.split(': ')[1].split('  ')[0].replace(/\s/g,'')).join(''),'hex'));
  const track=(kind,scale)=>{const stream=probe.streams.find(x=>x.codec_type===kind);return {description:parseHex(stream.extradata),samples:probe.packets.filter(x=>x.stream_index===stream.index).map(x=>({data:parseHex(x.data),timestamp:Math.round(Number(x.pts_time)*1000000),duration:Math.round(Number(x.duration_time)*scale),key:x.flags.includes('K')}))}};
  const src=fs.readFileSync(path.join(root,'posts.js'),'utf8'),start=src.indexOf('function reelLocalPlan('),end=src.indexOf('// REELS BEGIN: timeline editor',start);
  const {reelLocalMux,reelPlainMp4}=new Function(src.slice(start,end)+';return {reelLocalMux,reelPlainMp4}')();
  const result=reelLocalMux(track('video',1000000),track('audio',48000),{duration:1,budget:1000000,width:540,height:960,audioBitrate:96000});
  expect(await reelPlainMp4(result,60)).toBe(true);fs.writeFileSync(out,Buffer.from(await result.arrayBuffer()));
  const streams=JSON.parse(execFileSync('ffprobe',['-v','error','-show_entries','stream=codec_name,codec_type','-of','json',out])).streams;expect(streams.map(x=>x.codec_name).sort()).toEqual(['aac','h264']);
  execFileSync('ffmpeg',['-v','error','-xerror','-i',out,'-map','0:v','-map','0:a','-f','null','-']);
  const meta=JSON.parse(execFileSync('php',['-r','define("MAYURIC_POSTS",true);require $argv[1];echo json_encode(p_reel_meta_read($argv[2]));',path.join(root,'posts.php'),out]));
  expect(meta.moov_first).toBe(1);expect(meta.width).toBe(540);expect(meta.height).toBe(960);expect(meta.duration_ms).toBeGreaterThanOrEqual(1000);expect(meta.duration_ms).toBeLessThan(1100);
 }finally{fs.rmSync(tmp,{recursive:true,force:true})}
});

test('Phase 5.3 browser timeline checks codecs and exports without a server render request',async({page})=>{
 const {execFileSync}=require('node:child_process'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),tmp=fs.mkdtempSync(path.join(os.tmpdir(),'mv-local-export-'));
 try{
  networkFixture('reels-enable');await uiLogin(page);const ctx=page.context(),uid=(await (await req(ctx,'me')).json()).me.id;
  await page.goto('/#/create/reel');const studio=page.locator('section.mp-reel-studio');await expect(studio).toBeVisible();
  
  let remote=0;page.on('request',r=>{if(/[?&]a=p_reel_(?:render|import)(?:&|$)/.test(r.url()))remote++});
  await studio.getByRole('button',{name:'Browser timeline',exact:true}).click();const editor=studio.locator('.mp-reel-editor');
  const supported=await timelineDecision(page,editor);
  if(!supported){await expect(page.getByText(/Browser editing unavailable/)).toBeVisible();await expect(editor).toHaveCount(0);expect(remote).toBe(0);return}
  await expect(editor).toBeVisible();
  const clip=path.join(tmp,'clip.mp4'),music=path.join(tmp,'audio.wav');execFileSync('ffmpeg',['-v','error','-f','lavfi','-i','color=c=red:s=64x64:r=24:d=1','-c:v','libx264','-pix_fmt','yuv420p','-y',clip]);execFileSync('ffmpeg',['-v','error','-f','lavfi','-i','sine=frequency=440:duration=0.5','-y',music]);
  await editor.getByLabel('Timeline clips').setInputFiles({name:'clip.mp4',mimeType:'video/mp4',buffer:fs.readFileSync(clip)});await expect(editor.locator('.mp-reel-clip')).toHaveCount(1);
  await expect(editor.getByLabel('Clip thumbnails').locator('img')).toHaveCount(4,{timeout:30000});
  const speed=editor.getByRole('slider',{name:'Speed',exact:true});await expect(speed).toHaveValue('1');await speed.evaluate(el=>{el.value='1.25';el.dispatchEvent(new Event('input',{bubbles:true}))});await expect(speed).toHaveValue('1.25');await expect(speed).toHaveAttribute('aria-valuetext','1.25×');await expect(editor.getByRole('slider',{name:'Filter intensity',exact:true})).toHaveValue('1');
  await editor.getByLabel('Video filter',{exact:true}).selectOption('2');
  await editor.getByRole('button',{name:'Add text',exact:true}).click();await editor.getByLabel('Overlay content').fill('<b>literal overlay</b>');await editor.getByLabel('Overlay content').press('Tab');await expect(editor.locator('.mp-local-layer b')).toHaveCount(0);
  await editor.getByRole('button',{name:'Add timed caption',exact:true}).click();await expect(editor.getByLabel('Overlay content')).toHaveCount(2);
  await editor.getByLabel('Original sound').evaluate(el=>{el.value='0';el.dispatchEvent(new Event('input',{bubbles:true}))});
  await editor.getByLabel('Timeline music file').setInputFiles({name:'audio.wav',mimeType:'audio/wav',buffer:fs.readFileSync(music)});await expect(editor.getByLabel('Music volume')).toBeEnabled();
  await editor.getByRole('button',{name:'Export on this device'}).click();await expect(editor).toHaveCount(0,{timeout:60000});await expect(studio.locator('.mp-slide-edit')).toHaveCount(1);expect(remote).toBe(0);
  const bytes=await page.evaluate(async account=>{const db=await new Promise((ok,no)=>{const r=indexedDB.open('mayuric-post-drafts',1);r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error)});try{for(let i=0;i<40;i++){const row=await new Promise((ok,no)=>{const r=db.transaction('drafts','readonly').objectStore('drafts').get(String(account));r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error)});const blob=row?.slides?.[0]?.blob;if(blob&&!row.reelEdit?.dirty)return Array.from(new Uint8Array(blob instanceof Blob?await blob.arrayBuffer():blob.bytes));await new Promise(ok=>setTimeout(ok,100))}throw Error('Export draft not persisted')}finally{db.close()}},uid);
  const result=path.join(tmp,'result.mp4');fs.writeFileSync(result,Buffer.from(bytes));execFileSync('ffmpeg',['-v','error','-xerror','-i',result,'-map','0:v','-map','0:a','-f','null','-']);const seconds=Number(execFileSync('ffprobe',['-v','error','-show_entries','format=duration','-of','default=noprint_wrappers=1:nokey=1',result]).toString().trim());expect(seconds).toBeGreaterThanOrEqual(.79);expect(seconds).toBeLessThan(.91);const parsed=Number(execFileSync('php',['-r','define("MAYURIC_POSTS",true);require $argv[1];echo p_mp4_duration($argv[2]);',path.resolve(__dirname,'../../posts.php'),result]).toString().trim());expect(parsed).toBeGreaterThan(0);expect(parsed).toBeLessThan(1);const fileBytes=fs.readFileSync(result),boxes=[];for(let at=0;at<fileBytes.length;){const len=fileBytes.readUInt32BE(at);expect(len).toBeGreaterThanOrEqual(8);expect(at+len).toBeLessThanOrEqual(fileBytes.length);boxes.push(fileBytes.toString('ascii',at+4,at+8));at+=len}expect(boxes).toEqual(['ftyp','moov','mdat']);
  await studio.getByRole('button',{name:'Next →',exact:true}).click();await studio.getByRole('button',{name:'Next →',exact:true}).click();const caption='Phase 5.8 export '+attempt();await studio.getByLabel('Caption',{exact:true}).fill(caption);const committed=page.waitForResponse(r=>new URL(r.url()).searchParams.get('a')==='p_create'&&r.request().method()==='POST');await studio.getByRole('button',{name:'Share',exact:true}).click();const response=await committed;expect(response.status()).toBe(200);const receipt=await response.json();expect(receipt.pk).toMatch(/^[A-Za-z0-9]{11}$/);await expect(page.locator('.mp-profile')).toBeVisible();await expect(page.locator('.mp-profile .mp-publish-card')).toHaveCount(0);expect((await (await req(ctx,'p_reel_get',{params:{pk:receipt.pk}})).json()).caption).toBe(caption);expect((await (await req(ctx,'p_reels_recent')).json()).items.some(x=>x.pk===receipt.pk)).toBe(true);await req(ctx,'p_del',{data:{pk:receipt.pk}});expect(remote).toBe(0);
 }finally{networkFixture('reels-disable');fs.rmSync(tmp,{recursive:true,force:true})}
});

test('Phase 5.6 Reel chunk checkpoint resumes after reload on own profile and publishes once',async({page},testInfo)=>{
 test.skip(testInfo.project.name!=='chromium','Real multi-chunk interruption fixture once');
 const {execFileSync}=require('node:child_process'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),tmp=fs.mkdtempSync(path.join(os.tmpdir(),'mv-reel-resume-'));
 try{networkFixture('reels-enable');await page.route('**/api.php?a=p_config**',async route=>{const response=await route.fetch(),data=await response.json();await route.fulfill({response,json:{...data,reel_editor:false}})});await uiLogin(page);const ctx=page.context(),config=await (await req(ctx,'p_config')).json(),chunk=config.chunk_bytes;
  const file=path.join(tmp,'clip.mp4');execFileSync('ffmpeg',['-v','error','-f','lavfi','-i','testsrc2=s=720x1280:r=24:d=3','-c:v','libx264','-preset','ultrafast','-crf','8','-pix_fmt','yuv420p','-movflags','+faststart','-y',file]);const bytes=fs.readFileSync(file);expect(bytes.length).toBeGreaterThan(chunk);
  await page.goto('/#/create/reel');const studio=page.locator('section.mp-reel-studio');await expect(studio).toBeVisible();await studio.locator('input[type=file]').first().setInputFiles({name:'clip.mp4',mimeType:'video/mp4',buffer:bytes});await expect(studio.locator('.mp-slide-edit')).toHaveCount(1);await studio.getByRole('button',{name:'Next →',exact:true}).click();await studio.getByRole('button',{name:'Next →',exact:true}).click();const caption='Reel resume '+attempt();await studio.getByLabel('Caption',{exact:true}).fill(caption);
  await page.evaluate(()=>{const open=XMLHttpRequest.prototype.open,send=XMLHttpRequest.prototype.send;window.__resumeToken=null;XMLHttpRequest.prototype.open=function(method,url,...rest){this._testAction=new URL(url,location.href).searchParams.get('a');return open.call(this,method,url,...rest)};XMLHttpRequest.prototype.send=function(body){if(this._testAction==='p_chunk_put'&&Number(body.get('offset'))>0){window.__resumeToken=body.get('token');setTimeout(()=>this.dispatchEvent(new Event('error')),0);return}return send.call(this,body)}});
  await studio.getByRole('button',{name:'Share',exact:true}).click();const pending=page.locator('.mp-profile .mp-publish-card');await expect(pending).toBeVisible();await expect(pending.getByRole('button',{name:'Retry',exact:true})).toBeVisible({timeout:30000});const token=await page.evaluate(()=>window.__resumeToken);expect(token).toMatch(/^[a-f0-9]{32}$/);const first=await (await req(ctx,'p_chunk_status',{params:{token}})).json();expect(first.received).toBe(chunk);expect(first.completed).toBe(false);
  await page.reload();await expect(pending).toContainText('Unfinished post');await page.evaluate(()=>{const open=XMLHttpRequest.prototype.open,send=XMLHttpRequest.prototype.send;window.__resumedOffsets=[];XMLHttpRequest.prototype.open=function(method,url,...rest){this._testAction=new URL(url,location.href).searchParams.get('a');return open.call(this,method,url,...rest)};XMLHttpRequest.prototype.send=function(body){if(this._testAction==='p_chunk_put')window.__resumedOffsets.push({token:body.get('token'),offset:Number(body.get('offset'))});return send.call(this,body)};const fetchNative=window.fetch.bind(window);window.__reelCreateKey=null;window.fetch=async(input,opts)=>{const url=new URL(typeof input==='string'?input:input.url,location.href);if(url.searchParams.get('a')==='p_create'&&opts?.method==='POST'){window.__reelCreateKey=JSON.parse(opts.body).client_key;throw new TypeError('E2E simulated interruption before commit')}return fetchNative(input,opts)}});
  await pending.getByRole('button',{name:'Retry',exact:true}).click();await expect.poll(()=>page.evaluate(()=>window.__reelCreateKey)).toMatch(/^[a-f0-9]{32}$/);const key=await page.evaluate(()=>window.__reelCreateKey);const offsets=await page.evaluate(()=>window.__resumedOffsets);expect(offsets.length).toBeGreaterThan(0);expect(offsets[0]).toEqual({token,offset:chunk});expect(offsets.every(x=>x.token===token&&x.offset>=chunk)).toBe(true);
  const cloud=await (await req(ctx,'p_draft_get')).json();expect(cloud.draft.client_key).toBe(key);expect(cloud.draft.data.media[0].token).toBe(token);
  await page.reload();await expect(pending).toBeVisible();await pending.getByRole('button',{name:'Retry',exact:true}).click();await expect(pending).toHaveCount(0,{timeout:30000});const receipt=await (await req(ctx,'p_publish_status',{params:{client_key:key}})).json();expect(receipt.committed).toBe(true);const again=await (await req(ctx,'p_create',{data:post(caption,{client_key:key})})).json();expect(again.pk).toBe(receipt.pk);expect((await (await req(ctx,'p_draft_get')).json()).draft).toBeNull();await req(ctx,'p_del',{data:{pk:receipt.pk}});
 }finally{networkFixture('reels-disable');fs.rmSync(tmp,{recursive:true,force:true})}
});

test('Phase 5.8 native fake-camera recording and capability-gated trim, export and publication',async({page},testInfo)=>{
 test.skip(testInfo.project.name!=='chromium','Native fake-device flags are enabled for desktop Chromium');
 try{networkFixture('reels-enable');await page.route('**/api.php?a=p_config**',async route=>{const response=await route.fetch(),data=await response.json();await route.fulfill({response,json:{...data,reel_editor:false,reel_captions:false,reel_asr:false,reel_variants:false}})});await uiLogin(page);const ctx=page.context();await page.goto('/#/create/reel');const studio=page.locator('section.mp-reel-studio');await expect(studio).toBeVisible();await page.bringToFront();let remote=0;page.on('request',r=>{if(/[?&]a=p_reel_(?:render|import)(?:&|$)/.test(r.url()))remote++});
  await studio.getByRole('button',{name:'Record from camera',exact:true}).click();const camera=studio.locator('.mp-studio-capture');await expect(camera.getByText(/Camera ready/)).toBeVisible();await camera.getByLabel('Countdown').selectOption('0');await camera.getByRole('button',{name:'Start recording'}).click();await expect.poll(async()=>parseFloat(await camera.getByRole('timer').textContent())).toBeGreaterThanOrEqual(2);await camera.getByRole('button',{name:'Finish segment'}).click();await expect(camera.getByText('Captured clips: 1 / 5',{exact:true})).toBeVisible();await camera.getByRole('button',{name:'Done capturing'}).click();
  await studio.getByRole('button',{name:'Browser timeline',exact:true}).click();const editor=studio.locator('.mp-reel-editor');
  const supported=await timelineDecision(page,editor);
  if(!supported){await expect(page.getByText(/Browser editing unavailable/)).toBeVisible();await expect(editor).toHaveCount(0);await expect(studio.getByText('Captured clips: 1 / 5',{exact:false})).toBeVisible();expect(remote).toBe(0);testInfo.annotations.push({type:'codec-fallback',description:'Native recording passed; this Chromium build lacks required AVC/AAC WebCodecs. Full export-publish is separately exercised in capable browser projects.'});return}
  await expect(editor.locator('.mp-reel-clip')).toHaveCount(1);await editor.getByLabel('End (seconds)',{exact:true}).fill('1');await editor.getByLabel('End (seconds)',{exact:true}).press('Tab');await expect(editor.getByLabel('End (seconds)',{exact:true})).toHaveValue('1');await editor.getByRole('button',{name:'Add text',exact:true}).click();await editor.getByLabel('Overlay content').fill('Camera recording test');await editor.getByLabel('Overlay content').press('Tab');await editor.getByRole('button',{name:'Export on this device'}).click();await expect(editor).toHaveCount(0,{timeout:60000});
  await studio.getByRole('button',{name:'Next →',exact:true}).click();await studio.getByRole('button',{name:'Next →',exact:true}).click();const caption='Phase 5.8 export '+attempt();await studio.getByLabel('Caption',{exact:true}).fill(caption);const committed=page.waitForResponse(r=>new URL(r.url()).searchParams.get('a')==='p_create'&&r.request().method()==='POST');await studio.getByRole('button',{name:'Share',exact:true}).click();const response=await committed;expect(response.status()).toBe(200);const receipt=await response.json();expect(receipt.pk).toMatch(/^[A-Za-z0-9]{11}$/);await expect(page.locator('.mp-profile')).toBeVisible();await expect(page.locator('.mp-profile .mp-publish-card')).toHaveCount(0);expect((await (await req(ctx,'p_reel_get',{params:{pk:receipt.pk}})).json()).caption).toBe(caption);expect((await (await req(ctx,'p_reels_recent')).json()).items.some(x=>x.pk===receipt.pk)).toBe(true);await req(ctx,'p_del',{data:{pk:receipt.pk}});expect(remote).toBe(0);
 }finally{networkFixture('reels-disable')}
});

test('Phase 6.1 original audio identity and owner reuse preferences follow current Reel visibility',async({page,browser})=>{
 const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),{execFileSync}=require('node:child_process'),tmp=fs.mkdtempSync(path.join(os.tmpdir(),'mv-audio-'));let other;
 try{networkFixture('reels-enable');await uiLogin(page);const ctx=page.context();other=await account(browser,'e2e_follower');const config=await (await req(ctx,'p_config')).json();expect(config.reel_audio).toBe(true);
  const file=path.join(tmp,'clip.mp4');execFileSync('ffmpeg',['-v','error','-f','lavfi','-i','color=c=blue:s=64x64:r=10:d=2','-f','lavfi','-i','sine=frequency=440:duration=2','-c:v','libx264','-pix_fmt','yuv420p','-c:a','aac','-shortest','-movflags','+faststart','-y',file]);const poster=await png(page),token=(await (await req(ctx,'p_up',{multipart:{media:{name:'clip.mp4',mimeType:'video/mp4',buffer:fs.readFileSync(file)},poster:{name:'poster.png',mimeType:'image/png',buffer:poster}}})).json()).token;
  const body=post('Audio fixture '+attempt(),{media:[{token,alt:'fixture'}]}),created=await (await req(ctx,'p_create',{data:body})).json(),pk=created.pk;const getAudio=async context=>(await (await req(context,'p_reel_get',{params:{pk}})).json()).reel_audio;
  const a=await getAudio(other);expect(a).toMatchObject({id:'original:'+pk,kind:'original',creator:'e2e_owner',title:'Original audio - @e2e_owner',uses_count:1,can_reuse:true});expect(a.duration_ms).toBeGreaterThan(0);expect(a.allow_audio_reuse).toBeUndefined();expect((await getAudio(ctx)).allow_audio_reuse).toBe(true);
  expect((await (await req(ctx,'p_create',{data:body})).json()).pk).toBe(pk);expect((await getAudio(other)).uses_count).toBe(1);
  await req(other,'p_edit',{data:{pk,allow_audio_reuse:false},status:404});await req(ctx,'p_edit',{data:{pk,allow_audio_reuse:'false'},status:400});await req(ctx,'p_edit',{data:{pk,allow_audio_reuse:false}});expect((await getAudio(other)).can_reuse).toBe(false);await req(ctx,'p_edit',{data:{pk,allow_audio_reuse:true,audience:3}});await req(other,'p_reel_get',{params:{pk},status:404});const own=(await (await req(ctx,'p_get',{params:{pk}})).json()).reel_audio;expect(own.can_reuse).toBe(false);expect(own.uses_count).toBe(0);
  await req(ctx,'p_edit',{data:{pk,audience:0}});expect((await getAudio(other)).can_reuse).toBe(true);await req(ctx,'p_del',{data:{pk}});await req(other,'p_reel_get',{params:{pk},status:404});await req(ctx,'p_purge',{data:{pk}});
 }finally{if(other)await other.close();networkFixture('reels-disable');fs.rmSync(tmp,{recursive:true,force:true})}
});

test('Phase 6.2 original audio page, save, reuse attribution and revocation',async({page,browser})=>{
 const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),{execFileSync}=require('node:child_process'),tmp=fs.mkdtempSync(path.join(os.tmpdir(),'mv-audio-page-'));let other;
 try{networkFixture('reels-enable');await uiLogin(page);const ctx=page.context();other=await account(browser,'e2e_follower');const ownerId=(await (await req(ctx,'me')).json()).me.id,otherId=(await (await req(other,'me')).json()).me.id;
  const file=path.join(tmp,'clip.mp4');execFileSync('ffmpeg',['-v','error','-f','lavfi','-i','color=c=blue:s=64x64:r=10:d=2','-f','lavfi','-i','sine=frequency=440:duration=2','-c:v','libx264','-pix_fmt','yuv420p','-c:a','aac','-shortest','-movflags','+faststart','-y',file]);const bytes=fs.readFileSync(file),poster=await png(page);const upload=async c=>(await (await req(c,'p_up',{multipart:{media:{name:'clip.mp4',mimeType:'video/mp4',buffer:bytes},poster:{name:'poster.png',mimeType:'image/png',buffer:poster}}})).json()).token;
  const original=await (await req(ctx,'p_create',{data:post('Audio page source '+attempt(),{media:[{token:await upload(ctx),alt:'source'}]})})).json(),pk=original.pk,id='original:'+pk;
  const meta=async c=>(await (await req(c,'p_audio_get',{params:{id}})).json());expect((await meta(other)).audio).toMatchObject({id,creator:'e2e_owner',uses_count:1,saved:false,can_reuse:true});
  await page.goto('/#/reels/'+pk);const chip=page.getByRole('button',{name:'Reel audio: Original audio - @e2e_owner',exact:true});await expect(chip).toBeVisible();await chip.click();const audio=page.locator('.mp-audio-page');await expect(audio.getByRole('heading',{name:'Original audio - @e2e_owner'})).toBeVisible();await auditReelSurface(page,'.mp-audio-page','Audio page');await audio.getByRole('button',{name:'Save audio',exact:true}).click();await expect(audio.getByRole('button',{name:'Unsave audio',exact:true})).toBeVisible();expect((await meta(ctx)).audio.saved).toBe(true);expect((await meta(other)).audio.saved).toBe(false);await audio.getByRole('button',{name:'‹ Back',exact:true}).click();await expect(chip).toBeVisible();expect(new URL(page.url()).hash).toBe('#/reels/'+pk);
  const source=await req(other,'p_audio_source',{params:{id,account:otherId}});expect(source.headers()['cache-control']).toContain('no-store');expect(await source.body()).toEqual(bytes);await req(other,'p_audio_source',{params:{id,account:ownerId},status:404});
  const derived=await (await req(other,'p_create',{data:post('Audio reuse fixture '+attempt(),{media:[{token:await upload(other),alt:'reuse'}],audio_source:pk,audio_start_ms:100})})).json();expect(derived.pk).toMatch(/^[A-Za-z0-9]{11}$/);const list=await meta(ctx);expect(list.audio.uses_count).toBe(2);expect(list.items.map(x=>x.pk)).toEqual(expect.arrayContaining([pk,derived.pk]));const derivedCard=await (await req(ctx,'p_reel_get',{params:{pk:derived.pk}})).json();expect(derivedCard.reel_audio.id).toBe(id);
  await req(ctx,'p_edit',{data:{pk,allow_audio_reuse:false}});expect((await meta(other)).audio.can_reuse).toBe(false);await req(other,'p_audio_source',{params:{id,account:otherId},status:404});await req(other,'p_create',{data:post('Rejected audio '+attempt(),{media:[{token:await upload(other)}],audio_source:pk,audio_start_ms:0}),status:404});
  await req(ctx,'p_edit',{data:{pk,audience:3}});await req(other,'p_audio_get',{params:{id},status:404});expect((await (await req(ctx,'p_audio_saved')).json()).items.some(x=>x.id===id)).toBe(false);expect((await (await req(other,'p_reel_get',{params:{pk:derived.pk}})).json()).reel_audio).toMatchObject({id:null,kind:'unavailable',can_reuse:false});
  await req(ctx,'p_del',{data:{pk}});await req(ctx,'p_purge',{data:{pk}});await req(other,'p_del',{data:{pk:derived.pk}});await req(other,'p_purge',{data:{pk:derived.pk}});
 }finally{if(other)await other.close();networkFixture('reels-disable');fs.rmSync(tmp,{recursive:true,force:true})}
});

test('Phase 6.3 empty rights-cleared catalogue and validator deny invalid metadata',async({page})=>{
 const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),{execFileSync}=require('node:child_process');
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'mv-music-validation-'));
 try{
  // Isolated generated PCM silence; no song or approved entry is added to the runtime catalogue.
  const wav=Buffer.alloc(44+16000*2);wav.write('RIFF',0);wav.writeUInt32LE(wav.length-8,4);wav.write('WAVEfmt ',8);wav.writeUInt32LE(16,16);wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22);wav.writeUInt32LE(16000,24);wav.writeUInt32LE(32000,28);wav.writeUInt16LE(2,32);wav.writeUInt16LE(16,34);wav.write('data',36);wav.writeUInt32LE(wav.length-44,40);fs.writeFileSync(path.join(tmp,'fixture.wav'),wav);
  fs.writeFileSync(path.join(tmp,'fake.wav'),'not audio');fs.writeFileSync(path.join(tmp,'wrong.mp3'),wav);fs.writeFileSync(path.join(tmp,'unsafe.php.wav'),wav);
  const code='define("MAYURIC_POSTS",true);require $argv[1];$dir=$argv[2];$r=["id"=>"l:fixture.wav","title"=>"Fixture","artist"=>"Test","license"=>"TEST ONLY","source_url"=>"https://example.invalid/fixture","attribution"=>"Test only","approved"=>true];$errors=[];if(count(p_music_validate($dir,[$r],$errors))!==1||$errors)exit(1);foreach(["license","source_url","attribution","approved"] as $f){$bad=$r;unset($bad[$f]);if(p_music_validate($dir,[$bad],$errors)||!$errors)exit(2);}foreach(["javascript:alert(1)","http://example.invalid","https://user:pw@example.invalid"] as $url){$bad=$r;$bad["source_url"]=$url;if(p_music_validate($dir,[$bad],$errors)||!$errors)exit(3);}if(p_music_validate($dir,[$r,$r],$errors)||!$errors)exit(4);$bad=$r;$bad["id"]="l:../fixture.wav";if(p_music_validate($dir,[$bad],$errors)||!$errors)exit(5);if(p_music_validate($dir,[],$errors)||$errors)exit(6);foreach(["fake.wav","wrong.mp3","unsafe.php.wav"] as $file){$bad=$r;$bad["id"]="l:".$file;if(p_music_validate($dir,[$bad],$errors)||!$errors)exit(7);}';
  execFileSync('php',['-r',code,path.resolve(__dirname,'../../posts.php'),tmp]);
  execFileSync('php',[path.resolve(__dirname,'../../tools/music-validate.php')]);
  networkFixture('reels-enable');await uiLogin(page);const ctx=page.context();
  for(const mode of ['all','saved','trending'])expect(await (await req(ctx,'p_audio_catalogue',{params:{mode,q:'no such track'}})).json()).toEqual({items:[]});
  await req(ctx,'p_audio_catalogue',{params:{mode:'invalid'},status:400});
  await req(ctx,'p_audio_get',{params:{id:'catalogue:l:unapproved.mp3'},status:404});
  await req(ctx,'p_audio_save',{data:{id:'catalogue:l:unapproved.mp3',on:true},status:404});
  await page.goto('/#/audio/catalogue');await expect(page.getByRole('heading',{name:'Audio',exact:true})).toBeVisible();await expect(page.getByText('No approved tracks available')).toBeVisible();await page.getByRole('searchbox',{name:'Search track titles'}).fill('unapproved');await page.getByLabel('Catalogue filter').selectOption('saved');await expect(page.getByText('No approved tracks available')).toBeVisible();
 }finally{networkFixture('reels-disable');fs.rmSync(tmp,{recursive:true,force:true})}
});

test('Phase 6.3 approved disposable catalogue track: discovery, privacy, save and studio',async({page,browser},testInfo)=>{
 test.setTimeout(180000);
 const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),{execFileSync}=require('node:child_process');
 const root=path.resolve(__dirname,'../..');
 if(process.env.CI!=='true'||process.env.MV_E2E_CONFIRM!=='DISPOSABLE_CI'||!process.env.RUNNER_TEMP)throw Error('Disposable CI only');
 const webRoot=path.join(process.env.RUNNER_TEMP,'mayuric-web'),musicRoot=path.join(webRoot,'music');
 if(!fs.existsSync(path.join(webRoot,'config.php'))||!fs.statSync(musicRoot).isDirectory()||fs.lstatSync(musicRoot).isSymbolicLink())throw Error('Missing isolated HTTP catalogue');
 const manifest=path.join(musicRoot,'tracks.json'),backup=fs.readFileSync(manifest);
 // Never overwrite a real operator catalogue. This is disposable CI only.
 expect(JSON.parse(backup.toString())).toEqual([]);
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'mv-music-approved-')),name='ci-silence-'+attempt()+'.wav',track='l:'+name,id='catalogue:'+track,file=path.join(musicRoot,name);let other,pk,mixedPk,changed=false,createdFile=false;
 try{
  // A generated one-second silent PCM WAV, no recording or composition from anyone else.
  const wav=Buffer.alloc(44+16000*2);wav.write('RIFF',0);wav.writeUInt32LE(wav.length-8,4);wav.write('WAVEfmt ',8);wav.writeUInt32LE(16,16);wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22);wav.writeUInt32LE(16000,24);wav.writeUInt32LE(32000,28);wav.writeUInt16LE(2,32);wav.writeUInt16LE(16,34);wav.write('data',36);wav.writeUInt32LE(wav.length-44,40);fs.writeFileSync(file,wav,{flag:'wx'});createdFile=true;
  fs.writeFileSync(manifest,JSON.stringify([{id:track,title:'CI Silent Fixture',artist:'Mayuric CI',license:'Generated silence, disposable test only',source_url:'https://example.invalid/ci-silence',attribution:'Generated CI silence — test only',approved:true}]));changed=true;
  execFileSync('php',['-r','define("MAYURIC_POSTS",true);require $argv[1];if(count(p_music_library())!==1)exit(1);',path.join(webRoot,'posts.php')]);
  networkFixture('reels-enable');await uiLogin(page);const ctx=page.context();other=await account(browser,'e2e_follower');
  const catalog=async(c,mode='trending',q='')=>(await (await req(c,'p_audio_catalogue',{params:{mode,q}})).json()).items;
  expect(await catalog(ctx,'all','silent')).toEqual([expect.objectContaining({audio_id:id,title:'CI Silent Fixture',saved:false,recent_uses:0})]);expect(await catalog(ctx,'all','no such title')).toEqual([]);
  await req(ctx,'p_audio_save',{data:{id,on:true}});expect(await catalog(ctx,'saved')).toEqual([expect.objectContaining({audio_id:id,saved:true})]);expect(await catalog(other,'saved')).toEqual([]);
  const video=path.join(tmp,'clip.mp4');execFileSync('ffmpeg',['-v','error','-f','lavfi','-i','color=c=green:s=64x64:r=10:d=1','-c:v','libx264','-pix_fmt','yuv420p','-movflags','+faststart','-y',video]);
  const upload=await (await req(ctx,'p_up',{multipart:{media:{name:'clip.mp4',mimeType:'video/mp4',buffer:fs.readFileSync(video)},poster:{name:'poster.png',mimeType:'image/png',buffer:await png(page)}}})).json();
  const created=await (await req(ctx,'p_create',{data:post('Catalogue fixture '+attempt(),{media:[{token:upload.token}],music:track,music_start:0})})).json();pk=created.pk;
  expect(await catalog(other)).toEqual([expect.objectContaining({audio_id:id,recent_uses:1})]);
  const info=await (await req(other,'p_audio_get',{params:{id}})).json();expect(info.audio).toMatchObject({kind:'catalogue',can_reuse:true,uses_count:1,attribution:'Generated CI silence — test only'});expect(info.items.map(x=>x.pk)).toContain(pk);
  await req(ctx,'p_edit',{data:{pk,audience:3}});expect(await catalog(other)).toEqual([expect.objectContaining({audio_id:id,recent_uses:0})]);expect((await (await req(other,'p_audio_get',{params:{id}})).json()).items).toEqual([]);
  await page.goto('/#/audio/catalogue');await page.getByRole('link',{name:'CI Silent Fixture · Mayuric CI'}).click();await expect(page.getByText('Generated CI silence — test only')).toBeVisible();await page.getByRole('button',{name:'Use this audio',exact:true}).click();await expect(page.locator('section.mp-reel-studio')).toBeVisible();await expect(page.getByLabel('Post music')).toHaveValue(track);
  // Phase 6.6: real browser export/publish when both WebCodecs encoders are available.
  const studio=page.locator('section.mp-reel-studio');
  
  await studio.getByRole('button',{name:'Browser timeline',exact:true}).click();const editor=studio.locator('.mp-reel-editor');
  const supported=await timelineDecision(page,editor);
  if(supported){
   await expect(editor).toBeVisible();await editor.getByLabel('Timeline clips').setInputFiles({name:'clip.mp4',mimeType:'video/mp4',buffer:fs.readFileSync(video)});await expect(editor.locator('.mp-reel-clip')).toHaveCount(1);
   await editor.getByLabel('Original sound').evaluate(el=>{el.value='0';el.dispatchEvent(new Event('input',{bubbles:true}))});
   await editor.getByLabel('Audio fade in/out (seconds)').evaluate(el=>{el.value='.2';el.dispatchEvent(new Event('input',{bubbles:true}))});
   await editor.getByRole('button',{name:'Export on this device'}).click();await expect(editor).toHaveCount(0,{timeout:60000});
   const owner=(await (await req(ctx,'me')).json()).me.id;
   const bytes=await page.evaluate(async account=>{const db=await new Promise((ok,no)=>{const r=indexedDB.open('mayuric-post-drafts',1);r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error)});try{for(let i=0;i<40;i++){const row=await new Promise((ok,no)=>{const r=db.transaction('drafts','readonly').objectStore('drafts').get(String(account));r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error)});const blob=row?.slides?.[0]?.blob;if(blob&&!row.reelEdit?.dirty&&row.slides[0].catalogueMix)return Array.from(new Uint8Array(blob instanceof Blob?await blob.arrayBuffer():blob.bytes));await new Promise(ok=>setTimeout(ok,100))}throw Error('Mixed draft not persisted')}finally{db.close()}},owner);
   const result=path.join(tmp,'mixed.mp4');fs.writeFileSync(result,Buffer.from(bytes));execFileSync('ffmpeg',['-v','error','-xerror','-i',result,'-map','0:v','-map','0:a','-f','null','-']);const seconds=Number(execFileSync('ffprobe',['-v','error','-show_entries','format=duration','-of','default=noprint_wrappers=1:nokey=1',result]).toString().trim());expect(seconds).toBeGreaterThanOrEqual(.99);expect(seconds).toBeLessThan(1.12);
   await studio.getByRole('button',{name:'Next →',exact:true}).click();await studio.getByRole('button',{name:'Next →',exact:true}).click();await studio.getByLabel('Caption',{exact:true}).fill('Catalogue mixed '+attempt());const committed=page.waitForResponse(r=>new URL(r.url()).searchParams.get('a')==='p_create'&&r.request().method()==='POST');await studio.getByRole('button',{name:'Share',exact:true}).click();const response=await committed;expect(response.status()).toBe(200);mixedPk=(await response.json()).pk;expect(mixedPk).toMatch(/^[A-Za-z0-9]{11}$/);const card=await (await req(other,'p_reel_get',{params:{pk:mixedPk}})).json();expect(card.reel_audio.id).toBe(id);expect((await (await req(other,'p_audio_get',{params:{id}})).json()).items.map(x=>x.pk)).toContain(mixedPk);
  }else{await expect(page.getByText(/Browser editing unavailable/)).toBeVisible();testInfo.annotations.push({type:'codec-fallback',description:'Catalogue discovery and selection passed; browser lacks AVC/AAC export capability.'})}
  await req(ctx,'p_audio_save',{data:{id,on:false}});expect(await catalog(ctx,'saved')).toEqual([]);
  // Revocation must also remove direct catalogue metadata and prevent new saves.
  fs.writeFileSync(manifest,backup);changed=false;await req(ctx,'p_audio_get',{params:{id},status:404});await req(ctx,'p_audio_save',{data:{id,on:true},status:404});
 }finally{
  if(changed)fs.writeFileSync(manifest,backup);if(createdFile)fs.rmSync(file,{force:true});
  try{for(const key of [pk,mixedPk])if(key){await req(page.context(),'p_del',{data:{pk:key}});await req(page.context(),'p_purge',{data:{pk:key}})}}finally{if(other)await other.close();networkFixture('reels-disable');fs.rmSync(tmp,{recursive:true,force:true})}
 }
});


test('Phase 6.4 offline gain graph preserves exact sample duration and fades',async({page})=>{
 const fs=require('node:fs'),path=require('node:path');const source=fs.readFileSync(path.resolve(__dirname,'../../posts.js'),'utf8');const start=source.indexOf('function reelAudioFade('),end=source.indexOf('async function reelCatalogueBlob(',start);expect(start).toBeGreaterThan(0);expect(end).toBeGreaterThan(start);
 await page.goto('about:blank');const result=await page.evaluate(async code=>{const C=window.OfflineAudioContext||window.webkitOfflineAudioContext;if(!C)return null;const render=new Function(code+';return reelAudioRender')();const ctx=new C(2,1,48000),buffer=ctx.createBuffer(1,96000,48000),samples=buffer.getChannelData(0);samples.fill(.25,0,48000);samples.fill(.5,48000);const out=await render(C,buffer,1,1,1,.8,.25,48000);const a=out.getChannelData(0),b=out.getChannelData(1);return {frames:out.length,duration:out.duration,early:a[2400],middle:a[24000],late:a[45600],right:b[24000]};},source.slice(start,end));
 expect(result).not.toBeNull();expect(result.frames).toBe(48000);expect(result.duration).toBe(1);expect(result.early).toBeCloseTo(.08,2);expect(result.middle).toBeCloseTo(.4,2);expect(result.late).toBeCloseTo(.08,2);expect(result.right).toBeCloseTo(.4,2);
});


test('Phase 7.1 profile Reel grid opens creator pager',async({page})=>{
 const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),{execFileSync}=require('node:child_process'),tmp=fs.mkdtempSync(path.join(os.tmpdir(),'mv-profile-reel-'));let pk;
 try{networkFixture('reels-enable');await uiLogin(page);const ctx=page.context(),file=path.join(tmp,'clip.mp4');execFileSync('ffmpeg',['-v','error','-f','lavfi','-i','color=c=blue:s=64x64:r=10:d=1','-c:v','libx264','-pix_fmt','yuv420p','-movflags','+faststart','-y',file]);const upload=await (await req(ctx,'p_up',{multipart:{media:{name:'clip.mp4',mimeType:'video/mp4',buffer:fs.readFileSync(file)},poster:{name:'poster.png',mimeType:'image/png',buffer:await png(page)}}})).json();pk=(await (await req(ctx,'p_create',{data:post('Profile Reel '+attempt(),{media:[{token:upload.token}]})})).json()).pk;await page.goto('/#/me');const profile=page.locator('.mp-profile');await profile.getByRole('button',{name:'Reels',exact:true}).click();const tile=profile.locator('.mp-profile-reel-tile[href="#/reels/'+pk+'/profile"]');await expect(tile).toBeVisible();await expect(tile).toHaveAttribute('aria-label',/Play Reel.*views/);await tile.click();await expect(page.locator('.mp-reel[data-pk="'+pk+'"]')).toBeVisible();expect(new URL(page.url()).hash).toBe('#/reels/'+pk+'/profile');await expect(page.getByRole('button',{name:'‹ Profile'})).toBeVisible();await req(ctx,'p_edit',{data:{pk,audience:3}});const grid=await (await req(ctx,'p_user',{params:{u:'e2e_owner',kind:'reels'}})).json();expect(grid.items.map(x=>x.pk)).not.toContain(pk);await req(ctx,'p_reel_profile',{params:{pk},status:404});}finally{try{if(pk){await req(page.context(),'p_del',{data:{pk}});await req(page.context(),'p_purge',{data:{pk}})}}finally{networkFixture('reels-disable');fs.rmSync(tmp,{recursive:true,force:true})}}
});


test('Phase 7.2 search Reels, Audio, Hashtags and Accounts with public visibility',async({page,browser})=>{
 const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),{execFileSync}=require('node:child_process'),tmp=fs.mkdtempSync(path.join(os.tmpdir(),'mv-reel-search-'));let pk,other;
 try{networkFixture('reels-enable');await uiLogin(page);const ctx=page.context();other=await account(browser,'e2e_follower');const file=path.join(tmp,'clip.mp4'),term='reelsearch'+attempt().slice(0,10);execFileSync('ffmpeg',['-v','error','-f','lavfi','-i','color=c=blue:s=64x64:r=10:d=1','-c:v','libx264','-pix_fmt','yuv420p','-movflags','+faststart','-y',file]);const upload=await (await req(other,'p_up',{multipart:{media:{name:'clip.mp4',mimeType:'video/mp4',buffer:fs.readFileSync(file)},poster:{name:'poster.png',mimeType:'image/png',buffer:await png(page)}}})).json();pk=(await (await req(other,'p_create',{data:post(term+' #'+term,{media:[{token:upload.token}]})})).json()).pk;
 await page.goto('/#/search');const input=page.locator('#si');await input.fill(term);await page.getByRole('button',{name:'Reels',exact:true}).click();await expect(page.locator('.mp-search-grid a[href="#/reels/'+pk+'"]')).toBeVisible();await page.getByRole('button',{name:'Hashtags',exact:true}).click();await page.locator('.mp-search-tags').getByRole('link',{name:'#'+term,exact:true}).click();await expect(page.locator('.mp-page a[href="#/reels/'+pk+'"]')).toBeVisible();
 await page.goto('/#/search');await input.fill('e2e_follower');await page.getByRole('button',{name:'Audio',exact:true}).click();await expect(page.locator('.mp-search-grid a[href="#/audio/'+encodeURIComponent('original:'+pk)+'"]')).toBeVisible();await page.getByRole('button',{name:'Accounts',exact:true}).click();await expect(page.locator('.mp-search-grid a[href="#/u/e2e_follower"]')).toBeVisible();
 await req(other,'p_edit',{data:{pk,audience:3}});const result=await (await req(ctx,'p_reel_search',{params:{mode:'tag',q:term}})).json();expect(result.items).toEqual([]);const privateReels=await (await req(ctx,'p_reel_search',{params:{mode:'reels',q:term}})).json();expect(privateReels.items).toEqual([]);const privateTags=await (await req(ctx,'p_reel_search',{params:{mode:'hashtags',q:term}})).json();expect(privateTags.items).toEqual([]);const privateTrending=await (await req(ctx,'p_search_trending',{params:{kind:'reels'}})).json();expect(privateTrending.items.map(x=>x.tag)).not.toContain(term);const literal=await (await req(ctx,'p_reel_search',{params:{mode:'accounts',q:'%_'}})).json();expect(literal.items).toEqual([]);const audio=await (await req(ctx,'p_reel_search',{params:{mode:'audio',q:'e2e_follower'}})).json();expect(audio.items.map(x=>x.id)).not.toContain('original:'+pk);
 }finally{try{if(pk&&other){await req(other,'p_del',{data:{pk}});await req(other,'p_purge',{data:{pk}})}}finally{if(other)await other.close();networkFixture('reels-disable');fs.rmSync(tmp,{recursive:true,force:true})}}
});


test('Phase 7.3 Explore mosaic opens the same ranked context',async({page,browser})=>{
 const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),{execFileSync}=require('node:child_process'),tmp=fs.mkdtempSync(path.join(os.tmpdir(),'mv-explore-'));let actor,keys=[];
 try{networkFixture('reels-enable');await uiLogin(page);const ctx=page.context();actor=await account(browser,'e2e_outsider');const file=path.join(tmp,'clip.mp4');execFileSync('ffmpeg',['-v','error','-f','lavfi','-i','color=c=blue:s=64x64:r=10:d=1','-c:v','libx264','-pix_fmt','yuv420p','-movflags','+faststart','-y',file]);for(let i=0;i<4;i++){const up=await (await req(actor,'p_up',{multipart:{media:{name:'clip.mp4',mimeType:'video/mp4',buffer:fs.readFileSync(file)},poster:{name:'poster.png',mimeType:'image/png',buffer:await png(page)}}})).json();keys.push((await (await req(actor,'p_create',{data:post('Explore '+attempt(),{media:[{token:up.token}]})})).json()).pk)}
 // Pin limit and order are checked on the creator's actual Reel grid.
 for(const pk of keys.slice(0,3))await req(actor,'p_pin',{data:{pk,on:true}});
 await req(actor,'p_pin',{data:{pk:keys[3],on:true},status:409});
 const pinned=(await (await req(ctx,'p_user',{params:{u:'e2e_outsider',kind:'reels'}})).json()).items;
 expect(new Set(pinned.slice(0,3).map(x=>x.pk))).toEqual(new Set(keys.slice(0,3)));
 await req(actor,'p_pin',{data:{pk:keys[0],on:false}});await req(actor,'p_pin',{data:{pk:keys[3],on:true}});
 for(const pk of keys.slice(1))await req(actor,'p_pin',{data:{pk,on:false}});
 await page.goto('/#/explore');const grid=page.locator('.mp-explore-mosaic');await expect(grid).toBeVisible();await expect.poll(()=>grid.locator('a[href*="/explore/"]').count()).toBeGreaterThanOrEqual(3);
 const tile=grid.locator('a').first();await expect(tile.locator('img')).toHaveAttribute('loading','lazy');expect(await tile.evaluate(el=>{const css=getComputedStyle(el);return [css.gridColumnStart,css.gridColumnEnd].includes('span 2')&&[css.gridRowStart,css.gridRowEnd].includes('span 2')})).toBe(true);const href=await tile.getAttribute('href'),pk=href.split('/')[2],token=href.split('/')[4];const ordered=await grid.locator('a[href*="/explore/"]').evaluateAll(els=>els.map(el=>el.getAttribute('href').split('/')[2]));const continuation=await (await req(ctx,'p_reel_explore',{params:{cursor:token+':0',after:pk}})).json();expect(continuation.items[0].pk).toBe(ordered[1]);await tile.click();await expect(page.locator('.mp-reel[data-pk="'+pk+'"]')).toBeVisible();expect(new URL(page.url()).hash).toBe(href);await expect(page.getByRole('button',{name:'‹ Explore'})).toBeVisible();await expect(page.locator('.mp-reel[data-pk="'+ordered[1]+'"]')).toBeAttached();await expect.poll(()=>page.locator('.mp-reel-video').count()).toBeLessThanOrEqual(4);
 await req(actor,'p_reel_explore',{params:{cursor:token+':0'},status:404});
 const revoked=keys.find(k=>k!==pk&&ordered.includes(k));if(revoked){await req(actor,'p_edit',{data:{pk:revoked,audience:3}});const refreshed=await (await req(ctx,'p_reel_explore',{params:{cursor:token+':0'}})).json();expect(refreshed.items.map(x=>x.pk)).not.toContain(revoked);await req(ctx,'p_reel_get',{params:{pk:revoked,explore:token},status:404});}

 }finally{try{for(const pk of keys)if(actor){await req(actor,'p_del',{data:{pk}});await req(actor,'p_purge',{data:{pk}})}}finally{if(actor)await actor.close();networkFixture('reels-disable');fs.rmSync(tmp,{recursive:true,force:true})}}
});

test('Phase 7.4 creator caption and cover edit preserves video and owner lifecycle',async({page,browser})=>{
 const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),{execFileSync}=require('node:child_process');
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'mv-reel-edit-'));let pk,other;
 try{
  networkFixture('reels-enable');await uiLogin(page);const ctx=page.context();other=await account(browser,'e2e_outsider');
  const file=path.join(tmp,'clip.mp4');execFileSync('ffmpeg',['-v','error','-f','lavfi','-i','color=c=blue:s=64x64:r=10:d=1','-c:v','libx264','-pix_fmt','yuv420p','-movflags','+faststart','-y',file]);
  const poster=await png(page),video=fs.readFileSync(file);
  const up=(await (await req(ctx,'p_up',{multipart:{media:{name:'clip.mp4',mimeType:'video/mp4',buffer:video},poster:{name:'poster.png',mimeType:'image/png',buffer:poster}}})).json()).token;
  pk=(await (await req(ctx,'p_create',{data:post('Creator edit '+attempt(),{media:[{token:up}],allow_audio_reuse:false})})).json()).pk;
  const media=async(who,v='thumb')=>(await req(who,'p_media',{params:{pk,pos:0,v}})).body();
  const before=await media(other),original=await media(other,'feed');
  const cover=Buffer.from(await page.evaluate(()=>{const c=document.createElement('canvas');c.width=64;c.height=96;const x=c.getContext('2d');x.fillStyle='#ef1532';x.fillRect(0,0,64,96);return c.toDataURL('image/png').split(',')[1]}),'base64');
  const stage=async(who)=>(await (await req(who,'p_up',{multipart:{media:{name:'cover.png',mimeType:'image/png',buffer:cover}}})).json()).token;
  const foreign=await stage(other);
  await req(other,'p_edit',{data:{pk,caption:'unauthorized',cover_token:foreign},status:404});
  await req(ctx,'p_edit',{data:{pk,caption:'must roll back',cover_token:foreign},status:409});
  expect((await (await req(ctx,'p_get',{params:{pk}})).json()).caption).not.toBe('must roll back');
  for(const [action,data] of [['p_pin',{on:true}],['p_archive',{on:true}],['p_del',{}],['p_restore',{}]])await req(other,action,{data:{pk,...data},status:404});
  await page.goto('/#/reels/'+pk);const reel=page.locator('.mp-reel[data-pk="'+pk+'"]');await expect(reel).toBeVisible();
  await reel.getByRole('button',{name:'Reel options'}).click();await page.getByRole('button',{name:'Edit caption or cover'}).click();
  const dialog=page.getByRole('dialog',{name:'Edit reel'});await dialog.getByLabel('Caption',{exact:true}).fill('Updated creator caption');await dialog.locator('input[type=file]').setInputFiles({name:'cover.png',mimeType:'image/png',buffer:cover});await dialog.getByRole('button',{name:'Save changes'}).click();await expect(dialog).toHaveCount(0);
  const updated=(await (await req(other,'p_get',{params:{pk}})).json());expect(updated.caption).toBe('Updated creator caption');expect(updated.edited_at).toBeTruthy();expect(updated.reel_audio.can_reuse).toBe(false);
  expect((await media(other)).equals(before)).toBe(false);expect((await media(other,'feed')).equals(original)).toBe(true);
  await req(ctx,'p_pin',{data:{pk,on:true}});expect((await (await req(ctx,'p_get',{params:{pk}})).json()).pinned_at).toBeTruthy();await req(ctx,'p_pin',{data:{pk,on:false}});
  await req(ctx,'p_archive',{data:{pk,on:true}});await req(other,'p_reel_get',{params:{pk},status:404});await req(other,'p_media',{params:{pk,pos:0,v:'thumb'},status:404});
  await req(ctx,'p_restore',{data:{pk}});await req(other,'p_reel_get',{params:{pk}});
  await req(ctx,'p_del',{data:{pk}});await req(other,'p_reel_get',{params:{pk},status:404});await req(ctx,'p_restore',{data:{pk}});await req(other,'p_reel_get',{params:{pk}});
  // Phase 7.5: the disposable cohort has exactly 20 distinct viewers, all
  // watching 80% of the clip in the same source and UTC hour.
  networkFixture('reel-insights-seed',pk,'full');
  await req(other,'p_reel_insights',{params:{pk},status:404});
  const insights=async()=> (await (await req(ctx,'p_reel_insights',{params:{pk}})).json());
  const full=await insights();expect(full).toMatchObject({reach:20,plays:20,average_watch_ms:800,average_watch_ratio:.8,privacy_min_viewers:20});
  expect(full.retention.map(x=>x.rate)).toEqual([100,100,100,100,100,100,100,100,0,0]);
  expect(full.traffic_sources).toEqual([{key:'profile',viewers:20,plays:20}]);expect(full.active_hours_utc[0]).toMatchObject({viewers:20,plays:20});
  await page.goto('/#/reels/'+pk);await expect(reel).toBeVisible();await reel.getByRole('button',{name:'Reel options'}).click();await page.getByRole('button',{name:'Reel insights'}).click();
  const insightDialog=page.getByRole('dialog',{name:'Reel insights'});await expect(insightDialog.getByRole('img',{name:'Audience retention by active watch duration'})).toBeVisible();await expect(insightDialog.getByRole('button',{name:'Export CSV'})).toBeVisible();await auditReelSurface(page,'dialog[open]','Reel insights');
  await insightDialog.getByRole('button',{name:'Close Reel insights'}).click();
  networkFixture('reel-insights-seed',pk,'sparse');expect(await insights()).toMatchObject({reach:21,retention:null,traffic_sources:null,completed:null});

 }finally{try{if(pk){await req(page.context(),'p_del',{data:{pk}});await req(page.context(),'p_purge',{data:{pk}})}}finally{if(other)await other.close();networkFixture('reels-disable');fs.rmSync(tmp,{recursive:true,force:true})}}
});


test('Phase 8.1 report confirmation, independent threshold and non-destructive review',async({page,browser})=>{
 const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),{execFileSync}=require('node:child_process');
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'mv-reel-report-')),prefix='rr_'+attempt().slice(0,8);let creator,second,third,viewer,pk;
 try{
  networkFixture('reels-enable');networkFixture('reel-report-accounts',prefix);await uiLogin(page);const ctx=page.context();
  creator=await account(browser,'e2e_outsider');second=await account(browser,'e2e_follower');third=await account(browser,prefix+'_third');viewer=await account(browser,prefix+'_viewer');
  const file=path.join(tmp,'clip.mp4');execFileSync('ffmpeg',['-v','error','-f','lavfi','-i','color=c=blue:s=64x64:r=10:d=1','-c:v','libx264','-pix_fmt','yuv420p','-movflags','+faststart','-y',file]);
  const upload=await (await req(creator,'p_up',{multipart:{media:{name:'clip.mp4',mimeType:'video/mp4',buffer:fs.readFileSync(file)},poster:{name:'poster.png',mimeType:'image/png',buffer:await png(page)}}})).json();
  pk=(await (await req(creator,'p_create',{data:post('Report cohort '+attempt(),{media:[{token:upload.token}]})})).json()).pk;
  const state=()=>JSON.parse(networkFixture('reel-report-state',prefix,pk));
  const report=(who,reason='dangerous_acts')=>req(who,'p_report',{data:{pk,reason,reel:true}});
  await req(creator,'p_report',{data:{pk,reason:'spam',reel:true},status:400});
  await req(ctx,'p_report',{data:{pk,reason:'invalid',reel:true},status:400});
  const frozen=(await (await req(viewer,'p_reel_explore_start',{data:{}})).json()).cursor;
  const token=frozen.split(':')[0];
  await req(viewer,'p_reel_get',{params:{pk,explore:token}});
  await page.goto('/#/reels/'+pk);const card=page.locator('.mp-reel[data-pk="'+pk+'"]');await expect(card).toBeVisible();
  const open=async()=>{await card.getByRole('button',{name:'Reel options'}).click();await page.getByRole('button',{name:'Report reel',exact:true}).click();return page.getByRole('dialog',{name:'Report reel',exact:true})};
  let dialog=await open();await expect(dialog.getByRole('button',{name:'Submit report'})).toBeDisabled();await dialog.getByRole('button',{name:'Dangerous acts'}).click();await dialog.getByRole('button',{name:'Cancel',exact:true}).click();expect(Number(state().reports)).toBe(0);
  dialog=await open();await dialog.getByRole('button',{name:'Dangerous acts'}).click();await dialog.getByRole('button',{name:'Submit report'}).click();await expect(dialog).toHaveCount(0);await expect(card).toHaveCount(0);
  await req(ctx,'p_reel_get',{params:{pk},status:404});expect(Number(state().reports)).toBe(1);
  await report(ctx);expect(Number(state().reports)).toBe(1);
  await report(second,'hate_speech');expect(Number(state().reports)).toBe(2);await req(viewer,'p_reel_get',{params:{pk,explore:token}});
  await report(third,'misinformation');const review=state();expect(Number(review.reports)).toBe(3);expect(Number(review.state)).toBe(0);expect(review.case_key).toMatch(/^[a-f0-9]{32}$/);expect(review.deleted_at).toBeNull();expect(Number(review.archived)).toBe(0);
  const refreshed=await (await req(viewer,'p_reel_explore',{params:{cursor:frozen}})).json();expect(refreshed.items.map(x=>x.pk)).not.toContain(pk);
  await req(viewer,'p_reel_get',{params:{pk,explore:token},status:404});
  await req(viewer,'p_reel_get',{params:{pk}});await req(creator,'p_get',{params:{pk}});await req(viewer,'p_review_list',{status:404});
 }finally{
  try{if(pk&&creator){networkFixture('reel-report-clean',prefix,pk);await req(creator,'p_del',{data:{pk}});await req(creator,'p_purge',{data:{pk}})}}
  finally{for(const c of [creator,second,third,viewer])if(c)await c.close();networkFixture('reels-disable');fs.rmSync(tmp,{recursive:true,force:true})}
 }
});


test('Phase 8.2 exact digest, daily publish limit and counted public views',async({page,browser})=>{
 const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),{execFileSync}=require('node:child_process');
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'mv-reel-abuse-')),prefix='rr_'+attempt().slice(0,8);let creator,keys=[];
 try{
  networkFixture('reels-enable');networkFixture('reel-report-accounts',prefix);await uiLogin(page);const ctx=page.context();creator=await account(browser,prefix+'_third');
  const file=path.join(tmp,'clip.mp4');execFileSync('ffmpeg',['-v','error','-f','lavfi','-i','color=c=purple:s=64x64:r=10:d=1','-c:v','libx264','-pix_fmt','yuv420p','-movflags','+faststart','-y',file]);const video=fs.readFileSync(file),poster=await png(page);
  const stage=async()=> (await (await req(creator,'p_up',{multipart:{media:{name:'clip.mp4',mimeType:'video/mp4',buffer:video},poster:{name:'poster.png',mimeType:'image/png',buffer:poster}}})).json()).token;
  const publish=async data=> (await (await req(creator,'p_create',{data})).json()).pk;
  networkFixture('reel-abuse-limit','1');
  const first=post('Abuse fixture one '+attempt(),{media:[{token:await stage()}]});const pk=await publish(first);keys.push(pk);expect(await publish(first)).toBe(pk);
  const duplicate=post('Abuse fixture two '+attempt(),{media:[{token:await stage()}]});
  await req(creator,'p_create',{data:duplicate,status:429});networkFixture('reel-abuse-limit','default');const second=await publish(duplicate);keys.push(second);
  const state=k=>JSON.parse(networkFixture('reel-abuse-state',k));
  expect(state(pk).content_sha256).toMatch(/^[a-f0-9]{64}$/);expect(state(pk).content_sha256).toBe(state(second).content_sha256);expect(Number(state(pk).matches)).toBeGreaterThanOrEqual(2);
  expect(JSON.stringify(await (await req(ctx,'p_reel_get',{params:{pk}})).json())).not.toContain(state(pk).content_sha256);
  const view=who=>req(who,'p_view',{data:{keys:[pk,pk]}});await view(creator);expect(Number(state(pk).view_c)).toBe(0);
  await view(ctx);await view(ctx);expect(Number(state(pk).view_c)).toBe(1);networkFixture('reel-abuse-yesterday',pk);
  await view(ctx);await view(ctx);expect(Number(state(pk).view_c)).toBe(2);expect(Number(state(pk).repeats)).toBe(1);
  const generation=(await (await req(creator,'p_reels_start',{data:{}})).json()).generation,session=attempt();
  await req(creator,'p_reel_watch_start',{data:{pk,session,generation}});await req(creator,'p_reel_watch',{data:{session,generation,seq:1,watch_ms:500}});
  const insights=await (await req(creator,'p_reel_insights',{params:{pk}})).json();expect(insights.reach).toBe(0);expect(insights.plays).toBe(0);
  // Deleting a published Reel must not free another publish slot that day.
  await req(creator,'p_del',{data:{pk}});await req(creator,'p_purge',{data:{pk}});keys=keys.filter(k=>k!==pk);
  networkFixture('reel-abuse-limit','2');
  const third=post('Abuse fixture after purge '+attempt(),{media:[{token:await stage()}]});
  await req(creator,'p_create',{data:third,status:429});
  expect(await publish(first)).toBe(pk); // retained receipt; no new post
  await req(creator,'p_get',{params:{pk},status:404});
 }finally{
  networkFixture('reel-abuse-limit','default');
  try{for(const pk of keys)if(creator){await req(creator,'p_del',{data:{pk}});await req(creator,'p_purge',{data:{pk}})}if(keys.length)networkFixture('reel-report-clean',prefix,keys[0]);}
  finally{if(creator)await creator.close();networkFixture('reels-disable');fs.rmSync(tmp,{recursive:true,force:true})}
 }
});


test('Phase 8.3 optional wellbeing preferences are isolated and accessible',async({page,browser})=>{
 let other;
 try{
  networkFixture('reels-enable');await uiLogin(page);const ctx=page.context();other=await account(browser,'e2e_outsider');
  const read=async who=>(await (await req(who,'p_wellbeing_get')).json());
  const set=(who,data,status=200)=>req(who,'p_wellbeing_set',{data,status});
  const original=await read(other);await set(ctx,{memories:true,prompts:false,hide_counts:true,reminder:0});
  await set(ctx,{reminder:7},400);await set(ctx,{memories:'bad'},400);
  expect(await read(ctx)).toMatchObject({memories:true,hide_counts:true,reminder:0});
  await page.goto('/#/reels');await page.getByRole('button',{name:'Reel wellbeing'}).click();
  const dialog=page.getByRole('dialog',{name:'Your wellbeing'});await expect(dialog).toBeVisible();
  const reminder=dialog.getByLabel('Take a break reminder');await expect(reminder).toHaveValue('0');
  await reminder.selectOption({label:'15 min'});await dialog.getByRole('button',{name:'Save preferences'}).click();await expect(dialog).toHaveCount(0);
  expect(await read(ctx)).toMatchObject({memories:true,hide_counts:true,reminder:15});expect(await read(other)).toEqual(original);
  await set(ctx,{reminder:30});expect(await read(ctx)).toMatchObject({memories:true,hide_counts:true,reminder:30});
  await page.reload();await page.getByRole('button',{name:'Reel wellbeing'}).click();await expect(dialog.getByLabel('Take a break reminder')).toHaveValue('2');
  await dialog.getByLabel('Take a break reminder').selectOption({label:'Off'});await dialog.getByRole('button',{name:'Save preferences'}).click();await expect(dialog).toHaveCount(0);expect((await read(ctx)).reminder).toBe(0);
 }finally{
  try{await req(page.context(),'p_wellbeing_set',{data:{memories:false,prompts:false,hide_counts:false,reminder:0}})}finally{if(other)await other.close();networkFixture('reels-disable')}
 }
});


test('Gallery-first Reel opens native picker from Create and previews standard MP4 without server conversion',async({page})=>{
 const {execFileSync}=require('node:child_process'),path=require('node:path'),fs=require('node:fs'),os=require('node:os');const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'mv-gallery-'));
 try{networkFixture('reels-enable');await uiLogin(page);const file=path.join(tmp,'clip.mp4');execFileSync('ffmpeg',['-v','error','-f','lavfi','-i','color=blue:s=320x480:r=24:d=2','-c:v','libx264','-pix_fmt','yuv420p','-movflags','+faststart','-y',file]);let remote=0;page.on('request',r=>{if(/[?&]a=p_reel_(?:import|render)(?:&|$)/.test(r.url()))remote++});await page.getByRole('button',{name:'Create',exact:true}).click();const chooserPromise=page.waitForEvent('filechooser');await page.getByRole('dialog',{name:'Create',exact:true}).getByRole('button',{name:'Reel',exact:true}).click();const chooser=await chooserPromise;expect(await chooser.element().getAttribute('accept')).toContain('image/*');await chooser.setFiles(file);const studio=page.locator('section.mp-reel-studio');await expect(studio.getByRole('heading',{name:'Edit reel'})).toBeVisible();await expect(studio.getByLabel('Local Reel preview')).toBeVisible();expect(remote).toBe(0);await studio.getByRole('button',{name:'Next →',exact:true}).click();await studio.getByRole('button',{name:'Discard draft',exact:true}).click();await studio.getByRole('button',{name:'Discard',exact:true}).click();await expect(studio).toHaveCount(0);
 }finally{networkFixture('reels-disable');fs.rmSync(tmp,{recursive:true,force:true})}
});

test('optional phone signup creates an account without a verified number', async({page})=>{
 await restrictExternal(page.context());
 await page.goto('/#/home');
 await page.getByRole('button',{name:'Create new account'}).click();
 const username='e2e_no_'+attempt().slice(0,8);
 await page.locator('#wiz-user').fill(username);
 await page.getByRole('button',{name:'Continue',exact:true}).click();
 await page.getByRole('button',{name:'Skip for now',exact:true}).click();
 await page.locator('#wiz-name').fill('Disposable User');
 await page.locator('#wiz-dob').fill('1995-05-01');
 await page.locator('#wiz-pass').fill(password);
 await page.getByRole('button',{name:'Continue',exact:true}).click();
 await page.locator('#wiz-consent').check();
 await page.getByRole('button',{name:'Create account',exact:true}).click();
 await expect(page.locator('.mp-home')).toBeVisible({timeout:30000});
 const {me}=await (await req(page.context(),'me')).json();
 expect(me.username).toBe(username);
 expect(me.phone_verified).toBe(false);
 await page.getByRole('button',{name:'Add phone',exact:true}).click();
 await expect(page.locator('#wiz-phone')).toBeVisible();
});
