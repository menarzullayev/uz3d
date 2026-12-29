/**
 * Hot food from the city's own kitchens and bakeries: a delivery that cools when it comes late and spills when it is
 * thrown about. `pay` makes up for the fragile parcels and second parcels it takes the place of.
 */

/** `cool` is the percent of warmth lost per second once the meal is late. */
export const FOODS = { osh: { cool: 0.4 }, somsa: { cool: 0.6 }, non: { cool: 0.3 } } as const;
export type FoodCode = keyof typeof FOODS;
export const FOOD_CODES = Object.keys(FOODS) as [FoodCode, ...FoodCode[]];

/** `share` of orders near a kitchen are food, `two` of those go to two doors; cooling stops at `coldest`. */
export const FOOD = { share: 0.7, two: 0.3, coldest: 30, level: 2, pay: 1.25 } as const;
/** Flat x, z of the places that make each food, m. */
export type FoodPlaces = Partial<Record<FoodCode, readonly number[]>>;

export interface FoodOrder {
  food: FoodCode;
  /** The kitchen: the car is sent to the street beside it. */
  from: [number, number];
  two: boolean;
}

/** A food order from a kitchen round the car, or nothing: then a parcel is offered. */
export function foodOrder(
  places: FoodPlaces,
  car: { x: number; z: number },
  near: number,
  far: number,
  random: () => number,
): FoodOrder | undefined {
  if (random() >= FOOD.share) return;
  const around = FOOD_CODES.map((food) => {
    const at = places[food] ?? [];
    const froms: [number, number][] = [];
    for (let i = 0; i < at.length; i += 2) {
      const metres = Math.hypot(at[i] - car.x, at[i + 1] - car.z);
      if (metres >= near && metres <= far) froms.push([at[i], at[i + 1]]);
    }
    return { food, froms };
  }).filter((k) => k.froms.length);
  if (!around.length) return;
  // The food first and then its kitchen: bakeries are many, and would be all one carried.
  const { food, froms } = around[Math.floor(random() * around.length)];
  return { food, from: froms[Math.floor(random() * froms.length)], two: random() < FOOD.two };
}

/** Seconds a meal stays hot: what the way takes at a town's pace, with a margin. */
export const hotSeconds = (routeM: number) => Math.round(routeM / 8 + 30);
