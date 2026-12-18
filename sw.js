// Push-only worker. No fetch handler or Cache Storage writes for private API/media.
function safePushRoute(h){return typeof h==='string'&&/^#\/(?:home|alerts|chats|edit\/(?:devices|status)|dm\/[a-z0-9_.]{3,20}|g\/[a-f0-9]{16}|(?:p|reels)\/[A-Za-z0-9]{11}(?:\/[1-9]\d{0,18})?)$/.test(h)?h:'#/home'}
let notificationGeneration=0;
self.addEventListener('install',()=>self.skipWaiting());
self.addEventListener('activate',e=>e.waitUntil(clients.claim()));
self.addEventListener('message',e=>{
 if(e.data?.type!=='clear-private-notifications'||!e.source?.url)return;
 const source=new URL(e.source.url);if(source.origin!==self.location.origin||!source.href.startsWith(self.registration.scope))return;
 notificationGeneration++;e.waitUntil(self.registration.getNotifications().then(ns=>ns.forEach(n=>n.close())));
});
self.addEventListener('push',e=>e.waitUntil((async()=>{
 const generation=notificationGeneration,c=new AbortController(),timer=setTimeout(()=>c.abort(),3000);
 try{
  const r=await fetch('api.php?a=notif',{credentials:'same-origin',cache:'no-store',signal:c.signal});
  if(!r.ok)return;const j=await r.json();if(!j.n||generation!==notificationGeneration)return;
  const t=j.call?'📞 '+j.name:j.name,b=j.call?j.body+' · tap to answer':j.body+(j.n>1?' (+'+(j.n-1)+' more)':'');
  const ex=j.call?{requireInteraction:true,vibrate:[300,150,300,150,300]}:{};
  if(typeof j.tag==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(j.tag)){ex.tag=j.tag;ex.renotify=false}
  const avatar=typeof j.avatar==='string'&&/^[A-Za-z0-9_-]+\.(?:jpg|jpeg|png|webp)$/i.test(j.avatar)?'uploads/'+j.avatar:'icon-192.png';if(!j.private&&typeof j.post_thumb==='string'&&/^api\.php\?a=p_media&pk=[A-Za-z0-9]{11}&pos=[0-9]&v=thumb$/.test(j.post_thumb))ex.image=j.post_thumb;
  await self.registration.showNotification(t,{body:b,icon:j.private?'icon-192.png':avatar,badge:'icon-192.png',data:{h:safePushRoute(j.h)},timestamp:Date.now(),...ex});
  if(generation!==notificationGeneration)(await self.registration.getNotifications()).forEach(n=>n.close());
 }catch(_){}finally{clearTimeout(timer)}
})()));
self.addEventListener('notificationclick',e=>{
 e.notification.close();const h=safePushRoute(e.notification.data?.h);
 e.waitUntil(clients.matchAll({type:'window',includeUncontrolled:true}).then(cs=>{
  const client=cs.find(c=>c.url.startsWith(self.registration.scope));
  if(client){client.postMessage({go:h});return client.focus()}
  return clients.openWindow(self.registration.scope+h)}));
});
self.addEventListener('pushsubscriptionchange',e=>e.waitUntil((async()=>{
 const r=await fetch('api.php?a=vapid',{credentials:'same-origin',cache:'no-store'});if(!r.ok)return;
 const k=(await r.json()).key;if(typeof k!=='string'||!k)return;
 const u=Uint8Array.from(atob(k.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0));
 const sb=await self.registration.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:u});
 const registered=await fetch('api.php?a=push_sub',{method:'POST',credentials:'same-origin',cache:'no-store',headers:{'X-Req':'1','Content-Type':'application/json'},body:JSON.stringify({endpoint:sb.endpoint})});
 if(registered.status===401||registered.status===403)await sb.unsubscribe();
})()));
