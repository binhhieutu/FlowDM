'use strict';
// Run in a dedicated checkout. No publishing, system configuration or signing account required.
const path=require('node:path');
const fs=require('node:fs');
const { spawnSync }=require('node:child_process');
const { nativeTarget }=require('./native-target.cjs');
function verifyMacHost(platform,arch,translated) {
  if (platform!=='darwin' || !['arm64','x64'].includes(arch)) throw Error('Native macOS host required');
  if (translated) throw Error('Use native arm64 Node.js on Apple silicon. Rosetta detected.');
  return arch;
}
function invoke(program,args,options={}) {
  const result=spawnSync(program,args,{stdio:'inherit',encoding:'utf8',...options});
  if (result.error || result.status!==0) throw Error('Command failed: '+path.basename(program)+' '+args[0]);
  return result.stdout?.trim();
}
function main() {
  const sysctl=key=>spawnSync('/usr/sbin/sysctl',['-n',key],{encoding:'utf8'}).stdout?.trim();
  const arch=verifyMacHost(process.platform,process.arch,process.platform==='darwin' &&
    (sysctl('sysctl.proc_translated')==='1' || (process.arch==='x64' && sysctl('hw.optional.arm64')==='1')));
  if (process.getuid()===0) throw Error('Run as the logged-in desktop user');
  const root=fs.realpathSync(path.resolve(__dirname,'..'));
  process.chdir(root);
  const target=nativeTarget(root,'darwin',arch);
  const bundle=path.dirname(path.dirname(path.dirname(target.executable)));
  const out=path.join(root,'test-results','native-darwin-'+arch);
  fs.mkdirSync(out,{recursive:true});
  const chip=sysctl('machdep.cpu.brand_string') || 'unknown';
  const host={arch,chip,macOS:invoke('sw_vers',['-productVersion'],{stdio:'pipe'}),
    git:invoke('git',['rev-parse','HEAD'],{stdio:'pipe'}),node:process.version};
  console.log(host);
  for (const name of ['ffmpeg','ffprobe','yt-dlp','aria2c']) {
    invoke('/usr/bin/which',[name]);
  }
  invoke(process.execPath,[require.resolve('electron-builder/cli.js'),'--mac','--dir','--'+arch,'--publish=never']);
  invoke('/usr/bin/codesign',['--verify','--deep','--strict','--verbose=2',bundle]);
  const scheme=invoke('/usr/libexec/PlistBuddy',['-c','Print :CFBundleURLTypes:0:CFBundleURLSchemes:0',
    path.join(bundle,'Contents','Info.plist')],{stdio:'pipe'});
  if (scheme!=='flowdm') throw Error('Missing FlowDM URL scheme');
  const gate=spawnSync('/usr/sbin/spctl',['--assess','--type','execute','--verbose',bundle],{encoding:'utf8'});
  if (gate.error || gate.status===null) throw Error('Gatekeeper assessment unavailable');
  const evidence={...host,signature:'ad-hoc',scheme,gatekeeper:gate.status===0?'accepted':'not accepted',assessmentExit:gate.status};
  fs.writeFileSync(path.join(out,'host.json'),JSON.stringify(evidence,null,2)+'\n');
  console.log(evidence);
  invoke(process.execPath,['scripts/test-native.cjs','--platform','darwin'],{env:{...process.env,FLOWDM_EXECUTABLE:target.executable}});
  console.log('Native report:',out);
}
if (require.main===module) {
  try {main();} catch(error) {console.error(error.message);process.exitCode=1;}
}
module.exports={verifyMacHost};
