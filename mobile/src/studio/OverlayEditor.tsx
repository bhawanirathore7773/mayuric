import React,{useEffect,useRef,useState} from 'react';
import {PanResponder,Pressable,StyleSheet,Text,TextInput,View,type GestureResponderEvent,type TextStyle} from 'react-native';
import type {Theme} from '../theme';
import type {Project} from './model';
import {BACKGROUNDS,COLORS,FONTS,STICKERS,MAX_TEXT,gestureTransform,visibleLayers,type Layer,type Transform,type Touch} from './overlays';
const seconds=(n:number)=>(n/1000).toFixed(2);
const font=(name:Layer['font']):TextStyle=>name==='bold'?{fontWeight:'800'}:name==='italic'?{fontStyle:'italic'}:name==='serif'?{fontFamily:'serif'}:name==='mono'?{fontFamily:'monospace'}:{fontWeight:'500'};
const points=(event:GestureResponderEvent):Touch[]=>event.nativeEvent.touches.map(t=>({id:t.identifier,x:t.pageX,y:t.pageY})).sort((a,b)=>String(a.id).localeCompare(String(b.id))).slice(0,2);
const transform=(l:Layer):Transform=>({x:l.x,y:l.y,scale:l.scale,rotation:l.rotation});
type CanvasProps={project:Project;position:number;selected:number|null;active:boolean;disabled:boolean;onSelect:(id:number)=>void;onStart:()=>void;onEnd:()=>void;onTransform:(id:number,value:Transform)=>void};
function LayerView({layer,width,height,selected,disabled,onSelect,onStart,onEnd,onTransform}:{layer:Layer;width:number;height:number;selected:boolean;disabled:boolean;onSelect:()=>void;onStart:()=>void;onEnd:()=>void;onTransform:(value:Transform)=>void}){
 const [draft,setDraft]=useState<Transform|null>(null),latest=useRef({layer,width,height,disabled,onSelect,onStart,onEnd,onTransform});
 latest.current={layer,width,height,disabled,onSelect,onStart,onEnd,onTransform};
 const g=useRef<{base:Transform;value:Transform;touches:Touch[];changed:boolean}|null>(null);
 const responder=useRef(PanResponder.create({
  onStartShouldSetPanResponder:()=>!latest.current.disabled,onMoveShouldSetPanResponder:()=>!latest.current.disabled,
  onPanResponderGrant:e=>{const c=latest.current,value=transform(c.layer);g.current={base:value,value,touches:points(e),changed:false};setDraft(value);c.onSelect();c.onStart()},
  onPanResponderMove:e=>{
   const state=g.current,c=latest.current;if(!state||c.disabled)return;
   const next=points(e);if(!next.length)return;
   // Rebase whenever a finger joins or leaves: the existing transform is preserved.
   if(next.length!==state.touches.length||next.some((t,i)=>t.id!==state.touches[i]?.id)){state.base=state.value;state.touches=next;return}
   const value=gestureTransform(state.base,state.touches,next,c.width,c.height);state.changed=state.changed||JSON.stringify(value)!==JSON.stringify(state.value);state.value=value;setDraft(value)
  },
  onPanResponderRelease:()=>{const state=g.current;g.current=null;setDraft(null);if(state?.changed&&!latest.current.disabled)latest.current.onTransform(state.value);latest.current.onEnd()},
  onPanResponderTerminate:()=>{g.current=null;setDraft(null);latest.current.onEnd()},onPanResponderTerminationRequest:()=>false
 })).current;
 const value=draft??layer,boxWidth=Math.max(40,width*.62),boxHeight=Math.max(36,height*.20);
 return <View {...responder.panHandlers} accessible accessibilityRole="button" accessibilityLabel={(layer.kind==='text'?'Text: ':'Sticker: ')+layer.text} accessibilityState={{selected,disabled}} accessibilityActions={[{name:'activate',label:'Select overlay'}]} onAccessibilityAction={()=>{if(!disabled)onSelect()}} style={[styles.layer,{width:boxWidth,height:boxHeight,left:value.x*width-boxWidth/2,top:value.y*height-boxHeight/2,transform:[{scale:value.scale},{rotate:value.rotation+'deg'}],borderColor:selected?'#60D5FF':'transparent'}]}>
  <Text pointerEvents="none" numberOfLines={5} style={[font(layer.font),{fontSize:Math.max(12,width*(layer.kind==='sticker'?.16:.075)),color:layer.color,backgroundColor:layer.background,textAlign:'center',padding:layer.background==='transparent'?0:4,borderRadius:5}]}>{layer.text}</Text>
 </View>
}
export function OverlayCanvas({project,position,selected,active,disabled,onSelect,onStart,onEnd,onTransform}:CanvasProps){
 const [size,setSize]=useState({width:0,height:0});
 return <View pointerEvents="box-none" onLayout={e=>setSize({width:e.nativeEvent.layout.width,height:e.nativeEvent.layout.height})} style={styles.canvas}>
  {active&&size.width>0&&size.height>0&&visibleLayers(project,position).map(layer=><LayerView key={layer.id} layer={layer} width={size.width} height={size.height} selected={selected===layer.id} disabled={disabled} onSelect={()=>onSelect(layer.id)} onStart={onStart} onEnd={onEnd} onTransform={value=>onTransform(layer.id,value)}/>)}
 </View>
}
type Props={project:Project;theme:Theme;selected:number|null;disabled:boolean;onSelect:(id:number)=>void;onAdd:(kind:Layer['kind'],text:string)=>void;onUpdate:(id:number,patch:Partial<Omit<Layer,'id'|'kind'>>)=>void;onMove:(id:number,delta:-1|1)=>void;onDelete:(id:number)=>void};
function Button({label,theme,disabled=false,selected=false,onPress}:{label:string;theme:Theme;disabled?:boolean;selected?:boolean;onPress:()=>void}){
 return <Pressable accessibilityRole="button" accessibilityState={{disabled,selected}} disabled={disabled} onPress={onPress} style={[styles.button,{borderColor:selected?theme.accent:theme.line,opacity:disabled?.5:1}]}><Text style={{color:theme.text}}>{label}</Text></Pressable>
}
export function OverlayEditor({project,theme,selected,disabled,onSelect,onAdd,onUpdate,onMove,onDelete}:Props){
 const layer=project.layers?.find(l=>l.id===selected);
 const [text,setText]=useState(''),[start,setStart]=useState('0'),[end,setEnd]=useState('0'),[error,setError]=useState('');
 useEffect(()=>{setText(layer?.text??'');setStart(seconds(layer?.startMs??0));setEnd(seconds(layer?.endMs??0));setError('')},[layer?.id,layer?.text,layer?.startMs,layer?.endMs]);
 function ms(value:string){if(!/^\d{1,3}(\.\d{1,3})?$/.test(value.trim()))throw Error('Enter seconds with up to three decimal places');return Math.round(Number(value)*1000)}
 function apply(){if(!layer)return;try{onUpdate(layer.id,{...(layer.kind==='text'?{text}:{}),startMs:ms(start),endMs:ms(end)});setError('')}catch(e){setError(e instanceof Error?e.message:'Invalid timing')}}
 return <View style={{gap:10}}>
  <Text accessibilityRole="header" style={{color:theme.text,fontWeight:'700',fontSize:18}}>Text and stickers</Text>
  <Button label="Add text" theme={theme} disabled={disabled||!project.clips.length||(project.layers?.length??0)>=8} onPress={()=>onAdd('text','Your text')}/>
  <View style={styles.row}>{STICKERS.map(s=><Button key={s} label={s} theme={theme} disabled={disabled||!project.clips.length||(project.layers?.length??0)>=8} onPress={()=>onAdd('sticker',s)}/>)}</View>
  <Text style={{color:theme.muted}}>Layers · back to front. Select a layer to edit it.</Text>
  <View style={styles.row}>{project.layers?.map(l=><Button key={l.id} label={l.text.slice(0,18)} theme={theme} selected={l.id===selected} disabled={disabled} onPress={()=>onSelect(l.id)}/>)}</View>
  {layer&&<>
   {layer.kind==='text'&&<><TextInput accessibilityLabel="Overlay text" multiline maxLength={MAX_TEXT} editable={!disabled} value={text} onChangeText={setText} style={[styles.input,{color:theme.text,borderColor:theme.line}]}/>
    <View style={styles.row}>{FONTS.map(f=><Button key={f} label={f} theme={theme} disabled={disabled} selected={layer.font===f} onPress={()=>onUpdate(layer.id,{font:f})}/>)}</View>
    <Text style={{color:theme.muted}}>Text color</Text><View style={styles.row}>{COLORS.map(c=><Button key={c} label={c} theme={theme} disabled={disabled} selected={layer.color===c} onPress={()=>onUpdate(layer.id,{color:c})}/>)}</View>
   </>}
   <Text style={{color:theme.muted}}>Background</Text><View style={styles.row}>{BACKGROUNDS.map(c=><Button key={c} label={c} theme={theme} disabled={disabled} selected={layer.background===c} onPress={()=>onUpdate(layer.id,{background:c})}/>)}</View>
   <View style={styles.row}>{([{label:'Show from',value:start,set:setStart},{label:'Hide at',value:end,set:setEnd}] as const).map(item=><View key={item.label} style={{flex:1}}><Text style={{color:theme.muted}}>{item.label} (s)</Text><TextInput accessibilityLabel={item.label+' seconds'} value={item.value} onChangeText={item.set} editable={!disabled} maxLength={8} keyboardType="decimal-pad" style={[styles.input,{borderColor:theme.line,color:theme.text}]}/></View>)}</View>
   <Button label="Apply text and timing" theme={theme} disabled={disabled} onPress={apply}/>
   <View style={styles.row}><Button label="Send backward" theme={theme} disabled={disabled} onPress={()=>onMove(layer.id,-1)}/><Button label="Bring forward" theme={theme} disabled={disabled} onPress={()=>onMove(layer.id,1)}/><Button label="Delete layer" theme={theme} disabled={disabled} onPress={()=>onDelete(layer.id)}/></View>
   <View style={styles.row}><Button label="Smaller" theme={theme} disabled={disabled} onPress={()=>onUpdate(layer.id,{scale:Math.max(.25,layer.scale-.1)})}/><Button label="Larger" theme={theme} disabled={disabled} onPress={()=>onUpdate(layer.id,{scale:Math.min(3,layer.scale+.1)})}/><Button label="Rotate left" theme={theme} disabled={disabled} onPress={()=>onUpdate(layer.id,{rotation:layer.rotation-15< -180?layer.rotation+345:layer.rotation-15})}/><Button label="Rotate right" theme={theme} disabled={disabled} onPress={()=>onUpdate(layer.id,{rotation:layer.rotation+15>180?layer.rotation-345:layer.rotation+15})}/><Button label="Reset transform" theme={theme} disabled={disabled} onPress={()=>onUpdate(layer.id,{x:.5,y:.4,scale:1,rotation:0})}/></View>
  </>}
  {layer&&<><Text style={{color:theme.muted}}>Move overlay without gestures</Text><View style={styles.row}>{([{label:'Move left',x:-.05,y:0},{label:'Move right',x:.05,y:0},{label:'Move up',x:0,y:-.05},{label:'Move down',x:0,y:.05}] as const).map(move=><Button key={move.label} label={move.label} theme={theme} disabled={disabled} onPress={()=>onUpdate(layer.id,{x:Math.max(.05,Math.min(.95,Math.round((layer.x+move.x)*100)/100)),y:Math.max(.05,Math.min(.95,Math.round((layer.y+move.y)*100)/100))})}/>)}</View></>}
  {!!error&&<Text accessibilityRole="alert" style={{color:theme.text}}>{error}</Text>}
 </View>
}
const styles=StyleSheet.create({canvas:{position:'absolute',top:0,left:0,right:0,bottom:0,overflow:'hidden'},layer:{position:'absolute',borderWidth:1,borderRadius:4,alignItems:'center',justifyContent:'center'},button:{borderWidth:1,minHeight:44,padding:9,borderRadius:8,justifyContent:'center'},row:{flexDirection:'row',flexWrap:'wrap',gap:6},input:{borderWidth:1,minHeight:44,padding:8,borderRadius:6}});
