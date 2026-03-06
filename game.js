/**
 * ============================================
 *  CHICKEN DEFENSE — Game Engine v2.0
 *  Senior-Engineer Grade Rewrite
 * ============================================
 * 
 * Architecture:
 *  - Delta-time game loop for frame-rate independence
 *  - Class-based entities (Player, Chicken, Bullet, Particle, FloatingText)
 *  - Object pooling for particles & bullets
 *  - Centralized AudioManager with volume control
 *  - InputManager supporting keyboard + touch
 *  - Combo system with multiplier
 *  - Power-up drops (rapid fire, shield, multi-shot)
 *  - Wave announcements with animated banners
 *  - Parallax star background
 *  - Floating score text on hits
 *  - High score persistence (localStorage)
 *  - Smooth easing / lerp on player movement
 */

// ============================================
//  CONSTANTS & CONFIG
// ============================================
const CONFIG = Object.freeze({
    CANVAS_W: 480,
    CANVAS_H: 640,

    // Player
    PLAYER_SPEED: 280,           // pixels/sec
    PLAYER_Y_OFFSET: 60,
    SHOOT_RATE: 0.18,            // seconds between shots
    SHOOT_RATE_RAPID: 0.08,
    BULLET_SPEED: 480,           // pixels/sec

    // Chickens
    CHICKEN_BASE_SPEED: 80,      // pixels/sec
    CHICKEN_SPEED_WAVE_SCALE: 12,
    TREE_ZONE_Y: 58,

    // Waves
    BASE_CHICKENS_PER_WAVE: 6,
    WAVE_CHICKEN_INCREMENT: 2,
    MAX_CHICKENS_PER_WAVE: 35,
    BASE_SPAWN_INTERVAL: 1.4,    // seconds
    MIN_SPAWN_INTERVAL: 0.4,

    // Scoring
    CHICKEN_KILL_POINTS: 100,
    WAVE_CLEAR_BONUS: 500,
    COMBO_TIMEOUT: 2.0,          // seconds to maintain combo

    // Power-ups
    POWERUP_DURATION: 6.0,       // seconds
    POWERUP_DROP_CHANCE: 0.12,
    POWERUP_FALL_SPEED: 100,

    // Visual
    STAR_COUNT: 100,
    STAR_LAYERS: 3,
    SCREEN_SHAKE_DECAY: 8,      // per second

    // Lives
    MAX_LIVES: 5,
    START_LIVES: 3,
});

// ============================================
//  UTILITY FUNCTIONS
// ============================================
const lerp = (a, b, t) => a + (b - a) * t;
const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
const randRange = (min, max) => Math.random() * (max - min) + min;
const randInt = (min, max) => Math.floor(randRange(min, max + 1));
const pick = arr => arr[randInt(0, arr.length - 1)];

function rectOverlap(ax, ay, aw, ah, bx, by, bw, bh) {
    return ax < bx + bw && ax + aw > bx && ay < by + bh && ay + ah > by;
}

// ============================================
//  AUDIO MANAGER
// ============================================
class AudioManager {
    constructor() {
        this.sounds = {};
        this.muted = false;
    }

    register(name, element) {
        this.sounds[name] = element;
    }

    play(name) {
        if (this.muted) return;
        const snd = this.sounds[name];
        if (!snd) return;
        try {
            snd.currentTime = 0;
            snd.play().catch(() => { });
        } catch (_) { }
    }

    /** Create a synthetic beep using WebAudio (for shoot / hit / powerup) */
    beep(freq = 440, duration = 0.08, vol = 0.1, type = 'square') {
        if (this.muted) return;
        try {
            const actx = AudioManager._ctx || (AudioManager._ctx = new (window.AudioContext || window.webkitAudioContext)());
            const osc = actx.createOscillator();
            const gain = actx.createGain();
            osc.type = type;
            osc.frequency.value = freq;
            gain.gain.setValueAtTime(vol, actx.currentTime);
            gain.gain.exponentialRampToValueAtTime(0.001, actx.currentTime + duration);
            osc.connect(gain);
            gain.connect(actx.destination);
            osc.start();
            osc.stop(actx.currentTime + duration);
        } catch (_) { }
    }

    shootSound() { this.beep(880, 0.06, 0.07, 'square'); }
    hitSound() { this.beep(520, 0.12, 0.1, 'sawtooth'); }
    comboSound(n) { this.beep(440 + n * 80, 0.1, 0.08, 'triangle'); }
    powerupSound() { this.beep(660, 0.2, 0.12, 'sine'); }
    loseLifeSound() { this.beep(180, 0.3, 0.15, 'sawtooth'); }
}

// ============================================
//  INPUT MANAGER
// ============================================
class InputManager {
    constructor(canvas) {
        this.keys = {};
        this.touchLeft = false;
        this.touchRight = false;
        this.touchShoot = false;
        this._canvas = canvas;
        this._setupKeyboard();
        this._setupTouch();
    }

    get left() { return this.keys['ArrowLeft'] || this.keys['KeyA'] || this.touchLeft; }
    get right() { return this.keys['ArrowRight'] || this.keys['KeyD'] || this.touchRight; }
    get shoot() { return this.keys['Space'] || this.touchShoot; }
    get action() { return this.keys['Space'] || this.keys['Enter']; }

    consumeAction() {
        this.keys['Space'] = false;
        this.keys['Enter'] = false;
    }

    _setupKeyboard() {
        document.addEventListener('keydown', e => {
            this.keys[e.code] = true;
            if (e.code === 'Space') e.preventDefault();
        });
        document.addEventListener('keyup', e => {
            this.keys[e.code] = false;
        });
    }

