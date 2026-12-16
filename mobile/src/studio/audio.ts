import type {History,Project} from './model.ts';
export const MUSIC=[{id:'dawn',title:'Dawn — original instrumental'},{id:'pulse',title:'Pulse — original instrumental'},{id:'drift',title:'Drift — original instrumental'}] as const;
export type MusicId=typeof MUSIC[number]['id'];
export type AudioSource={handle:string;durationMs:number;bytes:number;kind:'music'|'voice';catalogue?:MusicId};
export type AudioTrack=AudioSource&{startMs:number;inMs:number;outMs:number;volume:number;muted:boolean};
export type AudioMix={originalVolume:number;originalMuted:boolean;tracks:AudioTrack[]};
export const MAX_AUDIO_TRACKS=3,MAX_AUDIO_FILES=6,MAX_AUDIO_BYTES=20_000_000;
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const integer=(v:unknown,min:number,max:number):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=min&&v<=max;
const gain=(v:unknown):v is number=>integer(v,0,100);
const total=(p:Project)=>p.clips.reduce((n,c)=>n+c.endMs-c.startMs,0);
export const defaultMix=():AudioMix=>({originalVolume:100,originalMuted:false,tracks:[]});
export function validAudioSource(v:unknown,account:string):v is AudioSource{
 return object(v)&&/^[1-9]\d{0,19}$/.test(account)&&typeof v.handle==='string'&&v.handle.startsWith(account+'_')&&/^[a-f0-9]{32}$/.test(v.handle.slice(account.length+1))&&integer(v.durationMs,250,120000)&&integer(v.bytes,1,8_000_000)&&(v.kind==='voice'&&v.catalogue===undefined||v.kind==='music'&&MUSIC.some(m=>m.id===v.catalogue));
}
export function validMix(v:unknown,account:string,length:number):v is AudioMix{
 if(!object(v)||!gain(v.originalVolume)||typeof v.originalMuted!=='boolean'||!Array.isArray(v.tracks)||v.tracks.length>MAX_AUDIO_TRACKS)return false;
 const handles=new Set<string>();let bytes=0,music=0;
 for(const candidate of v.tracks){
  const t:unknown=candidate;if(!object(t))return false;
  const {startMs,inMs,outMs,volume,muted}=t;
  if(!validAudioSource(t,account)||handles.has(t.handle)||!integer(startMs,0,length)||!integer(inMs,0,t.durationMs)||!integer(outMs,0,t.durationMs)||outMs-inMs<250||startMs+outMs-inMs>length||!gain(volume)||typeof muted!=='boolean')return false;
  handles.add(t.handle);bytes+=t.bytes;if(t.kind==='music')music++;
 }
 return music<=1&&bytes<=MAX_AUDIO_BYTES;
}
export function addAudio(p:Project,source:AudioSource,position:number,account:string):Project{
 const mix=p.audio??defaultMix(),length=total(p);
 if(!validAudioSource(source,account)||!Number.isFinite(position)||length<250||mix.tracks.length>=MAX_AUDIO_TRACKS||mix.tracks.some(t=>t.handle===source.handle||source.kind==='music'&&t.kind==='music'))throw Error('Audio track limit reached or invalid source');
 const startMs=Math.max(0,Math.min(length-250,Math.round(position)));
 const next={...mix,tracks:[...mix.tracks,{...source,startMs,inMs:0,outMs:Math.min(source.durationMs,length-startMs),volume:source.kind==='music'?40:90,muted:false}]};
 if(!validMix(next,account,length))throw Error('Invalid audio track');return {...p,audio:next};
}
export function editAudio(p:Project,account:string,handle:string,patch:Partial<Pick<AudioTrack,'startMs'|'inMs'|'outMs'|'volume'|'muted'>>):Project{
 const mix=p.audio??defaultMix();if(!mix.tracks.some(t=>t.handle===handle))throw Error('Audio unavailable');
 const next={...mix,tracks:mix.tracks.map(t=>t.handle===handle?{...t,...patch}:t)};
 if(!validMix(next,account,total(p)))throw Error('Audio timing or volume exceeds limits');return {...p,audio:next};
}
export function originalAudio(p:Project,account:string,volume:number,muted:boolean):Project{
 const next={...(p.audio??defaultMix()),originalVolume:volume,originalMuted:muted};if(!validMix(next,account,total(p)))throw Error('Invalid original audio volume');return {...p,audio:next};
}
export function removeAudio(p:Project,handle:string):Project{const mix=p.audio??defaultMix();return {...p,audio:{...mix,tracks:mix.tracks.filter(t=>t.handle!==handle)}}}
export function reconcileAudio(p:Project):Project{
 if(!p.audio)return p;const length=total(p);return {...p,audio:{...p.audio,tracks:p.audio.tracks.flatMap(t=>{const outMs=Math.min(t.outMs,t.inMs+length-t.startMs);return outMs-t.inMs>=250?[{...t,outMs}]:[]})}};
}
export function retainedAudio(h:History):Set<string>{return new Set([...h.past,h.present,...h.future].flatMap(p=>p.audio?.tracks.map(t=>t.handle)??[]))}
export function audioAt(track:AudioTrack,position:number):number|null{return !track.muted&&track.volume>0&&position>=track.startMs&&position<track.startMs+track.outMs-track.inMs?track.inMs+position-track.startMs:null}
