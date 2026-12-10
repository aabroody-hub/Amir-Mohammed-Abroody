import fs from 'node:fs';

const b64 = process.env.ANDROID_KEYSTORE_BASE64;
if (!b64) {
  console.log('No release keystore secrets configured; building a valid Android debug APK.');
  process.exit(0);
}
for (const name of ['ANDROID_KEYSTORE_PASSWORD','ANDROID_KEY_ALIAS','ANDROID_KEY_PASSWORD']) {
  if (!process.env[name]) throw new Error('Missing required GitHub Actions secret: ' + name);
}
const keystorePath = 'android/app/kourosh-release.jks';
fs.writeFileSync(keystorePath, Buffer.from(b64, 'base64'));
const gradlePath = 'android/app/build.gradle';
let gradle = fs.readFileSync(gradlePath, 'utf8');
if (!gradle.includes('signingConfigs')) {
  const signing = [
    'signingConfigs {',
    '  release {',
    "    storeFile file('kourosh-release.jks')",
    "    storePassword System.getenv('ANDROID_KEYSTORE_PASSWORD')",
    "    keyAlias System.getenv('ANDROID_KEY_ALIAS')",
    "    keyPassword System.getenv('ANDROID_KEY_PASSWORD')",
    '  }',
    '}'
  ].join('\n');
  gradle = gradle.replace(/buildTypes\s*\{/, signing + '\n    buildTypes {');
}
gradle = gradle.replace(/release\s*\{/, "release {\n            signingConfig signingConfigs.release");
fs.writeFileSync(gradlePath, gradle);
console.log('Persistent release signing configured.');
