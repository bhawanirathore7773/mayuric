const {test,expect}=require('@playwright/test');
const crypto=require('node:crypto');
const base='http://127.0.0.1:8765',password='Disposable!123';
const key=()=>crypto.randomBytes(16).toString('hex');
const testAccountIds=new WeakMap();
async function call(ctx,a,{data,params={},status=200,multipart,headers={},accountHeader=true}={}){
 const url='/api.php?'+new URLSearchParams({a,...params}),opts={headers:{'X-Req':'1',...headers}};
 // Test the actual authenticated account assertion. Cache only per test context;
 // explicitly bypass for negative missing-header tests.
 if(['login','signup','logout'].includes(a))testAccountIds.delete(ctx);
 if(accountHeader&&a.startsWith('p_')&&(data!==undefined||multipart)&&!Object.hasOwn(headers,'X-Posts-Account')){
  if(!testAccountIds.has(ctx)){const identity=await ctx.request.get('/api.php?a=me');const info=await identity.json();if(info.me?.id)testAccountIds.set(ctx,String(info.me.id));}
  if(testAccountIds.has(ctx))opts.headers['X-Posts-Account']=testAccountIds.get(ctx);
 }
 const r=data!==undefined||multipart?await ctx.request.post(url,{...opts,...(multipart?{multipart}:{data})}):await ctx.request.get(url,opts);
 expect(r.status(),a+(r.status()!==status?': '+await r.text():'' )).toBe(status);return r;
}
const json=async(c,a,o)=> (await call(c,a,o)).json();
async function fresh(browser){
 const c=await browser.newContext({baseURL:base}),username='reg_'+key().slice(0,12);
 require('node:child_process').execFileSync('php',[require('node:path').join(__dirname,'fixture.php'),'auth-account',username]);
 await call(c,'login',{data:{username,password}});
 const me=(await json(c,'me')).me;return {c,id:Number(me.id),username};
}
async function image(page){return Buffer.from(await page.evaluate(()=>{const c=document.createElement('canvas');c.width=c.height=64;c.getContext('2d').fillRect(0,0,64,64);return c.toDataURL('image/png').split(',')[1]}),'base64')}
test('auth controls expose password visibility, ASCII validation and responsive wizard progress',async({page})=>{
 await page.goto('/');
 const toggle=page.locator('#authshow'),pass=page.locator('#authpass');
 await expect(toggle).toHaveAccessibleName('Show password');
 await pass.fill('Temporary!123');await expect(pass).toHaveAttribute('type','password');
 await toggle.click();await expect(pass).toHaveAttribute('type','text');await expect(toggle).toHaveAttribute('aria-pressed','true');await expect(toggle).toHaveAccessibleName('Hide password');
 await toggle.click();await expect(pass).toHaveAttribute('type','password');await expect(toggle).toHaveAccessibleName('Show password');await expect(toggle).toHaveAttribute('aria-pressed','false');
 await page.getByRole('button',{name:'Create new account'}).click();
 await expect(page.getByRole('progressbar',{name:'Progress'})).toHaveAttribute('aria-valuenow','1');
 const input=page.locator('#wiz-user'),status=page.locator('#wiz-name-state');
 await input.fill('Kumar');await expect(status).toContainText('ASCII');await expect(input).toHaveValue('Kumar');
 await input.fill('12.34');await expect(status).toContainText('at least one letter');
 await input.fill('4dm1n');await expect(status).toContainText('reserved');
 await input.fill('mayuric_support');await expect(status).toContainText('reserved');
 await page.setViewportSize({width:320,height:640});
 expect(await page.locator('.mv-auth-shell').evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
 await page.getByRole('button',{name:'Back to login'}).click();await expect(page.getByRole('heading',{name:'Welcome back'})).toBeVisible();
});
test('login authenticates only and username availability is public and read-only',async({browser})=>{
 const c=await browser.newContext({baseURL:base});const username='unknown_'+key().slice(0,8);
 try{
 const unknown=await json(c,'login',{data:{username,password},status:401});
 const wrong=await json(c,'login',{data:{username:'e2e_owner',password:'wrong-password'},status:401});
 expect(unknown.error).toBe('Incorrect username or password.');expect(wrong.error).toBe(unknown.error);
 expect((await json(c,'me')).me).toBeNull();
 expect((await json(c,'auth_user_check',{params:{u:username}})).available).toBe(true);
 for(const u of ['4dm1n','mayuric_support','аdmin','Ａdmin','12.34','a\u200Db'])expect((await json(c,'auth_user_check',{params:{u}})).available).toBe(false);
 expect((await json(c,'auth_user_check',{params:{u:'admin'}})).available).toBe(false);
 expect((await json(c,'auth_user_check',{params:{u:'e2e_owner'}})).available).toBe(false);
 }finally{await c.close()}
});
test('browser login challenges repeated failures without revealing accounts',async({browser})=>{
 const c=await browser.newContext({baseURL:base}),username='missing_'+key().slice(0,8);
 try{
 for(let i=0;i<3;i++)expect((await json(c,'login',{data:{username,password},status:401})).error).toBe('Incorrect username or password.');
 const challenge=await json(c,'login',{data:{username,password},status:403});expect(challenge.challenge).toMatch(/^[a-f0-9]{64}$/);
 let nonce=0;while(!/^000[0-3]/.test(crypto.createHash('sha256').update(challenge.challenge+':'+nonce).digest('hex')))nonce++;
 await call(c,'login',{data:{username,password,challenge:challenge.challenge,nonce:String(nonce)},status:401});
 await call(c,'login',{data:{username,password,challenge:challenge.challenge,nonce:String(nonce)},status:403});
 expect((await json(c,'me')).me).toBeNull();
 }finally{await c.close()}
});
test('session list and revocation are scoped to owner and revoke all credentials',async({browser})=>{
 const a=await fresh(browser),b=await fresh(browser),other=await browser.newContext({baseURL:base}),third=await browser.newContext({baseURL:base});
 try{
 await call(other,'login',{data:{username:a.username,password}});
 const sessions=(await json(a.c,'auth_sessions')).items;expect(sessions).toHaveLength(2);expect((await json(a.c,'account_status')).status).toBe('active');await call(a.c,'account_status',{data:{},status:405});
 const security=(await json(a.c,'system_notifs')).items;expect(security.some(n=>n.type==='login_new'&&n.system.critical)).toBe(true);
 expect((await json(a.c,'notifs')).some(n=>n.type==='login_new'&&n.system?.critical)).toBe(true);
 await call(a.c,'p_prefs',{data:{hidden_words:'',quiet:true,notif_mask:0}});
 expect((await json(a.c,'notifs')).some(n=>n.type==='login_new'&&n.system?.critical)).toBe(true);
 const push=await json(a.c,'notif');expect(push.private).toBe(1);expect(push.h).toBe('#/edit/devices');expect(push.body).not.toContain(a.username);
 await call(a.c,'system_notifs',{data:{},status:405});
 await call(a.c,'admin_config_list',{status:404});await call(a.c,'admin_config_save',{data:{key:'otp_enabled',value:false,revision:'0',password},status:404});
 await call(a.c,'admin_recovery_queue',{status:404});
 const systemId=security.find(n=>n.type==='login_new').id;
 await call(a.c,'notif_read',{data:{through:systemId}});
 expect((await json(a.c,'system_notifs')).items.find(n=>n.id===systemId).r).toBeNull();
 await call(a.c,'notif_read',{data:{}});
 expect((await json(a.c,'system_notifs')).items.find(n=>n.id===systemId).r).toBeNull();
 await call(b.c,'system_notif_read',{data:{id:systemId},status:404});
 const page=await a.c.newPage();
 await page.goto('/#/edit/status');
 await expect(page.locator('#mv-status-card')).toContainText('Your account is in good standing');
 const notice=page.locator('.mv-system-alert').filter({has:page.locator('[data-system-ack="'+systemId+'"]')});
 await expect(notice.getByRole('link',{name:'Review devices'})).toHaveAttribute('href','#/edit/devices');
 await expect(notice.getByRole('link',{name:'Wasn’t me'})).toHaveAttribute('href','#/edit/devices/secure');
 await notice.getByRole('button',{name:'Mark as read'}).click();
 await expect(page.locator('[data-system-ack="'+systemId+'"]')).toHaveCount(0);
 expect((await json(a.c,'system_notifs')).items.find(n=>n.id===systemId).r).toBeTruthy();
 await page.close();
 await call(a.c,'system_notif_read',{data:{id:systemId}});
 expect((await json(a.c,'system_notifs')).items.find(n=>n.id===systemId).r).toBeTruthy();
 await call(a.c,'system_notif_read',{data:{id:systemId}});
 await call(a.c,'system_notif_read',{data:{id:systemId,through:systemId},status:400});
 const remote=sessions.find(x=>!x.current_device);expect(remote.id).toMatch(/^[a-f0-9]{32}$/);
 await call(b.c,'auth_session_revoke',{data:{id:remote.id},status:404});
 await call(a.c,'auth_session_revoke',{data:{id:remote.id}});
 expect((await json(other,'me')).me).toBeNull();
 await call(third,'login',{data:{username:a.username,password}});
 await call(a.c,'auth_sessions_revoke_all',{data:{password:'incorrect'},status:403});
 expect((await json(third,'me')).me.username).toBe(a.username);
 await call(a.c,'auth_sessions_revoke_all',{data:{password}});
 expect((await json(a.c,'me')).me).toBeNull();expect((await json(third,'me')).me).toBeNull();
 expect((await json(b.c,'me')).me.username).toBe(b.username);
 }finally{await a.c.close();await b.c.close();await other.close();await third.close()}
});
test('authorized configuration admin can edit a bounded setting through the account UI',async({browser})=>{
 const c=await browser.newContext({baseURL:base});let initial=null;
 try{
 await call(c,'login',{data:{username:'e2e_owner',password}});
 expect((await json(c,'me')).me.config_admin).toBe(true);
 initial=(await json(c,'admin_config_list')).items.find(x=>x.key==='reserved_extra');
 const name='cfg_'+key().slice(0,10),page=await c.newPage();
 await page.goto('/#/edit/status');
 await page.getByRole('button',{name:'Authentication administration'}).click();
 await page.locator('#cfg-key').selectOption('reserved_extra');
 await page.locator('#cfg-value').fill([...initial.value,name].join('\n'));
 await expect(page.getByRole('button',{name:'Save setting'})).toBeDisabled();
 await page.locator('#cfg-password').fill(password);
 await page.getByRole('button',{name:'Save setting'}).click();
 await expect(page.locator('#cfg-feedback')).toHaveText('Setting saved.');
 expect((await json(c,'auth_user_check',{params:{u:name}})).available).toBe(false);
 }finally{
  if(initial){const current=(await json(c,'admin_config_list')).items.find(x=>x.key==='reserved_extra');
  if(JSON.stringify(current.value)!==JSON.stringify(initial.value))await call(c,'admin_config_save',{data:{key:current.key,value:initial.value,revision:current.revision,password}});}
  await c.close();
 }
});
test('lost-phone recovery UI requires two reviews, a fresh OTP and revokes old access',async({browser})=>{
 const admin=await browser.newContext({baseURL:base}),requester=await browser.newContext({baseURL:base}),reviewerA=await browser.newContext({baseURL:base}),reviewerB=await browser.newContext({baseURL:base});
 let target=null,initial=null;
 const fixture=(...args)=>require('node:child_process').execFileSync('php',[require('node:path').join(__dirname,'fixture.php'),...args]);
 const phone=()=>'+918'+String(crypto.randomInt(100000000,1000000000));
 const oldPhone=phone();let newPhone=phone();while(newPhone===oldPhone)newPhone=phone();
 const readCode=number=>JSON.parse(require('node:fs').readFileSync(require('node:path').join(process.env.RUNNER_TEMP,'mayuric-private','otp-test.log'),'utf8').trim().split('\n').reverse().find(line=>JSON.parse(line).phone===number)).code;
 async function grant(ctx,purpose,number){
  const {challenge}=await json(ctx,'auth_otp_challenge',{data:{purpose}});let nonce=0;
  while(!/^000[0-3]/.test(crypto.createHash('sha256').update(challenge+':'+nonce).digest('hex')))nonce++;
  const r=await json(ctx,'auth_otp_send',{data:{purpose,phone:number,challenge,nonce:String(nonce),website:''}});
  return (await json(ctx,'auth_otp_verify',{data:{purpose,request_id:r.request_id,code:readCode(number)}})).grant;
 }
 try{
  await call(admin,'login',{data:{username:'e2e_owner',password}});
  initial=(await json(admin,'admin_config_list')).items.find(x=>x.key==='recovery_enabled');
  await call(admin,'admin_config_save',{data:{key:initial.key,value:true,revision:initial.revision,password}});
  target=await fresh(browser);
  await call(target.c,'auth_phone_attach',{data:{phone:oldPhone,grant:await grant(target.c,'attach',oldPhone),password}});
  expect((await json(target.c,'me')).me.phone_verified).toBe(true);
  const page=await requester.newPage();await page.goto('/');
  await page.getByRole('button',{name:'Lost access to your phone?'}).click();
  await page.getByLabel('Existing username').fill(target.username);
  await page.getByLabel('New mobile number').fill(newPhone);
  await page.getByRole('button',{name:'Send verification code'}).click();
  await expect(page.getByLabel('Verification code')).toBeVisible({timeout:30000});
  await page.getByLabel('Verification code').fill(readCode(newPhone));
  await page.getByRole('button',{name:'Verify code'}).click();
  await expect(page.getByRole('heading',{name:'Request received'})).toBeVisible();
  const receipt=await page.getByLabel('Private recovery receipt').inputValue();expect(receipt).toMatch(/^[a-f0-9]{32}\.[a-f0-9]{64}$/);
  const [requestId,ticket]=receipt.split('.');
  expect(await page.evaluate(t=>JSON.stringify([location.href,{...localStorage},{...sessionStorage}]).includes(t),ticket)).toBe(false);
  const foreign=await browser.newContext({baseURL:base});try{await call(foreign,'recovery_status',{data:{request_id:requestId,ticket},status:404})}finally{await foreign.close()}
  await page.getByRole('button',{name:'Track request'}).click();await page.getByRole('button',{name:'Check status'}).click();
  await expect(page.getByRole('heading',{name:'Awaiting independent review'})).toBeVisible();
  async function review(ctx,username,evidence,expected){
   await call(ctx,'login',{data:{username,password}});const reviewer=await ctx.newPage();await reviewer.goto('/#/edit/status');
   await reviewer.getByRole('button',{name:'Account recovery review queue'}).click();
   const card=reviewer.locator('#rec-body section').filter({hasText:requestId});
   await card.getByLabel('Private evidence reference (opaque ID only)').fill(evidence);
   await card.getByLabel('Current password').fill(password);
   await card.getByRole('checkbox').check();await card.getByRole('button',{name:'Approve review'}).click();
   await expect(reviewer.locator('#rec-feedback')).toHaveText(expected);
   await reviewer.close();
  }
  await review(reviewerA,'e2e_follower','case-a-'+requestId,'First review recorded. A different reviewer is required.');
  await page.getByRole('button',{name:'Refresh status'}).click();await expect(page.getByRole('heading',{name:'Awaiting independent review'})).toBeVisible();
  await review(reviewerB,'e2e_outsider','case-b-'+requestId,'Decision recorded.');
  await page.getByRole('button',{name:'Refresh status'}).click();await expect(page.getByRole('heading',{name:'Approved — security hold'})).toBeVisible();
  await expect(page.getByRole('button',{name:'Verify new phone again'})).toHaveCount(0);
  expect((await json(target.c,'recovery_pending')).items.some(r=>r.id===requestId)).toBe(true);
  fixture('recovery-hold-age',requestId);fixture('auth-otp-age',newPhone.slice(3));
  await page.getByRole('button',{name:'Refresh status'}).click();await page.getByRole('button',{name:'Verify new phone again'}).click();
  await page.getByLabel('New mobile number').fill(newPhone);await page.getByRole('button',{name:'Send fresh code'}).click();
  await expect(page.getByLabel('Verification code')).toBeVisible({timeout:30000});
  await page.getByLabel('Verification code').fill(readCode(newPhone));await page.getByRole('button',{name:'Verify code'}).click();
  await page.getByLabel('New password',{exact:true}).fill('Recovered!456');await page.getByLabel('Confirm new password').fill('Recovered!456');
  await page.getByRole('button',{name:'Complete recovery'}).click();await expect(page.getByRole('heading',{name:'Recovery complete'})).toBeVisible();
  expect((await json(target.c,'me')).me).toBeNull();
  await call(requester,'login',{data:{username:newPhone,password:'Recovered!456'}});
  expect((await json(requester,'me')).me.username).toBe(target.username);
  expect((await json(requester,'system_notifs')).items.some(n=>n.type==='pw_chg'&&n.system.critical)).toBe(true);
 }finally{
  if(initial){const current=(await json(admin,'admin_config_list')).items.find(x=>x.key==='recovery_enabled');if(current.value!==initial.value)await call(admin,'admin_config_save',{data:{key:current.key,value:initial.value,revision:current.revision,password}})}
  await Promise.all([admin.close(),requester.close(),reviewerA.close(),reviewerB.close(),target?.c.close()]);
 }
});
test('username rename reserves released name, redirects profile and enforces cooldown',async({browser})=>{
 const a=await fresh(browser),b=await fresh(browser),next='rename_'+key().slice(0,10);
 try{
 expect((await json(a.c,'username_save',{data:{username:next}})).username).toBe(next);
 await call(a.c,'profile_save',{data:{name:['invalid'],bio:''},status:400});
 await call(a.c,'password',{data:{old:password,new:'qwerty123'},status:400});
 expect((await json(a.c,'me')).me.username).toBe(next);
 expect((await json(b.c,'profile',{params:{u:a.username}})).username).toBe(next);
 expect((await json(b.c,'auth_user_check',{params:{u:a.username}})).available).toBe(false);
 await call(b.c,'username_save',{data:{username:a.username},status:409});
 await call(a.c,'username_save',{data:{username:a.username},status:409});
 expect((await json(a.c,'me')).me.username).toBe(next);
 }finally{await a.c.close();await b.c.close()}
});
test('legacy HTTP: profiles, search, requests, direct chat, Stories, notifications and Posts privacy',async({browser,page})=>{
 const a=await fresh(browser),b=await fresh(browser),x=await fresh(browser);
 try{
  await page.goto('about:blank');const bytes=await image(page),photo={name:'fixture.png',mimeType:'image/png',buffer:bytes};
  await call(a.c,'notif_read',{status:405});
  await call(a.c,'set_act',{status:405});
  await call(a.c,'profile_save',{data:{name:'Forbidden',bio:'Forbidden'},headers:{'X-Req':'0'},status:403});
  await call(a.c,'profile_save',{data:{name:'Regression profile',bio:'Synthetic bio'}});
  expect((await json(b.c,'profile',{params:{u:a.username}})).bio).toBe('Synthetic bio');
  expect((await json(b.c,'search',{params:{q:a.username}})).some(u=>Number(u.id)===a.id)).toBe(true);
  await call(a.c,'set_priv',{data:{priv:true}});
  expect(Number((await json(b.c,'profile',{params:{u:a.username}})).can_view)).toBe(0);
  await call(b.c,'conn',{params:{u:a.username,t:'followers'},status:403});
  expect((await json(b.c,'follow',{data:{id:a.id,on:true}})).rel).toBe(1);
  expect((await json(a.c,'notifs')).some(n=>n.type==='freq'&&Number(n.actor)===b.id)).toBe(true);
  await call(a.c,'freq_ok',{data:{id:b.id}});
  expect(Number((await json(b.c,'profile',{params:{u:a.username}})).can_view)).toBe(1);
  const {tk}=await json(b.c,'thread',{params:{u:a.username}});
  await call(x.c,'messages',{params:{t:tk},status:404});
  const msg=await json(b.c,'send',{data:{to:a.id,body:'Regression chat text'}});
  const messages=await json(a.c,'messages',{params:{t:tk}});
  expect(messages.msgs.some(m=>Number(m.id)===msg.id&&m.body==='Regression chat text')).toBe(true);
  await call(a.c,'react',{data:{id:msg.id,emoji:'👍'}});
  expect((await json(b.c,'messages',{params:{t:tk}})).msgs.find(m=>Number(m.id)===msg.id).rx.some(r=>r.e==='👍')).toBe(true);
  const uploaded=await json(b.c,'upload',{multipart:{to:String(a.id),photo}});
  const file=/^\[\[img:([^:]+):/.exec(uploaded.body)[1];
  const media=await call(a.c,'img',{params:{f:file}});
  expect(media.headers()['cache-control']).toContain('no-store');expect((await media.body()).length).toBeGreaterThan(0);
  await call(x.c,'img',{params:{f:file},status:404});
  expect((await a.c.request.get('/uploads/chat/'+file)).status()).toBe(404);
  await call(a.c,'chat_pref',{data:{tk,action:'archive'}});
  expect((await json(a.c,'inbox',{params:{mode:'normal'}})).some(r=>r.tk===tk)).toBe(false);
  expect((await json(a.c,'inbox',{params:{mode:'archived'}})).some(r=>r.tk===tk)).toBe(true);
  await call(a.c,'chat_pref',{data:{tk,action:'unarchive'}});
  // Loopback fixture explicitly transports the Secure grant cookie for HTTP
  // requests; production cookie policy is unchanged and separately checked.
  const grant=await call(a.c,'chat_secret_set',{data:{kind:'pin',secret:'123456',password}});
  const setCookies=grant.headersArray().filter(h=>h.name.toLowerCase()==='set-cookie').map(h=>h.value);
  const grantHeader=setCookies.find(h=>h.startsWith('mv_chat_grant='));expect(grantHeader).toMatch(/;\s*secure/i);expect(grantHeader).toMatch(/;\s*httponly/i);expect(grantHeader).toMatch(/samesite=strict/i);
  const cookieParts=(await a.c.cookies()).filter(c=>c.name!=='mv_chat_grant').map(c=>c.name+'='+c.value);
  const headers={Cookie:[...cookieParts,grantHeader.split(';')[0]].join('; ')};
  await call(a.c,'chat_pref',{data:{tk,action:'lock'},headers});
  await call(a.c,'chat_relock',{data:{},headers});
  await call(a.c,'messages',{params:{t:tk},status:403,headers});
  await call(a.c,'img',{params:{f:file},status:404,headers});
  await call(a.c,'chat_unlock',{data:{secret:'000000'},status:403});
  const unlock=await call(a.c,'chat_unlock',{data:{secret:'123456'}});
  const newGrant=unlock.headersArray().filter(h=>h.name.toLowerCase()==='set-cookie').map(h=>h.value).find(h=>/^mv_chat_grant=[a-f0-9]{64};/.test(h));
  expect(newGrant).toBeTruthy();
  const unlocked={Cookie:[...cookieParts,newGrant.split(';')[0]].join('; ')};
  await call(a.c,'messages',{params:{t:tk},headers:unlocked});
  await call(a.c,'chat_pref',{data:{tk,action:'unlock'},headers:unlocked});
  await call(a.c,'chat_relock',{data:{},headers:unlocked});
  await call(b.c,'unsend',{data:{id:uploaded.id}});
  await call(a.c,'img',{params:{f:file},status:404});
  const story=await json(a.c,'s_post',{multipart:{kind:'img',file:photo,text:'Fixture Story',ment:JSON.stringify([x.username])}});
  const storyData=(await json(b.c,'s_user',{params:{u:a.username}})).stories.find(s=>s.id===story.id);
  expect(storyData).toBeTruthy();
  const storyFile=storyData.file;
  const oldUrl=await b.c.request.get('/uploads/stories/'+storyFile);
  expect(oldUrl.status()).toBe(200);expect(oldUrl.headers()['cache-control']).toContain('no-store');
  await call(x.c,'s_media',{params:{f:storyFile}}); // explicit mention
  expect((await json(x.c,'notifs')).some(n=>n.type==='smention'&&Number(n.data)===story.id)).toBe(true);
  await call(b.c,'s_view',{data:{id:story.id}});
  expect((await json(b.c,'s_like',{data:{id:story.id,on:true}})).liked).toBe(1);
  expect((await json(b.c,'s_like',{data:{id:story.id,on:true}})).liked).toBe(1);
  expect((await json(a.c,'s_viewers',{params:{id:story.id}})).some(v=>Number(v.id)===b.id&&Number(v.liked)===1)).toBe(true);
  await call(x.c,'s_viewers',{params:{id:story.id},status:404});
  const created=await json(a.c,'p_create',{data:{caption:'Follower-only shared fixture',client_key:key(),media:[],poll:[],audience:1,comments_mode:0}});
  await call(a.c,'send',{data:{to:b.id,body:'[[post:'+created.pk+']]'}});
  await call(b.c,'p_get',{params:{pk:created.pk}});
  await call(x.c,'p_get',{params:{pk:created.pk},status:404});
  await call(b.c,'follow',{data:{id:a.id,on:false}});
  await call(b.c,'s_media',{params:{f:storyFile},status:404});
  await call(b.c,'p_get',{params:{pk:created.pk},status:404});
  await call(a.c,'s_del',{data:{id:story.id}});
  await call(x.c,'s_media',{params:{f:storyFile},status:404});
  expect((await json(x.c,'notifs')).some(n=>n.type==='smention'&&Number(n.data)===story.id)).toBe(false);
  await call(a.c,'block',{data:{id:b.id}});
  await call(b.c,'profile',{params:{u:a.username},status:404});
  expect((await json(b.c,'search',{params:{q:a.username}})).length).toBe(0);
  await call(b.c,'send',{data:{to:a.id,body:'Blocked send'},status:403});
 }finally{await Promise.all([a.c.close(),b.c.close(),x.c.close()])}
});
test('Story audience: close friends, direct media, mention bypass, revocation and legacy compatibility',async({browser,page})=>{
 const a=await fresh(browser),b=await fresh(browser),x=await fresh(browser);
 try{
  await page.goto('about:blank');const photo={name:'fixture.png',mimeType:'image/png',buffer:await image(page)};
  await call(a.c,'s_post',{multipart:{kind:'txt',text:'empty close',audience:'close'},status:400});
  await call(x.c,'follow',{data:{id:a.id,on:true}});
  await call(a.c,'s_cf_set',{data:{username:b.username,on:true}});
  const story=await json(a.c,'s_post',{multipart:{kind:'img',file:photo,text:'Close only',audience:'close',ment:JSON.stringify([x.username])}});
  const shown=(await json(b.c,'s_user',{params:{u:a.username}})).stories.find(s=>s.id===story.id);
  expect(shown).toBeTruthy();expect(Number(shown.audience)).toBe(1);
  expect((await json(x.c,'s_user',{params:{u:a.username}})).stories.some(s=>s.id===story.id)).toBe(false);
  expect((await json(x.c,'s_tray')).some(s=>Number(s.id)===a.id)).toBe(false);
  expect(Number((await json(x.c,'profile',{params:{u:a.username}})).story)).toBe(0);
  await call(x.c,'s_media',{params:{f:shown.file},status:404});await call(x.c,'s_view',{data:{id:story.id},status:404});await call(x.c,'s_like',{data:{id:story.id,on:true},status:404});
  expect((await json(x.c,'notifs')).some(n=>n.type==='smention'&&Number(n.data)===story.id)).toBe(false);
  await call(b.c,'s_media',{params:{f:shown.file}});
  await call(a.c,'s_cf_set',{data:{username:x.username,on:true}});await call(x.c,'s_media',{params:{f:shown.file},status:404});
  await call(a.c,'s_cf_set',{data:{username:b.username,on:false}});await call(b.c,'s_media',{params:{f:shown.file},status:404});
  await call(a.c,'s_cf_set',{data:{username:b.username,on:true}});await call(b.c,'s_media',{params:{f:shown.file},status:404});
  await call(a.c,'s_del',{data:{id:story.id}});
  const publicStory=await json(a.c,'s_post',{multipart:{kind:'txt',text:'Public',audience:'public'}});
  expect((await json(b.c,'s_user',{params:{u:a.username}})).stories.some(s=>s.id===publicStory.id)).toBe(true);
  await call(a.c,'set_priv',{data:{priv:1}});expect((await json(b.c,'s_user',{params:{u:a.username}})).stories.some(s=>s.id===publicStory.id)).toBe(false);
  await call(a.c,'s_del',{data:{id:publicStory.id}});
 }finally{await Promise.all([a.c.close(),b.c.close(),x.c.close()])}
});
test('legacy HTTP: group membership, photo access and direct/group call signaling revocation',async({browser,page})=>{
 const a=await fresh(browser),b=await fresh(browser),x=await fresh(browser);
 try{
  await call(b.c,'follow',{data:{id:a.id,on:true}});
  const g=await json(a.c,'g_create',{multipart:{name:'Regression group',members:JSON.stringify([b.id])}});
  expect(g.invited).toBe(1);
  const invite=(await json(b.c,'notifs')).find(n=>n.type==='ginv'&&Number(n.actor)===a.id);expect(invite).toBeTruthy();
  await call(x.c,'g_open',{params:{gk:g.gk},status:404});
  expect((await json(b.c,'g_accept',{data:{id:Number(invite.data)}})).gk).toBe(g.gk);
  expect((await json(b.c,'g_open',{params:{gk:g.gk}})).members.length).toBe(2);
  await call(b.c,'g_role',{data:{gk:g.gk,id:b.id,admin:true},status:403});
  const m=await json(b.c,'g_send',{data:{gk:g.gk,body:'Group regression text'}});
  expect((await json(a.c,'g_open',{params:{gk:g.gk}})).msgs.some(r=>Number(r.id)===m.id)).toBe(true);
  await page.goto('about:blank');const photo={name:'fixture.png',mimeType:'image/png',buffer:await image(page)};
  const up=await json(a.c,'g_upload',{multipart:{gk:g.gk,photo}});
  const file=/^\[\[img:([^:]+):/.exec(up.body)[1];
  await call(b.c,'img',{params:{f:file}});await call(x.c,'img',{params:{f:file},status:404});
  const gc=await json(a.c,'gc_start',{data:{gk:g.gk,video:false}});
  expect((await json(b.c,'gc_start',{data:{gk:g.gk,video:false}})).id).toBe(gc.id);
  await call(b.c,'gc_sig',{data:{id:gc.id,to:a.id,kind:'offer',data:'synthetic group SDP'}});
  expect((await json(a.c,'gc_poll',{params:{id:gc.id}})).sigs.some(s=>s.data==='synthetic group SDP')).toBe(true);
  expect((await json(x.c,'gc_poll',{params:{id:gc.id}})).ended).toBe(1);
  await call(a.c,'g_kick',{data:{gk:g.gk,id:b.id}});
  expect((await json(b.c,'gc_poll',{params:{id:gc.id}})).ended).toBe(1);
  await call(b.c,'gc_sig',{data:{id:gc.id,to:a.id,kind:'ice',data:'revoked'},status:400});
  expect((await json(a.c,'gc_poll',{params:{id:gc.id}})).peers.some(p=>Number(p.id)===b.id)).toBe(false);
  await call(b.c,'g_open',{params:{gk:g.gk},status:404});await call(b.c,'img',{params:{f:file},status:404});
  await call(a.c,'gc_leave',{data:{id:gc.id}});
  const direct=await json(a.c,'call_start',{data:{to:b.id,offer:'v=0\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111'}});
  expect((await json(x.c,'call_poll',{params:{id:direct.id}})).state).toBe('ended');
  await call(b.c,'call_answer',{data:{id:direct.id,answer:'synthetic answer'}});
  await call(b.c,'call_ice',{data:{id:direct.id,cand:'synthetic candidate'}});
  expect((await json(a.c,'call_poll',{params:{id:direct.id}})).answer).toBe('synthetic answer');
  await call(b.c,'call_hold',{data:{id:direct.id,hold:1}});
  expect((await json(a.c,'call_poll',{params:{id:direct.id}})).hold).toBe(1);
  await call(a.c,'block',{data:{id:b.id}});
  const revoked=await json(b.c,'call_poll',{params:{id:direct.id}});
  expect(revoked.state).toBe('ended');expect(revoked.cand).toEqual([]);expect(revoked.answer??null).toBeNull();
  await call(b.c,'call_start',{data:{to:a.id,offer:'blocked'},status:403});
 }finally{await Promise.all([a.c.close(),b.c.close(),x.c.close()])}
});
test('browser navigation: legacy chat and profile routes coexist with Posts and push-only PWA',async({page})=>{
 const suffix=key().slice(0,10),owner='nav_a_'+suffix,peer='nav_b_'+suffix;
 require('node:child_process').execFileSync('php',[require('node:path').join(__dirname,'fixture.php'),'navigation-accounts',suffix]);
 const ctx=page.context();await ctx.route('**/*',r=>new URL(r.request().url()).origin===base?r.continue():r.abort());
 await page.goto('/#/home');
 await page.locator('[name=username]').fill(owner);await page.locator('[name=password]').fill(password);
 await page.getByRole('button',{name:'Log in',exact:true}).click();await expect(page.locator('.mp-home')).toBeVisible();
 const manifest=await (await ctx.request.get('/manifest.json')).json();expect(manifest.display).toBe('standalone');expect(manifest.start_url).toBe('./#/home');
 const sw=await page.evaluate(async()=>{const r=await navigator.serviceWorker.ready;return {scope:r.scope,script:r.active.scriptURL}});
 expect(sw.scope).toBe(base+'/');expect(sw.script).toContain('/sw.js');
 const {tk}=await json(ctx,'thread',{params:{u:peer}});
 expect((await json(ctx,'messages',{params:{t:tk}})).peer.username).toBe(peer);
 await page.goto('/#/chat/'+tk);await expect(page.locator('#pane .ch')).toBeVisible();await expect(page.locator('#mv-phone-nudge')).toHaveCount(0);
 const input=page.getByRole('textbox',{name:'Message',exact:true});await expect(input).toBeVisible();
 const text='Browser DM '+key();
 await input.fill(text);await page.getByRole('button',{name:'Send',exact:true}).click();
 await expect.poll(async()=> (await json(ctx,'messages',{params:{t:tk}})).msgs.some(m=>m.body===text)).toBe(true);
 const group=await json(ctx,'g_create',{multipart:{name:'Browser group',members:'[]'}});
 await page.goto('/#/g/'+group.gk);await expect(page.locator('#gnm')).toHaveText('Browser group');
 const gtext='Browser group message '+key();await page.locator('#gtx').fill(gtext);await page.locator('#gsd').click();
 await expect.poll(async()=> (await json(ctx,'g_open',{params:{gk:group.gk}})).msgs.some(m=>m.body===gtext)).toBe(true);
 await page.goto('/#/me');await expect(page.getByRole('link',{name:'Edit profile'})).toBeVisible();
 await page.getByRole('link',{name:'Edit profile'}).click();
 await expect(page.locator('#editusername')).toContainText('Tap to change your username');
 await expect(page.locator('#ps')).toBeDisabled();
 await page.locator('#pb').fill('Unsaved profile bio');
 await expect(page.locator('#ps')).toBeEnabled();
 await page.locator('#editusername').click();
 await expect(page.locator('#undone')).toBeDisabled();
 await expect(page.locator('#unstatus')).toHaveText('Current username');
 const geometry=await page.locator('.mv-edit-header').evaluate(el=>{const b=el.getBoundingClientRect(),left=el.querySelector('#unback').getBoundingClientRect(),right=el.querySelector('#undone').getBoundingClientRect(),field=document.querySelector('.mv-un-field').getBoundingClientRect(),content=document.querySelector('.mv-un-content').getBoundingClientRect();return {left:left.left-b.left,right:b.right-right.right,leftWidth:left.width,rightWidth:right.width,fieldWidth:field.width,contentWidth:content.width}});
 expect(geometry.left).toBeLessThanOrEqual(24);expect(geometry.right).toBeLessThanOrEqual(24);
 expect(geometry.leftWidth).toBeGreaterThanOrEqual(44);expect(geometry.rightWidth).toBeGreaterThanOrEqual(44);expect(geometry.fieldWidth).toBeGreaterThanOrEqual(geometry.contentWidth-2);
 await page.locator('#uninput').fill(peer);await expect(page.locator('#unstatus')).toHaveText('This username is already taken.');await expect(page.locator('#undone')).toBeDisabled();
 await page.locator('#uninput').fill('free_'+key().slice(0,10));await expect(page.locator('#unstatus')).toHaveText('Username is available');await expect(page.locator('#undone')).toBeEnabled();
 await page.locator('#uninput').fill(owner);await expect(page.locator('#undone')).toBeDisabled();
 await page.locator('#unback').click();await expect(page.locator('#pb')).toHaveValue('Unsaved profile bio');
 await page.locator('.mv-edit-password summary').click();await expect(page.locator('#o')).toBeVisible();await expect(page.locator('#pw')).toBeDisabled();
 await page.goto('/#/search');await expect(page.locator('#si')).toBeVisible();
 await page.locator('#si').fill(peer);await expect(page.locator('#sr a[href="#/u/'+peer+'"]')).toBeVisible();
 await page.goto('/#/home');await expect(page.locator('.mp-top-alerts')).toBeVisible();
 await page.locator('.mp-top-alerts').click();await expect(page).toHaveURL(/#\/alerts$/);await expect(page.locator('#nav a[href="#/alerts"]')).toHaveCount(0);
 const story=await json(ctx,'s_post',{multipart:{kind:'txt',text:'Browser Story fixture'}});
 await page.goto('/#/home');await expect(page.locator('.mp-home')).toBeVisible();await expect(page.locator('.tray')).toBeVisible();
 await page.locator('.tray [data-own="1"]').click();await expect(page.locator('#sv .stxt')).toContainText('Browser Story fixture');await page.locator('#sv #sx').click();await expect(page.locator('#sv')).toHaveCount(0);await expect(page.locator('.mp-home')).toBeVisible();await call(ctx,'s_del',{data:{id:story.id}});
 expect(await page.evaluate(async()=>await caches.keys())).toEqual([]);
 const me=await ctx.request.get('/api.php?a=me');expect(me.headers()['cache-control']).toContain('no-store');
});

test('story canvas text closes on outside tap and reopens on text tap',async({page})=>{
 const ctx=page.context();await ctx.route('**/*',r=>new URL(r.request().url()).origin===base?r.continue():r.abort());await page.goto('/#/home');await page.locator('[name=username]').fill('e2e_owner');await page.locator('[name=password]').fill(password);await page.getByRole('button',{name:'Log in',exact:true}).click();await expect(page.locator('.mp-home')).toBeVisible();
 await page.evaluate(()=>storyComposer(false));await page.locator('#scomp #p3').click();const text=page.locator('#stx'),toolbar=page.locator('#storyTextEdit');await expect(toolbar).toBeVisible();await text.fill('Story canvas test');await expect(page.locator('#storyTextDone')).toHaveCount(0);await page.locator('#scomp #storyTextEdit [data-font="1"]').click();await expect(text).toHaveCSS('font-family','Georgia, serif');await page.locator('#scomp .smedia').click({position:{x:10,y:100}});await expect(toolbar).toBeHidden();await expect(text).toHaveAttribute('readonly','');await text.click();await expect(toolbar).toBeVisible();await expect(text).toHaveValue('Story canvas test');
 // Synthetic pointer events exercise canvas math; actual hardware touch remains a device acceptance gate.
 await page.locator('#scomp .smedia').click({position:{x:10,y:100}});
 const transform=await page.evaluate(()=>{const canvas=document.querySelector('#scomp'),layer=document.querySelector('#stx'),b=layer.getBoundingClientRect(),x=b.left+b.width/2,y=b.top+b.height/2;canvas.setPointerCapture=()=>{};const event=(target,type,id,px,py)=>target.dispatchEvent(new PointerEvent(type,{bubbles:true,cancelable:true,pointerId:id,pointerType:'touch',button:0,clientX:px,clientY:py}));event(layer,'pointerdown',1,x,y);event(canvas,'pointerdown',2,x+80,y);event(canvas,'pointermove',2,x,y+100);const before=layer.style.transform,left=layer.style.left;event(canvas,'pointerup',1,x,y);event(canvas,'pointermove',2,x+20,y+100);const after=layer.style.transform,moved=layer.style.left;event(canvas,'pointerup',2,x+20,y+100);return {before,after,left,moved}});expect(transform.before).toContain('rotate(90deg)');expect(transform.after).toBe(transform.before);expect(transform.moved).not.toBe(transform.left);
 const stored=await json(ctx,'s_post',{multipart:{kind:'txt',text:'Layout rotation fixture',ment:JSON.stringify(['e2e_follower']),layout:JSON.stringify({tr:90,mr:-45,sr:181,pr:'invalid',mentions:{e2e_follower:{x:22,y:40,s:9,r:-45},e2e_outsider:{x:66}}})}});try{const story=(await json(ctx,'s_user',{params:{u:'e2e_owner'}})).stories.find(s=>s.id===stored.id);expect(story.layout.tr).toBe(90);expect(story.layout.mr).toBe(-45);expect(story.layout.sr).toBe(180);expect(story.layout.pr).toBe(0);expect(story.layout.mentions.e2e_follower).toEqual({x:22,y:40,s:3,r:-45});expect(story.layout.mentions.e2e_outsider).toBeUndefined()}finally{await call(ctx,'s_del',{data:{id:stored.id}})}
});

test('a repeat sign-in from the same browser does not duplicate the security alert',async({browser})=>{
 const a=await fresh(browser),other=await browser.newContext({baseURL:base});
 const alerts=async()=> (await json(a.c,'system_notifs')).items.filter(n=>n.type==='login_new');
 try{
  expect(await alerts()).toHaveLength(1);
  await call(a.c,'logout',{data:{}});
  await call(a.c,'login',{data:{username:a.username,password}});
  expect(await alerts()).toHaveLength(1);
  await call(other,'login',{data:{username:a.username,password}});
  const rows=await alerts();expect(rows).toHaveLength(2);
  await call(a.c,'notif_read',{data:{id:rows[0].id}});
  expect((await alerts()).filter(n=>!Number(n.r))).toHaveLength(1)
 }finally{await a.c.close();await other.close()}
});
