"""The pico-bot body board, written down once.

Every part, which net each of its pins is on, where it sits on the schematic sheet and where it
sits on the board. gen_sch.py, gen_pcb.py and check.py all read this file, so the schematic, the
board and the checks can't drift apart. Change a value here and run tools/build.sh.

Units are millimetres. Board coordinates start at the top left corner of the board, x to the
right, y down, seen from the parts side.
"""

# ---------------------------------------------------------------------------------------------
# Board outline and the FireBeetle's place on it
# ---------------------------------------------------------------------------------------------
BOARD_W = 88.0
BOARD_H = 48.0
CORNER_R = 3.0
HOLE_INSET = 3.5  # M3 mounting holes, centre to both edges

# DFRobot FireBeetle 2 ESP32-S3 (DFR0975). 25.4 x 60 mm, two rows of 2.54 mm pins.
# The three pin-row numbers were measured off DFRobot's dimension drawing V1.3 (see hardware/README.md).
FB_LEN = 60.0
FB_WID = 25.4
FB_ROW_SPACING = 22.86   # DFRobot drawing V1.3: centre to centre between the two pin rows (check on your board)
FB_L1_FROM_USB_EDGE = 11.62  # DFRobot drawing V1.3: USB-C edge of the board to the centre of its RST pin
FB_R1_PIN_OFFSET = 4       # DFRobot drawing V1.3: VCC sits 4 pin steps further from USB than RST
FB_USB_EDGE_X = -2.62      # the FireBeetle's USB-C end hangs 2.62 mm over the board's left edge (room for the plug)
FB_CENTRE_Y = BOARD_H / 2

# The 18-pin row (RST ... RX) and the 14-pin row (VCC ... D10), each from the USB-C end.
# (GPIO number or None, name printed on the FireBeetle)
FB_LEFT = [
    (None, 'RST'), (None, '3V3'), (None, 'NC'), (None, 'GND'), (None, 'NC'),
    (17, 'SCK'), (15, 'MOSI'), (16, 'MISO'), (2, 'SCL'), (1, 'SDA'), (0, 'D9'), (9, 'D7'),
    (18, 'D6'), (7, 'D5'), (38, 'D3'), (3, 'D2'), (43, 'TX'), (44, 'RX'),
]
FB_RIGHT = [
    (None, 'VCC'), (None, 'D+'), (None, 'D-'), (47, 'D14'), (11, 'A5'), (10, 'A4'), (8, 'A3'),
    (6, 'A2'), (5, 'A1'), (4, 'A0'), (21, 'D13'), (12, 'D12'), (13, 'D11'), (14, 'D10'),
]

# Which firmware pin (the keys of shared/boards.ts) each GPIO net carries.
GPIO_NET = {
    17: 'LCD_SCK', 15: 'LCD_MOSI', 18: 'LCD_CS', 3: 'LCD_DC', 38: 'LCD_RST', 21: 'LCD_BL',
    12: 'MX_CLK', 11: 'MX_DIN', 10: 'MX_CS',
    13: 'MIC_SCK', 14: 'MIC_WS', 16: 'MIC_SD',
    9: 'AMP_BCLK', 4: 'AMP_LRC', 5: 'AMP_DIN',
    7: 'SERVO_L', 8: 'SERVO_R',
    1: 'PRESENCE', 6: 'ENC_CLK', 47: 'ENC_DT', 2: 'ENC_SW',
    0: 'TALK',
}
FIRMWARE_KEY = {
    'LCD_SCK': 'lcd_sck', 'LCD_MOSI': 'lcd_mosi', 'LCD_CS': 'lcd_cs', 'LCD_DC': 'lcd_dc',
    'LCD_RST': 'lcd_rst', 'LCD_BL': 'lcd_bl', 'MX_CLK': 'mx_clk', 'MX_DIN': 'mx_din',
    'MX_CS': 'mx_cs', 'MIC_SCK': 'mic_sck', 'MIC_WS': 'mic_ws', 'MIC_SD': 'mic_sd',
    'AMP_BCLK': 'amp_bclk', 'AMP_LRC': 'amp_lrc', 'AMP_DIN': 'amp_din', 'SERVO_L': 'servo_left',
    'SERVO_R': 'servo_right', 'PRESENCE': 'presence_pin', 'ENC_CLK': 'enc_clk',
    'ENC_DT': 'enc_dt', 'ENC_SW': 'enc_sw', 'TALK': 'talk_button',
}
# Where each firmware signal has to end up: (part, pin). check.py follows the net to here.
SIGNAL_ENDS = {
    'LCD_SCK': ('J1', '3'), 'LCD_MOSI': ('J1', '4'), 'LCD_DC': ('J1', '5'), 'LCD_CS': ('J1', '6'),
    'LCD_RST': ('J1', '7'), 'LCD_BL': ('J1', '8'),
    'MX_DIN': ('U2', '2'), 'MX_CLK': ('U2', '5'), 'MX_CS': ('U2', '9'),
    'MIC_SCK': ('J5', '3'), 'MIC_WS': ('J5', '4'), 'MIC_SD': ('J5', '5'),
    'AMP_LRC': ('U4', '1'), 'AMP_BCLK': ('U4', '2'), 'AMP_DIN': ('U4', '3'),
    'SERVO_L': ('J9', '3'), 'SERVO_R': ('J10', '3'),
    'PRESENCE': ('J6', '3'), 'ENC_SW': ('J7', '3'), 'ENC_DT': ('J7', '4'), 'ENC_CLK': ('J7', '5'),
    'TALK': ('J8', '1'),
}

