#!/bin/bash
# Draws the pictures in pictures/ from assembly.scad. Needs the STL files (./build.sh stl),
# and Python 3 with pillow for the sheet of single parts.
cd "$(dirname "$0")/.."
mkdir -p pictures
RUN=""; command -v xvfb-run >/dev/null && RUN="xvfb-run -a"
pic() {  # name, view, camera (centre x,y,z, tilt, 0, turn, distance)
  $RUN openscad -q -o "pictures/$1.png" --imgsize=1600,1600 --camera="$3" --projection=p \
    --colorscheme=Tomorrow -D "view=\"$2\"" assembly.scad
}
pic front        whole    0,0,92,80,0,22,680 &
pic back         whole    0,0,92,80,0,202,680 &
pic side         whole    0,0,92,86,0,90,680 &
pic exploded     exploded 0,10,95,75,0,35,980 &
wait
pic cut-seam     cut      0,0,95,82,0,180,650 &
pic cut-side     cut_side 0,0,95,86,0,270,650 &
pic inside       open     0,0,95,75,0,205,680 &
pic step1 step1 0,-12,52,68,0,200,340 &
wait
pic step2 step2 0,-10,62,68,0,200,380 &
pic step3 step3 0,-5,46,68,0,200,310 &
pic step4 step4 0,-5,100,75,0,200,620 &
pic step5 step5 0,15,52,68,0,20,340 &
wait
pic step6 step6 0,0,105,78,0,200,640 &
pic step7 step7 0,-10,-8,150,0,20,420 &
pic step8 step8 0,0,92,80,0,25,680 &
wait

# every printed part on its own, lying as it prints
tmp=$(mktemp -d)
part() {  # stl name, dark?
  $RUN openscad -q -o "$tmp/$1.png" --imgsize=800,800 --viewall --autocenter --camera=0,0,0,55,0,25,300 \
    --colorscheme=Tomorrow -D "name=\"$1\"" -D "dark=$2" tools/part.scad
}
n=0
for p in body_front:false body_back:false head_front:false head_back:false base:false arm:false \
         face_plate:true chest_plate:true neck_front:true shoulder_ring:true toe_clamp:true arm_cap:true \
         holder-screen_speaker_stack-clamp:true holder-screen_speaker_stack-speaker_cap:true \
         holder-matrix_frame-strap:true holder-mic_holder-lid:true; do
  part "${p%%:*}" "${p##*:}" &
  n=$((n+1)); [ $((n % 4)) = 0 ] && wait
done
wait
python3 tools/sheet.py "$tmp" pictures/parts.png \
  "body_front=Body, front" "body_back=Body, back" "head_front=Head, front" "head_back=Head, back" \
  "base=Base (upside down)" "arm=Arm (2)" "face_plate=Face plate" "chest_plate=Chest plate" \
  "neck_front=Neck half (2)" "shoulder_ring=Shoulder ring (2)" "toe_clamp=Toe clamp (6)" "arm_cap=Arm cap (2)" \
  "holder-screen_speaker_stack-clamp=Screen clamp" "holder-screen_speaker_stack-speaker_cap=Speaker cap" \
  "holder-matrix_frame-strap=Matrix strap" "holder-mic_holder-lid=Microphone lid"
rm -rf "$tmp"
echo "$(ls pictures | wc -l) pictures"
