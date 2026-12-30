// What each place of the first scene is known by, as the city names its model (landmarks/place.ts). The first picture
// gives way to the live one only once it stands.
import type { PlaceName } from '../scene/places.ts';

export const SIGHT: Record<PlaceName, string> = { tower: 'lm-tvtower', temur: 'lm-temur', chorsu: 'lm-chorsu' };