POWER_NETS = ('GND', '+5V', '+3V3')

# Track widths in mm by net, for the branches the autorouter draws. Anything not listed is a 0.3 mm
# signal track. The paths that carry the full supply current are drawn by hand in POWER_TRACKS.
NET_CLASS = {
    'VIN': 'PowerIn', 'VFUSE': 'PowerIn', 'VMID': 'PowerIn',
    '+5V': 'Power', 'GND': 'Power', 'SPK_P': 'Speaker', 'SPK_N': 'Speaker',
    '+3V3': 'Power3V3', 'FB_VCC': 'Power3V3',
}
CLASS_WIDTH = {'Default': 0.3, 'PowerIn': 0.5, 'Power': 0.8, 'Speaker': 0.8, 'Power3V3': 0.6}
CLASS_CLEARANCE = {'Default': 0.2, 'PowerIn': 0.25, 'Power': 0.25, 'Speaker': 0.25, 'Power3V3': 0.2}

# ---------------------------------------------------------------------------------------------
# Symbols drawn for this project (boxes with named pins). (number, name, electrical type)
# ---------------------------------------------------------------------------------------------


def _fb_pin(side, i, gpio, name):
    num = '%s%d' % (side, i + 1)
    if name in ('NC', 'D+', 'D-', 'TX', 'RX'):
        kind = 'no_connect' if name == 'NC' else 'bidirectional'
    elif name == '3V3':
        kind = 'power_out'
    elif name in ('VCC', 'GND'):
        kind = 'power_in'
    elif name == 'RST':
        kind = 'input'
    else:
        kind = 'bidirectional'
    label = name if gpio is None else 'IO%d / %s' % (gpio, name)
    return (num, label, kind)


CUSTOM_SYMBOLS = {
    'FireBeetle2_ESP32S3': dict(
        ref='U', width=40.64, desc='DFRobot FireBeetle 2 ESP32-S3 (DFR0975) in two socket strips',
        left=[_fb_pin('L', i, g, n) for i, (g, n) in enumerate(FB_LEFT)],
        right=[_fb_pin('R', i, g, n) for i, (g, n) in enumerate(FB_RIGHT)],
    ),
    'MAX98357A_Breakout': dict(
        ref='U', width=22.86, desc='MAX98357A I2S amplifier breakout, Adafruit 3006 layout',
        left=[('1', 'LRC', 'input'), ('2', 'BCLK', 'input'), ('3', 'DIN', 'input'),
              ('4', 'GAIN', 'passive'), ('5', 'SD', 'passive'), ('6', 'GND', 'power_in'),
              ('7', 'VIN', 'power_in')],
        right=[('8', 'SPK-', 'passive'), ('9', 'SPK+', 'passive')],
    ),
    'Conn_Power': dict(ref='J', width=12.7, desc='5 V in from the base, JST-XH 4',
                       right=[('1', '5V', 'passive'), ('2', '5V', 'passive'), ('3', 'GND', 'passive'), ('4', 'GND', 'passive')]),
    'Conn_Screen': dict(ref='J', width=12.7, desc='Round screen (GC9A01), JST-XH 8',
                        left=[('1', '3V3', 'passive'), ('2', 'GND', 'passive'), ('3', 'SCL', 'passive'), ('4', 'SDA', 'passive'),
                              ('5', 'DC', 'passive'), ('6', 'CS', 'passive'), ('7', 'RST', 'passive'), ('8', 'BL', 'passive')]),
    'Conn_Speaker': dict(ref='J', width=12.7, desc='Speaker, JST-XH 2',
                         left=[('1', 'SPK+', 'passive'), ('2', 'SPK-', 'passive')]),
    'Conn_Matrix': dict(ref='J', width=12.7, desc='Chest matrix (MAX7219 module), JST-XH 5',
                        left=[('1', 'VCC', 'passive'), ('2', 'GND', 'passive'), ('3', 'DIN', 'passive'), ('4', 'CS', 'passive'), ('5', 'CLK', 'passive')]),
    'Conn_Mic': dict(ref='J', width=12.7, desc='Microphone (INMP441), JST-XH 6',
                     left=[('1', 'VDD', 'passive'), ('2', 'GND', 'passive'), ('3', 'SCK', 'passive'), ('4', 'WS', 'passive'),
                           ('5', 'SD', 'passive'), ('6', 'L/R', 'passive')]),
    'Conn_Presence': dict(ref='J', width=12.7, desc='Presence sensor (RD-04), JST-XH 3',
                          left=[('1', '3V3', 'passive'), ('2', 'GND', 'passive'), ('3', 'OUT', 'passive')]),
    'Conn_Knob': dict(ref='J', width=12.7, desc='Volume knob (KY-040), JST-XH 5',
                      left=[('1', '+', 'passive'), ('2', 'GND', 'passive'), ('3', 'SW', 'passive'), ('4', 'DT', 'passive'), ('5', 'CLK', 'passive')]),
    'Conn_Talk': dict(ref='J', width=12.7, desc='Optional talk button, 2-pin header',
                      left=[('1', 'IO0', 'passive'), ('2', 'GND', 'passive')]),
    'Conn_Servo': dict(ref='J', width=12.7, desc='Arm servo, 3-pin header',
                       left=[('1', 'GND', 'passive'), ('2', '5V', 'passive'), ('3', 'SIG', 'passive')]),
}

