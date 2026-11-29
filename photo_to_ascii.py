"""Convert any normal photo into ASCII art using the art.txt character ramp.

Supports JPEG, PNG, WebP, BMP, and other common image formats via Pillow.
Run with a file path (`python photo_to_ascii.py photo.jpg`) or run with no
arguments to open a file-picker dialog.
"""

from __future__ import annotations

import argparse
from pathlib import Path
import sys

import numpy as np
from PIL import Image, ImageOps

DEFAULT_ART_PATH = Path(__file__).resolve().parent / "art.txt"
ASCII_RAMP = " .:-;=+xX80S#"
CHAR_ASPECT = 0.50  # Monospace characters are roughly twice as tall as wide


def composite_background(image: Image.Image, ink_mode: bool) -> Image.Image:
    """Flatten alpha transparency onto white (ink) or black (glow) background."""
    if image.mode in ("RGBA", "LA") or (image.mode == "P" and "transparency" in image.info):
        rgba = image.convert("RGBA")
        bg_color = (255, 255, 255, 255) if ink_mode else (0, 0, 0, 255)
        bg = Image.new("RGBA", rgba.size, bg_color)
        bg.alpha_composite(rgba)
        return bg.convert("RGB")
    return image.convert("RGB")


def compute_sobel_edges(gray: np.ndarray) -> np.ndarray:
    """Compute interior Sobel edge magnitude without 1px border artifacts."""
    edges = np.zeros_like(gray, dtype=np.float32)
    if gray.shape[0] < 3 or gray.shape[1] < 3:
        return edges
    gx = (
        -gray[:-2, :-2]
        + gray[:-2, 2:]
        - 2.0 * gray[1:-1, :-2]
        + 2.0 * gray[1:-1, 2:]
        - gray[2:, :-2]
        + gray[2:, 2:]
    )
    gy = (
        -gray[:-2, :-2]
        - 2.0 * gray[:-2, 1:-1]
        - gray[:-2, 2:]
        + gray[2:, :-2]
        + 2.0 * gray[2:, 1:-1]
        + gray[2:, 2:]
    )
    edges[1:-1, 1:-1] = np.clip(np.hypot(gx, gy) * 0.35, 0.0, 255.0)
    return edges


def image_to_ascii(
    image_path: Path,
    width: int = 180,
    contrast: float = 1.25,
    edge_boost: float = 0.25,
    ink_mode: bool = False,
) -> str:
    """Convert an image file into an ASCII art multi-line string."""
    target_w = max(20, min(320, width))

    with Image.open(image_path) as raw_img:
        oriented = ImageOps.exif_transpose(raw_img)
        rgb = composite_background(oriented, ink_mode=ink_mode)
        src_w, src_h = rgb.size
        if src_w == 0 or src_h == 0:
            raise ValueError("Image has zero dimensions.")

        target_h = max(1, int(round(target_w * (src_h / src_w) * CHAR_ASPECT)))
        gray = rgb.convert("L")
        resized = gray.resize((target_w, target_h), Image.Resampling.LANCZOS)

    # Auto-stretch luminance gently so low-contrast photos use the full ASCII ramp.
    arr = np.asarray(resized, dtype=np.float32)
    low, high = np.percentile(arr, (2.0, 98.0))
    if high - low > 5.0:
        arr = np.clip((arr - low) * (255.0 / (high - low)), 0.0, 255.0)

    # Apply contrast around mid-gray.
    arr = np.clip((arr - 127.5) * contrast + 127.5, 0.0, 255.0)

    # Optional Sobel edge enhancement so eyes, outlines, and details pop cleanly.
    if edge_boost > 0.0:
        edges = compute_sobel_edges(arr)
        if ink_mode:
            arr = np.clip(arr - edges * edge_boost * 0.9, 0.0, 255.0)
        else:
            arr = np.clip(arr + edges * edge_boost * 0.9, 0.0, 255.0)

    if ink_mode:
        # Dark ink lines -> '#', bright background -> ' '
        intensity = (255.0 - arr) / 255.0
    else:
        # Bright highlights -> '#', dark shadows -> ' '
        intensity = arr / 255.0

    # Suppress faint background noise below ~6% so empty areas stay clean spaces.
    intensity = np.where(intensity < 0.06, 0.0, (intensity - 0.06) / 0.94)
    ramp_len = len(ASCII_RAMP)
    indices = np.clip((intensity * (ramp_len - 1) + 0.5).astype(np.int32), 0, ramp_len - 1)

    ramp_chars = np.array(list(ASCII_RAMP))
    char_grid = ramp_chars[indices]
    return "\n".join("".join(row) for row in char_grid)