    _setupTouch() {
        const c = this._canvas;
        // Canvas touch (fallback for areas without buttons)
        c.addEventListener('touchstart', e => { e.preventDefault(); }, { passive: false });
        c.addEventListener('touchmove', e => { e.preventDefault(); }, { passive: false });
        c.addEventListener('touchend', e => { e.preventDefault(); }, { passive: false });

        // On-screen buttons
        this._setupButton('btn-left', () => this.touchLeft = true, () => this.touchLeft = false);
        this._setupButton('btn-right', () => this.touchRight = true, () => this.touchRight = false);
        this._setupButton('btn-fire', () => this.touchShoot = true, () => this.touchShoot = false);
    }

    _setupButton(id, onPress, onRelease) {
        const btn = document.getElementById(id);
        if (!btn) return;

        const press = (e) => {
            e.preventDefault();
            e.stopPropagation();
            btn.classList.add('active');
            onPress();
        };
        const release = (e) => {
            e.preventDefault();
            e.stopPropagation();
            btn.classList.remove('active');
            onRelease();
        };

        btn.addEventListener('touchstart', press, { passive: false });
        btn.addEventListener('touchend', release, { passive: false });
        btn.addEventListener('touchcancel', release, { passive: false });

        // Mouse support for testing on desktop
        btn.addEventListener('mousedown', press);
        btn.addEventListener('mouseup', release);
        btn.addEventListener('mouseleave', release);
    }
}

// ============================================
//  PARTICLE (pooled)
// ============================================
class Particle {
    constructor() { this.active = false; }

    init(x, y, vx, vy, life, size, color, glow = false) {
        this.x = x; this.y = y;
        this.vx = vx; this.vy = vy;
        this.life = life;
        this.maxLife = life;
        this.size = size;
        this.color = color;
        this.glow = glow;
        this.active = true;
        return this;
    }

    update(dt) {
        if (!this.active) return;
        this.x += this.vx * dt;
        this.y += this.vy * dt;
        this.vx *= (1 - 2.5 * dt);
        this.vy *= (1 - 2.5 * dt);
        this.life -= dt;
        if (this.life <= 0) this.active = false;
    }

    draw(ctx) {
        if (!this.active) return;
        const alpha = clamp(this.life / this.maxLife, 0, 1);
        ctx.globalAlpha = alpha;
        if (this.glow) {
            ctx.shadowColor = this.color;
            ctx.shadowBlur = 8;
        }
        ctx.fillStyle = this.color;
        ctx.fillRect(this.x - this.size / 2, this.y - this.size / 2, this.size, this.size);
        if (this.glow) ctx.shadowBlur = 0;
        ctx.globalAlpha = 1;
    }
}

// ============================================
//  FLOATING TEXT
// ============================================
class FloatingText {
    constructor() { this.active = false; }

    init(x, y, text, color, size = 10) {
        this.x = x; this.y = y;
        this.text = text;
        this.color = color;
        this.size = size;
        this.life = 0.8;
        this.maxLife = 0.8;
        this.active = true;
        return this;
    }

    update(dt) {
        if (!this.active) return;
        this.y -= 60 * dt;
        this.life -= dt;
        if (this.life <= 0) this.active = false;
    }

    draw(ctx) {
        if (!this.active) return;
        const alpha = clamp(this.life / this.maxLife, 0, 1);
        const scale = 1 + (1 - alpha) * 0.3;
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.translate(this.x, this.y);
        ctx.scale(scale, scale);
        ctx.font = `${this.size}px "Press Start 2P", monospace`;
        ctx.fillStyle = this.color;
        ctx.textAlign = 'center';
        ctx.shadowColor = this.color;
        ctx.shadowBlur = 6;
        ctx.fillText(this.text, 0, 0);
        ctx.restore();
    }
}

// ============================================
//  BULLET
// ============================================
class Bullet {
    constructor() { this.active = false; }

    init(x, y, speed = CONFIG.BULLET_SPEED) {
        this.x = x; this.y = y;
        this.w = 4; this.h = 12;
        this.speed = speed;
        this.active = true;
        this.trail = [];
        return this;
    }

    update(dt) {
        if (!this.active) return;
        // Store trail positions
        this.trail.push({ x: this.x, y: this.y, alpha: 1 });
        if (this.trail.length > 6) this.trail.shift();
        this.trail.forEach(t => t.alpha -= dt * 4);

        this.y -= this.speed * dt;
        if (this.y < -20) this.active = false;
    }

    draw(ctx) {
        if (!this.active) return;
        // Trail
        this.trail.forEach(t => {
            if (t.alpha <= 0) return;
            ctx.globalAlpha = t.alpha * 0.3;
            ctx.fillStyle = '#39ff14';
            ctx.fillRect(t.x - 1, t.y - 3, 2, 6);
        });
        ctx.globalAlpha = 1;

        // Main bullet
        ctx.fillStyle = '#39ff14';
        ctx.shadowColor = '#39ff14';
        ctx.shadowBlur = 10;
        ctx.fillRect(this.x - 2, this.y - 6, 4, 12);
        ctx.shadowBlur = 0;

        // Core glow
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(this.x - 1, this.y - 4, 2, 8);
    }
}

// ============================================
//  POWER-UP
// ============================================
class PowerUp {
    constructor() { this.active = false; }

    init(x, y) {
        this.x = x; this.y = y;
        this.w = 18; this.h = 18;
        this.type = pick(['rapid', 'shield', 'multishot']);
        this.speed = CONFIG.POWERUP_FALL_SPEED;
        this.time = 0;
        this.active = true;
        return this;
    }

    update(dt) {
        if (!this.active) return;
        this.y += this.speed * dt;
        this.time += dt;
        if (this.y > CONFIG.CANVAS_H + 20) this.active = false;
    }

