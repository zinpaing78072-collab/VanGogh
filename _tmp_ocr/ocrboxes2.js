const Tesseract = require('tesseract.js');

const image = 'C:\\vs\\git\\v22\\VanGogh\\image-attached.png';

async function main() {
  try {
    const worker = await Tesseract.createWorker('eng', 1, {});
    const { data } = await worker.recognize(image, {}, { blocks: false, text: true, tsv: true, hocr: false });
    console.log('TEXT_START');
    console.log(data.text);
    console.log('TEXT_END');
    console.log('TSV_START');
    console.log(data.tsv);
    console.log('TSV_END');
    await worker.terminate();
  } catch (e) {
    console.log('ERR ' + (e && e.message ? e.message : String(e)));
  }
}

main();
