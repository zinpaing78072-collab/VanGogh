const Tesseract = require('tesseract.js');
const path = require('path');

async function main() {
  const image = 'C:\\vs\\git\\v22\\VanGogh\\image-attached.png';
  try {
    const { data } = await Tesseract.recognize(image, 'eng');
    console.log('TEXT_START');
    console.log(data.text);
    console.log('TEXT_END');
  } catch (e) {
    console.log('ERR ' + (e && e.message ? e.message : String(e)));
  }
}
main();
