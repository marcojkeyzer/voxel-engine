import { saveSettings } from '../settings.js';

const PRESETS = {
  low: {
    renderScale: 0.55,
    viewDistance: 6000,
    grassDensity: 0.55,
    treeDensity: 0.6,
    shadows: false,
    bloom: false,
  },
  medium: {
    renderScale: 0.7,
    viewDistance: 9000,
    grassDensity: 0.8,
    treeDensity: 0.8,
    shadows: true,
    bloom: true,
  },
  high: {
    renderScale: 0.8,
    viewDistance: 12000,
    grassDensity: 1.0,
    treeDensity: 1.0,
    shadows: true,
    bloom: true,
  },
  ultra: {
    renderScale: 1.0,
    viewDistance: 16000,
    grassDensity: 1.25,
    treeDensity: 1.2,
    shadows: true,
    bloom: true,
  },
};

export class Editor {
  constructor(settings, callbacks) {
    this.settings = settings;
    this.callbacks = callbacks;
    this.el = document.getElementById('editor');
    this.activePreset = settings.quality ?? 'high';
    this._bind();
    this.refresh();
  }

  _bind() {
    const range = (id, outId, key, format) => {
      const input = document.getElementById(id);
      const out = document.getElementById(outId);
      if (!input || !out) return;
      input.addEventListener('input', () => {
        const v = parseFloat(input.value);
        this.settings[key] = v;
        out.textContent = format(v);
        this.callbacks.onSettingChange?.(key, v);
      });
    };

    range('in-time', 'out-time', 'timeOfDay', (v) => v.toFixed(2));
    range('in-sun', 'out-sun', 'sunIntensity', (v) => v.toFixed(2));
    range('in-fog', 'out-fog', 'fogDensity', (v) => v.toFixed(5));
    range('in-cloud', 'out-cloud', 'cloudCover', (v) => v.toFixed(2));
    range('in-exposure', 'out-exposure', 'exposure', (v) => v.toFixed(2));
    range('in-wind', 'out-wind', 'windStrength', (v) => v.toFixed(2));
    range('in-windspeed', 'out-windspeed', 'windSpeed', (v) => v.toFixed(2));
    range('in-gust', 'out-gust', 'gustiness', (v) => v.toFixed(2));

    // Wind direction is authored in degrees but stored in radians.
    {
      const input = document.getElementById('in-winddir');
      const out = document.getElementById('out-winddir');
      if (input && out) {
        input.addEventListener('input', () => {
          const deg = parseFloat(input.value);
          this.settings.windDirection = (deg * Math.PI) / 180;
          out.textContent = `${Math.round(deg)}°`;
          this.callbacks.onSettingChange?.('windDirection', this.settings.windDirection);
        });
      }
    }
    range('in-grass', 'out-grass', 'grassDensity', (v) => v.toFixed(2));
    range('in-trees', 'out-trees', 'treeDensity', (v) => v.toFixed(2));
    range('in-scale', 'out-scale', 'renderScale', (v) => v.toFixed(2));
    range('in-view', 'out-view', 'viewDistance', (v) => v.toFixed(0));
    range('in-voxel', 'out-voxel', 'voxelSize', (v) => v.toFixed(2));

    const check = (id, key) => {
      const input = document.getElementById(id);
      if (!input) return;
      input.addEventListener('change', () => {
        this.settings[key] = input.checked;
        this.callbacks.onSettingChange?.(key, input.checked);
      });
    };
    check('in-shadows', 'shadows');
    check('in-bloom', 'bloom');
    check('in-fly', 'fly');

    document.getElementById('presets')?.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-preset]');
      if (!btn) return;
      this.applyPreset(btn.dataset.preset);
    });

    document.getElementById('editor-close')?.addEventListener('click', () => this.close());

    document.getElementById('btn-regenerate')?.addEventListener('click', () => {
      const seed = Number(document.getElementById('in-seed')?.value || 1337);
      this.settings.seed = seed;
      this.callbacks.onRegenerate?.(seed);
    });

    document.getElementById('btn-save')?.addEventListener('click', () => {
      saveSettings(this.settings);
      this.callbacks.onToast?.('Settings saved');
    });

    document.getElementById('btn-reset')?.addEventListener('click', () => {
      this.callbacks.onReset?.();
    });

    document.getElementById('btn-screenshot')?.addEventListener('click', () => {
      this.callbacks.onScreenshot?.();
    });
  }

  applyPreset(name) {
    const preset = PRESETS[name];
    if (!preset) return;
    this.activePreset = name;
    this.settings.quality = name;
    Object.assign(this.settings, preset);
    this.refresh();
    this.callbacks.onPreset?.(name);
  }

  refresh() {
    const s = this.settings;
    const setRange = (id, value, outId, format) => {
      const input = document.getElementById(id);
      const out = document.getElementById(outId);
      if (input) input.value = value;
      if (out) out.textContent = format(value);
    };
    setRange('in-time', s.timeOfDay, 'out-time', (v) => Number(v).toFixed(2));
    setRange('in-sun', s.sunIntensity, 'out-sun', (v) => Number(v).toFixed(2));
    setRange('in-fog', s.fogDensity, 'out-fog', (v) => Number(v).toFixed(5));
    setRange('in-cloud', s.cloudCover, 'out-cloud', (v) => Number(v).toFixed(2));
    setRange('in-exposure', s.exposure, 'out-exposure', (v) => Number(v).toFixed(2));
    setRange('in-wind', s.windStrength, 'out-wind', (v) => Number(v).toFixed(2));
    setRange('in-windspeed', s.windSpeed, 'out-windspeed', (v) => Number(v).toFixed(2));
    setRange('in-gust', s.gustiness, 'out-gust', (v) => Number(v).toFixed(2));
    setRange('in-winddir', ((s.windDirection ?? 0.94) * 180) / Math.PI, 'out-winddir', (v) => `${Math.round(Number(v))}°`);
    setRange('in-grass', s.grassDensity, 'out-grass', (v) => Number(v).toFixed(2));
    setRange('in-trees', s.treeDensity, 'out-trees', (v) => Number(v).toFixed(2));
    setRange('in-scale', s.renderScale, 'out-scale', (v) => Number(v).toFixed(2));
    setRange('in-view', s.viewDistance, 'out-view', (v) => Number(v).toFixed(0));
    setRange('in-voxel', s.voxelSize, 'out-voxel', (v) => Number(v).toFixed(2));

    const setCheck = (id, value) => {
      const input = document.getElementById(id);
      if (input) input.checked = !!value;
    };
    setCheck('in-shadows', s.shadows);
    setCheck('in-bloom', s.bloom);
    setCheck('in-fly', s.fly);

    const seedInput = document.getElementById('in-seed');
    if (seedInput) seedInput.value = s.seed ?? 1337;

    document.querySelectorAll('#presets button').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.preset === (s.quality ?? 'high'));
    });
  }

  open() {
    document.body.classList.add('editor-open');
    this.el?.setAttribute('aria-hidden', 'false');
    this.callbacks.onOpen?.();
  }

  close() {
    document.body.classList.remove('editor-open');
    this.el?.setAttribute('aria-hidden', 'true');
    this.callbacks.onClose?.();
  }

  toggle() {
    if (document.body.classList.contains('editor-open')) this.close();
    else this.open();
  }

  isOpen() {
    return document.body.classList.contains('editor-open');
  }
}
