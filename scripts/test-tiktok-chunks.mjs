// Proves the TikTok chunk maths, which is what the real API rejected.
// The rule: every non-final chunk must be a multiple of 524288; the FINAL chunk carries
// the exact remainder. A declared chunk_size larger than the file is invalid_params.
let fails = 0;
const ok = (label, cond, extra = '') => { console.log(`${cond ? 'PASS' : 'FAIL'}  ${label}${extra ? '  ' + extra : ''}`); if (!cond) fails++; };

const MAX = 10 * 1024 * 1024;
const MIN_MULTIPLE = 524288;

function plan(videoSize) {
  const chunkSize = Math.min(MAX, videoSize);
  const totalChunkCount = Math.max(1, Math.ceil(videoSize / chunkSize));
  const chunks = [];
  for (let i = 0; i < totalChunkCount; i++) {
    const start = i * chunkSize;
    const end = Math.min(start + chunkSize, videoSize) - 1;
    chunks.push(end - start + 1);
  }
  return { chunkSize, totalChunkCount, chunks };
}

function valid(videoSize) {
  const p = plan(videoSize);
  if (p.totalChunkCount < 1) return false;
  if (p.chunks.reduce((a, b) => a + b, 0) !== videoSize) return false;   // no bytes lost/duplicated
  if (p.chunks.some(c => c <= 0 || c > MAX)) return false;
  // every chunk that is NOT the last must be a multiple of 524288
  for (let i = 0; i < p.chunks.length - 1; i++) {
    if (p.chunks[i] % MIN_MULTIPLE !== 0) return false;
  }
  return true;
}

// THE REGRESSION: the real advert file.
const ADVERT = 2590478;
const p = plan(ADVERT);
console.log(`--- advert: ${ADVERT} bytes ---`);
console.log(`    chunkSize=${p.chunkSize} chunks=${p.totalChunkCount} sizes=[${p.chunks.join(', ')}]`);
ok('advert produces a single chunk', p.totalChunkCount === 1);
ok('declared chunk_size equals the file size (was 10MB for a 2.5MB file)', p.chunkSize === ADVERT, String(p.chunkSize));
ok('advert is valid', valid(ADVERT));

// The OLD behaviour, proven invalid.
const oldChunk = MAX;
const oldTotal = Math.ceil(ADVERT / MAX);
ok('OLD code declared chunk_size > file size', oldChunk > ADVERT, `${oldChunk} > ${ADVERT} (count ${oldTotal})`);

// Sizes across the realistic range.
const sizes = [1024, 524287, 524288, 524289, 2590478, 10 * 1024 * 1024, 10 * 1024 * 1024 + 1, 27_000_000];
for (const s of sizes) ok(`${s} bytes valid`, valid(s), JSON.stringify(plan(s).chunks));

// A file larger than one chunk must split on a valid boundary.
const big = 27_000_000;
const pb = plan(big);
ok('multi-chunk: first chunks are 10MB', pb.chunks.slice(0, -1).every(c => c === MAX));
ok('multi-chunk: bytes reconcile exactly', pb.chunks.reduce((a, b) => a + b, 0) === big);

console.log(fails ? `\n${fails} FAILED` : '\nALL PASS');
process.exit(fails ? 1 : 0);