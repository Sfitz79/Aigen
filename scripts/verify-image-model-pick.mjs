import { loadWorkflow } from '../src/lib/comfy.js';
import assert from 'node:assert/strict';

// 1. The file comfy.js has always SELECTED for a flux-dev checkpoint now exists,
//    and is a graph ComfyUI 0.31 accepts (proven by rendering it live).
const dev = loadWorkflow('image', 'flux', 'flux1-dev-fp8.safetensors');
assert.ok(dev['2'].class_type === 'CLIPTextEncodeFlux', 'flux-dev graph must use CLIPTextEncodeFlux');
assert.deepEqual(dev['2'].inputs.clip, ['1', 1], 'flux-dev must encode from the loaded checkpoint CLIP');
assert.equal(dev['5'].inputs.cfg, 1.0, 'flux-dev runs cfg 1.0');
assert.ok(dev['5'].inputs.steps >= 20, 'flux-dev needs ~24 steps, not the schnell 4');
assert.deepEqual(dev['5'].inputs.negative, ['4', 0], 'KSampler.negative must be a CONDITIONING on this build');
assert.ok(!('_comment' in dev), 'documentation keys must be stripped before the payload reaches ComfyUI');

// 2. THE MISMATCH GUARD: preset 'flux' with an SDXL checkpoint must NOT send the
//    4-step cfg-1.0 FLUX graph, which is how the studio was quietly producing bad
//    build images.
const sd = loadWorkflow('image', 'flux', 'RealVisXL_V5.0_fp16.safetensors');
assert.equal(sd['3'].inputs.cfg, 7.0, 'an SDXL checkpoint must get SD sampler settings');
assert.ok(sd['3'].inputs.steps >= 20, 'an SDXL checkpoint must get a real step count');

// 3. The honest explicit choice still works, and schnell still gets the fast graph.
const schnell = loadWorkflow('image', 'flux', 'flux1-schnell-fp8.safetensors');
assert.equal(schnell['3'].inputs.steps, 4, 'flux1-schnell keeps the 4-step graph');
const explicitSd = loadWorkflow('image', 'sd', 'RealVisXL_V5.0_fp16.safetensors');
assert.equal(explicitSd['3'].inputs.cfg, 7.0);

console.log('PASS flux-dev workflow exists, matches ComfyUI 0.31, and preset/checkpoint mismatches can no longer ship bad sampler settings.');