def pick_photo_interactively() -> Path | None:
    """Open a native file picker dialog, or prompt in terminal as fallback."""
    try:
        import tkinter as tk
        from tkinter import filedialog

        root = tk.Tk()
        root.withdraw()
        root.attributes("-topmost", True)
        selected = filedialog.askopenfilename(
            title="Select a photo to convert to ASCII art",
            filetypes=[
                ("Image files", "*.png *.jpg *.jpeg *.webp *.bmp *.gif *.tif *.tiff"),
                ("All files", "*.*"),
            ],
        )
        root.destroy()
        return Path(selected) if selected else None
    except Exception:
        if not sys.stdin.isatty():
            return None
        entered = input("Enter path to photo file: ").strip().strip('"')
        return Path(entered) if entered else None


def default_output_path(image_path: Path) -> Path:
    """Return `<stem>_ascii.txt` inside this project folder."""
    return Path(__file__).resolve().parent / f"{image_path.stem}_ascii.txt"


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    """Parse CLI arguments."""
    parser = argparse.ArgumentParser(
        description="Convert any normal photo into ASCII art (.txt)."
    )
    parser.add_argument(
        "image_path",
        nargs="?",
        type=Path,
        default=None,
        help="Path to input photo (if omitted, opens a file picker dialog)",
    )
    parser.add_argument(
        "-o",
        "--output",
        type=Path,
        default=None,
        help="Output .txt file path (default: <photo_name>_ascii.txt)",
    )
    parser.add_argument(
        "--width",
        type=int,
        default=180,
        help="Target ASCII character width in columns (default: 180)",
    )
    parser.add_argument(
        "--contrast",
        type=float,
        default=1.25,
        help="Contrast multiplier (default: 1.25)",
    )
    parser.add_argument(
        "--edge",
        type=float,
        default=0.25,
        help="Edge detail boost 0.0-1.0 (default: 0.25)",
    )
    parser.add_argument(
        "--ink",
        action="store_true",
        help="Ink mode: map dark areas to '#' and bright areas to space",
    )
    parser.add_argument(
        "--save-art",
        action="store_true",
        help="Also save the result to art.txt for the animations",
    )
    parser.add_argument(
        "--animate",
        choices=("none", "falling", "matrix"),
        default="none",
        help="Optional animation to run right after converting",
    )
    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    """Program entry point."""
    args = parse_args(argv)
    image_path = args.image_path

    if image_path is None:
        image_path = pick_photo_interactively()
        if image_path is None:
            print("No photo selected.", file=sys.stderr)
            return 1

    if not image_path.exists() or not image_path.is_file():
        print(f"Error: Image file not found: {image_path}", file=sys.stderr)
        return 1

    try:
        ascii_text = image_to_ascii(
            image_path,
            width=args.width,
            contrast=args.contrast,
            edge_boost=args.edge,
            ink_mode=args.ink,
        )
    except Exception as exc:
        print(f"Error converting image: {exc}", file=sys.stderr)
        return 1

    out_path = args.output if args.output is not None else default_output_path(image_path)
    out_path.write_text(ascii_text, encoding="utf-8")

    lines = ascii_text.splitlines()
    print(f"Saved ASCII art ({len(lines[0])}x{len(lines)}) to: {out_path}")

    if args.save_art and out_path.resolve() != DEFAULT_ART_PATH.resolve():
        DEFAULT_ART_PATH.write_text(ascii_text, encoding="utf-8")
        print(f"Updated: {DEFAULT_ART_PATH}")

    if args.animate == "falling":
        from falling_pieces import main as run_falling_cli

        return run_falling_cli([str(out_path)])
    if args.animate == "matrix":
        from matrix_rain import main as run_matrix_cli

        return run_matrix_cli([str(out_path)])

    # Print a compact terminal preview fitted cleanly to current window.
    from falling_pieces import get_terminal_bounds, fit_grid_to_terminal, load_art_grid

    usable_w, usable_h = get_terminal_bounds()
    fitted = fit_grid_to_terminal(load_art_grid(out_path), usable_w, usable_h)
    print("\nPreview:\n")
    print("\n".join(fitted))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
