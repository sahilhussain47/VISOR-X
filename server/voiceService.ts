import { GoogleGenAI } from '@google/genai';
import { serverConfig } from './config';
import {
  DEFAULT_RECEPTIONIST_VOICE,
  SingleVoiceCallRegistry,
  UNIFIED_RECEPTIONIST_STYLE,
} from '../src/shared/voicePolicy';

const sttAi = serverConfig.geminiApiKey
  ? new GoogleGenAI({
      apiKey: serverConfig.geminiApiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    })
  : null;

const ttsAi = serverConfig.geminiApiKey
  ? new GoogleGenAI({
      apiKey: serverConfig.geminiApiKey,
      apiVersion: 'v1beta',
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    })
  : null;

const serverCallVoiceRegistry = new SingleVoiceCallRegistry();
const ttsAudioCache = new Map<string, string>();
let ttsQuotaCooldownUntil = 0;

export function isGeminiTtsCooldownActive(): boolean {
  return Date.now() < ttsQuotaCooldownUntil;
}

export async function transcribePatientAudio(params: {
  base64Audio: string;
  mimeType: string;
  languageHint?: string;
}): Promise<{ transcript: string; provider: string }> {
  if (!sttAi) {
    throw new Error(
      'GEMINI_API_KEY is not configured on the server for audio transcription. Use browser microphone speech recognition or text mode.'
    );
  }

  const audioPart = {
    inlineData: {
      mimeType: params.mimeType || 'audio/webm',
      data: params.base64Audio,
    },
  };

  const response = await sttAi.models.generateContent({
    model: 'gemini-3.5-transcribe',
    contents: {
      parts: [
        audioPart,
        {
          text:
            'Transcribe this hospital patient speech accurately. It may contain Indian English, Hindi, or Hindi-English code-switching in the same sentence. Return only the clean transcript text.',
        },
      ],
    },
  });

  const transcript = (response.text ?? '').trim();
  return {
    transcript,
    provider: 'Gemini Audio Transcription (gemini-3.5-transcribe)',
  };
}

export async function synthesizeReceptionistSpeech(params: {
  text: string;
  language?: string;
  sessionKey?: string;
}): Promise<{
  base64Wav: string;
  mimeType: string;
  provider: string;
  voiceName: string;
}> {
  if (!ttsAi) {
    throw new Error(
      'GEMINI_API_KEY is not configured for server-side TTS.'
    );
  }

  // Lock exactly one voice for the entire call session so the AI voice never changes mid-call.
  const assignment = serverCallVoiceRegistry.getOrLockVoice(
    params.sessionKey || 'default-call',
    'GEMINI_TTS',
    DEFAULT_RECEPTIONIST_VOICE
  );

  const cacheKey = `${assignment.voiceName}:${params.text.trim()}`;
  const cached = ttsAudioCache.get(cacheKey);
  if (cached) {
    return {
      base64Wav: cached,
      mimeType: 'audio/wav',
      provider: 'Gemini TTS (gemini-3.8-flash-lite-tts)',
      voiceName: assignment.voiceName,
    };
  }

  if (Date.now() < ttsQuotaCooldownUntil) {
    throw new Error(
      'GEMINI_TTS_QUOTA_EXHAUSTED: Gemini TTS free-tier quota temporarily exhausted.'
    );
  }

  let lastErr: unknown;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    if (attempt > 0) {
      await new Promise((resolve) => setTimeout(resolve, 400));
    }
    try {
      const response = await ttsAi.models.generateContent({
        model: 'gemini-3.8-flash-lite-tts',
        contents: [
          {
            role: 'user',
            parts: [
              {
                text: params.text,
                speechMetadata: {
                  style: UNIFIED_RECEPTIONIST_STYLE,
                },
              },
            ],
          },
        ],
        config: {
          responseModalities: ['AUDIO'],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName: assignment.voiceName },
            },
          },
        },
      });

      const base64Audio =
        response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;

      if (!base64Audio) {
        throw new Error('TTS model returned empty audio payload.');
      }

      if (ttsAudioCache.size >= 40) {
        const oldest = ttsAudioCache.keys().next().value;
        if (oldest) ttsAudioCache.delete(oldest);
      }
      ttsAudioCache.set(cacheKey, base64Audio);

      return {
        base64Wav: base64Audio,
        mimeType: 'audio/wav',
        provider: 'Gemini TTS (gemini-3.8-flash-lite-tts)',
        voiceName: assignment.voiceName,
      };
    } catch (err) {
      lastErr = err;
      const errMsg = err instanceof Error ? err.message : String(err || '');
      if (errMsg.includes('429') || errMsg.includes('RESOURCE_EXHAUSTED')) {
        ttsQuotaCooldownUntil = Date.now() + 1000 * 60 * 15;
        throw new Error(
          'GEMINI_TTS_QUOTA_EXHAUSTED: Gemini TTS free-tier quota temporarily exhausted.'
        );
      }
    }
  }

  throw lastErr instanceof Error
    ? lastErr
    : new Error('TTS generation failed.');
}

