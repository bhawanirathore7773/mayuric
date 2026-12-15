import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeOrigin, readEnvironment } from '../src/config.ts';
import { createApiClient } from '../src/api/client.ts';
import { parseEnvelope } from '../src/auth/envelope.ts';
const origin='https://staging.example.com';
test('environment is opt-in HTTPS with no credentials or path',()=>{
 assert.equal(normalizeOrigin(''),null);assert.equal(normalizeOrigin(origin+'/'),origin);
 for(const s of ['http://example.com','https://name:pass@example.com','https://example.com/api','https://example.com?x=1','https://127.0.0.1','https://localhost','https://example.com:8443']) assert.throws(()=>normalizeOrigin(s));
 assert.equal(readEnvironment('bad').origin,null);
});
test('session envelope binds account, origin and refresh credential',()=>{
 const raw=JSON.stringify({version:1,origin,accountId:'42',refreshToken:'a'.repeat(64)});
 assert.equal(parseEnvelope(raw,origin).accountId,'42');assert.equal(parseEnvelope(raw,'https://other.example.com'),null);
 assert.equal(parseEnvelope(raw.replace('42','0'),origin),null);assert.equal(parseEnvelope('{}',origin),null);
});
const json=()=>new Response(JSON.stringify({enabled:true}),{headers:{'content-type':'application/json'}});
test('existing API account headers, origin, no-store and allowlist',async()=>{
 const c=createApiClient(origin,async(url,init)=>{assert.equal(url,origin+'/api.php?a=p_config');assert.equal(init.headers['X-Posts-Account'],'42');assert.equal(init.headers['X-Mayuric-Account'],'42');assert.equal(init.redirect,'error');assert.equal(init.cache,'no-store');return json()},()=>({id:'42',generation:1}));
 assert.equal((await c.read('p_config')).enabled,true);
 await assert.rejects(c.read('p_config',{a:'logout'}));await assert.rejects(c.read('login'));
});
test('stale account response rejected; protected actions require a session',async()=>{
 let account={id:'42',generation:1};const c=createApiClient(origin,async()=>{account={id:'43',generation:2};return json()},()=>account);
 await assert.rejects(c.read('p_config'),/no longer current/);
 await assert.rejects(createApiClient(origin,async()=>json(),()=>null).read('p_config'),/Sign in required/);
});
test('aborted, HTML and non-success responses fail closed',async()=>{
 const s=()=>({id:'42',generation:1});
 const controller=new AbortController();controller.abort();
 await assert.rejects(createApiClient(origin,async()=>{throw Error('must not call')},s).read('p_config',{},controller.signal),/cancelled/);
 await assert.rejects(createApiClient(origin,async()=>new Response('<html>'),s).read('p_config'),/Invalid response/);
 await assert.rejects(createApiClient(origin,async()=>new Response('{}',{status:401}),s).read('p_config'),/Sign in required/);
});
