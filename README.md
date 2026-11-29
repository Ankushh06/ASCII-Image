# ASCII Cascade

Convert normal photos, animated GIFs, or ASCII `.txt` files into interactive animated ASCII art — both in a responsive zero-dependency Node.js web app and in the terminal with Python.

## Web App

Requires **Node.js** (no `npm install` needed).

```powershell
node server.js
```

Open **http://localhost:3000** in your browser.

### Features
- **Photo & Animated GIF to ASCII**: Upload, drag-and-drop, paste an external image/GIF URL, or try the built-in public-domain samples (`astronaut.jpg` and 44-frame `earth.gif`). Tune **Detail Width**, **Contrast**, **Edge Boost**, and **Glow / Dark Ink** style live.
- **6 Animation Effects**:
  1. **Matrix Rain** — Digital green rain streams progressively decode the artwork.
  2. **Falling Pieces** — Characters drop from the top under gravity into place.
  3. **Vortex Scatter** — Scattered glyphs swirl inward along curved paths.
  4. **Center Ripple** — Radial shockwave pops digits upward from center outward.
  5. **Cyber Decode** — Diagonal scanner cracks encrypted glyphs into the image.
  6. **Slice Interlace** — Alternating horizontal rows slide in from opposite edges.
- **Cursor & Touch Distortion**: Sweep your mouse or finger across the characters to push, scramble, and add chromatic aberration with spring-back physics.
- **Export Options**: **Copy .txt**, **Download .txt**, and **Download PNG** (renders a crisp high-resolution PNG image).
- **Fullscreen & Responsive**: Left sidebar controls on desktop, slide-over controls drawer on tablets/mobile, and native Fullscreen mode with a floating HUD.

### Keyboard Shortcuts
- `1`–`6`: Switch animation effect (`M`: Matrix Rain, `F`: Falling Pieces)
- `Space`: Replay current animation
- `Esc`: Close mobile controls drawer

## Python CLI Scripts

- **Convert a photo to ASCII** (requires `Pillow` and `numpy`; run with no arguments to open a file picker):
  ```powershell
  python photo_to_ascii.py path/to/photo.jpg --save-art --animate matrix
  ```
- **Terminal Falling Pieces** (Python standard library only):
  ```powershell
  python falling_pieces.py
  ```
- **Terminal Matrix Rain** (Python standard library only):
  ```powershell
  python matrix_rain.py
  ```

## Project Structure

- `server.js` — Zero-dependency HTTP server serving `public/`, read-only `/api/art`, and safe `/api/fetch-image`
- `public/index.html`, `public/style.css`, `public/app.js` — Responsive UI, canvas renderer, and export tools
- `public/animations.js` — 6 ASCII animation engines + `DistortionField` physics
- `public/photo_to_ascii.js` — Browser image-to-ASCII converter with Sobel edge boost
- `public/gif_decoder.js` — Pure-JS GIF87a/GIF89a multi-frame decoder
- `public/samples/` — Public-domain sample photo (`astronaut.jpg`) and animated GIF (`earth.gif`)
- `photo_to_ascii.py`, `falling_pieces.py`, `matrix_rain.py` — Standalone Python CLI tools
