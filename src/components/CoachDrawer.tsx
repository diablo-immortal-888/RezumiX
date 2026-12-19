import { Check, Copy, Loader2, MessageSquareText, Mic, MicOff, PhoneOff, Send, Trash2, Volume2, X } from 'lucide-react';
import { FormEvent, useEffect, useRef, useState } from 'react';
import { getOptionalIdToken, optionalAuthFetch, publishQuotaUpdate } from '../lib/firebase';
import { ChatMessage, QuotaStatus, UserProfile } from '../types/career';
import { ToastVariant } from './ToastContainer';

interface LiveContext {
  targetRole?: string;
}

interface CoachDrawerProps {
  open: boolean;
  onClose: () => void;
  profile: UserProfile;
  activeTargetRole: string;
  initialMode?: 'chat' | 'voice';
  liveContext?: LiveContext | null;
  onNotify?: (message: string, variant?: ToastVariant) => void;
}

const PERSONAS = [
  'Career Transition Strategist',
  'Resume & Positioning Editor',
] as const;

const VOICES = ['Zephyr', 'Puck', 'Kore', 'Fenrir'] as const;

function float32ToPcm16Base64(float32: Float32Array): string {
  const buf = new ArrayBuffer(float32.length * 2);
  const view = new DataView(buf);
  for (let i = 0; i < float32.length; i++) {
    const clamped = Math.max(-1, Math.min(1, float32[i]));
    view.setInt16(i * 2, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true);
  }
  const bytes = new Uint8Array(buf);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function pcm16Base64ToFloat32(base64: string): Float32Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const view = new DataView(bytes.buffer);
  const floats = new Float32Array(bytes.byteLength / 2);
  for (let i = 0; i < floats.length; i++) {
    floats[i] = view.getInt16(i * 2, true) / 32768;
  }
  return floats;
}

