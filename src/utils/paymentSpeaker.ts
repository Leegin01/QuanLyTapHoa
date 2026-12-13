// Payment-received voice speaker engine (Web Audio chime + Clear Vietnamese TTS + queued speech)

export type SpeakerChimeStyle = 'tingting' | 'bell' | 'chime' | 'none';
export type SpeakerTriggerMode = 'transfer_only' | 'all';
export type SpeakerVoiceEngine = 'auto' | 'vietnamese_audio' | 'browser';

const DIGITS = ['không', 'một', 'hai', 'ba', 'bốn', 'năm', 'sáu', 'bảy', 'tám', 'chín'];

function readThreeDigits(num: number, readZeroHundreds: boolean): string {
  const hundreds = Math.floor(num / 100);
  const tens = Math.floor((num % 100) / 10);
  const ones = num % 10;
  const parts: string[] = [];

  if (hundreds > 0 || readZeroHundreds) {
    parts.push(`${DIGITS[hundreds]} trăm`);
    if (tens === 0 && ones > 0) {
      parts.push('linh');
    }
  }

  if (tens === 1) {
    parts.push('mười');
  } else if (tens > 1) {
    parts.push(`${DIGITS[tens]} mươi`);
  }

  if (ones > 0) {
    if (ones === 1 && tens > 1) {
      parts.push('mốt');
    } else if (ones === 5 && tens >= 1) {
      parts.push('lăm');
    } else if (ones === 4 && tens > 1) {
      parts.push('tư');
    } else {
      parts.push(DIGITS[ones]);
    }
  }

  return parts.join(' ');
}

export function amountToVietnameseWords(amount: number): string {
  const n = Math.round(Math.abs(amount));
  if (!Number.isFinite(n) || n === 0) return 'không';

  const units = ['', 'nghìn', 'triệu', 'tỷ', 'nghìn tỷ'];
  const groups: number[] = [];
  let temp = n;
  while (temp > 0) {
    groups.push(temp % 1000);
    temp = Math.floor(temp / 1000);
  }

  const parts: string[] = [];
  for (let i = groups.length - 1; i >= 0; i -= 1) {
    const val = groups[i];
    if (val === 0) continue;
    const isMostSignificant = i === groups.length - 1;
    const text = readThreeDigits(val, !isMostSignificant);
    const unit = units[i] || '';
    parts.push(unit ? `${text} ${unit}` : text);
  }

  return parts.join(' ').replace(/\s+/g, ' ').trim();
}

export function formatSpeakerAnnouncement(params: {
  template: string;
  amount: number;
  storeName: string;
  paymentMethod?: 'cash' | 'transfer' | 'credit';
  reference?: string;
}): string {
  const rounded = Math.round(Math.max(0, params.amount));
  const amountText = rounded.toLocaleString('vi-VN');
  const amountWords = amountToVietnameseWords(rounded);
  const methodLabel =
    params.paymentMethod === 'transfer'
      ? 'chuyển khoản'
      : params.paymentMethod === 'cash'
        ? 'tiền mặt'
        : 'thu nợ';

  const baseTemplate =
    params.template.trim() || 'Đã nhận thanh toán {amountWords} đồng';

  return baseTemplate
    .replace(/\{amountWords\}/g, amountWords)
    .replace(/\{amount\}/g, amountText)
    .replace(/\{store\}/g, params.storeName || 'Cửa hàng')
    .replace(/\{method\}/g, methodLabel)
    .replace(/\{ref\}/g, params.reference || '');
}

export async function playMoneyReceivedChime(
  style: SpeakerChimeStyle = 'tingting',
  volume = 1
): Promise<void> {
  if (style === 'none' || typeof window === 'undefined') return;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }

    const vol = Math.max(0.05, Math.min(1, volume)) * 0.24;
    const now = ctx.currentTime;

    const playNote = (freq: number, startOffset: number, duration: number) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = style === 'bell' ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(freq, now + startOffset);
      gain.gain.setValueAtTime(0.0001, now + startOffset);
      gain.gain.linearRampToValueAtTime(vol, now + startOffset + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + startOffset + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + startOffset);
      osc.stop(now + startOffset + duration + 0.02);
    };

    if (style === 'tingting') {
      playNote(1046.5, 0, 0.22); // C6
      playNote(1318.51, 0.14, 0.34); // E6
    } else if (style === 'bell') {
      playNote(880, 0, 0.24); // A5
      playNote(1318.51, 0.12, 0.26); // E6
      playNote(1760, 0.24, 0.42); // A6
    } else {
      playNote(783.99, 0, 0.18); // G5
      playNote(1046.5, 0.12, 0.2); // C6
      playNote(1567.98, 0.24, 0.36); // G6
    }

    window.setTimeout(() => {
      void ctx.close();
    }, 950);
  } catch {
    // Ignore AudioContext blocks
  }
}

