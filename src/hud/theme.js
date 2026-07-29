// CARIOCA HUD — graphic identity. 1970s Rio postcard tropical-deco.
// Warm sunset palette, condensed letterspaced type, chunky sand-bordered panels,
// film grain + scanlines. Injected once as a <style> tag.

export const PALETTE = {
  amber: '#ff9a3d',
  coral: '#ff5e62',
  teal: '#0e7a8a',
  sand: '#f5e6c8',
  ink: '#14100b',
  cream: '#fff3d9',
};

// Procedural warm film-grain tile (canvas → data URI). Zero asset files.
function grainDataURL() {
  try {
    const s = 96;
    const c = document.createElement('canvas');
    c.width = c.height = s;
    const ctx = c.getContext('2d');
    const img = ctx.createImageData(s, s);
    const d = img.data;
    for (let i = 0; i < d.length; i += 4) {
      const v = (95 + Math.random() * 110) | 0;
      d[i] = v;                    // warm-biased noise
      d[i + 1] = (v * 0.88) | 0;
      d[i + 2] = (v * 0.72) | 0;
      d[i + 3] = 13;               // ~5% alpha baked in
    }
    ctx.putImageData(img, 0, 0);
    return c.toDataURL();
  } catch (e) {
    return '';
  }
}

const CSS = `
#hud {
  --cq-amber:#ff9a3d; --cq-coral:#ff5e62; --cq-teal:#0e7a8a;
  --cq-sand:#f5e6c8; --cq-ink:#14100b; --cq-cream:#fff3d9;
  --cq-sand-dim: rgba(245,230,200,.55);
  --cq-font: 'Futura','Avenir Next Condensed','Arial Narrow',sans-serif;
  --cq-mono: ui-monospace,'SF Mono',Menlo,Consolas,monospace;
  font-family: var(--cq-font);
  color: var(--cq-sand);
  -webkit-font-smoothing: antialiased;
}
#hud, #hud * { pointer-events: none !important; user-select: none; box-sizing: border-box; }

/* ---- film grain + scanlines + warm vignette (whole frame, very subtle) ---- */
.cq-grain {
  position: absolute; inset: 0;
  background-image:
    url("__GRAIN__"),
    repeating-linear-gradient(0deg, rgba(12,8,5,.085) 0 1px, transparent 1px 3px),
    radial-gradient(ellipse at 50% 48%, transparent 58%, rgba(64,22,4,.16) 100%);
}

/* ---- shared panel chrome -------------------------------------------------- */
.cq-panel {
  position: absolute;
  background: linear-gradient(172deg, rgba(38,23,12,.86), rgba(20,16,11,.9));
  border: 2px solid var(--cq-sand);
  border-radius: 16px;
  box-shadow: 0 10px 26px rgba(84,28,8,.42), 0 2px 6px rgba(60,20,8,.3),
              inset 0 1px 0 rgba(255,220,160,.22);
}
.cq-ribbon {
  height: 5px; border-radius: 99px; margin-bottom: 9px;
  background: repeating-linear-gradient(90deg,
    var(--cq-amber) 0 16px, var(--cq-coral) 16px 32px,
    var(--cq-teal) 32px 48px, var(--cq-sand) 48px 64px);
  box-shadow: 0 1px 0 rgba(0,0,0,.25);
}
.cq-label {
  font-size: 10px; font-weight: 700; letter-spacing: .3em;
  text-transform: uppercase; color: #ffd9a0;
}

/* ---- staged entrance on game start ---------------------------------------- */
#hud .cq-in { opacity: 0; transform: translateY(-10px); }
#hud.cq-live .cq-in {
  opacity: 1; transform: none;
  transition: opacity .8s ease, transform .8s cubic-bezier(.16,1,.3,1);
}
#hud.cq-live .cq-vitals   { transition-delay: .1s; }
#hud.cq-live .cq-controls { transition-delay: .3s; }
#hud.cq-live .cq-minimap  { transition-delay: .2s; }

/* ---- vitals (top-left): health + money ------------------------------------ */
.cq-vitals { top: 18px; left: 18px; width: 236px; padding: 12px 14px; }
.cq-vitals-head { display: flex; justify-content: space-between; align-items: baseline; }
.cq-vitals-sun { color: var(--cq-amber); font-size: 12px; }
.cq-health-track {
  position: relative; height: 14px; margin-top: 5px; border-radius: 99px;
  background: rgba(245,230,200,.14); border: 1px solid rgba(245,230,200,.35);
  overflow: hidden;
}
.cq-health-fill {
  position: absolute; inset: 0; transform-origin: 0 50%; border-radius: 99px;
  background: linear-gradient(90deg, #f5e6c8 0%, #ffc370 42%, var(--cq-amber) 72%, var(--cq-coral) 100%);
  transition: transform .25s ease-out;
}
.cq-health-fill.low { animation: cqLowHp 1s ease-in-out infinite; }
@keyframes cqLowHp { 50% { opacity: .5; } }
.cq-health-flash { position: absolute; inset: 0; background: #fff; opacity: 0; border-radius: 99px; }
.cq-money { margin-top: 10px; display: flex; align-items: baseline; gap: 8px; position: relative; }
.cq-money-cur { font-size: 13px; font-weight: 700; letter-spacing: .2em; color: var(--cq-amber); }
.cq-money-val {
  font-size: 26px; font-weight: 800; letter-spacing: .05em; color: var(--cq-cream);
  text-shadow: 0 2px 0 rgba(120,40,10,.45); font-variant-numeric: tabular-nums; line-height: 1;
}
.cq-float {
  position: absolute; left: 100%; margin-left: 12px; top: -2px;
  font-size: 17px; font-weight: 800; letter-spacing: .04em; white-space: nowrap; opacity: 0;
}
.cq-float.pos { color: #7ddf8a; text-shadow: 0 0 10px rgba(60,200,90,.5); }
.cq-float.neg { color: var(--cq-coral); text-shadow: 0 0 10px rgba(255,94,98,.5); }

/* ---- wanted stars (top-center) -------------------------------------------- */
.cq-wanted {
  position: absolute; top: 14px; left: 50%; transform: translateX(-50%);
  display: flex; gap: 9px;
  opacity: 0; transition: opacity .6s ease 1.4s;   /* linger, then fade when cleared */
  filter: drop-shadow(0 3px 8px rgba(60,20,10,.5));
}
.cq-wanted.on { opacity: 1; transition-delay: 0s; }
.cq-star {
  font-size: 30px; line-height: 1;
  color: transparent; -webkit-text-stroke: 1.4px rgba(245,230,200,.4);
}
.cq-star.filled {
  -webkit-text-stroke: 1px rgba(120,30,20,.6);
  background: linear-gradient(180deg, #ffe3ae 8%, var(--cq-amber) 55%, var(--cq-coral) 100%);
  -webkit-background-clip: text; background-clip: text;
  filter: drop-shadow(0 0 7px rgba(255,154,61,.65));
}
.cq-wanted.siren .cq-star.filled { animation: cqSiren .8s steps(2, end) infinite; }
@keyframes cqSiren {
  0%, 100% { filter: drop-shadow(0 0 11px rgba(74,163,255,.95)); }
  50%      { filter: drop-shadow(0 0 11px rgba(255,64,68,.95)); }
}

/* ---- mission panel (top-right) -------------------------------------------- */
.cq-mission {
  top: 18px; right: 18px; width: 274px; padding: 12px 14px;
  transform: translateX(118%); opacity: 0;
  transition: transform .55s cubic-bezier(.18,1.25,.3,1), opacity .4s ease;
}
.cq-mission.on { transform: none; opacity: 1; }
.cq-mission-title {
  font-size: 21px; font-weight: 800; letter-spacing: .06em; text-transform: uppercase;
  color: var(--cq-cream); text-shadow: 0 2px 0 rgba(120,40,10,.4); margin-top: 2px;
  line-height: 1.05;
}
.cq-mission-obj {
  font-size: 13px; letter-spacing: .04em; margin-top: 5px; line-height: 1.35;
  color: rgba(245,230,200,.85);
}
.cq-mission-timer {
  display: none; margin-top: 8px;
  font-family: var(--cq-mono); font-size: 34px; font-weight: 700; letter-spacing: .04em;
  color: var(--cq-cream); text-shadow: 0 0 12px rgba(255,154,61,.35);
  font-variant-numeric: tabular-nums; line-height: 1;
}
.cq-mission-timer.show { display: block; }
.cq-mission-timer.urgent { color: var(--cq-coral); animation: cqUrgent .5s ease-in-out infinite; }
@keyframes cqUrgent { 50% { opacity: .5; } }

/* ---- mission stamp (center) ----------------------------------------------- */
.cq-stamp {
  position: absolute; left: 50%; top: 36%;
  transform: translate(-50%,-50%) rotate(-7deg);
  text-align: center; opacity: 0;
}
.cq-stamp.ok   { color: #2cc9da; }
.cq-stamp.fail { color: #ff4448; }
.cq-stamp-box {
  display: inline-block; padding: 10px 34px 13px;
  border: 5px solid currentColor; border-radius: 12px;
  outline: 2px solid currentColor; outline-offset: 4px;
  background: rgba(20,16,11,.25);
}
.cq-stamp-text {
  font-size: 56px; font-weight: 800; letter-spacing: .1em; text-transform: uppercase;
  line-height: 1; text-shadow: 0 4px 18px rgba(0,0,0,.4);
}
.cq-stamp-sub {
  margin-top: 14px; font-size: 20px; font-weight: 800; letter-spacing: .24em;
  text-transform: uppercase; color: var(--cq-cream); text-shadow: 0 2px 8px rgba(0,0,0,.55);
}

/* ---- speedometer (bottom-right) ------------------------------------------- */
.cq-speedo {
  position: absolute; right: 20px; bottom: 20px; width: 150px;
  display: flex; flex-direction: column; align-items: center; gap: 9px;
  opacity: 0; transform: translateY(16px);
  transition: opacity .35s ease, transform .35s cubic-bezier(.2,1.2,.3,1);
}
.cq-speedo.on { opacity: 1; transform: none; }
.cq-speedo-gauge { position: relative; width: 140px; height: 140px; filter: drop-shadow(0 6px 14px rgba(60,20,8,.45)); }
.cq-speedo-gauge svg { position: absolute; inset: 0; overflow: visible; }
.cq-speedo-num {
  position: absolute; inset: 0; display: flex; flex-direction: column;
  align-items: center; justify-content: center; padding-top: 4px;
}
.cq-speedo-kmh {
  font-size: 44px; font-weight: 800; letter-spacing: .02em; color: var(--cq-cream);
  text-shadow: 0 3px 0 rgba(120,40,10,.45); font-variant-numeric: tabular-nums;
  line-height: .95; transition: color .3s;
}
.cq-speedo.redline .cq-speedo-kmh { color: var(--cq-coral); }
.cq-speedo-unit {
  font-size: 11px; letter-spacing: .34em; text-transform: uppercase;
  color: var(--cq-amber); font-weight: 700; margin-top: 3px;
}
.cq-plate {
  padding: 5px 16px 6px;
  background: linear-gradient(180deg, #ffc25e, #f0a63c);   /* old Brazilian yellow plate */
  color: var(--cq-ink); border: 2px solid var(--cq-ink); border-radius: 7px;
  font-size: 15px; font-weight: 800; letter-spacing: .22em; text-transform: uppercase;
  box-shadow: 0 3px 0 rgba(84,28,8,.5), inset 0 1px 0 rgba(255,255,255,.5);
}

/* ---- minimap (bottom-left) ------------------------------------------------ */
.cq-minimap {
  position: absolute; left: 18px; bottom: 18px; width: 200px; height: 200px;
  filter: drop-shadow(0 10px 24px rgba(60,20,8,.5));
}
.cq-minimap canvas { position: absolute; inset: 0; width: 100%; height: 100%; border-radius: 50%; }
.cq-minimap-ring {
  position: absolute; inset: -3px; border-radius: 50%;
  border: 3px solid var(--cq-sand);
  box-shadow: 0 0 0 3px rgba(14,122,138,.55), inset 0 0 26px rgba(4,26,32,.75);
}
.cq-minimap-ring::after {  /* vintage compass-glass gloss */
  content: ''; position: absolute; inset: 0; border-radius: 50%;
  background: radial-gradient(circle at 32% 24%, rgba(255,240,200,.16), transparent 46%);
}
.cq-minimap-n {
  position: absolute; top: -12px; left: 50%; transform: translateX(-50%);
  width: 24px; height: 24px; border-radius: 50%;
  background: linear-gradient(180deg, var(--cq-cream), var(--cq-sand));
  color: var(--cq-ink); font-size: 13px; font-weight: 800;
  display: flex; align-items: center; justify-content: center;
  border: 2px solid rgba(120,70,20,.6); box-shadow: 0 2px 5px rgba(60,20,8,.4);
}

/* ---- contextual prompt (center-bottom) ------------------------------------ */
.cq-prompt {
  position: absolute; left: 50%; bottom: 56px; transform: translate(-50%, 10px);
  display: flex; align-items: center; gap: 10px; padding: 9px 18px;
  background: linear-gradient(180deg, rgba(38,23,12,.88), rgba(20,16,11,.92));
  border: 2px solid var(--cq-sand); border-radius: 999px;
  box-shadow: 0 8px 20px rgba(60,20,8,.45);
  opacity: 0; transition: opacity .22s ease, transform .22s ease;
}
.cq-prompt.on { opacity: 1; transform: translate(-50%, 0); }
.cq-prompt-label {
  font-size: 13px; font-weight: 700; letter-spacing: .16em;
  text-transform: uppercase; color: var(--cq-cream); white-space: nowrap;
  max-width: 64vw; overflow: hidden; text-overflow: ellipsis;
}
.cq-key {
  display: none; min-width: 28px; padding: 3px 9px 5px; border-radius: 7px;
  background: linear-gradient(180deg, #fff6e0, var(--cq-sand) 70%, #e8d2a4);
  color: var(--cq-ink); border: 1px solid #b28d51; border-bottom: 3px solid #8f6c39;
  font-size: 13px; font-weight: 800; letter-spacing: .06em; text-align: center;
  box-shadow: 0 2px 0 rgba(84,40,10,.35);
}
.cq-prompt.haskey .cq-key { display: inline-block; }
.cq-prompt.mission { border-color: var(--cq-coral); box-shadow: 0 8px 20px rgba(140,30,20,.5); }
.cq-prompt.mission .cq-prompt-label { color: #ffd3c2; }

/* ---- toast queue (bottom-center) ------------------------------------------ */
.cq-toasts {
  position: absolute; left: 50%; bottom: 112px; transform: translateX(-50%);
  display: flex; flex-direction: column; align-items: center; gap: 8px;
}
.cq-toast {
  padding: 9px 20px;
  background: linear-gradient(180deg, rgba(12,72,82,.9), rgba(9,52,60,.92));
  border: 2px solid var(--cq-sand); border-radius: 999px;
  color: var(--cq-cream); font-size: 13.5px; font-weight: 700;
  letter-spacing: .12em; text-transform: uppercase;
  box-shadow: 0 8px 20px rgba(8,40,46,.5);
  white-space: nowrap; max-width: 72vw; overflow: hidden; text-overflow: ellipsis;
}

/* ---- damage vignette / low-hp heartbeat / death --------------------------- */
.cq-vignette {
  position: absolute; inset: 0;
  background: radial-gradient(ellipse at center, transparent 46%, rgba(200,30,18,.62) 100%);
  opacity: 0;
}
.cq-lowhp {
  position: absolute; inset: 0;
  background: radial-gradient(ellipse at center, transparent 55%, rgba(190,24,14,.5) 100%);
  opacity: 0;
}
.cq-lowhp.on { animation: cqHeartbeat 1.15s ease-in-out infinite; }
@keyframes cqHeartbeat {
  0%, 100% { opacity: .06; } 12% { opacity: .34; } 24% { opacity: .1; } 36% { opacity: .3; }
}
.cq-death {
  position: absolute; inset: 0;
  display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 14px;
  background: radial-gradient(circle at 50% 44%, rgba(74,6,4,.9), rgba(18,2,2,.97));
  opacity: 0; visibility: hidden;
  transition: opacity .7s ease, visibility 0s linear .7s;
}
.cq-death.on { opacity: 1; visibility: visible; transition: opacity .7s ease; }
.cq-death-title {
  font-size: clamp(58px, 10vw, 128px); font-weight: 800; letter-spacing: .12em;
  color: #fff2d7; line-height: .95; text-transform: uppercase;
  text-shadow: 0 6px 0 rgba(60,4,4,.8), 0 18px 50px rgba(0,0,0,.6);
}
.cq-death-sub {
  font-size: 14px; letter-spacing: .42em; text-transform: uppercase;
  color: rgba(245,230,200,.75); animation: cqPulse 1.5s ease-in-out infinite;
}
@keyframes cqPulse { 50% { opacity: .4; } }

/* ---- controls cheat-sheet (first spawn) ----------------------------------- */
.cq-controls { top: 138px; left: 18px; width: 238px; padding: 12px 14px; }
.cq-controls-row { display: flex; align-items: center; gap: 10px; margin-top: 7px; }
.cq-controls .cq-key { display: inline-block; font-size: 11px; min-width: 24px; padding: 2px 7px 3px; }
.cq-controls-desc {
  font-size: 12px; letter-spacing: .08em; text-transform: uppercase;
  color: rgba(245,230,200,.8);
}
#hud .cq-controls.off { opacity: 0; visibility: hidden;
  transition: opacity 1.2s ease, visibility 0s linear 1.2s; transition-delay: 0s, 1.2s; }

/* ---- small screens -------------------------------------------------------- */
@media (max-width: 760px) {
  .cq-minimap { width: 150px; height: 150px; }
  .cq-vitals { width: 200px; }
  .cq-mission { width: 224px; }
  .cq-speedo { transform-origin: 100% 100%; }
  .cq-speedo.on { transform: scale(.82); }
  .cq-controls { display: none; }
  .cq-stamp-text { font-size: 40px; }
}
`;

export function injectHudStyles() {
  if (document.getElementById('cq-hud-style')) return;
  const style = document.createElement('style');
  style.id = 'cq-hud-style';
  style.textContent = CSS.replace('__GRAIN__', grainDataURL());
  document.head.appendChild(style);
}
