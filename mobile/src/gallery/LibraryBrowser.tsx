import React,{useEffect,useRef,useState} from 'react';
import {AppState,Image,Linking,Pressable,ScrollView,StyleSheet,Text,View,useWindowDimensions} from 'react-native';
import type {Theme} from '../theme';
import type {GalleryAsset} from './model';
import {PAGE_SIZE,toggleLibrarySelection,type LibraryAccess,type LibraryAlbum,type LibraryRow} from './libraryModel';
import {getLibraryPermission,requestLibraryPermission,manageLibraryPermission,listLibraryAlbums,listLibraryPage,getLibraryPreview,importLibrarySelection,releaseNativeAsset,cancelLibraryImport,nativeAttemptKey} from '../api/nativeTransport';
type Props={account:string;theme:Theme;onCancel:()=>void;onSelected:(items:GalleryAsset[])=>void};
function Button({label,theme,onPress,disabled=false}:{label:string;theme:Theme;onPress:()=>void;disabled?:boolean}){
 return <Pressable accessibilityRole="button" accessibilityState={{disabled}} disabled={disabled} onPress={onPress} style={[styles.button,{borderColor:theme.line,opacity:disabled?0.5:1}]}><Text style={{color:theme.text}}>{label}</Text></Pressable>
}
function Preview({row,large=false,theme}:{row:Pick<LibraryRow,'id'>;large?:boolean;theme:Theme}){
 const [uri,setUri]=useState<string|null>(null);
 useEffect(()=>{
  let alive=true;
  getLibraryPreview(row.id).then(v=>{if(alive)setUri(v)}).catch(()=>{if(alive)setUri('')});
  return()=>{alive=false}
 },[row.id]);
 if(uri===null)return null;
 if(!uri)return <Text style={{color:theme.muted}}>Preview unavailable</Text>;
 return <Image accessibilityLabel={large?'Selected media preview':undefined} source={{uri}} resizeMode={large?'contain':'cover'} style={StyleSheet.absoluteFill}/>
}
function Tile({row,selected,theme,onPress}:{row:LibraryRow;selected:number;theme:Theme;onPress:()=>void}){
 return <Pressable accessibilityRole="button" accessibilityLabel={row.kind==='source'?'Video':'Photo'} accessibilityState={{selected:selected>0}} onPress={onPress} style={[styles.tile,{backgroundColor:theme.surface,borderColor:selected?theme.accent:theme.bg}]}>
  <Preview row={row} theme={theme}/>
  {row.kind==='source'&&<Text style={styles.video}>▶</Text>}
  {selected>0&&<Text style={[styles.badge,{color:theme.onAccent,backgroundColor:theme.accent}]}>{selected}</Text>}
 </Pressable>
}
export function LibraryBrowser({account,theme,onCancel,onSelected}:Props){
 const {height}=useWindowDimensions();
 const [multiple,setMultiple]=useState(false);
 const [access,setAccess]=useState<LibraryAccess>('undetermined'),[albums,setAlbums]=useState<LibraryAlbum[]>([]),[album,setAlbum]=useState('all'),[page,setPage]=useState(0),[rows,setRows]=useState<LibraryRow[]>([]),[selected,setSelected]=useState<string[]>([]),[busy,setBusy]=useState(false),[error,setError]=useState(''),[epoch,setEpoch]=useState(0);
 const alive=useRef(true),generation=useRef(0),importing=useRef(false),foreground=useRef(AppState.currentState==='active'),operation=useRef<string|null>(null);
 const cancelImport=()=>{if(operation.current)cancelLibraryImport(account,operation.current)};
 useEffect(()=>{alive.current=true;const sub=AppState.addEventListener('change',state=>{
  foreground.current=state==='active';if(!foreground.current)cancelImport();generation.current++;setRows([]);setAlbums([]);setSelected([]);setPage(0);setAlbum('all');setAccess('undetermined');if(foreground.current)setEpoch(v=>v+1);
 });return()=>{alive.current=false;generation.current++;cancelImport();sub.remove()}},[account]);
 useEffect(()=>{let active=true;const gen=generation.current;
  if(!foreground.current)return;
  getLibraryPermission().then(async value=>{
   if(!active||generation.current!==gen)return;setAccess(value);
   if(value==='full'||value==='limited'){const result=await listLibraryAlbums();if(active&&generation.current===gen)setAlbums(result)}
  }).catch(e=>{if(active&&generation.current===gen)setError(String(e))});
  return()=>{active=false}
 },[epoch]);
 useEffect(()=>{let active=true;const gen=generation.current;setRows([]);
  if((access!=='full'&&access!=='limited')||!foreground.current)return;
  listLibraryPage(album,page).then(v=>{
   if(!active||generation.current!==gen)return;
   setRows(v);
   if(!multiple){const first=v.find(row=>row.kind==='image')??v[0];setSelected(first?[first.id]:[])}
  }).catch(e=>{if(active&&generation.current===gen)setError(String(e))});
  return()=>{active=false}
 },[access,album,page,epoch]);
 async function permission(manage=false){
  if(busy)return;setBusy(true);setError('');
  try{if(manage)await manageLibraryPermission();else await requestLibraryPermission()}
  catch(e){if(alive.current)setError(String(e))}
  finally{if(alive.current){generation.current++;setRows([]);setSelected([]);setAlbums([]);setAlbum('all');setPage(0);setAccess('undetermined');setEpoch(v=>v+1);setBusy(false)}}
 }
 async function useSelection(){
  if(importing.current||busy||!selected.length||!foreground.current)return;
  importing.current=true;setBusy(true);setError('');const gen=generation.current;
  try{
   const key=await nativeAttemptKey();
   if(!alive.current||generation.current!==gen||!foreground.current)return;
   operation.current=key;
   const assets=await importLibrarySelection(account,key,selected);
   if(!alive.current||generation.current!==gen||!foreground.current){for(const item of assets)releaseNativeAsset(item.kind,item.handle);return}
   onSelected(assets);
  }catch(e){if(alive.current&&generation.current===gen)setError(String(e))}
  finally{operation.current=null;importing.current=false;if(alive.current)setBusy(false)}
 }
 const last=selected[selected.length-1];
 const preview=last?{id:last}:rows.find(r=>r.kind==='image')??rows[0];
 const allowed=access==='limited'||access==='full';
 const canAdvance=!busy&&allowed&&selected.length>0&&(multiple||rows.length>0);
 return <View style={{flex:1,backgroundColor:theme.bg}}>
  <View style={styles.header}>
   <Button theme={theme} label="Close" onPress={()=>{generation.current++;cancelImport();onCancel()}}/>
   <Text accessibilityRole="header" style={{color:theme.text,fontWeight:'700',fontSize:18}}>New post</Text>
   <Pressable accessibilityRole="button" accessibilityLabel="Next" accessibilityState={{disabled:!canAdvance,busy}} disabled={!canAdvance} onPress={()=>{void useSelection()}} style={styles.nextButton}><Text style={[styles.nextText,{color:canAdvance?'#1877F2':theme.muted}]}>{busy?'Wait…':'Next'}</Text></Pressable>
  </View>
  {allowed&&preview&&<View style={{backgroundColor:'#050608',height:Math.min(450,height*.38),justifyContent:'center',alignItems:'center'}}>
   <Preview key={preview.id} row={preview} large theme={theme}/>
  </View>}
  <ScrollView contentContainerStyle={styles.content}>
  {access==='denied'||access==='undetermined'?<><Text style={{color:theme.muted}}>Choose library access to browse. Only selected items are imported.</Text><Button theme={theme} label="Allow gallery access" disabled={busy} onPress={()=>{void permission()}}/><Button theme={theme} label="Open device settings" onPress={()=>{void Linking.openSettings().catch(()=>{})}}/></>:<>
   <View style={styles.options}>
    <Text style={{color:theme.text,fontWeight:'600',fontSize:16}}>{multiple?selected.length+' of 5 selected':'Recents'}</Text>
    <Button theme={theme} disabled={busy||!rows.length} label={multiple?'Select one':'Select multiple'} onPress={()=>{
     if(multiple)setSelected(preview?[preview.id]:[]);
     setMultiple(!multiple);setError('')
    }}/>
   </View>
   <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{gap:8}}>{albums.map(a=><Button key={a.id} theme={theme} label={(album===a.id?'✓ ':'')+a.title} disabled={busy} onPress={()=>{setAlbum(a.id);setPage(0)}}/>)}</ScrollView>
   <View style={styles.grid}>{rows.map(row=><Tile key={row.id} row={row} selected={selected.indexOf(row.id)+1} theme={theme} onPress={()=>{if(!busy)try{setSelected(multiple?toggleLibrarySelection(selected,row.id):[row.id]);setError('')}catch(e){setError(String(e))}}}/>)}</View>
   <View style={{flexDirection:'row',gap:8}}><Button theme={theme} label="Previous" disabled={busy||page===0} onPress={()=>setPage(p=>p-1)}/><Text style={{color:theme.text,alignSelf:'center'}}>Page {page+1}</Text><Button theme={theme} label="More photos" disabled={busy||rows.length<PAGE_SIZE} onPress={()=>setPage(p=>p+1)}/></View>
   {access==='limited'&&<><Text style={{color:theme.muted}}>Showing only the media you allowed.</Text><Button theme={theme} label="Manage permitted photos" disabled={busy} onPress={()=>{void permission(true)}}/></>}
   <Button theme={theme} label="Refresh library" disabled={busy} onPress={()=>{generation.current++;setRows([]);setSelected([]);setAlbum('all');setPage(0);setEpoch(v=>v+1)}}/>
  </>}
  {!!error&&<Text accessibilityRole="alert" style={{color:theme.text}}>{error}</Text>}
  </ScrollView>
 </View>
}
const styles=StyleSheet.create({
 content:{paddingHorizontal:8,paddingBottom:24,gap:10},
 nextButton:{minHeight:44,minWidth:64,alignItems:'center',justifyContent:'center'},
 nextText:{fontSize:16,fontWeight:'700'},
 header:{paddingHorizontal:12,paddingVertical:6,flexDirection:'row',alignItems:'center',justifyContent:'space-between'},
 options:{paddingTop:8,paddingHorizontal:6,flexDirection:'row',alignItems:'center',justifyContent:'space-between'},
 button:{minHeight:44,borderWidth:1,borderRadius:22,paddingHorizontal:14,justifyContent:'center'},
 grid:{flexDirection:'row',flexWrap:'wrap'},
 tile:{width:'25%',aspectRatio:1,borderWidth:1.5,overflow:'hidden',alignItems:'center',justifyContent:'center'},
 video:{position:'absolute',bottom:4,left:6,color:'#fff',backgroundColor:'#0008'},
 badge:{position:'absolute',right:4,top:4,width:24,height:24,borderRadius:12,overflow:'hidden',textAlign:'center',lineHeight:24,fontWeight:'700'}
});
