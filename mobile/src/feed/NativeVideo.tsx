import React,{useEffect,useState} from 'react';
import {requireNativeView} from 'expo';
import {StyleSheet,Text,View,type ViewStyle} from 'react-native';
import type {createSession} from '../auth/session';
import {releaseNativeAsset} from '../api/nativeTransport';
import {mediaParams} from './model';
type NativeProps={handle:string;style?:ViewStyle};
let component:React.ComponentType<NativeProps>|null=null;
function getView(){if(!component)component=requireNativeView<NativeProps>('MayuricMedia');return component}
export function NativeVideo({session,account,pk,pos,onSessionLost}:{session:ReturnType<typeof createSession>;account:string;pk:string;pos:number;onSessionLost:()=>void}){
 const [handle,setHandle]=useState(''),[error,setError]=useState('');
 useEffect(()=>{
  const abort=new AbortController();let received='';
  session.read('p_media',{...mediaParams(pk,pos,account),v:'feed'},abort.signal).then(r=>{
   if(typeof r.videoHandle!=='string')throw Error('Video unavailable');
   received=r.videoHandle;if(abort.signal.aborted)releaseNativeAsset('video',received);else setHandle(received)
  }).catch(()=>{if(!abort.signal.aborted){setError('Video unavailable or too large.');if(!session.snapshot())onSessionLost()}});
  return()=>{abort.abort();if(received)releaseNativeAsset('video',received)};
 },[session,account,pk,pos,onSessionLost]);
 if(!handle)return <View style={styles.root}><Text style={styles.text}>{error||'Downloading authorized video…'}</Text></View>;
 try{const Player=getView();return <Player handle={handle} style={styles.root}/>}catch{return <View style={styles.root}><Text style={styles.text}>Rebuild the native development client to play video.</Text></View>}
}
const styles=StyleSheet.create({root:{width:'100%',height:'100%',backgroundColor:'#000',alignItems:'center',justifyContent:'center'},text:{color:'#fff'}});
