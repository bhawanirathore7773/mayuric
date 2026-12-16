import React,{useEffect,useRef,useState} from 'react';
import {Pressable,ScrollView,Text,TextInput,View,StyleSheet} from 'react-native';
import type {createSession} from '../auth/session';
import {nativeAttemptKey,pickNativeImage,releaseNativeAsset} from '../api/nativeTransport';
import type {Theme} from '../theme';
import {readDraft,writeDraft,clearDraft,readOutbox,submitInteraction,clearOutbox} from './local';
import {publishPayload,receipt,type Draft,type Interaction} from './recovery';
type Props={session:ReturnType<typeof createSession>;origin:string;account:string;theme:Theme;onDone?:()=>void;onSessionLost:()=>void};
const msg=(e:unknown)=>e instanceof Error?e.message:'Request failed';
function Button({theme,label,onPress,disabled=false}:{theme:Theme;label:string;onPress:()=>void;disabled?:boolean}){return <Pressable accessibilityRole="button" disabled={disabled} accessibilityState={{disabled}} onPress={onPress} style={[styles.button,{borderColor:theme.line,opacity:disabled?.5:1}]}><Text style={{color:theme.text,fontWeight:'600'}}>{label}</Text></Pressable>}
export function Composer({session,origin,account,theme,onDone,onSessionLost}:Props){
 const [caption,setCaption]=useState(''),[audience,setAudience]=useState<0|1|2>(1),[handle,setHandle]=useState(''),[draft,setDraft]=useState<Draft|null>(null),[busy,setBusy]=useState(true),[error,setError]=useState(''),[status,setStatus]=useState('');
 const active=useRef(true),lock=useRef(false),selected=useRef('');
 useEffect(()=>{active.current=true;readDraft(origin,account).then(d=>{if(!active.current)return;if(d){setDraft(d);setCaption(d.caption);setAudience(d.audience);setHandle(d.handle);setStatus('Saved publish attempt. Retry or cancel.')}}).catch(e=>{if(active.current)setError(msg(e))}).finally(()=>{if(active.current)setBusy(false)});return()=>{active.current=false;if(selected.current&&!lock.current)releaseNativeAsset('image',selected.current)}},[origin,account]);
 const fail=(e:unknown)=>{if(active.current)setError(msg(e));if(!session.snapshot())onSessionLost()};
 async function select(){
  if(lock.current||draft)return;lock.current=true;setBusy(true);setError('');
  const generation=session.snapshot()?.generation;
  try{const next=await pickNativeImage(account);if(!next)return;if(!active.current||session.snapshot()?.generation!==generation){releaseNativeAsset('image',next);return}if(selected.current)releaseNativeAsset('image',selected.current);selected.current=next;setHandle(next)}catch(e){fail(e)}finally{lock.current=false;if(active.current)setBusy(false)}
 }
 async function publish(){
  if(lock.current||(!caption.trim()&&!handle))return;lock.current=true;setBusy(true);setError('');
  try{
   const flag=await session.read('m_feed_status');if(flag.enabled!==true)throw Error('Native Posts are disabled');
   let d=draft;
   if(!d){d={clientKey:await nativeAttemptKey(),caption:caption.trim(),audience,handle,attempt:handle?await nativeAttemptKey():'',staged:false};await writeDraft(session,origin,account,d);selected.current='';if(active.current)setDraft(d)}
   setStatus('Checking publish receipt…');
   const current=receipt(await session.read('p_publish_status',{client_key:d.clientKey}));
   if(current.state==='cancelled')throw Error('This attempt was cancelled. Use Cancel / clear to start again.');
   if(!current.done){
    if(d.handle&&!d.staged){
     if(active.current)setStatus('Uploading image…');
     const uploaded=await session.write('p_up',{attempt:d.attempt,handle:d.handle});
     if(uploaded.token!==d.attempt)throw Error('Upload receipt mismatch');
     d={...d,staged:true};await writeDraft(session,origin,account,d);if(active.current)setDraft(d);
    }
    if(active.current)setStatus('Publishing…');
    await session.write('p_create',publishPayload(d));
    const verified=receipt(await session.read('p_publish_status',{client_key:d.clientKey}));if(!verified.done)throw Error('Publish not confirmed. Retry safely.');
   }
   await clearDraft(session,account);if(d.handle)releaseNativeAsset('image',d.handle);
   if(active.current){setDraft(null);setCaption('');setHandle('');setStatus('Published or already committed.');onDone?.()}
  }catch(e){fail(e)}finally{lock.current=false;if(active.current)setBusy(false)}
 }
 async function cancel(){
  if(lock.current)return;lock.current=true;setBusy(true);setError('');
  try{if(draft){const state=receipt(await session.write('p_publish_cancel',{client_key:draft.clientKey}));await clearDraft(session,account);if(draft.handle)releaseNativeAsset('image',draft.handle);if(active.current)setStatus(state.done?'The post was already committed. Open your profile to manage it.':'Publish attempt cancelled.')}
   else if(selected.current){releaseNativeAsset('image',selected.current);selected.current=''}
   if(active.current){setDraft(null);setCaption('');setHandle('')}
  }catch(e){fail(e)}finally{lock.current=false;if(active.current)setBusy(false)}
 }
 return <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
  <Text accessibilityRole="header" style={[styles.title,{color:theme.text}]}>Create post</Text>
  <Text style={{color:theme.muted}}>Text or one JPEG, PNG or WebP image up to 5 MB. Video publishing and full gallery are not enabled here.</Text>
  <TextInput accessibilityLabel="Post caption" value={caption} maxLength={1000} editable={!busy&&!draft} multiline placeholder="Write a caption…" placeholderTextColor={theme.muted} onChangeText={setCaption} style={[styles.input,{color:theme.text,borderColor:theme.line}]}/>
  <Button theme={theme} label={handle?'Replace selected image':'Choose image from Files'} onPress={()=>{void select()}} disabled={busy||!!draft}/>
  {!!handle&&<Text style={{color:theme.text}}>{draft?.staged?'Image uploaded':'Image selected'}</Text>}
  <Text style={{color:theme.text,fontWeight:'600'}}>Audience</Text>
  {([['Public',0],['Followers',1],['Close friends',2]] as const).map(([label,value])=><Button key={value} theme={theme} label={(audience===value?'✓ ':'')+label} disabled={busy||!!draft} onPress={()=>setAudience(value)}/>)}
  <Button theme={theme} label={busy?'Working…':draft?'Retry publish':'Publish'} disabled={busy||(!caption.trim()&&!handle)} onPress={()=>{void publish()}}/>
  <Button theme={theme} label="Cancel / clear" disabled={busy} onPress={()=>{void cancel()}}/>
  {!!status&&<Text accessibilityRole="summary" style={{color:theme.muted}}>{status}</Text>}
  {!!error&&<Text accessibilityRole="alert" style={{color:theme.text}}>{error}</Text>}
 </ScrollView>
}
export function Outbox({session,origin,account,theme,onSessionLost}:Props){
 const [item,setItem]=useState<Interaction|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const refresh=()=>readOutbox(origin,account).then(setItem).catch(e=>setError(msg(e)));
 useEffect(()=>{void refresh()},[origin,account]);
 async function retry(){if(!item||busy)return;setBusy(true);setError('');try{await submitInteraction(session,origin,account,item);await refresh()}catch(e){setError(msg(e));if(!session.snapshot())onSessionLost()}finally{setBusy(false)}}
 return <View style={styles.content}><Text style={[styles.title,{color:theme.text}]}>Pending interaction</Text>
  <Text style={{color:theme.muted}}>{item?'A '+item.action+' request is pending. Retry sends the same desired state or comment attempt key.':'No saved interaction.'}</Text>
  {item&&<><Button theme={theme} label="Retry pending request" disabled={busy} onPress={()=>{void retry()}}/><Button theme={theme} label="Discard local attempt (server may already have applied it)" disabled={busy} onPress={()=>{void clearOutbox(session,account).then(refresh).catch(e=>setError(msg(e)))}}/></>}
  <Button theme={theme} label="Refresh pending status" disabled={busy} onPress={()=>{void refresh()}}/>{!!error&&<Text accessibilityRole="alert" style={{color:theme.text}}>{error}</Text>}
 </View>
}
const styles=StyleSheet.create({content:{padding:16,gap:12},title:{fontSize:21,fontWeight:'700'},button:{minHeight:48,borderWidth:1,borderRadius:10,padding:12,justifyContent:'center'},input:{minHeight:100,borderWidth:1,borderRadius:10,padding:12,textAlignVertical:'top'}});
