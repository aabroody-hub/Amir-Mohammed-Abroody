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
  ].join(String.fromCharCode(10));
  if (!gradle.includes('buildTypes {')) throw new Error('Could not locate buildTypes block.');
  gradle = gradle.replace('buildTypes {', signing + String.fromCharCode(10) + '    buildTypes {');
}
if (!gradle.includes('release {')) throw new Error('Could not locate release build type.');
gradle = gradle.replace('release {', 'release {' + String.fromCharCode(10) + '            signingConfig signingConfigs.release');
fs.writeFileSync(gradlePath, gradle);
console.log('Persistent KOUROSH release signing configured.');
