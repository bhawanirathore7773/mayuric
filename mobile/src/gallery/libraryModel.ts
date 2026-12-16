export type LibraryAccess='full'|'limited'|'denied'|'undetermined';
export type LibraryRow={id:string;kind:'image'|'source'};
export type LibraryAlbum={id:string;title:string};
export const PAGE_SIZE=30;
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const id=(v:unknown):v is string=>typeof v==='string'&&v.length>0&&v.length<=512&&!/[\u0000-\u001f\u007f]/.test(v);
export function libraryAccess(v:unknown):LibraryAccess{
 if(v==='full'||v==='limited'||v==='denied'||v==='undetermined')return v;
 throw Error('Invalid photo access state');
}
export function libraryRows(v:unknown):LibraryRow[]{
 if(!Array.isArray(v)||v.length>PAGE_SIZE||!v.every(x=>object(x)&&id(x.id)&&(x.kind==='image'||x.kind==='source'))||new Set(v.map(x=>x.id)).size!==v.length)throw Error('Invalid library page');
 return v;
}
export function libraryAlbums(v:unknown):LibraryAlbum[]{
 if(!Array.isArray(v)||v.length>200||!v.every(x=>object(x)&&id(x.id)&&typeof x.title==='string'&&x.title.length<=1024)||new Set(v.map(x=>x.id)).size!==v.length)throw Error('Invalid albums');
 return v;
}
export function toggleLibrarySelection(selected:string[],value:string):string[]{
 if(!id(value)||selected.length>5||new Set(selected).size!==selected.length||!selected.every(id))throw Error('Invalid selection');
 if(selected.includes(value))return selected.filter(x=>x!==value);
 if(selected.length===5)throw Error('Choose at most five items');
 return [...selected,value];
}
export function libraryOffset(page:number):number{
 if(!Number.isSafeInteger(page)||page<0||page>Math.floor(1000000/PAGE_SIZE))throw Error('Invalid gallery page');
 return page*PAGE_SIZE;
}
