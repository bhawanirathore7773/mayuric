import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const ios=readFileSync(new URL('../modules/mayuric-media/ios/MayuricMediaModule.swift',import.meta.url),'utf8');
const android=readFileSync(new URL('../modules/mayuric-media/android/src/main/java/expo/modules/mayuricmedia/MayuricCameraActivity.kt',import.meta.url),'utf8');
test('Swift logical operators before prefix negation remain separated',()=>assert.doesNotMatch(ios,/\|\|!|&&!/));
test('Android permission override matches ComponentActivity signature',()=>{assert.match(android,/override fun onRequestPermissionsResult\(code:Int,permissions:Array<String>,results:IntArray\)/);assert.match(android,/super\.onRequestPermissionsResult\(code,permissions,results\)/)});

test('native camera controls and background cleanup remain connected',()=>{
 for(const pattern of [/switchCamera/,/videoZoomFactor/,/focusPointOfInterest/,/settings\.flashMode/,/didEnterBackgroundNotification/,/session\.stopRunning/])assert.match(ios,pattern);
 for(const pattern of [/LENS_FACING_FRONT/,/setZoomRatio/,/startFocusAndMetering/,/FLASH_MODE_ON/,/override fun onStop/,/provider\?\.unbindAll/])assert.match(android,pattern);
});
