/**
 * Writes minimal placeholder PNG icons for the extension
 */
const fs = require("fs");
const path = require("path");

// 16x16 solid #4f7df5 PNG (valid minimal PNG)
const PNG_16 = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAAAFUlEQVR42mP8z8BQz0AEYBxVSF+FABJADvXSk2JQAAAAAElFTkSuQmCC",
  "base64"
);

const dir = path.join(__dirname, "..", "extension", "icons");
fs.mkdirSync(dir, { recursive: true });

for (const size of ["icon16", "icon48", "icon128"]) {
  fs.writeFileSync(path.join(dir, `${size}.png`), PNG_16);
  console.log(`Wrote ${size}.png`);
}

console.log("Done. Replace with branded icons before publishing.");
