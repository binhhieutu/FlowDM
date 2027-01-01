'use strict';
(() => {
  if (!window.flow.previewBatch || !document.getElementById('batch-button')) return;
  const el = id => document.getElementById(id);
  let entries = []; const selected = new Set(); let busy = null; let grabId = null; let grabbing = false; let viewEpoch = 0; let grabEpoch = 0; let pendingText = null;
  let queueRequest = 0; let pickerRequest = 0;
  // Editing the preview invalidates its content, not the dialog's destination.
  let dialogEpoch = 0; let initializing = false;
  const currentDialog = epoch => epoch === dialogEpoch && el('batch-dialog').open;
  let offlinePages = 0, savingReader = false;
  let archivePages = 0, archiving = false, scannedSeed = '';
  const liveView = epoch => epoch === viewEpoch && el('batch-dialog').open;
  async function invoke(method, input) { const result = await window.flow[method](input); if (!result.ok) throw Error(result.error); return result.data; }
  function failure(error) { el('batch-error').textContent = error.message; el('batch-error').hidden = false; }
  function message(text) { el('batch-message').textContent = text; }
  function inputField(id, label, options = {}) {
    const field = document.createElement('label'); field.htmlFor = id; field.textContent = label;
    const input = document.createElement('input'); Object.assign(input, { id, spellcheck: false, ...options });
    field.append(input); return field;
  }
  function sourceButton(id, caption) {
    const button = document.createElement('button');
    Object.assign(button, { type: 'button', id, className: 'secondary', textContent: caption });
    return button;
  }
  function showRange(show) {
    el('batch-range').hidden = !show;
    el('batch-range-toggle').setAttribute('aria-expanded', String(show));
    if (show) el('range-template').focus();
  }
  function prepareSources() {
    const toolbar = el('batch-preview').closest('.batch-toolbar');
    const picker = sourceButton('batch-import-file', 'Mở tệp…');
    const file = document.createElement('input');
    Object.assign(file, { id: 'batch-file', type: 'file', hidden: true, accept: '.txt,.lst,.htm,.html,.ef2' });
    picker.title = 'TXT, HTML hoặc EF2 dùng UTF-8. EF2 chỉ nhập URL, bỏ qua các tiêu đề riêng tư.';
    picker.addEventListener('click', () => file.click());
    file.addEventListener('change', () => {
      const item = file.files[0]; file.value = '';
      if (item) void preview({ file: item });
    });
    const toggle = sourceButton('batch-range-toggle', 'Tạo dãy URL');
    toggle.setAttribute('aria-controls', 'batch-range'); toggle.setAttribute('aria-expanded', 'false');
    toggle.addEventListener('click', () => showRange(el('batch-range').hidden));
    const fields = document.createElement('div'); fields.id = 'batch-range'; fields.hidden = true;
    const generate = sourceButton('range-preview', 'Xem dãy');
    generate.addEventListener('click', () => preview({ range: {
      template: el('range-template').value.trim(), from: el('range-from').value.trim(), to: el('range-to').value.trim(),
      step: Number(el('range-step').value), digits: Number(el('range-digits').value)
    } }));
    const hint = document.createElement('p'); hint.className = 'hint';
    hint.textContent = 'Thay mỗi dấu * bằng cùng một giá trị, ví dụ 001–100 hoặc A–Z. Đặt số chữ số bằng 0 để tự nhận.';
    fields.append(inputField('range-template', 'URL mẫu', { placeholder: 'https://example.com/tap-*.mp4', maxLength: 32768 }),
      inputField('range-from', 'Từ', { value: '1', maxLength: 12 }), inputField('range-to', 'Đến', { value: '10', maxLength: 12 }),
      inputField('range-step', 'Bước', { type: 'number', min: 1, value: '1' }),
      inputField('range-digits', 'Số chữ số', { type: 'number', min: 0, max: 12, value: '0' }), generate, hint);
    toolbar.querySelector('.hint').before(picker, file, toggle); toolbar.append(fields);
    const filters = document.createElement('div'); filters.id = 'grab-filters';
    filters.append(inputField('grab-include', 'Chỉ lấy đuôi tệp', { placeholder: 'jpg, png, mp4 hoặc để trống', maxLength: 512 }),
      inputField('grab-exclude', 'Loại trừ đuôi tệp', { placeholder: 'exe, zip, tar.gz', maxLength: 512 }));
    const assets = inputField('grab-assets', 'Lấy cả ảnh, video và âm thanh nhúng cùng nguồn', { type: 'checkbox' });
    assets.className = 'check-label'; assets.prepend(assets.lastElementChild);
    el('grab-start').closest('.batch-toolbar').before(filters, assets);
    const save = sourceButton('grab-offline', 'Lưu bản đọc…');
    save.title = 'Lưu văn bản và liên kết giữa các trang đã quét vào một tệp HTML ngoại tuyến';
    save.addEventListener('click', saveReader);
    const archive = sourceButton('grab-archive', 'Lưu trang web…');
    archive.title = 'Tải thêm CSS và ảnh công khai cùng nguồn, rồi tạo thư mục mới có index.html';
    archive.addEventListener('click', saveArchive);
    el('grab-cancel').after(save, archive);
    const scripts = inputField('grab-scripts', 'Lưu thêm tệp JavaScript cùng nguồn dưới dạng văn bản chỉ để đọc', { type: 'checkbox' });
    scripts.className = 'check-label'; scripts.prepend(scripts.lastElementChild);
    el('grab-status').before(scripts);
    const description = document.createElement('p');
    description.className = 'hint';
    description.textContent = 'Bản đọc chỉ lưu chữ. Lưu trang web tải thêm tối đa 64 tài nguyên cùng nguồn, gồm CSS và ảnh. Bỏ qua URL có tham số và nội dung riêng tư.';
    el('grab-status').before(description);
    el('grab-seed').addEventListener('input', () => {
      if (offlinePages || archivePages) {
        offlinePages = archivePages = 0; el('grab-scripts').checked = false; controls();
        el('grab-status').textContent = 'Trang bắt đầu đã đổi. Hãy quét lại để lưu bản đọc.';
      }
    });
  }
  async function saveArchive() {
    if (savingReader || archiving || busy || grabbing || !archivePages || !grabId || grabEpoch !== viewEpoch) return;
    if (scannedSeed !== el('grab-seed').value.trim()) return failure(Error('Trang bắt đầu đã đổi. Hãy quét lại trước khi lưu.'));
    const id = grabId, epoch = viewEpoch, scripts = el('grab-scripts').checked;
    const previous = el('grab-status').textContent;
    archiving = true; controls(); el('batch-error').hidden = true;
    el('grab-status').textContent = 'Chọn nơi lưu trang web…';
    try {
      const saved = await invoke('saveArchive', { id, scripts });
      if (!liveView(epoch) || grabId !== id) return;
      if (!saved) { el('grab-status').textContent = previous; return; }
      const counts = [saved.pages + ' trang', saved.images + ' ảnh', saved.stylesheets + ' CSS', saved.scripts + ' mã nguồn'];
      if (saved.skipped) counts.push('bỏ qua ' + saved.skipped + ' tài nguyên');
      el('grab-status').textContent = 'Đã lưu ' + counts.join(' · ') + '. Mở ' + saved.folder + '/index.html để xem.';
    } catch (error) {
      if (liveView(epoch) && grabId === id) {
        el('grab-status').textContent = 'Chưa lưu trang web.';
        failure(error);
      }
    } finally { archiving = false; el('grab-scripts').checked = false; controls(); }
  }
  async function saveReader() {
    if (savingReader || archiving || busy || grabbing || !offlinePages || !grabId || grabEpoch !== viewEpoch) return;
    if (scannedSeed !== el('grab-seed').value.trim()) return failure(Error('Trang bắt đầu đã đổi. Hãy quét lại trước khi lưu.'));
    const id = grabId, epoch = viewEpoch;
    savingReader = true; controls(); el('batch-error').hidden = true;
    try {
      const saved = await invoke('saveOffline', { id });
      if (saved && liveView(epoch) && grabId === id) {
        el('grab-status').textContent = 'Đã lưu ' + saved.pages + ' trang vào bản đọc HTML ngoại tuyến.';
      }
    } catch (error) { if (liveView(epoch) && grabId === id) failure(error); }
    finally { savingReader = false; controls(); }
  }
  function controls() {
    el('batch-count').textContent = `${entries.filter(entry => `${entry.text || ''} ${entry.url}`.toLocaleLowerCase().includes(el('batch-filter').value.toLocaleLowerCase())).length}/${entries.length} liên kết · ${selected.size} đã chọn`;
    el('batch-submit').disabled = initializing || !el('batch-directory').value || busy || grabbing || archiving || !selected.size;
    el('batch-submit').textContent = `Tạo ${selected.size} lượt tải đã chọn`;
    el('batch-preview').disabled = busy || grabbing || archiving; el('grab-start').disabled = busy || grabbing || archiving;
    el('grab-cancel').disabled = !grabbing && !archiving; el('batch-select-visible').disabled = busy || grabbing || !entries.length;
    el('grab-cancel').textContent = archiving ? 'Dừng lưu' : 'Dừng lấy link';
    el('grab-seed').disabled = grabbing || savingReader || archiving;
    const cannotSave = savingReader || archiving || busy || grabbing || !grabId || grabEpoch !== viewEpoch;
    el('grab-offline').disabled = cannotSave || !offlinePages;
    el('grab-archive').disabled = el('grab-scripts').disabled = cannotSave || !archivePages;
    el('batch-text').disabled = archiving;
    for (const id of ['range-preview', 'batch-import-file', 'batch-range-toggle', 'grab-assets', 'grab-include', 'grab-exclude']) el(id).disabled = busy || grabbing || archiving;
  }
  function render() {
    const query = el('batch-filter').value.toLocaleLowerCase();
    const shown = entries.filter(entry => `${entry.text || ''} ${entry.url}`.toLocaleLowerCase().includes(query));
    el('batch-results').replaceChildren(...shown.map(entry => {
      const row = document.createElement('label'); row.className = 'batch-row'; row.dataset.batchUrl = entry.url;
      const check = document.createElement('input'); check.type = 'checkbox'; check.checked = selected.has(entry.url); check.disabled = busy || grabbing;
      check.addEventListener('change', () => { check.checked ? selected.add(entry.url) : selected.delete(entry.url); controls(); });
      const copy = document.createElement('span'); const url = document.createElement('span'); url.textContent = entry.url; copy.append(url);
      if (entry.text) { const caption = document.createElement('small'); caption.textContent = entry.text; copy.append(caption); }
      let filename = entry.url; try { filename = new URL(entry.url).pathname; } catch {}
      row.append(check); if (window.desktopUI) row.append(window.desktopUI.fileIcon(filename)); row.append(copy); return row;
    }));
    el('batch-count').textContent = `${shown.length}/${entries.length} liên kết · ${selected.size} đã chọn`; controls();
  }
  function replaceEntries(items) {
    entries = items.map(entry => typeof entry === 'string' ? { url: entry, text: '' } : entry);
    const available = new Set(entries.map(entry => entry.url)); for (const url of selected) if (!available.has(url)) selected.delete(url);
    render();
  }
  async function queues() {
    const epoch = dialogEpoch; const request = ++queueRequest;
    try {
      const list = await invoke('listQueues');
      if (!currentDialog(epoch) || request !== queueRequest) return;
      const value = el('batch-queue').value;
      el('batch-queue').replaceChildren(...list.map(queue => new Option(queue.name, queue.id)));
      el('batch-queue').value = list.some(queue => queue.id === value) ? value : 'default';
    } catch (error) { if (currentDialog(epoch) && request === queueRequest) failure(error); }
  }
  async function chooseDirectory() {
    const epoch = viewEpoch; const request = ++pickerRequest;
    try {
      const directory = await invoke('chooseDirectory');
      if (liveView(epoch) && request === pickerRequest && directory) { el('batch-directory').value = directory; controls(); }
    } catch (error) { if (liveView(epoch) && request === pickerRequest) failure(error); }
  }
  async function open(text) {
    if (typeof text === 'string' && busy?.kind === 'submit') { pendingText = text; return; }
    const freshText = typeof text === 'string';
    const epoch = freshText || !el('batch-dialog').open ? ++viewEpoch : viewEpoch;
    if (freshText) {
      const previous = grabbing || archiving ? grabId : null; grabId = null; grabbing = false;
      const operation = { kind: 'stage' }; busy = operation; controls();
      try { if (previous) await invoke('cancelGrab', { id: previous }); }
      catch (error) { if (epoch === viewEpoch) failure(error); }
      finally { if (busy === operation) busy = null; }
      if (epoch !== viewEpoch) return;
      el('grab-status').textContent = 'Đã dừng · Danh sách mới từ trình duyệt';
    }
    el('batch-error').hidden = true;
    if (typeof text === 'string') { el('batch-text').value = text; selected.clear(); replaceEntries([]); message('Danh sách từ trình duyệt. Nhấn Xem trước để kiểm tra và chọn link.'); }
    if (!el('batch-dialog').open) el('batch-dialog').showModal();
    if (freshText) { showRange(false); el('batch-filter').value = ''; window.desktopUI?.setBatchMode('import'); }
    const dialog = ++dialogEpoch;
    initializing = true; controls();
    try {
      const [, info] = await Promise.all([queues(), el('batch-directory').value ? null : invoke('info')]);
      if (currentDialog(dialog) && info && !el('batch-directory').value) el('batch-directory').value = info.downloadDir;
    } catch (error) { if (currentDialog(dialog)) failure(error); }
    finally { if (currentDialog(dialog)) { initializing = false; controls(); } }
  }
  async function cancelGrab() {
    if (grabId && archiving) {
      try { await invoke('cancelGrab', { id: grabId }); } catch (error) { failure(error); }
      return;
    }
    if (!grabId || !grabbing) return;
    try { applyGrab(await invoke('cancelGrab', { id: grabId })); } catch (error) { failure(error); }
  }
  async function close() {
    viewEpoch++; const previous = grabbing || archiving ? grabId : null; grabId = null; grabbing = false;
    el('grab-scripts').checked = false;
    if (busy?.kind !== 'submit') busy = null;
    el('batch-dialog').close(); controls();
    if (previous) { try { await invoke('cancelGrab', { id: previous }); } catch (error) { toast(error.message); } }
  }
  async function fileSource(file) {
    if (file.size > 512 * 1024) throw Error('Tệp danh sách vượt quá 512 KiB.');
    if (!/\.(?:txt|lst|html?|ef2)$/i.test(file.name)) throw Error('Chọn tệp TXT, LST, HTML, HTM hoặc EF2.');
    const data = await file.arrayBuffer();
    let text;
    try { text = new TextDecoder('utf-8', { fatal: true }).decode(data); }
    catch { throw Error('Tệp có ký tự không hợp lệ. Hãy lưu lại ở định dạng UTF-8.'); }
    if (/\.ef2$/i.test(file.name)) return { text:window.desktopOptions.parseEF2(text) };
    return /\.html?$/i.test(file.name) ? { html: text } : { text };
  }
  async function preview(source = {}) {
    if (busy || grabbing) return; const epoch = ++viewEpoch; const operation = { kind: 'preview' }; busy = operation; selected.clear(); replaceEntries([]); el('batch-error').hidden = true;
    try {
      const input = source.file ? await fileSource(source.file) : source.range ? source : { text: el('batch-text').value };
      if (!liveView(epoch)) return;
      const result = await invoke('previewBatch', input); if (!liveView(epoch)) return;
      if (source.file || source.range) {
        el('batch-text').value = input.text ?? result.urls.join('\n');
        el('batch-filter').value = ''; showRange(false);
      }
      selected.clear(); replaceEntries(result.urls);
      const errors = result.errors || []; message(`${result.urls.length} liên kết hợp lệ · ${result.duplicates || 0} trùng · ${errors.length} dòng lỗi${errors.length ? ': ' + errors.slice(0, 5).map(item => `dòng ${item.line}: ${item.message}`).join('; ') : ''}. Chưa tạo lượt tải.`);
    } catch (error) { if (epoch === viewEpoch) failure(error); }
    finally { if (busy === operation) busy = null; render(); }
  }
  async function submit() {
    if (initializing || !el('batch-directory').value || busy || grabbing || !selected.size) return;
    const operation = { kind: 'submit' }; busy = operation; render(); el('batch-error').hidden = true;
    try {
      const result = await invoke('submitBatch', { urls: entries.filter(entry => selected.has(entry.url)).map(entry => entry.url), queueId: el('batch-queue').value, directory: el('batch-directory').value, connections: Number(el('batch-connections').value) });
      const created = result.created || []; for (const task of created) selected.delete(task.url);
      message(`Đã tạo ${created.length} lượt tải · ${(result.errors || []).length} mục lỗi. Chỉ các link được chọn mới được gửi.`);
      if (result.errors?.length) failure(Error(result.errors.slice(0, 5).map(item => `Mục ${item.index + 1}: ${item.message}`).join('; ')));
      await refresh();
    } catch (error) { failure(error); }
    finally { if (busy === operation) busy = null; render(); if (pendingText !== null) { const text = pendingText; pendingText = null; void open(text); } }
  }
  function applyGrab(snapshot) {
    if (grabEpoch !== viewEpoch || !snapshot || (grabId && snapshot.id !== grabId) || (!grabId && !grabbing)) return;
    offlinePages = snapshot.status === 'completed' ? snapshot.offlinePages || 0 : 0;
    archivePages = snapshot.status === 'completed' ? snapshot.archivePages || 0 : 0;
    grabId = snapshot.id; grabbing = snapshot.status === 'running'; replaceEntries(snapshot.links || []);
    const state = { running: 'Đang lấy link', completed: 'Hoàn tất', cancelled: 'Đã dừng', failed: 'Lỗi' }[snapshot.status] || snapshot.status;
    el('grab-status').textContent = `${state} · ${snapshot.pages || 0} trang · ${(snapshot.links || []).length} liên kết · ${(snapshot.errors || []).length} lỗi`;
    if (snapshot.status === 'completed') el('grab-status').textContent += ' · Có thể lưu ' + offlinePages + ' trang chữ và ' + archivePages + ' trang web';
    if (snapshot.error) failure(Error(snapshot.error));
    message('Kết quả chỉ để xem trước. Chọn link và đích lưu rồi tạo lượt tải.'); render();
  }
  async function startGrab() {
    if (busy || grabbing) return; const epoch = ++viewEpoch; grabEpoch = epoch; grabbing = true; grabId = null; selected.clear(); replaceEntries([]); el('batch-error').hidden = true; el('grab-status').textContent = 'Đang lấy link';
    try {
      offlinePages = archivePages = 0; el('batch-filter').value = '';
      scannedSeed = el('grab-seed').value.trim(); el('grab-scripts').checked = false;
      const result = await invoke('startGrab', {
        seed: el('grab-seed').value.trim(), maxDepth: Number(el('grab-depth').value), maxPages: Number(el('grab-pages').value),
        include: el('grab-include').value, exclude: el('grab-exclude').value, assets: el('grab-assets').checked
      });
      if (epoch !== viewEpoch || !el('batch-dialog').open) { await invoke('cancelGrab', { id: result.id }); return; }
      grabId = result.id;
    } catch (error) { if (epoch === viewEpoch) { grabbing = false; failure(error); el('grab-status').textContent = 'Không bắt đầu được'; } }
    finally { render(); }
  }
  prepareSources();
  function showProjectUrls(urls, epoch) {
    if (!liveView(epoch) || busy || grabbing || archiving) return false;
    viewEpoch++; selected.clear(); el('batch-filter').value = ''; el('batch-error').hidden = true;
    replaceEntries(urls);
    message('Liên kết mới của dự án. Chọn tệp trước khi tải.');
    return true;
  }
  window.batchUI = { open, showProjectUrls, currentView: () => viewEpoch };
  el('batch-button').addEventListener('click', () => open()); el('batch-close').addEventListener('click', close);
  el('batch-dialog').addEventListener('cancel', event => { event.preventDefault(); void close(); });
  el('batch-text').addEventListener('input', () => { if (busy?.kind !== 'submit' && !grabbing) { viewEpoch++; if (busy?.kind === 'preview') busy = null; selected.clear(); replaceEntries([]); message('Danh sách đã đổi. Nhấn Xem trước để kiểm tra lại.'); } });
  el('batch-preview').addEventListener('click', () => preview()); el('batch-submit').addEventListener('click', submit); el('batch-filter').addEventListener('input', render);
  el('batch-select-visible').addEventListener('click', () => { const inputs = [...el('batch-results').querySelectorAll('input')]; const select = inputs.some(input => !input.checked); for (const input of inputs) { const url = input.closest('[data-batch-url]').dataset.batchUrl; select ? selected.add(url) : selected.delete(url); } render(); });
  el('batch-choose-directory').addEventListener('click', chooseDirectory);
  el('grab-start').addEventListener('click', startGrab); el('grab-cancel').addEventListener('click', cancelGrab);
  window.flow.onGrabChange?.(snapshot => {
    if (snapshot?.archiveRequests) {
      if (archiving && snapshot.id === grabId && liveView(grabEpoch)) el('grab-status').textContent = 'Đang lấy tài nguyên thứ ' + snapshot.archiveRequests + '…';
      return;
    }
    if (!snapshot?.projectId) applyGrab(snapshot);
    else if (offlinePages || archivePages) { offlinePages = archivePages = 0; controls(); el('grab-status').textContent = 'Dự án vừa quét. Hãy quét thủ công lại để lưu bản đọc.'; }
  });
  window.flow.onBatchPreview?.(payload => open(payload.text));
  window.flow.onQueueChange?.(() => { if (el('batch-dialog').open) void queues(); });
  controls();
})();