export function CoachDrawer({
  open,
  onClose,
  profile,
  activeTargetRole,
  initialMode = 'chat',
  liveContext = null,
  onNotify,
}: CoachDrawerProps) {
  const [mode, setMode] = useState<'chat' | 'voice'>(initialMode);

  // Text chat state
  const [persona, setPersona] = useState<(typeof PERSONAS)[number]>('Career Transition Strategist');
  const [modelMode, setModelMode] = useState<'balanced' | 'fast'>('balanced');
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: 'welcome',
      role: 'assistant',
      text: 'Hello! I am your Rezumix career transition coach. Ask me about bridging your current experience into a new field, planning a 90-day roadmap, or tightening your resume positioning.',
    },
  ]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  // Live voice state
  const [voiceName, setVoiceName] = useState<(typeof VOICES)[number]>('Zephyr');
  const [voiceState, setVoiceState] = useState<'idle' | 'connecting' | 'reconnecting' | 'live'>('idle');
  const [muted, setMuted] = useState(false);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [voicePrompt, setVoicePrompt] = useState('');
  const [copiedTranscript, setCopiedTranscript] = useState(false);
  const [transcripts, setTranscripts] = useState<Array<{ id: string; speaker: 'You' | 'Coach'; text: string }>>([]);

  // Refs for audio callbacks to avoid stale closures
  const wsRef = useRef<WebSocket | null>(null);
  const keepaliveRef = useRef<number | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const manualStopRef = useRef<boolean>(false);
  const reconnectAttemptedRef = useRef<boolean>(false);
  const inputCtxRef = useRef<AudioContext | null>(null);
  const outputCtxRef = useRef<AudioContext | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const silentGainRef = useRef<GainNode | null>(null);
  const nextStartTimeRef = useRef<number>(0);
  const activeSourcesRef = useRef<AudioBufferSourceNode[]>([]);
  const mutedRef = useRef<boolean>(false);

  useEffect(() => {
    mutedRef.current = muted;
  }, [muted]);

  useEffect(() => {
    if (open) {
      setMode(initialMode);
    }
  }, [open, initialMode]);

  useEffect(() => {
    if (open) {
      chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages, open]);

  const teardownAudioAndSocket = () => {
    if (keepaliveRef.current !== null) {
      window.clearInterval(keepaliveRef.current);
      keepaliveRef.current = null;
    }

    try {
      processorRef.current?.disconnect();
    } catch {
      // ignore
    }
    processorRef.current = null;

    try {
      silentGainRef.current?.disconnect();
    } catch {
      // ignore
    }
    silentGainRef.current = null;

    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }

    activeSourcesRef.current.forEach((src) => {
      try {
        src.stop();
      } catch {
        // ignore
      }
    });
    activeSourcesRef.current = [];
    nextStartTimeRef.current = 0;

    if (inputCtxRef.current) {
      void inputCtxRef.current.close().catch(() => undefined);
      inputCtxRef.current = null;
    }
    if (outputCtxRef.current) {
      void outputCtxRef.current.close().catch(() => undefined);
      outputCtxRef.current = null;
    }
    if (wsRef.current) {
      const sock = wsRef.current;
      wsRef.current = null;
      try {
        sock.close(1000, 'Client closed session');
      } catch {
        // ignore
      }
    }
  };

  const stopVoiceSession = () => {
    manualStopRef.current = true;
    reconnectAttemptedRef.current = false;
    if (reconnectTimerRef.current !== null) {
      window.clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
    teardownAudioAndSocket();
    setVoiceState('idle');
    setMuted(false);
  };

  useEffect(() => {
    return () => {
      manualStopRef.current = true;
      if (reconnectTimerRef.current !== null) {
        window.clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }
      teardownAudioAndSocket();
    };
  }, []);

  const schedulePlayback = (base64Pcm: string) => {
    const ctx = outputCtxRef.current;
    if (!ctx) return;
    const samples = pcm16Base64ToFloat32(base64Pcm);
    if (samples.length === 0) return;
    const buffer = ctx.createBuffer(1, samples.length, 24000);
    buffer.getChannelData(0).set(samples);

    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(ctx.destination);

    const now = ctx.currentTime;
    const startAt = Math.max(now, nextStartTimeRef.current);
    source.start(startAt);
    nextStartTimeRef.current = startAt + buffer.duration;

    activeSourcesRef.current.push(source);
    source.onended = () => {
      activeSourcesRef.current = activeSourcesRef.current.filter((s) => s !== source);
    };
  };

  const clearPlaybackQueue = () => {
    activeSourcesRef.current.forEach((src) => {
      try {
        src.stop();
      } catch {
        // ignore
      }
    });
    activeSourcesRef.current = [];
    if (outputCtxRef.current) {
      nextStartTimeRef.current = outputCtxRef.current.currentTime;
    } else {
      nextStartTimeRef.current = 0;
    }
  };

  const startVoiceSession = async (isReconnect = false) => {
    if (!isReconnect && voiceState !== 'idle') return;
    manualStopRef.current = false;
    if (!isReconnect) {
      reconnectAttemptedRef.current = false;
      setTranscripts([]);
    }
    setVoiceError(null);
    setVoiceState(isReconnect ? 'reconnecting' : 'connecting');

    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error(
          'Live microphone streaming is unavailable in this browser context. Use Text Chat for uninterrupted coaching.'
        );
      }

      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      if (manualStopRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      streamRef.current = stream;

      const inputCtx = new AudioContext({ sampleRate: 16000 });
      const outputCtx = new AudioContext({ sampleRate: 24000 });
      await Promise.all([inputCtx.resume(), outputCtx.resume()]);
      inputCtxRef.current = inputCtx;
      outputCtxRef.current = outputCtx;
      nextStartTimeRef.current = outputCtx.currentTime;

      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const resolvedTarget =
        liveContext?.targetRole || activeTargetRole || profile.targetRole || '';
      const params = new URLSearchParams({
        voice: voiceName,
        targetRole: resolvedTarget,
      });

      const ws = new WebSocket(`${protocol}//${window.location.host}/api/live?${params.toString()}`);
      wsRef.current = ws;

      ws.onopen = async () => {
        const token = await getOptionalIdToken();
        if (wsRef.current === ws && ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: 'init', authToken: token || '' }));
        }
        if (keepaliveRef.current !== null) {
          window.clearInterval(keepaliveRef.current);
        }
        keepaliveRef.current = window.setInterval(() => {
          if (wsRef.current?.readyState === WebSocket.OPEN) {
            wsRef.current.send(JSON.stringify({ ping: true }));
          }
        }, 20000);
      };

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data) as {
            ready?: boolean;
            pong?: boolean;
            audio?: string;
            interrupted?: boolean;
            inputTranscript?: string;
            outputTranscript?: string;
            error?: string;
            quota?: QuotaStatus;
          };

          if (msg.quota) {
            publishQuotaUpdate(msg.quota);
          }

          if (msg.pong) return;

          if (msg.error) {
            setVoiceError(msg.error);
            stopVoiceSession();
            return;
          }
          if (msg.ready) {
            setVoiceState('live');
            if (isReconnect) {
              onNotify?.('Reconnected to Live Voice Coach.', 'success');
            }
          }
          if (msg.interrupted) {
            clearPlaybackQueue();
          }
          if (msg.audio) {
            schedulePlayback(msg.audio);
          }
          if (msg.inputTranscript) {
            setTranscripts((prev) => {
              const last = prev[prev.length - 1];
              if (last && last.speaker === 'You') {
                return [
                  ...prev.slice(0, -1),
                  { ...last, text: `${last.text}${last.text.endsWith(' ') || msg.inputTranscript!.startsWith(' ') ? '' : ' '}${msg.inputTranscript!}`.trim() },
                ];
              }
              return [
                ...prev,
                { id: `in-${Date.now()}-${prev.length}`, speaker: 'You', text: msg.inputTranscript!.trim() },
              ];
            });
          }
          if (msg.outputTranscript) {
            setTranscripts((prev) => {
              const last = prev[prev.length - 1];
              if (last && last.speaker === 'Coach') {
                return [
                  ...prev.slice(0, -1),
                  { ...last, text: `${last.text}${last.text.endsWith(' ') || msg.outputTranscript!.startsWith(' ') ? '' : ' '}${msg.outputTranscript!}`.trim() },
                ];
              }
              return [
                ...prev,
                { id: `out-${Date.now()}-${prev.length}`, speaker: 'Coach', text: msg.outputTranscript!.trim() },
              ];
            });
          }
        } catch {
          // ignore malformed messages
        }
      };

      ws.onerror = () => {
        if (manualStopRef.current) return;
        setVoiceError('Live Voice Coach encountered a network error. You can retry or switch to Text Chat.');
      };

      ws.onclose = (event) => {
        if (wsRef.current !== ws) return;
        const wasManual = manualStopRef.current || event.code === 1000 || event.code === 1005;
        teardownAudioAndSocket();

        if (!wasManual && !reconnectAttemptedRef.current) {
          reconnectAttemptedRef.current = true;
          setVoiceState('reconnecting');
          reconnectTimerRef.current = window.setTimeout(() => {
            if (!manualStopRef.current) {
              void startVoiceSession(true);
            }
          }, 1100);
          return;
        }

        if (!wasManual) {
          setVoiceError(
            `Voice connection closed (code ${event.code}). Switch to Text Coach below or try reconnecting.`
          );
        }
        setVoiceState('idle');
        setMuted(false);
      };

      const source = inputCtx.createMediaStreamSource(stream);
      const processor = inputCtx.createScriptProcessor(4096, 1, 1);
      const silentGain = inputCtx.createGain();
      silentGain.gain.value = 0;
      processorRef.current = processor;
      silentGainRef.current = silentGain;

      processor.onaudioprocess = (e) => {
        if (mutedRef.current) return;
        if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) return;
        const channel = e.inputBuffer.getChannelData(0);
        const base64 = float32ToPcm16Base64(channel);
        wsRef.current.send(JSON.stringify({ audio: base64 }));
      };

      source.connect(processor);
      processor.connect(silentGain);
      silentGain.connect(inputCtx.destination);
    } catch (err) {
      const name = err instanceof DOMException ? err.name : '';
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        setVoiceError(
          'Microphone permission was denied. Enable mic access in your browser settings or switch to Text Coach.'
        );
      } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
        setVoiceError(
          'No microphone device found. Switch to Text Coach for full interactive career coaching.'
        );
      } else if (name === 'NotReadableError') {
        setVoiceError(
          'Microphone is currently busy in another application. Close it or switch to Text Coach.'
        );
      } else {
        setVoiceError(
          err instanceof Error
            ? err.message
            : 'Microphone access is required for real-time voice coaching.'
        );
      }
      stopVoiceSession();
    }
  };

  const handleCopyTranscript = async () => {
    if (transcripts.length === 0) return;
    const text = transcripts.map((t) => `${t.speaker}: ${t.text}`).join('\n\n');
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }
    setCopiedTranscript(true);
    onNotify?.('Copied live voice transcript.', 'success');
    setTimeout(() => setCopiedTranscript(false), 2000);
  };

  const sendLiveTextPrompt = (text: string) => {
    const clean = text.trim();
    if (!clean || !wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) return;
    wsRef.current.send(JSON.stringify({ text: clean }));
    setTranscripts((prev) => [
      ...prev,
      { id: `txt-${Date.now()}-${prev.length}`, speaker: 'You', text: clean },
    ]);
    setVoicePrompt('');
  };

  const sendChatMessage = async (textToSend: string) => {
    const clean = textToSend.trim();
    if (!clean || sending) return;

    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      text: clean,
    };

    const nextMessages = [...messages, userMsg];
    setMessages(nextMessages);
    setInput('');
    setSending(true);
    setChatError(null);

    try {
      const historyPayload = nextMessages
        .filter((m) => m.id !== 'welcome')
        .slice(0, -1)
        .map((m) => ({
          role: m.role === 'user' ? 'user' : 'model',
          text: m.text,
        }));

      const res = await optionalAuthFetch('/api/coach/chat', {
        method: 'POST',
        body: JSON.stringify({
          message: clean,
          history: historyPayload,
          persona,
          modelMode,
          userContext: {
            currentRole: profile.currentRole,
            targetRole: activeTargetRole || profile.targetRole,
            existingSkills: profile.existingSkills,
          },
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to get response from Career Coach.');
      }
      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: 'assistant',
          text: data.reply || '',
          modelUsed: data.modelUsed,
        },
      ]);
    } catch (err) {
      setChatError(err instanceof Error ? err.message : 'Unable to send message.');
    } finally {
      setSending(false);
    }
  };

  const handleChatSubmit = (e: FormEvent) => {
    e.preventDefault();
    void sendChatMessage(input);
  };

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="AI Career Coach and Voice Studio"
      className="fixed inset-0 z-50 bg-black/60 flex justify-end"
    >
      <div className="w-full max-w-xl bg-surface border-l border-line h-full flex flex-col">
        {/* Header */}
        <div className="px-4 sm:px-6 py-4 border-b border-line flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-bold text-ink">
              REZUMIX AI Coach
            </h2>
            <p className="text-xs text-ink-muted">
              {activeTargetRole || profile.targetRole
                ? `Coaching context: ${activeTargetRole || profile.targetRole}`
                : 'Multi-turn strategy chat and real-time voice coaching'}
            </p>
          </div>

          <div className="flex items-center gap-2">
            <div className="flex items-center gap-1 p-1 bg-subtle border border-line rounded-lg">
              <button
                type="button"
                onClick={() => {
                  if (voiceState !== 'idle') stopVoiceSession();
                  setMode('chat');
                }}
                className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  mode === 'chat'
                    ? 'bg-surface text-ink shadow-sm font-semibold'
                    : 'text-ink-muted hover:text-ink'
                }`}
              >
                Text Chat
              </button>
              <button
                type="button"
                onClick={() => setMode('voice')}
                className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  mode === 'voice'
                    ? 'bg-surface text-ink shadow-sm font-semibold'
                    : 'text-ink-muted hover:text-ink'
                }`}
              >
                Live Voice
              </button>
            </div>

            <button
              type="button"
              onClick={() => {
                if (voiceState !== 'idle') stopVoiceSession();
                onClose();
              }}
              aria-label="Close AI Career Coach"
              className="p-1.5 text-ink-muted hover:text-ink rounded-lg cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {mode === 'chat' ? (
          <>
            {/* Persona & Speed Bar */}
            <div className="px-6 py-3 border-b border-line bg-canvas flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <label htmlFor="coachPersona" className="text-xs font-medium text-ink-muted">
                  Role:
                </label>
                <select
                  id="coachPersona"
                  value={persona}
                  onChange={(e) => setPersona(e.target.value as (typeof PERSONAS)[number])}
                  className="px-2.5 py-1 text-xs font-medium text-ink bg-surface border border-line-strong rounded-md focus:outline-none focus:ring-2 focus:ring-accent"
                >
                  {PERSONAS.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-center gap-2">
                <div className="flex items-center gap-1 p-0.5 bg-surface border border-line rounded-md">
                  <button
                    type="button"
                    onClick={() => setModelMode('balanced')}
                    className={`px-2 py-1 text-xs rounded transition-colors cursor-pointer ${
                      modelMode === 'balanced'
                        ? 'bg-accent text-accent-ink font-semibold'
                        : 'text-ink-muted hover:text-ink'
                    }`}
                  >
                    Balanced
                  </button>
                  <button
                    type="button"
                    onClick={() => setModelMode('fast')}
                    className={`px-2 py-1 text-xs rounded transition-colors cursor-pointer ${
                      modelMode === 'fast'
                        ? 'bg-accent text-accent-ink font-semibold'
                        : 'text-ink-muted hover:text-ink'
                    }`}
                  >
                    Fast
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => setMessages(messages.slice(0, 1))}
                  title="Reset chat history"
                  className="p-1.5 text-ink-muted hover:text-ink rounded cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {/* Scrollable Chat Thread */}
            <div className="flex-1 overflow-y-auto px-6 py-5 space-y-4">
              {messages.map((msg) => (
                <div
                  key={msg.id}
                  className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
                >
                  <span className="text-[11px] font-medium text-ink-muted mb-1">
                    {msg.role === 'user' ? 'You' : persona}
                    {msg.modelUsed ? ` · ${msg.modelUsed}` : ''}
                  </span>
                  <div
                    className={`max-w-[85%] rounded-xl px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap ${
                      msg.role === 'user'
                        ? 'bg-accent text-accent-ink'
                        : 'bg-subtle text-ink border border-line'
                    }`}
                  >
                    {msg.text}
                  </div>
                </div>
              ))}

              {sending && (
                <div className="flex items-center gap-2 text-xs text-ink-muted">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Thinking...</span>
                </div>
              )}

              {chatError && (
                <div className="bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-900 rounded-lg px-3.5 py-2.5 text-xs text-red-800 dark:text-red-200">
                  {chatError}
                </div>
              )}

              <div ref={chatEndRef} />
            </div>

            {/* Starter Prompts & Input */}
            <div className="border-t border-line p-4 space-y-3 bg-surface">
              {messages.length <= 1 && (
                <div className="flex flex-wrap gap-1.5">
                  {[
                    'How should I reframe my past experience for a new field?',
                    'Give me a 30-day portfolio project idea',
                    'Which transferable skills stand out most for my target role?',
                  ].map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      onClick={() => void sendChatMessage(prompt)}
                      className="px-2.5 py-1 text-xs text-ink-secondary bg-subtle hover:bg-subtle-hover border border-line rounded-md transition-colors cursor-pointer"
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
              )}

              <form onSubmit={handleChatSubmit} className="flex items-center gap-2">
                <input
                  type="text"
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  placeholder="Ask your career coach anything..."
                  className="flex-1 px-3.5 py-2.5 text-sm text-ink bg-canvas border border-line-strong rounded-lg placeholder:text-ink-muted focus:outline-none focus:ring-2 focus:ring-accent"
                />
                <button
                  type="submit"
                  disabled={sending || !input.trim()}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-semibold text-accent-ink bg-accent hover:bg-accent-hover disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>Send</span>
                </button>
              </form>
            </div>
          </>
        ) : (
          /* Live Voice Coach Tab (gemini-4-live) */
          <div className="flex-1 flex flex-col justify-between p-6 space-y-5 overflow-y-auto">
            <div className="space-y-4">
              <div className="bg-canvas border border-line rounded-xl p-5 space-y-4">
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <h3 className="font-display text-base font-bold text-ink">
                      Real-Time Voice Coaching
                    </h3>
                    <p className="text-xs text-ink-muted mt-0.5">
                      Talk through your career transition strategy, roadmap, or positioning out loud.
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    <label htmlFor="liveVoiceSelect" className="text-xs text-ink-muted">
                      Voice:
                    </label>
                    <select
                      id="liveVoiceSelect"
                      value={voiceName}
                      disabled={voiceState !== 'idle'}
                      onChange={(e) => setVoiceName(e.target.value as (typeof VOICES)[number])}
                      className="px-2.5 py-1 text-xs font-medium text-ink bg-surface border border-line-strong rounded-md disabled:opacity-60 focus:outline-none focus:ring-2 focus:ring-accent"
                    >
                      {VOICES.map((v) => (
                        <option key={v} value={v}>
                          {v}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {voiceError && (
                  <div
                    role="alert"
                    className="bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-900 rounded-lg px-3.5 py-3 text-xs text-red-800 dark:text-red-200 space-y-2.5"
                  >
                    <p>{voiceError}</p>
                    <button
                      type="button"
                      onClick={() => {
                        stopVoiceSession();
                        setMode('chat');
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-accent-ink bg-accent hover:bg-accent-hover rounded-md cursor-pointer"
                    >
                      <MessageSquareText className="w-3.5 h-3.5" />
                      <span>Switch to Text Coach</span>
                    </button>
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-3">
                  {voiceState === 'idle' ? (
                    <button
                      type="button"
                      onClick={() => void startVoiceSession(false)}
                      className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-accent-ink bg-accent hover:bg-accent-hover rounded-lg transition-colors cursor-pointer"
                    >
                      <Mic className="w-4 h-4" />
                      <span>Start Live Voice Session</span>
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => setMuted((m) => !m)}
                        disabled={voiceState !== 'live'}
                        className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-ink-secondary bg-surface border border-line-strong hover:bg-subtle disabled:opacity-50 rounded-lg cursor-pointer"
                      >
                        {muted ? (
                          <MicOff className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                        ) : (
                          <Mic className="w-4 h-4 text-emerald-600 dark:text-teal-300" />
                        )}
                        <span>{muted ? 'Unmute Mic' : 'Mute Mic'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={stopVoiceSession}
                        className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-red-600 hover:bg-red-700 rounded-lg cursor-pointer"
                      >
                        <PhoneOff className="w-4 h-4" />
                        <span>End Call</span>
                      </button>
                    </>
                  )}

                  <span className="text-xs font-medium text-ink-muted">
                    {voiceState === 'reconnecting'
                      ? 'Reconnecting voice bridge...'
                      : voiceState === 'connecting'
                      ? 'Connecting microphone...'
                      : voiceState === 'live'
                      ? 'Live · Echo cancellation active'
                      : 'Ready to connect'}
                  </span>
                </div>
              </div>

              {/* Live Transcripts */}
              <div className="bg-surface border border-line rounded-xl p-5 min-h-[240px] space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-semibold text-ink-muted border-b border-line pb-2.5">
                  <div className="flex items-center gap-2">
                    <Volume2 className="w-3.5 h-3.5" />
                    <span>Live Conversation Transcript</span>
                  </div>
                  <div className="flex items-center gap-3">
                    {voiceState === 'live' && transcripts.length === 0 && (
                      <button
                        type="button"
                        onClick={() =>
                          sendLiveTextPrompt(
                            'Hi Coach, please help me plan my next career transition step.'
                          )
                        }
                        className="text-xs font-semibold text-accent-text hover:underline cursor-pointer"
                      >
                        Ask Coach to Begin
                      </button>
                    )}
                    {transcripts.length > 0 && (
                      <>
                        <button
                          type="button"
                          onClick={() => void handleCopyTranscript()}
                          className="inline-flex items-center gap-1 text-xs font-medium text-ink-secondary hover:text-ink cursor-pointer"
                        >
                          {copiedTranscript ? (
                            <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-teal-300" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                          <span>{copiedTranscript ? 'Copied' : 'Copy'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setTranscripts([])}
                          className="text-xs font-medium text-ink-muted hover:text-ink cursor-pointer"
                        >
                          Clear
                        </button>
                      </>
                    )}
                  </div>
                </div>

                {transcripts.length === 0 ? (
                  <p className="text-sm text-ink-muted py-8 text-center">
                    {voiceState === 'live'
                      ? 'Connected — speak naturally or click "Ask Coach to Begin".'
                      : 'Start a live voice session to speak with your coach over WebSockets in real time.'}
                  </p>
                ) : (
                  <div className="space-y-3 max-h-[300px] overflow-y-auto">
                    {transcripts.map((t) => (
                      <div key={t.id} className="text-sm">
                        <span
                          className={`font-semibold mr-2 ${
                            t.speaker === 'You'
                              ? 'text-accent-text'
                              : 'text-emerald-700 dark:text-teal-300'
                          }`}
                        >
                          {t.speaker}:
                        </span>
                        <span className="text-ink-secondary">{t.text}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {voiceState === 'live' && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    sendLiveTextPrompt(voicePrompt);
                  }}
                  className="flex items-center gap-2"
                >
                  <input
                    type="text"
                    value={voicePrompt}
                    onChange={(e) => setVoicePrompt(e.target.value)}
                    placeholder="Or send a quick text cue during your voice call..."
                    className="flex-1 px-3 py-2 text-xs text-ink bg-surface border border-line-strong rounded-lg placeholder:text-ink-muted focus:outline-none focus:ring-2 focus:ring-accent"
                  />
                  <button
                    type="submit"
                    disabled={!voicePrompt.trim()}
                    className="inline-flex items-center gap-1 px-3 py-2 text-xs font-semibold text-accent-ink bg-accent hover:bg-accent-hover disabled:opacity-50 rounded-lg cursor-pointer"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>Cue</span>
                  </button>
                </form>
              )}
            </div>

            <p className="text-xs text-ink-muted">
              Audio streams at 16 kHz input and 24 kHz playback over a WebSocket connection.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
