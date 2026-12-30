# Charcoal

A web page that turns an image into ASCII art. Upload or paste an image, rotate, flip and crop it, adjust the
tones and the size of the text, then copy the result or download it as a Markdown file. The art can also be made
of Braille dots, and be coloured. Colours can't be kept in plain text, so coloured art also downloads as a PNG.

Everything runs in the browser: there is no server, no build step, and no dependency. Images are never uploaded.

## Run it

Open `index.html` in a browser. To publish it, put `index.html`, `styles.css`, `ascii.js`, `crop.js`,
`app.js` and the `fonts` folder on any static host.

## Files

| File | What it does |
|---|---|
| `ascii.js` | The conversion. No page code, so it also runs in Node |
| `crop.js` | The maths for cropping, rotating and flipping, also free of page code |
| `app.js` | Loading, controls, previews, copy and downloads |
| `index.html`, `styles.css` | The page. It follows the system's light or dark theme |
| `fonts/` | Hanken Grotesk, used for the page's own text (SIL Open Font License) |
| `test/` | Tests for the conversion and the crop. Run with `node --test` |
| `scripts/` | The Python prototypes the conversion is based on |

## How it converts

It follows `scripts/ascii2.py`, without the parts made for one specific photo. Flat areas use a density ramp
(` .:-=+*#%@`), and cells with a strong edge use the character whose shape fits best. Below 70 characters wide,
edges only use punctuation, because letters look like noise at that size.

Braille characters hold 2 x 4 dots each, and the share of dots shows the tone (Floyd-Steinberg dithering).
Blank areas use the empty Braille character. In Windows' default font it is narrower than the others, so rows can
shift in apps that use that font. Choosing dots puts a single dot in each blank cell instead, which always lines up.

Characters are assumed to be 9 wide by 20 tall, which suits GitHub code blocks, and Braille 1 by 2. Where lines are closer together,
the picture will look slightly squashed.