function buildWavFromPcm24k(pcm: Buffer): Buffer {
  const header = Buffer.alloc(44);
  const sampleRate = 24000;
  const numChannels = 1;
  const bitsPerSample = 16;
  const byteRate = sampleRate * numChannels * (bitsPerSample / 8);
  const blockAlign = numChannels * (bitsPerSample / 8);

  header.write('RIFF', 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(numChannels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write('data', 36);
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

export type TtsStreamEvent =
  | { type: 'meta'; voiceName: string; sampleRate: number }
  | { type: 'wav'; base64Wav: string; mimeType: string; voiceName: string }
  | { type: 'pcm'; data: string }
  | { type: 'fallback'; reason: string }
  | { type: 'done' };

export async function streamReceptionistSpeech(
  params: {
    text: string;
    language?: string;
    sessionKey?: string;
  },
  onEvent: (event: TtsStreamEvent) => void,
  signal?: AbortSignal
): Promise<void> {
  if (!ttsAi) {
    onEvent({
      type: 'fallback',
      reason: 'GEMINI_API_KEY is not configured for server-side TTS.',
    });
    return;
  }

  const assignment = serverCallVoiceRegistry.getOrLockVoice(
    params.sessionKey || 'default-call',
    'GEMINI_TTS',
    DEFAULT_RECEPTIONIST_VOICE
  );

  const cacheKey = `${assignment.voiceName}:${params.text.trim()}`;
  const cached = ttsAudioCache.get(cacheKey);
  if (cached) {
    onEvent({
      type: 'wav',
      base64Wav: cached,
      mimeType: 'audio/wav',
      voiceName: assignment.voiceName,
    });
    return;
  }

  if (Date.now() < ttsQuotaCooldownUntil) {
    onEvent({
      type: 'fallback',
      reason: 'GEMINI_TTS_QUOTA_EXHAUSTED: Gemini TTS free-tier quota temporarily exhausted.',
    });
    return;
  }

  let sentAudio = false;
  let sentMeta = false;
  try {
    const stream = await ttsAi.models.generateContentStream({
      model: 'gemini-3.8-flash-lite-tts',
      contents: [
        {
          role: 'user',
          parts: [
            {
              text: params.text,
              speechMetadata: {
                style: UNIFIED_RECEPTIONIST_STYLE,
              },
            },
          ],
        },
      ],
      config: {
        responseModalities: ['AUDIO'],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: { voiceName: assignment.voiceName },
          },
        },
      },
    });

    const pcmBuffers: Buffer[] = [];
    for await (const chunk of stream) {
      if (signal?.aborted) return;
      const data = chunk.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
      if (data) {
        if (!sentMeta) {
          sentMeta = true;
          onEvent({ type: 'meta', voiceName: assignment.voiceName, sampleRate: 24000 });
        }
        sentAudio = true;
        pcmBuffers.push(Buffer.from(data, 'base64'));
        onEvent({ type: 'pcm', data });
      }
    }

    if (!sentAudio) {
      onEvent({ type: 'fallback', reason: 'TTS stream returned empty audio.' });
      return;
    }

    const fullWav = buildWavFromPcm24k(Buffer.concat(pcmBuffers)).toString('base64');
    if (ttsAudioCache.size >= 40) {
      const oldest = ttsAudioCache.keys().next().value;
      if (oldest) ttsAudioCache.delete(oldest);
    }
    ttsAudioCache.set(cacheKey, fullWav);
    onEvent({ type: 'done' });
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : String(err || '');
    if (errMsg.includes('429') || errMsg.includes('RESOURCE_EXHAUSTED')) {
      ttsQuotaCooldownUntil = Date.now() + 1000 * 60 * 15;
    }
    if (!sentAudio) {
      onEvent({
        type: 'fallback',
        reason: errMsg || 'TTS streaming failed.',
      });
    } else {
      onEvent({ type: 'done' });
    }
  }
}
