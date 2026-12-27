// What a report of a fault may carry (QA-12). The page cleans it before it leaves the device, and the server again:
// whoever can reach the site can send anything.

/** The lengths the page cuts to and the server holds it to. */
export const FAULT = {
  message: 300,
  stack: 2000,
  lines: 10,
  release: 40,
  city: 40,
  device: 60,
  steps: 10,
  step: 40,
  /** A tester's own sentence, and the picture beside it as JPEG bytes. */
  words: 500,
  picture: 120_000,
} as const;

/** Takes out what could name a person or open a door: query strings, e-mail, long numbers, tokens. */
export function scrub(text: string, most: number, own = false): string {
  return (
    text
      // control and direction characters would act on the terminal the faults are read in; a new line stays
      .replace(/[\p{Cc}\p{Cf}]/gu, (c) => (c === '\n' ? c : ''))
      .replace(/(\b[a-z][a-z0-9+.-]*:\/\/[^\s?#()]+)[?#][^\s:)]*/gi, '$1')
      // what a parser quotes may be what somebody wrote; in a tester's own sentence to us (`own`) it names a thing
      .replace(/"[^"\n]+"/g, (quoted) => (own ? quoted : '"..."'))
      .replace(/[^\s@(/:]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '<email>')
      // 7 digits and more; kept are a fraction and the place in a built script, which is how a stack is read. No
      // look-behind: a browser that does not know it would not load the page at all.
      .replace(/(\.m?js(?::\d+){1,2}|\.\d+)|\+?\d(?:[ -]?\d){6,}/g, (_, kept?: string) => kept ?? '<number>')
      // keys and tickets: long, and with digits, which the long names of a program seldom have
      .replace(/[A-Za-z0-9_-]{24,}/g, (word) => (/\d/.test(word) ? '<token>' : word))
      .slice(0, most)
  );
}