export function isSpeechSynthesisSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'speechSynthesis' in window &&
    typeof window.SpeechSynthesisUtterance !== 'undefined'
  );
}

export interface VoiceDescriptorLike {
  name: string;
  lang: string;
  localService?: boolean;
  default?: boolean;
}

const EXPLICIT_VI_VOICE_NAME_REGEX =
  /tiếng\s*việt|tieng\s*viet|vietnam|vietnamese|hoaimy|namminh/i;

function scoreVietnameseVoice(voice: VoiceDescriptorLike): number {
  const lang = (voice.lang || '').trim().toLowerCase().replace('_', '-');
  const name = (voice.name || '').trim();
  const isLangVi = lang === 'vi' || lang.startsWith('vi-');
  const isExplicitViName = EXPLICIT_VI_VOICE_NAME_REGEX.test(name);

  if (!isLangVi && !isExplicitViName) return -1;

  let score = 0;
  if (lang === 'vi-vn') score += 50;
  else if (isLangVi) score += 35;

  if (/microsoft\s*hoaimy|google\s*tiếng\s*việt/i.test(name)) {
    score += 50;
  } else if (/natural|online/i.test(name)) {
    score += 40;
  } else if (/microsoft\s*namminh|linh/i.test(name)) {
    score += 30;
  } else if (isExplicitViName) {
    score += 15;
  }

  if (voice.localService === false) score += 5;
  return score;
}

export function pickVietnameseVoice<T extends VoiceDescriptorLike>(
  voices?: T[]
): T | null {
  const list: T[] =
    voices ??
    (isSpeechSynthesisSupported()
      ? (window.speechSynthesis.getVoices() as unknown as T[])
      : []);
  if (!list.length) return null;

  let best: T | null = null;
  let bestScore = -1;
  for (const voice of list) {
    const score = scoreVietnameseVoice(voice);
    if (score > bestScore) {
      bestScore = score;
      best = voice;
    }
  }
  return bestScore >= 0 ? best : null;
}

export async function waitForSpeechVoices(
  timeoutMs = 450
): Promise<SpeechSynthesisVoice[]> {
  if (!isSpeechSynthesisSupported()) return [];
  const immediate = window.speechSynthesis.getVoices();
  if (immediate.length > 0) return immediate;

  return new Promise<SpeechSynthesisVoice[]>((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      window.speechSynthesis.removeEventListener?.('voiceschanged', onChanged);
      resolve(window.speechSynthesis.getVoices());
    };
    const onChanged = () => finish();
    window.speechSynthesis.addEventListener?.('voiceschanged', onChanged);
    window.setTimeout(finish, timeoutMs);
  });
}

export function buildSpeechAudioUrl(text: string): string {
  const clean = text.replace(/\s+/g, ' ').trim().slice(0, 220);
  return `/api/hardware/tts?text=${encodeURIComponent(clean)}`;
}

async function playVietnameseTtsAudio(
  text: string,
  volume: number,
  rate: number
): Promise<boolean> {
  if (typeof window === 'undefined' || typeof Audio === 'undefined') return false;
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return false;

  const controller = new AbortController();
  const fetchTimer = window.setTimeout(() => controller.abort(), 5000);
  let objectUrl = '';

  try {
    const res = await fetch(buildSpeechAudioUrl(clean), {
      method: 'GET',
      signal: controller.signal,
    });
    window.clearTimeout(fetchTimer);

    const contentType = res.headers.get('content-type') || '';
    if (!res.ok || !contentType.startsWith('audio/')) {
      return false;
    }

    const blob = await res.blob();
    if (blob.size < 128) {
      return false;
    }

    objectUrl = URL.createObjectURL(blob);
    const audio = new Audio(objectUrl);
    audio.volume = volume;
    audio.playbackRate = Math.max(0.8, Math.min(1.3, rate));

    return await new Promise<boolean>((resolve) => {
      let done = false;
      const cleanup = (ok: boolean) => {
        if (done) return;
        done = true;
        audio.onended = null;
        audio.onerror = null;
        if (objectUrl) {
          URL.revokeObjectURL(objectUrl);
          objectUrl = '';
        }
        resolve(ok);
      };

      const safetyTimer = window.setTimeout(() => cleanup(true), 8500);
      audio.onended = () => {
        window.clearTimeout(safetyTimer);
        cleanup(true);
      };
      audio.onerror = () => {
        window.clearTimeout(safetyTimer);
        cleanup(false);
      };

      const playPromise = audio.play();
      if (playPromise && typeof playPromise.catch === 'function') {
        playPromise.catch(() => {
          window.clearTimeout(safetyTimer);
          cleanup(false);
        });
      }
    });
  } catch {
    window.clearTimeout(fetchTimer);
    if (objectUrl) {
      URL.revokeObjectURL(objectUrl);
    }
    return false;
  }
}

