const Tesseract = require('tesseract.js');

async function main() {
  const image = 'C:\\vs\\git\\v22\\VanGogh\\image-attached.png';
  try {
    const { data } = await Tesseract.recognize(image, 'eng');
    const out = [];
    for (const w of data.words || []) {
      out.push({
        t: w.text,
        x: Math.round(w.bbox[0]),
        y: Math.round(w.bbox[1]),
        w: Math.round(w.bbox[2] - w.bbox[0]),
        h: Math.round(w.bbox[3] - w.bbox[1]),
      });
    }
    console.log('WORDS_START');
    console.log(JSON.stringify(out, null, 1));
    console.log('WORDS_END');
  } catch (e) {
    console.log('ERR ' + (e && e.message ? e.message : String(e)));
  }
}
main();
