import React,{useEffect,useRef,useState} from 'react';
import {requireNativeView} from 'expo';
import {AppState,BackHandler,Image,Pressable,ScrollView,StyleSheet,Text,TextInput,View,type ViewStyle,type NativeSyntheticEvent} from 'react-native';
import type {Theme} from '../theme';
import type {createSession} from '../auth/session';
import {pickNativeGallery,captureNativeVideo,releaseNativeAsset} from '../api/nativeTransport';
import {readStudioDraft,writeStudioDraft} from '../publish/local';
import {LibraryBrowser} from '../gallery/LibraryBrowser';
import type {GalleryAsset} from '../gallery/model';
import {inspectSource,retainStudioSource,releaseStudioSource,reconcileStudioSources} from './native';
import {Timeline,TrimHandles} from './Timeline';
import {OverlayCanvas,OverlayEditor} from './OverlayEditor';
import {createLayer,updateLayer,moveLayer,deleteLayer,type Layer} from './overlays';
import {AudioEditor} from './AudioEditor';
import {EffectsEditor} from './EffectsEditor';
import {coverAt,updateEffects} from './effects';
import {exportStudio,exportProgress,cancelExport,releaseExport} from './native';
import type {ExportResult,ExportMode} from './export';
import {ReelPublisher} from './ReelPublisher';
import {addAudio,editAudio,originalAudio,removeAudio,retainedAudio,type AudioSource,type MusicId} from './audio';
import {createMusic,inspectAudio,microphonePermission,startVoice,stopVoice,cancelVoice,releaseAudio,reconcileAudioFiles} from './native';
import {nativeAttemptKey} from '../api/nativeTransport';
import {previewDescriptor,locateTimeline,timelineSegments} from './timeline';
import {addSources,canRetain,duration,edit,emptyProject,history,moveClip,redo,removeClip,retainedSources,splitClip,trimClip,undo,type History,type Project,type Source} from './model';

