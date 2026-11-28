# Voxelscape native engine
# Requires: gcc, libglfw3, libGL, zlib  (all present on this machine)
CC      ?= gcc
CFLAGS  ?= -O2 -g -Wall -Wextra -Wno-unused-parameter -Wno-missing-field-initializers
INC     := -Iinclude -Isrc
# glvnd exposes GL through libGL.so.1; link the versioned sonames directly so
# no -devel package is needed.
LDFLAGS := -l:libglfw.so.3 -l:libGL.so.1 -lz -lm -lpthread
SRC     := src/main.c src/gl.c src/noise.c src/terrain.c src/foliage.c src/render.c
OBJ     := $(SRC:.c=.o)
DEP     := $(OBJ:.o=.d)
BIN     := voxelscape

.PHONY: all clean run

all: $(BIN)

$(BIN): $(OBJ)
	$(CC) -o $@ $(OBJ) $(LDFLAGS)

%.o: %.c
	$(CC) $(CFLAGS) $(INC) -MMD -MP -c $< -o $@

run: $(BIN)
	./$(BIN)

clean:
	rm -f $(OBJ) $(DEP) $(BIN)

-include $(DEP)
