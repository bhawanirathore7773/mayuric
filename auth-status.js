function mvStatusRow(n,limited=false,blocked=false){
 const s=n.system,h=safePushRoute(s.route),secure=h==='#/edit/devices',unread=limited?!n.r:n.new;
 const symbol=s.category==='security'?'<path d="M12 22s8-4 8-11V5l-8-3-8 3v6c0 7 8 11 8 11Z"/><path d="m9 12 2 2 4-4"/>':s.category==='status'?'<circle cx="12" cy="12" r="9"/><path d="M12 8v4m0 4h.01"/>':'<path d="M4 5h16v12H9l-5 4V5Z"/>';
 return '<article class="mv-system-alert'+(unread?' unr':'')+'"><span class="mv-system-icon" aria-hidden="true">'+ic(symbol)+'</span><div class="mv-system-body"><small>'+(s.critical?'Important · ':'')+E(rtm(n.t))+(limited&&!n.r?' · Unread':'')+'</small><b>'+E(s.title)+'</b><p>'+E(s.body)+'</p>'+(!blocked&&secure?'<div class="nact"><a class="fb" href="'+E(h)+'">'+(secure?'Review devices':'Review account status')+'</a>'+(secure?'<a class="fb" href="#/edit/devices/secure">Wasn’t me</a>':'')+'</div>':'')+(limited&&!n.r?'<div class="nact"><button type="button" class="fb" data-system-ack="'+E(n.id)+'">Mark as read</button></div>':'')+'</div></article>'
}

function mvRenderStatusView(blocked){
 const account=me?.id,stamp=authGeneration,pane=blocked?$('#app'):$('#pane');if(!pane)return;
 pane.innerHTML='<main class="mv-auth-shell"><section class="mv-auth-panel"><h1>Account status</h1><div id="mv-status-card" role="status">Checking your account…</div><section aria-label="Account updates"><h2>Account updates</h2><p class="mv-edit-help">Important alerts cannot be muted. Mark each as read after reviewing it.</p><div id="mv-status-alerts" aria-live="polite"></div><button type="button" class="mv-edit-secondary" id="mv-status-more" hidden>Load older updates</button><p class="mv-edit-help" id="mv-status-error" role="status"></p></section><button class="btn" id="mv-status-refresh">Refresh status</button><button class="mv-auth-switch" id="mv-status-back">'+(blocked?'Log out':'Back to profile settings')+'</button></section></main>';
 const card=$('#mv-status-card'),alive=()=>card.isConnected&&me?.id===account&&authGeneration===stamp;
 $('#mv-status-back').onclick=()=>blocked?logout():myProfile();
 if(!blocked){for(const [mode,label,allowed] of [['owner','Review pending recovery requests',me.phone_verified],['reviewer','Account recovery review queue',me.recovery_reviewer]])if(allowed){const b=document.createElement('button');b.type='button';b.className='mv-edit-secondary';b.textContent=label;card.before(b);b.onclick=()=>mvOpenRecovery(mode)}}

 if(!blocked&&me.config_admin){const b=document.createElement('button');b.type='button';b.className='mv-edit-secondary';b.textContent='Authentication administration';card.before(b);b.onclick=()=>{b.disabled=true;const s=document.createElement('script');s.src='auth-admin.js?v=2';s.onload=()=>{if(alive())mvAdminConfigView()};s.onerror=()=>{s.remove();if(alive()){b.disabled=false;toast('Could not load administration. Try again.')}};document.head.append(s)}}

 async function load(){try{const r=await api('account_status');if(!alive())return;const labels={active:'Your account is in good standing',restricted:'Some features are restricted',suspended:'Your account is suspended',banned:'Your account is banned',deactivated:'Your account is deactivated',pending_delete:'Your account is pending deletion'};card.replaceChildren();for(const [tag,value] of [['h2',labels[r.status]||'Account status unavailable'],['p',r.features?.length?'Unavailable features: '+r.features.join(', '):''],['p',r.until?'Until '+new Date(r.until*1000).toLocaleString():''],['p',r.ref?'Reference: '+r.ref:'']]){if(!value)continue;const el=document.createElement(tag);el.textContent=value;card.append(el)}if(blocked&&['active','restricted'].includes(r.status))location.reload()}catch(e){if(alive())card.textContent=e.message}}
 let cursor=null,loading=false,epoch=0,items=[];
 const box=$('#mv-status-alerts'),more=$('#mv-status-more'),feedback=$('#mv-status-error');
 function renderUpdates(){box.innerHTML=items.map(n=>mvStatusRow(n,true,blocked)).join('')||'No updates yet.';more.hidden=!cursor;}
 async function updates(append=false){
  if(append&&(loading||!cursor))return;
  const ticket=++epoch;loading=true;more.disabled=true;feedback.textContent='';
  if(!append){cursor=null;box.textContent='Loading…'}
  try{const r=await api('system_notifs'+(append?'&before='+encodeURIComponent(cursor):''));if(!alive()||ticket!==epoch)return;
   const page=r.items.filter(n=>n.system);items=append?items.concat(page.filter(n=>!items.some(x=>x.id===n.id))):page;cursor=r.cursor;renderUpdates();
  }catch(e){if(alive()&&ticket===epoch){if(!append){box.textContent='Could not load updates.';cursor=null;more.hidden=true}feedback.textContent='Refresh or try again.'}}
  finally{if(alive()&&ticket===epoch){loading=false;more.disabled=false}}
 }
 box.onclick=async e=>{const btn=e.target.closest('[data-system-ack]');if(!btn||btn.disabled||!alive())return;
  const id=btn.dataset.systemAck,ticket=epoch;btn.disabled=true;feedback.textContent='';
  try{await api('system_notif_read',{id});if(!alive()||ticket!==epoch)return;const row=items.find(n=>n.id===id);if(row)row.r=1;renderUpdates();}
  catch(e){if(alive()&&ticket===epoch){btn.disabled=false;feedback.textContent='Could not mark as read. Try again.'}}
 };
 more.onclick=()=>updates(true);$('#mv-status-refresh').onclick=()=>{load();updates()};load();updates();
}
