import fs from 'node:fs';

const raw = process.env.KOUROSH_SIGNING_BUNDLE;
if (!raw) throw new Error('KOUROSH_SIGNING_BUNDLE secret is required; refusing an update-incompatible debug build.');
const bundle = JSON.parse(raw);
for (const name of ['keystoreBase64', 'storePassword', 'keyAlias', 'keyPassword']) {
  if (!bundle[name]) throw new Error('Signing bundle missing: ' + name);
}
fs.writeFileSync('android/app/kourosh-release.jks', Buffer.from(bundle.keystoreBase64, 'base64'));
const gradlePath = 'android/app/build.gradle';
let gradle = fs.readFileSync(gradlePath, 'utf8');
if (!gradle.includes('signingConfigs')) {
  const signing = [
    'signingConfigs {',
    '  release {',
    "    storeFile file('kourosh-release.jks')",
    "    storePassword '" + bundle.storePassword + "'",
    "    keyAlias '" + bundle.keyAlias + "'",
    "    keyPassword '" + bundle.keyPassword + "'",
    '  }',
    '}'
  ].join('\\n');
  gradle = gradle.replace(/buildTypes\\s*\\{/, signing + '\\n    buildTypes {');
}
const releaseBlock = /(buildTypes\\s*\\{\\s*release\\s*\\{)/;
if (!releaseBlock.test(gradle)) throw new Error('Could not locate Android release build type.');
gradle = gradle.replace(releaseBlock, '$1\\n            signingConfig signingConfigs.release');
fs.writeFileSync(gradlePath, gradle);
console.log('Persistent KOUROSH release signing configured.');
