#include "gl.h"
#include <time.h>
#include <unistd.h>
#include <sys/stat.h>
#include <zlib.h>

double vs_now(void) {
  struct timespec ts;
  clock_gettime(CLOCK_MONOTONIC, &ts);
  return (double)ts.tv_sec + (double)ts.tv_nsec * 1e-9;
}

char* vs_read_file(const char* path, size_t* out_size) {
  FILE* f = fopen(path, "rb");
  if (!f) return NULL;
  fseek(f, 0, SEEK_END);
  long n = ftell(f);
  fseek(f, 0, SEEK_SET);
  if (n < 0) { fclose(f); return NULL; }
  char* buf = (char*)malloc((size_t)n + 1);
  if (!buf) { fclose(f); return NULL; }
  size_t got = fread(buf, 1, (size_t)n, f);
  fclose(f);
  buf[got] = 0;
  if (out_size) *out_size = got;
  return buf;
}

/* --------------------------------------------------------------- shaders */
static char shader_dir[4096] = "native/shaders";
static bool shader_dir_ready = false;

void vs_set_shader_dir(const char* dir) {
  snprintf(shader_dir, sizeof shader_dir, "%s", dir ? dir : "native/shaders");
  shader_dir_ready = true;
}

/* Find the shaders next to the executable so the binary works from any cwd. */
static void init_shader_dir(void) {
  if (shader_dir_ready) return;
  shader_dir_ready = true;
  char exe[4000];
  ssize_t n = readlink("/proc/self/exe", exe, sizeof exe - 1);
  if (n <= 0) return;
  exe[n] = 0;
  char* slash = strrchr(exe, '/');
  if (!slash) return;
  *slash = 0;
  char probe[4096];
  snprintf(probe, sizeof probe, "%s/shaders/scene.glsl", exe);
  size_t size = 0;
  char* raw = vs_read_file(probe, &size);
  if (!raw) return;
  free(raw);
  snprintf(shader_dir, sizeof shader_dir, "%s/shaders", exe);
}

/* Read a shader by bare name from the resolved shader dir, falling back to the
   literal path (which is how the old repo-root invocation worked). */
static char* read_shader(const char* path, char* resolved, size_t resolved_size,
                         size_t* out_size) {
  init_shader_dir();
  const char* base = strrchr(path, '/');
  base = base ? base + 1 : path;
  snprintf(resolved, resolved_size, "%s/%s", shader_dir, base);
  char* buf = vs_read_file(resolved, out_size);
  if (buf) return buf;
  snprintf(resolved, resolved_size, "%s", path);
  return vs_read_file(path, out_size);
}

/* Expand `#include "name"` one level (recursively up to depth 4). */
static char* expand_includes(const char* src, int depth) {
  init_shader_dir();
  size_t cap = strlen(src) + 4096;
  size_t len = 0;
  char* out = (char*)malloc(cap);
  const char* p = src;
  while (*p) {
    if (depth < 4 && p[0] == '#' && strncmp(p, "#include", 8) == 0) {
      const char* q = strchr(p, '"');
      if (q) {
        const char* e = strchr(q + 1, '"');
        if (e) {
          char name[256];
          size_t nl = (size_t)(e - q - 1);
          if (nl > 250) nl = 250;
          memcpy(name, q + 1, nl);
          name[nl] = 0;
          char path[4400];
          snprintf(path, sizeof path, "%s/%s", shader_dir, name);
          size_t ilen = 0;
          char* inc = vs_read_file(path, &ilen);
          if (inc) {
            char* sub = expand_includes(inc, depth + 1);
            free(inc);
            size_t slen = strlen(sub);
            while (len + slen + 2 > cap) { cap *= 2; out = (char*)realloc(out, cap); }
            memcpy(out + len, sub, slen);
            len += slen;
            free(sub);
            p = e + 1;
            while (*p == '\r' || *p == '\n') p++;
            continue;
          }
        }
      }
    }
    if (len + 2 > cap) { cap *= 2; out = (char*)realloc(out, cap); }
    out[len++] = *p++;
  }
  out[len] = 0;
  return out;
}

