#define GL_GLEXT_PROTOTYPES 1
#include <GL/glcorearb.h>
#include <GLFW/glfw3.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

static void err(int code, const char* msg) { fprintf(stderr, "GLFW error %d: %s\n", code, msg); }

int main(void) {
  glfwSetErrorCallback(err);
  if (!glfwInit()) { fprintf(stderr, "glfwInit failed\n"); return 1; }
  glfwWindowHint(GLFW_CONTEXT_VERSION_MAJOR, 4);
  glfwWindowHint(GLFW_CONTEXT_VERSION_MINOR, 6);
  glfwWindowHint(GLFW_OPENGL_PROFILE, GLFW_OPENGL_CORE_PROFILE);
  glfwWindowHint(GLFW_VISIBLE, GLFW_FALSE);
  GLFWwindow* w = glfwCreateWindow(1280, 720, "gltest", NULL, NULL);
  if (!w) { fprintf(stderr, "window failed\n"); glfwTerminate(); return 1; }
  glfwMakeContextCurrent(w);
  printf("GL_VERSION  : %s\n", glGetString(GL_VERSION));
  printf("GL_RENDERER : %s\n", glGetString(GL_RENDERER));
  printf("GL_VENDOR   : %s\n", glGetString(GL_VENDOR));
  printf("GLSL        : %s\n", glGetString(GL_SHADING_LANGUAGE_VERSION));
  GLint n = 0; glGetIntegerv(GL_NUM_EXTENSIONS, &n);
  printf("extensions  : %d\n", n);
  const char* want[] = {"GL_NV_mesh_shader","GL_ARB_bindless_texture","GL_NV_shader_buffer_load","GL_ARB_compute_shader","GL_ARB_multi_draw_indirect","GL_ARB_direct_state_access","GL_ARB_texture_filter_anisotropic","GL_NV_conservative_raster","GL_ARB_conservative_depth","GL_ARB_shader_storage_buffer_object","GL_ARB_sparse_texture","GL_NV_gpu_shader5","GL_EXT_shader_image_load_formatted","GL_NV_clip_space_w_scaling","GL_ARB_geometry_shader4","GL_NV_geometry_shader_passthrough","GL_ARB_sample_shading","GL_ARB_seamless_cubemap_per_texture","GL_ARB_shader_ballot","GL_ARB_gpu_shader_int64","GL_ARB_shader_clock"};
  for (unsigned i=0;i<sizeof(want)/sizeof(*want);i++) {
    int found=0; for (GLint j=0;j<n;j++) if (!strcmp((const char*)glGetStringi(GL_EXTENSIONS,j), want[i])) { found=1; break; }
    printf("  %-42s %s\n", want[i], found?"YES":"no");
  }
  GLint maxSSBO=0,maxTex=0,maxUniform=0; glGetIntegerv(GL_MAX_SHADER_STORAGE_BLOCK_SIZE,&maxSSBO); glGetIntegerv(GL_MAX_TEXTURE_SIZE,&maxTex); glGetIntegerv(GL_MAX_UNIFORM_BLOCK_SIZE,&maxUniform);
  printf("maxSSBO=%d maxTex=%d maxUBO=%d\n", maxSSBO, maxTex, maxUniform);
  glfwTerminate();
  return 0;
}
