'use strict';
// Full unminified shared bundle and deterministic gzip (level 9); no deployment.
const fs=require('node:fs'),path=require('node:path'),zlib=require('node:zlib'),assert=require('node:assert/strict');
const budgets={'posts.js':[480000,155000],'posts.css':[100000,30000],'reels.js':[12000,5000],'reels-studio.js':[56000,20000],'reels-viewer.js':[80000,30000],'reels.css':[40000,15000],'index.html':[370000,125000],'sw.js':[5000,2500]};
let rawTotal=0,gzipTotal=0;
for(const [name,[rawLimit,gzipLimit]] of Object.entries(budgets)){
 const source=fs.readFileSync(path.join(__dirname,'..',name)),raw=source.length,gzip=zlib.gzipSync(source,{level:9}).length;
 rawTotal+=raw;gzipTotal+=gzip;
 console.log('FRONTEND_ASSET '+JSON.stringify({name,raw,gzip,rawLimit,gzipLimit}));
 assert(raw<=rawLimit,name+' raw asset budget');assert(gzip<=gzipLimit,name+' gzip asset budget');
}
console.log('FRONTEND_ASSET_TOTAL '+JSON.stringify({raw:rawTotal,gzip:gzipTotal}));
assert(rawTotal<=955000,'shared frontend raw transfer budget');
assert(gzipTotal<=310000,'shared frontend gzip transfer budget');
const worker=fs.readFileSync(path.join(__dirname,'..','sw.js'),'utf8');
assert(!/addEventListener\s*\(\s*['"]fetch['"]/.test(worker),'private media must not be intercepted by worker');
assert(!/\bcaches\s*\./.test(worker),'no Cache Storage for private content');
console.log('PASS shared asset budgets and push-only service worker');
