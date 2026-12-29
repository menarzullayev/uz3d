// Windows are fetched when first asked for: a second press meanwhile must not open a second one.
let fetching = false;

export async function openOnce<T>(fetch: () => Promise<T>, open: (loaded: T) => void): Promise<void> {
  if (fetching || document.querySelector('dialog[open]:not(#front)')) return;
  fetching = true;
  try {
    open(await fetch());
  } finally {
    fetching = false;
  }
}