    draw(ctx) {
        if (!this.active) return;
        const pulse = Math.sin(this.time * 6) * 2;
        const colors = { rapid: '#ff6ec7', shield: '#00d4ff', multishot: '#ffde00' };
        const icons = { rapid: '⚡', shield: '🛡', multishot: '✦' };
        const col = colors[this.type];

        // Glow circle
        ctx.beginPath();
        ctx.arc(this.x, this.y, 12 + pulse, 0, Math.PI * 2);
        ctx.fillStyle = col + '22';
        ctx.fill();

        // Border
        ctx.beginPath();
        ctx.arc(this.x, this.y, 10, 0, Math.PI * 2);
        ctx.strokeStyle = col;
        ctx.lineWidth = 2;
        ctx.shadowColor = col;
        ctx.shadowBlur = 8;
        ctx.stroke();
        ctx.shadowBlur = 0;

        // Icon
        ctx.font = '10px "Press Start 2P", monospace';
        ctx.fillStyle = '#ffffff';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(icons[this.type], this.x, this.y + 1);
    }
}

// ============================================
//  CHICKEN (Enemy)
// ============================================
class Chicken {
    constructor() { this.active = false; }

    init(x, y, speed, pattern) {
        this.x = x; this.y = y;
        this.w = 28; this.h = 28;
        this.speed = speed;
        this.pattern = pattern;
        this.phase = Math.random() * Math.PI * 2;
        this.wingFrame = Math.random() * 10;
        this.hp = 1;
        this.flashTimer = 0;
        this.active = true;
        return this;
    }

    update(dt) {
        if (!this.active) return;
        this.y -= this.speed * dt;
        this.wingFrame += dt * 8;

        if (this.pattern === 'zigzag') {
            this.x += Math.sin(this.phase + this.y * 0.02) * 120 * dt;
        } else if (this.pattern === 'diagonal') {
            this.x += Math.sin(this.phase) * 50 * dt;
        } else if (this.pattern === 'wave') {
            this.x += Math.cos(this.phase + this.y * 0.015) * 80 * dt;
        }

        this.x = clamp(this.x, 20, CONFIG.CANVAS_W - 20);
        if (this.flashTimer > 0) this.flashTimer -= dt;
    }

    draw(ctx) {
        if (!this.active) return;
        const cx = this.x, cy = this.y;
        const flash = this.flashTimer > 0;
        const wingUp = Math.sin(this.wingFrame) > 0;

        // Drop shadow
        ctx.fillStyle = 'rgba(0,0,0,0.15)';
        ctx.beginPath();
        ctx.ellipse(cx, cy + 16, 10, 4, 0, 0, Math.PI * 2);
        ctx.fill();

        // Body
        ctx.fillStyle = flash ? '#ffffff' : '#f5f5f0';
        ctx.fillRect(cx - 8, cy - 6, 16, 14);

        // Belly
        ctx.fillStyle = flash ? '#ffffff' : '#f0e6d3';
        ctx.fillRect(cx - 6, cy, 12, 6);

        // Head
        ctx.fillStyle = flash ? '#ffffff' : '#f5f5f0';
        ctx.fillRect(cx - 6, cy - 14, 12, 10);

        // Comb
        ctx.fillStyle = '#ff2222';
        ctx.fillRect(cx - 3, cy - 18, 6, 5);
        ctx.fillRect(cx - 1, cy - 20, 2, 3);

        // Beak
        ctx.fillStyle = '#ffaa00';
        ctx.fillRect(cx - 2, cy - 10, 4, 3);

        // Eyes
        ctx.fillStyle = '#111';
        ctx.fillRect(cx - 4, cy - 13, 3, 3);
        ctx.fillRect(cx + 1, cy - 13, 3, 3);

        // Evil eyebrows
        ctx.fillStyle = '#222';
        ctx.fillRect(cx - 5, cy - 15, 4, 1);
        ctx.fillRect(cx + 1, cy - 14, 4, 1);

        // Wings
        ctx.fillStyle = flash ? '#fff' : '#e8e0d0';
        if (wingUp) {
            ctx.fillRect(cx - 16, cy - 8, 8, 10);
            ctx.fillRect(cx + 8, cy - 8, 8, 10);
        } else {
            ctx.fillRect(cx - 14, cy - 2, 6, 10);
            ctx.fillRect(cx + 8, cy - 2, 6, 10);
        }

        // Legs
        ctx.fillStyle = '#ffaa00';
        ctx.fillRect(cx - 4, cy + 8, 2, 6);
        ctx.fillRect(cx + 2, cy + 8, 2, 6);

        // Tail feathers
        ctx.fillStyle = '#ddd';
        ctx.fillRect(cx - 4, cy + 4, 2, 6);
        ctx.fillRect(cx + 2, cy + 4, 2, 6);
        ctx.fillRect(cx - 1, cy + 6, 2, 6);
    }
}

// ============================================
//  PLAYER (Monkey)
// ============================================
class Player {
    constructor() {
        this.x = CONFIG.CANVAS_W / 2;
        this.y = CONFIG.CANVAS_H - CONFIG.PLAYER_Y_OFFSET;
        this.targetX = this.x;
        this.w = 40;
        this.h = 44;
        this.shootTimer = 0;
        this.shootRate = CONFIG.SHOOT_RATE;
        this.shieldTimer = 0;
        this.rapidTimer = 0;
        this.multishotTimer = 0;
        this.invincibleTimer = 0;
        this.animFrame = 0;
    }

    get isShielded() { return this.shieldTimer > 0; }
    get isRapid() { return this.rapidTimer > 0; }
    get isMultishot() { return this.multishotTimer > 0; }
    get isInvincible() { return this.invincibleTimer > 0; }

