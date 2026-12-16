import React,{useEffect,useState} from 'react';
import {Pressable,StyleSheet,Text,TextInput,View} from 'react-native';
import type {Theme} from '../theme';
import {duration,type Project} from './model';
import {defaultMix,MUSIC,type AudioTrack,type MusicId} from './audio';
type Props={project:Project;position:number;theme:Theme;disabled:boolean;recording:boolean;onMusic:(id:MusicId)=>void;onStart:()=>void;onStop:()=>void;onCancel:()=>void;onOriginal:(volume:number,muted:boolean)=>void;onEdit:(handle:string,patch:Partial<Pick<AudioTrack,'startMs'|'inMs'|'outMs'|'volume'|'muted'>>)=>void;onRemove:(handle:string)=>void;onSeek:(ms:number)=>void};
function Button({label,theme,disabled=false,onPress}:{label:string;theme:Theme;disabled?:boolean;onPress:()=>void}){return <Pressable accessibilityRole="button" accessibilityState={{disabled}} disabled={disabled} onPress={onPress} style={[styles.button,{borderColor:theme.line,opacity:disabled?.5:1}]}><Text style={{color:theme.text}}>{label}</Text></Pressable>}
const seconds=(ms:number)=>(ms/1000).toFixed(2);
function Track({track,theme,length,disabled,onEdit,onRemove,onSeek}:{track:AudioTrack;theme:Theme;length:number;disabled:boolean;onEdit:Props['onEdit'];onRemove:Props['onRemove'];onSeek:Props['onSeek']}){
 const [start,setStart]=useState(seconds(track.startMs)),[from,setFrom]=useState(seconds(track.inMs)),[end,setEnd]=useState(seconds(track.outMs)),[error,setError]=useState('');
 useEffect(()=>{setStart(seconds(track.startMs));setFrom(seconds(track.inMs));setEnd(seconds(track.outMs))},[track.startMs,track.inMs,track.outMs]);
 function apply(){try{const ms=(value:string)=>{if(!/^\d{1,3}(\.\d{1,3})?$/.test(value.trim()))throw Error('Enter seconds');return Math.round(Number(value)*1000)};onEdit(track.handle,{startMs:ms(start),inMs:ms(from),outMs:ms(end)});setError('')}catch(e){setError(e instanceof Error?e.message:'Invalid timing')}}
 return <View style={[styles.track,{borderColor:theme.line}]}>
  <Text style={{color:theme.text,fontWeight:'700'}}>{track.kind==='music'?MUSIC.find(m=>m.id===track.catalogue)?.title:'Voice-over'} · {seconds(track.durationMs)}s source</Text>
  <Pressable accessibilityRole="button" accessibilityLabel="Seek to audio start" disabled={disabled} onPress={()=>onSeek(track.startMs)} style={[styles.bar,{backgroundColor:theme.line}]}>
   <View style={{position:'absolute',left:`${track.startMs/Math.max(1,length)*100}%` as const,width:`${(track.outMs-track.inMs)/Math.max(1,length)*100}%` as const,height:22,backgroundColor:track.kind==='voice'?'#b063d3':theme.accent,borderRadius:4}}/>
  </Pressable>
  <View style={styles.row}>{([{label:'Timeline start',value:start,set:setStart},{label:'Source in',value:from,set:setFrom},{label:'Source out',value:end,set:setEnd}] as const).map(f=><View key={f.label} style={{flex:1,minWidth:80}}><Text style={{color:theme.muted}}>{f.label} (s)</Text><TextInput accessibilityLabel={f.label+' seconds'} keyboardType="decimal-pad" maxLength={8} editable={!disabled} value={f.value} onChangeText={f.set} style={[styles.input,{color:theme.text,borderColor:theme.line}]}/></View>)}</View>
  <Button label="Apply audio trim" theme={theme} disabled={disabled} onPress={apply}/>
  <Text style={{color:theme.text}}>Volume {track.volume}%{track.muted?' · muted':''}</Text>
  <View style={styles.row}>{[0,25,50,75,100].map(v=><Button key={v} label={v+'%'} theme={theme} disabled={disabled} onPress={()=>onEdit(track.handle,{volume:v})}/>)}<Button theme={theme} label={track.muted?'Unmute':'Mute'} disabled={disabled} onPress={()=>onEdit(track.handle,{muted:!track.muted})}/><Button theme={theme} label="Remove track" disabled={disabled} onPress={()=>onRemove(track.handle)}/></View>
  {!!error&&<Text accessibilityRole="alert" style={{color:theme.text}}>{error}</Text>}
 </View>
}
export function AudioEditor({project,position,theme,disabled,recording,onMusic,onStart,onStop,onCancel,onOriginal,onEdit,onRemove,onSeek}:Props){
 const mix=project.audio??defaultMix(),length=duration(project),canAdd=!disabled&&length-position>=250&&mix.tracks.length<3;
 return <View style={{gap:10}}>
  <Text accessibilityRole="header" style={{fontSize:18,fontWeight:'700',color:theme.text}}>Audio and voice-over</Text>
  <Text style={{color:theme.muted}}>Add audio at playhead {seconds(position)}s. Only original, locally generated instrumentals are included.</Text>
  <Text style={{color:theme.text}}>Original video audio · {mix.originalVolume}%{mix.originalMuted?' · muted':''}</Text>
  <View style={styles.row}>{[0,25,50,75,100].map(v=><Button key={v} theme={theme} label={v+'%'} disabled={disabled||!length} onPress={()=>onOriginal(v,mix.originalMuted)}/>)}<Button theme={theme} label={mix.originalMuted?'Unmute original':'Mute original'} disabled={disabled||!length} onPress={()=>onOriginal(mix.originalVolume,!mix.originalMuted)}/></View>
  <Text style={{color:theme.text,fontWeight:'700'}}>Original music catalogue</Text>
  {MUSIC.map(m=><Button key={m.id} label={m.title+' · 12 s'} theme={theme} disabled={!canAdd||mix.tracks.some(t=>t.kind==='music')} onPress={()=>onMusic(m.id)}/>)}
  {recording?<><Text accessibilityRole="alert" style={{color:theme.text}}>Microphone recording in progress. Video preview paused.</Text><View style={styles.row}><Button label="Stop and add voice-over" theme={theme} onPress={onStop}/><Button label="Cancel recording" theme={theme} onPress={onCancel}/></View></>:<Button label="Record voice-over" theme={theme} disabled={!canAdd} onPress={onStart}/>}
  <Text style={{color:theme.muted}}>Audio timeline · {seconds(length)} s · {mix.tracks.length}/3 tracks</Text>
  {mix.tracks.map(track=><Track key={track.handle} track={track} theme={theme} length={length} disabled={disabled} onEdit={onEdit} onRemove={onRemove} onSeek={onSeek}/>)}
 </View>
}
const styles=StyleSheet.create({row:{flexDirection:'row',flexWrap:'wrap',gap:6},button:{borderWidth:1,minHeight:44,padding:9,borderRadius:8,justifyContent:'center'},track:{borderWidth:1,borderRadius:8,padding:10,gap:8},bar:{height:22,borderRadius:4,overflow:'hidden'},input:{minHeight:44,borderWidth:1,padding:8,borderRadius:6}});