async function playBrowserSpeechSynthesis(
  text: string,
  volume: number,
  rate: number
): Promise<boolean> {
  if (!isSpeechSynthesisSupported() || !text.trim()) return false;
  try {
    const voices = await waitForSpeechVoices(450);
    const viVoice = pickVietnameseVoice(voices);
    return await new Promise<boolean>((resolve) => {
      try {
        window.speechSynthesis.cancel();
        const utter = new window.SpeechSynthesisUtterance(text);
        if (viVoice) {
          utter.voice = viVoice;
          utter.lang = viVoice.lang;
        } else {
          utter.lang = 'vi-VN';
        }
        utter.volume = volume;
        utter.rate = rate;
        utter.pitch = 1.02;

        let finished = false;
        const safetyTimer = window.setTimeout(() => {
          if (!finished) {
            finished = true;
            resolve(true);
          }
        }, 7000);

        utter.onend = () => {
          if (!finished) {
            finished = true;
            window.clearTimeout(safetyTimer);
            resolve(true);
          }
        };
        utter.onerror = () => {
          if (!finished) {
            finished = true;
            window.clearTimeout(safetyTimer);
            resolve(false);
          }
        };

        window.speechSynthesis.speak(utter);
      } catch {
        resolve(false);
      }
    });
  } catch {
    return false;
  }
}

// FIFO queue so consecutive bank transfer announcements read sequentially without cutting off
let speechQueueTail: Promise<void> = Promise.resolve();

function enqueueSpeechTask<T>(task: () => Promise<T>): Promise<T> {
  const run = speechQueueTail.then(task, task);
  speechQueueTail = run.then(
    () => undefined,
    () => undefined
  );
  return run;
}

export async function speakPaymentAnnouncement(params: {
  text: string;
  volume?: number;
  rate?: number;
  chimeStyle?: SpeakerChimeStyle;
  chimeEnabled?: boolean;
  voiceEnabled?: boolean;
  voiceEngine?: SpeakerVoiceEngine;
}): Promise<{
  chimePlayed: boolean;
  speechPlayed: boolean;
  engineUsed: 'vietnamese_audio' | 'browser' | 'none';
}> {
  return enqueueSpeechTask(async () => {
    const volume = Math.max(0.1, Math.min(1, params.volume ?? 1));
    const rate = Math.max(0.7, Math.min(1.4, params.rate ?? 1));
    const voiceEngine = params.voiceEngine ?? 'auto';
    let chimePlayed = false;
    let speechPlayed = false;
    let engineUsed: 'vietnamese_audio' | 'browser' | 'none' = 'none';

    if (params.chimeEnabled !== false && params.chimeStyle !== 'none') {
      await playMoneyReceivedChime(params.chimeStyle ?? 'tingting', volume);
      chimePlayed = true;
    }

    const cleanText = params.text.trim();
    if (params.voiceEnabled !== false && cleanText) {
      if (chimePlayed && typeof window !== 'undefined') {
        await new Promise<void>((resolve) => {
          window.setTimeout(resolve, 380);
        });
      }

      if (voiceEngine === 'browser') {
        speechPlayed = await playBrowserSpeechSynthesis(cleanText, volume, rate);
        engineUsed = speechPlayed ? 'browser' : 'none';
      } else {
        // 'auto' and 'vietnamese_audio' both prefer crisp server-backed Vietnamese audio
        // with seamless local browser SpeechSynthesis fallback if offline.
        const audioOk = await playVietnameseTtsAudio(cleanText, volume, rate);
        if (audioOk) {
          speechPlayed = true;
          engineUsed = 'vietnamese_audio';
        } else {
          const browserOk = await playBrowserSpeechSynthesis(cleanText, volume, rate);
          speechPlayed = browserOk;
          engineUsed = browserOk ? 'browser' : 'none';
        }
      }
    }

    return { chimePlayed, speechPlayed, engineUsed };
  });
}

export function isIntegratedExternalSpeakerActive(opts: {
  hasIntegratedExternalSpeaker: boolean;
  speakerWebhookEnabled: boolean;
  speakerWebhookUrl: string;
}): boolean {
  return (
    Boolean(opts.hasIntegratedExternalSpeaker) ||
    (Boolean(opts.speakerWebhookEnabled) && Boolean((opts.speakerWebhookUrl || '').trim()))
  );
}

export function shouldAutoMuteSystemSpeaker(opts: {
  hasIntegratedExternalSpeaker: boolean;
  autoMuteSystemSpeakerWhenIntegrated: boolean;
  speakerWebhookEnabled: boolean;
  speakerWebhookUrl: string;
}): boolean {
  return (
    Boolean(opts.autoMuteSystemSpeakerWhenIntegrated) &&
    isIntegratedExternalSpeakerActive(opts)
  );
}
