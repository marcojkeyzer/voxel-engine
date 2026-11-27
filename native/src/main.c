/* Voxelscape native: an infinite voxel-landscape renderer. */
#include "core.h"
#include "gl.h"
#include "terrain.h"
#include "render.h"
#define GLFW_INCLUDE_NONE
#include <GLFW/glfw3.h>

typedef struct {
  int width, height;
  int headless;
  int frames;
  const char* out;
  uint32_t seed;
  float time_of_day;
  vec3 cam_pos;
  int has_cam;
  float yaw, pitch;
  float lod_scale;
  float base_voxel;
  int lod_max;
  float fog_density;
  float exposure;
} vs_config;

typedef struct {
  GLFWwindow* win;
  vs_config cfg;
  vs_terrain terrain;
  vs_renderer renderer;
  vs_scene_ubo scene;
  vs_frustum frustums[1 + VS_CASCADES];

  vec3 pos;
  float yaw, pitch;
  vec3 vel;
  int fly;
  int keys[512];
  double last_mouse_x, last_mouse_y;
  int mouse_locked;
  double time;
  int frame;
  int running;
  float fps;
  double fps_accum;
  int fps_count;
} vs_app;

static vs_app g_app;

static void glfw_error(int code, const char* msg) {
  fprintf(stderr, "[glfw] error %d: %s\n", code, msg);
}

static void key_cb(GLFWwindow* w, int key, int scancode, int action, int mods) {
  (void)scancode; (void)mods;
  vs_app* a = (vs_app*)glfwGetWindowUserPointer(w);
  if (key >= 0 && key < 512) a->keys[key] = (action != GLFW_RELEASE);
  if (action == GLFW_PRESS) {
    if (key == GLFW_KEY_ESCAPE) a->running = 0;
    if (key == GLFW_KEY_F) a->fly = !a->fly;
    if (key == GLFW_KEY_R) {
      vs_spawn sp = vs_terrain_find_spawn(&a->terrain);
      a->pos = v3(sp.pos.x, sp.pos.y + 1.8f, sp.pos.z);
      a->yaw = sp.yaw;
      a->pitch = -0.04f;
      a->vel = v3(0, 0, 0);
    }
    if (key == GLFW_KEY_P) {
      size_t n = (size_t)a->renderer.width * a->renderer.height * 4;
      uint8_t* pix = (uint8_t*)malloc(n);
      vs_renderer_readback(&a->renderer, pix);
      size_t row = (size_t)a->renderer.width * 4;
      uint8_t* tmp = (uint8_t*)malloc(row);
      for (int y = 0; y < a->renderer.height / 2; y++) {
        uint8_t* p0 = pix + (size_t)y * row;
        uint8_t* p1 = pix + (size_t)(a->renderer.height - 1 - y) * row;
        memcpy(tmp, p0, row); memcpy(p0, p1, row); memcpy(p1, tmp, row);
      }
      free(tmp);
      vs_write_png("screenshots/native.png", a->renderer.width, a->renderer.height, pix);
      free(pix);
      printf("[shot] screenshots/native.png\n");
    }
  }
}

static void mouse_cb(GLFWwindow* w, double x, double y) {
  vs_app* a = (vs_app*)glfwGetWindowUserPointer(w);
  if (!a->mouse_locked) { a->last_mouse_x = x; a->last_mouse_y = y; return; }
  double dx = x - a->last_mouse_x;
  double dy = y - a->last_mouse_y;
  a->last_mouse_x = x; a->last_mouse_y = y;
  a->yaw += (float)dx * 0.0022f;
  a->pitch -= (float)dy * 0.0022f;
  a->pitch = vs_clampf(a->pitch, -1.5f, 1.5f);
}

static void mouse_button_cb(GLFWwindow* w, int button, int action, int mods) {
  (void)button; (void)mods;
  vs_app* a = (vs_app*)glfwGetWindowUserPointer(w);
  if (action == GLFW_PRESS) {
    glfwSetInputMode(w, GLFW_CURSOR, GLFW_CURSOR_DISABLED);
    a->mouse_locked = 1;
  }
}

