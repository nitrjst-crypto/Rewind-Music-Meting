// Only subscribe to the transient login topic issued for this local attempt.
import {createRequire} from 'node:module';
import {join} from 'node:path';
import {randomInt} from 'node:crypto';
import packet from './mqtt.cjs';
packet.writeToStream.cacheNumbers=false;
const hostRequire=createRequire(join(process.cwd(),'package.json'));
export function listen(id,onEvent,signal,Socket,agent){
  if(!Socket){
    try{Socket=hostRequire('ws')}catch{Socket=createRequire(import.meta.url)('ws')}
  }
  const topic='management.qrcode_login/'+id;
  const clientId=Date.now()+String(randomInt(1000,10000));
  return new Promise((resolve,reject)=>{
    let ws,ready=false,ended=false,ping,hops=0;
    function close(){
      if(ended)return;
      ended=true;clearInterval(ping);signal.removeEventListener('abort',close);
      ws?.terminate();
      if(!ready)reject(Error('CHANNEL'));
    }
    function error(){
      if(ended)return;
      close();if(ready)onEvent('disconnect');
    }
    function connect(suffix=''){
      const sock=ws=new Socket('wss://mu.y.qq.com/ws/handshake'+suffix,'mqtt',{
        handshakeTimeout:8500,maxPayload:65536,perMessageDeflate:false,followRedirects:false,agent
      });
      const send=obj=>{if(!ended&&sock===ws&&sock.readyState===1)sock.send(packet.generate(obj,{protocolVersion:5}))};
      const decoder=packet.parser({protocolVersion:5});
      const lost=()=>{if(ws===sock)error()};
      sock.on('error',lost).on('close',lost);
      sock.on('open',()=>{
        try{send({cmd:'connect',protocolId:'MQTT',protocolVersion:5,clientId,clean:true,keepalive:45,
          properties:{authenticationMethod:'pass',userProperties:{tmeAppID:'qqmusic',business:'management',hashTag:id,clientTag:'management.user',userID:id}}})}
        catch{lost()}
      });
      let bytes=0;
      sock.on('message',chunk=>{
        if(ended||ws!==sock)return;
        if((bytes+=chunk.length)>262144)return lost();
        try{decoder.parse(chunk)}catch{lost()}
      });
      decoder.on('error',lost);
      decoder.on('packet',msg=>{
        if(ended||ws!==sock)return;
        if(msg.cmd==='connack'){
          const ref=msg.properties?.serverReference;
          if([156,157].includes(msg.reasonCode)&&typeof ref==='string'&&/^[A-Za-z0-9.-]{1,96}:\d{1,5}$/.test(ref)&&++hops<=2){
            connect('/'+ref);sock.terminate();return;
          }
          if(msg.reasonCode!==0||ready)return lost();
          send({cmd:'subscribe',messageId:1,qos:1,subscriptions:[{topic,qos:0,nl:false,rap:false,rh:0}],
            properties:{userProperties:{authorization:'tmelogin',pubsub:'unicast'}}});
        }else if(msg.cmd==='suback'){
          if(ready||msg.messageId!==1||msg.granted?.[0]!==0)return lost();
          ready=true;ping=setInterval(()=>send({cmd:'pingreq'}),22000);ping.unref?.();resolve(close);
        }else if(msg.cmd==='disconnect')lost();
        else if(ready&&msg.cmd==='publish'&&msg.topic===topic&&!msg.retain){
          const type=msg.properties?.userProperties?.type;
          if(type==='cookies')onEvent(type,JSON.parse(msg.payload.toString('utf8')));
          else if(['scanned','canceled','timeout','loginFailed'].includes(type))onEvent(type);
        }
      });
    }
    if(signal.aborted)return close();
    signal.addEventListener('abort',close,{once:true});
    try{connect()}catch{error()}
  });
}
