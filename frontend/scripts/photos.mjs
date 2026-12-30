/**
 * Makes the website's photos small and fast.
 *
 *   npm run photos -- <folder with the original photos>
 *
 * Every photo becomes a few AVIF files, one WebP file for older browsers and a tiny blurred preview. They go to
 * public/photos, and src/lib/photos.json tells the website about them. The name of the original file is the name of the
 * photo: "deluxe-king.jpg" is used as "/photos/deluxe-king", also as a room picture in the database. Photos in a folder
 * named "dishes" are only made as large as the menu shows them. Running it again replaces a photo that has changed.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'public/photos');
const listFile = path.join(root, 'src/lib/photos.json');
const from = process.argv[2];
if (!from) {
  console.error('Name the folder with the original photos: npm run photos -- <folder>');
  process.exit(1);
}

mkdirSync(out, { recursive: true });
const list = existsSync(listFile) ? JSON.parse(readFileSync(listFile, 'utf8')) : {};
const originals = readdirSync(from, { recursive: true }).filter((file) => /\.(jpe?g|png|webp|avif|tiff?)$/i.test(file));

for (const file of originals.sort()) {
  const input = readFileSync(path.join(from, file));
  const name = path.parse(file).name.replace(/^photo-/, '').toLowerCase().replace(/[^a-z0-9-]+/g, '-');
  const version = createHash('sha256').update(input).digest('hex').slice(0, 6);
  const upright = await sharp(input).rotate().toBuffer({ resolveWithObject: true });
  const { width, height } = upright.info;
  const dish = file.split(/[\\/]/).includes('dishes');
  const widths = (dish ? [480, 800] : [480, 800, 1200, 1600]).filter((size, i) => !i || size <= width);

  readdirSync(out).filter((old) => old.startsWith(`${name}.`)).forEach((old) => rmSync(path.join(out, old)));
  const at = (size) => sharp(upright.data).resize({ width: size, withoutEnlargement: true });
  let bytes = 0;
  for (const size of widths) {
    const { size: written } = await at(size).avif({ quality: 48, effort: 6 }).toFile(path.join(out, `${name}.${version}-${size}.avif`));
    bytes += written;
  }
  await at(dish ? 800 : 1000).webp({ quality: 72 }).toFile(path.join(out, `${name}.${version}.webp`));
  const preview = await at(20).blur(0.6).webp({ quality: 40 }).toBuffer();
  list[name] = { version, widths, ratio: Number((width / height).toFixed(3)), preview: preview.toString('base64') };
  console.log(`${name}: ${widths.join(', ')} px, ${Math.round(bytes / 1024)} KB together`);
}

writeFileSync(listFile, `${JSON.stringify(Object.fromEntries(Object.entries(list).sort()), null, 1)}\n`);
console.log(`${originals.length} photos done, ${Object.keys(list).length} in the list`);
