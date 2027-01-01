'use strict';
(() => {
  if (!window.flow.configureIntegration) return;
  const {validatePalette,translate}=window.desktopOptions;
  const key='flowdm-integration-v1';
  const defaults={lang:'vi',drop:false,shortcut:false,palette:null};
  function restore() {
    try {
      const value=JSON.parse(localStorage.getItem(key)) || {};
      return {lang:value.lang==='en'?'en':'vi',drop:value.drop===true,shortcut:value.shortcut===true,
        palette:value.palette?validatePalette(value.palette):null};
    } catch {return defaults;}
  }
  let saved=restore(), draft=null, request=0;
  const source=new WeakMap();
  const localize=(node,original,write)=>{
    const old=source.get(node), initial=old && original===old.result ? old.initial : original;
    const result=initial.replace(/^(\s*)(.*?)(\s*)$/s,(_,a,body,b)=>a+translate(body,saved.lang)+b);
    if (initial!==result) source.set(node,{initial,result});
    else source.delete(node);
    if (result!==original) write(result);
  };
  // Only translate UI controls. File names, queue names and task metadata are user data.
  const controls='button:not(#queue-tree *),.command-bar button span,nav [data-filter] span,.side-label,label,legend,summary,'+
    'dialog .dialog-heading h2,#view-form h3,#view-form .hint,#empty h2,#empty p,.task .status,#detail-state,footer span,#add-form .hint,'+
    '#view-theme option,#view-size option,#media-type option,#queue-filter option[value="all"],#category-filter option[value=""]';
  function translateControl(control) {
    if (control.closest('#queue-tree,#batch-results,#ftp-results,#grab-project-list,#sync-list, [data-user-content]')) return;
    for (const child of control.childNodes) {
      if (child.nodeType===Node.TEXT_NODE) localize(child,child.data,value=>{child.data=value;});
    }
    for (const name of ['title','aria-label','placeholder']) {
      const attr=control.getAttributeNode(name);
      if (attr) localize(attr,attr.value,value=>{attr.value=value;});
    }
  }
  function refresh(root){
    if (root.matches?.(controls)) translateControl(root);
    root.querySelectorAll(controls+', #search').forEach(translateControl);
  }
  const observer=new MutationObserver(records=>{
    for(const record of records){
      if (record.target.matches?.(controls)) translateControl(record.target);
      for(const node of record.addedNodes) if(node.nodeType===Node.ELEMENT_NODE) refresh(node);
    }
  });
  function paint(){
    const root=document.documentElement;
    root.lang=saved.lang;
    root.toggleAttribute('data-palette',!!saved.palette);
    root.style.setProperty('--pack-accent',saved.palette?.accent||'');
    root.style.setProperty('--pack-selection',saved.palette?.selection||'');
    observer.disconnect();refresh(document);
    if (saved.lang==='en') observer.observe(document.body,{subtree:true,childList:true});
  }
  function store(next) {
    saved=next;
    try {localStorage.setItem(key,JSON.stringify(next));}
    catch {toast('Không thể lưu tùy chọn tích hợp.');}
  }
  async function apply(next) {
    const epoch=++request;
    const {lang,drop,shortcut}=next;
    const result=await window.flow.configureIntegration({lang,drop,shortcut});
    if (epoch!==request) return;
    if (!result.ok) {toast(result.error);return;}
    store({...next,...result.data});paint();
    if (shortcut && !saved.shortcut) toast(lang==='en'?'Shortcut unavailable':'Không đăng ký được phím tắt.');
  }
  function setDraft(value) {
    draft=value;
    $('palette-name').textContent=value?.name||translate('Màu mặc định',saved.lang);
    $('palette-error').hidden=true;
  }
  function populate(value) {
    $('view-language').value=value.lang;
    $('view-drop').checked=value.drop;$('view-shortcut').checked=value.shortcut;
    setDraft(value.palette);
  }
  if (navigator.platform.includes('Mac')) $('view-hotkey').textContent='⌘+Shift+F9';
  $('view-dialog').addEventListener('beforetoggle',event=>{if(event.newState==='open') populate(saved);});
  $('view-reset').addEventListener('click',()=>populate(defaults));
  $('palette-clear').addEventListener('click',()=>setDraft(null));
  $('palette-import').addEventListener('click',()=>$('palette-file').click());
  $('palette-file').addEventListener('change',async event=>{
    const file=event.target.files[0];event.target.value='';
    if(!file) return;
    try {
      if(file.size>4096 || !/\.json$/i.test(file.name)) throw Error();
      setDraft(validatePalette(JSON.parse(await file.text())));
    } catch {
      $('palette-error').textContent=saved.lang==='en'?'Invalid JSON theme. Provide a dark accent and a light selection color (max 4 KiB).':
        'Gói màu JSON cần tên, màu chính đậm và màu chọn sáng. Tối đa 4 KiB.';
      $('palette-error').hidden=false;
    }
  });
  $('view-form').addEventListener('submit',()=>apply({lang:$('view-language').value,
    drop:$('view-drop').checked,shortcut:$('view-shortcut').checked,palette:draft}));
  window.flow.onDropClosed(()=>{store({...saved,drop:false});$('view-drop').checked=false;});
  if(saved.lang==='en'||saved.palette||saved.drop||saved.shortcut) void apply(saved);
})();
