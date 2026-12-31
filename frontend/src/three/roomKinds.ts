/** The rooms that exist in 3D, made by scripts/3d/room.py. Plain data, so a page can use it without loading three.js. */
const KINDS = [
  { key: 'single', size: 24, beds: 1, width: 1 },
  { key: 'double', size: 32, beds: 1, width: 1.6 },
  { key: 'twin', size: 36, beds: 2, width: 1 },
  { key: 'king', size: 48, beds: 1, width: 1.85 },
  { key: 'junior', size: 68, beds: 1, width: 2 },
  { key: 'presidential', size: 140, beds: 1, width: 2.15 }
];

/** Number and width in metres of the beds named in a text such as "Super King Bed + Sofa Bed" */
export const readBeds = (bedType: string) => {
  const [main] = bedType.toLowerCase().split('+');
  const width = main.includes('emperor') ? 2.15 : main.includes('super king') ? 2 : main.includes('king') ? 1.85 : main.includes('queen') ? 1.6 : main.includes('double') ? 1.45 : 1;
  return { beds: Number(main.match(/\d/)?.[0]) || (main.includes('twin') ? 2 : 1), width };
};

/** The 3D room of a room type, or the one that is most like it. `exact`: the size and the beds are those of the room. */
export const roomKind = ({ bedType, sizeSquareMeters }: { bedType: string; sizeSquareMeters: number }) => {
  const { beds, width } = readBeds(bedType);
  const apart = (kind: (typeof KINDS)[number]) => Math.abs(Math.log(kind.size / Math.max(8, sizeSquareMeters))) + Math.abs(kind.beds - beds) * 0.8 + Math.abs(kind.width - width) * 0.4;
  const kind = [...KINDS].sort((a, b) => apart(a) - apart(b))[0];
  return { key: kind.key, size: kind.size, exact: apart(kind) < 0.02 };
};
