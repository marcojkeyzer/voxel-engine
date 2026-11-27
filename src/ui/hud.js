export class HUD {
  constructor() {
    this.el = document.getElementById('hud');
    this.fps = document.getElementById('stat-fps');
    this.ms = document.getElementById('stat-ms');
    this.res = document.getElementById('stat-res');
    this.instances = document.getElementById('stat-instances');
    this.pos = document.getElementById('stat-pos');
    this.weather = document.getElementById('weather');
    this.hint = document.getElementById('hint');
    this._hintTimer = 0;
    this._hintVisible = true;
  }

  setVisible(visible) {
    this.el?.classList.toggle('hidden', !visible);
  }

  toggleVisible() {
    this.el?.classList.toggle('hidden');
  }

  update(stats) {
    if (this.fps) this.fps.textContent = stats.fps.toFixed(0);
    if (this.ms) this.ms.textContent = stats.ms.toFixed(1);
    if (this.res) this.res.textContent = `${stats.renderWidth}×${stats.renderHeight}`;
    if (this.instances) this.instances.textContent = stats.instances.toLocaleString();
    if (this.pos) this.pos.textContent = `${stats.x.toFixed(0)} ${stats.y.toFixed(0)} ${stats.z.toFixed(0)}`;
  }

  setWeather(timeOfDay, cloudCover) {
    if (!this.weather) return;
    const h = Math.floor(timeOfDay % 24);
    const m = Math.floor((timeOfDay % 1) * 60);
    const label = cloudCover > 0.75 ? 'Overcast' : cloudCover > 0.4 ? 'Scattered clouds' : 'Clear skies';
    this.weather.textContent = `${label} · ${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  }

  setHint(text) {
    if (this.hint) this.hint.textContent = text;
  }

  toast(text, duration = 2400) {
    if (!this.hint) return;
    if (!this._originalHint) this._originalHint = this.hint.textContent;
    this.hint.textContent = text;
    this.hint.style.opacity = '1';
    clearTimeout(this._toastTimer);
    this._toastTimer = setTimeout(() => {
      if (this.hint) this.hint.textContent = this._originalHint;
    }, duration);
  }

  fadeHint() {
    if (!this.hint) return;
    this._hintVisible = false;
    this.hint.style.opacity = '0';
  }

  showHint() {
    if (!this.hint) return;
    this._hintVisible = true;
    this.hint.style.opacity = '1';
  }
}
