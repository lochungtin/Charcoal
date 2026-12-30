# Image to ASCII scripts

Working scripts from converting one portrait photo to ASCII. They are prototypes, not a library.
Requires Python with `numpy`, `opencv-python` and `Pillow`.

## Start here

`ascii.py` is the simplest version and the closest to working on any image:

    python ascii.py <image> <output-name> <columns> <dark|light>

It writes `<output-name>.txt` and a preview, `<output-name>.png`. `dark` means the text is shown on a dark background.

`ascii2.py` has the better approach: a plain density ramp (` .:-=+*#%@`) for flat areas, and shape-matched
characters only where a cell contains a strong edge. It takes the same arguments, but it also fades blue areas,
because the original photo had a blue background.

## The rest

Each one builds on the one before.

| Script | What it adds | Extra arguments |
|---|---|---|
| `ascii3.py` | Flatter background, plus a fix for that photo's sky | none |
| `s1.py` to `s5.py` | Settings tests at 50 columns (`s1.py` was used) | none |
| `v4.py`, `v4s.py` | Blank background, hair texture | hair strength, subject mask |
| `v5.py`, `v5s.py`, `v5b.py`, `v5sb.py` | Evens out the light on the face, boosts features | face mask, `gain,keep,mid` |
| `v6.py`, `v6s.py`, `v6xs.py` | Separate eye layer | eye strength, folder with the eye layers |
| `eyes.py` | Builds the eye layers | - |
| `patch.py`, `soft.py`, `fill.py` | Hand-placed eye characters | - |

An `s` in the name means the small variant (punctuation-only edges); `xs` is extra small (no edge characters).

## Limitations

- From `v4.py` on, the scripts need mask images that are not included, and use coordinates from that one photo.
- The font path is fixed to `C:/Windows/Fonts/consola.ttf`. It is used to measure characters, so it must change on other systems.
- Characters are treated as 9 wide by 20 tall, to suit GitHub code blocks. Tighter line spacing needs a different ratio.
- The code that made the masks and removed a pole from the photo was run inline and never saved as a script.
