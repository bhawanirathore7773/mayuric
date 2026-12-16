import React,{useEffect,useRef,useState} from 'react';
import {Image,PanResponder,Pressable,ScrollView,StyleSheet,Text,View,type GestureResponderEvent} from 'react-native';
import type {Theme} from '../theme';
import {duration,type Clip,type Project} from './model';
import {frameThumbnails} from './native';
import {clamp,frameTimes,locateTimeline,scrubPosition,timelineSegments,trimBounds,zoomScale} from './timeline';
const seconds=(ms:number)=>(ms/1000).toFixed(2);
function distance(e:GestureResponderEvent){const [a,b]=e.nativeEvent.touches;if(!a||!b)return 0;return Math.hypot(a.pageX-b.pageX,a.pageY-b.pageY)}
type TimelineProps={project:Project;account:string;theme:Theme;selected:number|null;position:number;active:boolean;disabled:boolean;onSelect:(id:number,position:number)=>void;onSeek:(ms:number)=>void;onInteractionStart:()=>void};
export function Timeline({project,account,theme,selected,position,active,disabled,onSelect,onSeek,onInteractionStart}:TimelineProps){
 const [zoom,setZoom]=useState(1),[width,setWidth]=useState(1),[drag,setDrag]=useState<number|null>(null),[frames,setFrames]=useState<Record<number,string[]>>({});
 const zoomRef=useRef(1),gesture=useRef({base:0,zoom:1,pinch:false,position:0}),latest=useRef({width,project,position,disabled,onSeek,onInteractionStart});
 latest.current={width,project,position,disabled,onSeek,onInteractionStart};
 const key=JSON.stringify(project.clips);
 useEffect(()=>{
  let alive=true;const controller=new AbortController();setFrames({});
  if(!active)return;
  // Sequential clip batches keep at most one decoder task in flight per timeline.
  (async()=>{for(const clip of project.clips){if(!alive)return;try{const values=await frameThumbnails(account,clip.handle,frameTimes(clip),controller.signal);if(alive)setFrames(old=>({...old,[clip.id]:values}))}catch{}}})();
  return()=>{alive=false;controller.abort()};
 },[account,key,active]);
 const ruler=useRef(PanResponder.create({
  onStartShouldSetPanResponder:()=>!latest.current.disabled,onMoveShouldSetPanResponder:()=>!latest.current.disabled,
  onPanResponderGrant:e=>{const current=latest.current;current.onInteractionStart();const x=e.nativeEvent.locationX;const ms=scrubPosition(x,current.width,duration(current.project));const d=distance(e);gesture.current={base:d,zoom:zoomRef.current,pinch:d>0,position:ms};if(!d)setDrag(ms)},
  onPanResponderMove:(e,g)=>{
   const current=latest.current,d=distance(e),s=gesture.current;if(current.disabled)return;
   if(d>0){if(!s.pinch||s.base<=0){s.pinch=true;s.base=d;s.zoom=zoomRef.current}const next=zoomScale(s.zoom,d/s.base);zoomRef.current=next;setZoom(next);setDrag(null);return}
   if(s.pinch)return;
   const ms=clamp(Math.round(s.position+g.dx/current.width*duration(current.project)),0,duration(current.project));setDrag(ms);
  },
  onPanResponderRelease:(_,g)=>{const current=latest.current,s=gesture.current;if(current.disabled){setDrag(null);return}if(!s.pinch)current.onSeek(clamp(Math.round(s.position+g.dx/current.width*duration(current.project)),0,duration(current.project)));else current.onSeek(current.position);setDrag(null)},
  onPanResponderTerminate:()=>{setDrag(null);if(!latest.current.disabled)latest.current.onSeek(latest.current.position)},onPanResponderTerminationRequest:()=>false
 })).current;
 const total=duration(project),shown=drag??position,location=locateTimeline(project,shown);
 const trackWidth=Math.max(width,total/1000*30*zoom),pxPerMs=total?trackWidth/total:0;
 return <View style={{gap:8}}>
  <Text style={{color:theme.text,fontWeight:'700'}}>Timeline · {seconds(shown)} / {seconds(total)} s · {zoom.toFixed(1)}×</Text>
  <View onLayout={e=>setWidth(Math.max(1,e.nativeEvent.layout.width))} {...ruler.panHandlers} accessible accessibilityRole="adjustable" accessibilityState={{disabled}} accessibilityLabel="Timeline playhead; drag to scrub or pinch to zoom" accessibilityValue={{min:0,max:Math.round(total/1000),now:Math.round(shown/1000)}} accessibilityActions={[{name:'increment',label:'Forward one second'},{name:'decrement',label:'Back one second'}]} onAccessibilityAction={e=>{if(!disabled)onSeek(clamp(position+(e.nativeEvent.actionName==='increment'?1000:-1000),0,total))}} style={[styles.ruler,{backgroundColor:theme.surface,borderColor:theme.line}]}>
   <View pointerEvents="none" style={[styles.progress,{width:`${total?shown/total*100:0}%` as const,backgroundColor:theme.accent}]}/>
   <View pointerEvents="none" style={[styles.playhead,{left:total?clamp(shown/total*width,0,width-2):0,backgroundColor:theme.text}]}/>
  </View>
  <View style={{flexDirection:'row',alignItems:'center',gap:8}}>{[1,2,4,6].map(z=><Pressable accessibilityRole="button" accessibilityState={{selected:zoom===z,disabled}} disabled={disabled} key={z} onPress={()=>{zoomRef.current=z;setZoom(z)}} style={[styles.zoom,{borderColor:zoom===z?theme.accent:theme.line}]}><Text style={{color:theme.text}}>{z}×</Text></Pressable>)}</View>
  <ScrollView horizontal showsHorizontalScrollIndicator>
   <View style={{width:trackWidth,minHeight:80,flexDirection:'row',position:'relative'}}>
    {timelineSegments(project).map(({clip,start,end},index)=><Pressable key={clip.id} accessibilityRole="button" accessibilityState={{selected:selected===clip.id,disabled}} disabled={disabled} accessibilityLabel={'Clip '+(index+1)+', '+seconds(end-start)+' seconds'} onPress={()=>onSelect(clip.id,start)} style={{width:(end-start)*pxPerMs,height:76,borderWidth:2,borderColor:selected===clip.id?theme.accent:theme.line,overflow:'hidden',backgroundColor:theme.surface}}>
      <View style={{flex:1,flexDirection:'row'}}>{(frames[clip.id]??['','','']).map((uri,i)=>uri?<Image key={i} source={{uri}} style={{flex:1,height:52}} resizeMode="cover"/>:<View key={i} style={{flex:1,backgroundColor:theme.line}}/>)}</View>
      <Text numberOfLines={1} style={{color:theme.text,fontSize:11}}>Clip {index+1} · {seconds(end-start)}s</Text>
    </Pressable>)}
    {!!total&&<View pointerEvents="none" style={[styles.playhead,{left:clamp(shown*pxPerMs,0,trackWidth-2),height:76,backgroundColor:theme.accent}]}/>}
   </View>
  </ScrollView>
  {location&&<Text style={{color:theme.muted}}>Playhead source: {seconds(location.sourceMs)} s</Text>}
 </View>
}
type TrimProps={project:Project;clip:Clip;theme:Theme;disabled:boolean;onTrim:(start:number,end:number)=>void;onInteractionStart:()=>void;onInteractionCancel:()=>void};
export function TrimHandles({project,clip,theme,disabled,onTrim,onInteractionStart,onInteractionCancel}:TrimProps){
 const [width,setWidth]=useState(1),[draft,setDraft]=useState<{startMs:number;endMs:number}|null>(null);
 const source=project.sources.find(s=>s.handle===clip.handle),length=source?.durationMs??1;
 const latest=useRef({project,clip,width,length,disabled,onTrim,onInteractionStart,onInteractionCancel});latest.current={project,clip,width,length,disabled,onTrim,onInteractionStart,onInteractionCancel};
 const gesture=useRef({clip,project,width,length});
 const make=(edge:'start'|'end')=>PanResponder.create({
  onStartShouldSetPanResponder:()=>!latest.current.disabled,onMoveShouldSetPanResponder:()=>!latest.current.disabled,
  onPanResponderGrant:()=>{const c=latest.current;c.onInteractionStart();gesture.current={clip:c.clip,project:c.project,width:c.width,length:c.length};setDraft(c.clip)},
  onPanResponderMove:(_,g)=>{const c=gesture.current;setDraft(trimBounds(c.project,c.clip,edge,g.dx/c.width*c.length))},
  onPanResponderRelease:(_,g)=>{const c=gesture.current,result=trimBounds(c.project,c.clip,edge,g.dx/c.width*c.length);setDraft(null);if(latest.current.clip.id===c.clip.id&&!latest.current.disabled)latest.current.onTrim(result.startMs,result.endMs);else latest.current.onInteractionCancel()},
  onPanResponderTerminate:()=>{setDraft(null);latest.current.onInteractionCancel()},onPanResponderTerminationRequest:()=>false
 });
 const left=useRef(make('start')).current,right=useRef(make('end')).current;
 const bounds=draft??clip;
 return <View style={{gap:6}}>
  <Text style={{color:theme.text}}>Drag handles · {seconds(bounds.startMs)}–{seconds(bounds.endMs)} s</Text>
  <View onLayout={e=>setWidth(Math.max(1,e.nativeEvent.layout.width))} style={[styles.trim,{backgroundColor:theme.surface,borderColor:theme.line}]}>
   <View pointerEvents="none" style={{position:'absolute',height:42,left:bounds.startMs/length*width,width:(bounds.endMs-bounds.startMs)/length*width,backgroundColor:theme.accent,opacity:.35}}/>
   {([{name:'start',value:bounds.startMs,responder:left},{name:'end',value:bounds.endMs,responder:right}] as const).map(item=><View key={item.name} {...item.responder.panHandlers} accessible accessibilityRole="adjustable" accessibilityLabel={'Trim '+item.name+' handle'} accessibilityValue={{text:seconds(item.value)+' seconds'}} accessibilityActions={[{name:'increment'},{name:'decrement'}]} onAccessibilityAction={e=>{if(disabled)return;const next=trimBounds(project,clip,item.name,e.nativeEvent.actionName==='increment'?250:-250);onTrim(next.startMs,next.endMs)}} style={[styles.handle,{left:clamp(item.value/length*width-14,0,Math.max(0,width-28)),backgroundColor:theme.accent}]}><Text style={{color:theme.onAccent,fontWeight:'700'}}>‖</Text></View>)}
  </View>
 </View>
}
const styles=StyleSheet.create({ruler:{height:44,borderWidth:1,borderRadius:6,overflow:'hidden',justifyContent:'center'},progress:{height:6,opacity:.5},playhead:{position:'absolute',top:0,width:2,height:44},zoom:{borderWidth:1,minHeight:44,padding:8,borderRadius:6},trim:{height:44,borderWidth:1,borderRadius:6},handle:{position:'absolute',top:0,width:28,height:42,alignItems:'center',justifyContent:'center',borderRadius:5}});
