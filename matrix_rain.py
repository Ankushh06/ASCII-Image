"""Matrix Rain ASCII art reveal animation for the terminal.

Loads an ASCII art file (default: art.txt alongside this script), fits it
to the current terminal dimensions if needed, and cascades Matrix-style
green rain streams from the top that progressively decode and lock in the art.
"""

from __future__ import annotations

import argparse
from dataclasses import dataclass, field
import math
from pathlib import Path
import random
import sys
import time

from falling_pieces import (
    ANSI_CLEAR_EOL,
    ANSI_CLEAR_SCREEN,
    ANSI_HIDE_CURSOR,
    ANSI_HOME,
    ANSI_RESET,
    ANSI_SHOW_CURSOR,
    DEFAULT_ART_PATH,
    DENSITY_RANK,
    enable_windows_ansi,
    fit_grid_to_terminal,
    get_terminal_bounds,
    load_art_grid,
    print_static_preview,
)

RAIN_ALPHABET = "01#$%&*+=~;:<>?!{}[]/\\|abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ"

# ANSI color codes keyed by render tag
TAG_COLOR = {
    0: ANSI_RESET,
    1: "\x1b[1;92m",  # Rain head / decode flash (bold bright green)
    2: "\x1b[92m",    # Rain upper trail (bright green)
    3: "\x1b[32m",    # Rain lower trail (green)
    4: "\x1b[2;32m",  # Rain fading tail (dim green)
    5: "\x1b[1;92m",  # Settled dense art (#, S, 0, 8)
    6: "\x1b[92m",    # Settled medium art (X, x, +, =)
    7: "\x1b[32m",    # Settled light art (;, -, :, .)
    8: ANSI_RESET,    # Settled art in --white mode
}


@dataclass
class RainStream:
    """Single vertical Matrix raindrop falling down one column."""

    col: int
    head_y: float
    speed: float
    trail_len: int
    force_lock: bool = False
    chars: list[str] = field(default_factory=list)


def settled_art_tag(ch: str, white_final: bool) -> int:
    """Return the ANSI style tag for a locked-in character from the ASCII art."""
    if white_final:
        return 8
    rank = DENSITY_RANK.get(ch, 6)
    if rank >= 9:
        return 5
    if rank >= 5:
        return 6
    return 7


