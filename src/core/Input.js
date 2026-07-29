export class Input {
  constructor(game) {
    this.game = game;
    this.down = new Set();
    this.justPressed = new Set();
    this.mouse = { dx: 0, dy: 0, buttons: new Set(), wheel: 0 };
    this.pointerLocked = false;
    this._frameDx = 0;
    this._frameDy = 0;
    this._frameWheel = 0;

    window.addEventListener('keydown', (e) => {
      if (e.repeat) return;
      this.down.add(e.code);
      this.justPressed.add(e.code);
      if (['Space', 'KeyE', 'KeyH'].includes(e.code)) e.preventDefault();
    });
    window.addEventListener('keyup', (e) => this.down.delete(e.code));
    window.addEventListener('blur', () => this.down.clear());

    document.addEventListener('mousemove', (e) => {
      if (!this.pointerLocked) return;
      this._frameDx += e.movementX;
      this._frameDy += e.movementY;
    });
    document.addEventListener('mousedown', (e) => this.mouse.buttons.add(e.button));
    document.addEventListener('mouseup', (e) => this.mouse.buttons.delete(e.button));
    document.addEventListener('wheel', (e) => { this._frameWheel += Math.sign(e.deltaY); }, { passive: true });
    document.addEventListener('pointerlockchange', () => {
      this.pointerLocked = document.pointerLockElement != null;
      if (!this.pointerLocked) this.down.clear();
    });
  }

  isDown(code) { return this.down.has(code); }
  pressed(code) { return this.justPressed.has(code); }

  // called by main.js at the START of each frame
  beginFrame() {
    this.mouse.dx = this._frameDx;
    this.mouse.dy = this._frameDy;
    this.mouse.wheel = this._frameWheel;
    this._frameDx = 0;
    this._frameDy = 0;
    this._frameWheel = 0;
  }

  // called by main.js at the END of each frame
  endFrame() { this.justPressed.clear(); }

  update() {}
}
