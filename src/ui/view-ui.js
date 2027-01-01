'use strict';
(() => {
  const key='flowdm-view-v1';
  const definitions = [
    ['name','Tên tệp',170],['size','Dung lượng',80],['progress','Tiến trình',132],
    ['speed','Tốc độ',82],['status','Trạng thái',86],['eta','Còn lại',56],
    ['created','Ngày thêm',130],['host','Máy chủ',135],['category','Loại tệp',98],['note','Mô tả',155]
  ];
  const toolbar=document.querySelector('.command-bar');
  const tools=[...toolbar.querySelectorAll('button')].map(b=>[b.id,b.textContent.trim()]);
  const defaults=()=>({
    theme:'light',size:'normal',tray:false,notify:false,sort:null,direction:1,
    columns:definitions.map(([id,,width],index)=>({id,width,show:index<6})),
    tools:tools.map(([id])=>({id,show:true}))
  });
  function restore() {
    try {
      const stored=JSON.parse(localStorage.getItem(key));
      if(!stored)return defaults();
      const ok=(items,base)=>Array.isArray(items) && items.length===base.length &&
        base.every(([id])=>items.some(item=>item.id===id && typeof item.show==='boolean'));
      if(!ok(stored.columns,definitions) || !ok(stored.tools,tools) ||
        stored.columns.some(c=>!Number.isInteger(c.width) || c.width<50 || c.width>600 || (c.id==='name'&&!c.show)) ||
        !['light','dark','system'].includes(stored.theme) || !['normal','icon','large'].includes(stored.size) ||
        (stored.sort!==null && !definitions.some(([id])=>id===stored.sort)) || ![-1,1].includes(stored.direction)) return defaults();
      return {...stored,notify:stored.notify===true,tray:stored.tray===true};
    } catch { return defaults(); }
  }
  let view=restore();
  const theme=matchMedia('(prefers-color-scheme: dark)');
  function applyTheme() {
    document.documentElement.dataset.theme=view.theme==='system'?(theme.matches?'dark':'light'):view.theme;
    toolbar.dataset.size=view.size;
  }
  function store() {
    try { localStorage.setItem(key,JSON.stringify(view)); }
    catch { toast('Không thể lưu tùy chọn giao diện.'); }
  }
  function drawHeader() {
    const header=document.querySelector('.column-labels');
    const sizes=view.columns.filter(c=>c.show).map(c=>c.id==='name'?'minmax('+c.width+'px,1fr)':c.width+'px');
    const min=view.columns.filter(c=>c.show).reduce((sum,c)=>sum+c.width+10,112);
    document.documentElement.style.setProperty('--library-columns',[...sizes,'88px'].join(' '));
    document.documentElement.style.setProperty('--library-min',min+'px');
    const cells=view.columns.map(column=>{
      const cell=element('span');cell.setAttribute('role','columnheader');cell.dataset.column=column.id;
      cell.hidden=!column.show;
      const sorted=column.id===view.sort;
      cell.setAttribute('aria-sort',sorted?(view.direction===1?'ascending':'descending'):'none');
      const button=element('button','',definitions.find(([id])=>id===column.id)[1]);
      button.title=button.textContent+' · Sắp xếp';
      button.addEventListener('click',()=>{
        const sort=sorted && view.direction<0 ? null : column.id;
        view={...view,sort,direction:sorted && view.direction>0?-1:1};
        store();drawHeader();render();
        header.querySelector('[data-column="'+column.id+'"] button')?.focus();
      });
      cell.append(button);return cell;
    });
    const actions=element('span');actions.setAttribute('role','columnheader');actions.setAttribute('aria-label','Thao tác');
    const more=element('button','','Tùy chỉnh');more.title='Chọn cột và thanh công cụ';more.addEventListener('click',open);
    actions.append(more);header.replaceChildren(...cells,actions);
  }
  function apply() {
    applyTheme();drawHeader();
    for (const item of view.tools) {
      const button=$(item.id);button.hidden=!item.show;
      toolbar.insertBefore(button,$('search'));
    }
    toolbar.querySelector('.toolbar-divider').hidden=true;
    if(window.flow.tray)window.flow.tray(view.tray).then(result=>{
      if(!result.ok){view={...view,tray:false};store();toast('Khay hệ thống chưa sẵn sàng.');}
    });
  }
  function cells(task, standard) {
    const extra={note:()=>task.description,category:()=>window.libraryModel.matchCategory(task),
      host:()=>new URL(task.url).hostname,created:()=>new Date(task.createdAt).toLocaleString('vi-VN')};
    return view.columns.filter(c=>c.show).map(({id})=>{
      if(standard[id])return standard[id];
      const cell=element('span','extra-cell',extra[id]()||'—');cell.title=cell.textContent;return cell;
    });
  }
  function editor(container,items,options) {
    const rows=items.map(item=>{
      const title=options.find(([id])=>id===item.id)[1];
      const row=element('div','layout-row');row.dataset.key=item.id;
      const check=element('input');check.type='checkbox';check.checked=item.show;check.disabled=item.id==='name';
      const label=element('label','check-label');label.append(check,title);row.append(label);
      if(item.width) {
        const number=element('input');number.type='number';number.min=50;number.max=600;number.required=true;number.value=item.width;
        number.setAttribute('aria-label','Độ rộng '+title);row.append(number);
      }
      for(const delta of [-1,1]) {
        const button=element('button','',delta<0?'↑':'↓');button.type='button';button.title=(delta<0?'Đưa lên ':'Đưa xuống ')+title;
        button.setAttribute('aria-label',button.title);
        button.addEventListener('click',()=>{
          const other=delta<0?row.previousElementSibling:row.nextElementSibling;
          if(other) { if(delta<0)other.before(row);else other.after(row);button.focus(); }
        });
        row.append(button);
      }
      return row;
    });
    container.replaceChildren(...rows);
  }
  function populate(value) {
    $('view-theme').value=value.theme;$('view-size').value=value.size;
    $('view-notify').checked=value.notify;$('view-tray').checked=value.tray;
    editor($('view-columns'),value.columns,definitions);editor($('view-tools'),value.tools,tools);
  }
  let resetSort=false;
  function open() {resetSort=false;populate(view);$('view-dialog').showModal();}
  function read(container) {
    return [...container.children].map(row=>{
      const number=row.querySelector('input[type=number]');
      return {id:row.dataset.key,show:row.querySelector('input[type=checkbox]').checked,...(number?{width:Number(number.value)}:{})};
    });
  }
  $('view-button').addEventListener('click',open);
  $('view-reset').addEventListener('click',()=>{resetSort=true;populate(defaults());});
  for(const el of [toolbar,document.querySelector('.column-labels')])el.addEventListener('contextmenu',event=>{
    if(event.target.closest('input'))return;
    event.preventDefault();open();
  });
  $('view-form').addEventListener('submit',event=>{
    event.preventDefault();
    const columns=read($('view-columns'));
    view={...view,theme:$('view-theme').value,size:$('view-size').value,columns,tools:read($('view-tools')),
      tray:$('view-tray').checked,notify:$('view-notify').checked,direction:resetSort?1:view.direction,
      sort:!resetSort && columns.some(c=>c.show && c.id===view.sort)?view.sort:null};
    store();apply();$('view-dialog').close();render();
  });
  function notify(previous,next) {
    if(!view.notify)return;
    const {notificationState}=window.libraryModel;
    const states=new Map(previous.map(t=>[t.id,notificationState(t)]));
    for(const task of next)if(states.has(task.id) && notificationState(task) && states.get(task.id)!==notificationState(task)) {
      window.flow.notifyTask(task.id).then(result=>{if(!result.ok)toast(result.error);});
    }
  }
  theme.addEventListener('change',applyTheme);
  window.viewUI={sort:list=>window.libraryModel.sortTasks(list,view.sort,view.direction),cells,notify};
  apply();
})();