def make_stream(
    col: int,
    canvas_h: int,
    base_speed: float,
    rng: random.Random,
    start_y: float | None = None,
    force_lock: bool = False,
) -> RainStream:
    """Create a randomized Matrix rain stream for a column."""
    if start_y is None:
        start_y = -rng.uniform(0.0, max(3.0, canvas_h * 0.45))
    trail_len = rng.randint(max(4, canvas_h // 5), max(7, canvas_h // 2))
    chars = [rng.choice(RAIN_ALPHABET) for _ in range(canvas_h + 2)]
    speed = base_speed * (rng.uniform(1.05, 1.45) if force_lock else rng.uniform(0.75, 1.35))
    return RainStream(
        col=col,
        head_y=start_y,
        speed=speed,
        trail_len=trail_len,
        force_lock=force_lock,
        chars=chars,
    )


def render_matrix_frame(
    grid: list[str],
    revealed: list[list[bool]],
    flash_grid: list[list[int]],
    streams: list[RainStream],
    offset_x: int,
    offset_y: int,
    use_color: bool,
    white_final: bool,
    status_line: str = "",
) -> str:
    """Compose a single flicker-free Matrix rain frame."""
    canvas_h = len(grid)
    canvas_w = len(grid[0])

    chars = [[" " for _ in range(canvas_w)] for _ in range(canvas_h)]
    tags = [[0 for _ in range(canvas_w)] for _ in range(canvas_h)]

    # 1. Draw active falling rain streams underneath settled art
    for stream in streams:
        head_row = math.floor(stream.head_y)
        col = stream.col
        for offset in range(stream.trail_len + 1):
            r = head_row - offset
            if not (0 <= r < canvas_h):
                continue
            chars[r][col] = stream.chars[r]
            if offset == 0:
                tags[r][col] = 1
            elif offset * 3 < stream.trail_len:
                tags[r][col] = 2
            elif offset * 3 < stream.trail_len * 2:
                tags[r][col] = 3
            else:
                tags[r][col] = 4

    # 2. Overlay locked-in art characters so the decoded portrait stays crisp
    for r in range(canvas_h):
        row_src = grid[r]
        row_rev = revealed[r]
        row_flash = flash_grid[r]
        for c in range(canvas_w):
            if row_rev[c] and row_src[c] != " ":
                ch = row_src[c]
                chars[r][c] = ch
                tags[r][c] = 1 if row_flash[c] > 0 else settled_art_tag(ch, white_final)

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
                row_parts.append(TAG_COLOR[tag])
                current_tag = tag
            row_parts.append(ch)
        if current_tag not in (0, 8):
            row_parts.append(ANSI_RESET)
        row_parts.append(f"{ANSI_CLEAR_EOL}\n")
        lines.append("".join(row_parts))

    if status_line:
        lines.append(f"\x1b[2;32m{status_line}{ANSI_RESET}{ANSI_CLEAR_EOL}")
    else:
        lines.append(ANSI_CLEAR_EOL)

    return "".join(lines)


def run_matrix_animation(
    grid: list[str],
    duration: float = 6.0,
    fps: int = 35,
    use_color: bool = True,
    white_final: bool = False,
    seed: int | None = None,
    no_scale: bool = False,
) -> int:
    """Run the Matrix Rain ASCII reveal animation; return revealed piece count."""
    usable_w, usable_h = get_terminal_bounds()
    fitted = fit_grid_to_terminal(grid, usable_w, usable_h, allow_scale=not no_scale)
    if not fitted:
        return 0

    canvas_h = len(fitted)
    canvas_w = len(fitted[0])
    offset_x = max(0, (usable_w - canvas_w) // 2) if canvas_w <= usable_w else 0
    offset_y = max(0, (usable_h - canvas_h) // 2) if canvas_h <= usable_h else 0

    total_targets = sum(1 for row in fitted for ch in row if ch != " ")
    if total_targets == 0:
        return 0

    rng = random.Random(seed)
    frame_dt = 1.0 / max(1, fps)
    total_frames = max(20, int(round(max(0.5, duration) * fps)))
    reveal_deadline = max(10, int(total_frames * 0.8))
    base_speed = max(0.55, canvas_h / max(12.0, fps * 0.75))

    revealed = [[False for _ in range(canvas_w)] for _ in range(canvas_h)]
    flash_grid = [[0 for _ in range(canvas_w)] for _ in range(canvas_h)]

    streams: list[RainStream | None] = [
        make_stream(
            col=c,
            canvas_h=canvas_h,
            base_speed=base_speed,
            rng=rng,
            start_y=-rng.uniform(0.0, canvas_h * 0.9),
        )
        for c in range(canvas_w)
    ]

    revealed_count = 0
    frame_num = 0

    sys.stdout.write(ANSI_HIDE_CURSOR + ANSI_CLEAR_SCREEN + ANSI_HOME)
    sys.stdout.flush()

    try:
        while revealed_count < total_targets or any(s is not None for s in streams) or any(
            flash_grid[r][c] > 0 for r in range(canvas_h) for c in range(canvas_w)
        ):
            tick_start = time.perf_counter()
            frame_num += 1
            progress = min(1.0, frame_num / reveal_deadline)
            unlock_prob = 1.0 if progress >= 0.78 else (0.28 + 0.72 * (progress ** 1.4))

            # Decay decode flashes
            for r in range(canvas_h):
                row_flash = flash_grid[r]
                for c in range(canvas_w):
                    if row_flash[c] > 0:
                        row_flash[c] -= 1

            # Advance streams and lock in art characters as raindrops pass over them
            for c in range(canvas_w):
                stream = streams[c]
                if stream is None:
                    if revealed_count < total_targets and frame_num >= reveal_deadline:
                        unrevealed_rows = [
                            r for r in range(canvas_h) if fitted[r][c] != " " and not revealed[r][c]
                        ]
                        if unrevealed_rows:
                            streams[c] = make_stream(
                                col=c,
                                canvas_h=canvas_h,
                                base_speed=base_speed,
                                rng=rng,
                                start_y=float(unrevealed_rows[0] - 1),
                                force_lock=True,
                            )
                    continue

                prev_row = math.floor(stream.head_y)
                stream.head_y += stream.speed
                new_row = math.floor(stream.head_y)

                # Shimmer rain glyphs along the stream
                for idx in range(len(stream.chars)):
                    if rng.random() < 0.18:
                        stream.chars[idx] = rng.choice(RAIN_ALPHABET)

                for r in range(max(0, prev_row + 1), min(canvas_h, new_row + 1)):
                    if fitted[r][c] != " " and not revealed[r][c]:
                        if stream.force_lock or rng.random() < unlock_prob:
                            revealed[r][c] = True
                            flash_grid[r][c] = 3
                            revealed_count += 1

                if frame_num >= reveal_deadline:
                    stream.force_lock = True

                if stream.head_y - stream.trail_len > canvas_h:
                    if revealed_count < total_targets:
                        unrevealed_rows = [
                            r for r in range(canvas_h) if fitted[r][c] != " " and not revealed[r][c]
                        ]
                        if frame_num < reveal_deadline:
                            streams[c] = make_stream(col=c, canvas_h=canvas_h, base_speed=base_speed, rng=rng)
                        elif unrevealed_rows:
                            streams[c] = make_stream(
                                col=c,
                                canvas_h=canvas_h,
                                base_speed=base_speed,
                                rng=rng,
                                start_y=float(unrevealed_rows[0] - 1),
                                force_lock=True,
                            )
                        else:
                            streams[c] = None
                    else:
                        streams[c] = None

            active_streams = [s for s in streams if s is not None]
            if revealed_count < total_targets:
                pct = int(revealed_count * 100 / total_targets)
                status = f"  Matrix Rain: {pct:3d}% ({revealed_count}/{total_targets})"
            elif active_streams:
                status = "  Matrix Rain: 100% — clearing streams..."
            else:
                status = ""

            frame_str = render_matrix_frame(
                fitted,
                revealed,
                flash_grid,
                active_streams,
                offset_x,
                offset_y,
                use_color=use_color,
                white_final=white_final,
                status_line=status,
            )
            sys.stdout.write(frame_str)
            sys.stdout.flush()

            elapsed = time.perf_counter() - tick_start
            if elapsed < frame_dt:
                time.sleep(frame_dt - elapsed)

        sys.stdout.write("\n")
        sys.stdout.flush()
    finally:
        sys.stdout.write(ANSI_RESET + ANSI_SHOW_CURSOR)
        sys.stdout.flush()

    return revealed_count


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    """Parse CLI arguments."""
    parser = argparse.ArgumentParser(
        description="Animate ASCII art with Matrix-style falling rain that reveals the drawing."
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
        default=6.0,
        help="Approximate rain reveal duration in seconds (default: 6.0)",
    )
    parser.add_argument(
        "--fps",
        type=int,
        default=35,
        help="Frames per second (default: 35)",
    )
    parser.add_argument(
        "--white",
        action="store_true",
        help="Settle decoded art in default terminal foreground instead of green",
    )
    parser.add_argument(
        "--no-color",
        action="store_true",
        help="Disable ANSI colors entirely",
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
        help="Random seed for reproducible rain pattern",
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
            "to see the live Matrix Rain animation. Preview of fitted art:",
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
        run_matrix_animation(
            grid,
            duration=args.duration,
            fps=args.fps,
            use_color=use_color,
            white_final=args.white,
            seed=args.seed,
            no_scale=args.no_scale,
        )
    except KeyboardInterrupt:
        print("\nAnimation stopped.")
        return 130

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
