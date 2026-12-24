#!/bin/bash
# Rebuilds the whole board from tools/design.py and checks it.
#
#   tools/build.sh            every step
#   tools/build.sh gen        schematic, footprints, placed board, autorouter input
#   tools/build.sh route      run the Freerouting autorouter (needs FREEROUTING_JAR and Java)
#   tools/build.sh finish     import the routing, fill the ground, run every check
#   tools/build.sh export     manufacturing files into fab/, drawings into docs/
#
# Needs KiCad 9 (kicad-cli, and python3 with the pcbnew module). The routing that was checked is
# kept in routing/pico-bot-board.ses, so Freerouting is only needed after you move parts:
#   FREEROUTING_JAR=/path/to/freerouting-1.9.0.jar tools/build.sh
set -e
cd "$(dirname "$0")/.."
NAME=pico-bot-board
STEPS="${*:-gen route finish export}"
mkdir -p build

for step in $STEPS; do
  case "$step" in
  gen)
    python3 tools/gen_sch.py
    python3 tools/gen_fp.py
    kicad-cli sch export netlist --format kicadsexpr -o build/netlist.net $NAME.kicad_sch >/dev/null
    python3 tools/gen_pcb.py place
    ;;
  route)
    if [ -n "$FREEROUTING_JAR" ]; then
      RUN=""; command -v xvfb-run >/dev/null && RUN="xvfb-run -a"
      (cd build && $RUN java -jar "$FREEROUTING_JAR" -de board.dsn -do routed.ses -mp 20 -da 2>&1 | grep -E "completed|Saving" || true)
      mv build/routed.ses build/board.ses
      cp build/board.ses routing/$NAME.ses
    else
      echo "route: FREEROUTING_JAR is not set, using the saved routing/$NAME.ses"
      cp routing/$NAME.ses build/board.ses
    fi
    ;;
  finish)
    python3 tools/gen_pcb.py finish
    kicad-cli sch erc --severity-all --exit-code-violations -o build/erc.rpt $NAME.kicad_sch
    kicad-cli pcb drc --schematic-parity --severity-all --exit-code-violations -o build/drc.rpt $NAME.kicad_pcb
    python3 tools/check.py > build/check.txt || { cat build/check.txt; exit 1; }
    tail -1 build/check.txt
    ;;
  export)
    mkdir -p fab docs
    GERB=$(mktemp -d build/gerbers.XXXXXX)
    kicad-cli pcb export gerbers -o $GERB/ --no-protel-ext --subtract-soldermask \
      -l F.Cu,B.Cu,F.SilkS,B.SilkS,F.Mask,B.Mask,Edge.Cuts $NAME.kicad_pcb >/dev/null
    kicad-cli pcb export drill -o $GERB/ --format excellon --excellon-separate-th $NAME.kicad_pcb >/dev/null
    (cd $GERB && zip -q -X gerbers.zip *.gbr *.drl)
    mv -f $GERB/gerbers.zip fab/$NAME-gerbers.zip
    kicad-cli pcb export pos -o fab/$NAME-positions.csv --format csv --units mm --side both $NAME.kicad_pcb >/dev/null
    python3 tools/bom.py
    kicad-cli sch export pdf -o docs/schematic.pdf $NAME.kicad_sch >/dev/null
    kicad-cli pcb export pdf -o docs/board-top.pdf --mode-single -l F.Cu,F.SilkS,Edge.Cuts $NAME.kicad_pcb >/dev/null
    kicad-cli pcb export pdf -o docs/board-bottom.pdf --mode-single --mirror -l B.Cu,B.SilkS,Edge.Cuts $NAME.kicad_pcb >/dev/null
    kicad-cli pcb export pdf -o docs/board-placement.pdf --mode-single -l F.Fab,F.SilkS,Edge.Cuts $NAME.kicad_pcb >/dev/null
    kicad-cli pcb export step -o docs/$NAME.step --subst-models --force $NAME.kicad_pcb >/dev/null 2>&1 \
      || echo "export: no STEP file (3D models not installed)"
    kicad-cli pcb render -o docs/board-3d.png --side top --quality basic -w 1600 -h 1000 $NAME.kicad_pcb >/dev/null 2>&1 \
      || echo "export: no 3D picture"
    ls fab docs
    ;;
  *) echo "unknown step: $step"; exit 2 ;;
  esac
done
