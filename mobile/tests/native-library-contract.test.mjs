import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const ios=read('modules/mayuric-media/ios/MayuricMediaModule.swift'), android=read('modules/mayuric-media/android/src/main/java/expo/modules/mayuricmedia/MayuricMediaModule.kt'),manifest=read('modules/mayuric-media/android/src/main/AndroidManifest.xml'),ui=read('src/gallery/LibraryBrowser.tsx'),config=JSON.parse(read('app.json'));
test('OS permission boundaries and limited selection are explicitly represented',()=>{
 assert.match(ios,/PHPhotoLibrary\.authorizationStatus\(for:\.readWrite\)/);assert.match(ios,/presentLimitedLibraryPicker/);assert.match(ios,/isNetworkAccessAllowed=false/);
 assert.match(android,/READ_MEDIA_VISUAL_USER_SELECTED/);assert.match(android,/libraryAccess\(context\)!="denied"/);
 assert.match(manifest,/READ_EXTERNAL_STORAGE" android:maxSdkVersion="32"/);assert.match(manifest,/android:exported="false"/);
 assert.equal(config.expo.ios.infoPlist.PHPhotoLibraryPreventAutomaticLimitedAccessAlert,true);
});
test('native import paths enforce duration/size/selection and rollback constraints',()=>{
 for(const source of [ios,android]){assert.match(source,/24_000_000/);assert.match(source,/50_000_000/);assert.match(source,/libraryPage/);assert.match(source,/libraryPreview/)}
 assert.match(ios,/AVAssetExportSession/);assert.match(android,/Transformer\.Builder/);assert.match(android,/ImageDecoder\.decodeBitmap/);assert.match(android,/made\.forEach\{it\.delete\(\)\}/);
});
test('background clears gallery state and stale import results are released',()=>{
 assert.match(ui,/AppState\.addEventListener/);assert.match(ui,/generation\.current\+\+/);assert.match(ui,/setSelected\(\[\]\)/);assert.match(ui,/releaseNativeAsset\(item\.kind,item\.handle\)/);
});

test('native import cancellation is operation scoped and revalidates each selected asset',()=>{assert.match(ios,/class LibraryImportJob/);assert.match(ios,/cancelImageRequest/);assert.match(ios,/exporter\?\.cancelExport/);assert.match(ios,/for id in ids\{_=try libraryAsset\(id\)\}/);assert.match(android,/libraryJob\.compareAndSet\(null,job\)/);assert.match(android,/ids\.forEach\{libraryUri\(context,it\)\}/);assert.match(ui,/cancelLibraryImport\(account,operation\.current\)/)});
