import React,{useEffect,useRef,useState} from 'react';
import {AppState,Image,Linking,Pressable,ScrollView,StyleSheet,Text,View} from 'react-native';
import type {Theme} from '../theme';
import type {GalleryAsset} from './model';
import {PAGE_SIZE,toggleLibrarySelection,type LibraryAccess,type LibraryAlbum,type LibraryRow} from './libraryModel';
import {getLibraryPermission,requestLibraryPermission,manageLibraryPermission,listLibraryAlbums,listLibraryPage,getLibraryPreview,importLibrarySelection,releaseNativeAsset,cancelLibraryImport,nativeAttemptKey} from '../api/nativeTransport';
type Props={account:string;theme:Theme;onCancel:()=>void;onSelected:(items:GalleryAsset[])=>void};
function Button({label,theme,onPress,disabled=false}:{label:string;theme:Theme;onPress:()=>void;disabled?:boolean}){
 return <Pressable accessibilityRole="button" accessibilityState={{disabled}} disabled={disabled} onPress={onPress} style={[styles.button,{borderColor:theme.line,opacity:disabled?0.5:1}]}><Text style={{color:theme.text}}>{label}</Text></Pressable>
}
function Tile({row,selected,theme,onPress}:{row:LibraryRow;selected:number;theme:Theme;onPress:()=>void}){
 const [uri,setUri]=useState('');
 useEffect(()=>{let alive=true;setUri('');getLibraryPreview(row.id).then(v=>{if(alive)setUri(v)}).catch(()=>{});return()=>{alive=false}},[row.id]);
 return <Pressable accessibilityRole="button" accessibilityLabel={row.kind==='source'?'Video':'Photo'} accessibilityState={{selected:selected>0}} onPress={onPress} style={[styles.tile,{backgroundColor:theme.surface,borderColor:selected?theme.text:theme.line}]}>
 {uri?<Image source={{uri}} style={styles.image}/>:<Text style={{color:theme.muted}}>Preview unavailable</Text>}
 <Text style={{color:theme.text}}>{row.kind==='source'?'Video':'Photo'}{selected?' · '+selected:''}</Text>
 </Pressable>
}
export function LibraryBrowser({account,theme,onCancel,onSelected}:Props){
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
  listLibraryPage(album,page).then(v=>{if(active&&generation.current===gen)setRows(v)}).catch(e=>{if(active&&generation.current===gen)setError(String(e))});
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
 return <ScrollView contentContainerStyle={styles.content}>
  <Text accessibilityRole="header" style={{color:theme.text,fontWeight:'700',fontSize:22}}>Photos and videos</Text>
  <Button theme={theme} label="Close gallery" onPress={()=>{generation.current++;cancelImport();onCancel()}}/>
  {access==='denied'||access==='undetermined'?<><Text style={{color:theme.muted}}>Choose library access to browse. Only selected items are imported.</Text><Button theme={theme} label="Allow gallery access" disabled={busy} onPress={()=>{void permission()}}/><Button theme={theme} label="Open device settings" onPress={()=>{void Linking.openSettings().catch(()=>{})}}/></>:<>
   {access==='limited'&&<><Text style={{color:theme.muted}}>Showing only the media you allowed.</Text><Button theme={theme} label="Manage permitted photos" disabled={busy} onPress={()=>{void permission(true)}}/></>}
   <Button theme={theme} label="Refresh library" disabled={busy} onPress={()=>{generation.current++;setRows([]);setSelected([]);setAlbum('all');setPage(0);setEpoch(v=>v+1)}}/>
   <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{gap:8}}>{albums.map(a=><Button key={a.id} theme={theme} label={(album===a.id?'✓ ':'')+a.title} disabled={busy} onPress={()=>{setAlbum(a.id);setPage(0)}}/>)}</ScrollView>
   <View style={styles.grid}>{rows.map(row=><Tile key={row.id} row={row} selected={selected.indexOf(row.id)+1} theme={theme} onPress={()=>{if(!busy)try{setSelected(toggleLibrarySelection(selected,row.id));setError('')}catch(e){setError(String(e))}}}/>)}</View>
   <View style={{flexDirection:'row',gap:8}}><Button theme={theme} label="Previous" disabled={busy||page===0} onPress={()=>setPage(p=>p-1)}/><Text style={{color:theme.text,alignSelf:'center'}}>Page {page+1}</Text><Button theme={theme} label="Next" disabled={busy||rows.length<PAGE_SIZE} onPress={()=>setPage(p=>p+1)}/></View>
   <Button theme={theme} label={busy?'Importing…':'Use '+selected.length+' selected'} disabled={busy||!selected.length} onPress={()=>{void useSelection()}}/>
  </>}
  {!!error&&<Text accessibilityRole="alert" style={{color:theme.text}}>{error}</Text>}
 </ScrollView>
}
const styles=StyleSheet.create({content:{padding:16,gap:12},button:{minHeight:44,borderWidth:1,borderRadius:8,padding:10,justifyContent:'center'},grid:{flexDirection:'row',flexWrap:'wrap',gap:6},tile:{width:'31%',borderWidth:2,padding:2,gap:2},image:{width:'100%',aspectRatio:1}});
