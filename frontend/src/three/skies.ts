/** The four times of day on the home page. Plain data, so the page can colour itself before three.js has loaded. */
export type SkyName = 'morning' | 'midday' | 'evening' | 'night';

export interface Sky {
  label: string;
  top: string;
  horizon: string;
  /** Colour of the menu and the headline on top of this sky */
  ink: string;
  sun: string;
  sunPower: number;
  /** Direction the light comes from */
  sunFrom: [number, number, number];
  ambientSky: string;
  ambientGround: string;
  ambientPower: number;
  glass: string;
  /** 0 = lamps off, 1 = lamps on */
  lamps: number;
  /** Share of rooms with a light on */
  awake: number;
  stars: number;
}

export const SKIES: Record<SkyName, Sky> = {
  morning: {
    label: 'Morning', top: '#8fb4cf', horizon: '#f6d9c3', ink: '#12241f',
    sun: '#ffdcb8', sunPower: 2.3, sunFrom: [-60, 26, 48], ambientSky: '#c9dcec', ambientGround: '#a39a90', ambientPower: 1.5,
    glass: '#8fa9b8', lamps: 0.55, awake: 0.22, stars: 0
  },
  midday: {
    label: 'Midday', top: '#5e9fce', horizon: '#dcebf0', ink: '#0d211c',
    sun: '#fff4e2', sunPower: 2.9, sunFrom: [-34, 62, 46], ambientSky: '#d4e6f2', ambientGround: '#9aa08c', ambientPower: 1.6,
    glass: '#6f93a8', lamps: 0.15, awake: 0, stars: 0
  },
  evening: {
    label: 'Evening', top: '#262b57', horizon: '#c98a86', ink: '#ffffff',
    sun: '#ffb287', sunPower: 1.15, sunFrom: [-70, 17, 34], ambientSky: '#98a0cc', ambientGround: '#5f5a70', ambientPower: 1.3,
    glass: '#3d3d5c', lamps: 1, awake: 0.72, stars: 0.35
  },
  night: {
    label: 'Night', top: '#080f22', horizon: '#26365a', ink: '#ffffff',
    sun: '#9db6e8', sunPower: 0.75, sunFrom: [44, 46, 40], ambientSky: '#4a5f94', ambientGround: '#232a3d', ambientPower: 1.0,
    glass: '#141d33', lamps: 1, awake: 0.5, stars: 1
  }
};

export const SKY_NAMES = Object.keys(SKIES) as SkyName[];

/** Hours and minutes on the wall in Addis Ababa, wherever the visitor is. */
export const addisTime = (now = new Date()) => {
  const [hour, minute] = new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Addis_Ababa', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .format(now)
    .split(':')
    .map(Number);
  return { hour, minute };
};

export const skyAt = (hour: number): SkyName =>
  hour < 6 || hour >= 20 ? 'night' : hour < 10 ? 'morning' : hour < 17 ? 'midday' : 'evening';

const pad = (n: number) => String(n).padStart(2, '0');

export const clock = (hour: number, minute = 0) => `${pad(hour)}:${pad(minute)}`;

/** Ethiopian clocks start counting at sunrise: 07:00 is one o'clock. */
export const ethiopianClock = (hour: number, minute = 0) => `${(hour + 6) % 12 || 12}:${pad(minute)}`;
