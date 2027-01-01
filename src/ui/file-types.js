'use strict';
(() => {
  const definitions = [
    ['video', '#8054b5', 'mp4 mkv webm mov avi m4v ts m2ts', 'M4 3h16v18H4z M4 8h16 M4 16h16 M8 3v18 M16 3v18'],
    ['audio', '#a24986', 'mp3 m4a flac wav ogg opus aac wma', 'M9 18V5l12-2v13 M9 8l12-2 M9 18a3 3 0 1 1-3-3 3 3 0 0 1 3 3 M21 16a3 3 0 1 1-3-3 3 3 0 0 1 3 3'],
    ['image', '#397c59', 'png jpg jpeg gif webp svg bmp ico heic avif tif tiff', 'M3 3h18v18H3z M3 17l6-6 4 4 3-3 5 5 M8 7h.01'],
    ['pdf', '#bd3b3b', 'pdf', 'M5 2h9l5 5v15H5z M14 2v6h5 M8 16l3-6 2 7 3-3 M8 19h8'],
    ['word', '#2b66b7', 'doc docx odt rtf', 'M5 2h9l5 5v15H5z M14 2v6h5 M7 12l2 6 3-5 3 5 2-6'],
    ['sheet', '#287b4c', 'xls xlsx xlsm ods csv tsv', 'M3 3h18v18H3z M3 9h18 M3 15h18 M9 3v18 M15 3v18'],
    ['slides', '#b65e2a', 'ppt pptx odp', 'M3 3h18v13H3z M12 16v6 M7 22l5-4 5 4 M7 12V7h4a2 2 0 0 1 0 4H7'],
    ['archive', '#a36c13', 'zip rar 7z tar gz bz2 xz zst tgz', 'M3 4h18v5H3z M5 9v12h14V9 M10 12h4 M12 4v5'],
    ['disk', '#526d94', 'iso img vhd vhdx dmgimage', 'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0 M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0 M7 5l2 3 M17 19l-2-3'],
    ['installer', '#477298', 'exe msi msix appimage deb rpm dmg pkg apk', 'M3 7l9-5 9 5v10l-9 5-9-5z M3 7l9 5 9-5 M12 12v10 M7 4l10 5'],
    ['code', '#697b30', 'json js cjs mjs ts tsx jsx py html css xml yaml yml toml rs c cpp h sh md', 'M8 3H6v6l-3 3 3 3v6h2 M16 3h2v6l3 3-3 3v6h-2'],
    ['file', '#657181', '', 'M5 2h9l5 5v15H5z M14 2v6h5']
  ];
  function fileType(filename) {
    const ext = String(filename).split('.').pop().toLowerCase();
    const [kind, color, , path] = definitions.find(item => item[2].split(' ').includes(ext)) || definitions.at(-1);
    return { kind, color, path };
  }
  if (typeof module === 'object' && module.exports) module.exports = { fileType };
  else window.flowFileTypes = { fileType };
})();
