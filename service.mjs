// Only these two providers, only HTTPS, and no caller-supplied upstream URLs.
import Meting from './vendor/meting.js';
export const providers = ['netease','tencent'];
export function fail(code,status=400){ throw Object.assign(new Error(code),{issue:code,status}); }
export function validateProvider(p){ if(!providers.includes(p))fail('PROVIDER');return p; }
const netId=/^[1-9]\d{0,18}$/, qqId=/^[a-zA-Z0-9_-]{3,80}$/;
const trim=(v,n=160)=>String(v??'').replace(/[\u0000-\u001f]/g,' ').trim().slice(0,n);
const origins={
  netease:['music.163.com'],
  tencent:['c.y.qq.com','u.y.qq.com']
};
export function sessionInput(p,v){
  validateProvider(p);
  if(typeof v!=='string'||v.length>3500||/[\r\n]/.test(v))fail('SESSION');
  const keys=p==='netease'?['MUSIC_U']:['uin','qqmusic_key','qm_keyst','qqmusic_uin','wxuin','wxunionid','login_type','tmeLoginType'];
  const data={};
  for(const pair of v.trim().split(';')){
    if(!pair.trim())continue;
    const sep=pair.indexOf('='), key=pair.slice(0,sep).trim(), value=pair.slice(sep+1).trim();
    if(sep<1||!keys.includes(key)||!value||!/^[\x21-\x7e]+$/.test(value)||/[,;"\\]/.test(value)||key in data)fail('SESSION');
    data[key]=value;
  }
  if(p==='netease'&&!(data.MUSIC_U?.length>=16))fail('SESSION');
  if(p==='tencent'&&(!/^o?0*[1-9]\d{3,17}$/.test(data.uin||data.qqmusic_uin||'')||
    Math.max(data.qqmusic_key?.length||0,data.qm_keyst?.length||0)<12))fail('SESSION');
  return Object.entries(data).map(([k,v])=>k+'='+v).join('; ');
}
const qqNumber=s=>s?.match(/(?:^|;\s*)(?:uin|qqmusic_uin)=o?0*(\d+)/)?.[1];
export function mediaUrl(p,value){
  if(!value)fail('UNAVAILABLE',403);
  let u;try{u=new URL(value)}catch{fail('INVALID_MEDIA',502)}
  const ok=p==='netease'?/\.music\.(?:126|163)\.net$/:/\.(?:stream\.qq\.com|stream\.qqmusic\.qq\.com|music\.tc\.qq\.com|music\.qq\.com|y\.qq\.com|qqmusic\.qq\.com)$/;
  if(!['http:','https:'].includes(u.protocol)||u.port||u.username||u.password||
    (!ok.test(u.hostname)&&!(p==='tencent'&&u.hostname==='aqqmusic.tc.qq.com'))||
    /\/(?:404|login)(?:[/?#.]|$)|(?:preview|trial|audition)/i.test(u.href))fail('INVALID_MEDIA',403);
  u.protocol='https:';return u.href;
}
function parseJSON(s){
  try{return JSON.parse(s)}catch{fail('FORMAT',502)}
}
async function small(r){
  const parts=[];let size=0;
  for await(const part of r.body||[]){
    if((size+=part.length)>6*1024*1024)fail('SIZE',502);
    parts.push(part);
  }
  return Buffer.concat(parts).toString('utf8').replace(/^\uFEFF/,'').trim();
}
function guard(d){
  if(!d||typeof d!=='object')fail('FORMAT',502);
  for(const x of [d,d.data?.[0],d.req_0,d.req_0?.data?.midurlinfo?.[0]].filter(Boolean)){
    if([301,401,403,451,-460].includes(Number(x.code))||x.freeTrialInfo||x.trial||x.isTrial||x.preview||x.needPay||/版权|登录|会员|仅限试听|无权|forbidden|trial|preview/i.test(String(x.message||x.msg||'')))fail('UNAVAILABLE',403);
    if(x.code===429)fail('LIMIT',429);
  }
}
class LocalMeting extends Meting{
  constructor(p,sess,signal,transport){
    super(p);this.signal=signal;this.transport=transport;
    if(sess){
      const token=sessionInput(p,sess);
      this.cookie([this.header.Cookie,token].filter(Boolean).join('; '));
    }
    this.format(true);
  }
  async _curl(raw,body){
    const url=new URL(raw);
    if(url.protocol!=='https:'||url.port||url.username||url.password||!origins[this.server].includes(url.hostname))fail('ORIGIN',403);
    const headers={...this.header};delete headers.Connection;
    const opts={method:body?'POST':'GET',headers,signal:this.signal,redirect:'error',cache:'no-store'};
    if(body)opts.body=new URLSearchParams(body).toString();
    const r=await this.transport(url,opts);
    if(!r.ok){await r.body?.cancel();fail(r.status===429?'LIMIT':r.status===401||r.status===403?'UNAVAILABLE':'UPSTREAM',r.status===429?429:[401,403].includes(r.status)?403:502)}
    let rawText=await small(r);
    if(this.server==='tencent'){
      // Accept both plain JSON and the known callback wrapper. Never evaluate remote JS.
      rawText=rawText.replace(/^[\w.]+\(\s*(\{[\s\S]*\})\s*\);?$/,'$1');
    }
    const decoded=parseJSON(rawText);guard(decoded);
    if(![0,200].includes(Number(decoded.code??0)))fail('UNAVAILABLE',403);
    this.raw=rawText;
    return this;
  }
}
function catalog(m,d,kind,limit){
  const net=m.server==='netease';
  let rows=net?(kind==='search'?d.result?.songs:kind==='playlist'?d.playlist?.tracks:d.songs)
     :(kind==='search'?d.data?.song?.list:kind==='playlist'?(d.data?.cdlist||d.cdlist)?.[0]?.songlist:d.data);
  if(kind==='search'&&!rows&&(d.result?.songCount===0||d.data?.song?.totalnum===0))rows=[];
  if(rows&&!Array.isArray(rows)&&kind==='details')rows=[rows];
  if(!Array.isArray(rows))fail('FORMAT',502);
  const out=[],seen=new Set();
  for(let item of rows){
    if(!item)continue;
    if(net)item={...item,al:item.al||item.album||{},ar:item.ar||item.artists||[]};
    let t;try{t=m.provider.format(item)}catch{continue}
    const id=String(t.id??'');
    if(seen.has(id)||!(net?netId:qqId).test(id)||!trim(t.name))continue;
    seen.add(id);
    out.push({source:m.server,id,name:trim(t.name),artist:t.artist.slice(0,15).map(a=>trim(a,90)).filter(Boolean),
      album:trim(t.album),pic_id:trim(t.pic_id,90),url_id:id,lyric_id:id});
    if(out.length>=limit)break;
  }
  if(rows.length&&!out.length)fail('FORMAT',502);
  return out;
}
export function queryInput(q){
  const p=validateProvider(q.server),type=q.type==='song'?'details':q.type;
  if(!['search','details','playlist','url','lyric','pic','picture'].includes(type))fail('TYPE');
  const id=typeof q.id==='string'?q.id.trim():'';
  if(type==='search'?(!id||id.length>100||/[\r\n]|https?:\/\/|MUSIC_U=|qqmusic_key=|qm_keyst=/i.test(id)):
    !(p==='netease'||type==='playlist'?netId:qqId).test(id))fail('ID');
  const max=type==='playlist'?200:40;
  return {p,type,id,limit:Math.max(1,Math.min(max,Math.floor(Number(q.limit)|| (type==='playlist'?100:15))))};
}
export async function service({p,type,id,limit},prefs={},signal,transport=fetch){
  const sess=prefs[p]||'',m=new LocalMeting(p,sess,signal,transport);
  if(type==='check'||type==='mine'){
    if(!sess)fail('NO_SESSION',400);
    let user;
    if(p==='netease'){
      await m._curl('https://music.163.com/api/nuser/account/get',{});
      const a=parseJSON(m.raw);user=String(a.profile?.userId||a.account?.id||'');
      if(!netId.test(user))fail('UNVERIFIED',422);
      if(type==='check')return {verified:true};
      await m._curl('https://music.163.com/api/user/playlist',{uid:user,limit:100,offset:0});
      const lists=parseJSON(m.raw).playlist;
      if(!Array.isArray(lists))fail('FORMAT',502);
      return lists.slice(0,100).map(l=>({id:String(l.id),name:trim(l.name)})).filter(l=>netId.test(l.id));
    }
    // GetLoginUserInfo requires an authenticated session. Never treat a public
    // lookup of the user's own number as proof that the account is connected.
    const uid=qqNumber(sess);
    const comm={ct:23,cv:0,format:'json',uin:uid,
      authst:sess.match(/(?:^|;\s*)(?:qqmusic_key|qm_keyst)=([^;]+)/)?.[1],
      tmeLoginType:Number(sess.match(/(?:^|;\s*)tmeLoginType=(\d+)/)?.[1]||0)};
    const cgi=async(module,method,param)=>{
      const r=await transport(new URL('https://u.y.qq.com/cgi-bin/musicu.fcg'),{
        method:'POST',signal,redirect:'error',cache:'no-store',headers:{'Content-Type':'application/json',Referer:'https://y.qq.com/',Cookie:sess},
        body:JSON.stringify({comm,req_0:{module,method,param}})});
      if(!r.ok){await r.body?.cancel();fail(r.status===429?'LIMIT':'UPSTREAM',r.status===429?429:502)}
      const d=parseJSON(await small(r));
      if(d?.code!==0||d.req_0?.code!==0||!d.req_0.data||Number(d.req_0.data.code||0)!==0)fail('UNVERIFIED',422);
      return d.req_0.data;
    };
    let profile;
    try{profile=await cgi('music.UserInfo.userInfoServer','GetLoginUserInfo',{})}
    catch(e){if(!['FORMAT','UNVERIFIED'].includes(e.issue))throw e}
    const actual=profile?.musicid||profile?.musicId||profile?.uin||profile?.userInfo?.uin||profile?.userInfo?.musicid;
    if(actual&&String(actual)!==uid)fail('UNVERIFIED',422);
    if(!actual){
      // Fallback for web sessions from v1.0. No target user in the URL.
      await m._curl('https://c.y.qq.com/rsc/fcgi-bin/fcg_get_profile_homepage.fcg?format=json&platform=yqq.json');
      const web=parseJSON(m.raw).data;
      if(!uid||String(web?.creator?.uin||web?.uin||'')!==uid)fail('UNVERIFIED',422);
      if(type==='mine'){
        const rows=[...(web.mydiss?.list||[]),...(web.mylike?.list||[])];
        const valid=rows.map(l=>({id:String(l.dissid||l.tid||''),name:trim(l.title||l.dissname)})).filter(l=>netId.test(l.id));
        if(valid.length)return valid.slice(0,100);
      }
    }
    if(type==='check')return {verified:true};
    const a=await cgi('music.musicasset.PlaylistBaseRead','GetPlaylistByUin',{uin:uid});
    const lists=(Array.isArray(a.v_playlist)?a.v_playlist:[]).filter(l=>l&&!l.invalid)
      .map(l=>({id:String(l.tid||l.id||l.dissid||''),name:trim(l.title||l.dissname||l.name||l.dirName)})).filter(l=>netId.test(l.id));
    if(!lists.length)fail('NO_LIST',422);
    return lists.slice(0,100);
  }
  if(['search','details','playlist'].includes(type)){
    m.format(false);
    const raw=type==='search'?await m.search(id,{limit}):type==='playlist'?await m.playlist(id):await m.song(id);
    const rows=catalog(m,parseJSON(raw),type,limit);
    if(type==='details'){
      const target=rows.find(x=>x.id===id);
      if(!target)fail('NO_MATCH',404);
      return target;
    }
    return rows;
  }
  if(type==='pic'||type==='picture'){
    const {url}=parseJSON(await m.pic(id));
    if(!/^https:\/\/(?:y\.gtimg\.cn|p[0-9]\.music\.126\.net)\//.test(url))fail('INVALID_MEDIA',403);
    return {url};
  }
  if(type==='lyric'){
    let d;
    if(p==='tencent'){
      m.format(false);
      const raw=parseJSON(await m.lyric(id));
      const decode=x=>typeof x==='string'?m.provider.decodeHtmlEntities(Buffer.from(x,'base64').toString('utf8')):'';
      d={lyric:decode(raw.lyric),tlyric:decode(raw.trans)};
    }else d=parseJSON(await m.lyric(id));
    return {lyric:String(d.lyric||'').slice(0,65000),tlyric:String(d.tlyric||'').slice(0,65000)};
  }
  if(type!=='url')fail('TYPE');
  const d=parseJSON(await m.url(id,prefs.quality||320));
  return {url:mediaUrl(p,d.url),br:Number(d.br)||0,size:Number(d.size)||0};
}
