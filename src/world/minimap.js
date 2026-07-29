// minimap.js — pre-drawn 512×512 schematic of Rio for the HUD.
import { WORLD, groundHeight, hillHeight, shorelineX } from './terrain.js';

export function buildMinimap(roadGraph, landmarks) {
  const SIZE = 512;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = SIZE;
  const g = canvas.getContext('2d');

  const toPx = (x) => ((x + WORLD) / (WORLD * 2)) * SIZE;

  // terrain sampling: water / sand / city / green morros
  const CELL = 4;
  for (let py = 0; py < SIZE; py += CELL) {
    for (let px = 0; px < SIZE; px += CELL) {
      const x = (px / SIZE) * WORLD * 2 - WORLD;
      const z = (py / SIZE) * WORLD * 2 - WORLD;
      const h = groundHeight(x, z);
      let color;
      if (h < -0.45) {
        color = '#1b4d6e';
      } else if (x > shorelineX(z) - 70 && hillHeight(x, z) < 6) {
        color = '#e9d9a8'; // Copacabana sand
      } else {
        const hill = hillHeight(x, z);
        if (hill > 5) {
          const t = Math.min(1, hill / 160);
          const r = Math.round(62 - t * 24), gg = Math.round(118 - t * 34), b = Math.round(56 - t * 18);
          color = `rgb(${r},${gg},${b})`;
        } else {
          color = '#cfc7b4'; // city ground
        }
      }
      g.fillStyle = color;
      g.fillRect(px, py, CELL, CELL);
    }
  }

  // roads
  g.strokeStyle = '#f5f2e8';
  g.lineWidth = 2.4;
  g.lineCap = 'round';
  g.beginPath();
  for (const [a, b] of roadGraph.edges) {
    const A = roadGraph.nodes[a], B = roadGraph.nodes[b];
    g.moveTo(toPx(A.x), toPx(A.z));
    g.lineTo(toPx(B.x), toPx(B.z));
  }
  g.stroke();

  // landmark icons
  function icon(lm, draw, label) {
    if (!lm) return;
    const x = toPx(lm.x), y = toPx(lm.z);
    draw(x, y);
    if (label) {
      g.font = 'bold 11px Futura, "Avenir Next Condensed", sans-serif';
      g.fillStyle = 'rgba(255,255,255,0.92)';
      g.strokeStyle = 'rgba(0,0,0,0.55)';
      g.lineWidth = 2.5;
      g.strokeText(label, x + 7, y + 4);
      g.fillText(label, x + 7, y + 4);
    }
  }
  icon(landmarks.cristo, (x, y) => {
    g.strokeStyle = '#ffe9c4'; g.lineWidth = 2.6;
    g.beginPath();
    g.moveTo(x, y - 7); g.lineTo(x, y + 5);
    g.moveTo(x - 5, y - 2); g.lineTo(x + 5, y - 2);
    g.stroke();
  }, 'Cristo');
  icon(landmarks.paoDeAcucar, (x, y) => {
    g.fillStyle = '#b9b2a4';
    g.beginPath(); g.arc(x, y, 5, Math.PI, 0); g.closePath(); g.fill();
  }, 'Pão de Açúcar');
  icon(landmarks.maracana, (x, y) => {
    g.strokeStyle = '#fefefe'; g.lineWidth = 3;
    g.beginPath(); g.arc(x, y, 6, 0, Math.PI * 2); g.stroke();
  }, 'Maracanã');
  icon(landmarks.praia, (x, y) => {
    g.fillStyle = '#ff8c42';
    g.beginPath(); g.arc(x, y, 4, 0, Math.PI * 2); g.fill();
  }, 'Copacabana');
  icon(landmarks.favela, (x, y) => {
    g.fillStyle = '#e8873a';
    g.fillRect(x - 4, y - 4, 8, 8);
  }, 'Favela');

  return {
    canvas,
    worldToMap(x, z) {
      return { u: (x + WORLD) / (WORLD * 2), v: (z + WORLD) / (WORLD * 2) };
    },
  };
}