type Props={session:ReturnType<typeof createSession>;account:string;origin:string;theme:Theme;onClose:()=>void;onSessionLost:()=>void};
type Progress={ticket:number;positionMs:number;playing:boolean;ended:boolean};
type PreviewProps={source:string;editingPaused:boolean;style?:ViewStyle;onProgress:(event:NativeSyntheticEvent<Progress>)=>void};
let nativeView:React.ComponentType<PreviewProps>|null=null;
function Preview({source,onProgress,editingPaused}:{source:string;onProgress:PreviewProps['onProgress'];editingPaused:boolean}){
 try{if(!nativeView)nativeView=requireNativeView<PreviewProps>('MayuricStudio');const Player=nativeView;return <Player source={source} editingPaused={editingPaused} onProgress={onProgress} style={styles.preview}/>}
 catch{return <Text style={{color:'#fff'}}>Rebuild the native development client to preview clips.</Text>}
}
const message=(e:unknown)=>e instanceof Error?e.message:'Studio operation failed';
const seconds=(ms:number)=>(ms/1000).toFixed(2);
function Button({label,theme,onPress,disabled=false}:{label:string;theme:Theme;onPress:()=>void;disabled?:boolean}){
 return <Pressable accessibilityRole="button" accessibilityState={{disabled}} disabled={disabled} onPress={onPress} style={[styles.button,{borderColor:theme.line,opacity:disabled?.5:1}]}><Text style={{color:theme.text,fontWeight:'600'}}>{label}</Text></Pressable>
}
export function ReelStudio({session,account,origin,theme,onClose,onSessionLost}:Props){
 const [h,setH]=useState<History>(()=>history()),[selected,setSelected]=useState<number|null>(null),[foreground,setForeground]=useState(AppState.currentState==='active'),[busy,setBusy]=useState(true),[browse,setBrowse]=useState(false),[error,setError]=useState(''),[start,setStart]=useState('0'),[end,setEnd]=useState('0'),[split,setSplit]=useState('0');
 const [position,setPosition]=useState(0),[command,setCommand]=useState({positionMs:0,ticket:0}),[interacting,setInteracting]=useState(false),[ended,setEnded]=useState(false);
 const [layerId,setLayerId]=useState<number|null>(null),[overlayEditing,setOverlayEditing]=useState(false);
 const overlayEditingRef=useRef(false);
 const [exporting,setExporting]=useState(false),[exportPercent,setExportPercent]=useState(0),[rendered,setRendered]=useState<ExportResult|null>(null);
 const [publishOpen,setPublishOpen]=useState(false),publishOpenRef=useRef(false);
 function openPublisher(){if(locked.current||!validSession())return;publishOpenRef.current=true;setPublishOpen(true)}
 function closePublisher(){publishOpenRef.current=false;setPublishOpen(false)}
 const exportJob=useRef<string|null>(null),exportResult=useRef<ExportResult|null>(null),exportTimer=useRef<ReturnType<typeof setInterval>|null>(null);
 const [recording,setRecording]=useState(false),voice=useRef<{handle:string;position:number}|null>(null),voiceStarting=useRef(false),audioSaved=useRef(new Set<string>()),audioOwned=useRef(new Set<string>());
 const positionRef=useRef(0),ticket=useRef(0),foregroundRef=useRef(AppState.currentState==='active');
 const state=useRef(h),mounted=useRef(true),locked=useRef(true),saving=useRef(false),saved=useRef(new Set<string>()),owned=useRef(new Map<string,Source>()),initialGeneration=useRef(session.snapshot()?.generation);
 const validSession=()=>{const current=session.snapshot();return !!current&&current.id===account&&current.generation===initialGeneration.current};
 function cleanup(keep:Set<string>){for(const handle of owned.current.keys())if(!keep.has(handle)){void releaseStudioSource(account,handle).catch(()=>{});owned.current.delete(handle)}}
 function cleanupAudio(keep:Set<string>){for(const handle of audioOwned.current)if(!keep.has(handle)){void releaseAudio(account,handle).catch(()=>{});audioOwned.current.delete(handle)}}
 function keepAudio(next:History){const keep=retainedAudio(next);for(const handle of audioSaved.current)keep.add(handle);cleanupAudio(keep)}
 function seek(ms:number){const target=Math.max(0,Math.min(duration(state.current.present),Math.round(ms)));positionRef.current=target;setPosition(target);setEnded(false);setInteracting(false);setCommand({positionMs:target,ticket:++ticket.current})}
 function pauseInteraction(){setInteracting(true)}
 function overlayStart(){overlayEditingRef.current=true;setOverlayEditing(true)}
 function overlayEnd(){overlayEditingRef.current=false;setOverlayEditing(false)}
 function overlayChange(fn:(p:Project)=>Project){if(locked.current||!validSession())return;try{invalidateExport();const next=fn(state.current.present),updated=edit(state.current,next);state.current=updated;setH(updated);keepAudio(updated);setError('')}catch(e){failure(e)}}
 function selectLayer(id:number,seekToLayer=true){const layer=state.current.present.layers?.find(l=>l.id===id);if(!layer)return;setLayerId(id);if(seekToLayer&&(positionRef.current<layer.startMs||positionRef.current>=layer.endMs))seek(layer.startMs)}
 function addLayer(kind:Layer['kind'],text:string){overlayChange(p=>{const next=createLayer(p,kind,text,positionRef.current);const layer=next.layers?.at(-1);if(layer){setLayerId(layer.id);seek(layer.startMs)}return next})}
 function progress(event:NativeSyntheticEvent<Progress>){const value=event.nativeEvent;if(value.ticket!==ticket.current||!foregroundRef.current||interacting||overlayEditingRef.current||!validSession()||!Number.isFinite(value.positionMs))return;const ms=Math.max(0,Math.min(duration(state.current.present),Math.round(value.positionMs)));positionRef.current=ms;setPosition(ms);setEnded(value.ended===true);if(value.playing){const at=locateTimeline(state.current.present,ms);if(at)setSelected(at.id)}}
 function commit(next:History){
  invalidateExport();
  state.current=next;setH(next);seek(positionRef.current);const keep=retainedSources(next);for(const handle of saved.current)keep.add(handle);cleanup(keep);keepAudio(next);
 }
 function failure(e:unknown){if(mounted.current)setError(message(e));if(!validSession())onSessionLost()}
 useEffect(()=>{
  mounted.current=true;
  readStudioDraft(session,origin,account).then(async project=>{
   if(!mounted.current||!validSession())return;
   await reconcileStudioSources(account,project?.sources.map(s=>s.handle)??[]);
   await reconcileAudioFiles(account,project?.audio?.tracks.map(t=>t.handle)??[]);
   if(!project||!mounted.current||!validSession())return;
   for(const source of project.sources){owned.current.set(source.handle,source);saved.current.add(source.handle)}
   for(const track of project.audio?.tracks??[]){audioOwned.current.add(track.handle);audioSaved.current.add(track.handle)}
   const audioChecks=await Promise.all((project.audio?.tracks??[]).map(async track=>{try{await inspectAudio(account,track);return true}catch{return false}}));
   const checks=await Promise.all(project.sources.map(async source=>{try{const current=await inspectSource(account,source.handle);if(current.bytes!==source.bytes||current.durationMs!==source.durationMs)return false;await retainStudioSource(account,source.handle);return true}catch{return false}}));
   if(!mounted.current||!validSession())return;
   if(checks.some(v=>!v)||audioChecks.some(v=>!v)){setError('Some saved media is no longer available. Discard the draft before starting a new one.');commit(history(project));return}
   commit(history(project));setSelected(project.clips[0]?.id??null);
  }).catch(failure).finally(()=>{locked.current=false;if(mounted.current)setBusy(false)});
  const sub=AppState.addEventListener('change',s=>{foregroundRef.current=s==='active';setForeground(s==='active');if(s!=='active'){overlayEnd();if(voice.current)void cancelRecording();if(exportJob.current)void cancelRendering()}if(s==='active'&&mounted.current)seek(positionRef.current)});
  const back=BackHandler.addEventListener('hardwareBackPress',()=>{if(!locked.current&&!publishOpenRef.current)onClose();return true});
  return()=>{mounted.current=false;sub.remove();back.remove();if(exportJob.current)void cancelRendering();invalidateExport();if(voice.current)void cancelRecording();if(!saving.current){cleanup(saved.current);cleanupAudio(audioSaved.current)}};
 },[account,origin,session,onClose]);
 const p=h.present,clip=p.clips.find(c=>c.id===selected)??p.clips[0];
 useEffect(()=>{if(clip){setStart(seconds(clip.startMs));setEnd(seconds(clip.endMs));setSplit(seconds(Math.floor((clip.startMs+clip.endMs)/2)))}},[clip?.id,clip?.startMs,clip?.endMs]);
 function change(fn:()=>History){if(locked.current||!validSession())return;try{commit(fn());setError('')}catch(e){failure(e)}}
 async function addAssets(assets:GalleryAsset[]){
  const incoming=assets.filter(a=>a.kind==='source'),accepted=new Set<string>();
  for(const a of assets)if(a.kind!=='source')releaseNativeAsset(a.kind,a.handle);
  try{
   if(!mounted.current||!validSession())return;
   if(!incoming.length){if(assets.length)throw Error('Select video clips for Reel Studio');return}
   const sources=await Promise.all(incoming.map(a=>inspectSource(account,a.handle)));
   if(!mounted.current||!validSession())return;
   if(!canRetain([...owned.current.values(),...sources]))throw Error('Studio source limit reached; save or discard before importing more');
   const next=addSources(state.current.present,sources,account);
   for(const source of sources){await retainStudioSource(account,source.handle);if(!mounted.current||!validSession())throw Error('Account changed')}
   for(const source of sources){owned.current.set(source.handle,source);accepted.add(source.handle)}
   commit(edit(state.current,next));const last=timelineSegments(next).at(-1);setSelected(last?.clip.id??null);if(last)seek(last.start);
  }catch(e){failure(e)}finally{for(const a of incoming)if(!accepted.has(a.handle)){void releaseStudioSource(account,a.handle).catch(()=>{releaseNativeAsset(a.kind,a.handle)})}}
 }
 async function choose(camera=false){
  if(locked.current||!validSession())return;locked.current=true;setBusy(true);setError('');
  try{const result=camera?await captureNativeVideo(account):await pickNativeGallery(account);await addAssets(Array.isArray(result)?result:result?[result]:[])}
  catch(e){failure(e)}finally{locked.current=false;if(mounted.current)setBusy(false)}
 }
 async function acceptLibrary(assets:GalleryAsset[]){
  setBrowse(false);if(locked.current){for(const a of assets)releaseNativeAsset(a.kind,a.handle);return}
  locked.current=true;setBusy(true);try{await addAssets(assets)}finally{locked.current=false;if(mounted.current)setBusy(false)}
 }
 async function persist(discard=false){
  if(locked.current||!validSession())return;locked.current=true;saving.current=true;setBusy(true);setError('');
  try{
   const project=discard?emptyProject():state.current.present;
   if(!discard)for(const source of project.sources){const actual=await inspectSource(account,source.handle);if(actual.bytes!==source.bytes||actual.durationMs!==source.durationMs)throw Error('Source changed or unavailable')}
   if(!discard)for(const track of project.audio?.tracks??[])await inspectAudio(account,track);
   await writeStudioDraft(session,origin,account,project);
   // Both retained sets must change before either cleanup can fail.
   audioSaved.current=new Set(project.audio?.tracks.map(t=>t.handle)??[]);saved.current=new Set(project.sources.map(s=>s.handle));
   if(!validSession())throw Error('Account changed');
   await reconcileAudioFiles(account,[...audioSaved.current]);cleanupAudio(audioSaved.current);
   if(!validSession())throw Error('Account changed');await reconcileStudioSources(account,[...saved.current]);cleanup(saved.current);
   if(mounted.current)onClose();
  }catch(e){failure(e)}
  finally{saving.current=false;locked.current=false;if(!mounted.current){cleanup(saved.current);cleanupAudio(audioSaved.current)}else setBusy(false)}
 }

 function acceptAudio(source:AudioSource,at:number){
  if(!mounted.current||!validSession())throw Error('Account changed');
  if(audioOwned.current.size>=6)throw Error('Audio storage limit reached. Save or discard first.');
  const next=addAudio(state.current.present,source,at,account);audioOwned.current.add(source.handle);commit(edit(state.current,next));
 }
 async function music(id:MusicId){
  if(locked.current||!validSession())return;locked.current=true;setBusy(true);setError('');let source:AudioSource|undefined;const at=positionRef.current;
  try{source=await createMusic(account,id);acceptAudio(source,at)}
  catch(e){if(source&&!audioOwned.current.has(source.handle))void releaseAudio(account,source.handle).catch(()=>{});failure(e)}
  finally{locked.current=false;if(mounted.current)setBusy(false)}
 }
 async function beginRecording(){
  if(locked.current||voice.current||!validSession())return;
  locked.current=true;voiceStarting.current=true;setBusy(true);setError('');
  try{
   const at=positionRef.current,maxMs=duration(state.current.present)-at;if(maxMs<250)throw Error('Choose an earlier playhead');
   await microphonePermission();
   if(!mounted.current||!validSession()||!foregroundRef.current)throw Error('Recording cancelled');
   const handle=account+'_'+await nativeAttemptKey();if(!mounted.current||!validSession()||!foregroundRef.current)throw Error('Recording cancelled');
   voice.current={handle,position:at};await startVoice(account,handle,maxMs);
   if(voice.current?.handle!==handle||!mounted.current||!validSession()||!foregroundRef.current){await cancelVoice(account,handle);throw Error('Recording cancelled')}
   setRecording(true);
  }catch(e){const old=voice.current;voice.current=null;if(old)await cancelVoice(account,old.handle).catch(()=>{});locked.current=false;if(mounted.current){setRecording(false);setBusy(false)}failure(e)}
  finally{voiceStarting.current=false}
 }
 async function finishRecording(){
  const pending=voice.current;if(!pending||voiceStarting.current)return;voice.current=null;setRecording(false);let source:AudioSource|undefined;
  try{source=await stopVoice(account,pending.handle);if(!foregroundRef.current)throw Error('Recording cancelled');acceptAudio(source,pending.position)}
  catch(e){void releaseAudio(account,pending.handle).catch(()=>{});failure(e)}
  finally{locked.current=false;if(mounted.current)setBusy(false)}
 }
 async function cancelRecording(){
  const pending=voice.current;if(!pending)return;voice.current=null;
  try{await cancelVoice(account,pending.handle)}catch{}finally{if(!voiceStarting.current){locked.current=false;if(mounted.current){setRecording(false);setBusy(false)}}}
 }


 function invalidateExport(){const previous=exportResult.current;exportResult.current=null;if(previous)void releaseExport(account,previous.handle).catch(()=>{});if(mounted.current)setRendered(null)}
 function stopExportTimer(){if(exportTimer.current!==null){clearInterval(exportTimer.current);exportTimer.current=null}}
 async function cancelRendering(){const handle=exportJob.current;if(!handle)return;try{await cancelExport(account,handle)}catch{}}
 async function renderVideo(mode:ExportMode='publish'){
  if(locked.current||!validSession()||!foregroundRef.current)return;
  locked.current=true;setBusy(true);setExporting(true);setExportPercent(0);setError('');invalidateExport();
  let handle:string|undefined;
  try{
   handle=account+'_'+await nativeAttemptKey();
   if(!mounted.current||!validSession()||!foregroundRef.current)throw Error('Export cancelled');
   exportJob.current=handle;const current=handle;
   exportTimer.current=setInterval(()=>{void exportProgress(account,current).then(value=>{if(mounted.current&&exportJob.current===current)setExportPercent(old=>Math.max(old,value))}).catch(()=>{})},350);
   const result=await exportStudio(state.current.present,account,handle,mode);
   if(!mounted.current||!validSession()||!foregroundRef.current){await releaseExport(account,handle);throw Error('Export cancelled')}
   exportResult.current=result;setRendered(result);setExportPercent(100);
  }catch(e){if(handle)void releaseExport(account,handle).catch(()=>{});failure(e)}
  finally{stopExportTimer();exportJob.current=null;locked.current=false;if(mounted.current){setExporting(false);setBusy(false)}}
 }

 function ms(value:string){if(!/^\d{1,3}(\.\d{1,3})?$/.test(value.trim()))throw Error('Enter seconds, e.g. 1.25');return Math.round(Number(value)*1000)}
 if(publishOpen)return <ReelPublisher session={session} origin={origin} account={account} theme={theme} rendered={rendered} onClose={closePublisher} onSessionLost={onSessionLost} onPublished={invalidateExport}/>;
 if(browse)return <LibraryBrowser account={account} theme={theme} onCancel={()=>setBrowse(false)} onSelected={assets=>{void acceptLibrary(assets)}}/>;
 return <View style={[styles.root,{backgroundColor:theme.bg}]}>
  <View style={styles.top}><Button theme={theme} label="Close" disabled={busy} onPress={onClose}/><Text accessibilityRole="header" style={[styles.title,{color:theme.text}]}>Reel Studio</Text><Button theme={theme} label="Save draft" disabled={busy||!p.clips.length} onPress={()=>{void persist()}}/></View>
  <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
   <View style={styles.stage}>{clip&&foreground&&!interacting&&!busy?<Preview source={previewDescriptor(p,account,command.positionMs,command.ticket)} onProgress={progress} editingPaused={overlayEditing}/>:<Text style={{color:'#fff'}}>{clip?'Preview paused':'Add your first video clip'}</Text>}<OverlayCanvas project={p} position={position} selected={layerId} active={foreground&&!!clip&&!busy} disabled={busy||interacting} onSelect={id=>selectLayer(id,false)} onStart={overlayStart} onEnd={overlayEnd} onTransform={(id,value)=>overlayChange(project=>updateLayer(project,id,value))}/></View>
   {ended&&<Button theme={theme} label="Replay from beginning" onPress={()=>seek(0)}/>}
   <Timeline project={p} account={account} theme={theme} selected={clip?.id??null} position={position} active={foreground&&!busy} disabled={busy} onInteractionStart={pauseInteraction} onSeek={ms=>{const at=locateTimeline(p,ms);if(at)setSelected(at.id);seek(ms)}} onSelect={(id,ms)=>{setSelected(id);seek(ms)}}/>
   <View style={styles.row}><Button theme={theme} label="Browse gallery" disabled={busy} onPress={()=>setBrowse(true)}/><Button theme={theme} label="System picker" disabled={busy} onPress={()=>{void choose()}}/><Button theme={theme} label="Record clip" disabled={busy} onPress={()=>{void choose(true)}}/></View>
   <View style={styles.row}><Button theme={theme} label="Undo" disabled={busy||!h.past.length} onPress={()=>change(()=>undo(state.current))}/><Button theme={theme} label="Redo" disabled={busy||!h.future.length} onPress={()=>change(()=>redo(state.current))}/></View>
   {clip&&<><Text style={{color:theme.text,fontWeight:'700'}}>Trim / split selected clip (seconds from source start)</Text>
   <TrimHandles project={p} clip={clip} theme={theme} disabled={busy} onInteractionStart={pauseInteraction} onInteractionCancel={()=>seek(positionRef.current)} onTrim={(from,to)=>{change(()=>edit(state.current,trimClip(state.current.present,clip.id,from,to,account)));setInteracting(false)}}/>
   <View style={styles.row}>{([['Start',start,setStart],['End',end,setEnd],['Split at',split,setSplit]] as const).map(([label,value,set])=><View key={label} style={{flex:1,minWidth:80}}><Text style={{color:theme.muted}}>{label}</Text><TextInput accessibilityLabel={label+' seconds'} keyboardType="decimal-pad" editable={!busy} value={value} maxLength={8} onChangeText={set} style={[styles.input,{color:theme.text,borderColor:theme.line}]}/></View>)}</View>
   <View style={styles.row}><Button theme={theme} label="Apply trim" disabled={busy} onPress={()=>change(()=>edit(state.current,trimClip(state.current.present,clip.id,ms(start),ms(end),account)))}/><Button theme={theme} label="Split" disabled={busy} onPress={()=>change(()=>edit(state.current,splitClip(state.current.present,clip.id,ms(split),account)))}/><Button theme={theme} label="Move left" disabled={busy} onPress={()=>change(()=>edit(state.current,moveClip(state.current.present,clip.id,-1)))}/><Button theme={theme} label="Move right" disabled={busy} onPress={()=>change(()=>edit(state.current,moveClip(state.current.present,clip.id,1)))}/><Button theme={theme} label="Remove clip" disabled={busy} onPress={()=>change(()=>edit(state.current,removeClip(state.current.present,clip.id)))}/></View></>}
   <EffectsEditor project={p} account={account} position={position} theme={theme} disabled={busy} onChange={patch=>change(()=>edit(state.current,updateEffects(state.current.present,patch)))} onCover={()=>change(()=>edit(state.current,coverAt(state.current.present,positionRef.current)))} onSeek={seek}/>
   <AudioEditor project={p} position={position} theme={theme} disabled={busy} recording={recording} onMusic={id=>{void music(id)}} onStart={()=>{void beginRecording()}} onStop={()=>{void finishRecording()}} onCancel={()=>{void cancelRecording()}} onOriginal={(v,m)=>change(()=>edit(state.current,originalAudio(state.current.present,account,v,m)))} onEdit={(handle,patch)=>change(()=>edit(state.current,editAudio(state.current.present,account,handle,patch)))} onRemove={handle=>change(()=>edit(state.current,removeAudio(state.current.present,handle)))} onSeek={seek}/>
   <OverlayEditor project={p} theme={theme} selected={layerId} disabled={busy} onSelect={selectLayer} onAdd={addLayer} onUpdate={(id,patch)=>overlayChange(project=>updateLayer(project,id,patch))} onMove={(id,delta)=>overlayChange(project=>moveLayer(project,id,delta))} onDelete={id=>{overlayChange(project=>deleteLayer(project,id));setLayerId(null)}}/>
   <Text accessibilityRole="header" style={{color:theme.text,fontWeight:'700'}}>Local MP4 export</Text>
   {exporting?<><Text accessibilityRole="progressbar" accessibilityValue={{min:0,max:100,now:exportPercent}} style={{color:theme.text}}>Exporting · {exportPercent}%</Text><View style={{height:6,backgroundColor:theme.line,borderRadius:4}}><View style={{height:6,width:`${exportPercent}%` as const,backgroundColor:theme.accent,borderRadius:4}}/></View><Button theme={theme} label="Cancel export" onPress={()=>{void cancelRendering()}}/></>:<Button theme={theme} label="Render upload-ready MP4 (24 MB limit)" disabled={busy||!p.clips.length} onPress={()=>{void renderVideo('publish')}}/>}
   {!exporting&&<Button theme={theme} label="Render high-quality local MP4" disabled={busy||!p.clips.length} onPress={()=>{void renderVideo('local')}}/>}
   {rendered&&<><Image accessibilityLabel="Rendered Reel cover" source={{uri:rendered.cover}} style={{width:108,height:192,borderRadius:8}} resizeMode="contain"/><Text style={{color:theme.text}}>Validated MP4 · {rendered.width}×{rendered.height} · {(rendered.durationMs/1000).toFixed(2)}s · {(rendered.bytes/1000000).toFixed(2)} MB</Text><Button theme={theme} label="Delete rendered output" disabled={busy} onPress={invalidateExport}/></>}
   <Button theme={theme} label={rendered?'Continue to Reel publishing':'Recover pending Reel publishing'} disabled={busy} onPress={openPublisher}/>
   <Button theme={theme} label="Discard entire draft" disabled={busy} onPress={()=>{void persist(true)}}/>
   {!!error&&<Text accessibilityRole="alert" style={{color:theme.text}}>{error}</Text>}
   <Text style={{color:theme.muted}}>Editing and MP4 export are local; publishing requires a separate explicit confirmation. Save draft retains source media and editing metadata in private device storage. Unsaved changes are discarded when closed.</Text>
  </ScrollView>
 </View>
}
const styles=StyleSheet.create({root:{flex:1},top:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',padding:12,gap:6},title:{fontSize:18,fontWeight:'700'},content:{padding:12,gap:12},stage:{width:'100%',maxWidth:360,aspectRatio:9/16,alignSelf:'center',overflow:'hidden',backgroundColor:'#000',alignItems:'center',justifyContent:'center'},preview:{width:'100%',height:'100%'},row:{flexDirection:'row',flexWrap:'wrap',gap:8},button:{borderWidth:1,borderRadius:8,minHeight:44,padding:9,justifyContent:'center'},clip:{borderWidth:2,borderRadius:8,padding:8,minHeight:60},input:{minHeight:44,borderWidth:1,borderRadius:8,padding:8}});