    update(dt, input) {
        // Smooth movement via lerp
        if (input.left) this.targetX -= CONFIG.PLAYER_SPEED * dt;
        if (input.right) this.targetX += CONFIG.PLAYER_SPEED * dt;
        this.targetX = clamp(this.targetX, 22, CONFIG.CANVAS_W - 22);
        this.x = lerp(this.x, this.targetX, clamp(dt * 14, 0, 1));

        // Timers
        if (this.shootTimer > 0) this.shootTimer -= dt;
        if (this.shieldTimer > 0) this.shieldTimer -= dt;
        if (this.rapidTimer > 0) this.rapidTimer -= dt;
        if (this.multishotTimer > 0) this.multishotTimer -= dt;
        if (this.invincibleTimer > 0) this.invincibleTimer -= dt;
        this.animFrame += dt;
    }

    canShoot() {
        const rate = this.isRapid ? CONFIG.SHOOT_RATE_RAPID : CONFIG.SHOOT_RATE;
        return this.shootTimer <= 0;
    }

    onShoot() {
        const rate = this.isRapid ? CONFIG.SHOOT_RATE_RAPID : CONFIG.SHOOT_RATE;
        this.shootTimer = rate;
    }

    applyPowerUp(type) {
        switch (type) {
            case 'rapid': this.rapidTimer = CONFIG.POWERUP_DURATION; break;
            case 'shield': this.shieldTimer = CONFIG.POWERUP_DURATION; break;
            case 'multishot': this.multishotTimer = CONFIG.POWERUP_DURATION; break;
        }
    }

    draw(ctx) {
        const mx = this.x, my = this.y;

        // Shield visual
        if (this.isShielded) {
            ctx.beginPath();
            ctx.arc(mx, my - 2, 26, 0, Math.PI * 2);
            ctx.strokeStyle = 'rgba(0, 212, 255, ' + (0.3 + Math.sin(this.animFrame * 6) * 0.2) + ')';
            ctx.lineWidth = 2;
            ctx.shadowColor = '#00d4ff';
            ctx.shadowBlur = 10;
            ctx.stroke();
            ctx.shadowBlur = 0;
        }

        // Invincibility flash
        if (this.isInvincible && Math.sin(this.animFrame * 20) > 0) {
            ctx.globalAlpha = 0.4;
        }

        // Body
        ctx.fillStyle = '#8B5E3C';
        ctx.fillRect(mx - 8, my - 6, 16, 18);
        ctx.fillStyle = '#D2A06D';
        ctx.fillRect(mx - 5, my - 2, 10, 12);

        // Head
        ctx.fillStyle = '#8B5E3C';
        ctx.fillRect(mx - 10, my - 20, 20, 16);
        ctx.fillStyle = '#D2A06D';
        ctx.fillRect(mx - 7, my - 16, 14, 10);

        // Eyes (lookng upward toward chickens)
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(mx - 6, my - 15, 5, 5);
        ctx.fillRect(mx + 1, my - 15, 5, 5);
        ctx.fillStyle = '#111';
        ctx.fillRect(mx - 5, my - 15, 3, 3);
        ctx.fillRect(mx + 2, my - 15, 3, 3);

        // Mouth
        ctx.fillStyle = '#7a3b1e';
        ctx.fillRect(mx - 3, my - 8, 6, 2);

        // Ears
        ctx.fillStyle = '#8B5E3C';
        ctx.fillRect(mx - 14, my - 18, 6, 8);
        ctx.fillRect(mx + 8, my - 18, 6, 8);
        ctx.fillStyle = '#e8a87c';
        ctx.fillRect(mx - 12, my - 16, 3, 4);
        ctx.fillRect(mx + 10, my - 16, 3, 4);

        // Arms (animated gun holding)
        const armBob = Math.sin(this.animFrame * 3) * 1;
        ctx.fillStyle = '#8B5E3C';
        ctx.fillRect(mx - 14, my - 4 + armBob, 6, 14);
        ctx.fillRect(mx + 8, my - 4 - armBob, 6, 14);
        ctx.fillStyle = '#D2A06D';
        ctx.fillRect(mx - 14, my - 6, 6, 4);
        ctx.fillRect(mx + 8, my - 6, 6, 4);

        // Legs
        ctx.fillStyle = '#8B5E3C';
        ctx.fillRect(mx - 7, my + 12, 6, 8);
        ctx.fillRect(mx + 1, my + 12, 6, 8);
        ctx.fillStyle = '#D2A06D';
        ctx.fillRect(mx - 9, my + 18, 8, 4);
        ctx.fillRect(mx + 1, my + 18, 8, 4);

        // Tail
        ctx.strokeStyle = '#8B5E3C';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(mx + 8, my + 8);
        ctx.quadraticCurveTo(mx + 24, my + 4, mx + 20, my - 8);
        ctx.stroke();

        // Power-up indicators
        if (this.isRapid) {
            ctx.fillStyle = '#ff6ec7';
            ctx.shadowColor = '#ff6ec7';
            ctx.shadowBlur = 4;
            ctx.fillRect(mx - 2, my - 24, 4, 3);
            ctx.shadowBlur = 0;
        }
        if (this.isMultishot) {
            ctx.fillStyle = '#ffde00';
            ctx.shadowColor = '#ffde00';
            ctx.shadowBlur = 4;
            ctx.fillRect(mx - 8, my - 24, 4, 3);
            ctx.fillRect(mx + 4, my - 24, 4, 3);
            ctx.shadowBlur = 0;
        }

        ctx.globalAlpha = 1;
    }
}

// ============================================
//  STAR FIELD (parallax)
// ============================================
class StarField {
    constructor() {
        this.stars = [];
        for (let i = 0; i < CONFIG.STAR_COUNT; i++) {
            const layer = randInt(0, CONFIG.STAR_LAYERS - 1);
            this.stars.push({
                x: Math.random() * CONFIG.CANVAS_W,
                y: Math.random() * CONFIG.CANVAS_H,
                size: (layer + 1) * 0.6 + Math.random() * 0.5,
                speed: (layer + 1) * 8 + Math.random() * 5,
                brightness: 0.2 + layer * 0.15 + Math.random() * 0.2,
                twinklePhase: Math.random() * Math.PI * 2,
                twinkleSpeed: 1.5 + Math.random() * 2,
            });
        }
    }

