/* Thin OpenGL 4.6 helpers. */
#ifndef VS_GL_H
#define VS_GL_H

#define GL_GLEXT_PROTOTYPES 1
#include <GL/glcorearb.h>
#include "core.h"

typedef struct {
  GLuint id;
  GLint  loc_cache[64];
  char   name_cache[64][48];
  int    cache_count;
} vs_program;

/* Compile a program from files. `defines` may be NULL. Returns 0 on failure. */
GLuint vs_shader_program(const char* vs_path, const char* fs_path, const char* defines);
GLuint vs_shader_program3(const char* vs_path, const char* gs_path, const char* fs_path, const char* defines);
GLuint vs_compute_program(const char* cs_path, const char* defines);
GLint  vs_uniform(GLuint prog, const char* name);

GLuint vs_texture_2d(int w, int h, GLenum internal, GLenum format, GLenum type, const void* data, GLenum filter, GLenum wrap);
GLuint vs_texture_2d_mips(int w, int h, GLenum internal, GLenum format, GLenum type, const void* data, GLenum filter, GLenum wrap);
GLuint vs_texture_array(int w, int h, int layers, GLenum internal, GLenum format, GLenum type, const void* data, GLenum filter, GLenum wrap);
void   vs_texture_free(GLuint* tex);

GLuint vs_fbo(void);
void   vs_fbo_attach_color(GLuint fbo, GLuint tex, int index);
void   vs_fbo_attach_depth(GLuint fbo, GLuint tex);

/* Persistent-mapped buffer. */
typedef struct {
  GLuint  id;
  size_t  size;
  void*   map;
  GLbitfield flags;
} vs_buffer;

bool vs_buffer_create(vs_buffer* b, size_t size, GLbitfield flags);
void vs_buffer_destroy(vs_buffer* b);

/* Image output. */
bool vs_write_png(const char* path, int w, int h, const uint8_t* rgba /* w*h*4, top-down */);
bool vs_write_bmp(const char* path, int w, int h, const uint8_t* rgba);

void vs_set_shader_dir(const char* dir);
double vs_now(void);
char* vs_read_file(const char* path, size_t* out_size);

#endif
