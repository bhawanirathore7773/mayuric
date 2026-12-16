export type Body=Record<string,string|number|boolean>;
export type Interaction={action:'p_react'|'p_cmt_add'|'follow';body:Body};
export type Draft={clientKey:string;caption:string;audience:0|1|2;handle:string;attempt:string;staged:boolean};
export type Bound<T>={origin:string;account:string;value:T};
const key=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{32}$/.test(v);
const pk=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9]{11}$/.test(v);
export function validateInteraction(v:unknown):v is Interaction{
 if(!v||typeof v!=='object')return false;const x=v as Interaction,b=x.body;if(!b||typeof b!=='object'||Array.isArray(b))return false;
 const keys=Object.keys(b).sort().join(',');
 if(x.action==='p_react')return keys==='emoji,pk'&&pk(b.pk)&&(b.emoji===0||b.emoji===1);
 if(x.action==='follow')return keys==='id,on'&&typeof b.id==='number'&&Number.isSafeInteger(b.id)&&b.id>0&&b.id<=4294967295&&typeof b.on==='boolean';
 return x.action==='p_cmt_add'&&keys==='body,client_key,parent,pk'&&pk(b.pk)&&typeof b.body==='string'&&!!b.body.trim()&&[...b.body].length<=1000&&key(b.client_key)&&(b.parent===0||typeof b.parent==='string'&&/^[1-9]\d{0,18}$/.test(b.parent));
}
export function validateDraft(v:unknown,account:string):v is Draft{
 if(!v||typeof v!=='object')return false;const x=v as Draft;
 return key(x.clientKey)&&typeof x.caption==='string'&&[...x.caption].length<=1000&&[0,1,2].includes(x.audience)&&typeof x.handle==='string'&&(x.handle===''||x.handle.startsWith(account+'_')&&key(x.handle.slice(account.length+1)))&&typeof x.attempt==='string'&&(x.handle?key(x.attempt):x.attempt==='')&&typeof x.staged==='boolean'&&(!x.staged||!!x.handle)&&(!!x.caption.trim()||!!x.handle);
}
export function parseBound<T>(raw:string|null,origin:string,account:string,valid:(v:unknown)=>v is T):T|null{
 if(!raw)return null;try{const x=JSON.parse(raw) as Bound<T>;return x&&x.origin===origin&&x.account===account&&valid(x.value)?x.value:null}catch{return null}
}
export function publishPayload(draft:Draft):Body{
 return {client_key:draft.clientKey,caption:draft.caption,audience:draft.audience,token:draft.handle?draft.attempt:''};
}
export function sameInteraction(a:Interaction,b:Interaction){return a.action===b.action&&Object.keys(a.body).length===Object.keys(b.body).length&&Object.keys(a.body).every(k=>a.body[k]===b.body[k])}
export function receipt(value:Record<string,unknown>){
 if(value.committed===true&&pk(value.pk))return {done:true,pk:value.pk,state:String(value.state)} as const;
 if(value.committed===false&&(value.state==='missing'||value.state==='cancelled'))return {done:false,pk:null,state:value.state} as const;
 throw Error('Unrecognized publish receipt');
}
