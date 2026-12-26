import type uz from './uz.ts';

export default {
  'app.title': 'Ташкент',
  'load.wait': 'Ташкент загружается',
  'load.failed': 'Не удалось загрузить. Проверьте интернет и обновите страницу.',
  'hud.car': 'Машина',
  'hud.car.change': 'Сменить машину',
  'hud.paint': 'Цвет',
  'hud.paint.change': 'Сменить цвет',
  'hud.reset': 'Сначала',
  'unit.kmh': 'км/ч',
  'help.drive': '`W A S D` или стрелки: езда',
  'help.handbrake': 'Пробел: ручной тормоз',
  'help.keys': '`C`: камера, `R`: начать сначала',
  'touch.left': 'Влево',
  'touch.right': 'Вправо',
  'touch.brake': 'Тормоз',
  'touch.gas': 'Газ',
} satisfies Record<keyof typeof uz, string>;
