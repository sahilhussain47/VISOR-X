export const DEFAULT_RECEPTIONIST_VOICE = 'Kore' as const;

export const UNIFIED_RECEPTIONIST_STYLE =
  'Warm, calm, clear Indian hospital receptionist speaking consistently in one steady voice across English, Hindi, and Hinglish';

export interface CallVoiceAssignment {
  sessionKey: string;
  voiceName: string;
  provider: 'GEMINI_TTS' | 'BROWSER_TTS';
  browserVoiceUri?: string;
}

/**
 * Ensures every turn within a single call session uses strictly one AI voice
 * and never switches voices or TTS providers mid-call.
 */
export class SingleVoiceCallRegistry {
  private readonly assignments = new Map<string, CallVoiceAssignment>();

  public getOrLockVoice(
    sessionKey: string,
    preferredProvider: 'GEMINI_TTS' | 'BROWSER_TTS' = 'GEMINI_TTS',
    preferredVoiceName: string = DEFAULT_RECEPTIONIST_VOICE,
    browserVoiceUri?: string
  ): CallVoiceAssignment {
    const key = sessionKey.trim() || 'default-call';
    const existing = this.assignments.get(key);
    if (existing) {
      return existing;
    }

    const assigned: CallVoiceAssignment = {
      sessionKey: key,
      voiceName: preferredVoiceName,
      provider: preferredProvider,
      browserVoiceUri,
    };
    this.assignments.set(key, assigned);
    return assigned;
  }

  public clearSession(sessionKey: string): void {
    this.assignments.delete(sessionKey.trim() || 'default-call');
  }
}

export interface BrowserVoiceLike {
  name: string;
  lang: string;
  voiceURI?: string;
  localService?: boolean;
}

/**
 * Deterministically picks one consistent browser SpeechSynthesis voice per call
 * (preferring Indian English voices when available, or falling back safely).
 */
export function selectPreferredBrowserVoice<T extends BrowserVoiceLike>(
  voices: readonly T[]
): T | null {
  if (!voices || voices.length === 0) return null;

  const enIn = voices.filter((v) => v.lang.toLowerCase().replace('_', '-') === 'en-in');
  if (enIn.length > 0) {
    return (
      enIn.find((v) => /neerja|heera|priya|aditi|google|natural/i.test(v.name)) ||
      enIn[0]
    );
  }

  const anyEnglish = voices.filter((v) =>
    v.lang.toLowerCase().replace('_', '-').startsWith('en')
  );
  if (anyEnglish.length > 0) {
    return (
      anyEnglish.find((v) => /natural|google|samantha|aria|jenny|en-gb/i.test(v.name)) ||
      anyEnglish[0]
    );
  }

  return voices[0];
}

export function buildBrowserSpeechConfig(chosenVoice: BrowserVoiceLike | null): {
  lang: string;
  rate: number;
  pitch: number;
  voiceName: string;
  voiceLabel: string;
} {
  if (!chosenVoice) {
    return {
      lang: 'en-IN',
      rate: 1.0,
      pitch: 1.0,
      voiceName: 'System Default (en-IN)',
      voiceLabel: 'System Default (en-IN · Single-Voice)',
    };
  }
  return {
    lang: chosenVoice.lang || 'en-IN',
    rate: 1.0,
    pitch: 1.0,
    voiceName: chosenVoice.name,
    voiceLabel: `${chosenVoice.name} (Single-Voice)`,
  };
}

export function computeSpeechSafetyTimeoutMs(text: string): number {
  const cleanLen = text.trim().length;
  return Math.max(15000, Math.min(45000, cleanLen * 150 + 4000));
}