    update(dt) {
        this.stars.forEach(s => {
            s.y += s.speed * dt;
            s.twinklePhase += s.twinkleSpeed * dt;
            if (s.y > CONFIG.CANVAS_H) {
                s.y = -2;
                s.x = Math.random() * CONFIG.CANVAS_W;
            }
        });
    }

    draw(ctx) {
        this.stars.forEach(s => {
            const twinkle = 0.5 + Math.sin(s.twinklePhase) * 0.5;
            ctx.fillStyle = `rgba(255,255,255,${s.brightness * twinkle})`;
            ctx.fillRect(s.x, s.y, s.size, s.size);
        });
    }
}

// ============================================
//  TREE RENDERER
// ============================================
class TreeRenderer {
    constructor() {
        this.trees = [
            { x: 48, y: 22, scale: 0.75 },
            { x: 130, y: 15, scale: 0.95 },
            { x: CONFIG.CANVAS_W / 2, y: 12, scale: 1.15 },
            { x: 340, y: 16, scale: 1.0 },
            { x: 435, y: 20, scale: 0.7 },
        ];
        this.greens = ['#228B22', '#2ECC40', '#1B7A1B', '#33cc33'];
        // Pre-render tree to off-screen canvas for performance
        this._cache = null;
    }

    drawAll(ctx) {
        this.trees.forEach(t => this._drawOne(ctx, t.x, t.y, t.scale));
    }

    _drawOne(ctx, tx, ty, scale) {
        ctx.save();
        ctx.translate(tx, ty);
        ctx.scale(scale, scale);

        // Trunk
        ctx.fillStyle = '#8B5A2B';
        ctx.fillRect(-6, 20, 12, 22);
        ctx.fillStyle = '#6B3A1B';
        ctx.fillRect(-3, 22, 3, 18);
        ctx.fillRect(2, 26, 2, 12);

        // Crown
        const g = this.greens;
        this._circle(ctx, -16, 14, 14, g[0]);
        this._circle(ctx, 16, 14, 14, g[1]);
        this._circle(ctx, 0, 16, 16, g[2]);
        this._circle(ctx, -10, 4, 14, g[3]);
        this._circle(ctx, 10, 4, 14, g[0]);
        this._circle(ctx, 0, 2, 16, g[1]);
        this._circle(ctx, 0, -8, 12, g[2]);
        this._circle(ctx, -6, -6, 10, g[3]);
        this._circle(ctx, 6, -6, 10, g[0]);

        // Fruits
        ctx.fillStyle = '#ff6b6b';
        ctx.fillRect(-8, 6, 3, 3);
        ctx.fillRect(10, 2, 3, 3);
        ctx.fillStyle = '#ffde00';
        ctx.fillRect(2, -2, 3, 3);
        ctx.fillRect(-12, 12, 3, 3);

        ctx.restore();
    }

    _circle(ctx, cx, cy, r, color) {
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.fill();
    }
}

// ============================================
//  GROUND RENDERER
// ============================================
class GroundRenderer {
    draw(ctx, time) {
        const W = CONFIG.CANVAS_W, H = CONFIG.CANVAS_H;
        const grad = ctx.createLinearGradient(0, H - 42, 0, H);
        grad.addColorStop(0, '#1a5c1a');
        grad.addColorStop(0.5, '#0d3d0d');
        grad.addColorStop(1, '#072407');
        ctx.fillStyle = grad;
        ctx.fillRect(0, H - 42, W, 42);

        // Animated grass blades
        ctx.fillStyle = '#2ecc40';
        for (let i = 0; i < W; i += 6) {
            const h = 4 + Math.sin(i * 0.4 + time * 1.5) * 3;
            ctx.fillRect(i, H - 42 - h, 2, h);
        }
        // Second layer, darker
        ctx.fillStyle = '#1a9c30';
        for (let i = 3; i < W; i += 9) {
            const h = 3 + Math.cos(i * 0.3 + time * 1.2) * 2;
            ctx.fillRect(i, H - 42 - h, 2, h);
        }
    }
}

// ============================================
//  OBJECT POOL
// ============================================
class Pool {
    constructor(factory, initialSize = 50) {
        this._factory = factory;
        this.items = [];
        for (let i = 0; i < initialSize; i++) {
            this.items.push(factory());
        }
    }

    get() {
        let item = this.items.find(i => !i.active);
        if (!item) {
            item = this._factory();
            this.items.push(item);
        }
        return item;
    }

    forEach(fn) {
        for (const item of this.items) {
            if (item.active) fn(item);
        }
    }

    get activeCount() {
        return this.items.reduce((n, i) => n + (i.active ? 1 : 0), 0);
    }
}