static GLuint compile(GLenum type, const char* src, const char* path) {
  GLuint s = glCreateShader(type);
  glShaderSource(s, 1, &src, NULL);
  glCompileShader(s);
  GLint ok = 0;
  glGetShaderiv(s, GL_COMPILE_STATUS, &ok);
  if (!ok) {
    GLint len = 0;
    glGetShaderiv(s, GL_INFO_LOG_LENGTH, &len);
    char* log = (char*)malloc((size_t)len + 1);
    glGetShaderInfoLog(s, len, NULL, log);
    fprintf(stderr, "[shader] compile failed: %s\n%s\n", path, log);
    free(log);
    glDeleteShader(s);
    return 0;
  }
  return s;
}

static GLuint build_program(const char* paths[3], GLenum types[3], const char* defines) {
  GLuint shaders[3] = { 0, 0, 0 };
  int n = 0;
  for (int i = 0; i < 3; i++) {
    if (!paths[i]) continue;
    size_t size = 0;
    char resolved[4352];
    char* raw = read_shader(paths[i], resolved, sizeof resolved, &size);
    if (!raw) { fprintf(stderr, "[shader] cannot read %s (tried %s)\n", paths[i], resolved); return 0; }
    char* expanded = expand_includes(raw, 0);
    free(raw);
    char* src;
    if (defines && *defines) {
      src = (char*)malloc(strlen(expanded) + strlen(defines) + 32);
      sprintf(src, "#version 460 core\n%s\n%s", defines, expanded);
      free(expanded);
    } else {
      src = (char*)malloc(strlen(expanded) + 32);
      sprintf(src, "#version 460 core\n%s", expanded);
      free(expanded);
    }
    shaders[n] = compile(types[i], src, paths[i]);
    free(src);
    if (!shaders[n]) {
      for (int j = 0; j < n; j++) glDeleteShader(shaders[j]);
      return 0;
    }
    n++;
  }
  GLuint prog = glCreateProgram();
  for (int i = 0; i < n; i++) glAttachShader(prog, shaders[i]);
  glLinkProgram(prog);
  GLint ok = 0;
  glGetProgramiv(prog, GL_LINK_STATUS, &ok);
  if (!ok) {
    GLint len = 0;
    glGetProgramiv(prog, GL_INFO_LOG_LENGTH, &len);
    char* log = (char*)malloc((size_t)len + 1);
    glGetProgramInfoLog(prog, len, NULL, log);
    fprintf(stderr, "[shader] link failed:\n%s\n", log);
    free(log);
    glDeleteProgram(prog);
    prog = 0;
  }
  for (int i = 0; i < n; i++) { glDetachShader(prog, shaders[i]); glDeleteShader(shaders[i]); }
  return prog;
}

GLuint vs_shader_program(const char* vs_path, const char* fs_path, const char* defines) {
  const char* paths[3] = { vs_path, NULL, fs_path };
  GLenum types[3] = { GL_VERTEX_SHADER, 0, GL_FRAGMENT_SHADER };
  return build_program(paths, types, defines);
}

GLuint vs_shader_program3(const char* vs_path, const char* gs_path, const char* fs_path, const char* defines) {
  const char* paths[3] = { vs_path, gs_path, fs_path };
  GLenum types[3] = { GL_VERTEX_SHADER, GL_GEOMETRY_SHADER, GL_FRAGMENT_SHADER };
  return build_program(paths, types, defines);
}

GLuint vs_compute_program(const char* cs_path, const char* defines) {
  const char* paths[3] = { cs_path, NULL, NULL };
  GLenum types[3] = { GL_COMPUTE_SHADER, 0, 0 };
  return build_program(paths, types, defines);
}

GLint vs_uniform(GLuint prog, const char* name) { return glGetUniformLocation(prog, name); }

/* -------------------------------------------------------------- textures */
GLuint vs_texture_2d(int w, int h, GLenum internal, GLenum format, GLenum type, const void* data, GLenum filter, GLenum wrap) {
  GLuint t = 0;
  glGenTextures(1, &t);
  glBindTexture(GL_TEXTURE_2D, t);
  glTexImage2D(GL_TEXTURE_2D, 0, (GLint)internal, w, h, 0, format, type, data);
  glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_MIN_FILTER, (GLint)filter);
  glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_MAG_FILTER, (GLint)filter);
  glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_WRAP_S, (GLint)wrap);
  glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_WRAP_T, (GLint)wrap);
  return t;
}

