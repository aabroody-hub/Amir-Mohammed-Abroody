import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';

const svg = await fs.readFile(new URL('../assets/icon.svg', import.meta.url));
const root = path.resolve('android/app/src/main/res');
const sizes = { mdpi: 48, hdpi: 72, xhdpi: 96, xxhdpi: 144, xxxhdpi: 192 };

for (const [density, size] of Object.entries(sizes)) {
  const dir = path.join(root, 'mipmap-' + density);
  await fs.mkdir(dir, { recursive: true });
  const png = await sharp(svg).resize(size, size).png().toBuffer();
  await fs.writeFile(path.join(dir, 'ic_launcher.png'), png);
  await fs.writeFile(path.join(dir, 'ic_launcher_round.png'), png);
  await fs.writeFile(path.join(dir, 'ic_launcher_foreground.png'), png);
}

const adaptiveDir = path.join(root, 'mipmap-anydpi-v26');
await fs.mkdir(adaptiveDir, { recursive: true });
const adaptive = `<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
  <background android:drawable="@color/ic_launcher_background"/>
  <foreground android:drawable="@mipmap/ic_launcher_foreground"/>
</adaptive-icon>
`;
await fs.writeFile(path.join(adaptiveDir, 'ic_launcher.xml'), adaptive);
await fs.writeFile(path.join(adaptiveDir, 'ic_launcher_round.xml'), adaptive);

const valuesDir = path.join(root, 'values');
await fs.mkdir(valuesDir, { recursive: true });
const colors = path.join(valuesDir, 'colors.xml');
let colorXml;
try {
  colorXml = await fs.readFile(colors, 'utf8');
} catch {
  colorXml = '<?xml version="1.0" encoding="utf-8"?>\n<resources>\n</resources>\n';
}
if (/<color name="ic_launcher_background">/.test(colorXml)) {
  colorXml = colorXml.replace(/<color name="ic_launcher_background">[\s\S]*?<\/color>/, '<color name="ic_launcher_background">#0B1725</color>');
} else {
  colorXml = colorXml.replace('</resources>', '  <color name="ic_launcher_background">#0B1725</color>\n</resources>');
}
await fs.writeFile(colors, colorXml);

const strings = path.join(valuesDir, 'strings.xml');
try {
  let xml = await fs.readFile(strings, 'utf8');
  if (/<string name="app_name">/.test(xml)) {
    xml = xml.replace(/<string name="app_name">[\s\S]*?<\/string>/, '<string name="app_name">فرماندهی جهان</string>');
  }
  await fs.writeFile(strings, xml);
} catch {}

console.log('Adaptive launcher icons and Persian app label generated.');
