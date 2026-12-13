// Payment-received voice speaker engine (Web Audio chime + Vietnamese Speech Synthesis)

export type SpeakerChimeStyle = 'tingting' | 'bell' | 'chime' | 'none';
export type SpeakerTriggerMode = 'transfer_only' | 'all';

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
  if (style === 'none') return;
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

    const vol = Math.max(0.05, Math.min(1, volume)) * 0.22;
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

function pickVietnameseVoice(): SpeechSynthesisVoice | null {
  if (!isSpeechSynthesisSupported()) return null;
  const voices = window.speechSynthesis.getVoices();
  if (!voices.length) return null;
  const exactVi = voices.find((v) => v.lang.toLowerCase().startsWith('vi'));
  if (exactVi) return exactVi;
  const namedVi = voices.find((v) =>
    /viet|linh|an|lan|minh|nam/i.test(v.name)
  );
  return namedVi ?? null;
}

export async function speakPaymentAnnouncement(params: {
  text: string;
  volume?: number;
  rate?: number;
  chimeStyle?: SpeakerChimeStyle;
  chimeEnabled?: boolean;
  voiceEnabled?: boolean;
}): Promise<{ chimePlayed: boolean; speechPlayed: boolean }> {
  const volume = Math.max(0.1, Math.min(1, params.volume ?? 1));
  const rate = Math.max(0.7, Math.min(1.4, params.rate ?? 1));
  let chimePlayed = false;
  let speechPlayed = false;

  if (params.chimeEnabled !== false && params.chimeStyle !== 'none') {
    await playMoneyReceivedChime(params.chimeStyle ?? 'tingting', volume);
    chimePlayed = true;
  }

  if (params.voiceEnabled !== false && isSpeechSynthesisSupported() && params.text.trim()) {
    try {
      const speakDelay = chimePlayed ? 360 : 0;
      await new Promise<void>((resolve) => {
        window.setTimeout(() => {
          try {
            window.speechSynthesis.cancel();
            const utter = new window.SpeechSynthesisUtterance(params.text);
            const viVoice = pickVietnameseVoice();
            if (viVoice) {
              utter.voice = viVoice;
              utter.lang = viVoice.lang;
            } else {
              utter.lang = 'vi-VN';
            }
            utter.volume = volume;
            utter.rate = rate;
            utter.pitch = 1.02;
            utter.onend = () => resolve();
            utter.onerror = () => resolve();
            window.speechSynthesis.speak(utter);
            speechPlayed = true;
            // Safety resolve in case browser speech engine stalls silently
            window.setTimeout(resolve, 6500);
          } catch {
            resolve();
          }
        }, speakDelay);
      });
    } catch {
      // Ignore synthesis failure
    }
  }

  return { chimePlayed, speechPlayed };
}