# ---------------------------------------------------------------------------------------------
# Parts
# ---------------------------------------------------------------------------------------------
XH = 'Connector_JST:JST_XH_B%dB-XH-A_1x%02d_P2.50mm_Vertical'
R_FP = 'Resistor_THT:R_Axial_DIN0207_L6.3mm_D2.5mm_P7.62mm_Horizontal'
C_FP = 'Capacitor_THT:C_Disc_D3.4mm_W2.1mm_P2.50mm'
TO92 = 'Package_TO_SOT_THT:TO-92_Inline_Wide'
SOIC8 = 'Package_SO:SOIC-8_3.9x4.9mm_P1.27mm'

PARTS = []


def part(ref, value, sym, fp, pins, sch, pcb, **kw):
    """sch = (x, y, rotation) on the sheet, or {unit: (x, y, rotation)} for a part drawn in units.
    pcb = (x, y, rotation) of the footprint's own origin on the board."""
    d = dict(ref=ref, value=value, sym=sym, fp=fp, pins=pins, sch=sch, pcb=pcb)
    d.update(kw)
    PARTS.append(d)


fb_pins = {}
for side, row in (('L', FB_LEFT), ('R', FB_RIGHT)):
    for i, (gpio, name) in enumerate(row):
        num = '%s%d' % (side, i + 1)
        if gpio is not None and gpio in GPIO_NET:
            fb_pins[num] = GPIO_NET[gpio]
        elif name == '3V3':
            fb_pins[num] = '+3V3'
        elif name == 'GND':
            fb_pins[num] = 'GND'
        elif name == 'VCC':
            fb_pins[num] = 'FB_VCC'
        else:
            fb_pins[num] = None  # left free: RST, NC, USB D+/D-, TX, RX

FB_L1_X = FB_USB_EDGE_X + FB_L1_FROM_USB_EDGE
FB_L_Y = FB_CENTRE_Y + FB_ROW_SPACING / 2
FB_R_Y = FB_CENTRE_Y - FB_ROW_SPACING / 2

# --- the controller ---------------------------------------------------------------------------
part('U1', 'FireBeetle 2 ESP32-S3', 'picobot:FireBeetle2_ESP32S3', 'picobot:FireBeetle2_ESP32S3_Sockets',
     fb_pins, (200.66, 165.1, 0), (FB_L1_X, FB_L_Y, 0),
     buy='DFRobot DFR0975 + 1x18 and 1x14 female header strips, 2.54 mm, 8.5 mm tall', qty_note='the board you have')

# --- power in and protection ------------------------------------------------------------------
part('J3', '5V IN', 'picobot:Conn_Power', XH % (4, 4), {'1': 'VIN', '2': 'VIN', '3': 'GND', '4': 'GND'},
     (30.48, 55.88, 0), (61.5, 43.6, 0), buy='JST XH 4-pin header, straight (B4B-XH-A) + plug housing and crimps')
