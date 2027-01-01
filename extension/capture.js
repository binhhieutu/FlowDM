/* Native ownership transfer: browser remains the fallback until a durable matching ACK. */
(function(root){
  const httpUrl=value=>{try{const u=new URL(value);return ['http:','https:'].includes(u.protocol)&&!u.username&&!u.password?u.href:null;}catch{return null;}};
  const defaultRules = () => ({include:'',exclude:'',sites:''});
  function ruleList(text,normalize){
    if(typeof text!=='string'||text.length>4096)throw Error('Mỗi danh sách tối đa 4.096 ký tự.');
    const items=text.toLowerCase().split(/[\s,;]+/).filter(Boolean);
    if(items.length>128)throw Error('Mỗi danh sách tối đa 128 mục.');
    const result=[...new Set(items.map(normalize))].join(' ');
    if(result.length>4096)throw Error('Danh sách sau khi chuẩn hóa vượt 4.096 ký tự.');
    return result;
  }
  function extensionRule(input){
    const value=input.replace(/^\*?\./,'');
    if(value.length>40||!/^[a-z0-9][a-z0-9_+-]*(?:\.[a-z0-9][a-z0-9_+-]*)*$/.test(value))throw Error('Đuôi tệp không hợp lệ. Ví dụ hợp lệ gồm zip, mp4, tar.gz.');
    return value;
  }
  function siteRule(input){
    const wildcard=input.startsWith('*.');
    const host=(wildcard?input.slice(2):input).replace(/\.$/,'');
    const invalid=()=>Error('Chỉ nhập tên miền như example.com hoặc *.example.com. Không nhập URL, cổng hoặc đường dẫn.');
    if(!host||/[\/\\?#%*@]/.test(host)||host.includes(':')&&!/^\[[\da-f:.]+\]$/.test(host))throw invalid();
    let normalized;
    try{normalized=new URL('https://'+host).hostname;}catch{throw invalid();}
    const ipv6=normalized.startsWith('[');
    if(normalized.length>253||(!ipv6&&normalized.split('.').some(label=>!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))))throw invalid();
    if(wildcard&&(ipv6||!normalized.includes('.')||/^[\d.]+$/.test(normalized)))throw invalid();
    return (wildcard?'*.':'')+normalized;
  }
  function parseCaptureRules(value){
    if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(key=>!['include','exclude','sites','minKiB'].includes(key)))throw Error('Bộ lọc không hợp lệ.');
    const minKiB=value.minKiB===undefined?0:value.minKiB;
    if(!Number.isInteger(minKiB)||minKiB<0||minKiB>1073741824)throw Error('Dung lượng phải là số nguyên từ 0 đến 1.073.741.824 KiB.');
    return {include:ruleList(value.include,extensionRule),exclude:ruleList(value.exclude,extensionRule),sites:ruleList(value.sites,siteRule),...(minKiB?{minKiB}:{})};
  }
  function sourceHost(value){
    const url=httpUrl(value);
    return url?new URL(url).hostname.replace(/\.$/,''):'';
  }
  function matchesCaptureRules(rules,item,url,sourceHosts,preliminary){
    if(rules.minKiB&&(!Number.isFinite(item.totalBytes)||item.totalBytes<rules.minKiB*1024))return false;
    if(rules.sites){
      const hosts=[...sourceHosts,sourceHost(item.url),sourceHost(url),sourceHost(item.referrer)];
      if(rules.sites.split(' ').some(rule=>hosts.some(host=>rule.startsWith('*.')?host.endsWith(rule.slice(1)):host===rule)))return false;
    }
    if(!rules.include&&!rules.exclude)return true;
    let name=item.filename?.split(/[\\/]/).pop();
    const waitingForName=preliminary&&!name;
    if(!name){
      try{name=decodeURIComponent(new URL(url).pathname.split('/').pop());}catch{return false;}
    }
    const filename=name.toLowerCase();
    const matches=list=>list.split(' ').some(suffix=>filename.endsWith('.'+suffix));
    return (!rules.exclude||!matches(rules.exclude))&&(waitingForName||!rules.include||matches(rules.include));
  }
  function createCapture(chrome,{timeoutMs=5000,credentialTimeoutMs=35000,pauseRetryMs=50,automaticMode='pause-before-ack',userAgent=()=>root.navigator?.userAgent||'',uuid=()=>crypto.randomUUID(),onStatus=()=>{}}={}){
    const settings={autoCapture:true,credentials:{},connections:4,captureRules:defaultRules(),snoozeUntil:0};const handled=new Set();const pausing=new Set();const requests=new Map();
    const consentEpochs=new Map();let permissionEpoch=0;
    const context=origin=>({origin,consent:settings.credentials[origin]===true,consentEpoch:consentEpochs.get(origin)||0,permissionEpoch});
    const validContext=stamp=>stamp.consentEpoch===(consentEpochs.get(stamp.origin)||0)&&stamp.permissionEpoch===permissionEpoch&&stamp.consent===(settings.credentials[stamp.origin]===true);
    async function permissionAllowed(stamp){
      if(!stamp.consent||!chrome.permissions)return true;
      let timer;try{return await Promise.race([chrome.permissions.contains({permissions:['cookies'],origins:[stamp.origin+'/*']}),new Promise(resolve=>{timer=setTimeout(()=>resolve(false),1000);})])&&validContext(stamp);}catch{return false;}finally{clearTimeout(timer);}
    }
    function call(method,...args){return new Promise(resolve=>{try{chrome.downloads[method](...args,result=>resolve(chrome.runtime.lastError?null:{result}));}catch{resolve(null);}});}
    async function pauseWhenReady(id){
      for(let attempt=0;attempt<9;attempt++){
        if(attempt){const fresh=(await call('search',{id}))?.result?.[0];if(!fresh||fresh.state!=='in_progress'||fresh.danger!=='safe'||fresh.incognito||fresh.paused)return false;}
        if(await call('pause',id))return true;
        const fresh=(await call('search',{id}))?.result?.[0];
        if(!fresh||fresh.state!=='in_progress'||fresh.danger!=='safe'||fresh.incognito||fresh.paused)return false;
        if(attempt<8)await new Promise(resolve=>setTimeout(resolve,pauseRetryMs));
      }return false;
    }
    function remember(details){
      const url=httpUrl(details.url);if(!url)return;
      const consent=settings.credentials[new URL(url).origin]===true;
      const headers={};if(consent)for(const h of details.requestHeaders||[]){if(/^(referer|user-agent|authorization|cookie)$/i.test(h.name)&&typeof h.value==='string'&&h.value.length<=16384)headers[h.name]=h.value;}
      const hasCredentials=(details.requestHeaders||[]).some(h=>/^(cookie|authorization)$/i.test(h.name)&&Boolean(h.value));
      const sourceHosts=[details.initiator,details.documentUrl,details.originUrl].map(sourceHost).filter(Boolean);
      requests.delete(url);requests.set(url,{method:details.method,headers,hasCredentials,sourceHosts,at:Date.now()});
      while(requests.size>128)requests.delete(requests.keys().next().value);
    }
    function inferredMediaType(value, requested){
      if(requested)return requested;
      let url;try{url=new URL(value);}catch{return undefined;}
      if(/\.mpd$/i.test(url.pathname))return 'dash';
      const host=url.hostname.toLowerCase();let id;
      if(['youtube.com','www.youtube.com','m.youtube.com'].includes(host))id=url.pathname==='/watch'?url.searchParams.get('v'):/^\/shorts\/([A-Za-z0-9_-]{11})\/?$/.exec(url.pathname)?.[1];
      else if(host==='youtu.be')id=/^\/([A-Za-z0-9_-]{11})\/?$/.exec(url.pathname)?.[1];
      return /^[A-Za-z0-9_-]{11}$/.test(id||'')?'youtube':undefined;
    }
    function payload(input){
      const url=httpUrl(input.url);if(!url)return null;
      const mediaType=inferredMediaType(url,input.mediaType);
      const record=requests.get(url);const consent=settings.credentials[new URL(url).origin]===true;
      const headers=consent&&record&&Date.now()-record.at<60000?{...record.headers}:{};
      if(consent){
        const has=name=>Object.keys(headers).some(key=>key.toLowerCase()===name);
        const agent=userAgent();if(!has('user-agent')&&typeof agent==='string'&&agent.length<=2048&&!/[\u0000-\u001f\u007f]/.test(agent)&&agent)headers['User-Agent']=agent;
      }
      return {url,connections:Number.isInteger(settings.connections)&&settings.connections>=1&&settings.connections<=16?settings.connections:4,...(input.filename?{filename:input.filename.split(/[\\/]/).pop()}:{}),...(mediaType?{mediaType}:{}),...(Object.keys(headers).length?{headers}:{})};
    }
    async function cookieHeaders(url,stamp){
      if(!settings.credentials[new URL(url).origin]||!chrome.cookies||!chrome.permissions)return {};
      let timer;
      try{return await Promise.race([(async()=>{
        if(!await permissionAllowed(stamp)||!validContext(stamp))return {};
        const cookies=await chrome.cookies.getAll({url});if(!validContext(stamp))return {};
        const pairs=[];let size=0;
        for(const cookie of cookies){
          if(typeof cookie.name!=='string'||typeof cookie.value!=='string'||!/^[A-Za-z0-9_!#%&'*+.^|~-]+$/.test(cookie.name)||/[;\u0000-\u001f\u007f]/.test(cookie.value))continue;
          const pair=cookie.name+'='+cookie.value;size+=pair.length+2;if(size>16384)break;pairs.push(pair);
        }
        return pairs.length?{Cookie:pairs.join('; ')}:{};
      })(),new Promise(resolve=>{timer=setTimeout(()=>resolve({}),1000);})]);}catch{return {};}finally{clearTimeout(timer);}
    }
    async function send(input,stillAllowed=()=>true){
      let data=payload(input);if(!data)return false;const externalMedia=['dash','youtube'].includes(data.mediaType);if(externalMedia&&data.headers){data={...data};delete data.headers;}const stamp=context(new URL(data.url).origin);
      if(!externalMedia&&settings.credentials[new URL(data.url).origin]&&!Object.keys(data.headers||{}).some(name=>name.toLowerCase()==='cookie')){
        const cookies=await cookieHeaders(data.url,stamp);if(validContext(stamp)&&Object.keys(cookies).length)data={...data,headers:{...data.headers,...cookies}};
      }
      if(!externalMedia&&(!validContext(stamp)||!await permissionAllowed(stamp)||!validContext(stamp))){onStatus('Quyền đăng nhập đã thay đổi; trình duyệt tiếp tục tải. Hãy gửi lại sau khi kiểm tra quyền.');return false;}
      if(!await stillAllowed()||!validContext(stamp))return false;
      const request={schema:1,request_id:uuid(),op:'add',payload:data};
      return new Promise(resolve=>{let settled=false;const finish=(accepted,error)=>{if(settled)return;settled=true;clearTimeout(timer);onStatus(accepted?'Đã chuyển sang FlowDM':error||'FlowDM chưa xác nhận; trình duyệt tiếp tục tải.');resolve(accepted);};
        const timer=setTimeout(()=>finish(false,'Hết thời gian chờ FlowDM; kiểm tra hàng đợi trước khi gửi lại.'),timeoutMs);
        try{chrome.runtime.sendNativeMessage('local.flowdm.bridge',request,response=>{const error=chrome.runtime.lastError;finish(!error&&response?.ok===true&&response.request_id===request.request_id&&typeof response.payload?.id==='string'&&response.payload.id.length>0);});}catch{finish(false);}
      });
    }
    function nativeCredentials(op,data,deadline=op==='rebindCredentials'?credentialTimeoutMs:Math.min(5000,credentialTimeoutMs)){
      const request={schema:1,request_id:uuid(),op,payload:data};
      return new Promise(resolve=>{
        let settled=false;const finish=value=>{if(settled)return;settled=true;clearTimeout(timer);resolve(value);};
        const timer=setTimeout(()=>finish({ok:false}),deadline);
        try{chrome.runtime.sendNativeMessage('local.flowdm.bridge',request,response=>{
          const error=chrome.runtime.lastError;
          finish(!error&&response?.ok===true&&response.request_id===request.request_id?{ok:true,payload:response.payload}:{ok:false});
        });}catch{finish({ok:false});}
      });
    }
    function checkedChallenge(value,origin){
      if(!value||typeof value!=='object'||Array.isArray(value))return null;
      const keys=['requestId','taskId','origin','url','filename','expiresAt'];
      if(Object.keys(value).some(key=>!keys.includes(key)))return null;
      if(!['requestId','taskId'].every(key=>typeof value[key]==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(value[key])))return null;
      const url=httpUrl(value.url);if(!url||url.length>16384||value.origin!==origin||new URL(url).origin!==origin)return null;
      if(typeof value.filename!=='string'||value.filename.length>180||/[\u0000-\u001f\u007f]/.test(value.filename))return null;
      if(!Number.isFinite(value.expiresAt)||value.expiresAt<=Date.now()||value.expiresAt>Date.now()+120000)return null;
      return {requestId:value.requestId,taskId:value.taskId,origin,url,filename:value.filename,expiresAt:value.expiresAt};
    }
    async function credentialContext(stamp,isCurrent){
      try{return stamp.consent&&validContext(stamp)&&await permissionAllowed(stamp)&&await isCurrent()&&validContext(stamp);}catch{return false;}
    }
    const credentialError=()=>({ok:false,error:'Chưa kết nối lại. Kiểm tra FlowDM, trang đang mở và quyền đăng nhập rồi thử lại.'});
    async function listCredentialRequests(origin,{isCurrent=async()=>true}={}){
      const normalized=httpUrl(origin);if(!normalized||new URL(normalized).origin!==origin)return credentialError();
      const stamp=context(origin);if(!await credentialContext(stamp,isCurrent))return credentialError();
      const reply=await nativeCredentials('credentialRequests',{origin});
      if(!reply.ok||!await credentialContext(stamp,isCurrent)||!Array.isArray(reply.payload?.requests)||reply.payload.requests.length>8)return credentialError();
      const requests=reply.payload.requests.map(value=>checkedChallenge(value,origin));
      if(requests.some(value=>!value)||new Set(requests.map(value=>value.requestId)).size!==requests.length)return credentialError();
      return {ok:true,requests};
    }
    async function rebindCredentials(value,{isCurrent=async()=>true}={}){
      const challenge=checkedChallenge(value,value?.origin);if(!challenge)return credentialError();
      const stamp=context(challenge.origin);if(!await credentialContext(stamp,isCurrent))return credentialError();
      const observed=payload({url:challenge.url,mediaType:'direct'}).headers||{};
      const headers=Object.fromEntries(Object.entries(observed).filter(([name])=>name.toLowerCase()!=='cookie'));
      Object.assign(headers,await cookieHeaders(challenge.url,stamp));
      if(!Object.entries(headers).some(([name,value])=>['cookie','authorization'].includes(name.toLowerCase())&&value))return credentialError();
      if(!await credentialContext(stamp,isCurrent))return credentialError();
      const binding={taskId:challenge.taskId,origin:challenge.origin,requestId:challenge.requestId};
      const cancel=()=>nativeCredentials('cancelCredentials',binding,Math.min(1000,credentialTimeoutMs));
      const prepared=await nativeCredentials('rebindCredentials',{...binding,headers});
      if(!prepared.ok||prepared.payload?.id!==challenge.taskId||prepared.payload?.prepared!==true||!await credentialContext(stamp,isCurrent)){
        await cancel();return credentialError();
      }
      const committed=await nativeCredentials('commitCredentials',binding);
      if(!committed.ok||committed.payload?.id!==challenge.taskId){await cancel();return credentialError();}
      onStatus('Đã kết nối lại. Nhấn Tiếp tục trong FlowDM để tải.');return {ok:true};
    }
    async function automaticRunning(item,url,stamp,allowed){
      // Firefox pause() cancels the network transfer and may discard a 0-byte
      // download. Keep its fallback running until durable ownership is ACKed.
      const running=value=>value&&value.state==='in_progress'&&value.danger==='safe'&&!value.incognito&&!value.paused&&httpUrl(value.finalUrl||value.url)===url;
      const uncertain=()=>{onStatus('FlowDM đã nhận nhưng chưa xác nhận hủy tải trình duyệt. Kiểm tra hai hàng đợi.');return false;};
      if(item.paused)return false;
      pausing.add(item.id);
      try{
        const current=(await call('search',{id:item.id}))?.result?.[0];
        if(!validContext(stamp)||!running(current)||!allowed(current))return false;
        handled.add(item.id);while(handled.size>512)handled.delete(handled.values().next().value);
        const accepted=await send({url,filename:current.filename||item.filename},async()=>{
          const fresh=(await call('search',{id:item.id}))?.result?.[0];
          return validContext(stamp)&&running(fresh)&&allowed(fresh);
        });
        if(!accepted)return false;
        if(!settings.autoCapture||!validContext(stamp)||!await permissionAllowed(stamp)||!validContext(stamp))return uncertain();
        const latest=(await call('search',{id:item.id}))?.result?.[0];
        if(!validContext(stamp)||!running(latest)||!allowed(latest))return uncertain();
        const canceled=await call('cancel',item.id);
        const after=(await call('search',{id:item.id}))?.result?.[0];
        if(canceled&&after?.state==='interrupted'&&!after.paused&&after.error==='USER_CANCELED'&&httpUrl(after.finalUrl||after.url)===url)return true;
        return uncertain();
      }finally{pausing.delete(item.id);}
    }
    async function automatic(item){
      const url=httpUrl(item.finalUrl||item.url);const record=requests.get(url);
      if(!settings.autoCapture||!url||/\.mpd(?:$|[?#])/i.test(url)||item.incognito||item.state!=='in_progress'||item.danger!=='safe'||(record&&record.method!=='GET')||(handled.has(item.id)||pausing.has(item.id)))return false;
      const sourceHosts=record&&Date.now()-record.at<60000?record.sourceHosts:[];
      const allowed=(current,preliminary=false)=>settings.autoCapture&&settings.snoozeUntil<=Date.now()
        &&current?.state==='in_progress'&&current.danger==='safe'&&!current.incognito&&httpUrl(current.finalUrl||current.url)===url
        &&matchesCaptureRules(settings.captureRules,{...item,...current,filename:current.filename||item.filename},url,sourceHosts,preliminary);
      if(!allowed(item,true))return false;
      if(record?.hasCredentials&&!settings.credentials[new URL(url).origin]){onStatus('Tải cần đăng nhập: bật quyền cho trang này để chuyển sang FlowDM. Trình duyệt tiếp tục tải.');return false;}
      const autoStamp=context(new URL(url).origin);
      if(automaticMode==='ack-before-cancel')return automaticRunning(item,url,autoStamp,allowed);
      pausing.add(item.id);let paused;try{paused=await pauseWhenReady(item.id);}finally{pausing.delete(item.id);}
      if(!paused)return false;
      handled.add(item.id);while(handled.size>512)handled.delete(handled.values().next().value);
      const current=(await call('search',{id:item.id}))?.result?.[0];
      if(!current?.paused||current.state!=='in_progress'){if(!current)await call('resume',item.id);return false;}
      if(!validContext(autoStamp)||!allowed(current)){await call('resume',item.id);return false;}
      const accepted=await send({url,filename:current.filename||item.filename},async()=>{
        const fresh=(await call('search',{id:item.id}))?.result?.[0];
        return validContext(autoStamp)&&fresh?.paused&&allowed(fresh);
      });
      const latest=(await call('search',{id:item.id}))?.result?.[0];
      if(!latest?.paused||latest.state!=='in_progress'){if(!latest)await call('resume',item.id);return false;}
      if(accepted&&validContext(autoStamp)&&allowed(latest)){const canceled=await call('cancel',item.id);if(canceled)return true;}
      if(accepted)onStatus('FlowDM đã nhận nhưng chưa hủy tải trình duyệt. Kiểm tra hai hàng đợi.');
      await call('resume',item.id);return false;
    }
    function revoke(origin){consentEpochs.set(origin,(consentEpochs.get(origin)||0)+1);delete settings.credentials[origin];for(const [url]of requests)if(new URL(url).origin===origin)requests.delete(url);}
    function grant(origin){consentEpochs.set(origin,(consentEpochs.get(origin)||0)+1);settings.credentials[origin]=true;}
    function permissionsRemoved(){permissionEpoch++;for(const origin of Object.keys(settings.credentials))revoke(origin);}
    return {settings,automatic,send,remember,revoke,grant,permissionsRemoved,context,current:validContext,listCredentialRequests,rebindCredentials};
  }
  root.FlowDMCapture={createCapture,httpUrl,parseCaptureRules};if(typeof module!=='undefined')module.exports=root.FlowDMCapture;
})(globalThis);