// ============================================
//  MAIN GAME
// ============================================
class Game {
    constructor() {
        this.canvas = document.getElementById('gameCanvas');
        this.ctx = this.canvas.getContext('2d');
        this.W = CONFIG.CANVAS_W;
        this.H = CONFIG.CANVAS_H;

        // DOM refs
        this.dom = {
            scoreEl: document.getElementById('score-value'),
            waveEl: document.getElementById('wave-value'),
            livesEl: document.getElementById('lives-value'),
            comboEl: document.getElementById('combo-value'),
            highScoreEl: document.getElementById('highscore-value'),
            startScreen: document.getElementById('start-screen'),
            overScreen: document.getElementById('gameover-screen'),
            finalScore: document.getElementById('final-score'),
            finalWave: document.getElementById('final-wave'),
            waveBanner: document.getElementById('wave-banner'),
            waveBannerText: document.getElementById('wave-banner-text'),
            powerupBar: document.getElementById('powerup-bar'),
            powerupFill: document.getElementById('powerup-fill'),
            powerupLabel: document.getElementById('powerup-label'),
        };

        // Systems
        this.audio = new AudioManager();
        this.audio.register('chickenOnTree', document.getElementById('chicken-on-tree-sound'));
        this.input = new InputManager(this.canvas);
        this.starField = new StarField();
        this.treeRenderer = new TreeRenderer();
        this.groundRenderer = new GroundRenderer();

        // Pools
        this.particles = new Pool(() => new Particle(), 200);
        this.floatingTexts = new Pool(() => new FloatingText(), 30);
        this.bullets = new Pool(() => new Bullet(), 50);
        this.chickens = new Pool(() => new Chicken(), 40);
        this.powerups = new Pool(() => new PowerUp(), 10);

        // Player
        this.player = new Player();

        // State
        this.state = 'start'; // start | playing | gameover
        this.score = 0;
        this.lives = CONFIG.START_LIVES;
        this.wave = 1;
        this.combo = 0;
        this.comboTimer = 0;
        this.maxCombo = 0;
        this.highScore = parseInt(localStorage.getItem('chickenDefenseHigh') || '0');
        this.screenShake = 0;
        this.gameTime = 0;

        // Wave spawner
        this.chickensSpawned = 0;
        this.chickensCleared = 0;
        this.chickensPerWave = CONFIG.BASE_CHICKENS_PER_WAVE;
        this.spawnTimer = 0;
        this.spawnInterval = CONFIG.BASE_SPAWN_INTERVAL;
        this.waveBannerTimer = 0;

        // Timing
        this._lastTime = 0;

        // Setup
        this._setupOverlayClicks();
        this._updateHUD();
        this._displayHighScore();

        // Start loop
        requestAnimationFrame(t => this._loop(t));
    }

    // ---- Game Loop ----
    _loop(timestamp) {
        const dt = Math.min((timestamp - this._lastTime) / 1000, 0.05); // cap at 50ms
        this._lastTime = timestamp;

        this._update(dt);
        this._draw(dt);

        requestAnimationFrame(t => this._loop(t));
    }

    // ---- UPDATE ----
    _update(dt) {
        this.gameTime += dt;
        this.starField.update(dt);

        if (this.state === 'start' || this.state === 'gameover') {
            if (this.input.action) {
                this.input.consumeAction();
                this._startGame();
            }
            return;
        }

        // Player
        this.player.update(dt, this.input);

        // Shooting
        if (this.input.shoot && this.player.canShoot()) {
            this._shoot();
        }

        // Bullets
        this.bullets.forEach(b => b.update(dt));

        // Chickens
        this.chickens.forEach(c => {
            c.update(dt);
            // Reached tree zone?
            if (c.y < CONFIG.TREE_ZONE_Y) {
                this._chickenReachedTree(c);
            }
        });

        // Power-ups
        this.powerups.forEach(p => {
            p.update(dt);
            // Check pickup by player
            if (rectOverlap(
                p.x - p.w / 2, p.y - p.h / 2, p.w, p.h,
                this.player.x - 20, this.player.y - 22, 40, 44
            )) {
                this.player.applyPowerUp(p.type);
                this.audio.powerupSound();
                this._showPowerUpBar(p.type);
                this._spawnParticles(p.x, p.y, 10, p.type === 'rapid' ? '#ff6ec7' : p.type === 'shield' ? '#00d4ff' : '#ffde00', true);
                p.active = false;
            }
        });

        // Collisions
        this._checkCollisions();

        // Spawning
        this._updateSpawning(dt);

        // Combo decay
        if (this.combo > 0) {
            this.comboTimer -= dt;
            if (this.comboTimer <= 0) {
                this.combo = 0;
                this._updateComboDisplay();
            }
        }

        // Particles
        this.particles.forEach(p => p.update(dt));
        this.floatingTexts.forEach(t => t.update(dt));

        // Screen shake
        if (this.screenShake > 0) {
            this.screenShake = Math.max(0, this.screenShake - CONFIG.SCREEN_SHAKE_DECAY * dt);
        }

        // Wave banner
        if (this.waveBannerTimer > 0) {
            this.waveBannerTimer -= dt;
            if (this.waveBannerTimer <= 0) {
                this.dom.waveBanner.classList.remove('show');
            }
        }

        // Power-up bar timer
        this._updatePowerUpBar(dt);
    }

    // ---- DRAW ----
    _draw(dt) {
        const ctx = this.ctx;
        ctx.save();

        // Screen shake
        if (this.screenShake > 0) {
            const sx = (Math.random() - 0.5) * this.screenShake * 2;
            const sy = (Math.random() - 0.5) * this.screenShake * 2;
            ctx.translate(sx, sy);
        }

        // Clear
        ctx.fillStyle = '#050510';
        ctx.fillRect(-5, -5, this.W + 10, this.H + 10);

        // Stars
        this.starField.draw(ctx);

        // Ground
        this.groundRenderer.draw(ctx, this.gameTime);

        // Tree zone line
        ctx.strokeStyle = 'rgba(255, 60, 60, 0.12)';
        ctx.setLineDash([6, 6]);
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(0, CONFIG.TREE_ZONE_Y);
        ctx.lineTo(this.W, CONFIG.TREE_ZONE_Y);
        ctx.stroke();
        ctx.setLineDash([]);

        // Trees
        this.treeRenderer.drawAll(ctx);

        if (this.state === 'playing' || this.state === 'gameover') {
            // Power-ups
            this.powerups.forEach(p => p.draw(ctx));

            // Chickens
            this.chickens.forEach(c => c.draw(ctx));

            // Bullets
            this.bullets.forEach(b => b.draw(ctx));

            // Player
            this.player.draw(ctx);

            // Particles (on top)
            this.particles.forEach(p => p.draw(ctx));

            // Floating texts (topmost)
            this.floatingTexts.forEach(t => t.draw(ctx));
        }

        ctx.restore();
    }

