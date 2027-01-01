'use strict';
(() => {
  const address = document.querySelector('#address');
  const current = document.querySelector('#current');
  const open = document.querySelector('#open');
  const status = document.querySelector('#status');
  let revision = 0;
  function reset() {
    open.hidden = true; open.removeAttribute('href');
  }
  function show(value, fromTab) {
    reset();
    try {
      const result = previewAddress(value);
      if (fromTab) address.value = result.url;
      status.textContent = result.url;
      open.href = result.uri; open.hidden = false;
    } catch (error) { status.textContent = error.message; }
  }
  address.addEventListener('input', () => { revision++; show(address.value, false); });
  current.addEventListener('click', async event => {
    if (!event.isTrusted) return;
    const request = ++revision;
    reset(); address.value = ''; status.textContent = 'Đang đọc địa chỉ…';
    try {
      const [tab] = await browser.tabs.query({ active:true, currentWindow:true });
      if (request === revision) show(tab?.url, true);
    } catch {
      if (request === revision) status.textContent = 'Không đọc được trang. Hãy dán liên kết.';
    }
  });
  open.addEventListener('click', event => {
    if (!event.isTrusted || !open.hasAttribute('href')) event.preventDefault();
  });
})();
