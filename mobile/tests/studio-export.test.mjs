import test from 'node:test';
import assert from 'node:assert/strict';
import {addSources,emptyProject} from '../src/studio/model.ts';
import {updateEffects} from '../src/studio/effects.ts';
import {exportDescriptor,validExportResult,validExportHandle,validExportProgress} from '../src/studio/export.ts';
const account='42',handle='42_'+'b'.repeat(32),p=addSources(emptyProject(),[{handle:'42_'+'a'.repeat(32),durationMs:10000,bytes:1000}],account);
test('export descriptor is scoped, bounded, snapshots edits and requires clips',()=>{const x=updateEffects(p,{speed:2});const d=JSON.parse(exportDescriptor(x,account,handle));assert.equal(d.outputMs,5000);assert.equal(d.durationMs,10000);assert.equal(d.effects.speed,2);assert.deepEqual(d.layers,[]);assert.throws(()=>exportDescriptor(p,'43',handle));assert.throws(()=>exportDescriptor(emptyProject(),account,handle));assert.throws(()=>exportDescriptor(p,account,'42_../test'));assert(!JSON.stringify(d).includes('file://'))});
test('result rejects wrong owner, codec dimensions, duration and unsafe cover',()=>{const v={handle,bytes:100000,durationMs:5000,width:720,height:1280,cover:'data:image/jpeg;base64,YQ=='};assert(validExportResult(v,account,handle,5000));for(const patch of [{bytes:100000001},{durationMs:10000},{width:1280},{cover:'file://test'},{handle:'43_'+'b'.repeat(32)}])assert(!validExportResult({...v,...patch},account,handle,5000));assert(!validExportHandle('42','42_../test'));assert(!validExportProgress(NaN));assert(validExportProgress(100));assert(!validExportProgress(101))});
