# Body check report

Written by `tools/check.py`. Sizes are millimetres.

## 1. Parts on the bed

| Part | Size on the bed | Height | Plastic | Closed solid |
|---|---|---|---|---|
| body_front | 100 x 102 | 32 | 50.4 cm3 | yes |
| body_back | 100 x 102 | 30 | 52.1 cm3 | yes |
| head_front | 100 x 92 | 25 | 32.6 cm3 | yes |
| head_back | 100 x 92 | 23 | 37.2 cm3 | yes |
| face_plate | 70 x 70 | 5 | 10.7 cm3 | yes |
| chest_plate | 54 x 54 | 21 | 6.1 cm3 | yes |
| neck_front | 30 x 18 | 13 | 3.3 cm3 | yes |
| neck_back | 30 x 18 | 13 | 3.3 cm3 | yes |
| arm | 24 x 79 | 14 | 17.5 cm3 | yes |
| shoulder_ring | 26 x 26 | 4 | 1.6 cm3 | yes |
| arm_cap | 8 x 8 | 5 | 0.1 cm3 | yes |
| toe_clamp | 12 x 8 | 7 | 0.3 cm3 | yes |
| base | 126 x 94 | 16 | 47.1 cm3 | yes |

## 2. Overhangs

Surfaces that face down more steeply than 45 degrees and do not lie on the bed. A flat ceiling is a
bridge: fine up to 16 mm between its supports. Small spots under 3 mm2 are left out.

| Part | Where (x, y, z of the middle) | Area | Shortest span | Verdict |
|---|---|---|---|---|
| body_front | 30, 3, 27 | 14 mm2 | 2.0 | ok, short |
| body_front | -30, 3, 27 | 14 mm2 | 2.0 | ok, short |
| body_back | -40, 95, 26 | 23 mm2 | 6.4 | ok, bridge |
| body_back | 40, 95, 26 | 23 mm2 | 6.4 | ok, bridge |
| body_back | -30, 3, 27 | 14 mm2 | 2.0 | ok, short |
| body_back | 30, 3, 27 | 14 mm2 | 2.0 | ok, short |
| body_back | -49, 30, 25 | 31 mm2 | 2.4 | ok, short |
| head_front | none | | | ok |
| head_back | -38, 12, 19 | 23 mm2 | 6.4 | ok, bridge |
| head_back | -38, 80, 19 | 23 mm2 | 6.4 | ok, bridge |
| head_back | 38, 12, 19 | 23 mm2 | 6.4 | ok, bridge |
| head_back | 38, 80, 19 | 23 mm2 | 6.4 | ok, bridge |
| face_plate | none | | | ok |
| chest_plate | none | | | ok |
| neck_front | 0, 4, 8 | 183 mm2 | 10.0 | ok, bridge |
| neck_back | 0, 4, 8 | 183 mm2 | 10.0 | ok, bridge |
| arm | 0, -8, 2 | 116 mm2 | 7.6 | ok, bridge |
| shoulder_ring | none | | | ok |
| arm_cap | none | | | ok |
| toe_clamp | none | | | ok |
| base | 0, -35, 11 | 15 mm2 | 2.4 | ok, short |

## 3. Wall thickness

Measured at 6000 random spots per part, straight through the plastic. Sharp edges and the tips of
chamfers always measure thin, so the table gives the share of spots under 0.8 mm as well as the thinnest.

| Part | Thinnest | Typical wall | Spots under 0.8 mm |
|---|---|---|---|
| body_front | 0.80 | 2.4 | 0.0 % |
| body_back | 0.95 | 2.4 | 0.0 % |
| head_front | 0.80 | 2.4 | 0.0 % |
| head_back | 0.95 | 2.4 | 0.0 % |
| face_plate | 0.60 | 3.4 | 0.4 % |
| chest_plate | 0.80 | 1.6 | 0.0 % |
| neck_front | 2.50 | 5.0 | 0.0 % |
| neck_back | 2.50 | 5.0 | 0.0 % |
| arm | 0.14 | 12.4 | 0.1 % |
| shoulder_ring | 1.30 | 3.8 | 0.0 % |
| arm_cap | 1.00 | 5.0 | 0.0 % |
| toe_clamp | 2.00 | 4.0 | 0.0 % |
| base | 1.39 | 2.4 | 0.0 % |

## 4. Collisions

25 printed parts and 13 bought parts standing in place, every pair tested (703 pairs).

No two parts overlap.

Tightest gaps between parts that do not touch (under 2.5 mm):

| Part | Part | Gap |
|---|---|---|
| body_back | ring_l | 0.10 |
| body_back | ring_r | 0.10 |
| body_front | ring_l | 0.10 |
| body_front | ring_r | 0.10 |
| body_back | neck_back | 0.15 |
| body_back | neck_front | 0.15 |
| body_front | neck_back | 0.15 |
| body_front | neck_front | 0.15 |
| head_back | neck_back | 0.15 |
| head_back | neck_front | 0.15 |
| head_front | neck_back | 0.15 |
| head_front | neck_front | 0.15 |
| body_back | servo_l | 0.20 |
| body_back | servo_r | 0.20 |
| body_front | servo_l | 0.20 |
| body_front | servo_r | 0.20 |
| ring_l | servo_l | 0.30 |
| ring_r | servo_r | 0.30 |
| chest_plate | matrix | 0.30 |
| arm_l | ring_l | 0.50 |
| arm_r | ring_r | 0.50 |
| ring_l | horn_l | 0.50 |
| ring_r | horn_r | 0.50 |
| screen_clamp | screen_plug | 0.80 |
| speaker_cap | screen_plug | 0.80 |

Both arms turned through a full circle in 10 degree steps: nothing touched.

## 5. Keep-clear zones

- Antenna: 8 mm of air in front of and around the FireBeetle's antenna holds no metal part: ok.
  Nearest metal to the antenna itself: servo_l, 24 mm away.
- Plugs: 7 mm above every plug on the board is free for the wires to bend: ok.
- USB-C: a plug 12.4 x 6.5 mm thick reaches the FireBeetle through the side opening once the arm on that side is turned to point forwards: ok.

## Result

All checks passed.
