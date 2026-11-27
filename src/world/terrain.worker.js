import { generateHeightmap } from './terrainGen.js';

self.onmessage = (event) => {
  const { seed, size, worldSize, startRow, endRow } = event.data || {};
  try {
    const heightmap = generateHeightmap({
      seed,
      size,
      worldSize,
      startRow,
      endRow,
      onProgress: (progress, row, total) => {
        self.postMessage({ type: 'progress', progress, row, total });
      },
    });
    self.postMessage(
      { type: 'done', heightmap, size, worldSize, seed, startRow, endRow },
      [heightmap.buffer],
    );
  } catch (err) {
    self.postMessage({ type: 'error', message: String(err && err.stack ? err.stack : err) });
  }
};
