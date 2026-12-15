import test from 'node:test';
import assert from 'node:assert/strict';
import {post,page,mergePage,mediaParams,commentPayload,profile,comments,swipeIndex} from '../src/feed/model.ts';
const raw={pk:'AbCd1234567',username:'alice',name:'Alice',caption:'Hello',sensitive:'0',reaction:0,like_c:null,cmt_c:'2',media:[{pos:'0',kind:'0',alt:'one'},{pos:'1',kind:'1',alt:'two'}]};
test('card contract preserves hidden likes and ordered media',()=>{const p=post(raw);assert.equal(p.likeCount,null);assert.equal(p.media.length,2);assert.equal(p.commentCount,2);assert.equal(p.media[1].kind,1)});
test('sensitive posts do not expose caption or media in UI model',()=>{const p=post({...raw,sensitive:1});assert.equal(p.caption,'');assert.deepEqual(p.media,[])});
test('pagination deduplicates stable post keys and validates bounds',()=>{const p=page({items:[raw],cursor:'123:AbCd1234567'});assert.equal(mergePage(p.items,p.items).length,1);assert.throws(()=>page({items:Array(13).fill(raw),cursor:null}));assert.throws(()=>post({...raw,media:[raw.media[0],raw.media[0]]}))});
test('media requests are account bound and thumbnail only',()=>{assert.deepEqual(mediaParams(raw.pk,1,'42'),{pk:raw.pk,pos:'1',v:'thumb',account:'42'});assert.throws(()=>mediaParams('../bad',0,'42'));assert.throws(()=>mediaParams(raw.pk,10,'42'))});
test('comment key and desired profile state contracts',()=>{assert.equal(commentPayload(raw.pk,' hi ','a'.repeat(32)).body,'hi');assert.throws(()=>commentPayload(raw.pk,'hi','bad'));assert.equal(profile({id:'4',username:'alice',name:'Alice',rel:1,followers:0,following:0,can_view:0,blocked:0}).canView,false);assert.equal(comments({items:[{id:1,username:'alice',body:'private voice file',voice:true}],before:null}).items[0].body,'Voice comment')});

test('swipe clamps boundaries and ignores vertical movement',()=>{assert.equal(swipeIndex(0,3,-80,5),1);assert.equal(swipeIndex(2,3,-100,0),2);assert.equal(swipeIndex(1,3,60,100),1);assert.equal(swipeIndex(0,3,80,0),0)});
test('nested comment preserves exact parent identifier',()=>{assert.equal(commentPayload(raw.pk,'reply','a'.repeat(32),'9007199254740993').parent,'9007199254740993');assert.throws(()=>commentPayload(raw.pk,'reply','a'.repeat(32),'-1'))});
