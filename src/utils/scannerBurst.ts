import { normalizeScannedCode } from './barcode';

export interface ScannerBurstOptions {
  /** Max gap (ms) between consecutive keystrokes to treat as scanner speed. */
  maxInterKeyMs?: number;
  /** Gap (ms) after which buffer resets if scan hasn't started or stalled too long. */
  resetGapMs?: number;
  /** Minimum rapid transitions required to auto-flush without Enter/Tab. */
  minFastTransitionsForAutoFlush?: number;
  /** Minimum code length required for suffix-less auto-flush. */
  minLengthForAutoFlush?: number;
  /** Minimum code length required when scanner sends Enter/Tab terminator. */
  minLengthForTerminator?: number;
}

export type ScannerKeyAction =
  | { type: 'ignore' }
  | { type: 'buffering'; bufferLength: number; isFastBurst: boolean; scheduleAutoFlush: boolean }
  | { type: 'commit'; code: string; source: 'terminator' | 'idle-burst'; wasFastBurst: boolean }
  | { type: 'reset' };

const IGNORED_MODIFIER_KEYS = new Set([
  'Shift',
  'Control',
  'Alt',
  'Meta',
  'CapsLock',
  'NumLock',
  'ScrollLock',
]);

/**
 * Deterministic state machine for USB HID / 2.4GHz Wireless / Bluetooth keyboard-wedge
 * barcode & QR scanners. Supports both standard Enter/Tab-terminated scanners and
 * unconfigured suffix-less scanners that emit rapid keystroke bursts without a trailer key.
 */
export function createScannerBurstTracker(options: ScannerBurstOptions = {}) {
  const maxInterKeyMs = options.maxInterKeyMs ?? 75;
  const resetGapMs = options.resetGapMs ?? 120;
  const minFastTransitionsForAutoFlush = options.minFastTransitionsForAutoFlush ?? 3;
  const minLengthForAutoFlush = options.minLengthForAutoFlush ?? 4;
  const minLengthForTerminator = options.minLengthForTerminator ?? 3;

  let buffer = '';
  let fastTransitions = 0;
  let lastCharTime = 0;

  const reset = () => {
    buffer = '';
    fastTransitions = 0;
    lastCharTime = 0;
  };

  const handleKey = (params: {
    key: string;
    timestampMs: number;
    ctrlKey?: boolean;
    metaKey?: boolean;
    altKey?: boolean;
  }): ScannerKeyAction => {
    const { key, timestampMs, ctrlKey, metaKey, altKey } = params;
    if (ctrlKey || metaKey || altKey) {
      return { type: 'ignore' };
    }

    // Modifier-only keys (e.g., Shift before ':' or uppercase SKU chars) must not reset the burst
    if (IGNORED_MODIFIER_KEYS.has(key)) {
      return { type: 'ignore' };
    }

    const delta = lastCharTime > 0 ? timestampMs - lastCharTime : Number.POSITIVE_INFINITY;

    if (key === 'Enter' || key === 'Tab') {
      const canTabTerminate = key === 'Tab' ? fastTransitions >= 2 : true;
      const wasFastBurst = fastTransitions >= minFastTransitionsForAutoFlush;
      if (canTabTerminate && delta <= resetGapMs * 2) {
        const normalized = normalizeScannedCode(buffer);
        reset();
        if (normalized.length >= minLengthForTerminator) {
          return { type: 'commit', code: normalized, source: 'terminator', wasFastBurst };
        }
      }
      reset();
      return { type: 'reset' };
    }

    if (key.length === 1) {
      if (delta > resetGapMs) {
        buffer = key;
        fastTransitions = 0;
      } else {
        buffer += key;
        if (delta <= maxInterKeyMs) {
          fastTransitions += 1;
        }
      }
      lastCharTime = timestampMs;

      const isFastBurst = fastTransitions >= minFastTransitionsForAutoFlush;
      const scheduleAutoFlush =
        isFastBurst && buffer.length >= minLengthForAutoFlush;

      return {
        type: 'buffering',
        bufferLength: buffer.length,
        isFastBurst,
        scheduleAutoFlush,
      };
    }

    return { type: 'ignore' };
  };

  const flushOnIdle = (): ScannerKeyAction => {
    if (
      fastTransitions >= minFastTransitionsForAutoFlush &&
      buffer.length >= minLengthForAutoFlush
    ) {
      const normalized = normalizeScannedCode(buffer);
      reset();
      if (normalized.length >= minLengthForAutoFlush) {
        return { type: 'commit', code: normalized, source: 'idle-burst', wasFastBurst: true };
      }
    }
    reset();
    return { type: 'reset' };
  };

  const getSnapshot = () => ({
    buffer,
    fastTransitions,
    lastCharTime,
  });

  return {
    handleKey,
    flushOnIdle,
    reset,
    getSnapshot,
  };
}
