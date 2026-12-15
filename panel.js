(()=>{
'use strict';
const $=id=>document.getElementById(id);
const base='/api/plugins/rewind-music/', parentWin=window.parent;
const inside=parentWin!==window&&location.hash==='#card';
const send=(action,data)=>{if(inside)parentWin.postMessage({channel:'rewind-local-1',action,data},location.origin)};
const names={netease:'网易云音乐',tencent:'QQ 音乐'};
let current,serial=0,controller,records=[],timer,confirmButton,mutating=false;
const errors={
 ORIGIN:'请在同一酒馆内打开面板。',UNSAFE:'登录和账号操作仅限本机，或启用 HTTPS 与独立密码的自管酒馆。',SESSION:'凭据格式不符。只填提示中的音乐会话字段，不要粘贴密码或整串浏览器数据。',
 NO_SESSION:'尚未配置这个平台的音乐会话。',UNVERIFIED:'平台没有确认身份。请检查登录状态，或使用歌单编号。',NO_LIST:'平台没有返回歌单，请用编号导入。',UNAVAILABLE:'平台未授权完整播放或会话已失效。可切换版本或使用本机音频。',LIMIT:'请求过于频繁，请稍后再试。',UPSTREAM:'平台暂时不可达，请检查酒馆网络。',TIMEOUT:'连接超时，请稍后重试。',INVALID_MEDIA:'播放地址不可用，已停止。',ID:'请输入有效的编号或曲名。',NO_MATCH:'没有找到对应的歌曲。',FORMAT:'平台返回格式有变化，暂时无法读取。',VAULT:'本地凭据不可读，请重置后再试。',LOCAL:'本地服务发生错误，请检查数据目录权限。',SIZE:'返回的数据过大，换一个小歌单试试。'
};
function notice(t='',bad=false){
  clearTimeout(timer);$('notice').textContent=t;$('notice').classList.toggle('err',bad);
  timer=setTimeout(()=>$('notice').textContent='',bad?11000:5400);
}
function element(tag,text,cls){const el=document.createElement(tag);if(text)el.textContent=text;if(cls)el.className=cls;return el}
function op(el,fn){
  el.onclick=async e=>{
    e.preventDefault();
    if(el.disabled)return;
    el.disabled=true;
    try{await fn(el)}catch(err){notice(err.message,true)}
    finally{el.disabled=false}
  };return el;
}
function ask(btn){
  if(confirmButton===btn){btn.textContent=btn.dataset.old;confirmButton=null;return true}
  confirmButton=btn;const old=btn.dataset.old||btn.textContent;btn.dataset.old=old;
  btn.textContent='再点确认';setTimeout(()=>{btn.textContent=old;if(confirmButton===btn)confirmButton=null},4000);return false;
}
function button(text,fn,cls){return op(element('button',text,cls),fn)}
async function call(path,body,signal){
  const opts={cache:'no-store',redirect:'error',credentials:'same-origin',signal};
  if(body){
    const r=await fetch('/csrf-token',{cache:'no-store',credentials:'same-origin',signal});
    if(!r.ok)throw Error('酒馆会话已失效，请刷新重试。');
    opts.method='POST';opts.body=JSON.stringify(body);
    opts.headers={'content-type':'application/json','X-Rewind-Panel':'1','X-CSRF-Token':(await r.json()).token};
  }
  const r=await fetch(base+path,opts),data=await r.json().catch(()=>null);
  if(!r.ok||!data)throw Object.assign(Error(errors[data?.error]||'没有收到本地插件的有效响应，请确认已重启酒馆。'),{issue:data?.error});
  return data;
}
function prefs(){
 $('hint').textContent=({local:'通过本地插件访问平台。自动查询不会转给公共镜像。',fallback:'仅连接故障时，将关键词或歌曲编号交给公共源。账号凭据不会转发。',public:'角色卡改用原来的公共服务。下方试听仍然直接检测本地服务。'})[$('mode').value];
}
$('mode').onchange=prefs;
function hydrate(s){
  if(s.plugin!=='rewind-music'||s.protocol!==1)throw Error('服务版本不匹配。');
  current=s;$('health').className='ok';$('health').textContent='已连接 · v'+s.version;
  $('device').textContent=s.host==='luker-embedded'?'Luker 内置服务':s.canManage?'可管理':'仅查询';
  $('mode').value=s.mode;$('quality').value=s.quality;prefs();
  for(const k of ['mode','quality','apply','reset','mine'])$(k).disabled=!s.canManage;
  $('trouble').hidden=true;$('desk').hidden=false;
  $('info').textContent='接口路径 '+base+'music · 同源访问，沿用酒馆端口。';
  if(!s.canManage)$('trust').textContent=errors.UNSAFE;
  $('accounts').replaceChildren();
  for(const server of Object.keys(names)){
    const box=element('details'),sum=element('summary',names[server]),isSet=s.configured[server];
    sum.append(element('small',isSet?'已存 · 待验证':'游客'));
    box.append(sum);
    if(s.canManage){
      const input=element('input');input.type='password';input.autocomplete='new-password';input.spellcheck=false;input.maxLength=3500;
      input.placeholder='仅粘贴本人音乐会话';input.setAttribute('aria-label',names[server]+'会话');
      const syntax=server==='netease'?'MUSIC_U=你的会话值':'uin=你的号码; qqmusic_key=你的会话值（也支持 qm_keyst）';
      box.append(element('p',syntax),input);
      const line=element('div','','line');
      line.append(button(isSet?'更新':'保存',async()=>{
        const value=input.value.trim();input.value='';
        if(!value)throw Error(errors.SESSION);
        await update({action:'save',server,credential:value},'已加密保存，点验证确认平台是否认可。');
        $('accounts').children[server==='netease'?0:1].open=true;
      },'primary'));
      if(isSet){
        line.append(button('验证',async()=>{
          sum.lastChild.textContent='验证中…';
          try{await call('check',{server});sum.lastChild.textContent='身份已确认';notice(names[server]+'已确认身份，播放权限请用下方试听验证。')}
          catch(e){sum.lastChild.textContent='未确认身份';throw e}
        }),button('清除',async b=>{if(ask(b))await update({action:'clear',server},'已清除该平台凭据。')},'danger'));
      }
      box.append(line);box.addEventListener('toggle',()=>{if(!box.open)input.value=''});
    }else box.append(element('p',errors.UNSAFE));
    $('accounts').append(box);
  }
}
function stop(){
  playId++;stopTone();serial++;controller?.abort();const a=$('sample');a.onplaying=a.onerror=null;a.pause();a.removeAttribute('src');a.load();a.hidden=true;
  records=[];$('import').hidden=true;$('results').replaceChildren();$('result').textContent='';
}
async function update(body,msg){
  if(mutating)throw Error('正在保存，请稍候。');
  mutating=true;
  try{const s=await call('settings',body);stop();hydrate(s);send('changed');notice(msg)}
  finally{mutating=false}
}
async function refresh(){
  stop();
  try{hydrate(await call('status'));notice('酒馆已加载音乐服务。')}
  catch(e){$('desk').hidden=true;$('health').className='';$('health').textContent='连接异常';$('trouble').hidden=e.issue!=='VAULT';notice(e.message,true)}
}
op($('refresh'),refresh);op($('apply'),()=>update({action:'preferences',mode:$('mode').value,quality:Number($('quality').value)},'已保存，后续查歌和播放使用新设置。'));
for(const k of ['reset','recover'])op($(k),async b=>{if(ask(b))await update({action:'reset',confirm:'RESET'},'本地凭据与偏好已清除。')});
function parseInput(){
  let server=$('provider').value,type=$('type').value,id=$('keyword').value.trim();
  const match=id.match(/https?:\/\/[^\s，。！？、<>]+/i);
  if(match){
    const url=new URL(match[0]),host=url.hostname;
    if(['music.163.com','y.music.163.com'].includes(host)){
      server='netease';const a=url.hash.startsWith('#/')?new URL(url.hash.slice(1),url.origin):url;
      const m=a.pathname.match(/\/(song|playlist)(?:\/(\d+))?\/?$/);
      if(!m)throw Error('请提供网易云单曲或歌单长链接。');
      type=m[1]==='song'?'details':'playlist';id=a.searchParams.get('id')||m[2]||'';
    }else if(host==='y.qq.com'||host==='i.y.qq.com'||host==='c.y.qq.com'){
      server='tencent';const m=url.pathname.match(/\/(songDetail|song|playlist|playsquare)\/([\w-]+)/i);
      type=/playlist|playsquare|taoge/i.test(url.pathname)?'playlist':'details';
      id=m?.[2]||url.searchParams.get(type==='playlist'?'id':'songmid')||url.searchParams.get('songMid')||'';
    }else throw Error('只识别两家平台的标准链接。短链请先打开，再复制单曲或歌单长链接。');
    if(!id)throw Error('没有识别到编号，请改用标准长链接或手填编号。');
    $('provider').value=server;$('type').value=type;
  }
  if(!id||id.length>100||/MUSIC_U=|qqmusic_key=|qm_keyst=|cookie:|https?:/i.test(id))throw Error(errors.ID);
  return {server,type,id};
}
function sample(t){
  stopTone();
  const a=$('sample'),s=++playId;
  send('preview');
  a.hidden=false;a.src=base+'play?'+new URLSearchParams({server:t.source,id:t.id});
  a.onplaying=()=>{if(s===playId)$('result').textContent='正在播放 · '+t.name};
  a.onerror=()=>{if(s===playId)$('result').textContent='没有起播。平台可能限制播放，或当前网络不能连接音频服务。'};
  $('result').textContent='正在请求音频…';
  a.play().catch(e=>{if(s===playId&&e.name!=='AbortError')$('result').textContent=e.name==='NotAllowedError'?'请再点一次播放键。':'未能播放，请检查账号授权或换一首。'});
}
let playId=0;
const tone=new Audio();tone.preload='none';
function stopTone(){
  tone.pause();tone.onplaying=tone.onended=null;$('line').textContent='测试本机出声 · 5 秒';
}
tone.onerror=()=>{$('lineState').textContent='音频解码或连接失败，请检查设备。';stopTone()};
$('line').onclick=()=>{
  if(!tone.paused){stopTone();$('lineState').textContent='已停止本机测试。';return}
  $('sample').pause();send('preview');tone.src=base+'line.mp3';tone.volume=.6;
  tone.onplaying=()=>{$('lineState').textContent='本机音频已起播，听不到时请检查媒体音量。';$('line').textContent='结束本机测试'};
  tone.onended=()=>{stopTone();$('lineState').textContent='本机测试已播放完。平台播放权限请在下方单独试听。'};
  tone.play().catch(e=>{if(e.name!=='AbortError')$('lineState').textContent='未能起播，请检查自动播放设置或重新点击。'});
};
$('sample').addEventListener('play',stopTone);
function collect(data){send('import',data);notice('已发送到当前角色卡。')}
op($('import'),()=>collect(records));
async function search(mine=false){
  stop();const ticket=serial;controller=new AbortController();
  $('result').textContent='正在请求…';
  try{
    const p=mine?{server:$('provider').value}:parseInput();
    let items=mine?await call('mine',p,controller.signal):await call('music?'+new URLSearchParams({...p,limit:p.type==='playlist'?200:15}),null,controller.signal);
    if(serial!==ticket)return;
    if(!Array.isArray(items))items=[items];
    $('result').textContent=items.length?'找到 '+items.length+(mine?' 个歌单':' 首歌曲')+(items.length===200?' · 仅列出前 200 首':''):'没有找到匹配结果。';
    if(!mine){records=items;$('import').hidden=!inside||!records.length}
    for(const t of items){
      const r=element('div','','line'),b=element('b',t.name||'未命名');
      b.append(element('small',mine?'歌单 '+t.id:t.artist.join(' / ')));r.append(b);
      if(mine)r.append(button('查看',()=>{$('provider').value=p.server;$('type').value='playlist';$('keyword').value=t.id;return search()}));
      else{
        r.append(button('试听',()=>sample(t)));
        if(inside)r.append(button('加入',()=>collect([t])));
      }
      $('results').append(r);
    }
  }catch(e){if(serial===ticket)$('result').textContent=e.message}
}
$('search').onsubmit=e=>{e.preventDefault();search()};
op($('mine'),()=>search(true));
$('provider').onchange=$('type').onchange=stop;
window.addEventListener('pagehide',()=>{stop();for(const input of document.querySelectorAll('input[type=password]'))input.value=''});
refresh();
})();
