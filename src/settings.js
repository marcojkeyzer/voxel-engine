export const DEFAULT_SETTINGS = {
  seed: 1337,
  timeOfDay: 10.5,
  sunIntensity: 1.0,
  exposure: 1.02,
  fogDensity: 0.00013,
  cloudCover: 0.55,
  windStrength: 0.35,
  windSpeed: 1.0,
  gustiness: 1.0,
  windDirection: 0.94,
  renderScale: 0.8,
  viewDistance: 12000,
  grassDensity: 1.0,
  treeDensity: 1.0,
  voxelSize: 0.5,
  shadows: true,
  bloom: true,
  fov: 70,
  quality: 'high',
  fly: false,
};

const STORAGE_KEY = 'voxelscape.settings.v1';

export function loadSettings() {
  const settings = { ...DEFAULT_SETTINGS };
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      for (const key of Object.keys(DEFAULT_SETTINGS)) {
        if (parsed[key] !== undefined) settings[key] = parsed[key];
      }
    }
  } catch (err) {
    // Ignore malformed storage.
  }
  return settings;
}

export function saveSettings(settings) {
  try {
    const toSave = {};
    for (const key of Object.keys(DEFAULT_SETTINGS)) toSave[key] = settings[key];
    localStorage.setItem(STORAGE_KEY, JSON.stringify(toSave));
  } catch (err) {
    // Storage may be unavailable in private mode.
  }
}
