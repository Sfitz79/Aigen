import { CONFIG } from '@/lib/config';

export function comfyAuthHeaders() {
  const token = process.env.COMFYUI_URL_USER?.trim();
  const host = new URL(CONFIG.comfyUrl).hostname.toLowerCase();
  if (host === 'comfyui.pctechguyonline.com' && !token) {
    throw new Error('COMFYUI_URL_USER is required for the authenticated ComfyUI service.');
  }
  return token ? { Authorization: `Bearer ${token}` } : {};
}
