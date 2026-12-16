import React,{useEffect,useRef,useState} from 'react';
import {AppState,Image,Pressable,ScrollView,StyleSheet,Text,TextInput,View} from 'react-native';
import type {createSession} from '../auth/session';
import type {Theme} from '../theme';
import {nativeAttemptKey} from '../api/nativeTransport';
import {readReelPublishDraft,writeReelPublishDraft,clearReelPublishDraft} from '../publish/local';
import {preparePublishMedia,inspectPublishMedia,releasePublishMedia,purgePublishMedia} from './native';
import {publishableExport,validCaption,type ReelPublishDraft} from './publishModel';
import {publishReel,cancelReel} from './publishPipeline';
import type {ExportResult} from './export';
type Props={session:ReturnType<typeof createSession>;account:string;origin:string;theme:Theme;rendered:ExportResult|null;onClose:()=>void;onSessionLost:()=>void;onPublished:()=>void};
let activeAttempt=false;
function Button({theme,label,disabled=false,selected=false,onPress}:{theme:Theme;label:string;disabled?:boolean;selected?:boolean;onPress:()=>void}){
 return <Pressable accessibilityRole="button" accessibilityState={{disabled,selected}} disabled={disabled} onPress={onPress} style={[styles.button,{borderColor:theme.line,opacity:disabled?.5:1}]}><Text style={{color:theme.text,fontWeight:'600'}}>{label}</Text></Pressable>
}
const message=(e:unknown)=>e instanceof Error?e.message:'Publishing failed';
export function ReelPublisher({session,account,origin,theme,rendered,onClose,onSessionLost,onPublished}:Props){
 const [draft,setDraft]=useState<ReelPublishDraft|null>(null),[caption,setCaption]=useState(''),[audience,setAudience]=useState<0|1|2>(1),[busy,setBusy]=useState(true),[ready,setReady]=useState(false),[uploading,setUploading]=useState(false),[percent,setPercent]=useState(0),[status,setStatus]=useState(''),[error,setError]=useState(''),[finished,setFinished]=useState(false);
 const active=useRef(true),lock=useRef(false),controller=useRef<AbortController|null>(null),pending=useRef<ReelPublishDraft|null>(null),generation=useRef(session.snapshot()?.generation);
 const valid=()=>{const current=session.snapshot();return !!current&&current.id===account&&current.generation===generation.current};
 function check(signal?:AbortSignal){if(!active.current||!valid()||signal?.aborted||AppState.currentState!=='active')throw Error('Publishing paused')}
 function adopt(value:ReelPublishDraft|null){pending.current=value;if(active.current){setDraft(value);if(value){setCaption(value.caption);setAudience(value.audience)}}}
 function fail(e:unknown){if(active.current)setError(message(e));if(!valid())onSessionLost()}
 async function load(){
  setBusy(true);setReady(false);setError('');
  try{const value=await readReelPublishDraft(session,origin,account);if(!active.current||!valid())return;adopt(value);setReady(true);if(value)setStatus('Saved Reel attempt. Resume to check the server and continue.')}
  catch(e){fail(e)}finally{if(active.current)setBusy(false)}
 }
 useEffect(()=>{
  active.current=true;void load();
  const sub=AppState.addEventListener('change',s=>{if(s!=='active')controller.current?.abort()});
  return()=>{active.current=false;controller.current?.abort();sub.remove()};
 },[session,origin,account]);
 async function prepare(signal:AbortSignal){
  const existing=await readReelPublishDraft(session,origin,account);check(signal);
  if(existing){adopt(existing);return existing}
  if(!rendered||!publishableExport(rendered,account))throw Error('Render a video up to 24 MB and 120 seconds');
  if(!validCaption(caption.trim()))throw Error('Caption exceeds allowed text, hashtag, mention or link limits');
  // A missing metadata record cannot safely reuse an orphan bundle with an unknown attempt key.
  await purgePublishMedia();check(signal);
  let copied=false;
  try{
   const media=await preparePublishMedia(account,rendered);copied=true;check(signal);
   const key=await nativeAttemptKey(),token=await nativeAttemptKey();check(signal);
   const value:ReelPublishDraft={version:1,key,token,caption:caption.trim(),audience,media,created:Date.now()};
   // Persist the immutable attempt and both opaque keys before any network mutation.
   await writeReelPublishDraft(session,origin,account,value);adopt(value);check(signal);return value
  }catch(e){
   // On uncertain storage failure leave the bundle intact; only remove a confirmed orphan.
   if(copied&&valid()){try{const saved=await readReelPublishDraft(session,origin,account);if(saved)adopt(saved);else await releasePublishMedia(account,rendered.handle)}catch{}}
   else if(!valid())await releasePublishMedia(account,rendered.handle).catch(()=>{});
   throw e
  }
 }
 async function complete(value:ReelPublishDraft,label:string,committed:boolean){
  await clearReelPublishDraft(session,origin,account,value.key);
  await releasePublishMedia(account,value.media.handle).catch(()=>{});
  adopt(null);if(active.current){setStatus(label);setPercent(committed?100:0);setFinished(true);if(committed)onPublished()}
 }
 async function run(mode:'save'|'publish'|'cancel'){
  if(!ready||lock.current||activeAttempt||!valid()||finished)return;
  if(mode==='cancel'&&!pending.current)return;
  activeAttempt=true;lock.current=true;setBusy(true);setUploading(mode==='publish');setError('');
  const abort=new AbortController();controller.current=abort;
  try{
   check(abort.signal);
   const value=mode==='cancel'?pending.current!:pending.current??await prepare(abort.signal);check(abort.signal);
   if(mode==='save'){setStatus('Publishing draft saved privately on this device.');return}
   if(mode==='cancel'){
    const result=await cancelReel(session,value,abort.signal);check(abort.signal);
    await complete(value,result.done?'Already published: '+result.pk+'. Manage it from your profile.':'Publishing attempt cancelled.',result.done);return
   }
   const pk=await publishReel(session,value,()=>inspectPublishMedia(account,value.media.handle),(n,label)=>{if(active.current){setPercent(n);setStatus(label)}},abort.signal);
   check(abort.signal);await complete(value,'Reel published · '+pk,true)
  }catch(e){if(abort.signal.aborted){if(active.current)setStatus('Paused. Resume the saved attempt when online.')}else fail(e)}
  finally{activeAttempt=false;lock.current=false;controller.current=null;if(active.current){setBusy(false);setUploading(false)}}
 }
 const eligible=!!rendered&&publishableExport(rendered,account),canStart=ready&&!busy&&!finished&&(!!draft||eligible&&validCaption(caption.trim()));
 const media=draft?.media??rendered;
 return <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
  <Text accessibilityRole="header" style={[styles.title,{color:theme.text}]}>Publish Reel</Text>
  <Button theme={theme} label="Back to Studio" disabled={busy} onPress={onClose}/>
  {rendered&&!draft&&<Image accessibilityLabel="Selected rendered cover" source={{uri:rendered.cover}} style={styles.cover} resizeMode="contain"/>}
  {media&&<Text style={{color:theme.text}}>{(media.bytes/1000000).toFixed(2)} MB · {(media.durationMs/1000).toFixed(2)} seconds</Text>}
  {!draft&&!eligible&&!finished&&<Text style={{color:theme.muted}}>A validated MP4 up to 24 MB and 120 seconds is required. Return to Studio to render a shorter or smaller video.</Text>}
  {!finished&&<>
   <TextInput accessibilityLabel="Reel caption and hashtags" value={caption} onChangeText={setCaption} editable={ready&&!busy&&!draft} maxLength={1000} multiline placeholder="Write a caption and #hashtags…" placeholderTextColor={theme.muted} style={[styles.input,{color:theme.text,borderColor:theme.line}]}/>
   <Text style={{color:theme.muted}}>{[...caption].length}/1000 characters · up to 30 hashtags</Text>
   <Text style={{color:theme.text,fontWeight:'700'}}>Audience</Text>
   {([['Public',0],['Followers',1],['Close friends',2]] as const).map(([label,value])=><Button key={value} theme={theme} selected={audience===value} label={(audience===value?'✓ ':'')+label} disabled={busy||!!draft||!ready} onPress={()=>setAudience(value)}/>)}
   <Text style={{color:theme.muted}}>The saved attempt locks caption, audience, video and cover to prevent duplicates. Resume uses the same server keys. Cancelling cannot undo a Reel already published.</Text>
   {!draft&&<Button theme={theme} label="Save publishing draft" disabled={!canStart} onPress={()=>{void run('save')}}/>}
   <Button theme={theme} label={draft?'Resume upload and publish':'Upload and publish Reel'} disabled={!canStart} onPress={()=>{void run('publish')}}/>
   {uploading&&<><Text accessibilityRole="progressbar" accessibilityValue={{min:0,max:100,now:percent}} style={{color:theme.text}}>{percent}%</Text><View style={{height:6,borderRadius:4,backgroundColor:theme.line}}><View style={{height:6,width:`${percent}%` as const,backgroundColor:theme.accent,borderRadius:4}}/></View><Button theme={theme} label="Pause upload" onPress={()=>controller.current?.abort()}/></>}
   {!!draft&&<Button theme={theme} label="Cancel publishing attempt" disabled={busy} onPress={()=>{void run('cancel')}}/>}
  </>}
  {!ready&&!busy&&<Button theme={theme} label="Retry saved draft recovery" onPress={()=>{void load()}}/>}
  {!!status&&<Text accessibilityLiveRegion="polite" accessibilityRole="summary" style={{color:theme.text}}>{status}</Text>}
  {!!error&&<Text accessibilityRole="alert" style={{color:theme.text}}>{error}</Text>}
 </ScrollView>
}
const styles=StyleSheet.create({content:{padding:16,gap:12},title:{fontSize:22,fontWeight:'700'},button:{minHeight:44,borderWidth:1,borderRadius:8,padding:10,justifyContent:'center'},cover:{width:108,height:192,borderRadius:8},input:{borderWidth:1,borderRadius:8,minHeight:90,padding:10,textAlignVertical:'top'}});
