// The clip: the last seconds of driving shown again from four cameras, written into a video on this device as they
// play, and offered to be saved or shared. Nothing is sent anywhere. Loaded when first asked for.
import { Flag } from '@uz3d/core';
import { type Key, type Lang, translate } from '@uz3d/i18n';
import * as THREE from 'three';
import type { Ctx } from '../engine/feature.ts';
import { isMine } from '../vehicles/cars.ts';
import { keep, sign } from './photo.ts';
import { at, createStreetCamera, type Moment, span, view } from './reel.ts';
import type { Street } from './roads.ts';

/** The kinds of video this browser may write, with sound or without, the most widely read first. */
export const kinds = (sound: boolean): string[] => [
  `video/mp4;codecs=avc1.42E01E${sound ? ',mp4a.40.2' : ''}`,
  'video/mp4',
  `video/webm;codecs=vp9${sound ? ',opus' : ''}`,
  'video/webm',
];

export const canRecord = (): boolean =>
  typeof MediaRecorder === 'function' && 'captureStream' in HTMLCanvasElement.prototype;

/** The video's size for a screen drawn `width` x `height`: its short side 720 on a phone, up to 1080 else. */
export function size(width: number, height: number, phone: boolean): [number, number] {
  const short = Math.min(width, height);
  const scale = (phone ? 720 : Math.min(1080, Math.max(720, short))) / short;
  // encoders want even sides
  return [Math.round((width * scale) / 2) * 2, Math.round((height * scale) / 2) * 2];
}

export function openClip(ctx: Ctx, lang: Lang, moments: Moment[], roads: () => Iterable<Street>): void {
  const director = ctx.find('director');
  const cars = ctx.find('cars');
  if (!director || !cars || !canRecord() || document.querySelector('.photo')) return;
  const t = (key: Key) => translate(lang, key);
  const { stage } = ctx;
  const { camera, scene, canvas } = stage;
  const phone = matchMedia('(pointer: coarse)').matches;

  const dialog = document.body.appendChild(document.createElement('dialog'));
  dialog.className = 'photo clip';
  dialog.setAttribute('aria-label', t('clip.title'));
  dialog.onkeydown = (e) => e.stopPropagation();
  const panel = dialog.appendChild(document.createElement('div'));
  panel.className = 'uz';
  const said = panel.appendChild(document.createElement('p'));
  said.setAttribute('role', 'status');
  said.textContent = t('clip.title');
  const bar = panel.appendChild(document.createElement('progress'));
  bar.max = 1;
  bar.setAttribute('aria-label', t('clip.title'));
  const button = (key: Key, press: () => void, more = '') => {
    const b = panel.appendChild(document.createElement('button'));
    b.type = 'button';
    b.className = `uz-btn ${more}`;
    b.textContent = t(key);
    b.onclick = press;
    return b;
  };

  // the frames of the video, each with the game's name on it
  const frame = document.createElement('canvas');
  [frame.width, frame.height] = size(canvas.width, canvas.height, phone);
  const g = frame.getContext('2d')!;
  const tape = ctx.find('sound')?.tape();
  const mime = kinds(tape !== undefined).find((k) => MediaRecorder.isTypeSupported(k));
  // the speed of the frame before, for whether the pedal was down
  let was = 0;
  let recorder: MediaRecorder | undefined;
  const chunks: Blob[] = [];
  let url: string | undefined;

  // marks standing over the city (a waiting passenger's) are the game's, not the film's
  const marks: THREE.Object3D[] = [];
  scene.traverse((o) => void (o instanceof THREE.Sprite && o.visible && marks.push(o)));

  const total = span(moments);
  const street = createStreetCamera(moments, roads);
  let ms = 0;
  let drawn = at(moments, 0);
  cars.show(drawn);

  const copy = () => {
    if (!recorder) return;
    g.drawImage(canvas, 0, 0, frame.width, frame.height);
    sign(frame, t('app.name'));
    if (recorder.state === 'inactive') recorder.start(1000);
  };
  const failed = () => {
    said.textContent = t('clip.failed');
    bar.hidden = true;
  };

  const end = director.take(
    (_, dt) => {
      ms += dt * 1000;
      // the camera goes by what stands drawn in this frame; what is asked for now is drawn in the next
      const own = drawn.find(isMine);
      if (ms >= total || !own) return false;
      const { eye, aim } = view(ms / total, own.pose, camera.aspect, () => street(ms, own.pose, dt));
      camera.position.set(...eye);
      camera.lookAt(...aim);
      for (const mark of marks) mark.visible = false;
      drawn = at(moments, ms);
      cars.show(drawn);
      const { speed } = own.pose;
      tape?.car(speed, Math.abs(speed) > was, (own.flags & Flag.Horn) !== 0);
      was = Math.abs(speed);
      bar.value = ms / total;
      // after this frame is drawn, before the browser takes it: only then can it be copied
      queueMicrotask(copy);
      return true;
    },
    () => {
      cars.show();
      tape?.end();
      for (const mark of marks) mark.visible = true;
      if (recorder && recorder.state !== 'inactive') recorder.stop();
      else if (dialog.open) failed();
    },
  );

  const done = () => {
    if (!dialog.open) return;
    const blob = new Blob(chunks, { type: recorder!.mimeType });
    if (!blob.size) return failed();
    url = URL.createObjectURL(blob);
    const video = dialog.insertBefore(document.createElement('video'), panel);
    Object.assign(video, { src: url, controls: true, playsInline: true, loop: true, muted: true, autoplay: true });
    video.setAttribute('aria-label', t('clip.ready'));
    said.textContent = t('clip.ready');
    bar.remove();
    stop.textContent = t('ui.close');
    const name = `uzlife.${blob.type.startsWith('video/mp4') ? 'mp4' : 'webm'}`;
    // a new press: the one that asked for the clip is too old for the share sheet by now
    panel
      .insertBefore(
        button('clip.save', () => void keep(blob, name), 'uz-btn--primary'),
        stop,
      )
      .focus();
  };

  try {
    const stream = frame.captureStream(30);
    for (const track of tape?.stream.getAudioTracks() ?? []) stream.addTrack(track);
    recorder = new MediaRecorder(stream, {
      ...(mime ? { mimeType: mime } : {}),
      videoBitsPerSecond: phone ? 5_000_000 : 12_000_000,
      audioBitsPerSecond: 128_000,
    });
    recorder.ondataavailable = (e) => chunks.push(e.data);
    recorder.onstop = done;
  } catch (e) {
    console.error('no clip on this device:', e);
  }

  // a hidden page draws nothing, and the recorder goes by the clock: it waits too
  const away = () => {
    if (document.hidden && recorder?.state === 'recording') recorder.pause();
    else if (!document.hidden && recorder?.state === 'paused') recorder.resume();
  };
  document.addEventListener('visibilitychange', away);

  const stop = button('clip.stop', () => dialog.close());
  dialog.addEventListener('close', () => {
    end();
    document.removeEventListener('visibilitychange', away);
    if (url) URL.revokeObjectURL(url);
    dialog.remove();
  });
  dialog.showModal();
  if (!recorder) end();
}
