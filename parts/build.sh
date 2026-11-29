#!/bin/sh
# Concatenate the source parts into the single deliverable file.
cd "$(dirname "$0")" && cat p01_head.html p02_core.js p03_galaxy.js p04_nebula.js p05a_sysmat.js p05b_sysbuild.js p06_fx.js p07_collision.js p08_camera.js p09a_ui.js p09b_main.js > ../infinite-galaxy.html
