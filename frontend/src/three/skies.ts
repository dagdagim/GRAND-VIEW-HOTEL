/** The four times of day on the home page. Plain data, so the page can colour itself before three.js has loaded. */
export type SkyName = 'morning' | 'midday' | 'evening' | 'night';

export interface Sky {
  label: string;
  top: string;
  horizon: string;
  /** Colour of the menu and the headline on top of this sky */
  ink: string;
  /** A dark sky: the headline gets a soft shadow */
  dark: boolean;
}

/** Colours of the pictures at the top and at the hills, so the page looks right before they have loaded */
export const SKIES: Record<SkyName, Sky> = {
  morning: { label: 'Morning', top: '#a9cdea', horizon: '#dfd8d4', ink: '#12241f', dark: false },
  midday: { label: 'Midday', top: '#5e9fce', horizon: '#dcebf0', ink: '#0d211c', dark: false },
  evening: { label: 'Evening', top: '#5f6a94', horizon: '#c99a9c', ink: '#ffffff', dark: true },
  night: { label: 'Night', top: '#06172d', horizon: '#182f4c', ink: '#ffffff', dark: true }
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
