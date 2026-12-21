import React,{useEffect,useRef,useState} from 'react';
import {Image,Pressable,ScrollView,StyleSheet,Text,TextInput,View} from 'react-native';
import type {createSession} from '../auth/session';
import type {Theme} from '../theme';
import {getLibraryPermission,nativeAttemptKey,pickNativeGallery,captureNativePhoto,captureNativeVideo,nativeGalleryThumbnail,releaseNativeAsset} from '../api/nativeTransport';
import {readGalleryDraft,writeGalleryDraft,clearGalleryDraft} from '../publish/local';
import {receipt} from '../publish/recovery';
import {galleryPayload,validAssets,type GalleryAsset,type GalleryDraft} from './model';
import {stageGalleryItem} from './upload';
import {LibraryBrowser} from './LibraryBrowser';
type Props={session:ReturnType<typeof createSession>;origin:string;account:string;theme:Theme;onDone:()=>void;onSessionLost:()=>void};
let running=false;
const errorText=(e:unknown)=>e instanceof Error?e.message:'Request failed';
function Button({theme,label,onPress,disabled=false}:{theme:Theme;label:string;onPress:()=>void;disabled?:boolean}){
 return <Pressable accessibilityRole="button" accessibilityState={{disabled}} disabled={disabled} onPress={onPress} style={[styles.button,{borderColor:theme.line,opacity:disabled?.5:1}]}><Text style={{color:theme.text,fontWeight:'600'}}>{label}</Text></Pressable>
}
function Tile({asset,account,theme}:{asset:GalleryAsset;account:string;theme:Theme}){
 const [uri,setUri]=useState('');
 useEffect(()=>{let live=true;setUri('');nativeGalleryThumbnail(account,asset).then(v=>{if(live)setUri(v)}).catch(()=>{});return()=>{live=false}},[account,asset.handle]);
 return <View style={[styles.tile,{backgroundColor:theme.surface}]}>
  {uri?<Image accessibilityLabel={asset.kind==='source'?'Selected video thumbnail':'Selected image thumbnail'} source={{uri}} resizeMode="contain" style={styles.thumb}/>:<Text style={{color:theme.muted}}>Preview unavailable</Text>}
  <Text style={{color:theme.text}}>{asset.kind==='source'?'Video':'Photo'} · {(asset.bytes/1000000).toFixed(1)} MB</Text>
 </View>
}
export function GalleryComposer({session,origin,account,theme,onDone,onSessionLost}:Props){
 const [libraryOpen,setLibraryOpen]=useState(false);
 const libraryGeneration=useRef<number|undefined>(undefined);
 const [items,setItems]=useState<GalleryAsset[]>([]),[caption,setCaption]=useState(''),[audience,setAudience]=useState<0|1|2>(1),[draft,setDraft]=useState<GalleryDraft|null>(null),[enabled,setEnabled]=useState(false),[busy,setBusy]=useState(true),[status,setStatus]=useState(''),[error,setError]=useState('');
 const active=useRef(true),controller=useRef<AbortController|null>(null),unsaved=useRef<GalleryAsset[]>([]),lock=useRef(false);
 useEffect(()=>{
  active.current=true;
  let current=true;
  const abort=new AbortController();controller.current=abort;
  Promise.all([session.read('p_config',{},abort.signal),readGalleryDraft(session,origin,account)]).then(([cfg,saved])=>{
   if(!current||!active.current)return;setEnabled(cfg.enabled===true&&cfg.native_gallery===true);
   // Never request permission, or replace a recovered draft, on entry.
   if(!saved&&cfg.enabled===true&&cfg.native_gallery===true&&!unsaved.current.length){
    const generation=session.snapshot()?.generation;
    void getLibraryPermission().then(access=>{
     if(!current||!active.current||lock.current||unsaved.current.length||!generation||session.snapshot()?.generation!==generation)return;
     if(access==='full'||access==='limited'){libraryGeneration.current=generation;setLibraryOpen(true)}
    }).catch(()=>{})
   }
   if(saved){setDraft(saved);setCaption(saved.caption);setAudience(saved.audience);setItems(saved.items);setStatus('Saved upload attempt. Retry to resume from server status.')}
  }).catch(e=>{if(active.current)setError(errorText(e));if(!session.snapshot())onSessionLost()}).finally(()=>{if(active.current)setBusy(false)});
  return()=>{current=false;active.current=false;controller.current?.abort();for(const item of unsaved.current)releaseNativeAsset(item.kind,item.handle);unsaved.current=[]};
 },[session,origin,account,onSessionLost]);
 function fail(e:unknown){if(active.current)setError(errorText(e));if(!session.snapshot())onSessionLost()}
 async function choose(){
  if(lock.current||draft||!enabled)return;lock.current=true;setBusy(true);setError('');
  const gen=session.snapshot()?.generation;
  try{
   const assets=await pickNativeGallery(account);
   if(!active.current||session.snapshot()?.generation!==gen){for(const x of assets)releaseNativeAsset(x.kind,x.handle);return}
   if(assets.length){for(const x of unsaved.current)releaseNativeAsset(x.kind,x.handle);unsaved.current=assets;setItems(assets)}
  }catch(e){fail(e)}finally{lock.current=false;if(active.current)setBusy(false)}
 }
 async function capture(video=false){
  if(lock.current||draft||!enabled||items.length>=5)return;
  lock.current=true;setBusy(true);setError('');const gen=session.snapshot()?.generation;
  try{
   const item=await (video?captureNativeVideo(account):captureNativePhoto(account));if(!item)return;
   if(!active.current||session.snapshot()?.generation!==gen){releaseNativeAsset(item.kind,item.handle);return}
   const next=[...unsaved.current,item];if(!validAssets(next,account)){releaseNativeAsset(item.kind,item.handle);throw Error('Selection exceeds gallery limits')}
   unsaved.current=next;setItems(next)
  }catch(e){fail(e)}finally{lock.current=false;if(active.current)setBusy(false)}
 }
 function remove(handle:string){if(draft||lock.current)return;const item=unsaved.current.find(x=>x.handle===handle);if(item)releaseNativeAsset(item.kind,item.handle);unsaved.current=unsaved.current.filter(x=>x.handle!==handle);setItems(unsaved.current)}
 async function publish(){
  if(lock.current||running||!items.length||!enabled)return;running=true;lock.current=true;setBusy(true);setError('');
  const abort=new AbortController();controller.current=abort;const gen=session.snapshot()?.generation;
  const check=()=>{if(abort.signal.aborted||!active.current||session.snapshot()?.generation!==gen)throw Error('Upload paused')};
  try{
   const cfg=await session.read('p_config',{},abort.signal);if(cfg.native_gallery!==true||cfg.enabled!==true)throw Error('Gallery publishing disabled');
   const chunkSize=Number(cfg.chunk_bytes);let d=draft;
   if(!d){
    const selected=await Promise.all(items.map(async item=>({...item,token:await nativeAttemptKey(),staged:false})));
    d={key:await nativeAttemptKey(),caption:caption.trim(),audience,items:selected};
    check();const ownership=unsaved.current;unsaved.current=[];
    try{await writeGalleryDraft(session,origin,account,d)}catch(e){if(active.current)unsaved.current=ownership;else for(const item of ownership)releaseNativeAsset(item.kind,item.handle);throw e}
    check();setDraft(d)
   }
   check();const state=receipt(await session.read('p_publish_status',{client_key:d.key},abort.signal));
   if(state.state==='cancelled')throw Error('Attempt cancelled. Clear it before starting again.');
   if(!state.done){
    for(let i=0;i<d.items.length;i++){
     check();const item=d.items[i]!;
     await stageGalleryItem(session,item,chunkSize,(n,total)=>{if(active.current)setStatus('Uploading '+(i+1)+'/'+d!.items.length+' · '+Math.floor(n*100/total)+'%')},abort.signal);
     check();d={...d,items:d.items.map((x,j)=>j===i?{...x,staged:true}:x)};await writeGalleryDraft(session,origin,account,d);check();setDraft(d)
    }
    setStatus('Publishing…');await session.write('p_create',galleryPayload(d),abort.signal);
    const confirmed=receipt(await session.read('p_publish_status',{client_key:d.key},abort.signal));if(!confirmed.done)throw Error('Publish unconfirmed. Retry safely.')
   }
   check();await clearGalleryDraft(session,origin,account,d.key);for(const x of d.items)releaseNativeAsset(x.kind,x.handle);
   if(active.current){setDraft(null);setItems([]);setCaption('');setStatus('Published or already committed.');onDone()}
  }catch(e){if(!abort.signal.aborted)fail(e)}finally{running=false;lock.current=false;if(active.current)setBusy(false)}
 }
 async function cancel(){
  if(lock.current||running)return;running=true;lock.current=true;setBusy(true);setError('');
  try{
   if(draft){
    const state=receipt(await session.write('p_publish_cancel',{client_key:draft.key}));
    if(!state.done)for(const item of draft.items)if(item.kind==='source'&&!item.staged)await session.write('p_chunk_cancel',{token:item.token});
    await clearGalleryDraft(session,origin,account,draft.key);
    for(const x of draft.items)releaseNativeAsset(x.kind,x.handle);
    if(active.current)setStatus(state.done?'Post already committed. Manage it from your profile.':'Attempt cancelled.')
   }else{for(const x of unsaved.current)releaseNativeAsset(x.kind,x.handle);unsaved.current=[]}
   if(active.current){setDraft(null);setItems([]);setCaption('')}
  }catch(e){fail(e)}finally{running=false;lock.current=false;if(active.current)setBusy(false)}
 }
 if(libraryOpen)return <LibraryBrowser account={account} theme={theme} onCancel={()=>setLibraryOpen(false)} onSelected={assets=>{
  if(!active.current||session.snapshot()?.generation!==libraryGeneration.current){for(const x of assets)releaseNativeAsset(x.kind,x.handle);setLibraryOpen(false);return}
  for(const x of unsaved.current)releaseNativeAsset(x.kind,x.handle);unsaved.current=assets;setItems(assets);setLibraryOpen(false);
 }}/>;
 return <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
  <Text accessibilityRole="header" style={[styles.title,{color:theme.text}]}>Gallery post</Text>
  <Text style={{color:theme.muted}}>Choose up to five JPEG, PNG, WebP photos or MP4 clips. Images ≤5 MB, videos ≤24 MB and 2 minutes, 50 MB total. Only selected files are copied into the app.</Text>
  {!enabled&&!busy&&<Text style={{color:theme.muted}}>Gallery publishing is disabled on this server.</Text>}
  <Button theme={theme} label="Browse device library" onPress={()=>{libraryGeneration.current=session.snapshot()?.generation;setLibraryOpen(true)}} disabled={busy||!!draft||!enabled}/>
  <Button theme={theme} label="Choose photos and videos (system picker)" onPress={()=>{void choose()}} disabled={busy||!!draft||!enabled}/>
  <Button theme={theme} label="Take photo with camera" disabled={busy||!!draft||!enabled||items.length>=5} onPress={()=>{void capture()}}/>
  <Button theme={theme} label="Record video with camera" disabled={busy||!!draft||!enabled||items.length>=5} onPress={()=>{void capture(true)}}/>
  <View style={styles.grid}>{items.map((item,i)=><View key={item.handle} style={styles.item}><Tile asset={item} account={account} theme={theme}/><Text style={{color:theme.muted}}>{i+1}. {draft?.items[i]?.staged?'Uploaded':'Selected'}</Text>{!draft&&<Button theme={theme} label="Remove" disabled={busy} onPress={()=>remove(item.handle)}/>}</View>)}</View>
  <TextInput accessibilityLabel="Gallery post caption" value={caption} editable={!draft&&!busy} onChangeText={setCaption} maxLength={1000} multiline placeholder="Write a caption…" placeholderTextColor={theme.muted} style={[styles.input,{color:theme.text,borderColor:theme.line}]}/>
  <Text style={{color:theme.text,fontWeight:'600'}}>Audience</Text>
  {([['Public',0],['Followers',1],['Close friends',2]] as const).map(([label,value])=><Button key={value} theme={theme} label={(audience===value?'✓ ':'')+label} disabled={busy||!!draft} onPress={()=>setAudience(value)}/>)}
  <Button theme={theme} label={busy?'Working…':draft?'Resume upload and publish':'Upload and publish'} disabled={busy||!items.length||!enabled} onPress={()=>{void publish()}}/>
  {busy&&draft&&<Button theme={theme} label="Pause upload" onPress={()=>controller.current?.abort()}/>}
  <Button theme={theme} label="Cancel / clear" disabled={busy} onPress={()=>{void cancel()}}/>
  {!!status&&<Text accessibilityRole="summary" style={{color:theme.muted}}>{status}</Text>}
  {!!error&&<Text accessibilityRole="alert" style={{color:theme.text}}>{error}</Text>}
 </ScrollView>
}
const styles=StyleSheet.create({content:{padding:16,gap:12},title:{fontSize:22,fontWeight:'700'},button:{minHeight:44,borderWidth:1,borderRadius:10,padding:10,justifyContent:'center'},grid:{flexDirection:'row',flexWrap:'wrap',gap:10},item:{width:'47%',gap:4},tile:{padding:4,gap:4},thumb:{aspectRatio:1,width:'100%'},input:{borderWidth:1,borderRadius:10,minHeight:80,padding:10,textAlignVertical:'top'}});
