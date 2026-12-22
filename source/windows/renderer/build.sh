#!/usr/bin/env bash
set -e

source_dir=$(cygpath -m "$1")
build_dir=$(cygpath -m "$2")
prefix_flag="-ffile-prefix-map=$source_dir=."
cmake -S "$source_dir" -B "$build_dir" -G Ninja -DCMAKE_BUILD_TYPE=Release -DUSE_DNS_SD=OFF -DNO_MARCH_NATIVE=ON \
  "-DCMAKE_C_FLAGS=\"$prefix_flag\"" "-DCMAKE_CXX_FLAGS=\"$prefix_flag\""
cmake --build "$build_dir" --parallel 6