GLuint vs_texture_2d_mips(int w, int h, GLenum internal, GLenum format, GLenum type, const void* data, GLenum filter, GLenum wrap) {
  GLuint t = vs_texture_2d(w, h, internal, format, type, data, filter, wrap);
  glBindTexture(GL_TEXTURE_2D, t);
  glGenerateMipmap(GL_TEXTURE_2D);
  glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_MIN_FILTER, GL_LINEAR_MIPMAP_LINEAR);
  return t;
}

GLuint vs_texture_array(int w, int h, int layers, GLenum internal, GLenum format, GLenum type, const void* data, GLenum filter, GLenum wrap) {
  GLuint t = 0;
  glGenTextures(1, &t);
  glBindTexture(GL_TEXTURE_2D_ARRAY, t);
  glTexImage3D(GL_TEXTURE_2D_ARRAY, 0, (GLint)internal, w, h, layers, 0, format, type, data);
  glTexParameteri(GL_TEXTURE_2D_ARRAY, GL_TEXTURE_MIN_FILTER, (GLint)filter);
  glTexParameteri(GL_TEXTURE_2D_ARRAY, GL_TEXTURE_MAG_FILTER, (GLint)filter);
  glTexParameteri(GL_TEXTURE_2D_ARRAY, GL_TEXTURE_WRAP_S, (GLint)wrap);
  glTexParameteri(GL_TEXTURE_2D_ARRAY, GL_TEXTURE_WRAP_T, (GLint)wrap);
  return t;
}

void vs_texture_free(GLuint* tex) { if (*tex) { glDeleteTextures(1, tex); *tex = 0; } }

GLuint vs_fbo(void) { GLuint f = 0; glGenFramebuffers(1, &f); return f; }
void vs_fbo_attach_color(GLuint fbo, GLuint tex, int index) {
  glBindFramebuffer(GL_FRAMEBUFFER, fbo);
  glFramebufferTexture2D(GL_FRAMEBUFFER, GL_COLOR_ATTACHMENT0 + index, GL_TEXTURE_2D, tex, 0);
}
void vs_fbo_attach_depth(GLuint fbo, GLuint tex) {
  glBindFramebuffer(GL_FRAMEBUFFER, fbo);
  glFramebufferTexture2D(GL_FRAMEBUFFER, GL_DEPTH_ATTACHMENT, GL_TEXTURE_2D, tex, 0);
}

/* --------------------------------------------------------------- buffers */
bool vs_buffer_create(vs_buffer* b, size_t size, GLbitfield flags) {
  b->size = size;
  b->flags = flags;
  glGenBuffers(1, &b->id);
  glBindBuffer(GL_SHADER_STORAGE_BUFFER, b->id);
  glBufferStorage(GL_SHADER_STORAGE_BUFFER, size, NULL, flags);
  b->map = NULL;
  if (flags & GL_MAP_PERSISTENT_BIT) {
    b->map = glMapBufferRange(GL_SHADER_STORAGE_BUFFER, 0, size,
                              GL_MAP_READ_BIT | GL_MAP_WRITE_BIT | GL_MAP_PERSISTENT_BIT | GL_MAP_FLUSH_EXPLICIT_BIT);
    if (!b->map) {
      fprintf(stderr, "[gl] persistent map failed (%zu bytes)\n", size);
      return false;
    }
  }
  return true;
}

void vs_buffer_destroy(vs_buffer* b) {
  if (b->id) glDeleteBuffers(1, &b->id);
  b->id = 0; b->map = NULL; b->size = 0;
}

/* ---------------------------------------------------------------- output */
static uint32_t crc_table[256];
static int crc_ready = 0;

static void crc_init(void) {
  if (crc_ready) return;
  for (uint32_t n = 0; n < 256; n++) {
    uint32_t c = n;
    for (int k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320u ^ (c >> 1)) : (c >> 1);
    crc_table[n] = c;
  }
  crc_ready = 1;
}

static uint32_t crc_update(uint32_t crc, const void* data, size_t n) {
  const uint8_t* p = (const uint8_t*)data;
  for (size_t i = 0; i < n; i++) crc = crc_table[(crc ^ p[i]) & 0xff] ^ (crc >> 8);
  return crc;
}

static void put_u32(FILE* f, uint32_t v) {
  uint8_t b[4] = { (uint8_t)(v >> 24), (uint8_t)(v >> 16), (uint8_t)(v >> 8), (uint8_t)v };
  fwrite(b, 1, 4, f);
}

