import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PerspectiveCamera } from 'three';
import { createDirector } from '../../src/engine/director.ts';

const open = () => {
  const classes = new Set<string>();
  const classList = { add: (c: string) => classes.add(c), remove: (c: string) => classes.delete(c) };
  const camera = new PerspectiveCamera();
  return { classes, camera, director: createDirector(camera, { classList } as unknown as HTMLElement) };
};

test('a film has the camera until it says it is over, and is told so once', () => {
  const { classes, camera, director } = open();
  let over = 0;
  let left = 2;
  const stop = director.take(
    (c) => {
      c.position.x += 1;
      return --left > 0;
    },
    () => over++,
  );
  assert.ok(director.busy && classes.has('is-film'));
  director.frame(0.1);
  assert.equal(over, 0);
  director.frame(0.1);
  director.frame(0.1);
  stop();
  assert.deepEqual([camera.position.x, over, director.busy, classes.size], [2, 1, false, 0]);
});

test('another film ends the first, whose own end no longer stops the second', () => {
  const { director } = open();
  const ended: string[] = [];
  const first = director.take(
    () => true,
    () => ended.push('first'),
  );
  director.take(
    () => true,
    () => ended.push('second'),
  );
  first();
  assert.deepEqual([ended, director.busy], [['first'], true]);
});

test('a film that fails gives the camera back', (t) => {
  const told = t.mock.method(console, 'error', () => {});
  const { director } = open();
  director.take(() => {
    throw new Error('no road');
  });
  director.frame(0.1);
  assert.deepEqual([director.busy, told.mock.callCount()], [false, 1]);
});

test('what comes after a film may take the camera itself, and may fail', (t) => {
  t.mock.method(console, 'error', () => {});
  const { director, classes } = open();
  const seen: string[] = [];
  const film = (name: string, over?: () => void) =>
    director.take(
      () => seen.push(name) > 0,
      () => {
        seen.push(`${name} over`);
        over?.();
      },
    );
  film('a', () => film('b'));
  film('c');
  director.frame(0.1);
  assert.deepEqual(seen, ['a over', 'c over', 'b'], 'the last to take it has it, and nobody ends unheard');
  film('d', () => {
    throw new Error('no');
  })();
  assert.deepEqual([director.busy, classes.size], [false, 0]);
});
