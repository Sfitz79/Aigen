import assert from 'node:assert/strict';
import { buildTrueToProductPrompt } from '../src/lib/advertVisual.js';

const parts = {
  case: 'Fractal Design North XL black case',
  gpu: 'NVIDIA GeForce RTX 5070 Ti',
  cpu: 'AMD Ryzen 7 9800X3D',
  cooler: 'Arctic Liquid Freezer III 360',
  ram: '32GB DDR5 memory',
  motherboard: 'MSI X870 Tomahawk WiFi',
  storage: '2TB NVMe SSD',
  psu: '850W modular power supply'
};
const prompt = buildTrueToProductPrompt({
  parts,
  scene: 'a clean studio product photography setup',
  anchoredCase: true
}).toLowerCase();

for (const component of Object.values(parts)) {
  assert.ok(prompt.includes(component.toLowerCase()), `render prompt omits selected component: ${component}`);
}

for (const requiredDirection of [
  'fully assembled custom desktop gaming pc',
  'large clear tempered-glass side panel facing the camera',
  'completed internal build is fully visible and sharply lit',
  'gpu seated in the motherboard pcie slot',
  'cpu under its selected cooler',
  'ram in the dimm slots',
  'storage installed',
  'psu fitted in the lower shroud'
]) {
  assert.ok(prompt.includes(requiredDirection), `render prompt omits internal-build direction: ${requiredDirection}`);
}

for (const exclusion of [
  'do not hide the interior',
  'use a solid side panel',
  'show an empty case',
  'place loose parts outside it'
]) {
  assert.ok(prompt.includes(exclusion), `render prompt omits visual exclusion: ${exclusion}`);
}
console.log('PASS complete-build render prompt includes selected parts and visible-internals constraints.');
