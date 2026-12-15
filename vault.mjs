import { promises as fs,constants } from 'node:fs';
import path from 'node:path';
import {createHash,createCipheriv,createDecipheriv,randomBytes} from 'node:crypto';
import {fail} from './service.mjs';

const queue = new Map();
export const defaults=()=>({quality:320,mode:'local'});
export async function identity(req){
  const root=req.user?.directories?.root,handle=req.user?.profile?.handle;
  if(!root||!handle)fail('USER',401);
  const dir=await fs.realpath(root);
  const id=createHash('sha256').update('REWIND-v1:'+handle).digest('hex');
  return {dir,id,handle,box:path.join(dir,'.rewind-music-v1'),keys:path.join(path.dirname(dir),'.rewind-music-keys')};
}
async function read(file){
  let h;
  try{
    h=await fs.open(file,constants.O_RDONLY|(constants.O_NOFOLLOW||0));
    const s=await h.stat();
    if(!s.isFile()||s.size>24576||s.nlink!==1)throw Error('vault');
    return await h.readFile();
  }finally{await h?.close()}
}
async function secret(u,create){
  if(create)await fs.mkdir(u.keys,{recursive:true,mode:0o700});
  if((await fs.lstat(u.keys)).isSymbolicLink())throw Error('key');
  const file=path.join(u.keys,u.id);
  if(create){
    try{await fs.writeFile(file,randomBytes(32),{flag:'wx',mode:0o600})}
    catch(e){if(e.code!=='EEXIST')throw e}
  }
  return read(file);
}
export async function load(u){
  let buf;
  try{buf=await read(u.box)}catch(e){if(e.code==='ENOENT')return defaults();throw e}
  try{
    const dec=createDecipheriv('aes-256-gcm',await secret(u,false),buf.subarray(0,12));
    dec.setAAD(Buffer.from(u.id));
    dec.setAuthTag(buf.subarray(12,28));
    return JSON.parse(Buffer.concat([dec.update(buf.subarray(28)),dec.final()]).toString());
  }catch{fail('VAULT',409)}
}
async function write(u,prefs){
  const iv=randomBytes(12),enc=createCipheriv('aes-256-gcm',await secret(u,true),iv);
  enc.setAAD(Buffer.from(u.id));
  const tail=Buffer.concat([enc.update(JSON.stringify(prefs),'utf8'),enc.final()]);
  const tmp=u.box+'.'+randomBytes(8).toString('hex');
  try{
    await fs.writeFile(tmp,Buffer.concat([iv,enc.getAuthTag(),tail]),{mode:0o600,flag:'wx'});
    await fs.rename(tmp,u.box);
  }finally{await fs.rm(tmp,{force:true})}
}
export async function change(u,apply){
  const task=(queue.get(u.dir)||Promise.resolve()).catch(()=>{}).then(async()=>{
    if(!apply){
      await fs.rm(u.box,{force:true});
      try{if(!(await fs.lstat(u.keys)).isSymbolicLink())await fs.rm(path.join(u.keys,u.id),{force:true})}
      catch(e){if(e.code!=='ENOENT')throw e}
      return defaults();
    }
    const prefs=await load(u);
    apply(prefs);
    await write(u,prefs);return prefs;
  });
  queue.set(u.dir,task);
  try{return await task}finally{if(queue.get(u.dir)===task)queue.delete(u.dir)}
}
