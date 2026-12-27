// One minute of driving up and down a street, measuring every frame: run inside the game's page with `?debug` by the
// phone tool (bench.mjs, over the cable) and by the check page a phone opens itself (deploy/check).
(async () => {
  const d = window.uz3dDrive,
    stage = window.uz3d.stage,
    start = d.player.position.clone();
  const times = [],
    seconds = [];
  const ratio = () => +stage.renderer.getPixelRatio().toFixed(2);
  const press = (key, on) => (on ? d.keys.add(key) : d.keys.delete(key));
  const ahead = [Math.sin(d.player.yaw), Math.cos(d.player.yaw)];
  const begun = performance.now();
  let last = begun,
    mark = begun,
    count = 0,
    way = 1,
    turns = 0,
    metres = 0,
    back = 0,
    stood = 0;
  let was = start.clone();
  await new Promise((done) => {
    const tick = () => {
      const t = performance.now();
      const dt = t - last;
      times.push(dt);
      last = t;
      count++;
      if (t - mark >= 1000) {
        seconds.push([Math.round((count * 1000) / (t - mark)), ratio()]);
        mark = t;
        count = 0;
      }
      const at = d.player.position,
        speed = Math.abs(d.player.speed);
      metres += Math.hypot(at.x - was.x, at.z - was.z);
      was = at.clone();
      const along = (at.x - start.x) * ahead[0] + (at.z - start.z) * ahead[1];
      if (way > 0 ? along > 120 : along < 0) {
        way = -way;
        turns++;
      }
      // Steer at a point of the line a little further on; left (a) makes the yaw grow.
      const aim = along + way * 14;
      const off = Math.atan2(start.x + ahead[0] * aim - at.x, start.z + ahead[1] * aim - at.z) - d.player.yaw;
      const turn = Math.atan2(Math.sin(off), Math.cos(off));
      // Against a kerb or a wall: back away with the wheel the other way, as a driver would.
      stood = speed < 0.5 && !back ? stood + dt : 0;
      if (stood > 1500) back = t + 1200;
      if (back && t > back) back = 0;
      press('w', !back && speed < 9);
      press('s', !!back);
      press('a', back ? turn < 0 : turn > 0.08);
      press('d', back ? turn > 0 : turn < -0.08);
      t - begun < (window.uz3dSeconds ?? 60) * 1000 ? requestAnimationFrame(tick) : done();
    };
    requestAnimationFrame(tick);
  });
  for (const key of ['w', 's', 'a', 'd']) d.keys.delete(key);
  times.sort((a, b) => a - b);
  return {
    tier: stage.quality.tier,
    frames: 0,
    fps: +((times.length * 1000) / (last - begun)).toFixed(1),
    p95ms: +times[Math.floor(times.length * 0.95)].toFixed(2),
    ...stage.counters(),
    pixelRatio: ratio(),
    metres: Math.round(metres),
    turns,
    seconds,
  };
})();
