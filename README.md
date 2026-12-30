# Charcoal

A web page that turns an image into ASCII art. Upload or paste an image, rotate, flip and crop it, adjust the
tones and the size of the text, then copy the result or download it as a Markdown file. The art can also be made
of Braille dots, and be coloured. Colours can't be kept in plain text, so coloured art also downloads as a PNG.

Everything runs in the browser: there is no server, no build step, and no dependency. Images are never uploaded.

**Live site:** <http://timothylo.uk/Charcoal/>

## Run it

Open `index.html` in a browser. To publish it, put `index.html`, `styles.css`, `ascii.js`, `crop.js`,
`app.js` and the `fonts` folder on any static host.

## Files

| File                       | What it does                                                          |
| -------------------------- | --------------------------------------------------------------------- |
| `ascii.js`                 | The conversion. No page code, so it also runs in Node                 |
| `crop.js`                  | The maths for cropping, rotating and flipping, also free of page code |
| `app.js`                   | Loading, controls, previews, copy and downloads                       |
| `index.html`, `styles.css` | The page. It follows the system's light or dark theme                 |
| `fonts/`                   | Hanken Grotesk, used for the page's own text (SIL Open Font License)  |
| `test/`                    | Tests for the conversion and the crop. Run with `node --test`         |
