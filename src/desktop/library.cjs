'use strict';
const { checkedDownloadUrl } = require('../core/policy.cjs');
function exportLinks(tasks, input) {
  if (!input || !Array.isArray(input.ids) || !input.ids.length ||
      input.ids.length > tasks.length || new Set(input.ids).size !== input.ids.length ||
      Object.keys(input).some(k => !['ids','includeQuery'].includes(k)) ||
      (input.includeQuery !== undefined && typeof input.includeQuery !== 'boolean')) throw Error('Danh sách xuất không hợp lệ.');
  const byId = new Map(tasks.map(t => [t.id,t]));
  const lines = [];
  for (const id of input.ids) {
    const task = byId.get(id);
    if (!task) throw Error('Danh sách đã thay đổi. Hãy chọn lại các tệp.');
    const url = checkedDownloadUrl(task.url);
    if (!input.includeQuery && url.search) continue;
    url.hash = ''; lines.push(url.href);
  }
  return { text: lines.length ? lines.join('\n') + '\n' : '', skipped: input.ids.length - lines.length };
}
function readLaunchLinks(argv) {
  const at = argv.indexOf('--add');
  if (at < 0) {
    const candidates = argv.filter(v => typeof v === 'string' && /^flowdm:/i.test(v));
    if (candidates.length !== 1 || candidates[0].length > 65536 || !URL.canParse(candidates[0])) return [];
    const action = new URL(candidates[0]);
    if (action.host !== 'add' || action.username || action.password || action.hash ||
        !['','/'].includes(action.pathname) || action.searchParams.size !== 1 || !action.searchParams.has('url')) return [];
    return readLaunchLinks(['--add', action.searchParams.get('url')]);
  }
  if (at < 0 || at === argv.length - 1 || argv.length - at > 1001) return [];
  try {
    const urls = argv.slice(at + 1).map(value => checkedDownloadUrl(value).href);
    if (urls.length > 1 && urls.some(url => !/^https?:/i.test(url))) return [];
    return urls;
  } catch { return []; }
}
module.exports = { exportLinks, readLaunchLinks };
