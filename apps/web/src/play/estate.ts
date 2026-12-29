// Owning buildings: E shows the one the car stands by, with its price and rent; it can be bought or sold, and H
// collects the rent and takings of everything owned. In an owned building a business can be opened, supplied and
// staffed. The server decides all of it.
import { BUSINESS, BUSINESS_KINDS, hireFee, TRADE } from '@uz3d/core/rules/business';
import { HASHAR } from '@uz3d/core/rules/mahalla';
import type { PlayCommand, PlayEvent } from '@uz3d/core/rules/messages';
import { deedLimit, distanceTo, PROPERTY } from '@uz3d/core/rules/property';
import * as THREE from 'three';
import type { Ctx } from '../engine/feature.ts';
import { clock, createSure } from './ask.ts';
import { ribbon } from './ribbon.ts';

type View = Extract<PlayEvent, { type: 'building' }>;
type Estate = Extract<PlayEvent, { type: 'estate' }>;
type Shop = Extract<PlayEvent, { type: 'business' }>;
type Hashar = Extract<PlayEvent, { type: 'mahalla' }>;

/** What can be collected `seconds` after the server told: rent gathers meanwhile, and its hour runs out. */
export function collectable(estate: Pick<Estate, 'owned' | 'businesses'>, seconds: number) {
  const due = estate.owned.reduce((sum, o) => {
    // Rent waits for some days and then gathers no more.
    const most = Math.max(o.due, o.rentPerDay * PROPERTY.keepDays);
    return sum + Math.min(most, o.due + Math.floor((o.rentPerDay * seconds) / 86_400));
  }, 0);
  // A till is taken at any time; rent alone waits out the hour.
  const wait = estate.businesses ? 0 : Math.ceil(Math.min(...estate.owned.map((o) => o.wait)) - seconds);
  return { due, wait: Math.max(0, wait) };
}

