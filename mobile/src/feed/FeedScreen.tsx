import React,{useCallback,useEffect,useRef,useState} from 'react';
import {ActivityIndicator,AppState,FlatList,Image,PanResponder,Pressable,StyleSheet,Text,TextInput,View,type ViewToken} from 'react-native';
import {createSession} from '../auth/session';
import {nativeAttemptKey,purgeNativeAssets} from '../api/nativeTransport';
import {submitInteraction} from '../publish/local';
import {NativeVideo} from './NativeVideo';
import type {Theme} from '../theme';
import {page,mergePage,profile,comments,mediaParams,commentPayload,post,swipeIndex,type Post,type Profile,type Comment} from './model';

type Session=ReturnType<typeof createSession>;
type Props={session:Session;account:string;origin:string;username:string;theme:Theme;initialProfile?:boolean;onSessionLost:()=>void};
const message=(e:unknown)=>e instanceof Error?e.message:'Request failed. Try again.';
function Button({label,theme,onPress,disabled=false}:{label:string;theme:Theme;onPress:()=>void;disabled?:boolean}){
 return <Pressable accessibilityRole="button" accessibilityState={{disabled}} disabled={disabled} onPress={onPress} style={[styles.button,{borderColor:theme.line,opacity:disabled?.5:1}]}><Text style={{color:theme.text,fontWeight:'600'}}>{label}</Text></Pressable>
}
function Card({item,session,account,origin,theme,visible,openProfile,openComments,change,onSessionLost}:{item:Post;session:Session;account:string;origin:string;theme:Theme;visible:boolean;openProfile:(u:string)=>void;openComments:(p:Post)=>void;change:(p:Post)=>void;onSessionLost:()=>void}){
 const [playing,setPlaying]=useState(false),[index,setIndex]=useState(0),[uri,setUri]=useState<string|null>(null),[mediaError,setMediaError]=useState(false),[retry,setRetry]=useState(0),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const mutation=useRef(false), mounted=useRef(true);
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false}},[]);
 const asset=item.media[index];
 useEffect(()=>{setPlaying(false)},[visible,item.pk,asset?.pos]);
 const gesture=React.useMemo(()=>PanResponder.create({onMoveShouldSetPanResponder:(_,g)=>Math.abs(g.dx)>15&&Math.abs(g.dx)>Math.abs(g.dy)*1.5&&item.media.length>1,onPanResponderRelease:(_,g)=>setIndex(v=>swipeIndex(v,item.media.length,g.dx,g.dy)),onPanResponderTerminationRequest:()=>true}),[item.media.length]);
 useEffect(()=>{
  setUri(null);setMediaError(false);
  if(!visible||!asset||item.sensitive)return;
  const controller=new AbortController();
  session.read('p_media',mediaParams(item.pk,asset.pos,account),controller.signal).then(data=>{if(!controller.signal.aborted&&typeof data.uri==='string')setUri(data.uri)}).catch(()=>{if(!controller.signal.aborted){setMediaError(true);if(!session.snapshot())onSessionLost()}});
  return()=>controller.abort();
 },[visible,item.pk,item.sensitive,asset?.pos,account,session,retry,onSessionLost]);
 async function like(){
  if(mutation.current)return;mutation.current=true;setBusy(true);setError('');
  const desired=item.reaction===0?1:0;
  try{
   const data=await submitInteraction(session,origin,account,{action:'p_react',body:{pk:item.pk,emoji:desired}});
   if(data.reaction!==desired&&data.reaction!==String(desired))throw Error('Unexpected reaction response');
   const count=data.like_c===null?null:Number(data.like_c);
   if(count!==null&&(!Number.isSafeInteger(count)||count<0))throw Error('Unexpected like count');
   if(mounted.current)change({...item,reaction:desired,likeCount:count});
  }catch(e){if(mounted.current)setError(message(e));if(!session.snapshot())onSessionLost()}
  finally{mutation.current=false;if(mounted.current)setBusy(false)}
 }
 return <View style={[styles.card,{backgroundColor:theme.surface,borderColor:theme.line}]}>
  <Pressable accessibilityRole="button" accessibilityLabel={'Open profile '+item.username} onPress={()=>openProfile(item.username)} style={styles.author}><Text style={[styles.heading,{color:theme.text}]}>{item.name||item.username}</Text><Text style={{color:theme.muted}}>@{item.username}</Text></Pressable>
  {item.sensitive?<Text style={[styles.body,{color:theme.muted}]}>Sensitive post hidden in this development build.</Text>:<>
   {!!asset&&<><View {...gesture.panHandlers} style={[styles.media,{backgroundColor:theme.bg}]}>
    {visible&&playing&&asset.kind===1?<NativeVideo key={item.pk+':'+asset.pos} session={session} account={account} pk={item.pk} pos={asset.pos} onSessionLost={onSessionLost}/>:visible&&uri?<Image accessibilityLabel={asset.alt||'Post media preview'} source={{uri}} resizeMode="contain" style={styles.image}/>:<Text style={{color:theme.muted}}>{mediaError?'Preview unavailable':visible?'Loading preview…':'Media preview'}</Text>}
    {asset.kind===1&&!playing&&<Text style={[styles.videoLabel,{backgroundColor:theme.surface,color:theme.text}]}>Video preview</Text>}
   </View>{visible&&asset.kind===1&&<Button theme={theme} label={playing?'Close video':'Play video'} onPress={()=>setPlaying(v=>!v)}/>} {mediaError&&<Button theme={theme} label="Retry preview" onPress={()=>setRetry(v=>v+1)}/>}
   {item.media.length>1&&<View style={styles.row}><Button theme={theme} label="Previous" disabled={index===0} onPress={()=>setIndex(v=>Math.max(0,v-1))}/><Text style={{color:theme.muted}}>{index+1} / {item.media.length}</Text><Button theme={theme} label="Next" disabled={index>=item.media.length-1} onPress={()=>setIndex(v=>Math.min(item.media.length-1,v+1))}/></View>}</>}
   {!!item.caption&&<Text style={[styles.body,{color:theme.text}]}>{item.caption}</Text>}
   <View style={styles.row}><Button theme={theme} label={item.reaction?'Unlike':'Like'} disabled={busy} onPress={()=>{void like()}}/><Button theme={theme} label={'Comments ('+item.commentCount+')'} onPress={()=>openComments(item)}/></View>
   {item.likeCount!==null&&<Text style={[styles.body,{color:theme.muted}]}>{item.likeCount} likes</Text>}
   {!!error&&<Text accessibilityRole="alert" style={[styles.body,{color:theme.text}]}>{error}</Text>}
  </>}
 </View>
}
function CommentsPane({item,session,account,origin,theme,close,changed,onSessionLost}:{item:Post;session:Session;account:string;origin:string;theme:Theme;close:()=>void;changed:(p:Post)=>void;onSessionLost:()=>void}){
 const [thread,setThread]=useState<Comment[]>([]),[rows,setRows]=useState<Comment[]>([]),[before,setBefore]=useState<string|null>(null),[body,setBody]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 const parent=thread[thread.length-1]?.id??'0';
 const pending=useRef<{body:string;key:string;parent:string}|null>(null),lock=useRef(false),alive=useRef(true);
 const fail=(e:unknown)=>{if(alive.current)setError(message(e));if(!session.snapshot())onSessionLost()};
 async function load(next:string|null=null){
  if(lock.current)return;lock.current=true;setBusy(true);setError('');
  try{const p=comments(await session.read('p_cmt_list',{pk:item.pk,parent,...(next?{before:next}:{})}));if(!alive.current)return;setRows(old=>next?[...new Map([...old,...p.items].map(c=>[c.id,c])).values()].slice(0,200):p.items);setBefore(p.before===next?null:p.before)}catch(e){fail(e)}finally{lock.current=false;if(alive.current)setBusy(false)}
 }
 useEffect(()=>{alive.current=true;setRows([]);setBefore(null);void load();return()=>{alive.current=false}},[item.pk,parent]);
 async function send(){
  if(lock.current||!body.trim())return;lock.current=true;setBusy(true);setError('');
  try{
   const text=body.trim();
   if(pending.current&&(pending.current.body!==text||pending.current.parent!==parent))throw Error('Retry the previous comment or discard its pending attempt before changing text.');
   if(!pending.current)pending.current={body:text,key:await nativeAttemptKey(),parent};
   await submitInteraction(session,origin,account,{action:'p_cmt_add',body:commentPayload(item.pk,pending.current.body,pending.current.key,pending.current.parent)});
   pending.current=null;if(!alive.current)return;setBody('');
   const latest=await session.read('p_get',{pk:item.pk});if(alive.current)changed(post(latest));
   const p=comments(await session.read('p_cmt_list',{pk:item.pk,parent}));if(alive.current){setRows(p.items);setBefore(p.before)}
  }catch(e){fail(e)}finally{lock.current=false;if(alive.current)setBusy(false)}
 }
 return <View style={styles.fill}><View style={styles.row}><Button theme={theme} label={thread.length?"Back to parent":"Back"} disabled={busy||!!pending.current} onPress={()=>thread.length?setThread(old=>old.slice(0,-1)):close()}/><Text style={[styles.heading,{color:theme.text}]}>{thread.length?'Replies to @'+thread[thread.length-1]?.username:'Comments'}</Text></View>
  <FlatList data={rows} keyExtractor={c=>c.id} renderItem={({item:c})=><View style={[styles.comment,{borderColor:theme.line}]}><Text style={{color:theme.text,fontWeight:'700'}}>@{c.username}</Text><Text style={{color:theme.text}}>{c.body}</Text>{c.depth<3&&<Button theme={theme} label={c.replyCount?'Replies ('+c.replyCount+')':'Reply'} disabled={busy||!!pending.current||!!body.trim()} onPress={()=>setThread(old=>[...old,c])}/>}</View>} ListEmptyComponent={!busy?<Text style={[styles.body,{color:theme.muted}]}>No visible comments.</Text>:null} ListFooterComponent={before?<Button theme={theme} label="More comments" disabled={busy} onPress={()=>{void load(before)}}/>:null}/>
  {!!error&&<Text accessibilityRole="alert" style={[styles.body,{color:theme.text}]}>{error}</Text>}
  <TextInput accessibilityLabel="Write a comment" value={body} maxLength={1000} editable={!busy} onChangeText={setBody} placeholder="Write a comment…" placeholderTextColor={theme.muted} style={[styles.input,{color:theme.text,borderColor:theme.line}]}/>
  <View style={styles.row}><Button theme={theme} label={busy?'Working…':'Send'} disabled={busy||!body.trim()} onPress={()=>{void send()}}/>{!!pending.current&&<Button theme={theme} label="Discard pending attempt" disabled={busy} onPress={()=>{pending.current=null;setBody('');setError('')}}/>}<Button theme={theme} label="Refresh" disabled={busy} onPress={()=>{void load()}}/></View>
 </View>
}
export function FeedScreen({session,account,origin,username,theme,initialProfile=false,onSessionLost}:Props){
 const [target,setTarget]=useState<string|null>(initialProfile?username:null),[person,setPerson]=useState<Profile|null>(null),[items,setItems]=useState<Post[]>([]),[cursor,setCursor]=useState<string|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[enabled,setEnabled]=useState<boolean|null>(null),[selected,setSelected]=useState<Post|null>(null),[visible,setVisible]=useState<Set<string>>(new Set());
 const serial=useRef(0),active=useRef(false),controller=useRef<AbortController|null>(null);
 const [foreground,setForeground]=useState(AppState.currentState==='active');
 useEffect(()=>{const sub=AppState.addEventListener('change',state=>{if(state!=='active'){purgeNativeAssets('video');serial.current++;controller.current?.abort();active.current=false;setVisible(new Set());setItems([]);setPerson(null);setSelected(null);setBusy(false)}setForeground(state==='active')});return()=>sub.remove()},[]);
 const change=useCallback((p:Post)=>setItems(old=>old.map(x=>x.pk===p.pk?p:x)),[]);
 const onVisible=useRef(({viewableItems}:{viewableItems:ViewToken[]})=>setVisible(new Set(viewableItems.filter(v=>v.isViewable).map(v=>(v.item as Post).pk)))).current;
 const config=useRef({itemVisiblePercentThreshold:15}).current;
 const fail=(e:unknown,id:number)=>{if(id===serial.current){setError(message(e));if(!session.snapshot())onSessionLost()}};
 async function load(next:string|null=null,reset=false){
  if(active.current&&!reset)return;
  controller.current?.abort();const abort=new AbortController();controller.current=abort;
  const id=++serial.current;active.current=true;setBusy(true);setError('');
  if(reset){setItems([]);setCursor(null);setPerson(null);setVisible(new Set())}
  try{
   if(reset){const gate=await session.read('m_feed_status',{},abort.signal);if(id!==serial.current)return;setEnabled(gate.enabled===true);if(gate.enabled!==true)return;
    const cfg=await session.read('p_config',{},abort.signal);if(cfg.enabled!==true)throw Error('Posts are currently disabled on this server.')}
   let p:Profile|null=person;
   if(target&&reset){p=profile(await session.read('profile',{u:target},abort.signal));if(id!==serial.current)return;setPerson(p)}
   if(target&&!p?.canView)return;
   const result=page(await session.read(target?'p_user':'p_feed',{...(target?{u:target,kind:'all'}:{}),...(next?{cursor:next}:{})},abort.signal));
   if(id!==serial.current)return;setItems(old=>reset?result.items:mergePage(old,result.items));setCursor(result.cursor===next?null:result.cursor)
  }catch(e){if(!abort.signal.aborted)fail(e,id)}finally{if(id===serial.current){active.current=false;setBusy(false)}}
 }
 useEffect(()=>{if(foreground)void load(null,true);return()=>{serial.current++;controller.current?.abort();active.current=false}},[target,account,foreground]);
 function openProfile(u:string){setSelected(null);setTarget(u)}
 async function follow(){
  if(!person||active.current||person.blocked||person.id===Number(account))return;
  const id=++serial.current;active.current=true;setBusy(true);setError('');
  try{await submitInteraction(session,origin,account,{action:'follow',body:{id:person.id,on:person.rel===0}});if(id!==serial.current)return;active.current=false;await load(null,true)}
  catch(e){fail(e,id)}finally{if(id===serial.current){active.current=false;setBusy(false)}}
 }
 if(!foreground)return <View style={styles.fill}/>;
 if(selected)return <CommentsPane key={selected.pk} item={selected} session={session} account={account} origin={origin} theme={theme} close={()=>setSelected(null)} changed={change} onSessionLost={onSessionLost}/>;
 return <View style={styles.fill}>
  {target&&<View style={[styles.profile,{borderColor:theme.line}]}>{!initialProfile||target!==username?<Button theme={theme} label="Back to feed" onPress={()=>setTarget(initialProfile?username:null)}/>:null}
   {person&&<><Text style={[styles.heading,{color:theme.text}]}>{person.blocked?'Profile unavailable':person.name||person.username}</Text>{!person.blocked&&<><Text style={{color:theme.muted}}>@{person.username}</Text><Text style={{color:theme.text}}>{person.bio}</Text><Text style={{color:theme.text}}>{person.followers} followers · {person.following} following</Text>{person.id!==Number(account)&&<Button theme={theme} label={person.rel===2?'Unfollow':person.rel===1?'Cancel request':'Follow'} disabled={busy} onPress={()=>{void follow()}}/>}{!person.canView&&<Text style={{color:theme.muted}}>This account’s posts are private.</Text>}</>}</>}
  </View>}
  {enabled===false&&<Text style={[styles.body,{color:theme.muted}]}>Native Posts are not enabled on this staging server.</Text>}
  {!!error&&<View style={styles.body}><Text accessibilityRole="alert" style={{color:theme.text}}>{error}</Text><Button theme={theme} label="Retry" disabled={busy} onPress={()=>{void load(null,true)}}/></View>}
  <FlatList key={(target||'home')+':'+account} data={items} keyExtractor={p=>p.pk} initialNumToRender={3} maxToRenderPerBatch={3} windowSize={5} viewabilityConfig={config} onViewableItemsChanged={onVisible}
   onRefresh={()=>{void load(null,true)}} refreshing={busy&&!items.length}
   renderItem={({item})=><Card item={item} session={session} account={account} origin={origin} theme={theme} visible={foreground&&visible.has(item.pk)} openProfile={openProfile} openComments={setSelected} change={change} onSessionLost={onSessionLost}/>}
   ListEmptyComponent={!busy&&!error&&enabled===true&&(!target||person?.canView)?<Text style={[styles.body,{color:theme.muted}]}>No posts to show.</Text>:null}
   ListFooterComponent={busy?<ActivityIndicator color={theme.accent}/>:cursor&&items.length<240?<Button theme={theme} label="Load more posts" onPress={()=>{void load(cursor)}}/>:null}
   onEndReachedThreshold={0.3} onEndReached={()=>{if(cursor&&items.length<240&&!busy&&!error)void load(cursor)}}/>
 </View>
}
const styles=StyleSheet.create({fill:{flex:1},card:{borderBottomWidth:StyleSheet.hairlineWidth,paddingBottom:12,marginBottom:8},author:{padding:14,gap:3},heading:{fontSize:19,fontWeight:'700'},body:{paddingHorizontal:14,paddingVertical:8,lineHeight:20},media:{aspectRatio:1,alignItems:'center',justifyContent:'center',overflow:'hidden'},image:{width:'100%',height:'100%'},videoLabel:{position:'absolute',bottom:8,right:8,padding:7,borderRadius:5},row:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:8,padding:10,flexWrap:'wrap'},button:{minHeight:44,paddingHorizontal:12,paddingVertical:10,borderWidth:1,borderRadius:10,justifyContent:'center'},profile:{padding:14,gap:8,borderBottomWidth:1},comment:{padding:12,gap:5,borderBottomWidth:StyleSheet.hairlineWidth},input:{minHeight:48,borderWidth:1,borderRadius:10,padding:10,marginHorizontal:12}});
