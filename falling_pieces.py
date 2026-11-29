"""Falling Pieces ASCII art animation for the terminal.

Loads an ASCII art file (default: art.txt alongside this script), fits it
to the current terminal dimensions if needed, and animates every character
dropping from the top of the screen under gravity until the artwork forms.
"""

from __future__ import annotations

import argparse
from dataclasses import dataclass
from pathlib import Path
import random
import shutil
import sys
import time

DEFAULT_ART_PATH = Path(__file__).resolve().parent / "art.txt"
DENSITY_SCALE = " .:-;=+xX80S#"
DENSITY_RANK = {ch: idx for idx, ch in enumerate(DENSITY_SCALE)}

ANSI_RESET = "\x1b[0m"
ANSI_HIDE_CURSOR = "\x1b[?25l"
ANSI_SHOW_CURSOR = "\x1b[?25h"
ANSI_CLEAR_SCREEN = "\x1b[2J"
ANSI_HOME = "\x1b[H"
ANSI_CLEAR_EOL = "\x1b[K"


@dataclass
class Piece:
    """Single falling ASCII character traveling straight down to its target."""

    target_row: int
    target_col: int
    char: str
    y: float
    vy: float
    gravity: float
    landed: bool = False
    flash_frames: int = 0


def enable_windows_ansi() -> bool:
    """Enable Virtual Terminal Processing on Windows consoles if available."""
    if sys.platform != "win32":
        return True
    try:
        import ctypes

        kernel32 = ctypes.windll.kernel32
        handle = kernel32.GetStdHandle(-11)  # STD_OUTPUT_HANDLE
        if handle in (0, -1):
            return False
        mode = ctypes.c_uint32()
        if not kernel32.GetConsoleMode(handle, ctypes.byref(mode)):
            return False
        enable_vt_processing = 0x0004
        if mode.value & enable_vt_processing:
            return True
        return bool(kernel32.SetConsoleMode(handle, mode.value | enable_vt_processing))
    except Exception:
        return False


def load_art_grid(path: Path) -> list[str]:
    """Read an ASCII art file into a rectangular list of equal-width lines."""
    raw_text = path.read_text(encoding="utf-8")
    raw_lines = [line.expandtabs(4) for line in raw_text.splitlines()]
    # Trim empty top/bottom padding only if the entire file isn't blank
    while raw_lines and not raw_lines[0].strip():
        raw_lines.pop(0)
    while raw_lines and not raw_lines[-1].strip():
        raw_lines.pop()
    if not raw_lines:
        return []
    width = max(len(line) for line in raw_lines)
    return [line.ljust(width) for line in raw_lines]


