/**
 * Makes small files for the website from what the Blender scripts made.
 *
 *   npm run models -- <folder with the results of hotel.py and room.py> [<folder with the free models and materials>]
 *
 * Shapes become one compressed file for each scene, pictures become AVIF files in a full and a half size (phones get the
 * half size). They go to public/models with a version in their name, and src/three/models.json tells the website about them.
 * Pictures are stored upside down, the way a graphics card reads them.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import sharp from 'sharp';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '../..');
const out = path.join(root, 'public/models');
const [from, assets] = process.argv.slice(2);
if (!from) {
  console.error('Name the folder with the results: npm run models -- <folder>');
  process.exit(1);
}
mkdirSync(out, { recursive: true });
const listFile = path.join(root, 'src/three/models.json');
const list = existsSync(listFile) ? JSON.parse(readFileSync(listFile, 'utf8')) : { shapes: {}, pictures: {} };
const read = (name) => JSON.parse(readFileSync(path.join(from, name), 'utf8'));
const has = (name) => existsSync(path.join(from, name));
let total = 0;

const write = (name, ending, data) => {
  const version = createHash('sha256').update(data).digest('hex').slice(0, 6);
  const file = `${name}.${version}${ending}`;
  for (const old of readdirSync(out)) if (old.startsWith(`${name}.`) && old.endsWith(ending)) rmSync(path.join(out, old));
  writeFileSync(path.join(out, file), data);
  total += data.length;
  console.log(`${file}: ${Math.round(data.length / 1024)} KB`);
  return file;
};

// ---- Shapes -------------------------------------------------------------------------------------
/** All parts of one object of a GLB file as plain lists, with the number of the material for every corner */
const objects = (file) => {
  const glb = readFileSync(file);
  const length = glb.readUInt32LE(12);
  const json = JSON.parse(glb.toString('utf8', 20, 20 + length));
  const data = glb.subarray(28 + length);
  const values = (index) => {
    const { bufferView, byteOffset = 0, componentType, count, type } = json.accessors[index];
    const view = json.bufferViews[bufferView];
    const Kind = { 5121: Uint8Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array }[componentType];
    const start = data.byteOffset + (view.byteOffset || 0) + byteOffset;
    const size = count * { SCALAR: 1, VEC2: 2, VEC3: 3 }[type];
    return new Kind(data.buffer.slice(start, start + size * Kind.BYTES_PER_ELEMENT));
  };
  return json.nodes.filter((node) => node.mesh !== undefined).map((node) => {
    const [x, y, z] = node.translation || [0, 0, 0];
    const parts = { name: node.name, position: [], normal: [], uv: [], light: [], material: [], index: [] };
    for (const { attributes, indices, material } of json.meshes[node.mesh].primitives) {
      const first = parts.position.length / 3;
      const position = values(attributes.POSITION);
      for (let i = 0; i < position.length; i += 3) parts.position.push(position[i] + x, position[i + 1] + y, position[i + 2] + z);
      for (const value of values(attributes.NORMAL)) parts.normal.push(value);
      for (const value of values(attributes.TEXCOORD_0)) parts.uv.push(value);
      const light = attributes.TEXCOORD_1 === undefined ? new Float32Array((position.length / 3) * 2) : values(attributes.TEXCOORD_1);
      for (let i = 0; i < position.length / 3; i++) {
        // GLB counts from the top of a picture, Blender and the stored pictures from the bottom
        parts.light.push(light[i * 2], 1 - light[i * 2 + 1]);
        parts.material.push(material);
      }
      for (const value of values(indices)) parts.index.push(first + value);
    }
    return { ...parts, materials: json.materials.map((m) => m.name) };
  });
};

const shapes = (name) => {
  const chunks = [];
  let at = 0;
  const put = (array) => {
    const bytes = Buffer.from(array.buffer, array.byteOffset, array.byteLength);
    const start = at;
    const padded = Buffer.concat([bytes, Buffer.alloc((4 - (bytes.length % 4)) % 4)]);
    chunks.push(padded);
    at += padded.length;
    return start;
  };
  /** Every number as the step from the one before, and equal bytes side by side: neighbours are alike, so it packs well */
  const steps = (numbers, axes, bytes) => {
    const count = numbers.length / axes;
    const plain = new Uint8Array(numbers.length * bytes);
    for (let axis = 0; axis < axes; axis++) {
      let before = 0;
      for (let i = 0; i < count; i++) {
        const value = numbers[i * axes + axis];
        const step = value - before;
        const folded = (step << 1) ^ (step >> 31); // small steps up and down both become small numbers
        for (let b = 0; b < bytes; b++) plain[(b * axes + axis) * count + i] = (folded >>> (8 * b)) & 255;
        before = value;
      }
    }
    return plain;
  };
  /** Numbers in 16 bits, between the smallest and the largest value of each axis */
  const squeeze = (list, axes) => {
    const low = Array(axes).fill(Infinity);
    const high = Array(axes).fill(-Infinity);
    list.forEach((v, i) => {
      low[i % axes] = Math.min(low[i % axes], v);
      high[i % axes] = Math.max(high[i % axes], v);
    });
    const step = low.map((v, i) => (high[i] - v) / 65535 || 1);
    return { at: put(steps(Array.from(list, (v, i) => Math.round((v - low[i % axes]) / step[i % axes])), axes, 3)), low, step };
  };
  const found = objects(path.join(from, `${name}.glb`)).map((o) => ({
    name: o.name,
    corners: o.material.length,
    count: o.index.length,
    position: squeeze(o.position, 3),
    // A room has one picture with all its colours: it needs no places for repeating materials, and no directions
    uv: name.startsWith('room') ? undefined : squeeze(o.uv, 2),
    light: squeeze(o.light, 2),
    normal: name.startsWith('room') ? undefined : put(Int8Array.from(o.normal, (v) => Math.round(v * 127))),
    material: put(Uint8Array.from(o.material)),
    index: put(steps(o.index, 1, 3)),
    materials: o.materials
  }));
  const materials = found[0].materials;
  found.forEach((o) => delete o.materials);
  const header = Buffer.from(JSON.stringify({ materials, objects: found }));
  const size = Buffer.alloc(4);
  size.writeUInt32LE(header.length);
  const head = Buffer.concat([size, header, Buffer.alloc((4 - (header.length % 4)) % 4)]);
  list.shapes[name] = write(name, '.shapes', gzipSync(Buffer.concat([head, ...chunks]), { level: 9 }));
};