part('F1', '3A PTC', 'Device:Polyfuse', 'Fuse:Fuse_Bourns_MF-RG300', {'1': 'VIN', '2': 'VFUSE'},
     (53.34, 50.8, 90), (62.0, 36.6, 0),
     buy='Resettable fuse, radial, 3 A hold / 6 A trip, 16 V or more, 5.1 mm pitch (Bourns MF-RG300, MF-R300, Littelfuse RUEF300)')
part('Q1', 'P-FET SO-8', 'Transistor_FET:IRF7404', SOIC8,
     {'1': 'VMID', '2': 'VMID', '3': 'VMID', '4': 'GATE', '5': 'VFUSE', '6': 'VFUSE', '7': 'VFUSE', '8': 'VFUSE'},
     (71.12, 53.34, 90), (73.0, 36.4, 180), text={'Reference': (-2.54, -8.89, 'left'), 'Value': (-2.54, -6.35, 'left')},
     buy='P-channel MOSFET, SO-8 (S S S G D D D D), 20 V or more, 35 mOhm or less at Vgs -4.5 V, gate +-20 V (Si4435DDY, IRF7416, FDS4435BZ, AO4435)')
part('Q2', 'P-FET SO-8', 'Transistor_FET:IRF7404', SOIC8,
     {'1': 'VMID', '2': 'VMID', '3': 'VMID', '4': 'GATE', '5': '+5V', '6': '+5V', '7': '+5V', '8': '+5V'},
     (119.38, 48.26, 270), (81.0, 36.4, 0), text={'Reference': (-12.7, -7.62, 'left'), 'Value': (-12.7, -5.08, 'left')}, buy='same as Q1')
part('R1', '100k', 'Device:R', R_FP, {'1': 'GATE', '2': 'GND'}, (99.06, 62.23, 0), (50.6, 31.8, 180))
part('C1', '100nF', 'Device:C', C_FP, {'1': 'VMID', '2': 'GATE'}, (91.44, 54.61, 0), (35.0, 30.6, 0),
     buy='100 nF ceramic, 2.5 mm pitch, 16 V or more')
part('D2', '10V zener', 'Device:D_Zener', 'Diode_THT:D_DO-35_SOD27_P7.62mm_Horizontal', {'1': 'VMID', '2': 'GATE'},
     (83.82, 54.61, 270), (34.6, 26.4, 0), text={'Reference': (-2.54, -1.27, 'right'), 'Value': (-2.54, 1.27, 'right')}, buy='Zener 10 V 0.5 W, DO-35 (BZX55C10, 1N5240B)')
part('Q3', '2N3906', 'Transistor_BJT:2N3906', TO92, {'1': 'VMID', '2': 'OV_B', '3': 'GATE'},
     (106.68, 55.88, 180), (45.6, 27.6, 0), text={'Reference': (2.54, 5.08, 'left'), 'Value': (2.54, 7.62, 'left')}, buy='PNP transistor TO-92, E-B-C pin order (2N3906; BC557 has a different order, turn it round)')
part('R5', '1k', 'Device:R', R_FP, {'1': 'VMID', '2': 'OV_B'}, (157.48, 58.42, 0), (51.5, 16.2, 270))
part('R4', '3k3', 'Device:R', R_FP, {'1': 'OV_B', '2': 'OV_K'}, (157.48, 69.85, 0), (48.5, 23.82, 90))
part('U3', 'TL431', 'Reference_Voltage:TL431LP', TO92, {'1': 'OV_REF', '2': 'GND', '3': 'OV_K'},
     (157.48, 80.01, 90), (40.8, 18.0, 0), text={'Reference': (3.81, -1.27, 'left'), 'Value': (3.81, 1.27, 'left')}, buy='TL431 in TO-92 (pins Ref, Anode, Cathode with the flat side facing you)')
part('R2', '20k 1%', 'Device:R', R_FP, {'1': 'VMID', '2': 'OV_REF'}, (144.78, 71.12, 0), (34.8, 23.82, 90))
part('R3', '15k 1%', 'Device:R', R_FP, {'1': 'OV_REF', '2': 'GND'}, (144.78, 83.82, 0), (37.9, 16.2, 270))
part('C2', '1nF', 'Device:C', C_FP, {'1': 'OV_REF', '2': 'GND'}, (137.16, 83.82, 0), (41.6, 22.4, 0),
     buy='1 nF ceramic, 2.5 mm pitch')
part('C3', '470uF 10V', 'Device:C_Polarized', 'Capacitor_THT:CP_Radial_D8.0mm_P3.50mm', {'1': '+5V', '2': 'GND'},
     (182.88, 58.42, 0), (41.8, 5.2, 0), buy='Electrolytic 470 uF, 10 V or more, 8 mm wide, 3.5 mm pitch')
