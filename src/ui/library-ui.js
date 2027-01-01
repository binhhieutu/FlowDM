'use strict';
(() => {
  const model = window.libraryModel;
  let visible = [], picked = new Set(), anchor = null, interacted = false;
  let editing = null, pending = null, binding = null, busy = false;
  const validStates = {pause:['downloading','queued'],resume:['paused','failed'],cancel:['downloading','queued','paused'],remove:['paused','failed','completed','canceled']};
  function reset(id) { picked = new Set(id ? [id] : []); anchor = id; selected = id; interacted = true; }
  function select(id, event) {
    const ids = visible.map(t=>t.id);
    const next = model.choose(ids,[...picked],anchor,id,event);
    if (!event.shiftKey || !ids.includes(anchor)) anchor = id;
    picked = new Set(next); selected = picked.has(id) ? id : next.at(-1) || null; interacted = true;
  }
  function update(shown) {
    const ids = new Set(shown.map(t=>t.id));
    if (selected && !interacted) picked = new Set([selected]);
    picked = new Set([...picked].filter(id=>ids.has(id)));
    if (!picked.has(selected)) selected = [...picked].at(-1) || null;
    if (!ids.has(anchor)) anchor = selected;
    visible = shown; return picked;
  }
  function categories(list) {
    const control = $('category-filter');
    const choices = [...new Set(list.map(model.matchCategory))].sort((a,b)=>a.localeCompare(b,'vi'));
    if (JSON.stringify(choices) === control.dataset.options) return;
    const current = control.value; control.dataset.options = JSON.stringify(choices);
    control.replaceChildren(new Option('Tất cả loại tệp',''), ...choices.map(name=>new Option(name,name)));
    if (choices.includes(current)) control.value = current;
  }
  const chosen = () => visible.filter(t=>picked.has(t.id));
  function setError(id, error) { $(id).textContent = error.message; $(id).hidden = false; }
  async function invoke(method, ...args) {
    const result = await window.flow[method](...args);
    if (!result.ok) throw Error(result.error);
    return result.data;
  }
  function ask(op, items) {
    if (!items.length) return toast('Không có tệp phù hợp. Hãy chọn tệp trong danh sách.');
    const exporting = op === 'export';
    pending = {op, ids:items.map(t=>t.id)};
    $('selection-title').textContent = exporting ? 'Xuất liên kết' : op === 'cancel' ? 'Hủy lượt tải' : 'Xóa khỏi danh sách';
    $('selection-message').textContent = exporting
      ? 'Xuất ' + items.length + ' liên kết vào tệp TXT mới. Mặc định bỏ qua URL chứa tham số.'
      : (op === 'cancel' ? 'Hủy ' : 'Xóa khỏi danh sách ') + items.length + ' lượt tải? Tệp đã hoàn tất được giữ lại. Dữ liệu tải dở của các mục này sẽ bị xóa.';
    $('selection-sensitive').hidden = !exporting;
    $('include-query').checked = false; $('selection-error').hidden = true;
    $('selection-submit').textContent = exporting ? 'Chọn nơi lưu…' : op === 'cancel' ? 'Hủy lượt tải' : 'Xóa khỏi danh sách';
    $('selection-dialog').showModal();
  }
  async function apply(op, ids) {
    if (busy) return;
    busy = true;
    const failures = [];
    try {
      for (const id of ids) {
        try { await invoke('action',id,op); } catch (error) { failures.push(error.message); }
      }
      await refresh();
      if (failures.length) toast(failures.length + ' thao tác chưa hoàn tất. ' + failures[0]);
    } finally { busy = false; }
  }
  function run(op) {
    const items = chosen().filter(t=>validStates[op].includes(t.status));
    if (op === 'remove' || op === 'cancel') return ask(op,items);
    if (items.length) return apply(op,items.map(t=>t.id));
  }
  function command(name) {
    if (name === 'select-visible') {
      picked = new Set(visible.map(t=>t.id)); selected = visible[0]?.id || null; anchor = selected; interacted = true; render();
    }
    if (name === 'properties') {
      const task = visible.find(t=>t.id===selected); if (task) properties(task); else toast('Chọn một tệp để xem thuộc tính.');
    }
    if (name === 'export' || name === 'export-all') ask('export',name === 'export' ? chosen() : visible);
    if (name === 'clear-completed') ask('remove',visible.filter(t=>t.status==='completed' && !['pending','running'].includes(t.postScan?.status)));
    if (name === 'remove-selected') run('remove');
  }
  $('selection-form').addEventListener('submit',async event=>{
    event.preventDefault(); if (!pending || $('selection-submit').disabled) return;
    const {op,ids} = pending;
    $('selection-submit').disabled = true;
    try {
      if (op === 'export') {
        const result = await invoke('exportLinks',{ids,includeQuery:$('include-query').checked});
        if (!result) return;
        toast('Đã xuất ' + result.count + ' liên kết. Bỏ qua ' + result.skipped + ' liên kết có tham số.');
      } else await apply(op,ids);
      $('selection-dialog').close();
    } catch (error) { setError('selection-error',error); }
    finally { $('selection-submit').disabled=false; }
  });
  function localTime(value) {
    if (!value) return '';
    const d=new Date(value); return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,19);
  }
  function properties(task) {
    editing = task;
    const editable = ['paused','failed','queued'].includes(task.status);
    $('prop-name').value = task.filename; $('prop-name').readOnly = !editable;
    $('prop-directory').value = task.path.slice(0,-task.filename.length);
    $('prop-choose').disabled = !editable; $('prop-note').value = task.description || '';
    $('prop-editable').hidden = !editable; $('prop-limit').value = task.speedLimit/1024;
    $('prop-limit').disabled = !editable; $('prop-time').disabled = !editable;
    $('prop-time').value = localTime(task.startAt);
    $('prop-verify').hidden = task.status!=='completed';
    $('prop-summary').textContent = [model.matchCategory(task),new URL(task.url).hostname,new Date(task.createdAt).toLocaleString('vi-VN'),bytes(task.downloadedBytes)+' / '+bytes(task.totalBytes),task.status==='downloading'?'Tạm dừng trước khi sửa.':''].filter(Boolean).join(' · ');
    $('prop-save').disabled = task.status==='downloading';
    $('prop-error').hidden = true; $('properties-dialog').showModal();
  }
  $('prop-choose').addEventListener('click',async()=>{
    const target = editing;
    try { const dir = await invoke('chooseDirectory'); if (dir && editing===target) $('prop-directory').value=dir; }
    catch (error) { setError('prop-error',error); }
  });
  $('prop-verify').addEventListener('click',async()=>{
    const target=editing; $('prop-verify').disabled=true;
    try {
      const ok=await invoke('action',target.id,'verify');
      if (editing===target) $('prop-summary').textContent=ok?'SHA-256 khớp với bản tải ban đầu.':'Không xác minh được tệp. Kiểm tra vị trí, dung lượng và nội dung.';
    } catch(error) { if (target===editing) setError('prop-error',error); }
    finally { $('prop-verify').disabled=false; }
  });
  $('properties-form').addEventListener('submit',async event=>{
    event.preventDefault(); if ($('prop-save').disabled) return;
    const target=editing;
    const patch={description:$('prop-note').value};
    if (!$('prop-editable').hidden) {
      patch.filename=$('prop-name').value; patch.directory=$('prop-directory').value;
      patch.speedLimit=Math.round(Number($('prop-limit').value)*1024);
      const time=$('prop-time').value;
      if (time!==localTime(target.startAt)) patch.startAt=time ? new Date(time).getTime() : null;
    }
    $('prop-save').disabled=true;
    try {
      await invoke('editTask',target.id,patch);
      if (editing===target) $('properties-dialog').close();
      await refresh();
    } catch(error) { if (editing===target) setError('prop-error',error); }
    finally { if (editing===target) $('prop-save').disabled=false; }
  });
  function loginHint(url) {
    return new URL(url).origin + (url.startsWith('http:') ? ' · HTTP không mã hóa tài khoản. Ưu tiên HTTPS.' : ' · Tài khoản chỉ giữ trong phiên.');
  }
  function bind(task) {
    binding=task; $('http-bind-origin').textContent=loginHint(task.url); $('http-bind-error').hidden=true; $('http-bind-dialog').showModal();
  }
  $('http-bind-form').addEventListener('submit',async event=>{
    event.preventDefault(); if ($('http-bind-submit').disabled) return;
    const current=binding; $('http-bind-submit').disabled=true;
    try {
      await invoke('bindHttp',current.id,{user:$('http-bind-user').value,password:$('http-bind-password').value});
      if (binding===current) { $('http-bind-dialog').close(); toast('Đã xác minh tài khoản. Nhấn Tiếp tục để tải.'); }
    } catch(error) { if (binding===current) setError('http-bind-error',error); }
    finally { $('http-bind-submit').disabled=false; $('http-bind-password').value=''; }
  });
  function decorate(extra, task, info) {
    const add=(name,fn)=>{const button=element('button','',name);button.type='button';button.addEventListener('click',fn);extra.append(button);};
    add('Thuộc tính',()=>properties(task));
    add('Xuất liên kết…',()=>ask('export',picked.has(task.id)?chosen():[task]));
    if (!task.syncPin && ['paused','failed'].includes(task.status) && ['direct','hls'].includes(task.mediaType || 'direct')) add('Đăng nhập HTTP…',()=>bind(task));
    if (task.status==='completed') {
      add('Mở tệp…',async()=>{
        try { if (await invoke('action',task.id,'open')) toast('Đã mở ' + task.filename); }
        catch (error) { toast(error.message); }
      });
      info.draggable=true;
      info.addEventListener('dragstart',event=>{ event.preventDefault(); void invoke('action',task.id,'drag').catch(error=>toast(error.message)); });
    }
    if (['completed','canceled','failed'].includes(task.status)) add('Tải lại thành bản mới',()=>openLinks([task.url]));
    if (task.description) info.title+='\n'+task.description;
  }
  function addFields() {
    const note=element('input'); note.id='add-description';note.maxLength=1024;
    const label=element('label','','Mô tả (tùy chọn)');label.htmlFor=note.id;
    $('filename').after(label,note);
    const check=element('input');check.type='checkbox';check.id='http-login';
    const auth=element('label','check-label');auth.append(check,' Đăng nhập HTTP Basic trong phiên');
    const fields=element('div','form-grid'); fields.id='http-fields';fields.hidden=true;
    for(const [id,title] of [['http-user','Tài khoản HTTP'],['http-password','Mật khẩu HTTP']]){
      const box=element('div');const input=element('input');input.id=id;input.autocomplete='off';if(id==='http-password')input.type='password';
      const caption=element('label','',title);caption.htmlFor=id;box.append(caption,input);fields.append(box);
    }
    const hint=element('p','hint');hint.hidden=true;
    $('ftp-options').after(auth,fields,hint);
    function clear() { check.checked=false; fields.hidden=hint.hidden=true; $('http-user').value='';$('http-password').value=''; }
    check.addEventListener('change',()=>{
      if(!check.checked)return clear();
      try {
        const url=new URL($('url').value);
        if(!/^https?:$/.test(url.protocol))throw Error();
        hint.textContent=loginHint(url.href);fields.hidden=hint.hidden=false;$('http-user').focus();
      } catch { clear(); $('form-error').textContent='Nhập địa chỉ HTTP hoặc HTTPS trước.';$('form-error').hidden=false; }
    });
    $('url').addEventListener('input',clear);$('media-type').addEventListener('change',clear);
    $('add-dialog').addEventListener('close',()=>{clear();note.value='';$('ftp-password').value='';});
    const later=element('button','secondary','Tải sau');later.id='download-later';later.type='submit';
    $('submit-download').after(later);
    const primary=$('submit-download');
    later.disabled=primary.disabled;
    new MutationObserver(()=>{later.disabled=primary.disabled;}).observe(primary,{attributes:true,attributeFilter:['disabled']});
  }
  let waitingLinks=[];
  function openLinks(links) {
    if (!links.length) return;
    if (document.querySelector('dialog[open]')) {
      if (waitingLinks.length >= 32) { toast('Đã có 32 nhóm liên kết chờ duyệt. Hãy duyệt trước khi thêm.');return; }
      waitingLinks=[...waitingLinks,links];return;
    }
    if (links.length>1) { window.batchUI.open(links.join('\n')); return; }
    showAdd(); $('media-type').value='auto';$('filename').value='';$('start-at').value='';
    $('url').value=links[0];$('url').dispatchEvent(new Event('input'));
  }
  window.flow.onOpenLinks?.(openLinks);
  document.addEventListener('dragover',event=>event.preventDefault());
  document.addEventListener('drop',event=>{
    event.preventDefault();
    if (document.querySelector('dialog[open]')) return;
    const text=event.dataTransfer?.getData('text/uri-list') || event.dataTransfer?.getData('text/plain') || '';
    const links=text.split(/\r?\n/).map(s=>s.trim()).filter(s=>s && !s.startsWith('#'));
    try {
      if(!links.length || links.length>1000 || text.length>524288) throw Error();
      for(const link of links) {
        const url=new URL(link);
        if(url.username || url.password || !/^(https?|ftps?|ftps\+implicit):$/.test(url.protocol) || (links.length>1 && /^ftp/.test(url.protocol))) throw Error();
      }
      openLinks(links);
    } catch { toast('Thả một URL tải hoặc danh sách liên kết HTTP/HTTPS hợp lệ.'); }
  });
  document.addEventListener('keydown',event=>{
    if (document.querySelector('dialog[open]') || event.target.closest('input,select,textarea,[contenteditable]'))return;
    if ((event.ctrlKey||event.metaKey) && event.key.toLowerCase()==='a') {event.preventDefault();command('select-visible');}
    if (event.key==='Delete' && event.target.closest('[data-task]')) {event.preventDefault();command('remove-selected');}
  });
  for (const id of ['selection-dialog','properties-dialog','http-bind-dialog','view-dialog']) {
    const dialog=$(id);
    dialog.querySelector('.icon-button').addEventListener('click',()=>dialog.close());
    dialog.addEventListener('close',()=>{
      if(id==='http-bind-dialog'){binding=null;$('http-bind-form').reset();}
      if(id==='properties-dialog')editing=null;
      if(id==='selection-dialog')pending=null;
    });
  }
  document.addEventListener('close',()=>{
    if (waitingLinks.length && !document.querySelector('dialog[open]')) {
      const [links,...remaining]=waitingLinks;waitingLinks=remaining;openLinks(links);
    }
  },true);
  let rateTask=null;
  function rateControl(task) {
    const editable=(!task.mediaType || task.mediaType==='direct') && ['paused','queued','downloading','failed'].includes(task.status);
    $('rate-form').hidden=!editable;
    if (rateTask!==task.id || $('live-rate').dataset.saved!==String(task.speedLimit)) {
      rateTask=task.id;
      $('live-rate').value=(task.speedLimit||0)/1024;
      $('live-rate').dataset.saved=String(task.speedLimit);
    }
  }
  $('rate-form').addEventListener('submit',async event=>{
    event.preventDefault();
    const id=rateTask;
    if (!id || $('apply-rate').disabled) return;
    $('apply-rate').disabled=true;
    try {
      const {effective}=await invoke('setSpeedLimit',id,Math.round(Number($('live-rate').value)*1024));
      toast(effective?'Tốc độ tối đa hiện tại là '+bytes(effective)+'/s.':'Đã bỏ giới hạn tốc độ.');
    } catch (error) { toast(error.message); }
    finally { $('apply-rate').disabled=false; }
  });
  addFields();
  window.libraryUI={select,update,reset,run,ask,command,decorate,categories,rateControl,hasInteracted:()=>interacted};
})();
