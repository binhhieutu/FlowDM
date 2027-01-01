'use strict';
(() => {
  const flow = window.flow;
  function node(parent, tag, props = {}) {
    const child = Object.assign(document.createElement(tag),props);
    parent.append(child);
    return child;
  }
  function field(parent, id, title, tag, props) {
    node(parent,'label',{htmlFor:id,textContent:title});
    return node(parent,tag,{id,...props});
  }
  function checkbox(parent,id,title) {
    const label = node(parent,'label',{className:'check-label'});
    const input = node(label,'input',{id,type:'checkbox'});
    label.append(title);
    return input;
  }
  const dialog = node(document.body,'dialog',{id:'sync-dialog'});
  dialog.setAttribute('aria-labelledby','sync-title');
  const form = node(dialog,'form',{autocomplete:'off'});
  const heading = node(form,'div',{className:'dialog-heading'});
  node(heading,'h2',{id:'sync-title',textContent:'Đồng bộ tệp định kỳ'});
  const close = node(heading,'button',{type:'button',className:'icon-button',textContent:'×',title:'Đóng'});
  close.setAttribute('aria-label','Đóng');
  close.onclick = () => dialog.close();
  const body = node(form,'div',{className:'dialog-body'});
  const watch = field(body,'sync-watch','Lịch đồng bộ','select');
  const name = field(body,'sync-name','Tên lịch','input',{maxLength:80,required:true,placeholder:'Ví dụ: Báo cáo hằng tuần'});
  const url = field(body,'sync-url','Liên kết tệp công khai','input',{type:'url',maxLength:4096,required:true,placeholder:'https://example.com/baocao.zip'});
  node(body,'p',{className:'hint',textContent:'Dùng liên kết HTTP(S) trực tiếp, không cần đăng nhập, không chứa mã bí mật, tham số hoặc chuyển hướng.'});
  const grid = node(body,'div',{className:'form-grid'});
  const queue = field(node(grid,'div'),'sync-queue','Hàng đợi đích','select',{required:true});
  const interval = field(node(grid,'div'),'sync-interval','Chu kỳ kiểm tra (5–10.080 phút)','input',{type:'number',min:5,max:10080,required:true});
  const enabled = checkbox(body,'sync-enabled','Tự kiểm tra khi FlowDM đang chạy');
  const route = checkbox(body,'sync-route','Đồng ý dùng cấu hình proxy hiện tại cho lịch này');
  node(body,'p',{className:'hint',textContent:'FlowDM tải bản đầu tiên, sau đó chỉ tải khi ETag hoặc ngày sửa đổi thay đổi. Mỗi bản được lưu riêng. Tạm dừng hoặc xóa lịch vẫn giữ các lượt tải đã tạo.'});
  const status = node(body,'p',{id:'sync-status',className:'hint'});
  status.setAttribute('role','status');
  const error = node(body,'p',{id:'sync-error',className:'error',hidden:true});
  error.setAttribute('role','alert');
  const footer = node(form,'div',{className:'dialog-footer'});
  const remove = node(footer,'button',{id:'sync-remove',type:'button',className:'secondary'});
  const run = node(footer,'button',{id:'sync-run',type:'button',className:'secondary',textContent:'Kiểm tra ngay'});
  const save = node(footer,'button',{id:'sync-save',type:'submit',className:'primary',textContent:'Lưu lịch'});
  const messages = {
    ready:'Chưa kiểm tra.',
    waiting:'Đang chờ hàng đợi mở hoặc lượt tải cùng liên kết kết thúc. Kiểm tra cả lịch và hành động tắt máy.',
    queued:'Đã thêm bản mới vào hàng đợi.',
    unchanged:'Tệp chưa thay đổi.',
    failed:'Kiểm tra thất bại. Kiểm tra kết nối và dùng URL tệp trực tiếp.',
    unsupported:'Máy chủ cần trả về tệp có kích thước và ETag mạnh hoặc ngày sửa đổi hợp lệ.'
  };
  let items = [], queues = [], busy = false, dirty = false, confirming = false, epoch = 0;
  const current = () => items.find(item => item.id === watch.value);
  function controls() {
    const item = current();
    for (const input of [watch,name,url,queue,interval,enabled,route]) input.disabled = busy;
    remove.disabled = busy || !item;
    remove.textContent = confirming ? 'Xác nhận xóa lịch' : 'Xóa lịch';
    run.disabled = busy || !item || dirty || item.routeBlocked || !queue.value;
    save.disabled = busy || !queue.value || (item?.routeBlocked === true && !route.checked);
  }
  function showSelected() {
    const item = current();
    name.value = item?.name || '';
    url.value = item?.url || '';
    queue.value = item?.queueId || 'default';
    interval.value = item?.intervalMinutes || 60;
    enabled.checked = Boolean(item?.enabled);
    route.checked = false;
    route.parentElement.hidden = !item?.routeBlocked;
    const schedule = item?.enabled ? 'Lần tới ' + new Date(item.nextAt).toLocaleString('vi-VN') : 'Chỉ kiểm tra thủ công.';
    status.textContent = item ? messages[item.status] + ' ' + schedule : 'Lưu lịch để có thể kiểm tra ngay.';
    if (!queue.value) status.textContent = 'Chọn hàng đợi không đặt tắt máy, ngủ hoặc thoát ứng dụng.';
    if (item?.routeBlocked) status.textContent = 'Cấu hình proxy đã thay đổi. Xác nhận và lưu lại trước khi đồng bộ.';
    dirty = confirming = false;
    error.hidden = true;
    controls();
  }
  function refresh(list, available, id) {
    items = list;
    queues = available.filter(q => !['sleep','shutdown','quit'].includes(q.onComplete));
    watch.replaceChildren(new Option('＋ Tạo lịch mới',''),...items.map(item =>
      new Option(item.name + (item.enabled ? '' : ' · Thủ công'),item.id)));
    queue.replaceChildren(...queues.map(q => new Option(q.name + (q.enabled ? '' : ' · Đang dừng'),q.id)));
    watch.value = id || '';
    showSelected();
  }
  async function request(promise) {
    const result = await promise;
    if (!result.ok) throw Error(result.error);
    return result.data;
  }
  async function perform(action) {
    const version = ++epoch;
    busy = true; error.hidden = true; controls();
    try {
      const id = await action();
      const [list,available] = await Promise.all([request(flow.listSync()),request(flow.listQueues())]);
      if (epoch === version) refresh(list,available,id);
    } catch (e) {
      if (epoch === version) {
        error.textContent = e.message || 'Không thể cập nhật lịch đồng bộ.';
        error.hidden = false;
      }
    } finally {
      if (epoch === version) { busy = false; controls(); }
    }
  }
  watch.onchange = showSelected;
  form.oninput = event => {
    if (event.target === watch) return;
    dirty = true; confirming = false; error.hidden = true;
    status.textContent = 'Lưu lịch để áp dụng thay đổi.';
    controls();
  };
  form.onsubmit = event => {
    event.preventDefault();
    if (save.disabled) return;
    const input = {name:name.value,url:url.value,queueId:queue.value,intervalMinutes:interval.valueAsNumber,enabled:enabled.checked};
    perform(async () => (await request(flow.saveSync(watch.value ? {...input,id:watch.value} : input))).id);
  };
  run.onclick = () => {
    status.textContent = 'Đang kiểm tra…';
    perform(async () => { await request(flow.runSync({id:watch.value})); return watch.value; });
  };
  remove.onclick = () => {
    if (!confirming) {
      confirming = true;
      status.textContent = 'Bấm xác nhận để xóa lịch. Các tệp đã tải và tác vụ vẫn được giữ lại.';
      controls();
    } else perform(async () => { await request(flow.removeSync({id:watch.value})); return ''; });
  };
  dialog.onclose = () => { ++epoch; form.reset(); };
  flow.onCommand(command => {
    if (command !== 'file-sync' || document.querySelector('dialog[open]')) return;
    refresh([],[],null);
    dialog.showModal();
    perform(async () => '');
  });
})();
