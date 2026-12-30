// Runs before the game's scripts: the first scene's picture shows at once (ui/scene.css), and a press on «Öynaş» made
// while they are still coming is not lost. A file and not inline: the server's policy refuses inline scripts.
(() => {
  const place = /[?&]scene=(tower|temur|chorsu)(&|$)/.exec(location.search)?.[1];
  if (!place || /[?&]still\b/.test(location.search)) return;
  const page = document.documentElement;
  page.dataset.scene = place;
  addEventListener('click', (e) => e.target.closest?.('#scene-play') && (page.dataset.pressed = ''), true);
})();
