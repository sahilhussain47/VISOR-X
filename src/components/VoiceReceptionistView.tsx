import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Mic,
  MicOff,
  PhoneForwarded,
  Send,
  Square,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import { HOSPITAL_HELPLINE_NUMBER, HOSPITAL_HELPLINE_TEL } from '../shared/hospital';
import {
  buildBrowserSpeechConfig,
  computeSpeechSafetyTimeoutMs,
  DEFAULT_RECEPTIONIST_VOICE,
  selectPreferredBrowserVoice,
  SingleVoiceCallRegistry,
} from '../shared/voicePolicy';
import type {
  Appointment,
  ConversationMessage,
  Escalation,
  IntentCategory,
} from '../shared/types';

interface VoiceTurnResponse {
  conversationId: string;
  sessionKey: string;
  reply: string;
  intent: IntentCategory;
  bookingConfirmation: Appointment | null;
  escalation: Escalation | null;
  languageDetected: 'en-IN' | 'hi-IN' | 'hi-EN';
  latencyMs: number;
  aiProviderStatus: 'GEMINI_LIVE' | 'SAFETY_OVERRIDE' | 'FALLBACK_DEGRADED';
  errorNotice?: string;
}

interface VoiceReceptionistViewProps {
  queuedPrompt?: string | null;
  onConsumeQueuedPrompt: () => void;
  onEscalationCreated?: () => void;
}

type VoiceEngineState = 'IDLE' | 'LISTENING' | 'PROCESSING' | 'SPEAKING';

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  0: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

const SESSION_STORAGE_KEY = 'visorx_active_session_key';