static void update_player(vs_app* a, float dt) {
  vec3 fwd = v3(cosf(a->pitch) * cosf(a->yaw), sinf(a->pitch), cosf(a->pitch) * sinf(a->yaw));
  vec3 right = v3(cosf(a->yaw + VS_PI * 0.5f), 0, sinf(a->yaw + VS_PI * 0.5f));
  vec3 move = v3(0, 0, 0);
  if (a->keys[GLFW_KEY_W]) move = v3add(move, fwd);
  if (a->keys[GLFW_KEY_S]) move = v3sub(move, fwd);
  if (a->keys[GLFW_KEY_D]) move = v3add(move, right);
  if (a->keys[GLFW_KEY_A]) move = v3sub(move, right);
  move.y = 0;
  float len = sqrtf(move.x * move.x + move.z * move.z);
  if (len > 1e-4f) { move.x /= len; move.z /= len; }

  float speed = a->keys[GLFW_KEY_LEFT_SHIFT] ? 34.0f : 9.0f;
  if (a->fly) speed = a->keys[GLFW_KEY_LEFT_SHIFT] ? 220.0f : 55.0f;

  float ground = vs_terrain_height(&a->terrain, a->pos.x, a->pos.z);
  if (a->fly) {
    vec3 up = v3(0, 0, 0);
    if (a->keys[GLFW_KEY_SPACE]) up.y += 1;
    if (a->keys[GLFW_KEY_LEFT_CONTROL]) up.y -= 1;
    a->pos = v3add(a->pos, v3scale(v3add(move, up), speed * dt));
  } else {
    a->vel.x = move.x * speed;
    a->vel.z = move.z * speed;
    a->vel.y -= 22.0f * dt;
    if (a->keys[GLFW_KEY_SPACE] && a->pos.y <= ground + 2.2f) a->vel.y = 7.4f;
    a->pos = v3add(a->pos, v3scale(a->vel, dt));
    if (a->pos.y < ground + 1.75f) {
      a->pos.y = ground + 1.75f;
      a->vel.y = 0;
    }
  }
}

static mat4 invert_mat4(mat4 m) {
  mat4 inv = m4_identity();
  float* a = m.m;
  float* b = inv.m;
  for (int col = 0; col < 4; col++) {
    int piv = col;
    for (int r = col + 1; r < 4; r++) if (fabsf(a[r * 4 + col]) > fabsf(a[piv * 4 + col])) piv = r;
    if (piv != col) {
      for (int k = 0; k < 4; k++) { float t = a[col * 4 + k]; a[col * 4 + k] = a[piv * 4 + k]; a[piv * 4 + k] = t; }
      for (int k = 0; k < 4; k++) { float t = b[col * 4 + k]; b[col * 4 + k] = b[piv * 4 + k]; b[piv * 4 + k] = t; }
    }
    float d = a[col * 4 + col];
    if (fabsf(d) < 1e-12f) d = 1e-12f;
    for (int k = 0; k < 4; k++) { a[col * 4 + k] /= d; b[col * 4 + k] /= d; }
    for (int r = 0; r < 4; r++) {
      if (r == col) continue;
      float f = a[r * 4 + col];
      if (f == 0.0f) continue;
      for (int k = 0; k < 4; k++) { a[r * 4 + k] -= f * a[col * 4 + k]; b[r * 4 + k] -= f * b[col * 4 + k]; }
    }
  }
  return inv;
}

