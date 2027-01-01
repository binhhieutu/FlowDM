'use strict';
(() => {
  const flow = window.flow;
  if (!flow.browseFtp) return;
  const options = $('ftp-options'), url = $('url'), user = $('ftp-user'), password = $('ftp-password');
  const settings = element('div','form-grid');
  function selector(id, text, choices) {
    const field=element('div'), label=element('label','',text), control=element('select');
    control.id=id;label.htmlFor=id;
    control.append(...choices.map(([value,title])=>new Option(title,value)));
    field.append(label,control);settings.append(field);
    return control;
  }
  const security=selector('ftp-security','Giao thức',[
    ['ftp','FTP'],['ftps','FTPS explicit · 21'],['ftps+implicit','FTPS implicit · 990']
  ]);
  const mode=selector('ftp-mode','Chế độ dữ liệu',[
    ['passive','Passive · thụ động'],['active','Active · chủ động']
  ]);
  options.prepend(settings);
  const browse = element('button','secondary','Duyệt thư mục FTP…');
  browse.type='button';browse.id='ftp-browse';
  const status = element('p','hint','Nhập URL thư mục rồi bấm Duyệt để chọn một tệp.');
  status.id='ftp-browse-status';status.setAttribute('role','status');
  const group = element('div','folder-input');group.hidden=true;
  const select = element('select');select.id='ftp-entries';select.setAttribute('aria-label','Tệp và thư mục FTP');
  const choose = element('button','secondary','Chọn tệp');choose.type='button';choose.id='ftp-choose';
  group.append(select,choose);options.append(browse,status,group);
  let generation=0, pending=false, entries=[], selectedInternally=false, credentialUrl=null;
  function clear() {
    generation++;
    if (pending) void flow.cancelFtpBrowse().catch(()=>{});
    pending=false;entries=[];select.replaceChildren();group.hidden=true;
    browse.textContent='Duyệt thư mục FTP…';status.className='hint';
    status.textContent='Nhập URL thư mục rồi bấm Duyệt để chọn một tệp.';
  }
  function reset() {
    if (selectedInternally) return;
    clear();user.value='';password.value='';credentialUrl=null;
  }
  function validCredentials() {
    if ((!user.value && !password.value) || credentialUrl===url.value.trim()) return true;
    reset();status.className='error';status.textContent='Địa chỉ đã đổi. Nhập lại tài khoản FTP.';
    return false;
  }
  function showChoice() {
    choose.textContent=entries[select.selectedIndex]?.isDirectory?'Mở thư mục':'Chọn tệp';
  }
  async function load() {
    if (pending) return clear();
    if (!validCredentials()) return;
    clear();
    const request=generation, address=url.value.trim();
    pending=true;browse.textContent='Dừng duyệt';status.textContent='Đang đọc thư mục…';
    try {
      if (!user.value && password.value) throw Error('Nhập tài khoản FTP hoặc xóa mật khẩu để duyệt ẩn danh.');
      const credentials=user.value?{user:user.value,password:password.value}:undefined;
      const result=await flow.browseFtp({url:address,credentials,ftpMode:mode.value});
      if (generation!==request || !options.closest('dialog').open || address!==url.value.trim()) return;
      if (!result.ok) throw Error(result.error);
      const {parent,entries:items,skipped}=result.data;
      entries=parent?[...items,{name:'..',url:parent,isDirectory:true}]:items;
      status.textContent=items.length+' mục'+(skipped?' · Bỏ qua '+skipped+' tên không hợp lệ':'');
      select.replaceChildren(...entries.map(item=>new Option(item.isDirectory?item.name+'/':item.name+' · '+bytes(item.size),item.url)));
      group.hidden=!entries.length;showChoice();
      if(entries.length) select.focus();
    } catch(error) {
      if (generation===request) {status.className='error';status.textContent=error.message;}
    } finally {
      if(generation===request){pending=false;browse.textContent='Duyệt thư mục FTP…';}
    }
  }
  choose.onclick=()=>{
    const entry=entries[select.selectedIndex];
    if (!entry) return;
    clear();
    selectedInternally=true;
    try {
      $('media-type').value='ftp';url.value=entry.url;credentialUrl=entry.url;url.dispatchEvent(new Event('input'));
      $('filename').value='';
    } finally {selectedInternally=false;}
    if (entry.isDirectory) return void load();
    status.textContent='Đã chọn '+entry.name+' · '+bytes(entry.size);$('submit-download').focus();
  };
  browse.onclick=load;select.onchange=showChoice;
  security.onchange=()=>{
    const address=url.value.trim();
    if (address && !/^(ftp|ftps|ftps\+implicit):\/\//i.test(address)) {
      window.settingsUI.ftpHint();status.className='error';
      status.textContent='Nhập địa chỉ FTP hoặc xóa địa chỉ cũ trước khi đổi giao thức.';url.focus();return;
    }
    url.value=security.value+'://'+address.replace(/^(ftp|ftps|ftps\+implicit):\/\//i,'');
    url.dispatchEvent(new Event('input'));
    if (!address) url.focus();
  };
  mode.onchange=()=>{clear();window.settingsUI.ftpHint();};
  select.addEventListener('keydown',event=>{if(event.key==='Enter'){event.preventDefault();choose.click();}});
  url.addEventListener('input',reset);
  $('media-type').addEventListener('change',reset);
  $('add-dialog').addEventListener('close',()=>{reset();mode.value='passive';});
  for (const field of [user,password]) field.addEventListener('input',()=>{clear();credentialUrl=url.value.trim();});
  $('add-form').addEventListener('submit',event=>{
    if (!options.hidden && !validCredentials()) {event.preventDefault();event.stopImmediatePropagation();return;}
    if(options.hidden || (!pending && !entries.length && !/^(ftp|ftps|ftps\+implicit):\/\/[^/]+(?:\/.*\/|\/)?$/i.test(url.value.trim())))return;
    event.preventDefault();event.stopImmediatePropagation();
    status.textContent='Chọn một tệp trong thư mục trước khi tải.';status.className='error';
  },true);
})();
