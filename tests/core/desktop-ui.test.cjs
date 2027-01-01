'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
test('desktop file icons classify extensions without interpreting filenames as markup', () => {
  const { fileType } = require('../../src/ui/file-types.js');
  for (const [name, kind] of [['movie.MP4', 'video'], ['audio.flac', 'audio'], ['ảnh.HEIC', 'image'], ['report.pdf', 'pdf'], ['doc.docx', 'word'], ['sheet.csv', 'sheet'], ['slides.pptx', 'slides'], ['source.tar.gz', 'archive'], ['disk.iso', 'disk'], ['installer.AppImage', 'installer'], ['config.JSON', 'code'], ['README', 'file'], ['<img onerror=x>.unknown', 'file']]) assert.equal(fileType(name).kind, kind, name);
});
test('native desktop menu emits only fixed commands and retains OS window controls', () => {
  const { menuTemplate } = require('../../src/desktop/menu.cjs');
  const calls = []; const template = menuTemplate('win32', command => calls.push(command));
  assert.deepEqual(template.map(item => item.label), ['Tệp', 'Tác vụ', 'Hàng đợi', 'Công cụ', 'Trợ giúp']);
  const add = template[0].submenu.find(item => item.id === 'add-link'); add.click();
  assert.deepEqual(calls, ['add-link']); assert.equal(add.accelerator, 'CmdOrCtrl+N');
  assert.equal(menuTemplate('darwin', () => {})[0].role, 'appMenu');
});
