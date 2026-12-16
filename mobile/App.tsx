import React, { useCallback, useEffect, useState } from 'react';
import { BackHandler, Pressable, ScrollView, StatusBar, StyleSheet, Text, TextInput, View, useColorScheme } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { tabs, screenCopy, type Screen } from './src/navigation';
import { dark, light, type Theme } from './src/theme';
import { readEnvironment } from './src/config';
import { getMediaCapabilities, type MediaCapabilities } from './modules/mayuric-media';

import { createSession } from './src/auth/session';
import { sessionVault } from './src/auth/vault';
import { nativeTransport,discardNativeResponse,purgeNativeAssets } from './src/api/nativeTransport';
import {Composer,Outbox} from './src/publish/Composer';
import {GalleryComposer} from './src/gallery/GalleryComposer';
import {ReelStudio} from './src/studio/ReelStudio';
import {clearLocalRecovery} from './src/publish/local';
import { FeedScreen } from './src/feed/FeedScreen';
import {ReelsScreen} from './src/reels/ReelsScreen';
const environment = readEnvironment(process.env.EXPO_PUBLIC_API_ORIGIN);
const session = environment.origin ? createSession(environment.origin,sessionVault,nativeTransport(environment.origin),discardNativeResponse) : null;
function Shell() {
  const isDark=useColorScheme()==='dark', theme=isDark?dark:light;
  const [screen,setScreen]=useState<Screen>('Home');
  const [gallery,setGallery]=useState(false);
  const [studio,setStudio]=useState(false);
  const closeStudio=useCallback(()=>setStudio(false),[]);
  const [bridge,setBridge]=useState<MediaCapabilities|null>(null);
  const [checked,setChecked]=useState(false);
  const [account,setAccount]=useState<string|null>(null);
  const [authReady,setAuthReady]=useState(!session);
  const [busy,setBusy]=useState(false);
  const [signup,setSignup]=useState(false);
  const [username,setUsername]=useState('');
  const [name,setName]=useState('');
  const [password,setPassword]=useState('');
  const [error,setError]=useState('');
  const [display,setDisplay]=useState('');
  const [ownUsername,setOwnUsername]=useState('');
  const onSessionLost=useCallback(()=>{setStudio(false);setAccount(null);setDisplay('');setOwnUsername('');setAuthReady(false);purgeNativeAssets('video')},[]);
  const loadAccount=async(id:string)=>{const me=await session!.read('me');const profile=me.me as {name?:string;username?:string};setDisplay(profile?.name||'');setOwnUsername(profile?.username||'');setAccount(id)};
  const restore=async()=>{if(!session)return;setBusy(true);setError('');try{const id=await session.restore();if(id)await loadAccount(id);else setAccount(null);setAuthReady(true)}catch(e){setAccount(null);setError(e instanceof Error?e.message:'Session unavailable');setAuthReady(false)}finally{setBusy(false)}};
  useEffect(()=>{purgeNativeAssets('video');void restore()},[]);
  const submit=async()=>{if(!session||busy)return;setBusy(true);setError('');try{const id=await session.authenticate(signup,username,password,name);setPassword('');await loadAccount(id);setScreen('Home')}catch(e){setPassword('');setError(e instanceof Error?e.message:'Authentication failed');if(session.snapshot())setAuthReady(false)}finally{setBusy(false)}};
  const logout=async()=>{if(!session||busy)return;setBusy(true);setError('');setStudio(false);setAccount(null);setDisplay('');setOwnUsername('');setAuthReady(false);try{const [revocation,cleanup]=await Promise.allSettled([session.logout(),clearLocalRecovery()]);purgeNativeAssets('image');purgeNativeAssets('source');purgeNativeAssets('video');if(revocation.status==='rejected')throw revocation.reason;if(cleanup.status==='rejected')throw cleanup.reason;setAccount(null);setDisplay('');setPassword('');setUsername('');setName('');setScreen('Home');setAuthReady(true)}catch(e){setError(e instanceof Error?e.message:'Logout failed. Retry online.')}finally{setBusy(false)}};
  const inputStyle=[styles.input,{color:theme.text,borderColor:theme.line,backgroundColor:theme.surface}];
  useEffect(()=>{let active=true;getMediaCapabilities().then(value=>{if(active)setBridge(value)}).catch(()=>{}).finally(()=>{if(active)setChecked(true)});return()=>{active=false};},[]);
  useEffect(()=>{const subscription=BackHandler.addEventListener('hardwareBackPress',()=>{if(screen==='Home')return false;setScreen('Home');return true});return()=>subscription.remove()},[screen]);
  if(session&&(!authReady||!account))return <SafeAreaView style={[styles.shell,{backgroundColor:theme.bg}]}><StatusBar barStyle={isDark?'light-content':'dark-content'}/><ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
    <Text accessibilityRole="header" style={[styles.title,{color:theme.text}]}>Mayuric</Text>
    <Text style={[styles.copy,{color:theme.muted}]}>{!authReady?'Restore your secure session':signup?'Create an account':'Sign in to your account'}</Text>
    {authReady&&<>{signup&&<TextInput accessibilityLabel="Full name" placeholder="Full name" placeholderTextColor={theme.muted} value={name} onChangeText={setName} maxLength={40} editable={!busy} style={inputStyle}/>}
    <TextInput accessibilityLabel="Username" placeholder="Username" placeholderTextColor={theme.muted} autoCapitalize="none" autoCorrect={false} value={username} onChangeText={setUsername} maxLength={20} editable={!busy} style={inputStyle}/>
    <TextInput accessibilityLabel="Password" placeholder="Password" placeholderTextColor={theme.muted} secureTextEntry autoCapitalize="none" autoCorrect={false} value={password} onChangeText={setPassword} maxLength={4096} editable={!busy} style={inputStyle}/>
    <Action label={busy?'Please wait…':signup?'Create account':'Sign in'} theme={theme} onPress={()=>{void submit()}} disabled={busy||!username.trim()||!password||signup&&!name.trim()}/>
    <Action label={signup?'Already have an account? Sign in':'Create an account'} theme={theme} disabled={busy} onPress={()=>{setSignup(!signup);setPassword('');setError('')}}/></>}
    {!authReady&&<><Action label="Retry session" theme={theme} disabled={busy} onPress={()=>{void restore()}}/><Action label="Sign out" theme={theme} disabled={busy} onPress={()=>{void logout()}}/></>}
    {!!error&&<Text accessibilityRole="alert" style={{color:theme.text}}>{error}</Text>}
    <Text style={[styles.copy,{color:theme.muted}]}>Staging: {environment.origin}</Text>
  </ScrollView></SafeAreaView>;
  if(studio&&session&&account)return <SafeAreaView style={[styles.shell,{backgroundColor:theme.bg}]}><StatusBar barStyle={isDark?'light-content':'dark-content'}/><ReelStudio key={account} session={session} account={account} origin={environment.origin!} theme={theme} onClose={closeStudio} onSessionLost={onSessionLost}/></SafeAreaView>;
  return <SafeAreaView style={[styles.shell,{backgroundColor:theme.bg}]}>
    <StatusBar barStyle={isDark?'light-content':'dark-content'}/>
    {screen!=='Reels'&&<View style={[styles.header,{borderBottomColor:theme.line}]}>
      <Text style={[styles.brand,{color:theme.text}]}>Mayuric</Text>
      {screen==='Create'&&account?<Action label={gallery?'Text / single photo':'Gallery'} theme={theme} onPress={()=>setGallery(v=>!v)}/>:<Action label="Settings" theme={theme} onPress={()=>setScreen('Settings')}/>}
    </View>}
    {screen==='Create'&&session&&account&&<View style={{paddingHorizontal:12,paddingTop:8}}><Action label="Reel Studio" theme={theme} onPress={()=>setStudio(true)}/></View>}
    {session&&account&&screen==='Reels'?<ReelsScreen key={account+':reels'} session={session} account={account} onSessionLost={onSessionLost}/>:session&&account&&ownUsername&&(screen==='Home'||screen==='Profile')?<FeedScreen key={account+':'+screen} session={session} account={account} username={ownUsername} theme={theme} initialProfile={screen==='Profile'} origin={environment.origin!} onSessionLost={onSessionLost}/>:session&&account&&screen==='Create'?(gallery?<GalleryComposer key={account+':gallery'} session={session} origin={environment.origin!} account={account} theme={theme} onDone={()=>setScreen('Home')} onSessionLost={onSessionLost}/>:<Composer key={account} session={session} origin={environment.origin!} account={account} theme={theme} onDone={()=>setScreen('Home')} onSessionLost={onSessionLost}/>):<ScrollView contentContainerStyle={styles.content}>
      <Text accessibilityRole="header" style={[styles.title,{color:theme.text}]}>{screen}</Text>
      <Text style={[styles.copy,{color:theme.muted}]}>{screenCopy[screen]}</Text>
      <View style={[styles.panel,{backgroundColor:theme.surface,borderColor:theme.line}]}>
        <Text style={[styles.heading,{color:theme.text}]}>Development foundation</Text>
        <Text style={[styles.copy,{color:theme.muted}]}>{account?'Signed in as '+display+' · Native API connection established.':'Offline development shell. Configure a staging API to sign in.'}</Text>
        {account&&<Action label="Sign out" theme={theme} disabled={busy} onPress={()=>{void logout()}}/>}{!!error&&<Text accessibilityRole="alert" style={{color:theme.text}}>{error}</Text>}
        <Text style={[styles.copy,{color:theme.text}]}>API: {environment.error || environment.origin || 'Not configured'}</Text>
        <Text style={[styles.copy,{color:theme.text}]}>Native bridge: {checked ? bridge ? bridge.platform+' · '+bridge.sdk : 'Unavailable — install a development build' : 'Checking…'}</Text>
        {bridge && <><Text style={[styles.copy,{color:theme.muted}]}>{bridge.galleryBackend}</Text><Text style={[styles.copy,{color:theme.muted}]}>{bridge.editorBackend}</Text></>}
      </View>
      {session&&account&&screen==='Settings'&&<Outbox session={session} origin={environment.origin!} account={account} theme={theme} onSessionLost={onSessionLost}/>}
      {screen==='Home' && <View style={styles.links}>{(['Stories','Chat','Calls'] as const).map(item=><Action key={item} label={item} theme={theme} onPress={()=>setScreen(item)}/>)}</View>}
    </ScrollView>}
    <View accessibilityRole="tablist" style={[styles.tabs,{backgroundColor:theme.surface,borderTopColor:theme.line}]}>
      {tabs.map(tab=><Pressable key={tab} accessibilityRole="tab" accessibilityState={{selected:screen===tab}} onPress={()=>setScreen(tab)} style={[styles.tab,screen===tab&&{backgroundColor:theme.accent}]}><Text style={{color:screen===tab?theme.onAccent:theme.text,fontWeight:screen===tab?'700':'500',fontSize:12}}>{tab}</Text></Pressable>)}
    </View>
  </SafeAreaView>;
}
function Action({label,theme,onPress,disabled=false}:{label:string;theme:Theme;onPress:()=>void;disabled?:boolean}) { return <Pressable accessibilityRole="button" accessibilityState={{disabled}} disabled={disabled} onPress={onPress} style={[styles.action,{borderColor:theme.line,backgroundColor:theme.surface}]}><Text style={{color:theme.text,fontWeight:'600'}}>{label}</Text></Pressable> }
export default function App(){return <SafeAreaProvider><Shell/></SafeAreaProvider>}
const styles=StyleSheet.create({
  input:{minHeight:48,borderWidth:1,borderRadius:12,paddingHorizontal:12,fontSize:16},shell:{flex:1},header:{minHeight:64,paddingHorizontal:20,flexDirection:'row',alignItems:'center',justifyContent:'space-between',borderBottomWidth:StyleSheet.hairlineWidth},brand:{fontSize:25,fontWeight:'800'},
  content:{padding:20,gap:16},title:{fontSize:30,fontWeight:'700'},heading:{fontSize:18,fontWeight:'700'},copy:{fontSize:15,lineHeight:23},panel:{borderWidth:1,borderRadius:18,padding:18,gap:10},links:{flexDirection:'row',flexWrap:'wrap',gap:8},action:{minHeight:48,paddingHorizontal:14,borderRadius:12,borderWidth:1,alignItems:'center',justifyContent:'center'},tabs:{flexDirection:'row',borderTopWidth:StyleSheet.hairlineWidth,padding:8,gap:4},tab:{flex:1,minHeight:48,borderRadius:12,alignItems:'center',justifyContent:'center'}
});
