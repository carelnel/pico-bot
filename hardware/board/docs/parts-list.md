# Parts list for the body board

Written by `tools/bom.py` from `tools/design.py`. Do not edit by hand.

| On the board | Qty | Value | What to buy |
|---|---|---|---|
| C1 | 1 | 100nF | 100 nF ceramic, 2.5 mm pitch, 16 V or more |
| C2 | 1 | 1nF | 1 nF ceramic, 2.5 mm pitch |
| C3 | 1 | 470uF 10V | Electrolytic 470 uF, 10 V or more, 8 mm wide, 3.5 mm pitch |
| C4 | 1 | 220uF 10V | Electrolytic 220 uF, 10 V or more, 6.3 mm wide, 2.5 mm pitch |
| C5 | 1 | 100nF | 100 nF ceramic, 2.5 mm pitch |
| C6 | 1 | 1uF | 1 uF ceramic (radial MLCC), 2.5 mm pitch, 10 V or more |
| D1 | 1 | 1N5819 | Schottky diode 1 A, DO-41 (1N5819, 1N5817) |
| D2 | 1 | 10V zener | Zener 10 V 0.5 W, DO-35 (BZX55C10, 1N5240B) |
| D3 | 1 | LED | 3 mm LED, any colour ("5 V is on") |
| F1 | 1 | 3A PTC | Resettable fuse, radial, 3 A hold / 6 A trip, 16 V or more, 5.1 mm pitch (Bourns MF-RG300, MF-R300, Littelfuse RUEF300) |
| J1 | 1 | SCREEN | JST XH 8-pin header + plug |
| J2 | 1 | SPEAKER | JST XH 2-pin header + plug |
| J3 | 1 | 5V IN | JST XH 4-pin header, straight (B4B-XH-A) + plug housing and crimps |
| J4 | 1 | MATRIX | JST XH 5-pin header + plug |
| J5 | 1 | MIC | JST XH 6-pin header + plug |
| J6 | 1 | PRESENCE | JST XH 3-pin header + plug |
| J7 | 1 | KNOB | JST XH 5-pin header + plug |
| J8 | 1 | TALK | 2-pin 2.54 mm pin header (optional) |
| J9 | 1 | ARM L | 3-pin 2.54 mm pin header |
| J10 | 1 | ARM R | 3-pin 2.54 mm pin header |
| Q1 Q2 | 2 | P-FET SO-8 | P-channel MOSFET, SO-8 (S S S G D D D D), 20 V or more, 35 mOhm or less at Vgs -4.5 V, gate +-20 V (Si4435DDY, IRF7416, FDS4435BZ, AO4435) |
| Q3 | 1 | 2N3906 | PNP transistor TO-92, E-B-C pin order (2N3906; BC557 has a different order, turn it round) |
| R1 R6 R7 R8 | 4 | 100k | Resistor, metal film, 0.25 W, axial (6.3 mm body), 100k |
| R2 | 1 | 20k 1% | Resistor, metal film, 0.25 W, axial (6.3 mm body), 20k 1% |
| R3 | 1 | 15k 1% | Resistor, metal film, 0.25 W, axial (6.3 mm body), 15k 1% |
| R4 | 1 | 3k3 | Resistor, metal film, 0.25 W, axial (6.3 mm body), 3k3 |
| R5 R9 | 2 | 1k | Resistor, metal film, 0.25 W, axial (6.3 mm body), 1k |
| U1 | 1 | FireBeetle 2 ESP32-S3 | DFRobot DFR0975 + 1x18 and 1x14 female header strips, 2.54 mm, 8.5 mm tall |
| U2 | 1 | 74AHCT125 | 74AHCT125 in DIP-14 (SN74AHCT125N). 74HCT125 also works. Solder it in, or use a low socket. |
| U3 | 1 | TL431 | TL431 in TO-92 (pins Ref, Anode, Cathode with the flat side facing you) |
| U4 | 1 | MAX98357A | MAX98357A breakout (Adafruit 3006 or a copy with the same 7-pin row) + 1x7 female header strip |
