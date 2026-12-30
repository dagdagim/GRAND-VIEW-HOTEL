import { useSyncExternalStore } from 'react';
import { addisTime, skyAt, type SkyName } from '../three/skies';

/** The time of day shown on the website. It starts at the real time in Addis Ababa; the visitor can change it. */
let current: SkyName = skyAt(addisTime().hour);
const listeners = new Set<() => void>();

export const setSky = (sky: SkyName) => {
  current = sky;
  listeners.forEach((listener) => listener());
};

export const useSky = () =>
  useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => current
  );

export const lessMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
