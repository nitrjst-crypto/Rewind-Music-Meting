import {scan,cancelLogin} from './login.mjs';
import {fileURLToPath} from 'node:url';
import {readFile} from 'node:fs/promises';
import {Readable} from 'node:stream';
import {pipeline} from 'node:stream/promises';
import {service,queryInput,validateProvider,sessionInput,fail} from './service.mjs';
import {identity,load,change} from './vault.mjs';
export const info={id:'rewind-music',name:'REWIND · 本地音乐',description:'按酒馆用户隔离的网易云和 QQ 音乐服务'};
const counters=new Map(),inFlight=new Map();
const plugin='rewind-music',version='1.2.0';

function access(req){
  const host=req.get('host');
  const origin=req.get('origin');
  const site=req.get('sec-fetch-site');
  if(!host||site&&!['same-origin','none'].includes(site))fail('ORIGIN',403);
  if(origin&&!['https://'+host,'http://'+host].includes(origin))fail('ORIGIN',403);
  if(req.method==='POST'&&(!req.is('application/json')||req.get('x-rewind-panel')!=='1'||!origin))fail('ORIGIN',403);
  const local=/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(host)&&
   ['::1','127.0.0.1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress)&&!req.headers.forwarded&&!req.headers['x-forwarded-for'];
  return local||!!(req.socket.encrypted&&req.user?.profile?.password);
}
function state(req,p,secure){
  return {plugin,version,protocol:1,mode:p.mode,quality:p.quality,canManage:secure,
    configured:{netease:!!p.netease,tencent:!!p.tencent},host:process.env.LUKER_SERVER_PLUGINS_LOAD_PATH?'luker-embedded':'tavern'};
}
function route(fn){
  return async(req,res)=>{
    res.set({'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Cross-Origin-Resource-Policy':'same-origin'});
    try{
      const secure=access(req),u=await identity(req);
      await fn({req,res,u,secure});
    }catch(e){
      if(!res.headersSent&&!res.destroyed)res.status(e.issue?e.status:500).json({error:e.issue||'LOCAL'});
      else if(!res.destroyed)res.destroy();
    }
  };
}
function start(u,res,timeout=11000){
  const now=Date.now();
  let meter=counters.get(u.dir);
  if(!meter||meter.until<=now){
    if(counters.size>512)for(const [k,v] of counters)if(v.until<=now)counters.delete(k);
    counters.set(u.dir,meter={until:now+60000,total:0});
  }
  const jobs=inFlight.get(u.dir)||new Set();
  if(++meter.total>100||jobs.size>=8)fail('LIMIT',429);
  const ac=new AbortController();
  jobs.add(ac);inFlight.set(u.dir,jobs);
  const timer=setTimeout(()=>ac.abort(),timeout);
  const stop=()=>ac.abort();
  res.once('close',stop);
  return {ac,connected(){clearTimeout(timer)},finish(){clearTimeout(timer);res.removeListener('close',stop);jobs.delete(ac);if(!jobs.size)inFlight.delete(u.dir)}};
}
function cancel(u){for(const c of inFlight.get(u.dir)||[])c.abort()}
async function run(ctx,q,play=false){
  const {u,res,req,secure}=ctx;
  const {ac,connected,finish}=start(u,res,q.type==='mine'?25000:11000);
  try{
    const p=await load(u);
    if(p[q.p]&&!secure)fail('UNSAFE',403);
    const out=await service(q,p,ac.signal);
    if(ac.signal.aborted)fail('TIMEOUT',504);
    if(!play)return res.json(out);
    // The CDN request gets no host credentials, headers or cookies.
    const headers={},range=req.get('range');
    if(range){if(!/^bytes=(?:\d{1,14}-\d{0,14}|-\d{1,14})$/.test(range))fail('RANGE',416);headers.Range=range}
    const cdn=await fetch(out.url,{redirect:'error',headers,signal:ac.signal});
    if(![200,206].includes(cdn.status)||!/^audio\/|^application\/octet-stream/i.test(cdn.headers.get('content-type')||'')){
      await cdn.body?.cancel();fail('MEDIA',502);
    }
    res.status(cdn.status);
    for(const key of ['content-type','accept-ranges','content-range','content-length'])if(cdn.headers.get(key))res.set(key,cdn.headers.get(key));
    if(req.method==='HEAD'){await cdn.body?.cancel();return res.end()}
    const stream=Readable.fromWeb(cdn.body);
    // Replace the connection deadline with a sliding idle timeout for long tracks.
    connected();
    const idle=setTimeout(()=>ac.abort(),45000);
    stream.on('data',()=>idle.refresh());
    try{await pipeline(stream,res)}finally{clearTimeout(idle);ac.abort()}
  }catch(e){
    if(e.issue)throw e;
    if(ac.signal.aborted)fail('TIMEOUT',504);
    fail('UPSTREAM',502);
  }finally{finish()}
}
export async function init(router){
  for(const file of ['panel.html','panel.css','panel.js']){
    const data=await readFile(new URL(file,import.meta.url));
    router.get('/'+(file==='panel.html'?'panel':file),route(({res})=>{
      res.set({'Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'self'; frame-ancestors 'self'; connect-src 'self'; media-src 'self'; img-src data:; base-uri 'none'; form-action 'none'",'X-Frame-Options':'SAMEORIGIN'});
      res.type(file.split('.')[1]).send(data);
    }));
  }
  router.get('/line.mp3',route(({res})=>res.sendFile(fileURLToPath(new URL('./line.mp3',import.meta.url)),{cacheControl:false})));
  router.get('/status',route(async({u,req,res,secure})=>res.json(state(req,await load(u),secure))));
  router.post('/settings',route(async({u,req,res,secure})=>{
    if(!secure)fail('UNSAFE',403);
    const {action,server,credential,quality,mode}=req.body||{};
    if(!['save','clear','preferences','reset'].includes(action))fail('ACTION');
    if(action==='reset'&&req.body.confirm!=='RESET')fail('ACTION');
    if(action==='save'||action==='clear')validateProvider(server);
    if(action==='preferences'&&(![128,320].includes(quality)||!['local','fallback','public'].includes(mode)))fail('PREFERENCES');
    const value=action==='save'?sessionInput(server,credential):'';
    if(action!=='preferences')cancelLogin(u,action==='reset'?undefined:server);
    const p=await change(u,action==='reset'?null:cfg=>{
      if(action==='preferences')Object.assign(cfg,{quality,mode});
      if(action==='save')cfg[server]=value;
      if(action==='clear')delete cfg[server];
    });
    cancel(u);
    res.json(state(req,p,secure));
  }));
  router.post('/scan',route(async({u,req,res,secure})=>{
    if(!secure)fail('UNSAFE',403);
    if(req.body?.action==='cancel'){
      if(typeof req.body.id!=='string'||!req.body.id)fail('ACTION');
      cancelLogin(u,validateProvider(req.body.server),req.body.id);
      return res.json({state:'canceled'});
    }
    const {ac,finish}=start(u,res,24000);
    try{
      const out=await scan(u,req.body||{},ac.signal);
      if(out.state==='verified')cancel(u);
      res.json(out);
    }finally{finish()}
  }));
  for(const type of ['check','mine'])router.post('/'+type,route(ctx=>{
    if(!ctx.secure)fail('UNSAFE',403);
    return run(ctx,{p:validateProvider(ctx.req.body?.server),type});
  }));
  router.post('/mine/import',route(async({u,req,res,secure})=>{
    if(!secure)fail('UNSAFE',403);
    const q=queryInput({server:req.body?.server,type:'playlist',id:req.body?.id,limit:200});
    const {ac,finish}=start(u,res,30000);
    try{
      const cfg=await load(u);
      const lists=await service({p:q.p,type:'mine'},cfg,ac.signal);
      if(!lists.some(row=>row.id===q.id))fail('NO_LIST',404);
      const rows=await service(q,cfg,ac.signal);
      if(ac.signal.aborted||(await load(u))[q.p]!==cfg[q.p])fail('UNVERIFIED',409);
      res.json(rows);
    }catch(e){
      if(e.issue)throw e;
      fail(ac.signal.aborted?'TIMEOUT':'UPSTREAM',502);
    }finally{finish()}
  }));
  router.get('/music',route(ctx=>run(ctx,queryInput(ctx.req.query))));
  for(const type of ['search','url','song','lyric','picture','playlist','play']){
    router.get('/'+type,route(ctx=>run(ctx,queryInput({...ctx.req.query,type:type==='play'?'url':type}),type==='play')));
  }
}
export async function exit(){
  for(const jobs of inFlight.values())for(const c of jobs)c.abort();
  cancelLogin();counters.clear();
}
