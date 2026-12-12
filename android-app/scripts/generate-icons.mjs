import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';

const sourcePath = path.resolve('assets/kourosh-launcher.jpg');
const iconPath = path.resolve('assets/icon.png');
if (!fs.existsSync(sourcePath)) throw new Error('Custom KOUROSH launcher artwork is missing.');
fs.mkdirSync('assets', { recursive: true });
await sharp(sourcePath).resize(1024, 1024, { fit: 'cover' }).png().toFile(iconPath);
console.log('Generated KOUROSH custom launcher icon from the approved artwork.');