part('C4', '220uF 10V', 'Device:C_Polarized', 'Capacitor_THT:CP_Radial_D6.3mm_P2.50mm', {'1': '+5V', '2': 'GND'},
     (195.58, 58.42, 0), (65.75, 31.0, 180), buy='Electrolytic 220 uF, 10 V or more, 6.3 mm wide, 2.5 mm pitch')
part('D3', 'LED', 'Device:LED', 'LED_THT:LED_D3.0mm', {'1': 'GND', '2': 'LED_A'},
     (208.28, 62.23, 90), (85.0, 13.2, 90), buy='3 mm LED, any colour ("5 V is on")')
part('R9', '1k', 'Device:R', R_FP, {'1': '+5V', '2': 'LED_A'}, (208.28, 54.61, 0), (85.0, 24.0, 90))
part('D1', '1N5819', 'Device:D_Schottky', 'Diode_THT:D_DO-41_SOD81_P10.16mm_Horizontal', {'1': 'FB_VCC', '2': '+5V'},
     (187.96, 86.36, 0), (17.4, 16.6, 180), buy='Schottky diode 1 A, DO-41 (1N5819, 1N5817)')

# --- level shifter for the chest matrix -------------------------------------------------------
part('U2', '74AHCT125', '74xx:74AHCT125', 'Package_DIP:DIP-14_W7.62mm',
     {'1': 'GND', '2': 'MX_DIN', '3': 'MX_DIN_5V', '4': 'GND', '5': 'MX_CLK', '6': 'MX_CLK_5V', '7': 'GND',
      '8': 'MX_CS_5V', '9': 'MX_CS', '10': 'GND', '11': None, '12': 'GND', '13': 'GND', '14': '+5V'},
     {1: (304.8, 50.8, 0), 2: (304.8, 71.12, 0), 3: (304.8, 91.44, 0), 4: (304.8, 111.76, 0), 5: (347.98, 60.96, 0)},
     (7.2, 30.6, 90), buy='74AHCT125 in DIP-14 (SN74AHCT125N). 74HCT125 also works. Solder it in, or use a low socket.')
part('C5', '100nF', 'Device:C', C_FP, {'1': '+5V', '2': 'GND'}, (360.68, 60.96, 0), (3.9, 24.5, 90), buy='100 nF ceramic, 2.5 mm pitch')
part('R6', '100k', 'Device:R', R_FP, {'1': 'MX_DIN', '2': 'GND'}, (289.56, 54.61, 0), (25.8, 31.0, 90))
part('R7', '100k', 'Device:R', R_FP, {'1': 'MX_CLK', '2': 'GND'}, (289.56, 74.93, 0), (28.8, 31.0, 90))
part('R8', '100k', 'Device:R', R_FP, {'1': 'MX_CS', '2': 'GND'}, (289.56, 95.25, 0), (31.8, 31.0, 90))
part('J4', 'MATRIX', 'picobot:Conn_Matrix', XH % (5, 5),
     {'1': '+5V', '2': 'GND', '3': 'MX_DIN_5V', '4': 'MX_CS_5V', '5': 'MX_CLK_5V'},
     (363.22, 86.36, 180), (36.3, 4.4, 180), buy='JST XH 5-pin header + plug')

# --- plugs ------------------------------------------------------------------------------------
part('J1', 'SCREEN', 'picobot:Conn_Screen', XH % (8, 8),
     {'1': '+3V3', '2': 'GND', '3': 'LCD_SCK', '4': 'LCD_MOSI', '5': 'LCD_DC', '6': 'LCD_CS', '7': 'LCD_RST', '8': 'LCD_BL'},
     (106.68, 149.86, 0), (10.6, 43.6, 0), buy='JST XH 8-pin header + plug')
part('C6', '1uF', 'Device:C', C_FP, {'1': '+3V3', '2': 'GND'},
     (60.96, 152.4, 0), (3.9, 31.0, 90), buy='1 uF ceramic (radial MLCC), 2.5 mm pitch, 10 V or more')
part('J5', 'MIC', 'picobot:Conn_Mic', XH % (6, 6),
     {'1': '+3V3', '2': 'GND', '3': 'MIC_SCK', '4': 'MIC_WS', '5': 'MIC_SD', '6': 'GND'},
     (106.68, 185.42, 0), (72.4, 4.4, 180), buy='JST XH 6-pin header + plug')
part('J6', 'PRESENCE', 'picobot:Conn_Presence', XH % (3, 3), {'1': '+3V3', '2': 'GND', '3': 'PRESENCE'},
     (106.68, 213.36, 0), (34.0, 43.6, 0), buy='JST XH 3-pin header + plug')