// ---- Pictures -----------------------------------------------------------------------------------
// Making an AVIF takes long, so a picture that did not change since the last time is kept
const madeFile = path.join(from, 'packed.json');
const made = existsSync(madeFile) ? JSON.parse(readFileSync(madeFile, 'utf8')) : {};
const picture = async (name, source, quality, sizes = [1, 2]) => {
  const bytes = typeof source === 'string' ? readFileSync(source) : source;
  const print = `${createHash('sha256').update(bytes).digest('hex').slice(0, 16)} ${quality} ${sizes}`;
  if (made[name]?.print === print && made[name].files.every((file) => existsSync(path.join(out, file)))) {
    list.pictures[name] = made[name].files;
    return;
  }
  const { width, height, hasAlpha } = await sharp(source).metadata();
  const files = [];
  for (const part of sizes) {
    const image = sharp(source).flip();
    if (part > 1) image.resize(Math.round(width / part), Math.round(height / part), { kernel: 'mitchell' });
    if (!hasAlpha || !name.startsWith('trees')) image.removeAlpha();
    files.push(write(`${name}${part > 1 ? '-half' : ''}`, '.avif', await image.avif({ quality, effort: 6, chromaSubsampling: '4:4:4' }).toBuffer()));
  }
  list.pictures[name] = files;
  made[name] = { print, files };
  writeFileSync(madeFile, JSON.stringify(made));
};

const wanted = (kind) => readdirSync(from).filter((file) => new RegExp(`^${kind}-.*\\.png$`).test(file) && !file.includes('raw')).map((file) => file.slice(0, -4));
if (has('hotel.glb')) {
  shapes('hotel');
  for (const name of wanted('view')) await picture(name, path.join(from, `${name}.png`), 52);
  for (const name of wanted('trees')) await picture(name, path.join(from, `${name}.png`), 42);
  for (const kind of ['body', 'outer']) for (const name of wanted(kind)) await picture(name, path.join(from, `${name}.png`), 60);
  for (const kind of ['inner', 'van', 'lamps']) for (const name of wanted(kind)) await picture(name, path.join(from, `${name}.png`), 66, [1]);
  for (const name of wanted('mirror')) await picture(name, path.join(from, `${name}.png`), 55, [1]);
  await picture('tilet', path.join(from, 'tilet.png'), 70, [2]);
  list.hotel = { ...read('hotel.json'), ...read('light.json') };
}
for (const file of readdirSync(from).filter((name) => /^room-[a-z]+\.glb$/.test(name))) {
  const name = file.slice(0, -4);
  if (!has(`${name}-night.png`)) continue;
  shapes(name);
  await picture(`${name}-color`, path.join(from, `${name}-color.png`), 50);
  for (const time of ['day', 'night']) await picture(`${name}-${time}`, path.join(from, `${name}-${time}.png`), 60);
  list.rooms = { ...list.rooms, [name.slice(5)]: { ...read(`${name}.json`), light: { day: read(`${name}-day.json`), night: read(`${name}-night.json`) } } };
}
// What is outside the windows of the rooms: the hills behind the city, cut out of the surroundings of the hotel
if (list.hotel)
  for (const [name, sky] of [['outside-day', 'midday'], ['outside-night', 'night']])
    if (has(`view-${sky}.png`)) {
      const { width, height } = await sharp(path.join(from, `view-${sky}.png`)).metadata();
      const [left, right, down, up] = list.hotel.view;
      const across = (degrees) => Math.round(((degrees - left) / (right - left)) * width);
      const top = Math.round(((up - 15) / (up - down)) * height);
      const part = { left: across(-52), width: across(-6) - across(-52), top, height: Math.round((21 / (up - down)) * height) };
      await picture(name, await sharp(path.join(from, `view-${sky}.png`)).extract(part).removeAlpha().png().toBuffer(), 55, [1]);
    }
if (assets) for (const wood of ['teak_veneer', 'oak_veneer_01']) await picture(wood.split('_')[0], await sharp(path.join(assets, `tex/${wood}_diffuse.jpg`)).resize(512, 512).toBuffer(), 55, [1]);

writeFileSync(listFile, `${JSON.stringify(list, null, 1)}\n`);
console.log(`${Math.round(total / 1024)} KB new`);