static void setup_scene(vs_app* a, float aspect) {
  vs_scene_ubo* s = &a->scene;
  memset(s, 0, sizeof(*s));

  float t = a->cfg.time_of_day;
  float ang = (t - 6.0f) / 12.0f * VS_PI;
  float elev = sinf(ang);
  if (elev < -0.30f) elev = -0.30f;
  float azim = 2.55f + (t - 12.0f) * 0.05f;
  vec3 sun = v3norm(v3(cosf(elev) * cosf(azim), sinf(elev), cosf(elev) * sinf(azim)));

  vec3 eye = a->pos;
  vec3 dir = v3(cosf(a->pitch) * cosf(a->yaw), sinf(a->pitch), cosf(a->pitch) * sinf(a->yaw));
  s->view = m4_look_at(eye, v3add(eye, dir), v3(0, 1, 0));
  s->proj = m4_perspective(60.0f * VS_DEG, aspect, 0.4f, 220000.0f);
  s->view_proj = m4_mul(s->proj, s->view);
  s->inv_view_proj = invert_mat4(s->view_proj);
  s->prev_view_proj = s->view_proj;

  float intensity = vs_clampf(sun.y * 2.8f + 0.10f, 0.0f, 4.0f);
  /* Auto-expose: a sunset is physically much dimmer than noon, so open the
     virtual shutter as the sun sinks instead of crushing the shadows to black. */
  float day = vs_clampf(sun.y * 2.5f + 0.15f, 0.0f, 1.0f);
  float exposure = a->cfg.exposure * (1.0f + (1.0f - day) * 1.9f);
  float warm = vs_clampf(1.0f - sun.y * 1.55f, 0.0f, 1.0f);
  vec3 sun_color = v3lerp(v3(1.0f, 0.96f, 0.90f), v3(1.0f, 0.56f, 0.27f), warm);

  vec3 zenith = v3lerp(v3(0.085f, 0.185f, 0.42f), v3(0.045f, 0.075f, 0.16f), warm);
  vec3 horizon = v3lerp(v3(0.60f, 0.72f, 0.90f), v3(0.98f, 0.60f, 0.34f), warm);
  vec3 fogc = v3lerp(v3(0.50f, 0.63f, 0.83f), v3(0.82f, 0.60f, 0.44f), warm);
  vec3 amb = v3lerp(v3(0.28f, 0.38f, 0.55f), v3(0.42f, 0.32f, 0.26f), warm);

  s->cam_pos = v4(eye.x, eye.y, eye.z, (float)a->time);
  s->sun_dir = v4(sun.x, sun.y, sun.z, intensity);
  s->sun_color = v4(sun_color.x, sun_color.y, sun_color.z, exposure);
  s->sky_zenith = v4(zenith.x, zenith.y, zenith.z, 0.55f);
  s->sky_horizon = v4(horizon.x, horizon.y, horizon.z, 0.55f);
  s->fog = v4(a->cfg.fog_density, 0.00085f, 0.0f, 1.0f);
  s->fog_color = v4(fogc.x, fogc.y, fogc.z, 0.0f);
  s->wind = v4(0.94f, 0.0f, 0.34f, 0.55f);
  s->cascade_splits = v4(40.0f, 120.0f, 340.0f, 900.0f);
  s->viewport = v4((float)a->renderer.width, (float)a->renderer.height,
                   1.0f / (float)a->renderer.width, 1.0f / (float)a->renderer.height);
  s->misc = v4(1.0f, (float)a->time, 0.0f, (float)a->frame);
  s->ambient = v4(amb.x, amb.y, amb.z, 1.25f);
  s->player = v4(eye.x, eye.y, eye.z, 1.0f);
  s->grade = v4(1.06f, 1.05f, 0.30f, 0.006f);
}

