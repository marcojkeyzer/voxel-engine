/**
 * Fetch GLSL sources and resolve #include "file.glsl" recursively.
 * Keeps a cache so repeated includes are only fetched once.
 */
const cache = new Map();

export async function loadShaderSource(url) {
  const key = String(url);
  if (cache.has(key)) return cache.get(key);

  const res = await fetch(key);
  if (!res.ok) throw new Error(`Failed to load shader ${key}: ${res.status}`);
  const raw = await res.text();
  const resolved = await resolveIncludes(raw, key);
  cache.set(key, resolved);
  return resolved;
}

async function resolveIncludes(source, baseUrl) {
  const includeRe = /#include\s+"([^"]+)"\s*;?/g;
  const matches = [...source.matchAll(includeRe)];
  if (matches.length === 0) return source;

  let result = '';
  let lastIndex = 0;
  for (const match of matches) {
    result += source.slice(lastIndex, match.index);
    const includeUrl = new URL(match[1], baseUrl).href;
    result += await loadShaderSource(includeUrl);
    lastIndex = match.index + match[0].length;
  }
  result += source.slice(lastIndex);
  return result;
}
