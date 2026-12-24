#!/bin/bash
# Exports every part of the body as STL into stl/, ready to print, then runs the checks and
# draws the pictures. Needs OpenSCAD on the PATH. The checks need Python 3 with the packages
# numpy, trimesh and manifold3d (pip install numpy trimesh manifold3d); the pictures need
# xvfb-run on a machine without a screen. Use "./build.sh stl" to export the STL files only.
set -e
cd "$(dirname "$0")"
mkdir -p stl
val() { sed -n "s/^$1 *= *\([^;]*\);.*/\1/p" sizes.scad | head -1; }

jobs=()
own() { jobs+=("openscad -q -o stl/$1.stl -D 'part=\"$1\"' body.scad"); }
# a holder from ../mounts, made with the sizes from sizes.scad: file, part, name=value ...
holder() {
  local f=$1 p=$2; shift 2
  local d=""; for kv in "$@"; do d="$d -D $kv"; done
  jobs+=("openscad -q -o stl/holder-$f-$p.stl -D 'part=\"$p\"' $d ../mounts/$f.scad")
}
for p in body_front body_back head_front head_back face_plate chest_plate neck_front neck_back \
         arm shoulder_ring arm_cap toe_clamp base fit_test; do own $p; done
SCR="window_d=$(val scr_window_d) glass_d=$(val scr_glass_d) glass_h=$(val scr_glass_h) pcb_w=$(val scr_pcb_w)
     pcb_h=$(val scr_pcb_h) pcb_r=$(val scr_pcb_r) pcb_t=$(val scr_pcb_t) glass_offset=$(val scr_glass_offset)
     cable_w=$(val scr_cable_w) speaker_d=$(val spk_d) speaker_h=$(val spk_h) tol=$(val tol)"
holder screen_speaker_stack clamp $SCR
holder screen_speaker_stack speaker_cap $SCR
MX="block_w=$(val mx_block_w) block_h=$(val mx_block_h) block_z=$(val mx_block_z) module_z=$(val mx_module_z) tol=$(val tol)"
holder matrix_frame strap $MX
holder matrix_frame diffuser $MX
holder mic_holder lid board_d=$(val mic_d)
holder cable_clips clip
holder cable_clips comb

printf '%s\n' "${jobs[@]}" | xargs -P "$(nproc)" -d '\n' -n 1 sh -c
echo "$(ls stl/*.stl | wc -l) STL files in stl/"
[ "$1" = "stl" ] && exit 0

python3 tools/check.py
tools/pictures.sh
