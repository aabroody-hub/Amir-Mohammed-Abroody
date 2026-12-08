import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
const svg=await fs.readFile(new URL('../assets/icon.svg',import.meta.url));
const root=path.resolve('android/app/src/main/res');
const sizes={mdpi:48,hdpi:72,xhdpi:96,xxhdpi:144,xxxhdpi:192};
for(const [density,size] of Object.entries(sizes)){
 const dir=path.join(root,'mipmap-'+density); await fs.mkdir(dir,{recursive:true});
 const png=await sharp(svg).resize(size,size).png().toBuffer();
 await fs.writeFile(path.join(dir,'ic_launcher.png'),png);
 await fs.writeFile(path.join(dir,'ic_launcher_round.png'),png);
}
const strings=path.resolve('android/app/src/main/res/values/strings.xml');
try{let xml=await fs.readFile(strings,'utf8');xml=xml.replace(/(<string name="app_name">)[\\s\\S]*?(<\\/string>)/,'$1فرماندهی جهان$2');await fs.writeFile(strings,xml)}catch{}
console.log('Android launcher icons generated.');
