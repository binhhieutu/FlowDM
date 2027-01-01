'use strict';
(() => {
  const byId = id => document.getElementById(id);
  const paths = {
    plus: 'M12 4v16 M4 12h16', play: 'M7 3l14 9-14 9z', pause: 'M7 4v16 M17 4v16', stop: 'M5 5h14v14H5z',
    folder: 'M3 7V4h6l3 3h9v14H3z', list: 'M8 5h13 M8 12h13 M8 19h13 M3 5h.01 M3 12h.01 M3 19h.01',
    globe: 'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0 M2 12h20 M12 2c-6 5-6 15 0 20 M12 2c6 5 6 15 0 20',
    settings: 'M4 5h16 M4 12h16 M4 19h16 M8 2v6 M16 9v6 M10 16v6',
    download: 'M12 3v12 M7 10l5 5 5-5 M4 17v4h16v-4', check: 'M4 12l5 5 11-11', alert: 'M12 3L2 21h20z M12 9v5 M12 17h.01',
    remove: 'M6 6l12 12 M6 18L18 6', update: 'M4 10a8 8 0 1 1 1 8 M4 4v6h6'
  };
  function svg(path, color = 'currentColor') {
    const node = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    for (const [key, value] of Object.entries({ viewBox: '0 0 24 24', width: '18', height: '18', fill: 'none', stroke: color, 'stroke-width': '1.6', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true', focusable: 'false' })) node.setAttribute(key, value);
    const shape = document.createElementNS(node.namespaceURI, 'path'); shape.setAttribute('d', path); node.append(shape); return node;
  }
  function fileIcon(name) { const type = window.flowFileTypes.fileType(name); return svg(type.path, type.color); }
  function iconButton(button, name, iconOnly = true) {
    if (!button || button.querySelector('svg')) return;
    const label = button.getAttribute('aria-label') || button.textContent.trim();
    button.setAttribute('aria-label', label); button.title = label;
    if (iconOnly) button.replaceChildren(svg(paths[name] || paths.list)); else button.prepend(svg(paths[name] || paths.list));
  }
  function tabs(buttons, panels, choose) {
    function activate(index, focus = false) {
      buttons.forEach((button, at) => { button.setAttribute('aria-selected', String(at === index)); button.tabIndex = at === index ? 0 : -1; panels[at].hidden = at !== index; });
      choose?.(index); if (focus) buttons[index].focus();
    }
    buttons.forEach((button, index) => {
      button.addEventListener('click', () => activate(index));
      button.addEventListener('keydown', event => {
        const next = { ArrowRight: (index + 1) % buttons.length, ArrowDown: (index + 1) % buttons.length, ArrowLeft: (index + buttons.length - 1) % buttons.length, ArrowUp: (index + buttons.length - 1) % buttons.length, Home: 0, End: buttons.length - 1 }[event.key];
        if (next !== undefined) { event.preventDefault(); activate(next, true); }
      });
    });
    activate(0); return activate;
  }
  function prepareDialogs() {
    for (const dialog of document.querySelectorAll('dialog')) {
      const surface = dialog.querySelector(':scope > form') || dialog;
      const heading = surface.querySelector(':scope > .dialog-heading'); let footer = surface.querySelector(':scope > .dialog-footer');
      if (!footer) { footer = document.createElement('div'); footer.className = 'dialog-footer'; surface.append(footer); if (dialog.id === 'update-dialog') footer.append(byId('update-github')); }
      if (heading?.querySelector('.icon-button') && ![...footer.querySelectorAll('button')].some(button => /^(Hủy|Đóng)$/.test(button.textContent.trim()))) {
        const cancel = document.createElement('button'); cancel.type = 'button'; cancel.className = 'secondary'; cancel.textContent = surface.tagName === 'FORM' ? 'Hủy' : 'Đóng';
        cancel.addEventListener('click', () => heading.querySelector('.icon-button').click()); footer.insertBefore(cancel, footer.lastElementChild);
      }
      const body = document.createElement('div'); body.className = 'dialog-body';
      for (const node of [...surface.childNodes]) if (node !== heading && node !== footer) body.append(node);
      surface.insertBefore(body, footer);
      if (!dialog.hasAttribute('aria-label')) dialog.setAttribute('aria-label', heading?.querySelector('h2')?.textContent || 'FlowDM');
    }
  }
  function settingsTabs() {
    const body = byId('settings-dialog').querySelector('.dialog-body');
    const sections = [...body.querySelectorAll('.settings-section')];
    const sectionByKey = { category: sections[0], scan: sections[1], proxy: sections[2], general: sections[3] };
    const shell = document.createElement('div'); shell.className = 'settings-layout';
    const nav = document.createElement('div'); nav.className = 'settings-nav'; nav.setAttribute('role', 'tablist'); nav.setAttribute('aria-label', 'Thiết lập'); nav.setAttribute('aria-orientation', 'vertical');
    const content = document.createElement('div'); content.className = 'settings-content'; const buttons = []; const panels = [];
    for (const [key, label] of [['general', 'Chung'], ['category', 'Phân loại tệp'], ['scan', 'Quét sau tải'], ['proxy', 'Proxy phiên']]) {
      const button = document.createElement('button'); button.type = 'button'; button.textContent = label; button.dataset.settingsTab = key; button.id = `settings-${key}-tab`; button.setAttribute('role', 'tab'); button.setAttribute('aria-controls', `settings-${key}-panel`);
      const panel = sectionByKey[key]; panel.id = `settings-${key}-panel`; panel.setAttribute('role', 'tabpanel'); panel.setAttribute('aria-labelledby', button.id);
      nav.append(button); content.append(panel); buttons.push(button); panels.push(panel);
    }
    shell.append(nav, content); body.prepend(shell);
    const activate = tabs(buttons, panels);
    const showSettingsTab = key => { const index = buttons.findIndex(button => button.dataset.settingsTab === key); if (index >= 0) activate(index); };
    byId('settings-form').addEventListener('invalid', event => { const panel = event.target.closest('[role="tabpanel"]'); const at = panels.indexOf(panel); if (at >= 0) activate(at); }, true);
    return showSettingsTab;
  }
  function groupFields() {
    const form = byId('add-form'); const type = byId('media-type'); const queue = byId('add-queue');
    const grid = document.createElement('div'); grid.className = 'form-grid';
    const before = form.querySelector('.dialog-body').querySelector('label[for="media-type"]'); before.before(grid);
    for (const input of [type, queue]) { const label = form.querySelector(`label[for="${input.id}"]`); const field = document.createElement('div'); field.append(label, input); grid.append(field); }
    const video = byId('media-video-field'); const audio = byId('media-audio-format');
    const quality = document.createElement('div'); quality.className = 'form-grid'; quality.id = 'media-quality-grid'; video.before(quality);
    const audioField = document.createElement('div'); audioField.append(document.querySelector('label[for="media-audio-format"]'), audio); quality.append(video, audioField);
    const host = byId('settings-proxy-host').parentElement; const proxyGrid = byId('settings-proxy-type').closest('.form-grid'); proxyGrid.classList.add('proxy-type-grid'); proxyGrid.after(host);
  }
  function batchTabs() {
    const body = byId('batch-dialog').querySelector('.dialog-body'); const grab = body.querySelector('.grab-section');
    const entry = document.createElement('div'); entry.id = 'batch-import-panel'; entry.setAttribute('role', 'tabpanel');
    for (const node of [body.querySelector('label[for="batch-text"]'), byId('batch-text'), byId('batch-preview').closest('.batch-toolbar')]) entry.append(node);
    const nav = document.createElement('div'); nav.className = 'batch-tabs'; nav.setAttribute('role', 'tablist'); nav.setAttribute('aria-label', 'Nguồn nhập liên kết');
    const buttons = [];
    for (const [mode, label] of [['import', 'Nhập link'], ['grab', 'Site Grabber']]) {
      const button = document.createElement('button'); button.type = 'button'; button.dataset.batchMode = mode; button.id = `batch-${mode}-tab`; button.textContent = label; button.setAttribute('role', 'tab'); button.setAttribute('aria-controls', mode === 'import' ? entry.id : 'batch-grab-panel'); buttons.push(button); nav.append(button);
    }
    grab.id = 'batch-grab-panel'; grab.setAttribute('role', 'tabpanel'); grab.setAttribute('aria-labelledby', buttons[1].id); entry.setAttribute('aria-labelledby', buttons[0].id);
    body.prepend(nav, entry); const activate = tabs(buttons, [entry, grab], index => { grab.open = index === 1; });
    return mode => activate(mode === 'grab' ? 1 : 0);
  }
  function updateSelection(task, selection = task ? [task] : []) {
    byId('selected-resume').disabled = !selection.some(t=>['paused', 'failed'].includes(t.status));
    byId('selected-pause').disabled = !selection.some(t=>['downloading', 'queued'].includes(t.status));
    byId('selected-cancel').disabled = !selection.some(t=>['downloading', 'queued', 'paused'].includes(t.status));
  }
  function selectedAction(op) {
    if (document.querySelector('dialog[open]')) return;
    const button = byId(`selected-${op}`); if (!button || button.disabled) return;
    window.libraryUI.run(op);
  }
  function positionMenus() {
    for (const menu of document.querySelectorAll('.task-menu[open]')) {
      const rect = menu.querySelector('summary').getBoundingClientRect(); const popup = menu.querySelector('.task-extra');
      popup.style.left = `${Math.max(8, Math.min(innerWidth - 270, rect.left - 258))}px`;
      popup.style.top = `${Math.max(40, Math.min(innerHeight - 280, rect.bottom + 2))}px`;
    }
  }
  function renderQueues(queues) {
    const tree = byId('queue-tree'); const focus = document.activeElement?.closest('#queue-tree button')?.dataset.queue;
    tree.replaceChildren(...queues.map(queue => {
      const button = document.createElement('button'); button.type = 'button'; button.dataset.queue = queue.id;
      button.classList.toggle('selected', byId('queue-filter').value === queue.id); button.setAttribute('aria-current', String(byId('queue-filter').value === queue.id));
      const label = document.createElement('span'); label.textContent = queue.name; const count = document.createElement('b'); count.textContent = String(queue.taskIds.length);
      button.append(svg(paths.list), label, count); button.addEventListener('click', () => { byId('queue-filter').value = queue.id; byId('queue-filter').dispatchEvent(new Event('change')); }); return button;
    }));
    if (focus) [...tree.children].find(button => button.dataset.queue === focus)?.focus({ preventScroll: true });
  }
  const clickCommands = { 'add-link': 'add-button', batch: 'batch-button', grabber: 'grabber-button', browser: 'browser-button', folder: 'open-folder', settings: 'settings-button', update: 'update-button', 'queue-create': 'queue-create', 'queue-edit': 'queue-edit', 'queue-toggle': 'queue-toggle', 'pause-all': 'pause-all', 'resume-all': 'resume-all' };
  function command(name) {
    if (document.querySelector('dialog[open]')) return;
    if (['resume', 'pause', 'cancel'].includes(name)) selectedAction(name);
    else if (name === 'search') byId('search').focus();
    else if (name === 'view') byId('view-button').click();
    else if (clickCommands[name]) byId(clickCommands[name]).click();
    else window.libraryUI.command(name);
  }
  prepareDialogs(); const showSettingsTab = settingsTabs(); groupFields(); const setBatchMode = batchTabs();
  iconButton(byId('view-button'), 'list', false);
  window.desktopUI = { fileIcon, iconButton, updateSelection, positionMenus, renderQueues, showSettingsTab, setBatchMode };
  for (const [id, icon] of Object.entries({ 'add-button': 'plus', 'selected-resume': 'play', 'selected-pause': 'pause', 'selected-cancel': 'stop', 'open-folder': 'folder', 'batch-button': 'list', 'grabber-button': 'globe', 'browser-button': 'globe', 'settings-button': 'settings', 'update-button': 'update', 'browser-export': 'folder', 'browser-connect': 'globe', 'browser-disconnect': 'stop' })) iconButton(byId(id), icon, false);
  for (const [filter, icon] of Object.entries({ all: 'list', active: 'download', paused: 'pause', completed: 'check', failed: 'alert' })) document.querySelector(`[data-filter="${filter}"]`).prepend(svg(paths[icon]));
  for (const op of ['resume', 'pause', 'cancel']) byId(`selected-${op}`).addEventListener('click', () => selectedAction(op));
  const inspectorButtons = [...document.querySelectorAll('[data-inspector-tab]')]; tabs(inspectorButtons, inspectorButtons.map(button => byId(button.getAttribute('aria-controls'))));
  byId('batch-button').addEventListener('click', () => setBatchMode('import'));
  byId('grabber-button').addEventListener('click', () => { byId('batch-button').click(); setBatchMode('grab'); byId('grab-seed').focus(); });
  window.flow.onCommand?.(command);
  document.addEventListener('keydown', event => { if (event.key === 'Escape') for (const menu of document.querySelectorAll('.task-menu[open]')) { menu.open = false; menu.querySelector('summary').focus(); } });
  document.addEventListener('click', event => { if (!event.target.closest('.task-menu')) for (const menu of document.querySelectorAll('.task-menu[open]')) menu.open = false; });
  window.addEventListener('resize', positionMenus);
  window.flow.listQueues().then(result => { if (result.ok) renderQueues(result.data); }).catch(error => toast(error.message));
  render();
})();
