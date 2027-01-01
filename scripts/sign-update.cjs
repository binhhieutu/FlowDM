'use strict';

const path = require('node:path');
const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const { manualUpdateInfo, validateUpdateManifest, releaseFilename } = require('../src/tools/update-manifest.cjs');

async function signUpdate(args) {
  const [platform, arch, version, input, keyPath] = args;
  if (args.length !== 5 || !['win32', 'linux'].includes(platform) || !['x64', 'arm64'].includes(arch)) {
    throw Error('Usage: node scripts/sign-update.cjs <win32|linux> <x64|arm64> <version> <artifact> <external-ed25519-private-key.pem>');
  }
  manualUpdateInfo(version);
  const filename = releaseFilename({platform,arch,version});
  if (path.basename(input) !== filename) throw Error('Unexpected release package name');
  const project = await fs.realpath(path.join(__dirname, '..'));
  const keyFile = await fs.realpath(keyPath);
  const relative = path.relative(project, keyFile);
  if (!path.isAbsolute(relative) && !relative.startsWith('..' + path.sep)) throw Error('Store the signing key outside the repository');
  const keyStats = await fs.stat(keyFile);
  if (!keyStats.isFile() || keyStats.size > 8192 || (process.platform !== 'win32' && (keyStats.mode & 0o077))) {
    throw Error('Expected a private PEM file, readable only by the owner');
  }
  const key = crypto.createPrivateKey(await fs.readFile(keyFile));
  if (key.asymmetricKeyType !== 'ed25519') throw Error('Expected an Ed25519 signing key');
  const info = await fs.lstat(input);
  if (!info.isFile() || !info.size || info.size > 1024 ** 3) throw Error('Invalid package size');
  const hash = crypto.createHash('sha256');
  let bytes = 0;
  for await (const chunk of require('node:fs').createReadStream(input)) {
    bytes += chunk.length;
    if (bytes > info.size) throw Error('Package changed while signing');
    hash.update(chunk);
  }
  if (bytes !== info.size) throw Error('Package changed while signing');
  const url = 'https://github.com/binhhieutu/FlowDM/releases/download/v' + version + '/' + encodeURIComponent(filename);
  const record = { schema: 1, version, platform, arch, url, bytes, sha256: hash.digest('hex') };
  const signature = crypto.sign(null, Buffer.from(JSON.stringify(record)), key).toString('base64');
  const manifest = validateUpdateManifest({ ...record, signature }, {
    currentVersion: '0.0.0', platform, arch, publicKey: crypto.createPublicKey(key)
  });
  const output = path.join(path.dirname(input), 'update-' + platform + '-' + arch + '.json');
  await fs.writeFile(output, JSON.stringify(manifest, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
  return output;
}

if (require.main === module) signUpdate(process.argv.slice(2)).then(console.log).catch(error => {
  const message = error.message.startsWith('Usage:') ? error.message : 'Signing failed. Check the external key, artifact name, size and destination.';
  console.error(message);
  process.exitCode = 1;
});
module.exports = { signUpdate };