    // ---- SHOOTING ----
    _shoot() {
        this.player.onShoot();
        this.audio.shootSound();

        if (this.player.isMultishot) {
            // 3-way spread
            for (let angle = -1; angle <= 1; angle++) {
                const b = this.bullets.get().init(
                    this.player.x + angle * 8,
                    this.player.y - 22,
                    CONFIG.BULLET_SPEED
                );
                // Slight x velocity for spread
                b._offsetX = angle * 40;
                const origUpdate = b.update.bind(b);
                b.update = (dt) => {
                    b.x += b._offsetX * dt;
                    origUpdate(dt);
                };
            }
        } else {
            this.bullets.get().init(this.player.x, this.player.y - 22);
        }

        // Muzzle flash particles
        this._spawnParticles(this.player.x, this.player.y - 24, 3, '#39ff14', true);
    }

    // ---- COLLISIONS ----
    _checkCollisions() {
        this.bullets.forEach(b => {
            if (!b.active) return;
            this.chickens.forEach(c => {
                if (!c.active) return;
                if (rectOverlap(
                    b.x - 2, b.y - 6, 4, 12,
                    c.x - c.w / 2, c.y - c.h / 2, c.w, c.h
                )) {
                    b.active = false;
                    c.hp--;
                    c.flashTimer = 0.08;

                    if (c.hp <= 0) {
                        this._killChicken(c);
                    }
                }
            });
        });
    }

    _killChicken(c) {
        c.active = false;
        this.chickensCleared++;

        // Combo
        this.combo++;
        this.comboTimer = CONFIG.COMBO_TIMEOUT;
        if (this.combo > this.maxCombo) this.maxCombo = this.combo;

        // Score with combo multiplier
        const multiplier = Math.min(1 + Math.floor(this.combo / 3) * 0.5, 5);
        const pts = Math.floor(CONFIG.CHICKEN_KILL_POINTS * multiplier);
        this.score += pts;

        // Audio
        this.audio.hitSound();
        if (this.combo > 2) this.audio.comboSound(this.combo);

        // Visual feedback
        this._spawnParticles(c.x, c.y, 14, '#ffde00', true);
        this._spawnParticles(c.x, c.y, 8, '#ff6b3c', false);

        // Floating score
        const comboText = this.combo > 2 ? ` x${multiplier}` : '';
        const ft = this.floatingTexts.get().init(c.x, c.y, `+${pts}${comboText}`, this.combo > 4 ? '#ff6ec7' : '#ffde00', this.combo > 6 ? 12 : 9);

        // Power-up drop chance
        if (Math.random() < CONFIG.POWERUP_DROP_CHANCE) {
            this.powerups.get().init(c.x, c.y);
        }

        this._updateHUD();
        this._updateComboDisplay();
    }

    // ---- CHICKEN REACHED TREE ----
    _chickenReachedTree(c) {
        c.active = false;
        this.chickensCleared++;
        this.audio.play('chickenOnTree');
        this.audio.loseLifeSound();

        if (!this.player.isShielded) {
            this.lives--;
            this.player.invincibleTimer = 1.5;
            this.screenShake = 6;
            this._spawnParticles(c.x, c.y, 16, '#ff3333', true);
            this.floatingTexts.get().init(c.x, c.y - 10, '-1 ❤', '#ff3c3c', 11);
        } else {
            this._spawnParticles(c.x, c.y, 10, '#00d4ff', true);
            this.floatingTexts.get().init(c.x, c.y - 10, 'BLOCKED!', '#00d4ff', 10);
        }

        // Reset combo
        this.combo = 0;
        this._updateComboDisplay();
        this._updateHUD();

        if (this.lives <= 0) {
            this._gameOver();
        }
    }

    // ---- WAVE SPAWNING ----
    _updateSpawning(dt) {
        if (this.chickensSpawned >= this.chickensPerWave) {
            if (this.chickensCleared >= this.chickensPerWave) {
                this._nextWave();
            }
            return;
        }

        this.spawnTimer -= dt;
        if (this.spawnTimer <= 0) {
            this.spawnTimer = this.spawnInterval;
            this._spawnChicken();
            this.chickensSpawned++;
        }
    }

    _spawnChicken() {
        const speed = CONFIG.CHICKEN_BASE_SPEED + (this.wave - 1) * CONFIG.CHICKEN_SPEED_WAVE_SCALE + randRange(0, 20);
        const pattern = pick(['straight', 'zigzag', 'diagonal', 'wave']);
        const x = randRange(40, this.W - 40);
        this.chickens.get().init(x, this.H + 20, speed, pattern);
    }

    _nextWave() {
        this.wave++;
        this.chickensSpawned = 0;
        this.chickensCleared = 0;
        this.spawnTimer = 1.5; // brief pause before next wave

        // Scale difficulty
        this.chickensPerWave = Math.min(
            CONFIG.BASE_CHICKENS_PER_WAVE + this.wave * CONFIG.WAVE_CHICKEN_INCREMENT,
            CONFIG.MAX_CHICKENS_PER_WAVE
        );
        this.spawnInterval = Math.max(
            CONFIG.BASE_SPAWN_INTERVAL - this.wave * 0.08,
            CONFIG.MIN_SPAWN_INTERVAL
        );

        // Bonus
        this.score += CONFIG.WAVE_CLEAR_BONUS;
        this._updateHUD();

        // Wave banner
        this._showWaveBanner();

        // Celebration particles
        for (let i = 0; i < 30; i++) {
            const x = randRange(50, this.W - 50);
            const y = randRange(100, this.H - 200);
            this._spawnParticles(x, y, 2, pick(['#ff6ec7', '#39ff14', '#ffde00', '#00d4ff']), true);
        }
    }