part('J7', 'KNOB', 'picobot:Conn_Knob', XH % (5, 5),
     {'1': '+3V3', '2': 'GND', '3': 'ENC_SW', '4': 'ENC_DT', '5': 'ENC_CLK'},
     (106.68, 233.68, 0), (20.4, 4.4, 180), buy='JST XH 5-pin header + plug')
part('J8', 'TALK', 'picobot:Conn_Talk', 'Connector_PinHeader_2.54mm:PinHeader_1x02_P2.54mm_Vertical',
     {'1': 'TALK', '2': 'GND'}, (106.68, 259.08, 0), (44.6, 43.6, 90), buy='2-pin 2.54 mm pin header (optional)')
part('J9', 'ARM L', 'picobot:Conn_Servo', 'Connector_PinHeader_2.54mm:PinHeader_1x03_P2.54mm_Vertical',
     {'1': 'GND', '2': '+5V', '3': 'SERVO_L'}, (304.8, 213.36, 180), (50.8, 43.6, 90), buy='3-pin 2.54 mm pin header')
part('J10', 'ARM R', 'picobot:Conn_Servo', 'Connector_PinHeader_2.54mm:PinHeader_1x03_P2.54mm_Vertical',
     {'1': 'GND', '2': '+5V', '3': 'SERVO_R'}, (304.8, 233.68, 180), (49.8, 4.4, 90), buy='3-pin 2.54 mm pin header')

# --- sound ------------------------------------------------------------------------------------
part('U4', 'MAX98357A', 'picobot:MAX98357A_Breakout', 'picobot:MAX98357A_Breakout_Socket',
     {'1': 'AMP_LRC', '2': 'AMP_BCLK', '3': 'AMP_DIN', '4': None, '5': None, '6': 'GND', '7': '+5V', '8': 'SPK_N', '9': 'SPK_P'},
     (312.42, 154.94, 0), (80.64, 11.0, 180),
     buy='MAX98357A breakout (Adafruit 3006 or a copy with the same 7-pin row) + 1x7 female header strip')
part('J2', 'SPEAKER', 'picobot:Conn_Speaker', XH % (2, 2), {'1': 'SPK_P', '2': 'SPK_N'},
     (363.22, 172.72, 180), (75.0, 43.6, 0), buy='JST XH 2-pin header + plug')

# --- test points and holes ---------------------------------------------------------------------
TP = 'TestPoint:TestPoint_THTPad_D2.0mm_Drill1.0mm'
part('TP1', '5V', 'Connector:TestPoint', TP, {'1': '+5V'}, (220.98, 55.88, 0), (27.0, 17.4, 0), bom=False)
part('TP2', 'GND', 'Connector:TestPoint', TP, {'1': 'GND'}, (231.14, 55.88, 0), (31.0, 17.4, 0), bom=False)
part('TP3', '3V3', 'Connector:TestPoint', TP, {'1': '+3V3'}, (241.3, 55.88, 0), (4.6, 35.2, 0), bom=False)
for i, (hx, hy) in enumerate([(HOLE_INSET, HOLE_INSET), (BOARD_W - HOLE_INSET, HOLE_INSET),
                              (HOLE_INSET, BOARD_H - HOLE_INSET), (BOARD_W - HOLE_INSET, BOARD_H - HOLE_INSET)]):
    part('H%d' % (i + 1), 'M3', 'Mechanical:MountingHole', 'MountingHole:MountingHole_3.2mm_M3', {},
         (363.22 + i * 10.16, 259.08, 0), (hx, hy, 0), bom=False)

# Nets that need a "this net is driven" flag for the electrical rules check: they are fed through
# a plug or a passive part, which the checker can't see as a source.
PWR_FLAGS = [('VIN', 43.18, 43.18), ('GND', 30.48, 73.66), ('+5V', 132.08, 43.18), ('FB_VCC', 170.18, 91.44)]

# Wires drawn on the sheet: each is a path through pins ('R1.2') and free points ((x, y)); a free
# point at an end gets the net's label. Every other pin joins by net name.
SCH_WIRES = [
    ['J3.2', 'J3.1'], ['J3.1', 'F1.1'],
    ['F1.2', 'Q1.5'],
    ['Q1.1', 'D2.1'], ['D2.1', 'C1.1'], ['C1.1', 'Q3.1'], ['Q3.1', 'Q2.1'], ['Q3.1', (104.14, 45.72)],
    ['Q1.4', 'D2.2'], ['D2.2', 'C1.2'], ['C1.2', 'R1.1'], ['R1.1', (104.14, 58.42)], [(104.14, 58.42), 'Q3.3'],
    ['Q1.4', (71.12, 63.5)],
    ['Q2.5', (132.08, 50.8)],
    ['J3.3', 'J3.4'], ['J3.4', (39.37, 63.5)],
    ['R5.2', 'R4.1'], ['R4.2', 'U3.3'], ['R2.2', 'R3.1'], ['R3.1', 'U3.1'], ['C2.1', 'R3.1'],
    ['R9.2', 'D3.2'],
    [(281.94, 50.8), 'R6.1'], ['R6.1', 'U2.2'],
    [(281.94, 71.12), 'R7.1'], ['R7.1', 'U2.5'],
    [(281.94, 91.44), 'R8.1'], ['R8.1', 'U2.9'],
]

