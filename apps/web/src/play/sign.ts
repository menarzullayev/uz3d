// The sign that floats over a waiting passenger: somebody with a hand up, the same size on the screen from far and near.
import * as THREE from 'three';

export function passengerSign(): THREE.Sprite {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const g = canvas.getContext('2d')!;
  g.fillStyle = '#ffc53d';
  g.strokeStyle = g.fillStyle;
  g.beginPath();
  g.arc(64, 60, 56, 0, 7);
  g.fill();
  // The point of the pin, down to the place.
  g.beginPath();
  g.moveTo(44, 108);
  g.lineTo(64, 128);
  g.lineTo(84, 108);
  g.fill();
  g.fillStyle = g.strokeStyle = '#14213d';
  g.beginPath();
  g.arc(58, 32, 12, 0, 7);
  g.fill();
  g.lineWidth = 11;
  g.lineCap = 'round';
  g.lineJoin = 'round';
  g.beginPath();
  g.moveTo(58, 50); // body
  g.lineTo(58, 76);
  g.moveTo(58, 76); // legs
  g.lineTo(46, 100);
  g.moveTo(58, 76);
  g.lineTo(70, 100);
  g.moveTo(58, 54); // the hand that is up
  g.lineTo(84, 42);
  g.lineTo(90, 18);
  g.moveTo(58, 54);
  g.lineTo(38, 74);
  g.stroke();
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(
    new THREE.SpriteMaterial({ map, sizeAttenuation: false, depthTest: false, transparent: true, fog: false }),
  );
  sprite.scale.setScalar(0.09);
  sprite.center.set(0.5, 0); // the pin's point is the place
  sprite.renderOrder = 10;
  return sprite;
}
