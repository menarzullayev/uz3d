// The main menu's ways to play, offered to whoever draws the menu as `ctx.find('modes')`. Their names are
// `mode.<id>` and `mode.<id>.about`. Starting one sends what the panel's own buttons send.

export const MODE_IDS = ['free', 'taxi', 'delivery', 'race'] as const;
export type ModeId = (typeof MODE_IDS)[number];
/** `level` is the one a closed mode opens at. */
export interface Mode {
  id: ModeId;
  open: boolean;
  level?: number;
}

export function createModes(o: {
  /** The server knows the player: before that a command is refused. */
  ready(): boolean;
  /** A job is offered or running. */
  busy(): boolean;
  ask(kind: 'taxi' | 'delivery'): void;
  tracks(): void;
}) {
  let chosen: ModeId | undefined;
  const tick = () => {
    if (!chosen || !o.ready()) return;
    const id = chosen;
    chosen = undefined;
    if (id === 'race') o.tracks();
    else if (id !== 'free' && !o.busy()) o.ask(id);
  };
  return {
    // The rules keep none of these for a level.
    list: (): Mode[] => MODE_IDS.map((id) => ({ id, open: true })),
    /** Chosen before the server has answered, it is done once it has. */
    start(id: ModeId) {
      chosen = id;
      tick();
    },
    tick,
  };
}