# Words on the sheet: (x, y, text, size)
SCH_NOTES = [
    (20.32, 22.86, 'POWER IN AND PROTECTION', 2.54),
    (20.32, 27.94, '5 V from the base. F1 trips on a short. Q1 blocks a reversed plug. Q2 switches off above about 5.9 V (wrong adapter).', 1.27),
    (20.32, 31.75, 'C1 and R1 hold Q1/Q2 off for the first few ms, so the over-voltage check (U3, Q3) always wins the race.', 1.27),
    (160.02, 93.98, 'D1 feeds the FireBeetle and keeps USB power from back-feeding the 5 V rail.', 1.27),
    (269.24, 22.86, 'CHEST MATRIX: 3.3 V TO 5 V', 2.54),
    (269.24, 27.94, 'The MAX7219 needs 3.5 V for a "1" at 5 V supply. U2 lifts the three lines. R6-R8 keep them quiet while the ESP32 boots.', 1.27),
    (269.24, 31.75, 'A WS2812 matrix can use J4 pins 1-3 (5 V, GND, DIN) instead: its data pin is the same IO11.', 1.27),
    (160.02, 119.38, 'CONTROLLER', 2.54),
    (160.02, 124.46, 'FireBeetle 2 ESP32-S3 in sockets. Left column = its 18-pin row, right column = its 14-pin row, both from the USB-C end.', 1.27),
    (160.02, 128.27, 'RST, TX, RX and the USB pins stay free. Unplug the camera ribbon: IO1, 2, 4-8 are shared with it.', 1.27),
    (60.96, 132.08, 'PLUGS', 2.54),
    (60.96, 137.16, 'Pin 1 of every plug is marked on the board. Power is always on pins 1 and 2.', 1.27),
    (269.24, 137.16, 'SOUND AND ARMS', 2.54),
    (269.24, 142.24, 'The amplifier breakout sits flat in a 7-pin socket. Its two speaker holes reach J2 through two pins soldered in place of the screw terminal.', 1.27),
]

TITLE = 'pico-bot body board'
REV = 'A'

# ---------------------------------------------------------------------------------------------
# Board extras
# ---------------------------------------------------------------------------------------------
ANTENNA_LEN = 6.0  # last stretch of the FireBeetle's radio module (its Wi-Fi antenna): kept free of copper
ANTENNA_WID = 18.6  # the module is 18 mm wide and sits between the two pin rows

# Words printed on the board: (text, x, y, size, angle)
SILK = [
    ('J7 KNOB', 15.4, 7.9, 0.9, 0), ('J4 MATRIX', 31.3, 7.9, 0.9, 0), ('J10 ARM R', 52.3, 7.7, 0.9, 0), ('G  +  S', 52.3, 1.7, 0.9, 0),
    ('J5 MIC', 60.6, 7.9, 0.9, 0),
    ('J1 SCREEN', 19.4, 40.3, 0.9, 0), ('J6 PRESENCE', 36.5, 40.3, 0.9, 0), ('J8 TALK', 45.9, 40.3, 0.8, 0),
    ('J9 ARM L', 53.3, 40.3, 0.8, 0), ('G  +  S', 53.3, 46.5, 0.9, 0),
    ('J3 5V IN', 65.25, 40.4, 0.8, 0), ('J2 SPEAKER', 76.25, 40.4, 0.8, 0), ('5V OK', 85.0, 26.6, 0.8, 0),
    ('5V', 27.0, 20.0, 0.8, 0), ('GND', 31.0, 20.0, 0.8, 0), ('3V3', 4.6, 37.6, 0.8, 0),
]

