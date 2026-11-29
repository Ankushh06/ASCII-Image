# ASCII Cascade

Convert normal photos, animated GIFs, or ASCII `.txt` files into interactive **Matrix Rain** and **Falling Pieces** animations — both in a responsive localhost web app and in the terminal.

## Web App (Localhost)

Requires **Node.js** (no `npm install` needed).

```powershell
node server.js
```

Open **http://localhost:3000** in your browser.

Features:
- **Photo & GIF to ASCII**: Upload, drag-and-drop, or paste an image/GIF URL, tune detail width, contrast, edge boost, and Glow/Dark Ink style, and copy or download `.txt` / `.png`.
- **Matrix Rain & Falling Pieces**: Real-time HTML5 `<canvas>` animations, including multi-frame animated GIF decoding.
- **Cursor Distortion**: Move or touch-drag across characters to distort them with spring physics and chromatic aberration.
- **Fullscreen & Responsive**: Works across desktop, tablet, and mobile viewports with a collapsible controls drawer and Fullscreen mode.

## Python CLI Scripts

- **Convert a photo to ASCII** (requires `Pillow` and `numpy`):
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