static void png_chunk(FILE* f, const char* type, const void* data, size_t len) {
  put_u32(f, (uint32_t)len);
  uint32_t crc = 0xffffffffu;
  crc = crc_update(crc, type, 4);
  if (len) crc = crc_update(crc, data, len);
  fwrite(type, 1, 4, f);
  if (len) fwrite(data, 1, len, f);
  put_u32(f, crc ^ 0xffffffffu);
}

/* Create missing parent directories so --out screenshots/foo.png works. */
static void ensure_parent_dirs(const char* path) {
  char tmp[4096];
  size_t n = strlen(path);
  if (n == 0 || n >= sizeof tmp) return;
  memcpy(tmp, path, n + 1);
  for (char* p = tmp + 1; *p; p++) {
    if (*p != '/') continue;
    *p = 0;
    mkdir(tmp, 0777);
    *p = '/';
  }
}

bool vs_write_png(const char* path, int w, int h, const uint8_t* rgba) {
  ensure_parent_dirs(path);
  crc_init();
  size_t row = (size_t)w * 4 + 1;
  size_t raw_size = row * (size_t)h;
  uint8_t* raw = (uint8_t*)malloc(raw_size);
  if (!raw) return false;
  for (int y = 0; y < h; y++) {
    raw[(size_t)y * row] = 0;
    memcpy(raw + (size_t)y * row + 1, rgba + (size_t)y * w * 4, (size_t)w * 4);
  }
  uLongf comp_size = compressBound((uLong)raw_size);
  uint8_t* comp = (uint8_t*)malloc(comp_size);
  if (!comp) { free(raw); return false; }
  int zr = compress2(comp, &comp_size, raw, (uLong)raw_size, 4);
  free(raw);
  if (zr != Z_OK) { free(comp); return false; }

  FILE* f = fopen(path, "wb");
  if (!f) { free(comp); return false; }

  static const uint8_t sig[8] = { 137, 80, 78, 71, 13, 10, 26, 10 };
  fwrite(sig, 1, 8, f);

  uint8_t ihdr[13];
  ihdr[0] = (uint8_t)(w >> 24); ihdr[1] = (uint8_t)(w >> 16);
  ihdr[2] = (uint8_t)(w >> 8);  ihdr[3] = (uint8_t)w;
  ihdr[4] = (uint8_t)(h >> 24); ihdr[5] = (uint8_t)(h >> 16);
  ihdr[6] = (uint8_t)(h >> 8);  ihdr[7] = (uint8_t)h;
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;

  png_chunk(f, "IHDR", ihdr, 13);
  png_chunk(f, "IDAT", comp, (size_t)comp_size);
  png_chunk(f, "IEND", NULL, 0);

  fclose(f);
  free(comp);
  return true;
}

bool vs_write_bmp(const char* path, int w, int h, const uint8_t* rgba) {
  ensure_parent_dirs(path);
  FILE* f = fopen(path, "wb");
  if (!f) return false;
  size_t row = ((size_t)w * 3 + 3) & ~(size_t)3;
  uint32_t data_size = (uint32_t)(row * (size_t)h);
  uint8_t hdr[54] = { 0 };
  hdr[0] = 'B'; hdr[1] = 'M';
  uint32_t total = 54 + data_size;
  memcpy(hdr + 2, &total, 4);
  uint32_t off = 54; memcpy(hdr + 10, &off, 4);
  uint32_t hs = 40; memcpy(hdr + 14, &hs, 4);
  int32_t ww = w, hh = h; memcpy(hdr + 18, &ww, 4); memcpy(hdr + 22, &hh, 4);
  uint16_t planes = 1, bpp = 24; memcpy(hdr + 26, &planes, 2); memcpy(hdr + 28, &bpp, 2);
  memcpy(hdr + 34, &data_size, 4);
  fwrite(hdr, 1, 54, f);
  uint8_t* line = (uint8_t*)calloc(row, 1);
  for (int y = h - 1; y >= 0; y--) {
    const uint8_t* src = rgba + (size_t)y * w * 4;
    for (int x = 0; x < w; x++) {
      line[x * 3 + 0] = src[x * 4 + 2];
      line[x * 3 + 1] = src[x * 4 + 1];
      line[x * 3 + 2] = src[x * 4 + 0];
    }
    fwrite(line, 1, row, f);
  }
  free(line);
  fclose(f);
  return true;
}
