import type uz from './uz.ts';

export default {
  'app.title': 'Tashkent',
  'load.wait': 'Loading Tashkent',
  'load.failed': 'Could not load. Check your internet connection and reload the page.',
  'hud.car': 'Car',
  'hud.car.change': 'Change car',
  'hud.paint': 'Colour',
  'hud.paint.change': 'Change colour',
  'hud.reset': 'Restart',
  'unit.kmh': 'km/h',
  'help.drive': '`W A S D` or arrow keys: drive',
  'help.handbrake': 'Space: handbrake',
  'help.keys': '`C`: camera, `R`: restart',
  'touch.left': 'Steer left',
  'touch.right': 'Steer right',
  'touch.brake': 'Brake',
  'touch.gas': 'Accelerate',
} satisfies Record<keyof typeof uz, string>;
