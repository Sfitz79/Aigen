// Throwaway check: proves the CEO visual task really queues on ComfyUI.
import { queueCeoVisual } from '../src/lib/aiCeoPipeline.js';

const decision = {
  comfyui_visual_task: {
    should_generate: true,
    asset_type: 'promo_graphic',
    aspect_ratio: '16:9',
    positive_prompt: 'clean promotional graphic of a custom gaming PC, dark studio background, soft rim light, negative space on the right for text, no logos',
    negative_prompt: 'text, watermark, logo, distorted proportions, extra fans',
  },
};

const out = await queueCeoVisual(decision);
console.log(JSON.stringify(out, null, 2));
