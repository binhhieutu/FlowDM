'use strict';
(() => {
  if (!window.flow.listGrabProjects || !window.batchUI) return;
  const el = id => document.getElementById(id);
  const panel = document.createElement('details'); panel.id = 'grab-projects';
  const summary = document.createElement('summary'); summary.textContent = 'Dự án và lịch quét';
  const fields = document.createElement('div'); fields.className = 'grab-project-fields';
  const actions = document.createElement('div'); actions.className = 'batch-toolbar';
  const result = document.createElement('p'); result.className = 'hint'; result.setAttribute('role', 'status');
  const hint = document.createElement('p'); hint.className = 'hint';
  hint.textContent = 'Quét khi ứng dụng đang mở. Nhập 0 để tắt lịch, hoặc 5–10.080 phút để lặp. Chỉ lưu liên kết không có tham số truy vấn. Bạn chọn tệp trước khi tải.';
  let projects = [], revision = 0, working = false, staged = null, deleteId = null, refreshPending = false;
  function field(id, label, options, tag = 'input') {
    const wrapper = document.createElement('label'); wrapper.htmlFor = id; wrapper.textContent = label;
    const control = document.createElement(tag); Object.assign(control, { id, ...options });
    wrapper.append(control); fields.append(wrapper); return control;
  }
  const select = field('project-select', 'Dự án', {}, 'select');
  select.add(new Option('Dự án mới', ''));
  const name = field('project-name', 'Tên dự án', { maxLength: 80, placeholder: 'Ví dụ, tài liệu học tập' });
  const interval = field('project-interval', 'Lặp sau (phút)', { type: 'number', min: '0', max: '10080', value: '0' });
  function button(id, label, operation) {
    const item = document.createElement('button');
    Object.assign(item, { type: 'button', id: 'project-' + id, className: 'secondary', textContent: label });
    item.addEventListener('click', () => perform(operation));
    actions.append(item); return item;
  }
  const current = () => projects.find(project => project.id === select.value);
  const save = button('save', 'Lưu dự án', async () => {
    const project = await invoke('saveGrabProject', {
      ...(select.value ? { id: select.value } : {}), name: name.value, seed: el('grab-seed').value.trim(),
      include: el('grab-include').value, exclude: el('grab-exclude').value, assets: el('grab-assets').checked,
      maxDepth: Number(el('grab-depth').value), maxPages: Number(el('grab-pages').value), intervalMinutes: Number(interval.value)
    });
    await reload(project.id, true);
  });
  const run = button('run', 'Quét bản đã lưu', async () => {
    await invoke('startGrab', { projectId: select.value });
    await reload();
  });
  const stop = button('stop', 'Dừng quét', async () => {
    const [job] = await invoke('listGrabs');
    if (job?.projectId === select.value && job.status === 'running') await invoke('cancelGrab', { id: job.id });
    await reload();
  });
  const preview = button('preview', 'Xem link mới', async () => {
    const id = select.value, epoch = window.batchUI.currentView();
    const { urls } = await invoke('readGrabProject', { id });
    if (!window.batchUI.showProjectUrls(urls, epoch)) return;
    staged = { id, urls, epoch: window.batchUI.currentView() };
    el('batch-results').scrollIntoView({ block: 'nearest' });
  });
  const reviewed = button('reviewed', 'Đánh dấu đã xem', async () => {
    if (!staged || staged.id !== select.value || staged.epoch !== window.batchUI.currentView()) return;
    await invoke('readGrabProject', { id: staged.id, reviewed: staged.urls });
    staged = null;
    await reload();
  });
  const remove = button('delete', 'Xóa dự án', async () => {
    if (deleteId !== select.value) { deleteId = select.value; return; }
    await invoke('removeGrabProject', { id: select.value }); await reload('', true);
  });
  panel.append(summary, fields, hint, actions, result);
  el('grab-status').after(panel);

  async function invoke(method, input) {
    const response = await window.flow[method](input);
    if (!response.ok) throw Error(response.error);
    return response.data;
  }
  function displayError(error) { result.className = 'error'; result.textContent = error.message; }
  function controls() {
    const project = current(); const running = !!project?.running;
    select.disabled = working; name.disabled = interval.disabled = save.disabled = working || running;
    run.disabled = working || !project || running || project.routeBlocked;
    stop.disabled = working || !running;
    preview.disabled = working || !project?.pendingCount;
    reviewed.disabled = working || !staged || staged.id !== select.value || staged.epoch !== window.batchUI.currentView();
    remove.disabled = working || !project || running;
    remove.textContent = deleteId && deleteId === select.value ? 'Xác nhận xóa' : 'Xóa dự án';
  }
  function describe() {
    result.className = 'hint';
    const p = current();
    if (!p) { result.textContent = 'Thiết lập trang bắt đầu và bộ lọc ở trên rồi lưu dự án.'; return; }
    const state = { ready: 'Chưa quét', completed: 'Đã quét', partial: 'Có trang không đọc được', cancelled: 'Đã dừng quét', failed: 'Quét lỗi' };
    const next = p.nextAt ? 'Lần tới ' + new Date(p.nextAt).toLocaleString('vi-VN') : 'Lịch đang tắt';
    const status = p.running ? 'Đang quét' : state[p.status];
    const extra = p.ignored ? ' · Bỏ qua ' + p.ignored + ' link có tham số hoặc vượt giới hạn' : '';
    result.textContent = status + ' · ' + p.pendingCount + ' liên kết mới · ' + next + extra;
    if (p.routeBlocked) result.textContent += ' · Proxy đã đổi. Khôi phục đường truyền cũ hoặc lưu lại để đổi đường truyền.';
  }
  function loadFields() {
    const p = current(); staged = null; deleteId = null;
    name.value = p?.name ?? ''; interval.value = String(p?.intervalMinutes ?? 0);
    if (p) {
      el('grab-seed').value = p.seed; el('grab-depth').value = p.maxDepth; el('grab-pages').value = p.maxPages;
      el('grab-include').value = p.include; el('grab-exclude').value = p.exclude; el('grab-assets').checked = p.assets;
    }
    describe(); controls();
  }
  async function reload(id = select.value, load = false) {
    const request = ++revision;
    const list = await invoke('listGrabProjects');
    if (request !== revision) return;
    projects = list;
    select.replaceChildren(new Option('Dự án mới', ''), ...list.map(p => new Option(p.name + (p.pendingCount ? ' (' + p.pendingCount + ')' : ''), p.id)));
    select.value = list.some(p => p.id === id) ? id : '';
    if (load) loadFields();
    else { describe(); controls(); }
  }
  async function perform(operation) {
    if (working) return;
    working = true; controls();
    try { await operation(); }
    catch (error) { displayError(error); }
    finally {
      working = false; controls();
      if (refreshPending) { refreshPending = false; refresh(); }
    }
  }
  function refresh() {
    if (!panel.open || !el('batch-dialog').open) return;
    if (working) { refreshPending = true; return; }
    void reload().catch(displayError);
  }
  select.addEventListener('change', () => { revision++; loadFields(); });
  panel.addEventListener('toggle', refresh);
  el('batch-dialog').addEventListener('close', () => { deleteId = null; staged = null; revision++; controls(); });
  el('batch-button').addEventListener('click', refresh);
  el('grabber-button').addEventListener('click', refresh);
  el('grab-start').addEventListener('click', () => { staged = null; controls(); });
  window.flow.onGrabChange?.(job => { if (job?.projectId && (job.status !== 'running' || !job.pages)) refresh(); });
  window.flow.onPreferences?.(refresh);
  describe(); controls();
})();
