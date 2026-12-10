import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';

const iconPath = path.resolve('assets/icon.png');
fs.mkdirSync('assets', { recursive: true });
const mdiPath = path.resolve('node_modules/@mdi/svg/svg/karate.svg');
if (!fs.existsSync(mdiPath)) throw new Error('Stock Material Design karate icon is missing.');
const raw = fs.readFileSync(mdiPath, 'utf8');
const viewBox = raw.match(/viewBox="([^"]+)"/)?.[1] || '0 0 24 24';
const paths = [...raw.matchAll(/<path[^>]*d="([^"]+)"[^>]*\/?\s*>/g)].map(m => m[1]);
if (!paths.length) throw new Error('Could not read the stock karate glyph.');
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 24 24"><rect width="24" height="24" rx="4" fill="#c51f32"/><g fill="#fff"><path d="${paths.join(' ')}"/></g></svg>`;
await sharp(Buffer.from(svg)).png().toFile(iconPath);
console.log('Generated launcher source from the stock Material Design karate glyph.');