def fit_grid_to_terminal(
    grid: list[str], max_width: int, max_height: int, allow_scale: bool = True
) -> list[str]:
    """Scale ASCII art proportionally if larger than the available terminal area."""
    if not grid:
        return []
    src_h = len(grid)
    src_w = len(grid[0])

    if not allow_scale or (src_w <= max_width and src_h <= max_height):
        return grid

    scale = min(max_width / src_w, max_height / src_h)
    dst_w = max(1, int(round(src_w * scale)))
    dst_h = max(1, int(round(src_h * scale)))

    scaled: list[str] = []
    for ty in range(dst_h):
        y0 = int(ty * src_h / dst_h)
        y1 = max(y0 + 1, int((ty + 1) * src_h / dst_h))
        row_chars: list[str] = []
        for tx in range(dst_w):
            x0 = int(tx * src_w / dst_w)
            x1 = max(x0 + 1, int((tx + 1) * src_w / dst_w))
            cells = [grid[y][x] for y in range(y0, y1) for x in range(x0, x1)]
            non_space = [ch for ch in cells if ch != " "]
            if not non_space:
                row_chars.append(" ")
            elif len(non_space) * 2 >= len(cells):
                non_space.sort(key=lambda ch: DENSITY_RANK.get(ch, 6))
                row_chars.append(non_space[len(non_space) // 2])
            else:
                densest = max(non_space, key=lambda ch: DENSITY_RANK.get(ch, 6))
                row_chars.append(densest if DENSITY_RANK.get(densest, 6) >= 5 else " ")
        scaled.append("".join(row_chars))
    return scaled


def build_pieces(grid: list[str], seed: int | None = None) -> list[Piece]:
    """Create falling pieces ordered roughly bottom-to-top with organic scatter."""
    rng = random.Random(seed)
    height = len(grid)
    candidates: list[tuple[float, Piece]] = []

    # Scale gravity cleanly to canvas height so drops feel snappy at any size.
    base_vy = max(0.35, height / 90.0)
    base_gravity = max(0.08, height / 240.0)
    scatter = max(3.0, height * 0.35)

    for r, line in enumerate(grid):
        for c, ch in enumerate(line):
            if ch == " ":
                continue
            priority = (height - 1 - r) + rng.uniform(0.0, scatter)
            piece = Piece(
                target_row=r,
                target_col=c,
                char=ch,
                y=0.0,
                vy=base_vy * rng.uniform(0.8, 1.3),
                gravity=base_gravity * rng.uniform(0.85, 1.25),
            )
            candidates.append((priority, piece))

    candidates.sort(key=lambda item: item[0])
    return [piece for _, piece in candidates]


def render_frame(
    canvas_w: int,
    canvas_h: int,
    offset_x: int,
    offset_y: int,
    landed_grid: list[list[str]],
    flash_grid: list[list[int]],
    active_pieces: list[Piece],
    use_color: bool,
    status_line: str = "",
) -> str:
    """Compose a single flicker-free ANSI frame string."""
    # Cell tags: 0 = empty/settled, 1 = actively falling, 2 = impact flash
    chars = [row[:] for row in landed_grid]
    tags = [[2 if flash_grid[r][c] > 0 else 0 for c in range(canvas_w)] for r in range(canvas_h)]

    for piece in active_pieces:
        draw_r = min(piece.target_row, int(piece.y))
        draw_c = piece.target_col
        if 0 <= draw_r < canvas_h and 0 <= draw_c < canvas_w:
            if chars[draw_r][draw_c] == " ":
                chars[draw_r][draw_c] = piece.char
                tags[draw_r][draw_c] = 1

    lines: list[str] = [ANSI_HOME]
    for _ in range(offset_y):
        lines.append(f"{ANSI_CLEAR_EOL}\n")

    pad_left = " " * offset_x
    for r in range(canvas_h):
        if not use_color:
            lines.append(f"{pad_left}{''.join(chars[r])}{ANSI_CLEAR_EOL}\n")
            continue

        row_parts: list[str] = [pad_left]
        current_tag = 0
        for c in range(canvas_w):
            ch = chars[r][c]
            tag = 0 if ch == " " else tags[r][c]
            if tag != current_tag:
                if tag == 1:
                    row_parts.append("\x1b[96m")  # Bright cyan while falling
                elif tag == 2:
                    row_parts.append("\x1b[1;33m")  # Brief gold flash on landing
                else:
                    row_parts.append(ANSI_RESET)
                current_tag = tag
            row_parts.append(ch)
        if current_tag != 0:
            row_parts.append(ANSI_RESET)
        row_parts.append(f"{ANSI_CLEAR_EOL}\n")
        lines.append("".join(row_parts))

    if status_line:
        lines.append(f"\x1b[2m{status_line}{ANSI_RESET}{ANSI_CLEAR_EOL}")
    else:
        lines.append(ANSI_CLEAR_EOL)

    return "".join(lines)


def get_terminal_bounds() -> tuple[int, int]:
    """Return safe (width, height) bounds inside the current terminal."""
    term_cols, term_lines = shutil.get_terminal_size(fallback=(120, 35))
    return max(20, term_cols - 1), max(12, term_lines - 3)


def print_static_preview(grid: list[str], note: str, no_scale: bool) -> None:
    """Print fitted ASCII art cleanly when live ANSI animation cannot run."""
    usable_w, usable_h = get_terminal_bounds()
    fitted = fit_grid_to_terminal(grid, usable_w, usable_h, allow_scale=not no_scale)
    print(f"Note: {note}\n")
    print("\n".join(fitted))


def run_falling_animation(
    grid: list[str],
    duration: float = 5.5,
    fps: int = 35,
    use_color: bool = True,
    seed: int | None = None,
    no_scale: bool = False,
) -> int:
    """Run the Falling Pieces animation in the terminal; return landed piece count."""
    usable_w, usable_h = get_terminal_bounds()

    fitted = fit_grid_to_terminal(grid, usable_w, usable_h, allow_scale=not no_scale)
    if not fitted:
        return 0

    canvas_h = len(fitted)
    canvas_w = len(fitted[0])
    offset_x = max(0, (usable_w - canvas_w) // 2) if canvas_w <= usable_w else 0
    offset_y = max(0, (usable_h - canvas_h) // 2) if canvas_h <= usable_h else 0

    pieces = build_pieces(fitted, seed=seed)
    total_pieces = len(pieces)
    if total_pieces == 0:
        return 0

    frame_dt = 1.0 / max(1, fps)
    spawn_frames = max(1, int(round(max(0.5, duration) * fps)))
    landed_grid = [[" " for _ in range(canvas_w)] for _ in range(canvas_h)]
    flash_grid = [[0 for _ in range(canvas_w)] for _ in range(canvas_h)]

    active: list[Piece] = []
    next_idx = 0
    landed_count = 0
    frame_num = 0

    sys.stdout.write(ANSI_HIDE_CURSOR + ANSI_CLEAR_SCREEN + ANSI_HOME)
    sys.stdout.flush()

    try:
        while landed_count < total_pieces:
            tick_start = time.perf_counter()
            frame_num += 1

            # Spawn pieces smoothly across spawn_frames
            target_launched = min(
                total_pieces,
                int(total_pieces * min(1.0, frame_num / spawn_frames)) + 1,
            )
            while next_idx < target_launched:
                active.append(pieces[next_idx])
                next_idx += 1

            # Decrement brief landing flashes
            for r in range(canvas_h):
                row_flash = flash_grid[r]
                for c in range(canvas_w):
                    if row_flash[c] > 0:
                        row_flash[c] -= 1

            # Advance falling pieces
            still_falling: list[Piece] = []
            for piece in active:
                if piece.y >= piece.target_row:
                    piece.landed = True
                    landed_grid[piece.target_row][piece.target_col] = piece.char
                    flash_grid[piece.target_row][piece.target_col] = 3
                    landed_count += 1
                else:
                    piece.y += piece.vy
                    piece.vy += piece.gravity
                    if piece.y >= piece.target_row:
                        piece.landed = True
                        landed_grid[piece.target_row][piece.target_col] = piece.char
                        flash_grid[piece.target_row][piece.target_col] = 3
                        landed_count += 1
                    else:
                        still_falling.append(piece)
            active = still_falling

            pct = int(landed_count * 100 / total_pieces)
            status = f"  Falling Pieces: {pct:3d}% ({landed_count}/{total_pieces})"
            frame_str = render_frame(
                canvas_w,
                canvas_h,
                offset_x,
                offset_y,
                landed_grid,
                flash_grid,
                active,
                use_color=use_color,
                status_line=status,
            )
            sys.stdout.write(frame_str)
            sys.stdout.flush()

            elapsed = time.perf_counter() - tick_start
            if elapsed < frame_dt:
                time.sleep(frame_dt - elapsed)

        # Let final landing flashes settle, then show clean finished art
        for _ in range(4):
            for r in range(canvas_h):
                for c in range(canvas_w):
                    if flash_grid[r][c] > 0:
                        flash_grid[r][c] -= 1
            frame_str = render_frame(
                canvas_w,
                canvas_h,
                offset_x,
                offset_y,
                landed_grid,
                flash_grid,
                [],
                use_color=use_color,
                status_line="",
            )
            sys.stdout.write(frame_str)
            sys.stdout.flush()
            time.sleep(frame_dt)

        sys.stdout.write("\n")
        sys.stdout.flush()
    finally:
        sys.stdout.write(ANSI_RESET + ANSI_SHOW_CURSOR)
        sys.stdout.flush()

    return landed_count


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    """Parse CLI arguments."""
    parser = argparse.ArgumentParser(
        description="Animate ASCII art by dropping each character from the top."
    )
    parser.add_argument(
        "art_file",
        nargs="?",
        type=Path,
        default=DEFAULT_ART_PATH,
        help="Path to ASCII art text file (default: art.txt)",
    )
    parser.add_argument(
        "--duration",
        type=float,
        default=5.5,
        help="Approximate launch duration in seconds (default: 5.5)",
    )
    parser.add_argument(
        "--fps",
        type=int,
        default=35,
        help="Frames per second (default: 35)",
    )
    parser.add_argument(
        "--no-color",
        action="store_true",
        help="Disable ANSI highlight colors for falling pieces",
    )
    parser.add_argument(
        "--no-scale",
        action="store_true",
        help="Render 1:1 without fitting to terminal size",
    )
    parser.add_argument(
        "--seed",
        type=int,
        default=None,
        help="Random seed for reproducible drop order",
    )
    parser.add_argument(
        "--force-ansi",
        action="store_true",
        help="Run ANSI animation even when stdout is not a TTY",
    )
    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    """Program entry point."""
    args = parse_args(argv)
    if not args.art_file.exists():
        print(f"Error: ASCII art file not found: {args.art_file}", file=sys.stderr)
        return 1

    grid = load_art_grid(args.art_file)
    if not grid:
        print(f"Error: {args.art_file} is empty.", file=sys.stderr)
        return 1

    if not sys.stdout.isatty() and not args.force_ansi:
        print_static_preview(
            grid,
            "Run this script in an interactive terminal (VS Code Terminal, PowerShell, or cmd)\n"
            "to see the live Falling Pieces animation. Preview of fitted art:",
            args.no_scale,
        )
        return 0

    ansi_ok = enable_windows_ansi() or args.force_ansi
    if not ansi_ok:
        print_static_preview(
            grid,
            "Terminal does not support ANSI cursor control. Preview of fitted art:",
            args.no_scale,
        )
        return 0

    use_color = not args.no_color

    try:
        run_falling_animation(
            grid,
            duration=args.duration,
            fps=args.fps,
            use_color=use_color,
            seed=args.seed,
            no_scale=args.no_scale,
        )
    except KeyboardInterrupt:
        print("\nAnimation stopped.")
        return 130

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
