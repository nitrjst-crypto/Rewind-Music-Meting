// User-initiated sessions. Never accept a platform QR id or URL from the browser.
import {randomUUID} from 'node:crypto';
import {service,sessionInput,fail,validateProvider} from './service.mjs';
import {change} from './vault.mjs';
const pending=new Map();
const slot=(u,p)=>u.dir+'\0'+p;
const expired=()=>fail('EXPIRED',410);
export function cancelLogin(u,p,id){
  for(const [k,j] of pending){
    if((u&&j.dir!==u.dir)||(p&&j.p!==p)||(id&&j.id!==id))continue;
    pending.delete(k);clearTimeout(j.timer);j.stop?.();j.stop=null;j.response=null;
  }
}
function check(j,signal){
  if(signal.aborted)fail('TIMEOUT',504);
  if(pending.get(j.slot)!==j||Date.now()>=j.end)expired();
}
async function api(url,body,signal,qq=false){
  const res=await fetch(url,{method:'POST',signal,redirect:'error',cache:'no-store',
    headers:{'Content-Type':qq?'application/json':'application/x-www-form-urlencoded',
      Referer:qq?'https://y.qq.com/':'https://music.163.com/'},
    body:qq?JSON.stringify(body):new URLSearchParams(body).toString()});
  if(!res.ok){await res.body?.cancel();fail(res.status===429?'LIMIT':'UPSTREAM',res.status===429?429:502)}
  const chunks=[];let len=0;
  for await(const chunk of res.body){if((len+=chunk.length)>262144)fail('SIZE',502);chunks.push(chunk)}
  let data;
  try{data=JSON.parse(Buffer.concat(chunks).toString())}catch{fail('FORMAT',502)}
  if(!data||typeof data!=='object')fail('FORMAT',502);
  return {data,headers:res.headers};
}
async function qqCall(method,param,signal){
  const {data}=await api('https://u.y.qq.com/cgi-bin/musicu.fcg',{
    comm:{ct:23,cv:0,format:'json',...(method==='Login'?{tmeLoginType:6}:{})},
    req_0:{module:'music.login.LoginServer',method,param}
  },signal,true);
  if(data.code!==0||data.req_0?.code!==0||!data.req_0.data)fail('DENIED',403);
  return data.req_0.data;
}
async function begin(j,signal,connect){
  if(j.p==='netease'){
    const {data}=await api('https://music.163.com/api/login/qrcode/unikey',{type:1},signal);
    if(data.code!==200||typeof data.unikey!=='string'||!/^[-\w]{8,256}$/.test(data.unikey))fail('DENIED',403);
    j.key=data.unikey;
    const {default:qr}=await import('./qr-encoder.mjs');
    const code=qr(0,'M');code.addData('https://music.163.com/login?codekey='+j.key);code.make();
    return code.createDataURL(6,24);
  }
  const data=await qqCall('CreateQRCode',{tmeAppID:'qqmusic'},signal);
  const img=String(data.qrcode||'').replace(/^data:image\/png;base64,/,'');
  if(!/^iVBORw0KGgo[A-Za-z0-9+/=]{50,120000}$/.test(img)||typeof data.qrcodeID!=='string'||!/^[-\w=]{8,256}$/.test(data.qrcodeID))fail('FORMAT',502);
  j.key=data.qrcodeID;
  check(j,signal);
  try{
    const listen=connect||(await import('./qq-channel.mjs')).listen;
    const stop=await listen(j.key,(type,response)=>{
      if(j.response||j.error||pending.get(j.slot)!==j)return;
      if(type==='scanned')j.state='scanned';
      else if(type==='cookies'){j.response=response;j.state='scanned';j.stop?.()}
      else j.error=type==='disconnect'?'CHANNEL':type==='timeout'?'EXPIRED':'DENIED';
    },signal);
    j.stop=stop;
    if(pending.get(j.slot)!==j||j.error){stop();fail('CHANNEL',502)}
  }catch{fail('CHANNEL',502)}
  return 'data:image/png;base64,'+img;
}
async function poll(j,signal){
  if(j.error)fail(j.error,409);
  if(j.p==='tencent'){
    if(!j.response)return;
    const c=j.response.cookies,uid=String(c?.qqmusic_uin?.value||''),token=c?.qqmusic_key?.value;
    if(!/^\d{4,16}$/.test(uid)||!Number.isSafeInteger(Number(uid))||typeof token!=='string'||!token)fail('UNVERIFIED',422);
    const a=await qqCall('Login',{musicid:Number(uid),qrCodeID:j.key,token},signal);
    if(String(a.musicid||a.str_musicid)!==uid||typeof a.musickey!=='string'||!/^[^;\s]+$/.test(a.musickey))fail('UNVERIFIED',422);
    const kind=[0,1,2,6].includes(a.loginType)?a.loginType:6;
    return sessionInput(j.p,'uin='+uid+'; qqmusic_uin='+uid+'; qqmusic_key='+a.musickey+'; tmeLoginType='+kind);
  }
  const {data,headers}=await api('https://music.163.com/api/login/qrcode/client/login',{type:1,key:j.key},signal);
  switch(Number(data.code)){
    case 801:j.state='waiting';return;
    case 802:j.state='scanned';return;
    case 800:expired();break;
    case 803:{
      const cookies=headers.getSetCookie?.()||[headers.get('set-cookie')||''];
      const token=cookies.map(s=>s.match(/(?:^|,\s*)MUSIC_U=([^;,\s]+)/)?.[1]).find(Boolean);
      if(!token)fail('UNVERIFIED',422);
      return sessionInput(j.p,'MUSIC_U='+token);
    }
    default:fail('DENIED',403);
  }
}
export async function scan(u,{server,action,id},signal,connect){
  const p=validateProvider(server),k=slot(u,p);
  let j=pending.get(k);
  if(action==='start'){
    if(j&&Date.now()-j.created<3000)fail('LIMIT',429);
    cancelLogin(u,p);
    if(pending.size>=64)fail('LIMIT',429);
    j={p,slot:k,id:randomUUID(),dir:u.dir,created:Date.now(),end:Date.now()+120000,state:'waiting',busy:true};
    pending.set(k,j);
    j.timer=setTimeout(()=>cancelLogin(u,p,j.id),120000);j.timer.unref?.();
  }else{
    if(!j||typeof id!=='string'||id!==j.id)expired();
    if(action==='cancel'){cancelLogin(u,p,id);return {state:'canceled'}}
    if(action!=='poll')fail('ACTION');
    if(j.busy||Date.now()-j.last<1500)fail('LIMIT',429);
    j.busy=true;
  }
  try{
    check(j,signal);
    if(action==='start'){
      const image=await begin(j,signal,connect);check(j,signal);
      return {id:j.id,image,state:j.state,ttl:j.end-Date.now()};
    }
    const value=await poll(j,signal);
    check(j,signal);
    if(!value)return {state:j.state};
    const ok=await service({p,type:'check'},{[p]:value},signal);
    if(!ok?.verified)fail('UNVERIFIED',422);
    check(j,signal);
    await change(u,cfg=>{check(j,signal);cfg[p]=value});
    cancelLogin(u,p,id);
    return {state:'verified'};
  }catch(e){
    cancelLogin(u,p,j.id);
    if(signal.aborted)fail('TIMEOUT',504);
    if(e.issue)throw e;
    fail('UPSTREAM',502);
  }finally{j.last=Date.now();j.busy=false}
}