# Where each part's name is printed: (x, y, angle), or None to leave it off. Resistors and diodes
# not listed get their name inside their own outline.
REF_AT = {
    'U1': (12.0, 12.6, 0), 'U2': (14.8, 26.8, 0), 'U3': (43.3, 20.4, 0), 'C2': (42.85, 24.3, 0), 'C1': (36.25, 28.7, 0),
    'C5': (3.9, 20.3, 0), 'C6': (3.9, 26.6, 0), 'Q3': (52.6, 27.6, 90), 'F1': (59.7, 37.4, 0), 'C4': (64.5, 33.0, 0),
    'Q1': (73.0, 33.2, 0), 'Q2': (80.0, 33.3, 0), 'C3': (43.55, 10.0, 0), 'D1': (12.3, 18.8, 0),
    'D3': None, 'TP1': None, 'TP2': None, 'TP3': None, 'H1': None, 'H2': None, 'H3': None, 'H4': None,
    'J1': None, 'J2': None, 'J3': None, 'J4': None, 'J5': None, 'J6': None, 'J7': None, 'J8': None, 'J9': None, 'J10': None,
}
SILK_BACK = [
    ('pico-bot body board rev %s' % REV, BOARD_W / 2, 20.0, 1.5),
    ('5 V ONLY  -  centre-positive supply, 3 A or more', BOARD_W / 2, 24.0, 1.2),
    ('open hardware, CERN-OHL-P v2', BOARD_W / 2, 27.5, 1.0),
]

# Parts whose ground pins join the ground fill without thermal spokes (they carry the full current).
SOLID_GND = ('J3', 'C3', 'C4')

# The supply's main path, drawn by hand and locked before the autorouter runs:
# (net, layer, width, [points]). 1.6 mm of 1 oz copper carries 3 A with about 10 C of heating.
F, B = 'F.Cu', 'B.Cu'
POWER_TRACKS = [
    # plug -> fuse
    ('VIN', B, 1.6, [(61.5, 43.6), (64.0, 43.6)]),
    ('VIN', B, 1.8, [(61.5, 43.6), (62.0, 42.4), (62.0, 36.6)]),
    ('VIN', B, 1.6, [(64.0, 43.6), (64.0, 40.2), (62.6, 38.4)]),
    # fuse -> Q1 drains
    ('VFUSE', F, 1.6, [(67.1, 37.8), (69.0, 37.035), (70.3, 37.035)]),
    ('VFUSE', F, 1.6, [(67.1, 37.8), (69.0, 35.765), (70.3, 35.765)]),
    ('VFUSE', F, 1.0, [(70.3, 34.495), (70.3, 38.305)]),
    # Q1 sources <-> Q2 sources
    ('VMID', F, 1.0, [(75.7, 35.765), (75.7, 38.305)]),
    ('VMID', F, 1.0, [(78.3, 34.495), (78.3, 37.035)]),
    ('VMID', F, 1.0, [(75.7, 35.765), (78.3, 35.765)]),
    ('VMID', F, 1.0, [(75.7, 37.035), (78.3, 37.035)]),
    # Q2 drains -> the 5 V trunk on the back: up the right side, under the amplifier
    ('+5V', F, 1.0, [(83.7, 38.305), (83.7, 34.495)]),
    ('+5V', F, 1.6, [(83.7, 35.0), (83.7, 32.4)]),
    ('+5V', F, 1.4, [(82.4, 32.4), (85.0, 32.4)]),
    ('+5V', B, 1.4, [(82.4, 32.4), (85.0, 32.4)]),
    ('+5V', B, 1.6, [(83.0, 32.4), (83.0, 14.4), (82.2, 13.6), (66.6, 13.6), (65.4, 12.4), (65.4, 11.0)]),
    # ... then along the top, just below the plugs
    ('+5V', B, 1.6, [(65.4, 11.0), (63.6, 9.2), (9.0, 9.2), (7.24, 10.96), (7.24, 16.6)]),
    ('+5V', B, 1.2, [(52.34, 9.2), (52.34, 4.4)]),
    ('+5V', B, 1.2, [(41.8, 9.2), (41.8, 5.2)]),
    ('+5V', B, 1.0, [(36.3, 9.2), (36.3, 4.4)]),
    ('+5V', B, 0.8, [(7.24, 16.6), (7.2, 22.98)]),
    ('+5V', B, 1.2, [(65.75, 12.75), (65.75, 31.0)]),
    # left arm servo
    ('+5V', F, 1.0, [(83.7, 38.305), (83.7, 40.0), (83.0, 40.7), (55.6, 40.7), (53.34, 42.4), (53.34, 43.6)]),
    # speaker
    ('SPK_P', B, 0.8, [(71.32, 23.954), (71.32, 38.0), (75.0, 41.68), (75.0, 43.6)]),
    ('SPK_N', B, 0.8, [(74.82, 23.954), (74.82, 36.5), (77.5, 39.18), (77.5, 43.6)]),
]
POWER_VIAS = [('+5V', 82.6, 32.4), ('+5V', 83.7, 32.4), ('+5V', 84.8, 32.4)]
