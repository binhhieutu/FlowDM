'use strict';
(() => {
  if (!window.flow.preferences || !document.getElementById('settings-button')) return;
  const el = id => document.getElementById(id);
  const families = { http: 'HTTP / HTTPS', ftp: 'FTP / FTPS', hls: 'HLS', external: 'DASH / YouTube' };
  let state; let epoch = 0; let suggestion = null; let ftpTask = null;
  async function invoke(method, ...args) { const result = await window.flow[method](...args); if (!result.ok) throw Error(result.error); return result.data; }
  function error(value) {
    const message = el('settings-error'); message.textContent = value.message; message.hidden = false;
    if (value instanceof SyntaxError) window.desktopUI?.showSettingsTab('scan');
    else if (/Phân loại tệp/.test(value.message)) window.desktopUI?.showSettingsTab('category');
    else if (/máy chủ|Giới hạn tải|Tạm dừng tất cả|Hạn mức/.test(value.message)) window.desktopUI?.showSettingsTab('general');
    message.scrollIntoView({ block: 'nearest' });
  }
  const create = (tag, text = '', className = '') => {
    const node = document.createElement(tag); node.textContent = text; node.className = className; return node;
  };
  const button = (text, handle) => {
    const node = create('button', text, 'secondary'); node.type = 'button'; node.addEventListener('click', handle); return node;
  };
  let sequence = 0;
  function field(grid, text, key, value, options = {}) {
    const box = create('div'); const input = create('input'); const label = create('label', text);
    input.id = options.id || 'rule-' + (++sequence); label.htmlFor = input.id;
    input.setAttribute('data-' + key, ''); input.required = !options.optional; input.autocomplete = 'off';
    if (options.max) {
      input.type = 'number'; input.min = options.min ?? 1; input.max = options.max; input.step = 1;
    } else input.maxLength = options.maxLength || 254;
    input.value = value; if (options.example) input.placeholder = options.example;
    box.append(label, input); grid.append(box); return input;
  }
  function addSite(rule = { host: '', connections: 2 }) {
    const container = el('settings-site-rules');
    if (container.childElementCount >= 128) return toast('Tối đa 128 quy tắc máy chủ.');
    const row = create('div', '', 'form-grid');
    const host = field(row, 'Tên máy chủ', 'limit-host', rule.host, { example: 'files.example.org' });
    const count = field(row, 'Kết nối tối đa mỗi lượt', 'limit-connections', rule.connections, { max: 16 });
    const group = create('div', '', 'folder-input');
    const remove = button('Xóa', () => row.remove()); remove.setAttribute('data-remove-site', '');
    remove.setAttribute('aria-label', 'Xóa quy tắc máy chủ'); count.replaceWith(group); group.append(count, remove);
    container.append(row); if (!rule.host) host.focus();
  }
  function addCategory(rule = { name: '', extensions: [], host: '', directory: '' }) {
    const container = el('settings-category-rules');
    if (container.childElementCount >= 64) return toast('Tối đa 64 quy tắc phân loại.');
    const row = create('div'); const grid = create('div', '', 'form-grid');
    const name = field(grid, 'Tên nhóm', 'category-name', rule.name, { maxLength: 64, example: 'Bài giảng' });
    field(grid, 'Đuôi tệp', 'category-extensions', rule.extensions.join(', '), { maxLength: 3400, example: 'pdf, docx' });
    field(grid, 'Máy chủ (tùy chọn)', 'category-host', rule.host, { optional: true, example: 'school.example.org' });
    const folder = field(grid, 'Thư mục lưu', 'category-directory', rule.directory, { maxLength: 32768 });
    const group = create('div', '', 'folder-input');
    const choose = button('Chọn…', async () => {
      const request = epoch;
      try {
        const directory = await invoke('chooseDirectory');
        if (directory && request === epoch && folder.isConnected && el('settings-dialog').open) folder.value = directory;
      } catch (value) { if (request === epoch) error(value); }
    });
    choose.setAttribute('aria-label', 'Chọn thư mục cho nhóm'); folder.replaceWith(group); group.append(folder, choose);
    const remove = button('Xóa quy tắc', () => row.remove()); remove.setAttribute('data-remove-category', '');
    row.append(grid, remove); container.append(row); if (!rule.name) name.focus();
  }
  function installControls() {
    const general = el('settings-duplicates').closest('section');
    const counts = create('div', '', 'form-grid');
    field(counts, 'Tổng lượt tải đồng thời', 'max-concurrent', 3, { max: 16, id: 'settings-max-concurrent' });
    field(counts, 'Lượt đồng thời mỗi máy chủ', 'max-per-host', 3, { max: 16, id: 'settings-max-per-host' });
    field(counts, 'Tổng tốc độ (KiB/s, 0 là không giới hạn)', 'total-speed', 0, { min: 0, max: 1024 ** 3, id: 'settings-total-speed' });
    const sites = create('div'); sites.id = 'settings-site-rules';
    const newSite = button('Thêm quy tắc máy chủ', () => addSite()); newSite.id = 'settings-add-site';
    general.append(create('h3', 'Kết nối và tốc độ'), counts,
      create('p', 'Tốc độ chia đều theo số lượt tối đa. Từng hàng đợi và tệp vẫn có thể giới hạn thấp hơn.', 'hint'),
      create('p', 'Quy tắc áp dụng theo tên máy chủ gốc, bỏ qua cổng. Tạm dừng tất cả trước khi đổi tốc độ hoặc quy tắc.', 'hint'), sites, newSite);
    const quota = create('div', '', 'form-grid');
    field(quota, 'Tổng dung lượng (MiB)', 'quota-mib', 0, { min: 0, max: 1048576, id: 'settings-quota-mib' });
    field(quota, 'Chu kỳ (giờ)', 'quota-hours', 1, { max: 168, id: 'settings-quota-hours' });
    for (const [key, title] of Object.entries(families))
      field(quota, title + ' (MiB)', 'quota-' + key, 0, { min: 0, max: 1048576, id: 'settings-quota-' + key });
    const usage = create('p', '', 'hint'); usage.id = 'settings-quota-usage';
    general.append(create('h3', 'Hạn mức dữ liệu'), create('p', 'Nhập 0 để tắt từng giới hạn. Khi hết hạn mức chung hoặc riêng, lượt tải chờ chu kỳ mới.', 'hint'),
      quota, usage, create('p', 'Mỗi đoạn hoặc tệp không thể tải tiếp cần có kích thước xác định và vừa một chu kỳ. Khi có hạn mức, DASH và YouTube tải lần lượt từng đoạn và tính cả phụ đề.', 'hint'));
    const categories = create('div'); categories.id = 'settings-category-rules';
    const newCategory = button('Thêm quy tắc phân loại', () => addCategory()); newCategory.id = 'settings-add-category';
    el('settings-category').closest('section').append(create('h3', 'Nhóm tùy chỉnh'),
      create('p', 'Quy tắc có tên máy chủ được ưu tiên. Bỏ trống để dùng cho mọi trang. Tệp thực thi vẫn thuộc Programs.', 'hint'),
      categories, newCategory);
  }
  function readLimits() {
    return { maxConcurrent: Number(el('settings-max-concurrent').value), maxPerHost: Number(el('settings-max-per-host').value),
      speedLimit: Number(el('settings-total-speed').value) * 1024,
      sites: Array.from(el('settings-site-rules').children, row => ({
        host: row.querySelector('[data-limit-host]').value.trim(), connections: Number(row.querySelector('[data-limit-connections]').value)
      })) };
  }
  function readCategories() {
    const rules = Array.from(el('settings-category-rules').children, row => ({
      name: row.querySelector('[data-category-name]').value.trim(), host: row.querySelector('[data-category-host]').value.trim(),
      extensions: row.querySelector('[data-category-extensions]').value.trim().split(/[\s,;]+/).map(item => item.replace(/^\./, '')),
      directory: row.querySelector('[data-category-directory]').value.trim()
    }));
    return { enabled: el('settings-category').checked, root: el('settings-category-root').value.trim(), rules };
  }
  installControls();
  function setState(value) { state = value; window.downloadPreferences = value; render(); }
  function populate(value) {
    const settings = value.settings;
    el('settings-max-concurrent').value = settings.limits.maxConcurrent;
    el('settings-max-per-host').value = settings.limits.maxPerHost;
    el('settings-total-speed').value = settings.limits.speedLimit / 1024;
    el('settings-quota-mib').value = settings.quota.maxBytes / 1048576;
    el('settings-quota-hours').value = settings.quota.hours;
    const usage = [];
    if (value.quota.maxBytes) usage.push('Tổng ' + (value.quota.usedBytes / 1048576).toFixed(2) + ' MiB');
    for (const [key, title] of Object.entries(families)) {
      const limit = settings.quota.byFamily?.[key] || 0;
      el('settings-quota-' + key).value = limit / 1048576;
      if (limit) usage.push(title + ' ' + ((value.quota.byFamily?.[key] || 0) / 1048576).toFixed(2) + ' MiB');
    }
    el('settings-quota-usage').textContent = usage.length
      ? 'Đã dùng ' + usage.join(' · ') +
        (value.quota.resetAt ? ' · Đặt lại vào ' + new Date(value.quota.resetAt).toLocaleString('vi-VN') : ' · Bắt đầu từ lượt tải đầu tiên.')
      : 'Hạn mức dữ liệu đang tắt.';
    el('settings-site-rules').replaceChildren(); settings.limits.sites.forEach(addSite);
    el('settings-category-rules').replaceChildren(); settings.categories.rules.forEach(addCategory);
    el('settings-category').checked = settings.categories.enabled; el('settings-category-root').value = settings.categories.root;
    el('settings-scan').checked = settings.scanner.enabled; el('settings-scanner').value = settings.scanner.executable || '';
    el('settings-scanner-args').value = JSON.stringify(settings.scanner.args); el('settings-scan-timeout').value = settings.scanner.timeoutMs / 1000;
    el('settings-clipboard').checked = settings.clipboard.enabled; el('settings-duplicates').checked = settings.duplicateWarnings;
    el('settings-proxy-change').checked = false; el('settings-proxy-type').value = value.proxy?.type || 'none';
    el('settings-proxy-host').value = value.proxy?.host || ''; el('settings-proxy-port').value = value.proxy?.port || 8080;
    el('settings-proxy-user').value = ''; el('settings-proxy-password').value = '';
    el('settings-proxy-info').textContent = value.proxy ? `${value.proxy.type.toUpperCase()} ${value.proxy.host}:${value.proxy.port}${value.proxy.authenticated ? ' · Có xác thực, nhập lại nếu đổi cấu hình' : ''}` : 'Không có proxy trong phiên này.';
  }
  async function open() {
    const request = ++epoch; el('settings-error').hidden = true; el('settings-dialog').showModal();
    try { const value = await invoke('preferences'); if (request !== epoch || !el('settings-dialog').open) return; setState(value); populate(value); }
    catch (value) { if (request === epoch) error(value); }
  }
  async function save(event) {
    event.preventDefault(); if (el('settings-save').disabled) return;
    const request = epoch; el('settings-save').disabled = true; el('settings-error').hidden = true;
    try {
      const executable = el('settings-scanner').value.trim();
      const settings = {
        categories: readCategories(), limits: readLimits(),
        quota: { maxBytes: Number(el('settings-quota-mib').value) * 1048576, hours: Number(el('settings-quota-hours').value),
          byFamily: Object.fromEntries(Object.keys(families).map(key => [key, Number(el('settings-quota-' + key).value) * 1048576])) },
        scanner: { enabled: el('settings-scan').checked, executable: executable || null, args: JSON.parse(el('settings-scanner-args').value || '[]'), timeoutMs: Number(el('settings-scan-timeout').value) * 1000 },
        clipboard: { enabled: el('settings-clipboard').checked }, duplicateWarnings: el('settings-duplicates').checked
      };
      const input = { settings };
      if (el('settings-proxy-change').checked) {
        const type = el('settings-proxy-type').value;
        input.proxy = type === 'none' ? null : { type, host: el('settings-proxy-host').value.trim(), port: Number(el('settings-proxy-port').value) };
        if (input.proxy && (el('settings-proxy-user').value || el('settings-proxy-password').value)) { input.proxy.username = el('settings-proxy-user').value; input.proxy.password = el('settings-proxy-password').value; }
      }
      const value = await invoke('configure', input); setState(value);
      if (request === epoch) { el('settings-dialog').close(); el('settings-proxy-password').value = ''; toast('Đã lưu thiết lập. Proxy và mật khẩu chỉ giữ trong phiên.'); }
    } catch (value) { if (request === epoch) error(value); }
    finally { el('settings-save').disabled = false; }
  }
  function ftpHint() {
    const scheme = /^(ftp|ftps|ftps\+implicit):/i.exec(el('url').value.trim())?.[1].toLowerCase();
    const ftp = !!scheme || el('media-type').value === 'ftp';
    el('ftp-options').hidden = !ftp;
    if (el('ftp-security')) el('ftp-security').value = scheme || 'ftp';
    const security = scheme === 'ftps+implicit' ? 'FTPS implicit xác minh chứng chỉ ngay khi kết nối, mặc định cổng 990.'
      : scheme === 'ftps' ? 'FTPS explicit xác minh chứng chỉ, mặc định cổng 21.'
      : 'FTP truyền tài khoản và dữ liệu không mã hóa. Dùng FTPS nếu máy chủ hỗ trợ.';
    el('ftp-warning').textContent = security + (el('ftp-mode')?.value === 'active'
      ? ' Active chỉ dùng trực tiếp. Tường lửa cần cho phép máy chủ kết nối vào máy này.'
      : ' Passive hỗ trợ cả kết nối trực tiếp và proxy.');
  }
  function bindFtp(task) {
    ftpTask = task.id; el('ftp-bind-user').value = ''; el('ftp-bind-password').value = ''; el('ftp-bind-error').hidden = true; el('ftp-bind-dialog').showModal();
  }
  async function rescan(task) {
    try { await invoke('rescan', task.id); toast('Đã quét lại tệp.'); await refresh(); }
    catch (value) { toast(value.message); }
  }
  function decorateTask(buttons, task) {
    if (task.status === 'completed' && task.postScan && task.postScan.status !== 'running') {
      const button = document.createElement('button'); button.type = 'button'; button.textContent = 'Quét lại';
      button.addEventListener('click', event => { event.stopPropagation(); button.disabled = true; rescan(task).finally(() => { button.disabled = false; }); }); buttons.append(button);
    }
    if (task.mediaType === 'ftp' && ['paused', 'failed'].includes(task.status)) {
      const button = document.createElement('button'); button.type = 'button'; button.textContent = 'Cấp tài khoản FTP';
      button.addEventListener('click', event => { event.stopPropagation(); bindFtp(task); }); buttons.append(button);
    }
    if (!task.syncPin && task.requiresProxy && !state?.proxy && ['paused', 'failed', 'queued'].includes(task.status)) {
      const button = document.createElement('button'); button.type = 'button'; button.textContent = 'Cho phép trực tiếp';
      button.addEventListener('click', async event => { event.stopPropagation(); try { await invoke('allowDirect', task.id); toast('Đã cho phép đường truyền trực tiếp. Nhấn Tiếp tục để tải.'); await refresh(); } catch (value) { toast(value.message); } }); buttons.append(button);
    }
  }
  window.settingsUI = { decorateTask, bindFtp, ftpHint, rescan };
  el('settings-button').addEventListener('click', open); el('settings-form').addEventListener('submit', save);
  el('settings-close').addEventListener('click', () => { epoch++; el('settings-dialog').close(); el('settings-proxy-password').value = ''; });
  el('settings-dialog').addEventListener('cancel', () => { epoch++; el('settings-proxy-password').value = ''; });
  el('settings-category-choose').addEventListener('click', async () => { const request = epoch; try { const directory = await invoke('chooseDirectory'); if (directory && request === epoch && el('settings-dialog').open) el('settings-category-root').value = directory; } catch (value) { if (request === epoch) error(value); } });
  el('settings-scanner-choose').addEventListener('click', async () => { const request = epoch; try { const executable = await invoke('chooseScanner'); if (executable && request === epoch && el('settings-dialog').open) el('settings-scanner').value = executable; } catch (value) { if (request === epoch) error(value); } });
  for (const id of ['settings-proxy-type', 'settings-proxy-host', 'settings-proxy-port', 'settings-proxy-user', 'settings-proxy-password']) el(id).addEventListener('input', () => { el('settings-proxy-change').checked = true; });
  el('url').addEventListener('input', ftpHint); el('media-type').addEventListener('change', ftpHint);
  el('ftp-bind-close').addEventListener('click', () => { el('ftp-bind-dialog').close(); el('ftp-bind-password').value = ''; });
  el('ftp-bind-dialog').addEventListener('cancel', () => { el('ftp-bind-password').value = ''; });
  el('ftp-bind-form').addEventListener('submit', async event => {
    event.preventDefault(); el('ftp-bind-save').disabled = true; el('ftp-bind-error').hidden = true;
    try { await invoke('bindFtp', ftpTask, { user: el('ftp-bind-user').value, password: el('ftp-bind-password').value }); el('ftp-bind-dialog').close(); toast('Đã gắn tài khoản trong RAM. Nhấn Tiếp tục để tải.'); }
    catch (value) { el('ftp-bind-error').textContent = value.message; el('ftp-bind-error').hidden = false; }
    finally { el('ftp-bind-password').value = ''; el('ftp-bind-save').disabled = false; }
  });
  window.flow.onPreferences?.(setState);
  window.flow.onClipboardSuggestion?.(value => { suggestion = value; el('clipboard-message').textContent = `Liên kết trong clipboard: ${value.display}`; el('clipboard-banner').hidden = false; });
  el('clipboard-preview').addEventListener('click', () => { const value = suggestion; suggestion = null; el('clipboard-banner').hidden = true; if (value) { showAdd(); el('media-type').value = 'auto'; el('url').value = value.url; el('url').dispatchEvent(new Event('input')); } });
  el('clipboard-dismiss').addEventListener('click', () => { suggestion = null; el('clipboard-banner').hidden = true; });
  invoke('preferences').then(setState).catch(value => toast(value.message));
})();
