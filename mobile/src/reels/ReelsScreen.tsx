import React,{useCallback,useEffect,useRef,useState} from 'react';
import {requireNativeView} from 'expo';
import {ActivityIndicator,AppState,FlatList,Pressable,StyleSheet,Text,View,type NativeSyntheticEvent,type ViewStyle} from 'react-native';
import type {createSession} from '../auth/session';
import {releaseNativeAsset,reelResources,reelVideoExists} from '../api/nativeTransport';
import {ReelCache,resources,preloadDepth,prediction,downloadEntry,matches,type Resources} from './cache';
import {mergeReels,reelPage,reelMediaParams,validHandle,pageIndex,playerState,MAX_REELS,type Reel,type PlayerState} from './model';
type Session=ReturnType<typeof createSession>;
type NativeProps={source:string;playing:boolean;muted:boolean;onState:(e:NativeSyntheticEvent<unknown>)=>void;style?:ViewStyle};
let NativePlayer:React.ComponentType<NativeProps>|null=null;
function Player(props:NativeProps){try{if(!NativePlayer)NativePlayer=requireNativeView<NativeProps>('MayuricReelPlayer');const Native=NativePlayer;return <Native {...props}/>}catch{return <Text style={styles.text}>Install the updated native development build.</Text>}}
function Button({label,onPress,disabled=false}:{label:string;onPress:()=>void;disabled?:boolean}){return <Pressable accessibilityRole="button" accessibilityState={{disabled}} disabled={disabled} onPress={onPress} style={[styles.button,{opacity:disabled?.5:1}]}><Text style={styles.text}>{label}</Text></Pressable>}
export function ReelsScreen({session,account,onSessionLost}:{session:Session;account:string;onSessionLost:()=>void}){
 const [rows,setRows]=useState<Reel[]>([]),[cursor,setCursor]=useState<string|null>(null),[index,setIndex]=useState(0),[height,setHeight]=useState(0),[busy,setBusy]=useState(false),[error,setError]=useState(''),[mediaError,setMediaError]=useState(''),[source,setSource]=useState(''),[state,setState]=useState<PlayerState|null>(null),[paused,setPaused]=useState(false),[muted,setMuted]=useState(true),[moving,setMoving]=useState(false),[retry,setRetry]=useState(0),[foreground,setForeground]=useState(AppState.currentState==='active');
 const list=useRef<FlatList<Reel>>(null),ticket=useRef(0),request=useRef<AbortController|null>(null),media=useRef<AbortController|null>(null),serial=useRef(0),loading=useRef(false),mounted=useRef(false),generation=useRef(session.snapshot()?.generation);
 const cache=useRef(new ReelCache(handle=>releaseNativeAsset('video',handle))).current;
 const prefetch=useRef<AbortController|null>(null),direction=useRef(1),currentPk=useRef<string|undefined>(undefined),resourcePoll=useRef(0);
 const [policy,setPolicy]=useState<Resources>({network:'unknown',lowMemory:true}),[slow,setSlow]=useState(false),[pressure,setPressure]=useState(false),[cacheHit,setCacheHit]=useState(false);
 const depth=preloadDepth(policy,slow,pressure);
 const settle=useRef<ReturnType<typeof setTimeout>|null>(null);
 const offset=useRef(0),momentum=useRef(false);
 function cancelSettle(){if(settle.current!==null){clearTimeout(settle.current);settle.current=null}}
 const active=rows[index];currentPk.current=active?.pk;
 function valid(){const now=session.snapshot();return !!now&&now.id===account&&now.generation===generation.current}
 const clearMedia=useCallback(()=>{media.current?.abort();prefetch.current?.abort();ticket.current++;setSource('');setState(null)},[]);
 const fail=(e:unknown)=>{if(mounted.current)setError(e instanceof Error?e.message:'Reels unavailable');if(!session.snapshot())onSessionLost()};
 async function load(next:string|null=null,reset=false){
  if(loading.current&&!reset||!valid())return;request.current?.abort();const abort=new AbortController();request.current=abort;const id=++serial.current;loading.current=true;setBusy(true);setError('');
  if(reset){clearMedia();cache.clear();cancelSettle();momentum.current=false;offset.current=0;list.current?.scrollToOffset({offset:0,animated:false});setRows([]);setCursor(null);setIndex(0);setMoving(false);setPaused(false)}
  try{
   if(reset){const gate=await session.read('m_feed_status',{},abort.signal);if(gate.enabled!==true)throw Error('Native feed is disabled');const cfg=await session.read('p_config',{},abort.signal);if(cfg.enabled!==true||cfg.reels!==true)throw Error('Reels are disabled')}
   const result=reelPage(await session.read('p_reels_recent',next?{cursor:next}:{},abort.signal));
   if(!mounted.current||abort.signal.aborted||id!==serial.current||!valid())return;
   setRows(old=>mergeReels(reset?[]:old,result.items));setCursor(result.cursor===next?null:result.cursor)
  }catch(e){if(!abort.signal.aborted&&id===serial.current)fail(e)}finally{if(id===serial.current){loading.current=false;if(mounted.current)setBusy(false)}}
 }
 useEffect(()=>{mounted.current=true;const sub=AppState.addEventListener('change',value=>{if(value!=='active'){clearMedia();cache.clear();setPolicy({network:'unknown',lowMemory:true});resourcePoll.current++;cancelSettle();momentum.current=false;offset.current=0;request.current?.abort();serial.current++;loading.current=false;setRows([]);setCursor(null);setIndex(0);setBusy(false);setMoving(false)}setForeground(value==='active')});return()=>{mounted.current=false;cancelSettle();sub.remove();request.current?.abort();media.current?.abort();prefetch.current?.abort();cache.clear();resourcePoll.current++;serial.current++;loading.current=false}},[account,session,clearMedia,cache]);
 useEffect(()=>{if(foreground)void load(null,true)},[foreground,account,session]);
 useEffect(()=>{
  if(!foreground)return;
  let alive=true;const id=++resourcePoll.current;
  async function poll(){try{const value=resources(await reelResources());if(alive&&id===resourcePoll.current)setPolicy(old=>old.network===value.network&&old.lowMemory===value.lowMemory?old:value)}catch{if(alive)setPolicy({network:'unknown',lowMemory:true})}}
  void poll();const timer=setInterval(()=>{void poll()},3000);
  const warning=AppState.addEventListener('memoryWarning',()=>{setPressure(true);prefetch.current?.abort();cache.retain(currentPk.current?[currentPk.current]:[])});
  return()=>{alive=false;clearInterval(timer);warning.remove()};
 },[foreground,cache]);
 useEffect(()=>{if(depth===0){prefetch.current?.abort();cache.retain(currentPk.current?[currentPk.current]:[])}},[depth,cache]);
 async function fetchEntry(pk:string,signal:AbortSignal){
  const started=Date.now();const data=await session.read('p_media',reelMediaParams(pk,account),signal);
  try{const entry=downloadEntry(data,pk,account,Date.now());if(signal.aborted||!mounted.current||!valid())throw Error('Stale video');const elapsed=Math.max(1,Date.now()-started);setSlow(entry.bytes*8/elapsed<1000);return entry}
  catch(e){if(validHandle(data.videoHandle,account))releaseNativeAsset('video',data.videoHandle);throw e}
 }
 useEffect(()=>{
  clearMedia();setMediaError('');setPaused(false);setCacheHit(false);
  if(!active||!foreground||moving||!valid())return;
  const abort=new AbortController();media.current=abort;const id=++ticket.current;
  const pk=active.pk;const keep=[pk,...prediction(rows,index,direction.current,depth)];cache.retain(keep);
  async function activate(){
   let entry=cache.get(pk);
   if(entry){
    try{
     const check=await session.read('p_media',{...reelMediaParams(pk,account),reel_check:'1'},abort.signal);
     if(abort.signal.aborted||id!==ticket.current||!valid())return;
     const intact=matches(entry,check)&&await reelVideoExists(account,entry.handle,entry.bytes,pk,entry.revision);
     if(abort.signal.aborted||id!==ticket.current||!valid())return;
     if(!intact){cache.remove(pk);entry=undefined}else setCacheHit(true)
    }catch(e){if(!abort.signal.aborted&&id===ticket.current)cache.remove(pk);throw e}
   }
   if(abort.signal.aborted||id!==ticket.current||!valid())return;
   if(!entry){entry=await fetchEntry(pk,abort.signal);if(abort.signal.aborted||id!==ticket.current||!valid()){releaseNativeAsset('video',entry.handle);return}cache.put(entry,[pk])}
   if(abort.signal.aborted||id!==ticket.current||!valid())return;
   setSource(JSON.stringify({account,handle:entry.handle,ticket:id}));
  }
  void activate().catch(()=>{if(!abort.signal.aborted&&id===ticket.current){setMediaError('Video unavailable. Retry or swipe to the next Reel.');if(!session.snapshot())onSessionLost()}});
  return()=>{abort.abort()};
 },[active?.pk,account,foreground,moving,retry,session,clearMedia,onSessionLost,cache]);
 useEffect(()=>{
  prefetch.current?.abort();
  if(!active||!foreground||moving||paused||!source||mediaError||state?.state!=='playing'||!depth||!valid())return;
  const abort=new AbortController();prefetch.current=abort;
  const pk=active.pk,targets=prediction(rows,index,direction.current,depth);
  cache.retain([pk,...targets]);
  const timer=setTimeout(()=>{void (async()=>{
   for(const target of targets){
    if(abort.signal.aborted||!valid()||currentPk.current!==pk)return;
    if(cache.get(target))continue;
    try{const entry=await fetchEntry(target,abort.signal);if(abort.signal.aborted||!valid()||currentPk.current!==pk){releaseNativeAsset('video',entry.handle);return}cache.put(entry,[pk,...targets])}
    catch{return}
   }
  })()},600);
  return()=>{clearTimeout(timer);abort.abort()};
 },[active?.pk,rows,index,source,foreground,moving,paused,mediaError,state?.state,depth,session,account,cache]);
 function finishScroll(y:number){cancelSettle();momentum.current=false;const next=pageIndex(y,height,rows.length);if(next!==index)direction.current=next>index?1:-1;setIndex(next);setMoving(false);if(next>=rows.length-2&&cursor&&rows.length<MAX_REELS&&!loading.current)void load(cursor)}
 function go(delta:number){if(!height||moving)return;const next=Math.max(0,Math.min(rows.length-1,index+delta));if(next===index){if(delta>0&&cursor&&!loading.current&&rows.length<MAX_REELS)void load(cursor);return}direction.current=delta>0?1:-1;clearMedia();setIndex(next);list.current?.scrollToOffset({offset:next*height,animated:false});if(next>=rows.length-2&&cursor&&rows.length<MAX_REELS&&!loading.current)void load(cursor)}
 const onState=useCallback((event:NativeSyntheticEvent<unknown>)=>{const value=playerState(event.nativeEvent,ticket.current);if(value){setState(value);if(value.state==='paused')setPaused(true);if(value.state==='error')setMediaError('Playback failed. Retry or swipe.')}},[]);
 if(!foreground)return <View style={styles.root}/>;
 return <View style={styles.root} onLayout={e=>{const h=Math.floor(e.nativeEvent.layout.height);if(h>0&&h!==height){setHeight(h);setIndex(0);list.current?.scrollToOffset({offset:0,animated:false})}}}>
  <Player source={source} playing={!!source&&!paused&&!moving&&!mediaError} muted={muted} onState={onState} style={styles.player}/>
  {height>0&&<FlatList ref={list} data={rows} keyExtractor={r=>r.pk} pagingEnabled snapToInterval={height} decelerationRate="fast" showsVerticalScrollIndicator={false} initialNumToRender={2} maxToRenderPerBatch={2} windowSize={3} getItemLayout={(_,i)=>({length:height,offset:height*i,index:i})}
   onScrollBeginDrag={()=>{cancelSettle();momentum.current=false;clearMedia();setMoving(true)}} onScroll={e=>{offset.current=e.nativeEvent.contentOffset.y}} scrollEventThrottle={32} onMomentumScrollBegin={()=>{cancelSettle();momentum.current=true;clearMedia();setMoving(true)}} onMomentumScrollEnd={e=>finishScroll(e.nativeEvent.contentOffset.y)} onScrollEndDrag={e=>{offset.current=e.nativeEvent.contentOffset.y;cancelSettle();settle.current=setTimeout(()=>{if(!momentum.current)finishScroll(offset.current)},180)}} renderItem={({item})=><View style={{height,justifyContent:'flex-end',padding:16,paddingBottom:112}}><Text style={styles.author}>@{item.username}</Text><Text style={styles.text} numberOfLines={3}>{item.caption}</Text></View>}/>}
  <View pointerEvents="box-none" style={styles.top}><Text accessibilityRole="header" style={styles.author}>Reels</Text><Button label="Refresh" disabled={busy} onPress={()=>{void load(null,true)}}/></View>
  {(busy&&!rows.length||!!active&&!source&&!mediaError&&!moving||state?.state==='buffering')&&<View pointerEvents="none" style={styles.center}><ActivityIndicator color="#fff"/><Text style={styles.text}>Loading Reel…</Text></View>}
  {!!error&&<View style={styles.center}><Text accessibilityRole="alert" style={styles.text}>{error}</Text><Button label="Retry feed" disabled={busy} onPress={()=>{void load(null,true)}}/></View>}
  {!!mediaError&&<View style={styles.center}><Text accessibilityRole="alert" style={styles.text}>{mediaError}</Text><Button label="Retry video" onPress={()=>setRetry(x=>x+1)}/></View>}
  {!busy&&!error&&!rows.length&&<View pointerEvents="none" style={styles.center}><Text style={styles.text}>No public Reels available.</Text></View>}
  {!!active&&<View style={styles.bottom}>
   <Text accessibilityLiveRegion="polite" style={styles.text}>{index+1} / {rows.length} · {state?.state??'loading'}{cacheHit?' · preloaded':''}</Text>
   <View style={styles.row}><Button label="Previous" disabled={index===0||moving} onPress={()=>go(-1)}/><Button label={paused?'Play':'Pause'} disabled={!source||moving} onPress={()=>setPaused(v=>!v)}/><Button label={muted?'Unmute':'Mute'} onPress={()=>setMuted(v=>!v)}/><Button label="Next" disabled={moving||index===rows.length-1&&!cursor} onPress={()=>go(1)}/></View>
   <View style={styles.track}><View style={{height:3,backgroundColor:'#fff',width:`${state&&state.durationMs?Math.min(100,state.positionMs/state.durationMs*100):0}%` as const}}/></View>
  </View>}
 </View>
}
const styles=StyleSheet.create({player:{position:'absolute',top:0,right:0,bottom:0,left:0},root:{flex:1,backgroundColor:'#000',overflow:'hidden'},text:{color:'#fff',fontSize:14},author:{color:'#fff',fontWeight:'700',fontSize:20},top:{position:'absolute',top:8,left:12,right:12,flexDirection:'row',alignItems:'center',justifyContent:'space-between'},bottom:{position:'absolute',bottom:8,left:12,right:12,gap:6,backgroundColor:'#000a',padding:6,borderRadius:8},row:{flexDirection:'row',flexWrap:'wrap',gap:4},button:{minHeight:44,paddingHorizontal:9,paddingVertical:8,borderRadius:6,backgroundColor:'#222d',justifyContent:'center'},center:{position:'absolute',top:'40%',left:24,right:24,alignItems:'center',gap:8,backgroundColor:'#000a',padding:12,borderRadius:8},track:{height:3,backgroundColor:'#666'}});