int main(int argc, char** argv) {
  vs_config cfg;
  memset(&cfg, 0, sizeof(cfg));
  cfg.width = 1280;
  cfg.height = 720;
  cfg.headless = 0;
  cfg.frames = 0;
  cfg.out = "screenshots/native.png";
  cfg.seed = 1337;
  cfg.time_of_day = 7.4f;
  cfg.lod_scale = 300.0f;
  cfg.base_voxel = 0.5f;
  cfg.lod_max = 13;
  cfg.fog_density = 0.00020f;
  cfg.exposure = 1.0f;

  for (int i = 1; i < argc; i++) {
    if (!strcmp(argv[i], "--headless")) cfg.headless = 1;
    else if (!strcmp(argv[i], "--width") && i + 1 < argc) cfg.width = atoi(argv[++i]);
    else if (!strcmp(argv[i], "--height") && i + 1 < argc) cfg.height = atoi(argv[++i]);
    else if (!strcmp(argv[i], "--frames") && i + 1 < argc) cfg.frames = atoi(argv[++i]);
    else if (!strcmp(argv[i], "--out") && i + 1 < argc) cfg.out = argv[++i];
    else if (!strcmp(argv[i], "--seed") && i + 1 < argc) cfg.seed = (uint32_t)atoi(argv[++i]);
    else if (!strcmp(argv[i], "--time") && i + 1 < argc) cfg.time_of_day = (float)atof(argv[++i]);
    else if (!strcmp(argv[i], "--lod-scale") && i + 1 < argc) cfg.lod_scale = (float)atof(argv[++i]);
    else if (!strcmp(argv[i], "--voxel") && i + 1 < argc) cfg.base_voxel = (float)atof(argv[++i]);
    else if (!strcmp(argv[i], "--lod-max") && i + 1 < argc) cfg.lod_max = atoi(argv[++i]);
    else if (!strcmp(argv[i], "--fog") && i + 1 < argc) cfg.fog_density = (float)atof(argv[++i]);
    else if (!strcmp(argv[i], "--exposure") && i + 1 < argc) cfg.exposure = (float)atof(argv[++i]);
    else if (!strcmp(argv[i], "--cam") && i + 3 < argc) {
      cfg.has_cam = 1;
      float cx = (float)atof(argv[++i]);
      float cy = (float)atof(argv[++i]);
      float cz = (float)atof(argv[++i]);
      cfg.cam_pos = v3(cx, cy, cz);
    }
    else if (!strcmp(argv[i], "--yaw") && i + 1 < argc) { cfg.yaw = (float)atof(argv[++i]); }
    else if (!strcmp(argv[i], "--pitch") && i + 1 < argc) { cfg.pitch = (float)atof(argv[++i]); }
  }
  if (cfg.headless && cfg.frames <= 0) cfg.frames = 3;

  glfwSetErrorCallback(glfw_error);
  if (!glfwInit()) { fprintf(stderr, "glfwInit failed\n"); return 1; }
  glfwWindowHint(GLFW_CONTEXT_VERSION_MAJOR, 4);
  glfwWindowHint(GLFW_CONTEXT_VERSION_MINOR, 6);
  glfwWindowHint(GLFW_OPENGL_PROFILE, GLFW_OPENGL_CORE_PROFILE);
  glfwWindowHint(GLFW_VISIBLE, cfg.headless ? GLFW_FALSE : GLFW_TRUE);
  glfwWindowHint(GLFW_DOUBLEBUFFER, GLFW_TRUE);

  vs_app* a = &g_app;
  memset(a, 0, sizeof(*a));
  a->cfg = cfg;
  a->win = glfwCreateWindow(cfg.width, cfg.height, "Voxelscape", NULL, NULL);
  if (!a->win) { fprintf(stderr, "window creation failed\n"); glfwTerminate(); return 1; }
  glfwMakeContextCurrent(a->win);
  glfwSwapInterval(cfg.headless ? 0 : 1);
  glfwSetWindowUserPointer(a->win, a);
  glfwSetKeyCallback(a->win, key_cb);
  glfwSetCursorPosCallback(a->win, mouse_cb);
  glfwSetMouseButtonCallback(a->win, mouse_button_cb);

  printf("[gl] %s | %s\n", glGetString(GL_VERSION), glGetString(GL_RENDERER));

  vs_terrain_cfg tcfg;
  memset(&tcfg, 0, sizeof(tcfg));
  tcfg.base_voxel = cfg.base_voxel;
  tcfg.lod_max = cfg.lod_max;
  tcfg.lod_scale = cfg.lod_scale;
  tcfg.voxel_quant = 0.125f;
  tcfg.seed = cfg.seed;
  tcfg.page_capacity = 4096;
  tcfg.far_dist = cfg.base_voxel * (float)(1 << cfg.lod_max) * (float)VS_TERRAIN_GRID * 0.55f;
  vs_terrain_init(&a->terrain, &tcfg);

  double t0 = vs_now();
  vs_spawn sp = vs_terrain_find_spawn(&a->terrain);
  printf("[spawn] %.1f %.1f %.1f yaw %.3f  (%.2fs)\n", sp.pos.x, sp.pos.y, sp.pos.z, sp.yaw, vs_now() - t0);

  if (cfg.has_cam) {
    a->pos = cfg.cam_pos;
    a->yaw = cfg.yaw;
    a->pitch = cfg.pitch;
  } else {
    a->pos = v3(sp.pos.x, sp.pos.y + 1.8f, sp.pos.z);
    a->yaw = sp.yaw;
    a->pitch = -0.05f;
  }
  a->fly = 1;
  a->running = 1;

  vs_renderer_init(&a->renderer, cfg.width, cfg.height, &a->terrain);
  vs_renderer_upload_perm(&a->renderer, &a->terrain.noise, &tcfg);

  float aspect = (float)cfg.width / (float)cfg.height;
  double start = vs_now();
  double last = start;
  int frames_done = 0;

  while (a->running) {
    if (!cfg.headless) {
      glfwPollEvents();
      if (glfwWindowShouldClose(a->win)) break;
    }
    double now = vs_now();
    float dt = (float)(now - last);
    last = now;
    if (dt > 0.1f) dt = 0.1f;
    a->time += dt;
    a->frame++;

    if (!cfg.headless) update_player(a, dt);

    setup_scene(a, aspect);
    vs_frustum_from_matrix(&a->frustums[0], a->scene.view_proj, a->pos);
    vs_renderer_setup_cascades(&a->scene, 0.4f, 1200.0f);
    for (int c = 0; c < VS_CASCADES; c++) {
      vs_frustum_from_matrix(&a->frustums[1 + c], a->scene.shadow_mat[c], a->pos);
    }
    vs_terrain_update(&a->terrain, a->pos, a->frustums, 1 + VS_CASCADES);
    vs_forest_update(&a->renderer.forest, &a->terrain, a->pos);

    static vs_build_req reqs[8192];
    int nreq = vs_terrain_take_builds(&a->terrain, reqs, 8192);
    if (nreq > 0) vs_renderer_build_terrain(&a->renderer, reqs, nreq);

    vs_renderer_frame(&a->renderer, &a->terrain, &a->scene, 0.4f, 220000.0f, 60.0f);

    frames_done++;
    if (cfg.headless) {
      if (frames_done >= cfg.frames) {
        size_t n = (size_t)cfg.width * cfg.height * 4;
        uint8_t* pix = (uint8_t*)malloc(n);
        vs_renderer_readback(&a->renderer, pix);
        size_t row = (size_t)cfg.width * 4;
        uint8_t* tmp = (uint8_t*)malloc(row);
        for (int y = 0; y < cfg.height / 2; y++) {
          uint8_t* p0 = pix + (size_t)y * row;
          uint8_t* p1 = pix + (size_t)(cfg.height - 1 - y) * row;
          memcpy(tmp, p0, row); memcpy(p0, p1, row); memcpy(p1, tmp, row);
        }
        free(tmp);
        vs_write_png(cfg.out, cfg.width, cfg.height, pix);
        free(pix);
        printf("[shot] %s\n", cfg.out);
        a->running = 0;
      }
    } else {
      glBindFramebuffer(GL_READ_FRAMEBUFFER, a->renderer.final_fbo);
      glBindFramebuffer(GL_DRAW_FRAMEBUFFER, 0);
      glBlitFramebuffer(0, 0, a->renderer.width, a->renderer.height,
                        0, 0, a->renderer.width, a->renderer.height,
                        GL_COLOR_BUFFER_BIT, GL_NEAREST);
      glfwSwapBuffers(a->win);
      a->fps_accum += dt;
      a->fps_count++;
      if (a->fps_accum > 0.5) {
        a->fps = (float)(a->fps_count / a->fps_accum);
        a->fps_accum = 0; a->fps_count = 0;
        char title[160];
        snprintf(title, sizeof(title), "Voxelscape  %.0f fps  nodes %d  pages %d",
                 a->fps, a->terrain.node_count, a->terrain.page_cap - a->terrain.free_count);
        glfwSetWindowTitle(a->win, title);
      }
    }
  }

  double total = vs_now() - start;
  printf("[frame] %d frames in %.2fs  (%.1f fps)  nodes=%d\n", frames_done, total,
         frames_done / (total > 0 ? total : 1), a->terrain.node_count);
  glfwTerminate();
  return 0;
}
