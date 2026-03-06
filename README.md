# Chicken Defense 🐔🐵🌳

A retro arcade game where you play as a monkey defending trees from flying chickens! Built with vanilla HTML5 Canvas, CSS, and JavaScript.

## 🎮 Play

Open `index.html` in any modern browser — no build tools or server required.

**Controls:**
- ⬅ ➡ Arrow keys — Move
- Space — Shoot

## ✨ Features

- 🐵 **Upside-down Space Invaders** — monkey shoots upward to protect trees
- 🐔 **Flying chickens** — multiple flight patterns (zigzag, wave, diagonal)
- 🎯 **Combo system** — chain kills for up to 5x score multiplier
- ⚡ **Power-ups** — rapid fire, shield, multi-shot
- 🔊 **Sound effects** — synthesized SFX + chicken-on-tree scream
- 📊 **High score** — persisted via localStorage
- 🌊 **Wave progression** — increasing difficulty
- 📱 **Touch controls** — works on mobile
- 🕹️ **Retro CRT aesthetic** — scanlines, neon glow, vignette, pixel art

## 🏗️ Architecture

Built with professional-grade vanilla JS:

- **Delta-time game loop** — frame-rate independent
- **Class-based OOP** — Player, Chicken, Bullet, Particle, PowerUp, FloatingText
- **Object pooling** — efficient memory management
- **AudioManager** — WebAudio API for synthesized SFX
- **InputManager** — unified keyboard + touch handling

## 📁 Files

| File | Description |
|------|-------------|
| `index.html` | Canvas, HUD, overlays |
| `style.css` | Retro CRT styling |
| `game.js` | Game engine (~780 lines) |
| `chicken-on-tree-screaming.mp3` | Sound effect |
| `chickencover_.jpg` | Game over image |

## License

MIT
