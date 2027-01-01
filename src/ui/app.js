'use strict';
const $ = id => document.getElementById(id);
const labels = { queued: 'Chờ tải', downloading: 'Đang tải', paused: 'Tạm dừng', completed: 'Hoàn tất', failed: 'Thất bại', canceled: 'Đã hủy' };
const statusLabel = task => task.quotaBlocked ? 'Chờ hạn mức' : labels[task.status] || task.status;
let tasks = []; let filter = 'all'; let selected = null; let defaultDirectory = ''; let toastTimer; let refreshingId = null;
let connectionTask = null; let connectionDraft = null; let changingConnections = false;
const bytes = number => {
  if (number === null || number === undefined) return 'Chưa rõ';
  if (number < 1024) return `${Math.max(0, number).toFixed(0)} B`;
  const unit = Math.min(Math.floor(Math.log(number) / Math.log(1024)), 4);
  return `${(number / 1024 ** unit).toFixed(unit > 1 ? 2 : 0)} ${['B', 'KiB', 'MiB', 'GiB', 'TiB'][unit]}`;
};
function toast(message) { $('toast').textContent = message; $('toast').hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => { $('toast').hidden = true; }, 6000); }
async function action(id, op) {
  const result = await window.flow.action(id, op);
  if (!result.ok) toast(result.error);
  else if (op === 'remove' && id === selected) selected = null;
  await refresh();
}
async function refresh() { const result = await window.flow.list(); if (result.ok) { tasks = result.data; render(); } else toast(result.error); }
function element(tag, className, text) { const el = document.createElement(tag); if (className) el.className = className; if (text !== undefined) el.textContent = text; return el; }
function taskButton(task, op, name, className = '') {
  const button = element('button', className, op === 'remove' ? '×' : name); button.type = 'button'; button.setAttribute('aria-label', name); button.title = name;
  button.addEventListener('click', event => {
    event.stopPropagation();
    if (op === 'cancel' || op === 'remove') return window.libraryUI.ask(op,[task]);
    action(task.id, op);
  });
  return button;
}
function matches(task) {
  const groups = { all: true, active: ['downloading', 'queued'].includes(task.status), paused: task.status === 'paused', completed: task.status === 'completed', failed: (['failed', 'canceled'].includes(task.status) || task.postScan?.status === 'failed') };
  const query = $('search').value.trim().toLocaleLowerCase();
  const category = window.libraryModel.matchCategory(task);
  return groups[filter] && (!$('category-filter').value || category === $('category-filter').value) &&
    (!query || `${task.filename} ${task.url} ${task.description || ''} ${category}`.toLocaleLowerCase().includes(query));
}
function render() {
  const focused = document.activeElement;
  const focusRow = focused?.closest('[data-task]');
  const focusTarget = focusRow ? { id: focusRow.dataset.task, row: focused === focusRow, tag: focused.tagName, label: focused.getAttribute('aria-label'), text: focused.textContent } : null;
  for (const button of document.querySelectorAll('[data-filter]')) button.setAttribute('aria-current', String(button.dataset.filter === filter));
  $('count-all').textContent = tasks.length;
  $('count-active').textContent = tasks.filter(t => ['downloading', 'queued'].includes(t.status)).length;
  $('count-paused').textContent = tasks.filter(t => t.status === 'paused').length;
  $('count-completed').textContent = tasks.filter(t => t.status === 'completed').length;
  $('count-failed').textContent = tasks.filter(t => ['failed', 'canceled'].includes(t.status) || t.postScan?.status === 'failed').length;
  $('transfer-speed').textContent = `${bytes(tasks.reduce((sum, t) => sum + (t.status === 'downloading' ? t.speed || 0 : 0), 0))}/s`;
  const active = tasks.filter(t => t.status === 'downloading').length;
  const queued = tasks.filter(t => t.status === 'queued').length;
  $('queue-summary').textContent = active || queued ? `${active} đang tải · ${queued} đang chờ` : 'Không có lượt tải đang chạy';
  window.libraryUI?.categories(tasks);
  const filteredList = tasks.filter(matches);
  const ordered = window.queueUI?.filterTasks(filteredList) || filteredList;
  const shown = window.viewUI?.sort(ordered) || ordered;
  const chosen = window.libraryUI?.update(shown) || new Set([selected]);
  $('visible-count').textContent = `${shown.length} tệp` + (chosen.size > 1 ? ` · Đã chọn ${chosen.size}` : '');
  $('empty').hidden = shown.length > 0;
  const searching = !!$('search').value.trim();
  const filtered = filter !== 'all' || $('queue-filter').value !== 'all' || !!$('category-filter').value;
  $('empty-title').textContent = searching ? 'Không tìm thấy tệp' : filtered ? ({ active: 'Chưa có lượt tải đang chạy', paused: 'Chưa có tệp tạm dừng', completed: 'Chưa có tệp hoàn tất', failed: 'Không có tệp cần xử lý' }[filter] || 'Hàng đợi chưa có tệp phù hợp') : 'Sẵn sàng cho lượt tải tiếp theo';
  $('empty-message').textContent = searching || filtered ? 'Thử từ khóa khác hoặc xóa bộ lọc để xem danh sách tải.' : 'Thêm liên kết tệp hoặc video để bắt đầu. Tiến trình được lưu để bạn có thể tiếp tục sau.';
  $('empty-add').hidden = searching || filtered || tasks.length > 0;
  $('empty-reset').hidden = !searching && !filtered;
  const openTaskMenu = $('tasks').querySelector('.task-menu[open]')?.closest('[data-task]')?.dataset.task;
  $('tasks').replaceChildren(...shown.map((task, index) => {
    const row = element('div', `task${chosen.has(task.id) ? ' chosen' : ''}`);
    row.setAttribute('aria-selected', String(chosen.has(task.id)));
    row.dataset.task = task.id; row.tabIndex = 0; row.setAttribute('role', 'row');
    row.setAttribute('aria-label', `${task.filename}, ${statusLabel(task)}`);
    const select = (event, id = task.id) => {
      for (const menu of $('tasks').querySelectorAll('.task-menu[open]')) menu.open = false;
      window.libraryUI.select(id,event); render();
    };
    row.addEventListener('click', select);
    row.addEventListener('contextmenu', event => {
      event.preventDefault(); if (!chosen.has(task.id)) window.libraryUI.select(task.id,{});
      for (const menu of $('tasks').querySelectorAll('.task-menu[open]')) menu.open = false;
      row.querySelector('.task-menu').open = true; render();
    });
    row.addEventListener('keydown', event => {
      if (event.target !== row) return;
      if (['Enter', ' '].includes(event.key)) { event.preventDefault(); select(event); }
      if (['ArrowDown', 'ArrowUp'].includes(event.key)) {
        event.preventDefault(); const target = shown[Math.max(0, Math.min(shown.length - 1, index + (event.key === 'ArrowDown' ? 1 : -1)))].id;
        select(event, target); [...$('tasks').children].find(node => node.dataset.task === target)?.focus();
      }
    });
    const info = element('div', 'file-info'); const type = window.flowFileTypes.fileType(task.filename);
    const icon = element('span', 'file-icon'); icon.dataset.fileKind = type.kind;
    icon.append(window.desktopUI?.fileIcon(task.filename) || element('span', '', task.filename.split('.').pop().slice(0, 4)));
    const copy = element('div', 'file-copy'); copy.append(element('span', 'file-name', task.filename));
    let host = ''; try { host = new URL(task.url).hostname; } catch { host = 'Địa chỉ không hợp lệ'; }
    copy.append(element('span', 'file-host', host));
    info.title = `${task.filename}\n${host}${task.category ? '\nNhóm: ' + task.category : ''}${task.postScan ? '\nQuét: ' + task.postScan.status : ''}`;
    info.append(icon, copy);
    const size = element('span', 'file-size', bytes(task.totalBytes));
    const progress = element('div', 'task-progress');
    const pct = task.totalBytes ? Math.min(100, task.downloadedBytes / task.totalBytes * 100) : task.status === 'completed' ? 100 : 0;
    progress.append(element('span', 'progress-meta', task.totalBytes || task.status === 'completed' ? `${pct.toFixed(0)}%` : '—'));
    const meter = element('progress', 'meter'); meter.max = 100; meter.value = pct; meter.setAttribute('aria-label', `Tiến trình ${task.filename}`);
    progress.append(meter); progress.title = `${bytes(task.downloadedBytes)} / ${bytes(task.totalBytes)}${task.startAt ? '\nHẹn giờ: ' + new Date(task.startAt).toLocaleString('vi-VN') : ''}`;
    const speed = element('span', 'task-speed', task.status === 'downloading' ? `${bytes(task.speed || 0)}/s` : '—');
    const status = element('span', `status ${task.status}`, statusLabel(task));
    if (task.postScan && task.postScan.status !== 'skipped') status.textContent = ({ running: 'Đang quét sau tải', pending: 'Chờ quét', passed: 'Quét hoàn tất', failed: 'Quét lỗi — giữ nguyên tệp' })[task.postScan.status] || status.textContent;
    status.title = status.textContent;
    if (task.postScan?.status === 'failed') { status.title = 'Quét lỗi — giữ nguyên tệp'; status.classList.add('scan-failed'); }
    const seconds = task.status === 'downloading' && task.speed > 0 && task.totalBytes ? Math.max(0, Math.ceil((task.totalBytes - task.downloadedBytes) / task.speed)) : null;
    const eta = element('span', 'task-eta', seconds === null ? '—' : `${Math.floor(seconds / 60).toString().padStart(2, '0')}:${(seconds % 60).toString().padStart(2, '0')}`);
    const buttons = element('div', 'task-actions');
    const common = (op, name, glyph, className = '') => { const button = taskButton(task, op, name, className); window.desktopUI?.iconButton(button, glyph); buttons.append(button); };
    if (['downloading', 'queued'].includes(task.status)) common('pause', 'Tạm dừng', 'pause');
    if (['paused', 'failed'].includes(task.status)) common('resume', task.status === 'failed' ? 'Thử lại' : 'Tiếp tục', 'play');
    if (task.status === 'completed') common('reveal', 'Mở vị trí', 'folder');
    if (['downloading', 'queued', 'paused'].includes(task.status)) common('cancel', 'Hủy', 'stop', 'danger');
    else common('remove', 'Xóa khỏi danh sách', 'remove', 'remove');
    const menu = element('details', 'task-menu'); menu.open = openTaskMenu === task.id;
    const summary = element('summary', '', '⋯'); summary.setAttribute('aria-label', `Thao tác ${task.filename}`); summary.title = 'Thao tác khác';
    summary.addEventListener('click', event => {
      event.preventDefault(); event.stopPropagation();
      const open = !menu.open; for (const other of $('tasks').querySelectorAll('.task-menu')) other.open = false;
      menu.open = open; if (!chosen.has(task.id)) window.libraryUI.select(task.id,{}); render();
    });
    const extra = element('div', 'task-extra'); extra.addEventListener('click', event => { event.stopPropagation(); if (event.target.closest('button')) menu.open = false; });
    if (!task.syncPin && ['paused', 'failed'].includes(task.status) && task.mediaType !== 'ftp') {
      const update = element('button', '', 'Cập nhật liên kết'); update.type = 'button';
      update.addEventListener('click', () => { refreshingId = task.id; $('refresh-url').value = ''; $('refresh-error').hidden = true; $('refresh-dialog').showModal(); $('refresh-url').focus(); }); extra.append(update);
      if (['direct', 'hls'].includes(task.mediaType || 'direct')) {
        const reconnect = element('button', '', 'Kết nối lại từ trình duyệt'); reconnect.type = 'button';
        reconnect.addEventListener('click', async () => {
          reconnect.disabled = true;
          try { const result = await window.flow.requestCredentials(task.id); if (!result.ok) throw Error(result.error); toast(`Mở trang ${result.data.origin}, bật quyền đăng nhập trong tiện ích FlowDM rồi chọn Tìm tác vụ cần kết nối lại. Yêu cầu có hiệu lực 2 phút.`); }
          catch (error) { toast(error.message); } finally { reconnect.disabled = false; }
        }); extra.append(reconnect);
      }
    }
    window.libraryUI?.decorate(extra, task, info);
    window.settingsUI?.decorateTask(extra, task); menu.append(summary, extra); buttons.append(menu);
    const cells = {name:info, size, progress, speed, status, eta};
    for (const cell of [...(window.viewUI?.cells(task,cells) || Object.values(cells)),buttons]) { cell.setAttribute('role', 'cell'); row.append(cell); }
    window.queueUI?.decorateTask(row, task); return row;
  }));

  if (focusTarget) {
    const row = [...$('tasks').children].find(node => node.dataset.task === focusTarget.id);
    const control = focusTarget.row ? row : [...(row?.querySelectorAll('button, select, input, summary') || [])].find(node => node.tagName === focusTarget.tag && (focusTarget.label ? node.getAttribute('aria-label') === focusTarget.label : node.textContent === focusTarget.text));
    (control || row)?.focus({ preventScroll: true });
  }
  const task = shown.find(t => t.id === selected);
  $('details').hidden = !task;
  window.desktopUI?.updateSelection(task, shown.filter(item => chosen.has(item.id)));
  window.desktopUI?.positionMenus();
  if (task) {
    window.libraryUI?.rateControl(task);
    try { const sourceUrl = new URL(task.url); for (const key of [...sourceUrl.searchParams.keys()]) sourceUrl.searchParams.set(key, '•••'); sourceUrl.hash = ''; $('detail-source').textContent = sourceUrl.href; } catch { $('detail-source').textContent = 'Nguồn không hợp lệ'; }
    $('detail-name').textContent = task.filename; $('detail-state').textContent = statusLabel(task);
    $('detail-name').title = task.description || task.filename;
    const streamed = ['hls', 'dash', 'youtube'].includes(task.mediaType); $('detail-path').textContent = task.path; $('detail-connections').textContent = streamed ? `${task.connections} kết nối tối đa · ${task.media?.completedSegments || 0}/${task.media?.segmentCount || '?'} đoạn ${task.mediaType.toUpperCase()}` : `${task.activeConnections || 0}/${task.connections} kết nối · ${task.segments.length} vùng`;
    if (connectionTask !== task.id) { connectionTask = task.id; connectionDraft = null; $('connection-change-error').hidden = true; }
    const site = window.downloadPreferences?.settings.limits?.sites.find(rule=>rule.host===new URL(task.url).hostname.replace(/\.$/,''));
    if (site && task.connections>site.connections) $('detail-connections').textContent += ' · Giới hạn máy chủ ' + site.connections;
    $('connection-controls').hidden = task.mediaType === 'ftp' || !['queued', 'downloading', 'paused', 'failed'].includes(task.status);
    const count = String(connectionDraft ?? task.connections);
    if (![...$('live-connections').options].some(option => option.value === count)) $('live-connections').add(new Option(`${count} kết nối`, count));
    const unavailable = streamed && task.status === 'downloading' && task.media?.canResize === false;
    $('live-connections').value = count; $('live-connections').disabled = changingConnections; $('apply-connections').disabled = changingConnections || unavailable;
    $('connection-hint').textContent = streamed ? task.mediaType === 'hls' ? 'Đổi số kết nối tại ranh giới đoạn, giữ lại các đoạn đã tải.' : unavailable ? 'Đang chuẩn bị hoặc định dạng hiện tại chưa hỗ trợ đổi kết nối an toàn; tác vụ vẫn tiếp tục.' : 'Đổi kết nối bằng tiếp tục từ checkpoint; giữ các đoạn hoàn tất.' : task.ranges ? 'Giữ tiến độ khi đổi số kết nối; tự chia phần còn thiếu.' : 'Số kết nối thực tế phụ thuộc máy chủ; có thể chỉ dùng một kết nối.';
    $('detail-hash').textContent = task.sha256 || 'Được tính khi tải hoàn tất';
    $('detail-error').hidden = !task.error && !streamed && task.postScan?.status !== 'failed'; $('detail-error').textContent = task.error || (task.postScan?.status === 'failed' ? 'Tải đã hoàn tất; quét sau tải thất bại. Tệp được giữ nguyên. ' + (task.postScan.error || '') : '') || (streamed ? `Giữ lại các đoạn đã tải khi tạm dừng hoặc đóng app. Đã dùng lại ${task.media?.reusedResources || 0} đoạn; đoạn còn dở có thể tải lại riêng.` : '');
    $('segments').replaceChildren(...(task.segments || []).map((segment, index) => {
      const meter = element('progress', 'meter'); meter.max = Math.max(1, segment.end - segment.start + 1); meter.value = segment.received || 0; meter.title = `Vùng ${index + 1}: ${bytes(segment.received)}`; return meter;
    }));
  }
}
function showAdd() { window.mediaChoice?.reset(); $('form-error').hidden = true; $('directory').value = defaultDirectory; $('directory').dataset.explicit = 'false'; if ($('allow-duplicate')) $('allow-duplicate').checked = false; if ($('ftp-user')) $('ftp-user').value = ''; if ($('ftp-password')) $('ftp-password').value = ''; window.settingsUI?.ftpHint(); $('add-dialog').showModal(); $('url').focus(); }
$('live-connections').addEventListener('change', () => { connectionDraft = Number($('live-connections').value); });
$('apply-connections').addEventListener('click', async () => {
  if (changingConnections) return;
  const id = selected; const count = Number($('live-connections').value);
  changingConnections = true; $('connection-change-error').hidden = true; render();
  try {
    const result = await window.flow.setConnections(id, count);
    if (!result.ok) throw Error(result.error);
    connectionDraft = null; toast(`Đã đặt tối đa ${count} kết nối và giữ tiến độ.`); await refresh();
  } catch (error) { $('connection-change-error').textContent = error.message; $('connection-change-error').hidden = false; }
  finally { changingConnections = false; render(); }
});
for (const id of ['refresh-close', 'refresh-cancel']) $(id).addEventListener('click', () => $('refresh-dialog').close());
$('refresh-form').addEventListener('submit', async event => {
  event.preventDefault(); if ($('refresh-submit').disabled) return;
  $('refresh-error').hidden = true; $('refresh-submit').disabled = true;
  try {
    const result = await window.flow.refreshSource(refreshingId, $('refresh-url').value.trim());
    if (!result.ok) throw Error(result.error);
    $('refresh-dialog').close(); toast('Đã cập nhật liên kết và giữ tiến độ. Nhấn Tiếp tục để tải.'); await refresh();
  } catch (error) { $('refresh-error').textContent = error.message; $('refresh-error').hidden = false; }
  finally { $('refresh-submit').disabled = false; }
});
$('add-button').addEventListener('click', showAdd); $('empty-add').addEventListener('click', showAdd);
for (const id of ['close-dialog', 'cancel-dialog']) $(id).addEventListener('click', () => $('add-dialog').close());
$('choose-directory').addEventListener('click', async () => { const result = await window.flow.chooseDirectory(); if (result.ok && result.data) { $('directory').value = result.data; $('directory').dataset.explicit = 'true'; } else if (!result.ok) toast(result.error); });
$('open-folder').addEventListener('click', async () => { const result = await window.flow.openFolder(); if (!result.ok) toast(result.error); });
$('search').addEventListener('input', render);
$('category-filter').addEventListener('change',render);
$('empty-reset').addEventListener('click', () => { $('category-filter').value=''; $('search').value = ''; $('queue-filter').value = 'all'; $('queue-filter').dispatchEvent(new Event('change')); document.querySelector('[data-filter="all"]').click(); $('search').focus(); });
for (const button of document.querySelectorAll('[data-filter]')) button.addEventListener('click', () => {
  filter = button.dataset.filter; document.querySelector('[data-filter].selected')?.classList.remove('selected'); button.classList.add('selected');
  $('view-title').textContent = { all: 'Tất cả tệp', active: 'Đang tải', paused: 'Tạm dừng', completed: 'Hoàn tất', failed: 'Cần xử lý' }[filter]; render();
});
for (const [id, op, states] of [['pause-all', 'pause', ['downloading', 'queued']], ['resume-all', 'resume', ['paused']]]) $(id).addEventListener('click', async () => {
  for (const task of tasks.filter(t => states.includes(t.status))) { const result = await window.flow.action(task.id, op); if (!result.ok) toast(result.error); }
  await refresh();
});
$('add-form').addEventListener('submit', async event => {
  event.preventDefault(); if ($('add-form').dataset.busy === 'true' || $('submit-download').disabled) return;
  $('add-form').dataset.busy = 'true'; $('form-error').hidden = true; $('submit-download').disabled = true;
  try {
    const input = { url: $('url').value.trim(), queueId: $('add-queue')?.value || 'default', connections: Number($('connections').value), speedLimit: Number($('speed-limit').value) * 1024 };
    if ($('media-type').value !== 'auto') input.mediaType = $('media-type').value;
    if ($('filename').value.trim()) input.filename = $('filename').value.trim();
    if ($('directory').value && (!window.downloadPreferences?.settings.categories.enabled || $('directory').dataset.explicit === 'true')) input.directory = $('directory').value;
    if ($('allow-duplicate')?.checked) input.allowDuplicate = true;
    if (/^ftp(?:s(?:\+implicit)?)?:/i.test(input.url)) {
      input.ftpMode = $('ftp-mode')?.value || 'passive';
      if ($('ftp-user')?.value) input.ftpCredentials = { user: $('ftp-user').value, password: $('ftp-password').value };
    }
    if ($('start-at').value) input.startAt = new Date($('start-at').value).toISOString();
    if (event.submitter?.id === 'download-later') input.startPaused = true;
    if ($('add-description').value.trim()) input.description = $('add-description').value.trim();
    if ($('http-login').checked) input.httpCredentials = {user:$('http-user').value,password:$('http-password').value};
    const media = window.mediaChoice?.optionsForUrl(input.url) || {};
    let result;
    if (media.playlist) {
      if (input.httpCredentials) throw Error('Playlist YouTube không dùng đăng nhập HTTP Basic.');
      const batch = await window.flow.addPlaylist({ catalogId: media.catalogId, entryIds: media.entryIds, queueId: input.queueId, connections: input.connections, speedLimit: input.speedLimit, startPaused:input.startPaused, startAt:input.startAt, description:input.description, ...(input.directory ? { directory: input.directory } : {}) });
      if (!batch.ok) throw Error(batch.error);
      if (!batch.data.created.length) throw Error(batch.data.errors[0]?.error || 'Không tạo được tác vụ playlist.');
      toast(`Đã thêm ${batch.data.created.length} video${batch.data.errors.length ? `; ${batch.data.errors.length} mục lỗi` : ''}.`);
      result = { ok: true, data: batch.data.created[0] };
    } else result = await window.flow.add({ ...input, ...media });
    if (!result.ok) throw new Error(result.error);
    selected = result.data.id; window.libraryUI?.reset(selected); $('category-filter').value=''; $('search').value=''; filter = 'all'; document.querySelector('[data-filter="all"]').click();
    $('add-dialog').close(); if ($('ftp-password')) $('ftp-password').value = ''; $('url').value = ''; $('filename').value = ''; $('start-at').value = ''; await refresh();
  } catch (error) { $('form-error').textContent = error.message; $('form-error').hidden = false; }
  finally { delete $('add-form').dataset.busy; $('submit-download').disabled = false; }
});
window.flow.onChange(next => { window.viewUI?.notify(tasks,next); tasks = next; if (!selected && tasks.length && !window.libraryUI?.hasInteracted()) selected = tasks[0].id; render(); });
$('update-button').addEventListener('click', async () => { try { const result = await window.flow.updateInfo(); if (!result.ok) throw Error(result.error); $('update-message').textContent = `Phiên bản hiện tại: ${result.data.currentVersion}. ${result.data.message}`; $('update-dialog').showModal(); } catch (error) { toast(error.message); } });
$('update-close').addEventListener('click', () => $('update-dialog').close());
$('update-github').addEventListener('click', async () => { try { const result = await window.flow.openReleasePage(); if (!result.ok) throw Error(result.error); } catch (error) { toast(error.message); } });
(async () => { const info = await window.flow.info(); if (info.ok) { defaultDirectory = info.data.downloadDir; $('app-version').textContent = `v${info.data.version} · ${info.data.platform}`; $('bridge-status').textContent = info.data.bridgeAvailable ? 'Sẵn sàng nhận liên kết từ trình duyệt' : 'Tích hợp trình duyệt chưa sẵn sàng'; if (info.data.mediaTools && !info.data.mediaTools.ready) $('media-type-hint').textContent = `HLS/DASH/YouTube chưa sẵn sàng: ${info.data.mediaTools.error || 'thiếu công cụ media'}`; } await refresh(); })().catch(error => toast(error.message));
