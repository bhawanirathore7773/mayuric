import React,{useEffect,useState} from 'react';
import {Image,Pressable,StyleSheet,Text,View} from 'react-native';
import type {Theme} from '../theme';
import {duration,type Project} from './model';
import {defaultEffects,FILTERS,SPEEDS,TRANSITIONS,outputDuration,type Effects} from './effects';
import {locateTimeline} from './timeline';
import {frameThumbnails} from './native';
type Props={project:Project;account:string;position:number;theme:Theme;disabled:boolean;onChange:(patch:Partial<Effects>)=>void;onCover:()=>void;onSeek:(ms:number)=>void};
function Button({label,theme,disabled=false,selected=false,onPress}:{label:string;theme:Theme;disabled?:boolean;selected?:boolean;onPress:()=>void}){
 return <Pressable accessibilityRole="button" accessibilityState={{disabled,selected}} disabled={disabled} onPress={onPress} style={[styles.button,{borderColor:selected?theme.accent:theme.line,opacity:disabled?.5:1}]}><Text style={{color:theme.text}}>{label}</Text></Pressable>
}
const adjustments=['brightness','contrast','saturation','exposure','warmth','intensity'] as const;
export function EffectsEditor({project,account,position,theme,disabled,onChange,onCover,onSeek}:Props){
 const e=project.effects??defaultEffects(),length=duration(project),[cover,setCover]=useState('');
 const at=locateTimeline(project,e.coverMs),clip=project.clips.find(c=>c.id===at?.id),handle=clip?.handle,sourceMs=at?.sourceMs;
 useEffect(()=>{let alive=true;const controller=new AbortController();setCover('');if(handle!==undefined&&sourceMs!==undefined&&!disabled){void frameThumbnails(account,handle,[sourceMs],controller.signal).then(frames=>{if(alive)setCover(frames[0]??'')}).catch(()=>{})}return()=>{alive=false;controller.abort()}},[account,handle,sourceMs,disabled]);
 const blocked=disabled||!length;
 return <View style={{gap:10}}>
  <Text accessibilityRole="header" style={{fontSize:18,fontWeight:'700',color:theme.text}}>Filters and effects</Text>
  <Text style={{color:theme.muted}}>Applies to the entire Reel. Preview updates when an adjustment is applied.</Text>
  <View style={styles.row}>{FILTERS.map(filter=><Button key={filter} theme={theme} label={filter} disabled={blocked} selected={e.filter===filter} onPress={()=>onChange({filter})}/>)}</View>
  {adjustments.map(key=><View key={key} style={{gap:4}}><Text style={{color:theme.text}}>{key[0]?.toUpperCase()}{key.slice(1)} · {e[key]}</Text><View style={styles.row}>{[-25,-10,0,10,25].map(delta=><Button key={delta} theme={theme} disabled={blocked} label={delta===0?'Reset':delta>0?'+'+delta:String(delta)} onPress={()=>onChange({[key]:delta===0?(key==='intensity'?100:0):Math.max(key==='intensity'?0:-100,Math.min(100,e[key]+delta))})}/>)}</View></View>)}
  <Text style={{color:theme.text,fontWeight:'700'}}>Transition between clips</Text>
  <View style={styles.row}>{TRANSITIONS.map(transition=><Button key={transition} theme={theme} label={transition==='cut'?'Cut':'Fade through black'} disabled={blocked} selected={e.transition===transition} onPress={()=>onChange({transition})}/>)}{[150,300,500,1000].map(transitionMs=><Button key={transitionMs} theme={theme} label={transitionMs+' ms'} disabled={blocked||e.transition==='cut'} selected={e.transitionMs===transitionMs} onPress={()=>onChange({transitionMs})}/>)}</View>
  <Text style={{color:theme.text}}>Playback speed · {(outputDuration(project)/1000).toFixed(2)} s estimated output</Text>
  <View style={styles.row}>{SPEEDS.map(speed=><Button key={speed} theme={theme} label={speed+'×'} disabled={blocked} selected={e.speed===speed} onPress={()=>onChange({speed})}/>)}</View>
  <Text style={{color:theme.muted}}>Audio and overlays remain aligned to source-time playhead; slow or fast playback changes output duration.</Text>
  <Text style={{color:theme.text,fontWeight:'700'}}>Reel cover · {(e.coverMs/1000).toFixed(2)} s</Text>
  {!!cover&&<Image accessibilityLabel="Original selected cover frame" source={{uri:cover}} style={{width:96,height:144,borderRadius:8,backgroundColor:theme.surface}} resizeMode="contain"/>}
  <View style={styles.row}><Button theme={theme} label={'Use playhead '+(position/1000).toFixed(2)+' s'} disabled={blocked} onPress={onCover}/><Button theme={theme} label="Go to cover" disabled={blocked} onPress={()=>onSeek(e.coverMs)}/><Button theme={theme} label="Reset effects" disabled={blocked} onPress={()=>onChange({...defaultEffects(),coverMs:e.coverMs})}/></View>
  <Text style={{color:theme.muted}}>Cover thumbnail is the original frame; final rendered cover and export are separate steps.</Text>
 </View>
}
const styles=StyleSheet.create({row:{flexDirection:'row',flexWrap:'wrap',gap:6},button:{minHeight:44,borderWidth:1,borderRadius:8,padding:9,justifyContent:'center'}});