export function createEstateCard(
  ctx: Ctx,
  panel: HTMLElement,
  more: HTMLElement,
  t: (key: string, values?: Record<string, string | number>) => string,
  send: (cmd: PlayCommand) => void,
) {
  const add = <K extends keyof HTMLElementTagNameMap>(tag: K, parent: Element) =>
    parent.appendChild(document.createElement(tag));
  const button = (parent: Element, act: () => void) => {
    const b = add('button', parent);
    b.type = 'button';
    b.onclick = () => {
      b.blur(); // otherwise the space bar presses it again instead of braking
      act();
    };
    return b;
  };
  const card = add('div', panel);
  const info = add('p', card);
  info.setAttribute('aria-live', 'polite');
  let view: View | undefined;
  /** Offered where there is no building to look at, and where the car stood then. */
  let elsewhere: { near: NonNullable<View['near']>; from?: { x: number; z: number } } | undefined;
  const offer = () => (view ? view.near : elsewhere?.near);
  let estate: Estate | undefined;
  /** When the server last told of it, ms. */
  let told = 0;
  /** By building: collecting reports them all, not only the one being looked at. */
  const shops = new Map<string, Shop>();
  let hashar: Hashar | undefined;

  const look = () => send({ type: 'property', do: 'look' });
  const collect = () => send({ type: 'property', do: 'collect' });
  // Selling gets back less than was paid and is not undone: it is asked for twice.
  const sure = createSure();
  const deal = () => {
    if (!view || view.owner === 'taken') return;
    const selling = view.owner === 'mine';
    if (selling && !sure.press(view.id, performance.now())) {
      setTimeout(draw, 4100); // the button's own words come back
      return draw();
    }
    send({ type: 'property', do: selling ? 'sell' : 'buy', building: view.id });
  };
  const mahalla = add('p', card);
  const nearer = add('p', card);
  const leading = button(card, () => {
    const near = offer();
    if (near) send({ type: 'way', building: near.id });
  });
  const looking = button(more, look);
  looking.dataset.folds = '';
  const dealing = button(card, deal);
  const collecting = button(more, collect);
  const renovating = button(card, () => view && send({ type: 'property', do: 'renovate', building: view.id }));
  const trading = add('p', card);
  trading.setAttribute('aria-live', 'polite');
  const opening = BUSINESS_KINDS.map((kind) => {
    const open = () => view && send({ type: 'business', do: 'open', building: view.id, kind });
    return { kind, button: button(card, open) };
  });
  let hours = 0; // as offered on the button, so that no more than that is ever charged
  const supplying = button(card, () => view && send({ type: 'business', do: 'supply', building: view.id, hours }));
  const hiring = button(card, () => view && send({ type: 'business', do: 'hire', building: view.id }));

  const drawBusiness = () => {
    const mine = view?.owner === 'mine' ? shops.get(view.id) : undefined;
    const kind = mine?.kind;
    trading.textContent =
      mine && kind
        ? t(mine.supplies ? 'play.business.state' : 'play.business.empty', {
            kind: t(`play.business.kind.${kind}`),
            staff: mine.staff,
            supplies: mine.supplies,
            till: mine.till,
          })
        : '';
    // At the most: say so, rather than offer what can only be refused.
    const full = (estate?.businesses ?? 0) >= TRADE.most;
    if (mine && !kind)
      trading.textContent = t(full ? 'play.business.full' : 'play.business.count', {
        count: estate?.businesses ?? 0,
        most: TRADE.most,
      });
    for (const o of opening) {
      o.button.hidden = !mine || !!kind || full;
      o.button.textContent = t('play.business.open', {
        kind: t(`play.business.kind.${o.kind}`),
        price: BUSINESS[o.kind].setup,
      });
    }
    hours = kind ? Math.min(TRADE.order, TRADE.stock - mine.supplies) : 0;
    supplying.hidden = !hours;
    supplying.textContent = kind ? t('play.business.supply', { hours, price: hours * BUSINESS[kind].supplies }) : '';
    hiring.hidden = !kind || mine.staff >= TRADE.hands;
    hiring.textContent = kind ? t('play.business.hire', { price: hireFee(kind) }) : '';
  };

  const mark = new THREE.Mesh(
    new THREE.BufferGeometry(),
    new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.8, depthWrite: false }),
  );
  mark.frustumCulled = false;
  ctx.stage.scene.add(mark);

  /** Every frame too: the amount grows and the wait runs out without a word from the server. */
  const label = () => {
    if (!estate?.owned.length) return;
    const { due, wait } = collectable(estate, (performance.now() - told) / 1000);
    const text = wait
      ? t('play.property.collect.wait', { due, time: clock(wait) })
      : t('play.property.collect', { due });
    if (collecting.textContent !== text) collecting.textContent = text;
    collecting.disabled = wait > 0;
  };
  const draw = () => {
    info.textContent = view
      ? [
          t(`play.property.${view.owner}`),
          view.owner === 'mine'
            ? t('play.property.resale', { price: view.resale })
            : t('play.property.price', { price: view.price }),
          t('play.property.rent', { rent: view.rentPerDay }),
          estate ? t('play.property.count', { count: estate.owned.length, limit: estate.limit }) : '',
          view.level ? t('play.property.level', { level: view.level }) : '',
        ].join(' ')
      : '';
    // Only somebody with a home has a mahalla.
    mahalla.textContent =
      hashar && estate?.owned.length
        ? t(hashar.paid ? 'play.mahalla.done' : 'play.mahalla.progress', {
            done: hashar.done,
            jobs: hashar.jobs,
            helpers: HASHAR.helpers,
            prize: HASHAR.prize,
          })
        : '';
    const near = offer();
    nearer.textContent = near ? t('play.property.near', near) : '';
    leading.hidden = !near;
    leading.textContent = t('play.way.show');
    looking.textContent = t('play.property.look');
    // No room for one more building: the count above says why there is nothing to press.
    const noRoom = view?.owner === 'free' && !!estate && estate.owned.length >= estate.limit;
    dealing.hidden = !view || view.owner === 'taken' || noRoom;
    const mine = view?.owner === 'mine';
    const asked = mine && sure.armed(view!.id, performance.now());
    dealing.textContent = view ? t(asked ? 'play.sure' : mine ? 'play.property.sell' : 'play.property.buy') : '';
    renovating.hidden = !view?.renovate;
    renovating.textContent = view?.renovate
      ? t('play.property.renovate', { price: view.renovate, level: (view.level ?? 0) + 1 })
      : '';
    collecting.hidden = !estate?.owned.length;
    label();
    mark.visible = !!view;
    mark.geometry.dispose();
    const o = view?.outline ?? [];
    mark.geometry = ribbon(o.length ? [...o, o[0], o[1]] : [], 1.2, ctx.find('ground') ?? (() => undefined));
    mark.material.color.set(view?.owner === 'taken' ? 0xe0655a : view?.owner === 'mine' ? 0x3fd07a : 0x5ab8ff);
    drawBusiness();
  };

  addEventListener('keydown', (e) => {
    if (e.repeat) return;
    if (e.code === 'KeyI') look();
    if (e.code === 'KeyH') collect();
  });
  draw();

  return {
    hear(e: PlayEvent) {
      if (e.type === 'me') view = elsewhere = undefined;
      else if (e.type === 'building') {
        view = e;
        elsewhere = undefined;
      } else if (e.type === 'refused' && e.code === 'no-building') {
        // Without `near` an earlier offer is no longer true either.
        elsewhere = e.near && { near: e.near };
        if (e.near) view = undefined;
      } else if (e.type === 'estate') [estate, told] = [e, performance.now()];
      // A new level may make room for one more building: `estate` itself is not sent again for it.
      else if (e.type === 'level' && estate) estate = { ...estate, limit: deedLimit(e.level) };
      else if (e.type === 'business') shops.set(e.building, e);
      else if (e.type === 'mahalla') hashar = e;
      else return;
      draw();
    },
    /** Every frame: the card closes once the car has driven away. */
    tick() {
      label();
      const player = ctx.find('player');
      if (!player) return;
      if (elsewhere) {
        const { x, z } = player.position;
        elsewhere.from ??= { x, z };
        // Driven well away: the figures are no longer true.
        if (Math.hypot(x - elsewhere.from.x, z - elsewhere.from.z) > 100) {
          elsewhere = undefined;
          draw();
        }
      }
      if (!view) return;
      // Measured to the walls, as the server does: large buildings reach far from any one corner.
      if (distanceTo(view.outline, player.position.x, player.position.z) < PROPERTY.reach + 20) return;
      view = undefined;
      draw();
    },
  };
}
