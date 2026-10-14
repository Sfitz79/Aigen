import assert from 'node:assert/strict';

process.env.COMFYUI_URL = 'https://comfyui.pctechguyonline.com';
process.env.COMFYUI_URL_USER = 'test-only-comfy-token';

const { queueWorkflow, getHistory } = await import('../src/lib/comfy.js');
const originalFetch = globalThis.fetch;
const calls = [];
globalThis.fetch = async (url, options) => {
  calls.push({ url: String(url), authorization: new Headers(options.headers).get('authorization') });
  return Response.json({ prompt_id: 'test-prompt' });
};

try {
  await queueWorkflow({ '1': { class_type: 'EmptyLatentImage', inputs: {} } }, 'test-client');
  await getHistory('test-prompt');
  assert.equal(calls.length, 2);
  assert.ok(calls.every(call => call.authorization === `Bearer ${process.env.COMFYUI_URL_USER}`));

  process.env.COMFYUI_URL_USER = '';
  await assert.rejects(
    queueWorkflow({ '1': { class_type: 'EmptyLatentImage', inputs: {} } }, 'test-client'),
    /COMFYUI_URL_USER is required/
  );
  assert.equal(calls.length, 2, 'missing proxy credentials must fail before a network request');
  console.log('PASS Aigen ComfyUI requests use the proxy bearer token and fail closed without it.');
} finally {
  globalThis.fetch = originalFetch;
}