function decodeBase64ToBytes(base64: string): Uint8Array<ArrayBuffer> {
  const binary = window.atob(base64);
  const buffer = new ArrayBuffer(binary.length);
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function pcm16LeBytesToFloat32(bytes: Uint8Array): Float32Array<ArrayBuffer> {
  const sampleCount = Math.floor(bytes.byteLength / 2);
  const floats = new Float32Array(new ArrayBuffer(sampleCount * 4));
  const view = new DataView(bytes.buffer, bytes.byteOffset, sampleCount * 2);
  for (let i = 0; i < sampleCount; i += 1) {
    floats[i] = view.getInt16(i * 2, true) / 32768;
  }
  return floats;
}

export function VoiceReceptionistView({
  queuedPrompt,
  onConsumeQueuedPrompt,
  onEscalationCreated,
}: VoiceReceptionistViewProps) {
  const [sessionKey, setSessionKey] = useState<string>(() => {
    const saved = sessionStorage.getItem(SESSION_STORAGE_KEY);
    if (saved) return saved;
    const fresh = `sess-${Math.random().toString(36).slice(2, 10)}`;
    sessionStorage.setItem(SESSION_STORAGE_KEY, fresh);
    return fresh;
  });

  const [voiceState, setVoiceState] = useState<VoiceEngineState>('IDLE');
  const [interactionMode, setInteractionMode] = useState<'voice' | 'text'>('voice');
  const [micPermission, setMicPermission] = useState<'prompt' | 'granted' | 'denied'>('prompt');
  const [voiceOutputEnabled, setVoiceOutputEnabled] = useState(true);
  const [bargeInEnabled, setBargeInEnabled] = useState(true);

  const [messages, setMessages] = useState<ConversationMessage[]>([]);
  const [activeIntent, setActiveIntent] = useState<IntentCategory>('UNKNOWN');
  const [lastLanguage, setLastLanguage] = useState<string>('AUTO (en-IN / hi-IN / hi-EN)');
  const [latestBooking, setLatestBooking] = useState<Appointment | null>(null);
  const [activeEscalation, setActiveEscalation] = useState<Escalation | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [infoBanner, setInfoBanner] = useState<string | null>(null);
  const [pendingReplay, setPendingReplay] = useState<{ text: string; languageTag: string } | null>(null);
  const [speakingMessageId, setSpeakingMessageId] = useState<string | null>(null);
  const [initializedSessionKey, setInitializedSessionKey] = useState<string | null>(null);

  const [interimTranscript, setInterimTranscript] = useState('');
  const [textInput, setTextInput] = useState('');
  const [callSeconds, setCallSeconds] = useState(0);
  const [audioLevel, setAudioLevel] = useState(0);
  const [activeVoiceLabel, setActiveVoiceLabel] = useState<string>(
    `${DEFAULT_RECEPTIONIST_VOICE} (Single-Voice)`
  );

  const audioElemRef = useRef<HTMLAudioElement | null>(null);
  const activeBlobUrlRef = useRef<string | null>(null);
  const playbackAudioCtxRef = useRef<AudioContext | null>(null);
  const activeAudioSourceRef = useRef<AudioBufferSourceNode | null>(null);
  const streamAudioSourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());
  const ttsAbortRef = useRef<AbortController | null>(null);
  const micAudioContextRef = useRef<AudioContext | null>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const voiceStateRef = useRef<VoiceEngineState>('IDLE');
  const transcriptContainerRef = useRef<HTMLDivElement | null>(null);
  const textInputRef = useRef<HTMLInputElement | null>(null);
  const voiceRegistryRef = useRef(new SingleVoiceCallRegistry());
  const lockedProviderRef = useRef<'GEMINI_TTS' | 'BROWSER_TTS' | null>(null);
  const lockedBrowserVoiceRef = useRef<SpeechSynthesisVoice | null>(null);
  const ttsSeqRef = useRef(0);
  const voiceOutputEnabledRef = useRef(voiceOutputEnabled);
  const speechTimersRef = useRef<{ safety?: number; resume?: number }>({});
  const geminiTtsQuotaCooldownRef = useRef(false);
  const clientTtsCacheRef = useRef<Map<string, { base64Wav: string; mimeType: string; voiceName: string }>>(
    new Map()
  );

  useEffect(() => {
    voiceStateRef.current = voiceState;
  }, [voiceState]);

  useEffect(() => {
    voiceOutputEnabledRef.current = voiceOutputEnabled;
  }, [voiceOutputEnabled]);

  // Check server TTS cooldown upfront so browser voice locks cleanly without avoidable 503s
  useEffect(() => {
    let active = true;
    apiFetch<{ integrations?: { geminiTtsQuotaCooldown?: boolean } }>('/api/health')
      .then((res) => {
        if (!active) return;
        geminiTtsQuotaCooldownRef.current = Boolean(res.integrations?.geminiTtsQuotaCooldown);
      })
      .catch(() => {
        // Ignore; speakText still handles 503 gracefully if health probe fails
      });
    return () => {
      active = false;
    };
  }, [sessionKey]);

  // Call duration timer
  useEffect(() => {
    const timer = window.setInterval(() => {
      setCallSeconds((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [sessionKey]);

  // Load or resume persistent conversation & journey on mount / session switch
  useEffect(() => {
    let active = true;
    setInitializedSessionKey(null);
    apiFetch<{
      conversation: { id: string; detected_intent: IntentCategory };
      messages: ConversationMessage[];
      greeting: string;
    }>('/api/conversations', {
      method: 'POST',
      body: JSON.stringify({ session_key: sessionKey, channel: 'WEB_VOICE' }),
    })
      .then((res) => {
        if (!active) return;
        setActiveIntent(res.conversation.detected_intent);
        if (res.messages.length === 0) {
          setMessages((prev) =>
            prev.length > 0
              ? prev
              : [
                  {
                    id: 'welcome-msg',
                    conversation_id: res.conversation.id,
                    speaker: 'AI',
                    content: res.greeting,
                    language_tag: 'en-IN',
                    tools_invoked: [],
                    safety_flagged: false,
                    was_interrupted: false,
                    latency_ms: 0,
                    created_at: new Date().toISOString(),
                  },
                ]
          );
        } else {
          setMessages(res.messages);
        }
        setInitializedSessionKey(sessionKey);
      })
      .catch((err) => {
        if (active) {
          setErrorBanner(err instanceof Error ? err.message : 'Unable to resume session');
          setInitializedSessionKey(sessionKey);
        }
      });
    return () => {
      active = false;
    };
  }, [sessionKey]);

  useEffect(() => {
    const el = transcriptContainerRef.current;
    if (el) {
      el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
    }
  }, [messages, interimTranscript]);

  // Handle queued demo prompt from Public Portal only after conversation session finishes initializing
  useEffect(() => {
    if (queuedPrompt && initializedSessionKey === sessionKey) {
      onConsumeQueuedPrompt();
      void sendUtterance(queuedPrompt, false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [queuedPrompt, initializedSessionKey, sessionKey]);

  // Pre-warm browser SpeechSynthesis voice list if needed as a whole-call fallback
  useEffect(() => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    window.speechSynthesis.getVoices();
    const onVoices = () => {
      window.speechSynthesis.getVoices();
    };
    window.speechSynthesis.addEventListener?.('voiceschanged', onVoices);
    return () => {
      window.speechSynthesis.removeEventListener?.('voiceschanged', onVoices);
    };
  }, []);

  // Cleanup audio & mic on unmount
  useEffect(() => {
    return () => {
      stopAllPlayback();
      stopListeningHardware();
      if (playbackAudioCtxRef.current && playbackAudioCtxRef.current.state !== 'closed') {
        void playbackAudioCtxRef.current.close().catch(() => {});
        playbackAudioCtxRef.current = null;
      }
    };
  }, []);

  function clearSpeechTimers() {
    if (speechTimersRef.current.safety) {
      window.clearTimeout(speechTimersRef.current.safety);
    }
    if (speechTimersRef.current.resume) {
      window.clearInterval(speechTimersRef.current.resume);
    }
    speechTimersRef.current = {};
  }

  function unlockAudioPlayback() {
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        if (!playbackAudioCtxRef.current || playbackAudioCtxRef.current.state === 'closed') {
          playbackAudioCtxRef.current = new AudioCtx();
        }
        const ctx = playbackAudioCtxRef.current;
        if (ctx.state === 'suspended') {
          void ctx.resume();
        }
        const silentBuf = ctx.createBuffer(1, 1, 22050);
        const src = ctx.createBufferSource();
        src.buffer = silentBuf;
        src.connect(ctx.destination);
        src.start(0);
      }
    } catch {
      // Fallback to HTMLAudioElement or SpeechSynthesis if Web Audio is blocked
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.resume();
      } catch {
        // ignore
      }
    }
  }

  function stopAllPlayback(invalidatePending = true) {
    if (invalidatePending) {
      ttsSeqRef.current += 1;
    }
    if (ttsAbortRef.current) {
      ttsAbortRef.current.abort();
      ttsAbortRef.current = null;
    }
    clearSpeechTimers();
    setSpeakingMessageId(null);

    if (activeAudioSourceRef.current) {
      try {
        activeAudioSourceRef.current.onended = null;
        activeAudioSourceRef.current.stop();
        activeAudioSourceRef.current.disconnect();
      } catch {
        // ignore
      }
      activeAudioSourceRef.current = null;
    }

    for (const src of streamAudioSourcesRef.current) {
      try {
        src.onended = null;
        src.stop();
        src.disconnect();
      } catch {
        // ignore
      }
    }
    streamAudioSourcesRef.current.clear();

    if (audioElemRef.current) {
      audioElemRef.current.onended = null;
      audioElemRef.current.onerror = null;
      audioElemRef.current.pause();
      audioElemRef.current.currentTime = 0;
      audioElemRef.current = null;
    }

    if (activeBlobUrlRef.current) {
      URL.revokeObjectURL(activeBlobUrlRef.current);
      activeBlobUrlRef.current = null;
    }

    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
  }

  function stopListeningHardware() {
    if (recognitionRef.current) {
      try {
        recognitionRef.current.abort();
      } catch {
        // ignore
      }
      recognitionRef.current = null;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      try {
        mediaRecorderRef.current.stop();
      } catch {
        // ignore
      }
    }
    if (micAudioContextRef.current) {
      try {
        void micAudioContextRef.current.close();
      } catch {
        // ignore
      }
      micAudioContextRef.current = null;
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
    }
    setAudioLevel(0);
  }

  async function waitForSingleBrowserVoice(seq: number): Promise<SpeechSynthesisVoice | null> {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return null;
    if (lockedBrowserVoiceRef.current) return lockedBrowserVoiceRef.current;

    let voices = window.speechSynthesis.getVoices();
    if (voices.length === 0) {
      await new Promise<void>((resolve) => {
        let settled = false;
        const done = () => {
          if (settled) return;
          settled = true;
          window.speechSynthesis.removeEventListener?.('voiceschanged', onChanged);
          resolve();
        };
        const onChanged = () => {
          if (window.speechSynthesis.getVoices().length > 0) {
            done();
          }
        };
        window.speechSynthesis.addEventListener?.('voiceschanged', onChanged);
        window.setTimeout(done, 250);
      });
      if (seq !== ttsSeqRef.current) return null;
      voices = window.speechSynthesis.getVoices();
    }

    const preferred = selectPreferredBrowserVoice(voices);
    if (preferred) {
      lockedBrowserVoiceRef.current = preferred;
    }
    return preferred;
  }

  async function playLockedBrowserVoice(
    text: string,
    languageTag: string,
    seq: number,
    messageId?: string
  ) {
    if (seq !== ttsSeqRef.current) return;
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      setVoiceState('IDLE');
      setSpeakingMessageId(null);
      setErrorBanner('Speech synthesis is unavailable in this browser.');
      return;
    }

    const chosenVoice = await waitForSingleBrowserVoice(seq);
    if (seq !== ttsSeqRef.current || voiceStateRef.current === 'LISTENING') return;

    const speechCfg = buildBrowserSpeechConfig(chosenVoice);
    lockedProviderRef.current = 'BROWSER_TTS';
    voiceRegistryRef.current.getOrLockVoice(
      sessionKey,
      'BROWSER_TTS',
      speechCfg.voiceName,
      chosenVoice?.voiceURI
    );
    setActiveVoiceLabel(speechCfg.voiceLabel);
    setPendingReplay(null);
    if (messageId) setSpeakingMessageId(messageId);

    const utter = new SpeechSynthesisUtterance(text);
    if (chosenVoice) {
      utter.voice = chosenVoice;
    }
    utter.lang = speechCfg.lang;
    utter.rate = speechCfg.rate;
    utter.pitch = speechCfg.pitch;

    const finishSpeaking = () => {
      clearSpeechTimers();
      if (ttsSeqRef.current === seq) {
        setSpeakingMessageId(null);
        if (voiceStateRef.current === 'SPEAKING') {
          setVoiceState('IDLE');
        }
      }
    };

    const timeoutMs = computeSpeechSafetyTimeoutMs(text);
    speechTimersRef.current.safety = window.setTimeout(() => {
      if (ttsSeqRef.current === seq && !window.speechSynthesis.speaking) {
        finishSpeaking();
      } else if (ttsSeqRef.current === seq) {
        window.speechSynthesis.cancel();
        finishSpeaking();
      }
    }, timeoutMs);

    // Chrome can silently pause SpeechSynthesis on multi-sentence replies unless resumed periodically
    speechTimersRef.current.resume = window.setInterval(() => {
      if (ttsSeqRef.current !== seq) {
        clearSpeechTimers();
        return;
      }
      if (window.speechSynthesis.paused) {
        window.speechSynthesis.resume();
      }
    }, 3500);

    utter.onstart = () => {
      if (ttsSeqRef.current === seq) {
        setPendingReplay(null);
      }
    };
    utter.onend = finishSpeaking;
    utter.onerror = (ev) => {
      const errCode = (ev as SpeechSynthesisErrorEvent).error;
      finishSpeaking();
      if (errCode === 'canceled' || errCode === 'interrupted') return;
      if (errCode === 'not-allowed') {
        setPendingReplay({ text, languageTag });
        setErrorBanner(
          'Browser autoplay blocked voice playback. Click "Enable & Play AI Voice" below to hear the response.'
        );
      }
    };

    window.speechSynthesis.cancel();
    window.speechSynthesis.resume();
    window.speechSynthesis.speak(utter);
  }

  async function playWavPayload(
    base64Wav: string,
    mimeType: string,
    text: string,
    languageTag: string,
    seq: number,
    messageId?: string
  ): Promise<boolean> {
    const bytes = decodeBase64ToBytes(base64Wav);
    const ctx = playbackAudioCtxRef.current;

    if (ctx && ctx.state !== 'closed') {
      try {
        if (ctx.state === 'suspended') {
          await ctx.resume();
        }
        if (ctx.state === 'running') {
          const decoded = await ctx.decodeAudioData(bytes.buffer.slice(0));
          if (seq !== ttsSeqRef.current || voiceStateRef.current === 'LISTENING') {
            return true;
          }
          const source = ctx.createBufferSource();
          source.buffer = decoded;
          source.connect(ctx.destination);
          activeAudioSourceRef.current = source;
          if (messageId) setSpeakingMessageId(messageId);
          setPendingReplay(null);
          source.onended = () => {
            if (activeAudioSourceRef.current === source) {
              activeAudioSourceRef.current = null;
            }
            if (ttsSeqRef.current === seq) {
              setSpeakingMessageId(null);
              if (voiceStateRef.current === 'SPEAKING') {
                setVoiceState('IDLE');
              }
            }
          };
          source.start(0);
          return true;
        }
      } catch {
        // Fall through to Blob URL <audio> playback
      }
    }

    const blob = new Blob([bytes], { type: mimeType || 'audio/wav' });
    const blobUrl = URL.createObjectURL(blob);
    activeBlobUrlRef.current = blobUrl;
    const audio = new Audio(blobUrl);
    audioElemRef.current = audio;
    if (messageId) setSpeakingMessageId(messageId);

    const cleanupAudio = () => {
      if (activeBlobUrlRef.current === blobUrl) {
        URL.revokeObjectURL(blobUrl);
        activeBlobUrlRef.current = null;
      }
      if (audioElemRef.current === audio) {
        audioElemRef.current = null;
      }
      if (ttsSeqRef.current === seq) {
        setSpeakingMessageId(null);
        if (voiceStateRef.current === 'SPEAKING') {
          setVoiceState('IDLE');
        }
      }
    };

    audio.onended = cleanupAudio;
    audio.onerror = cleanupAudio;

    try {
      await audio.play();
      setPendingReplay(null);
      return true;
    } catch {
      cleanupAudio();
      if (ttsSeqRef.current === seq) {
        setPendingReplay({ text, languageTag });
        setErrorBanner(
          'Browser blocked automatic audio playback. Click "Enable & Play AI Voice" below to hear the response.'
        );
      }
      return false;
    }
  }

  async function tryStreamingGeminiTts(
    text: string,
    languageTag: string,
    seq: number,
    messageId?: string
  ): Promise<'PLAYED' | 'FALLBACK_UNARY' | 'LOCKED_BROWSER' | 'ABORTED'> {
    const ctx = playbackAudioCtxRef.current;
    if (!ctx || ctx.state === 'closed') {
      return 'FALLBACK_UNARY';
    }
    if (ctx.state === 'suspended') {
      try {
        await ctx.resume();
      } catch {
        return 'FALLBACK_UNARY';
      }
    }
    if (ctx.state !== 'running') {
      return 'FALLBACK_UNARY';
    }

    const abortCtrl = new AbortController();
    ttsAbortRef.current = abortCtrl;

    let response: Response;
    try {
      response = await fetch('/api/voice/tts/stream', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text,
          language: languageTag,
          session_key: sessionKey,
        }),
        signal: abortCtrl.signal,
      });
    } catch {
      return seq !== ttsSeqRef.current ? 'ABORTED' : 'FALLBACK_UNARY';
    }

    if (!response.ok || !response.body) {
      return 'FALLBACK_UNARY';
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let assignedVoice: string = DEFAULT_RECEPTIONIST_VOICE;
    let sampleRate = 24000;
    let nextPlayTime = ctx.currentTime + 0.02;
    let scheduledChunks = 0;
    let completedChunks = 0;
    let streamDone = false;

    const maybeFinishStreaming = () => {
      if (streamDone && completedChunks >= scheduledChunks && ttsSeqRef.current === seq) {
        setSpeakingMessageId(null);
        if (voiceStateRef.current === 'SPEAKING') {
          setVoiceState('IDLE');
        }
      }
    };

    try {
      while (true) {
        if (seq !== ttsSeqRef.current || voiceStateRef.current === 'LISTENING') {
          abortCtrl.abort();
          return 'ABORTED';
        }

        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        let newlineIdx = buffer.indexOf('\n');
        while (newlineIdx !== -1) {
          const line = buffer.slice(0, newlineIdx).trim();
          buffer = buffer.slice(newlineIdx + 1);
          newlineIdx = buffer.indexOf('\n');
          if (!line) continue;

          const ev = JSON.parse(line) as
            | { type: 'meta'; voiceName: string; sampleRate: number }
            | { type: 'wav'; base64Wav: string; mimeType: string; voiceName: string }
            | { type: 'pcm'; data: string }
            | { type: 'fallback'; reason: string }
            | { type: 'done' };

          if (ev.type === 'meta') {
            assignedVoice = ev.voiceName || DEFAULT_RECEPTIONIST_VOICE;
            sampleRate = ev.sampleRate || 24000;
          } else if (ev.type === 'wav') {
            assignedVoice = ev.voiceName || DEFAULT_RECEPTIONIST_VOICE;
            lockedProviderRef.current = 'GEMINI_TTS';
            voiceRegistryRef.current.getOrLockVoice(sessionKey, 'GEMINI_TTS', assignedVoice);
            setActiveVoiceLabel(`${assignedVoice} (Single-Voice)`);
            clientTtsCacheRef.current.set(`${sessionKey}:${text.trim()}`, {
              base64Wav: ev.base64Wav,
              mimeType: ev.mimeType || 'audio/wav',
              voiceName: assignedVoice,
            });
            await playWavPayload(
              ev.base64Wav,
              ev.mimeType || 'audio/wav',
              text,
              languageTag,
              seq,
              messageId
            );
            return 'PLAYED';
          } else if (ev.type === 'fallback') {
            if ((ev.reason || '').toLowerCase().includes('quota')) {
              geminiTtsQuotaCooldownRef.current = true;
            }
            if (lockedProviderRef.current === null) {
              await playLockedBrowserVoice(text, languageTag, seq, messageId);
              return 'LOCKED_BROWSER';
            }
            return 'FALLBACK_UNARY';
          } else if (ev.type === 'pcm' && ev.data) {
            if (lockedProviderRef.current !== 'GEMINI_TTS') {
              lockedProviderRef.current = 'GEMINI_TTS';
              voiceRegistryRef.current.getOrLockVoice(sessionKey, 'GEMINI_TTS', assignedVoice);
              setActiveVoiceLabel(`${assignedVoice} (Single-Voice)`);
            }
            const bytes = decodeBase64ToBytes(ev.data);
            const floats = pcm16LeBytesToFloat32(bytes);
            if (floats.length === 0) continue;

            const audioBuffer = ctx.createBuffer(1, floats.length, sampleRate);
            audioBuffer.copyToChannel(floats, 0);

            const source = ctx.createBufferSource();
            source.buffer = audioBuffer;
            source.connect(ctx.destination);

            const startAt = Math.max(ctx.currentTime + 0.015, nextPlayTime);
            nextPlayTime = startAt + audioBuffer.duration;
            scheduledChunks += 1;
            streamAudioSourcesRef.current.add(source);
            if (messageId) setSpeakingMessageId(messageId);
            setPendingReplay(null);

            source.onended = () => {
              streamAudioSourcesRef.current.delete(source);
              completedChunks += 1;
              maybeFinishStreaming();
            };
            source.start(startAt);
          } else if (ev.type === 'done') {
            streamDone = true;
            maybeFinishStreaming();
          }
        }
      }
      streamDone = true;
      maybeFinishStreaming();
      return scheduledChunks > 0 ? 'PLAYED' : 'FALLBACK_UNARY';
    } catch {
      return seq !== ttsSeqRef.current ? 'ABORTED' : scheduledChunks > 0 ? 'PLAYED' : 'FALLBACK_UNARY';
    }
  }

  async function speakText(
    text: string,
    languageTag: string,
    messageId?: string,
    forceSpeak = false
  ) {
    const seq = ++ttsSeqRef.current;
    if (!forceSpeak && !voiceOutputEnabledRef.current) {
      setVoiceState('IDLE');
      setSpeakingMessageId(null);
      return;
    }

    stopAllPlayback(false);
    setVoiceState('SPEAKING');
    if (messageId) setSpeakingMessageId(messageId);

    // If this call already locked browser TTS on turn 1, stay on that single voice for the whole call.
    if (lockedProviderRef.current === 'BROWSER_TTS') {
      await playLockedBrowserVoice(text, languageTag, seq, messageId);
      return;
    }

    // If server Gemini TTS is known to be in quota cooldown before turn 1 locks, start this call cleanly in browser TTS.
    if (lockedProviderRef.current === null && geminiTtsQuotaCooldownRef.current) {
      await playLockedBrowserVoice(text, languageTag, seq, messageId);
      return;
    }

    const cacheKey = `${sessionKey}:${text.trim()}`;
    const cachedClientAudio = clientTtsCacheRef.current.get(cacheKey);
    if (cachedClientAudio) {
      const assignedVoice = cachedClientAudio.voiceName || DEFAULT_RECEPTIONIST_VOICE;
      lockedProviderRef.current = 'GEMINI_TTS';
      voiceRegistryRef.current.getOrLockVoice(sessionKey, 'GEMINI_TTS', assignedVoice);
      setActiveVoiceLabel(`${assignedVoice} (Single-Voice)`);
      await playWavPayload(
        cachedClientAudio.base64Wav,
        cachedClientAudio.mimeType,
        text,
        languageTag,
        seq,
        messageId
      );
      return;
    }

    // Stream raw PCM chunks progressively so the first word plays in ~500ms
    const streamStatus = await tryStreamingGeminiTts(text, languageTag, seq, messageId);
    if (streamStatus === 'PLAYED' || streamStatus === 'LOCKED_BROWSER' || streamStatus === 'ABORTED') {
      return;
    }

    try {
      const tts = await apiFetch<{
        audioAvailable?: boolean;
        base64Wav?: string;
        mimeType?: string;
        voiceName?: string;
        reason?: string;
      }>('/api/voice/tts', {
        method: 'POST',
        body: JSON.stringify({
          text,
          language: languageTag,
          session_key: sessionKey,
        }),
      });

      if (seq !== ttsSeqRef.current || voiceStateRef.current === 'LISTENING') {
        return; // Interrupted or superseded by a newer turn
      }

      if (tts.audioAvailable === false || !tts.base64Wav) {
        if ((tts.reason || '').toLowerCase().includes('quota')) {
          geminiTtsQuotaCooldownRef.current = true;
        }
        if (lockedProviderRef.current === null) {
          await playLockedBrowserVoice(text, languageTag, seq, messageId);
        } else {
          setSpeakingMessageId(null);
          setVoiceState('IDLE');
          setErrorBanner(
            'Server TTS quota was reached mid-call. Click "New Call Session" to continue with the consistent single browser voice.'
          );
        }
        return;
      }

      const assignedVoice = tts.voiceName || DEFAULT_RECEPTIONIST_VOICE;
      lockedProviderRef.current = 'GEMINI_TTS';
      voiceRegistryRef.current.getOrLockVoice(sessionKey, 'GEMINI_TTS', assignedVoice);
      setActiveVoiceLabel(`${assignedVoice} (Single-Voice)`);
      clientTtsCacheRef.current.set(cacheKey, {
        base64Wav: tts.base64Wav,
        mimeType: tts.mimeType || 'audio/wav',
        voiceName: assignedVoice,
      });

      await playWavPayload(
        tts.base64Wav,
        tts.mimeType || 'audio/wav',
        text,
        languageTag,
        seq,
        messageId
      );
    } catch (err) {
      if (seq !== ttsSeqRef.current) return;
      const errMsg = err instanceof Error ? err.message : '';
      if (errMsg.toLowerCase().includes('quota')) {
        geminiTtsQuotaCooldownRef.current = true;
      }
      // Never switch voices mid-call: only lock browser TTS if Gemini TTS was NOT yet used in this call.
      if (lockedProviderRef.current === null) {
        await playLockedBrowserVoice(text, languageTag, seq, messageId);
      } else {
        setSpeakingMessageId(null);
        setVoiceState('IDLE');
        setErrorBanner(
          'Server TTS quota was reached mid-call. Click "New Call Session" to continue with the consistent single browser voice.'
        );
      }
    }
  }

  async function sendUtterance(utterance: string, wasInterrupted: boolean) {
    const clean = utterance.trim();
    if (!clean) return;
    setErrorBanner(null);
    setInfoBanner(null);
    setPendingReplay(null);

    const optimisticMsg: ConversationMessage = {
      id: `local-${Date.now()}`,
      conversation_id: sessionKey,
      speaker: 'PATIENT',
      content: clean,
      language_tag: 'en-IN',
      tools_invoked: [],
      safety_flagged: false,
      was_interrupted: wasInterrupted,
      latency_ms: 0,
      created_at: new Date().toISOString(),
    };

    setMessages((prev) => [...prev, optimisticMsg]);
    setVoiceState('PROCESSING');

    try {
      const res = await apiFetch<VoiceTurnResponse>('/api/voice/turn', {
        method: 'POST',
        body: JSON.stringify({
          session_key: sessionKey,
          utterance: clean,
          channel: interactionMode === 'text' ? 'WEB_TEXT' : 'WEB_VOICE',
          was_interrupted: wasInterrupted,
        }),
      });

      const aiMsgId = `ai-${Date.now()}`;
      const aiMsg: ConversationMessage = {
        id: aiMsgId,
        conversation_id: res.conversationId,
        speaker: 'AI',
        content: res.reply,
        language_tag: res.languageDetected,
        intent_tag: res.intent,
        tools_invoked: [],
        safety_flagged: Boolean(res.escalation),
        was_interrupted: false,
        latency_ms: res.latencyMs,
        created_at: new Date().toISOString(),
      };

      setMessages((prev) => [...prev, aiMsg]);
      setActiveIntent(res.intent);
      setLastLanguage(res.languageDetected);
      if (res.bookingConfirmation) {
        setLatestBooking(res.bookingConfirmation);
      }
      if (res.escalation) {
        setActiveEscalation(res.escalation);
        onEscalationCreated?.();
      }
      if (res.errorNotice) {
        setErrorBanner(res.errorNotice);
      }

      await speakText(res.reply, res.languageDetected, aiMsgId);
    } catch (err) {
      setVoiceState('IDLE');
      setErrorBanner(
        err instanceof Error
          ? err.message
          : 'Failed to reach VISOR-X agent. Click "Request Human Staff" if urgent.'
      );
    }
  }

  function startMediaRecorderCapture(stream: MediaStream, interruptedAi: boolean) {
    if (typeof MediaRecorder === 'undefined') {
      stopListeningHardware();
      setVoiceState('IDLE');
      setErrorBanner(
        'Voice recording is unavailable in this browser. Please type your message or use the demo buttons.'
      );
      return;
    }

    const recorder = new MediaRecorder(stream);
    audioChunksRef.current = [];
    recorder.ondataavailable = (ev) => {
      if (ev.data.size > 0) audioChunksRef.current.push(ev.data);
    };
    recorder.onstop = () => {
      const blob = new Blob(audioChunksRef.current, { type: 'audio/webm' });
      stopListeningHardware();
      if (blob.size < 256) {
        setVoiceState('IDLE');
        setErrorBanner('No audio recorded. Click the microphone to try again or type below.');
        return;
      }
      const reader = new FileReader();
      reader.onloadend = async () => {
        const base64 = String(reader.result || '').split(',')[1];
        if (!base64) {
          setVoiceState('IDLE');
          return;
        }
        setVoiceState('PROCESSING');
        try {
          const stt = await apiFetch<{ transcript: string }>('/api/voice/transcribe', {
            method: 'POST',
            body: JSON.stringify({ base64Audio: base64, mimeType: 'audio/webm' }),
          });
          if (stt.transcript) {
            await sendUtterance(stt.transcript, interruptedAi);
          } else {
            setVoiceState('IDLE');
            setErrorBanner('Could not detect speech in audio. Please speak clearly or type below.');
          }
        } catch (err) {
          setVoiceState('IDLE');
          setErrorBanner(
            err instanceof Error
              ? err.message
              : 'Speech transcription failed. Please type your message below.'
          );
        }
      };
      reader.readAsDataURL(blob);
    };
    mediaRecorderRef.current = recorder;
    recorder.start();
  }

  async function startVoiceCapture() {
    unlockAudioPlayback();
    setErrorBanner(null);

    // Barge-in: if AI is currently speaking, interrupt immediately!
    const interruptedAi = voiceStateRef.current === 'SPEAKING';
    if (interruptedAi) {
      stopAllPlayback();
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;
      setMicPermission('granted');
      setVoiceState('LISTENING');

      // Monitor mic input amplitude for visual meter & optional barge-in
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtx();
      micAudioContextRef.current = ctx;
      const src = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      src.connect(analyser);
      const dataArr = new Uint8Array(analyser.frequencyBinCount);

      const tickMeter = () => {
        if (voiceStateRef.current !== 'LISTENING') return;
        analyser.getByteFrequencyData(dataArr);
        const avg = dataArr.reduce((a, b) => a + b, 0) / dataArr.length;
        setAudioLevel(Math.min(100, Math.round((avg / 128) * 100)));
        if (
          bargeInEnabled &&
          avg > 28 &&
          (audioElemRef.current ||
            activeAudioSourceRef.current ||
            window.speechSynthesis?.speaking)
        ) {
          stopAllPlayback();
        }
        requestAnimationFrame(tickMeter);
      };
      requestAnimationFrame(tickMeter);

      // Try Web Speech API for real-time interim transcription + MediaRecorder fallback for Gemini STT
      const SpeechRecCtor =
        (window as unknown as { SpeechRecognition?: new () => SpeechRecognitionLike }).SpeechRecognition ||
        (window as unknown as { webkitSpeechRecognition?: new () => SpeechRecognitionLike }).webkitSpeechRecognition;

      if (SpeechRecCtor) {
        const rec = new SpeechRecCtor();
        rec.lang = 'en-IN';
        rec.continuous = false;
        rec.interimResults = true;
        let switchedToRecorder = false;

        rec.onresult = (event) => {
          let finalStr = '';
          let interimStr = '';
          for (let i = event.resultIndex; i < event.results.length; i += 1) {
            const res = event.results[i];
            if (res.isFinal) {
              finalStr += res[0].transcript;
            } else {
              interimStr += res[0].transcript;
            }
          }
          setInterimTranscript(interimStr);
          if (finalStr.trim()) {
            setInterimTranscript('');
            stopListeningHardware();
            void sendUtterance(finalStr.trim(), interruptedAi);
          }
        };

        rec.onerror = (ev) => {
          setInterimTranscript('');
          const errType = ev?.error || 'unknown';
          if (
            errType === 'network' ||
            errType === 'service-not-allowed' ||
            errType === 'language-not-supported'
          ) {
            // Browser speech recognition service unavailable (common in iframes); seamlessly use MediaRecorder + Gemini STT
            switchedToRecorder = true;
            recognitionRef.current = null;
            if (mediaStreamRef.current) {
              setInfoBanner(
                'Recording voice via server transcription — click Stop when finished speaking.'
              );
              startMediaRecorderCapture(mediaStreamRef.current, interruptedAi);
            }
            return;
          }
          if (errType === 'not-allowed' || errType === 'audio-capture') {
            setMicPermission('denied');
            setErrorBanner(
              'Microphone access was blocked by the browser. Allow microphone access or type below.'
            );
          } else if (errType === 'no-speech') {
            setErrorBanner('No speech detected. Please speak clearly or type your message below.');
          }
        };

        rec.onend = () => {
          if (switchedToRecorder) return;
          if (voiceStateRef.current === 'LISTENING') {
            setVoiceState('IDLE');
            stopListeningHardware();
          }
        };

        recognitionRef.current = rec;
        rec.start();
      } else {
        startMediaRecorderCapture(stream, interruptedAi);
      }
    } catch {
      setMicPermission('denied');
      setVoiceState('IDLE');
      setErrorBanner(
        'Microphone permission was denied or unavailable. You can use the text input or demo buttons below.'
      );
    }
  }

  function handleStopVoiceOrInterrupt() {
    unlockAudioPlayback();
    setInfoBanner(null);
    if (voiceState === 'SPEAKING') {
      stopAllPlayback();
      setVoiceState('IDLE');
    } else if (voiceState === 'LISTENING') {
      if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
        mediaRecorderRef.current.stop();
        setVoiceState('PROCESSING');
      } else if (recognitionRef.current) {
        try {
          recognitionRef.current.stop();
        } catch {
          stopListeningHardware();
          setVoiceState('IDLE');
        }
      } else {
        stopListeningHardware();
        setVoiceState('IDLE');
      }
    }
  }

  async function handleManualEscalate() {
    unlockAudioPlayback();
    setErrorBanner(null);
    try {
      const res = await apiFetch<{ escalation: Escalation | null; reply: string }>(
        '/api/escalations',
        {
          method: 'POST',
          body: JSON.stringify({
            session_key: sessionKey,
            reason: 'Patient clicked Request Human Staff button during reception call.',
            urgency_level: 'HIGH',
          }),
        }
      );
      if (res.escalation) setActiveEscalation(res.escalation);
      const aiMsgId = `esc-ai-${Date.now()}`;
      setMessages((prev) => [
        ...prev,
        {
          id: aiMsgId,
          conversation_id: sessionKey,
          speaker: 'AI',
          content: res.reply,
          language_tag: 'en-IN',
          intent_tag: 'HUMAN_ASSISTANCE',
          tools_invoked: [],
          safety_flagged: true,
          was_interrupted: false,
          latency_ms: 0,
          created_at: new Date().toISOString(),
        },
      ]);
      onEscalationCreated?.();
      await speakText(res.reply, 'en-IN', aiMsgId);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Unable to reach escalation desk');
    }
  }

  function handleNewCallSession() {
    unlockAudioPlayback();
    stopAllPlayback();
    stopListeningHardware();
    voiceRegistryRef.current.clearSession(sessionKey);
    lockedProviderRef.current = null;
    lockedBrowserVoiceRef.current = null;
    clientTtsCacheRef.current.clear();
    setPendingReplay(null);
    setErrorBanner(null);
    setInfoBanner(null);
    setActiveVoiceLabel(`${DEFAULT_RECEPTIONIST_VOICE} (Single-Voice)`);
    const fresh = `sess-${Math.random().toString(36).slice(2, 10)}`;
    sessionStorage.setItem(SESSION_STORAGE_KEY, fresh);
    setInitializedSessionKey(null);
    setSessionKey(fresh);
    setMessages([]);
    setLatestBooking(null);
    setActiveEscalation(null);
    setCallSeconds(0);
    setVoiceState('IDLE');
  }

  function handleTextSubmit(e: FormEvent) {
    e.preventDefault();
    if (!textInput.trim()) return;
    unlockAudioPlayback();
    const wasInterrupted = voiceState === 'SPEAKING';
    if (wasInterrupted) stopAllPlayback();
    const text = textInput;
    setTextInput('');
    void sendUtterance(text, wasInterrupted);
  }

  function handleQuickPrompt(prompt: string) {
    unlockAudioPlayback();
    const wasInterrupted = voiceState === 'SPEAKING';
    if (wasInterrupted) stopAllPlayback();
    void sendUtterance(prompt, wasInterrupted);
  }

  function handleReplayMessage(msg: ConversationMessage) {
    unlockAudioPlayback();
    setErrorBanner(null);
    setPendingReplay(null);
    if (!voiceOutputEnabledRef.current) {
      voiceOutputEnabledRef.current = true;
      setVoiceOutputEnabled(true);
    }
    void speakText(msg.content, msg.language_tag || 'en-IN', msg.id, true);
  }

  const formattedDuration = `${String(Math.floor(callSeconds / 60)).padStart(2, '0')}:${String(
    callSeconds % 60
  ).padStart(2, '0')}`;

  return (
    <div className="space-y-6">
      {/* Top Status & Quick Demo Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200/80 bg-white px-5 py-4 shadow-xs dark:border-slate-800/90 dark:bg-[#0f1623] dark:shadow-none xl:flex-nowrap">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
            <span className="font-mono tabular-nums">{formattedDuration}</span>
            <span aria-hidden="true">·</span>
            <span>Voice: {activeVoiceLabel.replace(' (Single-Voice)', '')}</span>
            <span aria-hidden="true">·</span>
            <span>{lastLanguage.startsWith('AUTO') ? 'EN / HI / Hinglish' : lastLanguage}</span>
            <span aria-hidden="true">·</span>
            <a
              href={HOSPITAL_HELPLINE_TEL}
              className="font-mono font-semibold text-teal-700 hover:underline dark:text-teal-400 whitespace-nowrap"
            >
              Helpline {HOSPITAL_HELPLINE_NUMBER}
            </a>
          </div>
          <h1 className="mt-1 text-2xl font-bold text-slate-900 dark:text-white">
            AI Voice Receptionist Desk
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            role="group"
            aria-label="Interaction Mode"
            className="inline-flex rounded-lg border border-slate-200 bg-slate-100/80 p-0.5 dark:border-slate-700 dark:bg-slate-800/80"
          >
            <button
              type="button"
              onClick={() => {
                setInteractionMode('voice');
                unlockAudioPlayback();
                voiceOutputEnabledRef.current = true;
                setVoiceOutputEnabled(true);
              }}
              className={`rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                interactionMode === 'voice'
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-teal-300'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              Voice Mode
            </button>
            <button
              type="button"
              onClick={() => {
                setInteractionMode('text');
                stopListeningHardware();
                stopAllPlayback();
                if (voiceStateRef.current === 'LISTENING' || voiceStateRef.current === 'SPEAKING') {
                  setVoiceState('IDLE');
                }
                voiceOutputEnabledRef.current = false;
                setVoiceOutputEnabled(false);
                textInputRef.current?.focus();
              }}
              className={`rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                interactionMode === 'text'
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-teal-300'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              Text Chat
            </button>
          </div>

          <button
            type="button"
            onClick={() => {
              if (voiceOutputEnabled) {
                stopAllPlayback();
                if (voiceStateRef.current === 'SPEAKING') {
                  setVoiceState('IDLE');
                }
                voiceOutputEnabledRef.current = false;
                setVoiceOutputEnabled(false);
              } else {
                unlockAudioPlayback();
                voiceOutputEnabledRef.current = true;
                setVoiceOutputEnabled(true);
              }
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
          >
            {voiceOutputEnabled ? (
              <Volume2 className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
            ) : (
              <VolumeX className="h-3.5 w-3.5 text-slate-400 dark:text-slate-500" />
            )}
            {voiceOutputEnabled ? 'Voice Audio On' : 'Muted'}
          </button>

          <button
            type="button"
            onClick={handleNewCallSession}
            className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
          >
            New Call Session
          </button>

          <button
            type="button"
            onClick={handleManualEscalate}
            className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-red-700 dark:bg-red-600 dark:hover:bg-red-500 whitespace-nowrap shrink-0"
          >
            <PhoneForwarded className="h-3.5 w-3.5" />
            Request Human Staff
          </button>
        </div>
      </div>

      {/* Urgent Escalation Alert Banner */}
      {activeEscalation && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-red-300 bg-red-50 px-5 py-4 text-red-900 dark:border-red-900/70 dark:bg-red-950/45 dark:text-red-100"
        >
          <div className="flex items-start gap-3">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-red-600 dark:text-red-400" />
            <div>
              <p className="font-display text-sm font-bold">
                URGENT ESCALATION ACTIVE · {activeEscalation.escalation_code} (
                {activeEscalation.status})
              </p>
              <p className="text-xs text-red-800 dark:text-red-200">{activeEscalation.reason}</p>
            </div>
          </div>
          <span className="font-mono text-xs font-semibold text-red-800 dark:text-red-200">
            Staff Online: {activeEscalation.handoff_packet.staff_available_at_trigger ? 'YES' : 'NO — CALL 112 / 108'}
          </span>
        </div>
      )}

      {/* Latest Booking Confirmation */}
      {latestBooking && (
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-emerald-200 bg-emerald-50/70 px-5 py-4 dark:border-emerald-900/60 dark:bg-emerald-950/35">
          <div className="flex items-center gap-3 text-emerald-800 dark:text-emerald-300">
            <CheckCircle2 className="h-5 w-5 shrink-0" />
            <div>
              <p className="font-display text-sm font-bold">
                Confirmed Appointment · {latestBooking.booking_reference}
              </p>
              <p className="text-xs text-emerald-950 dark:text-emerald-100">
                {latestBooking.doctor_name} · {latestBooking.department_name} ·{' '}
                <span className="font-mono tabular-nums">
                  {latestBooking.appointment_date} at {latestBooking.appointment_time}
                </span>
              </p>
            </div>
          </div>
          <span className="font-mono text-xs font-semibold text-emerald-800 dark:text-emerald-300">
            Status: {latestBooking.status}
          </span>
        </div>
      )}

      {/* Main Receptionist Workspace */}
      <div className="flex flex-col rounded-xl border border-slate-200/80 bg-white shadow-xs dark:border-slate-800/90 dark:bg-[#0f1623] dark:shadow-none">
          {/* Voice Control Header */}
          <div
            data-voice-state={voiceState}
            data-voice-label={activeVoiceLabel}
            className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 px-5 py-4 dark:border-slate-800/90"
          >
            <div className="flex items-center gap-3.5">
              <button
                type="button"
                onClick={
                  voiceState === 'LISTENING' || voiceState === 'SPEAKING'
                    ? handleStopVoiceOrInterrupt
                    : startVoiceCapture
                }
                aria-label={
                  voiceState === 'LISTENING'
                    ? 'Stop listening'
                    : voiceState === 'SPEAKING'
                    ? 'Interrupt AI speech'
                    : 'Start speaking to AI receptionist'
                }
                className={`inline-flex h-12 w-12 items-center justify-center rounded-full text-white transition-all duration-150 ${
                  voiceState === 'LISTENING'
                    ? 'bg-red-600 ring-4 ring-red-500/20 hover:bg-red-700'
                    : voiceState === 'SPEAKING'
                    ? 'bg-amber-600 ring-4 ring-amber-500/20 hover:bg-amber-700'
                    : 'bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500'
                }`}
              >
                {voiceState === 'LISTENING' ? (
                  <Square className="h-5 w-5" />
                ) : voiceState === 'SPEAKING' ? (
                  <MicOff className="h-5 w-5" />
                ) : (
                  <Mic className="h-5 w-5" />
                )}
              </button>

              <div>
                <div className="flex items-center gap-2">
                  <span className="font-display text-base font-semibold text-slate-900 dark:text-white">
                    {voiceState === 'IDLE' && 'Ready to Listen'}
                    {voiceState === 'LISTENING' && 'Listening (Speak in English, Hindi, or Hinglish)...'}
                    {voiceState === 'PROCESSING' && 'Processing with Gemini & Hospital APIs...'}
                    {voiceState === 'SPEAKING' && 'Speaking (Click Mic to Interrupt / Barge-In)'}
                  </span>
                </div>
                <div className="mt-1 flex items-center gap-3 text-xs text-slate-500 dark:text-slate-400">
                  <span>Mic: {micPermission}</span>
                  <span aria-hidden="true">·</span>
                  <label className="inline-flex cursor-pointer items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={bargeInEnabled}
                      onChange={(e) => setBargeInEnabled(e.target.checked)}
                      className="rounded border-slate-300 text-teal-600 dark:border-slate-600 dark:bg-slate-800"
                    />
                    Interruptible Barge-In
                  </label>
                </div>
              </div>
            </div>

            {/* Live Acoustic Equalizer & Audio Energy Meter */}
            <div className="flex items-center gap-3">
              <div className="flex h-6 items-center gap-1" aria-hidden="true">
                {[0.55, 0.9, 0.7, 1, 0.6].map((scale, idx) => (
                  <span
                    key={idx}
                    className={`w-1 rounded-full transition-all duration-150 ${
                      voiceState === 'SPEAKING'
                        ? 'animate-voice-bar bg-amber-500 dark:bg-amber-400'
                        : voiceState === 'LISTENING'
                        ? 'bg-teal-600 dark:bg-teal-400'
                        : 'bg-slate-200 dark:bg-slate-700'
                    }`}
                    style={{
                      height:
                        voiceState === 'SPEAKING'
                          ? `${Math.round(scale * 22)}px`
                          : voiceState === 'LISTENING'
                          ? `${Math.max(6, Math.round((Math.max(18, audioLevel) / 100) * 22 * scale))}px`
                          : '6px',
                      animationDelay: `${idx * 140}ms`,
                    }}
                  />
                ))}
              </div>
              <div className="h-2 w-24 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                <div
                  className="h-full bg-teal-600 transition-all duration-100 dark:bg-teal-400"
                  style={{ width: `${voiceState === 'LISTENING' ? Math.max(12, audioLevel) : 0}%` }}
                />
              </div>
            </div>
          </div>

          {/* Quick Judge Demo Prompts */}
          <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 bg-slate-50/70 px-5 py-2.5 dark:border-slate-800/90 dark:bg-slate-900/50">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Quick Demo Utterances:
            </span>
            <button
              type="button"
              disabled={voiceState === 'PROCESSING'}
              onClick={() =>
                handleQuickPrompt(
                  'Hello, I am a new patient. I want to book an appointment with a cardiologist.'
                )
              }
              className="rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 whitespace-nowrap"
            >
              Demo 1: New Cardiology Patient
            </button>
            <button
              type="button"
              disabled={voiceState === 'PROCESSING'}
              onClick={() =>
                handleQuickPrompt(
                  'I already have an appointment tomorrow, but I want to reschedule it. My patient ID is PAT-1001.'
                )
              }
              className="rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 whitespace-nowrap"
            >
              Demo 2: Reschedule (PAT-1001)
            </button>
            <button
              type="button"
              disabled={voiceState === 'PROCESSING'}
              onClick={() =>
                handleQuickPrompt(
                  'I am experiencing severe chest pain and difficulty breathing.'
                )
              }
              className="rounded-md border border-red-200 bg-red-50 px-2.5 py-1 text-xs font-medium text-red-700 transition-colors hover:bg-red-100 disabled:opacity-50 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300 dark:hover:bg-red-950/70 whitespace-nowrap"
            >
              Demo 3: Chest Pain Red-Flag
            </button>
            <button
              type="button"
              disabled={voiceState === 'PROCESSING'}
              onClick={() =>
                handleQuickPrompt(
                  'Hello, mujhe kal ke liye cardiologist ka appointment book karna hai.'
                )
              }
              className="rounded-md border border-teal-200 bg-teal-50 px-2.5 py-1 text-xs font-medium text-teal-800 transition-colors hover:bg-teal-100 disabled:opacity-50 dark:border-teal-800/60 dark:bg-teal-950/40 dark:text-teal-300 dark:hover:bg-teal-950/70 whitespace-nowrap"
            >
              Hinglish Code-Switch
            </button>
          </div>

          {/* Conversation Transcript */}
          <div
            ref={transcriptContainerRef}
            className="flex-1 space-y-4 overflow-y-auto p-5 max-h-[520px] min-h-[400px]"
          >
            {messages.map((m) => (
              <div
                key={m.id}
                className={`flex flex-col ${
                  m.speaker === 'PATIENT' ? 'items-end' : 'items-start'
                }`}
              >
                <div className="mb-1 flex items-center gap-2 text-xs text-slate-400 dark:text-slate-500">
                  <span className="font-semibold text-slate-600 dark:text-slate-300">
                    {m.speaker === 'PATIENT' ? 'Patient Caller' : 'VISOR-X Receptionist'}
                  </span>
                  <span className="font-mono text-[11px]">{m.language_tag}</span>
                  {m.was_interrupted && (
                    <span className="text-amber-600 dark:text-amber-400">· Interrupted AI</span>
                  )}
                  {m.latency_ms > 0 && (
                    <span className="font-mono text-[11px] tabular-nums">{m.latency_ms}ms</span>
                  )}
                  {m.speaker === 'AI' && (
                    <button
                      type="button"
                      onClick={() => {
                        if (voiceState === 'SPEAKING' && speakingMessageId === m.id) {
                          stopAllPlayback();
                          setVoiceState('IDLE');
                        } else {
                          handleReplayMessage(m);
                        }
                      }}
                      aria-label={
                        voiceState === 'SPEAKING' && speakingMessageId === m.id
                          ? 'Stop AI speech'
                          : 'Listen to AI response'
                      }
                      className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-teal-700 transition-colors hover:bg-teal-50 dark:text-teal-400 dark:hover:bg-teal-950/60"
                    >
                      {voiceState === 'SPEAKING' && speakingMessageId === m.id ? (
                        <>
                          <Square className="h-3 w-3" />
                          Stop
                        </>
                      ) : (
                        <>
                          <Volume2 className="h-3 w-3" />
                          Listen
                        </>
                      )}
                    </button>
                  )}
                </div>

                <div
                  className={`max-w-[85%] rounded-xl px-4 py-3 text-[14px] leading-relaxed ${
                    m.speaker === 'PATIENT'
                      ? 'bg-slate-900 text-white dark:bg-teal-600 dark:text-white'
                      : m.safety_flagged
                      ? 'border border-red-200 bg-red-50 text-red-950 dark:border-red-900/60 dark:bg-red-950/45 dark:text-red-100'
                      : 'border border-slate-200/90 bg-slate-50/90 text-slate-900 dark:border-slate-800 dark:bg-[#141d2e] dark:text-slate-100'
                  }`}
                >
                  {m.content}
                </div>
              </div>
            ))}

            {interimTranscript && (
              <div className="flex flex-col items-end opacity-80">
                <span className="mb-1 text-xs text-slate-400 dark:text-slate-500">Listening...</span>
                <div className="max-w-[80%] rounded-xl border border-dashed border-slate-300 bg-slate-50 px-4 py-2 text-sm text-slate-700 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-200">
                  {interimTranscript}
                </div>
              </div>
            )}

            {voiceState === 'PROCESSING' && (
              <div className="flex items-center gap-2 text-xs font-medium text-teal-700 dark:text-teal-400">
                <span className="inline-block h-2 w-2 animate-ping rounded-full bg-teal-600 dark:bg-teal-400" />
                VISOR-X is checking hospital records &amp; preparing response...
              </div>
            )}
          </div>

          {infoBanner && !errorBanner && (
            <div className="mx-5 mb-3 rounded-lg border border-teal-200 bg-teal-50/80 px-3.5 py-2 text-xs text-teal-900 dark:border-teal-800/60 dark:bg-teal-950/40 dark:text-teal-200">
              {infoBanner}
            </div>
          )}

          {(errorBanner || pendingReplay) && (
            <div className="mx-5 mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2 text-xs text-amber-900 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-200">
              <span>{errorBanner || 'Click to play the latest AI receptionist audio.'}</span>
              <div className="flex items-center gap-2">
                {micPermission === 'denied' && (
                  <button
                    type="button"
                    onClick={() => void startVoiceCapture()}
                    className="rounded-md border border-amber-400 bg-white px-2.5 py-1 text-[11px] font-semibold text-amber-900 hover:bg-amber-100 dark:border-amber-700 dark:bg-slate-900 dark:text-amber-200 whitespace-nowrap"
                  >
                    Retry Microphone
                  </button>
                )}
                {pendingReplay && (
                  <button
                    type="button"
                    onClick={() => {
                      unlockAudioPlayback();
                      const replay = pendingReplay;
                      setPendingReplay(null);
                      setErrorBanner(null);
                      voiceOutputEnabledRef.current = true;
                      setVoiceOutputEnabled(true);
                      void speakText(replay.text, replay.languageTag, undefined, true);
                    }}
                    className="inline-flex items-center gap-1 rounded-md bg-amber-900 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-amber-800 dark:bg-amber-600 dark:hover:bg-amber-500 whitespace-nowrap shrink-0"
                  >
                    <Volume2 className="h-3 w-3" />
                    Enable &amp; Play AI Voice
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Text Input / Voice Fallback */}
          <form
            onSubmit={handleTextSubmit}
            className="flex items-center gap-2 border-t border-slate-100 p-4 dark:border-slate-800/90"
          >
            <input
              ref={textInputRef}
              type="text"
              value={textInput}
              onChange={(e) => setTextInput(e.target.value)}
              placeholder={
                interactionMode === 'text'
                  ? 'Text chat active — type in English / Hindi / Hinglish...'
                  : 'Speak via microphone or type in English / Hindi / Hinglish...'
              }
              aria-label="Patient message input"
              className="flex-1 rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-teal-400"
            />
            <button
              type="submit"
              disabled={voiceState === 'PROCESSING' || !textInput.trim()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-teal-800 disabled:opacity-50 dark:bg-teal-600 dark:hover:bg-teal-500 whitespace-nowrap shrink-0"
            >
              <Send className="h-4 w-4" />
              Send
            </button>
          </form>
      </div>
    </div>
  );
}
