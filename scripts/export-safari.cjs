'use strict';
const path = require('node:path');
const fs = require('node:fs/promises');
const { spawnSync } = require('node:child_process');

function xcodeArgs(output) {
  return [path.join(output,'extension'), '--project-location', path.join(output,'xcode'),
    '--app-name', 'FlowDMSafari', '--bundle-identifier', 'local.flowdm.safari',
    '--macos-only', '--swift', '--copy-resources', '--no-open', '--no-prompt'];
}
async function convert(output) {
  const command = ['safari-web-extension-packager','safari-web-extension-converter'].find(name=>
    spawnSync('/usr/bin/xcrun', ['--find',name], {stdio:'ignore',timeout:15000}).status === 0);
  if (!command) throw Error('Install Xcode with the Safari web extension packager.');
  const destination=path.join(output,'xcode');
  await fs.mkdir(destination,{mode:0o700});
  const result=spawnSync('/usr/bin/xcrun',[command,...xcodeArgs(output)],{stdio:'inherit',timeout:90000});
  if (result.status !== 0) throw Error('Xcode could not prepare the Safari project.');
  const files=await fs.readdir(destination,{recursive:true});
  if (!files.some(file=>file.endsWith('.xcodeproj/project.pbxproj')) ||
      !files.some(file=>path.basename(file)==='popup.js')) throw Error('Safari project or copied resources missing.');
}
async function exportSafari({output,xcode=false}) {
  if (xcode && process.platform !== 'darwin') throw Error('Safari conversion requires macOS with Xcode.');
  if (!output || !path.isAbsolute(output)) throw Error('Absolute output directory required.');
  // Never reuse a previous export that may contain unreviewed scripts.
  await fs.mkdir(path.dirname(output),{recursive:true,mode:0o700});
  await fs.mkdir(output,{mode:0o700});
  const folder=path.join(output,'extension');
  const source=path.join(__dirname,'..','safari-extension');
  await fs.mkdir(folder,{mode:0o700});
  const manifest=JSON.parse(await fs.readFile(path.join(source,'manifest.json'),'utf8'));
  const data={...manifest,version:require('../package.json').version,icons:{256:'icon.png'}};
  await fs.writeFile(path.join(folder,'manifest.json'),JSON.stringify(data,null,2)+'\n',{flag:'wx'});
  for(const name of ['preview.js','popup.js','popup.css','popup.html']) {
    await fs.copyFile(path.join(source,name),path.join(folder,name),fs.constants.COPYFILE_EXCL);
  }
  await fs.copyFile(path.join(__dirname,'..','assets','icon.png'),path.join(folder,'icon.png'),fs.constants.COPYFILE_EXCL);
  if (xcode) await convert(output);
  return folder;
}
if (require.main===module) {
  const args=process.argv.slice(2);
  if (args[0]!=='--output' || !args[1] || args[1].startsWith('-') || (args.length!==2 && !(args.length===3 && args[2]==='--xcode'))) {
    console.error('Usage: node scripts/export-safari.cjs --output NEW_DIRECTORY [--xcode]');
    process.exitCode=1;
  } else {
    exportSafari({output:path.resolve(args[1]),xcode:args.length===3})
      .then(folder=>console.log('Safari extension prepared in '+folder))
      .catch(error=>{ console.error(error.message);process.exitCode=1; });
  }
}
module.exports={exportSafari,xcodeArgs};
