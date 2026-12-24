#!/bin/bash
# Exports every holder as STL into stl/ and a picture of each into preview/.
# Needs OpenSCAD on the PATH (and xvfb-run on a machine without a screen).
set -e
cd "$(dirname "$0")"
mkdir -p stl preview
CAM=""
RUN=""; command -v xvfb-run >/dev/null && RUN="xvfb-run -a"
one() {  # file, part
  openscad -q -o "stl/$1-$2.stl" -D "part=\"$2\"" "$1.scad"
}
pic() {  # file, part
  $RUN openscad -q -o "preview/$1.png" --imgsize=1200,800 $CAM --viewall --autocenter --render \
    --colorscheme=Tomorrow -D "part=\"$2\"" "$1.scad"
}
one board_tray tray;            one board_tray posts;          one board_tray gauge
one screen_speaker_stack bezel; one screen_speaker_stack clamp; one screen_speaker_stack speaker_cap
one screen_speaker_stack gauge
one matrix_frame frame;         one matrix_frame strap;        one matrix_frame diffuser; one matrix_frame gauge
one mic_holder cup;             one mic_holder lid;            one mic_holder gauge
one servo_bracket bracket;      one servo_bracket gauge
one presence_cradle cradle;     one presence_cradle gauge
one knob_bracket bracket;       one knob_bracket gauge
one cable_clips clip;           one cable_clips saddle;        one cable_clips comb
pic board_tray tray;  pic screen_speaker_stack all;  pic matrix_frame all;  pic mic_holder all
pic presence_cradle cradle;  pic cable_clips all
CAM="--camera=0,0,0,50,0,150,0"
pic servo_bracket bracket;  pic knob_bracket bracket
ls stl | wc -l
