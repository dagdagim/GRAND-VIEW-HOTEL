import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/** Small helpers shared by the hotel model and the room model. */

export const damp = (from: number, to: number, speed: number, dt: number) => from + (to - from) * (1 - Math.exp(-speed * dt));

/** The same "random" numbers on every visit, so the city never changes shape. */
export const seeded = (seed: number) => () => {
  seed = (seed * 16807) % 2147483647;
  return (seed - 1) / 2147483646;
};

export const box = (w: number, h: number, d: number, x = 0, y = 0, z = 0) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);

export const merge = (parts: THREE.BufferGeometry[]) => {
  const merged = mergeGeometries(parts.map((part) => (part.index ? part.toNonIndexed() : part)));
  parts.forEach((part) => part.dispose());
  return merged;
};

/** An uneven ball, like the foam trees on an architect's model. */
export const blob = (radius: number, x: number, y: number, z: number, stretch = 1, random = Math.random) => {
  const geometry = new THREE.IcosahedronGeometry(radius, 2);
  const position = geometry.attributes.position;
  const seen = new Map<string, number>();
  for (let i = 0; i < position.count; i++) {
    const key = [position.getX(i), position.getY(i), position.getZ(i)].map((n) => n.toFixed(3)).join();
    if (!seen.has(key)) seen.set(key, 0.84 + random() * 0.3);
    const push = seen.get(key)!;
    position.setXYZ(i, position.getX(i) * push, position.getY(i) * push * stretch, position.getZ(i) * push);
  }
  geometry.computeVertexNormals();
  return geometry.translate(x, y, z);
};

export const drawTexture = (width: number, height: number, draw: (g: CanvasRenderingContext2D) => void) => {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  draw(canvas.getContext('2d')!);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
};

/** The woven border (tilet) of a netela, used for balcony screens and the bed runner. */
export const drawTilet = (g: CanvasRenderingContext2D, width: number, height: number, colors: string[], repeats: number) => {
  const step = width / repeats;
  const middle = height / 2;
  for (let i = 0; i < repeats; i++) {
    const x = step * (i + 0.5);
    [0.94, 0.66, 0.36].forEach((size, layer) => {
      g.fillStyle = colors[layer % colors.length];
      g.beginPath();
      g.moveTo(x, middle - middle * size);
      g.lineTo(x + (step / 2) * size, middle);
      g.lineTo(x, middle + middle * size);
      g.lineTo(x - (step / 2) * size, middle);
      g.fill();
    });
  }
};

export const disposeScene = (scene: THREE.Object3D) =>
  scene.traverse((object) => {
    const mesh = object as THREE.Mesh;
    mesh.geometry?.dispose();
    for (const material of [mesh.material].flat().filter(Boolean) as THREE.MeshStandardMaterial[]) {
      material.map?.dispose();
      material.emissiveMap?.dispose();
      material.alphaMap?.dispose();
      material.dispose();
    }
    (object as THREE.InstancedMesh).isInstancedMesh && (object as THREE.InstancedMesh).dispose();
  });
