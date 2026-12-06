/**
 * Even App SDK Bridge Service (Side-effect boundary for Even Hub bridge & storage).
 */

import { waitForEvenAppBridge } from '@evenrealities/even_hub_sdk';

let activeBridge = null;

export async function connectEvenBridge(timeoutMs = 1200) {
  try {
    activeBridge = await Promise.race([
      waitForEvenAppBridge(),
      new Promise((_, reject) =>
        setTimeout(() => reject(new Error('Bridge timeout')), timeoutMs)
      ),
    ]);
    return { connected: true };
  } catch {
    activeBridge = null;
    return { connected: false };
  }
}

export async function readBridgeSetting(key, fallback = '') {
  try {
    if (activeBridge) {
      const val = await activeBridge.getLocalStorage(key);
      if (typeof val === 'string' && val.length > 0) return val;
    }
  } catch {
    // fall back to DOM localStorage
  }
  try {
    const local = window.localStorage.getItem(key);
    return local != null && local.length > 0 ? local : fallback;
  } catch {
    return fallback;
  }
}

export async function writeBridgeSetting(key, value) {
  const str = String(value ?? '');
  try {
    window.localStorage.setItem(key, str);
  } catch {
    // WebView may restrict DOM localStorage
  }
  if (activeBridge) {
    const ok = await activeBridge.setLocalStorage(key, str);
    if (!ok) {
      throw new Error(`Even App bridge failed to save ${key}`);
    }
  }
}
