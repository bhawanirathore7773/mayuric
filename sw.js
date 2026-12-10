self.addEventListener('install',()=>self.skipWaiting());
self.addEventListener('activate',e=>e.waitUntil(clients.claim()));
self.addEventListener('push',e=>e.waitUntil((async()=>{
 let t='New message',b='Open Mayuric to read it',h='#/home',ex={};
 try{const c=new AbortController();setTimeout(()=>c.abort(),3000);
  const r=await fetch('api.php?a=notif',{credentials:'include',cache:'no-store',signal:c.signal}),j=await r.json();
  if(r.ok&&j.n===0)return;
  if(j.n){t=j.call?'📞 '+j.name:j.name;b=j.call?j.body+' · tap to answer':j.body+(j.n>1?' (+'+(j.n-1)+' more)':'');h=j.h||'#/alerts';if(j.tag)ex.tag=j.tag;
   if(j.call)ex={...ex,requireInteraction:true,vibrate:[300,150,300,150,300]}}}catch(_){}
 await self.registration.showNotification(t,{body:b,icon:'icon-192.png',badge:'icon-192.png',data:{h},timestamp:Date.now(),...ex});
})()));
self.addEventListener('notificationclick',e=>{
 e.notification.close();const h=e.notification.data.h;
 e.waitUntil(clients.matchAll({type:'window',includeUncontrolled:true}).then(cs=>{
  if(cs.length){cs[0].postMessage({go:h});return cs[0].focus()}
  return clients.openWindow(self.registration.scope+h)}));
});
self.addEventListener('pushsubscriptionchange',e=>e.waitUntil((async()=>{
 const k=(await(await fetch('api.php?a=vapid',{credentials:'include'})).json()).key;
 const u=Uint8Array.from(atob(k.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0));
 const sb=await self.registration.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:u});
 await fetch('api.php?a=push_sub',{method:'POST',credentials:'include',headers:{'X-Req':1,'Content-Type':'application/json'},body:JSON.stringify({endpoint:sb.endpoint})});
})()));
