const CACHE='outkast-shell-__REVISION__';
const SHELL=__SHELL_FILES__;
const EMOJI=__EMOJI_FILES__;
self.addEventListener('install',event=>event.waitUntil(caches.open(CACHE).then(cache=>cache.addAll(SHELL))));
self.addEventListener('activate',event=>event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('outkast-shell-')&&k!==CACHE).map(k=>caches.delete(k))))));
self.addEventListener('fetch',event=>{
 const url=new URL(event.request.url);
 if(event.request.method!=='GET'||url.origin!==self.location.origin)return;
 if(event.request.mode==='navigate'){
  event.respondWith(fetch(event.request).catch(()=>caches.open(CACHE).then(cache=>cache.match('/index.html'))));return;
 }
 if((!SHELL.includes(url.pathname)&&!EMOJI.includes(url.pathname))||url.search)return;
 event.respondWith(caches.open(CACHE).then(async cache=>{
  const cached=await cache.match(url.pathname);if(cached)return cached;
  const response=await fetch(event.request);
  if(EMOJI.includes(url.pathname)&&response.ok)await cache.put(url.pathname,response.clone()).catch(()=>{});
  return response;
 }));
});
