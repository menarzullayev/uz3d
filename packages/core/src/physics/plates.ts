/**
 * Registration numbers. A vehicle's number follows from its id on the server, so every device reads the same one
 * without a message. A server may name another in `look.plate`.
 */
export const PLATE_LETTERS = 'ABCDEFHKLMNOPRSTUVXYZ';

const SHAPE = new RegExp(`^\\d\\d [${PLATE_LETTERS}] \\d{3} [${PLATE_LETTERS}]{2}$`);
/** Whether a plate can show this number as it is. */
export const isPlate = (text: string) => SHAPE.test(text);

/** A Tashkent number for the vehicle with this id: `01 A 123 BC`. */
export function plateFor(id: number) {
  // Neighbouring ids must not get neighbouring numbers.
  let h = Math.imul(id + 1, 0x9e3779b1) >>> 0;
  const take = (n: number) => {
    const r = h % n;
    h = Math.floor(h / n);
    return r;
  };
  const letter = () => PLATE_LETTERS[take(PLATE_LETTERS.length)];
  const first = letter(),
    digits = String(take(999) + 1).padStart(3, '0');
  return `01 ${first} ${digits} ${letter()}${letter()}`;
}
