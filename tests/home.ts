// A house for the tests: rooms, lamps and the odd things a real Home Assistant is full of.
import type { KnownHome, RawHome } from '../shared/home'
import { buildHome, mayUseDevice } from '../shared/home'

type Line = [id: string, name: string, area: string | null, attributes?: Record<string, unknown>, state?: string]
const dimmable = { supported_color_modes: ['brightness'] }
const colourful = { supported_color_modes: ['color_temp', 'hs'] }
const lines: Line[] = [
  ['light.kitchen_counter', 'Kitchen counter', 'kitchen', colourful, 'on'],
  ['light.kitchen_ceiling', 'Kitchen ceiling', 'kitchen', dimmable],
  ['switch.coffee', 'Coffee machine', 'kitchen'],
  ['media_player.kitchen', 'Kitchen', 'kitchen', { device_class: 'speaker' }],
  ['binary_sensor.kitchen_window', 'Kitchen window', 'kitchen', { device_class: 'window' }, 'on'],
  ['light.living_room_lamp', 'Living room lamp', 'living_room', dimmable],
  ['light.reading', 'Reading light', 'living_room', { supported_color_modes: ['onoff'] }],
  ['cover.blinds', 'Living room blinds', 'living_room', { device_class: 'blind', supported_features: 15 }],
  ['media_player.tv', 'TV', 'living_room', { device_class: 'tv' }],
  ['fan.ceiling', 'Ceiling fan', 'living_room', { supported_features: 1 }],
  ['light.bedside_left', 'Bedside left', 'bedroom', dimmable],
  ['light.bedside_right', 'Bedside right', 'bedroom', dimmable],
  ['light.bedside', 'Bedside lamps', 'bedroom', { ...dimmable, entity_id: ['light.bedside_left', 'light.bedside_right'] }],
  ['climate.bedroom', 'Bedroom heating', 'bedroom', { supported_features: 385 }],
  ['sensor.bedroom_temperature', 'Bedroom temperature', 'bedroom', { device_class: 'temperature', unit_of_measurement: '°C' }, '21.4'],
  ['switch.hall', 'Hall light', null],
  ['switch.geyser', 'Geyser', null],
  ['sensor.geyser_power', 'Geyser power', null, { device_class: 'power', unit_of_measurement: 'W' }, '2950'],
  ['cover.garage', 'Garage door', 'garage', { device_class: 'garage' }, 'closed'],
  ['switch.gate', 'Driveway gate', null],
  ['lock.front', 'Front door', null, {}, 'locked'],
  ['alarm_control_panel.house', 'House alarm', null, { code_format: 'number' }, 'disarmed'],
  ['vacuum.dusty', 'Dusty', null],
  ['scene.movie_night', 'Movie night', null, { entity_id: ['light.living_room_lamp'] }],
  ['script.watering', 'Water the garden', null],
  ['switch.router_led', 'Router LED', null],
  ['sensor.rssi', 'Router signal', null, { device_class: 'signal_strength' }],
]
export const rawHome: RawHome = {
  states: lines.map(([entity_id, friendly_name, , attributes = {}, state = 'off']) => ({ entity_id, state, attributes: { friendly_name, ...attributes } })),
  // The geyser is in no registry at all, the coffee machine gets its room from the device it belongs to.
  entities: lines.filter(([id]) => id !== 'switch.geyser').map(([entity_id, , area]) => ({
    entity_id, area_id: entity_id === 'switch.coffee' ? null : area, device_id: entity_id === 'switch.coffee' ? 'd1' : null,
    entity_category: entity_id === 'switch.router_led' ? 'config' : null, hidden_by: null, disabled_by: null, aliases: entity_id === 'light.reading' ? ['Grandma\'s lamp'] : [],
  })),
  devices: [{ id: 'd1', area_id: 'kitchen' }],
  areas: [
    { area_id: 'kitchen', name: 'Kitchen', floor_id: 'ground' }, { area_id: 'living_room', name: 'Living Room', floor_id: 'ground' },
    { area_id: 'bedroom', name: 'Bedroom', aliases: ['Main bedroom'], floor_id: 'up' }, { area_id: 'garage', name: 'Garage' },
  ],
  floors: [{ floor_id: 'up', name: 'Upstairs' }, { floor_id: 'ground', name: 'Downstairs' }],
}
export const home = (chosen: Record<string, boolean> = {}, room: string | null = null, robotRooms: string[] = []): KnownHome => ({ ...buildHome(rawHome), may: (d) => mayUseDevice(d, chosen), room, robotRooms })
