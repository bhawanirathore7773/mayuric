import React, { useEffect, useState } from 'react';
import { BackHandler, Pressable, ScrollView, StatusBar, StyleSheet, Text, View, useColorScheme } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { tabs, screenCopy, type Screen } from './src/navigation';
import { dark, light, type Theme } from './src/theme';
import { readEnvironment } from './src/config';
import { getMediaCapabilities, type MediaCapabilities } from './modules/mayuric-media';

const environment = readEnvironment(process.env.EXPO_PUBLIC_API_ORIGIN);
function Shell() {
  const isDark=useColorScheme()==='dark', theme=isDark?dark:light;
  const [screen,setScreen]=useState<Screen>('Home');
  const [bridge,setBridge]=useState<MediaCapabilities|null>(null);
  const [checked,setChecked]=useState(false);
  useEffect(()=>{let active=true;getMediaCapabilities().then(value=>{if(active)setBridge(value)}).catch(()=>{}).finally(()=>{if(active)setChecked(true)});return()=>{active=false};},[]);
  useEffect(()=>{const subscription=BackHandler.addEventListener('hardwareBackPress',()=>{if(screen==='Home')return false;setScreen('Home');return true});return()=>subscription.remove()},[screen]);
  return <SafeAreaView style={[styles.shell,{backgroundColor:theme.bg}]}>
    <StatusBar barStyle={isDark?'light-content':'dark-content'}/>
    <View style={[styles.header,{borderBottomColor:theme.line}]}>
      <Text style={[styles.brand,{color:theme.text}]}>Mayuric</Text>
      <Action label="Settings" theme={theme} onPress={()=>setScreen('Settings')}/>
    </View>
    <ScrollView contentContainerStyle={styles.content}>
      <Text accessibilityRole="header" style={[styles.title,{color:theme.text}]}>{screen}</Text>
      <Text style={[styles.copy,{color:theme.muted}]}>{screenCopy[screen]}</Text>
      <View style={[styles.panel,{backgroundColor:theme.surface,borderColor:theme.line}]}>
        <Text style={[styles.heading,{color:theme.text}]}>Development foundation</Text>
        <Text style={[styles.copy,{color:theme.muted}]}>Phase 1 · Offline shell. Live login, uploads and media editing are not enabled yet.</Text>
        <Text style={[styles.copy,{color:theme.text}]}>API: {environment.error || environment.origin || 'Not configured'}</Text>
        <Text style={[styles.copy,{color:theme.text}]}>Native bridge: {checked ? bridge ? bridge.platform+' · '+bridge.sdk : 'Unavailable — install a development build' : 'Checking…'}</Text>
        {bridge && <><Text style={[styles.copy,{color:theme.muted}]}>{bridge.galleryBackend}</Text><Text style={[styles.copy,{color:theme.muted}]}>{bridge.editorBackend}</Text></>}
      </View>
      {screen==='Home' && <View style={styles.links}>{(['Stories','Chat','Calls'] as const).map(item=><Action key={item} label={item} theme={theme} onPress={()=>setScreen(item)}/>)}</View>}
    </ScrollView>
    <View accessibilityRole="tablist" style={[styles.tabs,{backgroundColor:theme.surface,borderTopColor:theme.line}]}>
      {tabs.map(tab=><Pressable key={tab} accessibilityRole="tab" accessibilityState={{selected:screen===tab}} onPress={()=>setScreen(tab)} style={[styles.tab,screen===tab&&{backgroundColor:theme.accent}]}><Text style={{color:screen===tab?theme.onAccent:theme.text,fontWeight:screen===tab?'700':'500',fontSize:12}}>{tab}</Text></Pressable>)}
    </View>
  </SafeAreaView>;
}
function Action({label,theme,onPress}:{label:string;theme:Theme;onPress:()=>void}) { return <Pressable accessibilityRole="button" onPress={onPress} style={[styles.action,{borderColor:theme.line,backgroundColor:theme.surface}]}><Text style={{color:theme.text,fontWeight:'600'}}>{label}</Text></Pressable> }
export default function App(){return <SafeAreaProvider><Shell/></SafeAreaProvider>}
const styles=StyleSheet.create({
  shell:{flex:1},header:{minHeight:64,paddingHorizontal:20,flexDirection:'row',alignItems:'center',justifyContent:'space-between',borderBottomWidth:StyleSheet.hairlineWidth},brand:{fontSize:25,fontWeight:'800'},
  content:{padding:20,gap:16},title:{fontSize:30,fontWeight:'700'},heading:{fontSize:18,fontWeight:'700'},copy:{fontSize:15,lineHeight:23},panel:{borderWidth:1,borderRadius:18,padding:18,gap:10},links:{flexDirection:'row',flexWrap:'wrap',gap:8},action:{minHeight:48,paddingHorizontal:14,borderRadius:12,borderWidth:1,alignItems:'center',justifyContent:'center'},tabs:{flexDirection:'row',borderTopWidth:StyleSheet.hairlineWidth,padding:8,gap:4},tab:{flex:1,minHeight:48,borderRadius:12,alignItems:'center',justifyContent:'center'}
});
