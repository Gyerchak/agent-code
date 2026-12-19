# Run from the repository root with make -f native/Makefile
OPTIMIZE ?= -O3
FLAGS = $(CXXFLAGS) $(OPTIMIZE) -std=c++23 -fvisibility=hidden -pthread
NODE_INCLUDE ?= $(shell node -p "require('path').resolve(process.execPath, '../../include/node')")
.PHONY: all desktop core
all: core desktop
core: dist/acode dist/transcripts.node
desktop: dist/acode-app

dist:
	mkdir -p $@

dist/transcripts.node: native/transcripts.cpp native/spend.hpp native/Makefile | dist
	$(CXX) $(FLAGS) -I"$(NODE_INCLUDE)" -fPIC -shared $< -o $@.tmp $$(pkg-config --cflags --libs yyjson)
	mv $@.tmp $@

dist/acode-app: native/desktop.cpp native/Makefile | dist
	$(CXX) $(FLAGS) $< -o $@.tmp $$(pkg-config --cflags --libs gtk+-3.0 vte-2.91)
	mv $@.tmp $@

dist/acode: native/launcher.cpp native/Makefile | dist
	$(CXX) $(FLAGS) $< -o $@.tmp
	node -e 'if (+process.versions.node.split(".")[0] < 26) throw Error("Node 26 or newer required"); console.log(process.execPath)' > dist/runtime.path.tmp
	mv dist/runtime.path.tmp dist/runtime.path
	mv $@.tmp $@