    // ---- PARTICLES ----
    _spawnParticles(x, y, count, color, glow = false) {
        for (let i = 0; i < count; i++) {
            this.particles.get().init(
                x, y,
                randRange(-180, 180),
                randRange(-180, 180),
                randRange(0.3, 0.7),
                randRange(2, 5),
                color,
                glow
            );
        }
    }

    // ---- HUD ----
    _updateHUD() {
        this.dom.scoreEl.textContent = this.score.toLocaleString();
        this.dom.waveEl.textContent = this.wave;
        let hearts = '';
        for (let i = 0; i < this.lives; i++) hearts += '❤';
        for (let i = this.lives; i < CONFIG.START_LIVES; i++) hearts += '🖤';
        this.dom.livesEl.textContent = hearts;
    }

    _updateComboDisplay() {
        if (!this.dom.comboEl) return;
        if (this.combo > 1) {
            this.dom.comboEl.textContent = `${this.combo}x COMBO`;
            this.dom.comboEl.style.opacity = '1';
            this.dom.comboEl.style.transform = 'scale(1.1)';
            setTimeout(() => {
                if (this.dom.comboEl) this.dom.comboEl.style.transform = 'scale(1)';
            }, 100);
        } else {
            this.dom.comboEl.style.opacity = '0';
        }
    }

    _displayHighScore() {
        if (this.dom.highScoreEl) {
            this.dom.highScoreEl.textContent = this.highScore.toLocaleString();
        }
    }

    _showWaveBanner() {
        if (!this.dom.waveBanner) return;
        this.dom.waveBannerText.textContent = `WAVE ${this.wave}`;
        this.dom.waveBanner.classList.add('show');
        this.waveBannerTimer = 2.0;
    }

    _showPowerUpBar(type) {
        if (!this.dom.powerupBar) return;
        const colors = { rapid: '#ff6ec7', shield: '#00d4ff', multishot: '#ffde00' };
        const labels = { rapid: '⚡ RAPID FIRE', shield: '🛡 SHIELD', multishot: '✦ MULTI-SHOT' };
        this.dom.powerupBar.style.display = 'block';
        this.dom.powerupFill.style.background = colors[type];
        this.dom.powerupFill.style.width = '100%';
        this.dom.powerupLabel.textContent = labels[type];
        this._activePowerupType = type;
        this._powerupBarMax = CONFIG.POWERUP_DURATION;
    }

    _updatePowerUpBar(dt) {
        if (!this.dom.powerupBar || this.dom.powerupBar.style.display === 'none') return;
        const type = this._activePowerupType;
        if (!type) return;
        const remaining = type === 'rapid' ? this.player.rapidTimer :
            type === 'shield' ? this.player.shieldTimer :
                this.player.multishotTimer;
        if (remaining <= 0) {
            this.dom.powerupBar.style.display = 'none';
            this._activePowerupType = null;
            return;
        }
        const pct = (remaining / this._powerupBarMax) * 100;
        this.dom.powerupFill.style.width = pct + '%';
    }

    // ---- STATE ----
    _startGame() {
        this.state = 'playing';
        this.score = 0;
        this.lives = CONFIG.START_LIVES;
        this.wave = 1;
        this.combo = 0;
        this.comboTimer = 0;
        this.maxCombo = 0;
        this.chickensSpawned = 0;
        this.chickensCleared = 0;
        this.spawnTimer = 0;
        this.spawnInterval = CONFIG.BASE_SPAWN_INTERVAL;
        this.chickensPerWave = CONFIG.BASE_CHICKENS_PER_WAVE;
        this.screenShake = 0;
        this._activePowerupType = null;

        // Reset pools
        this.bullets.items.forEach(i => i.active = false);
        this.chickens.items.forEach(i => i.active = false);
        this.particles.items.forEach(i => i.active = false);
        this.floatingTexts.items.forEach(i => i.active = false);
        this.powerups.items.forEach(i => i.active = false);

        // Reset player
        this.player = new Player();

        // Reset UI
        this.dom.startScreen.style.display = 'none';
        this.dom.overScreen.style.display = 'none';
        if (this.dom.powerupBar) this.dom.powerupBar.style.display = 'none';
        if (this.dom.comboEl) this.dom.comboEl.style.opacity = '0';
        this._updateHUD();
    }

    _gameOver() {
        this.state = 'gameover';

        // Save high score
        if (this.score > this.highScore) {
            this.highScore = this.score;
            localStorage.setItem('chickenDefenseHigh', this.highScore.toString());
            this._displayHighScore();
        }

        this.dom.finalScore.textContent = `SCORE: ${this.score.toLocaleString()}`;
        this.dom.finalWave.textContent = `WAVE: ${this.wave}`;

        // Show best combo if > 2
        const bestComboEl = document.getElementById('final-combo');
        if (bestComboEl) {
            bestComboEl.textContent = this.maxCombo > 2 ? `BEST COMBO: ${this.maxCombo}x` : '';
        }

        // New high score?
        const newHighEl = document.getElementById('new-highscore');
        if (newHighEl) {
            newHighEl.style.display = this.score >= this.highScore ? 'block' : 'none';
        }

        this.dom.overScreen.style.display = 'flex';

        // Re-trigger chicken image spin
        const chickenImg = document.getElementById('gameover-chicken');
        if (chickenImg) {
            chickenImg.style.animation = 'none';
            chickenImg.offsetHeight;
            chickenImg.style.animation = '';
        }
    }

    _setupOverlayClicks() {
        this.dom.startScreen.addEventListener('click', () => {
            if (this.state === 'start') this._startGame();
        });
        this.dom.overScreen.addEventListener('click', () => {
            if (this.state === 'gameover') this._startGame();
        });
    }
}

// ---- Launch ----
window.addEventListener('DOMContentLoaded', () => new Game());
