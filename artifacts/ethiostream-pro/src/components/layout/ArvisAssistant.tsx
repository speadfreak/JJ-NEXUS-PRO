import { useState, useEffect, useRef, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { useLocation } from 'wouter';
import { createPortal } from 'react-dom';
import { Mic, MicOff, Send, X, Volume2, VolumeX, Sparkles, Radio, Maximize2, Minimize2, Minus, Activity } from 'lucide-react';
import { runArvisCommand, arvisBrief } from '@/utils/arvisBrain';

interface Msg { role: 'user' | 'assistant'; content: string; at: number }
type ArvisState = 'idle' | 'listening' | 'thinking' | 'speaking';
type PanelSize = 'mini' | 'standard' | 'full';

const CHIPS = ["What's the plan today?", 'Morning brief', 'Open Alchemist', 'Open currency heatmap', 'Play music', 'List my tasks', 'How is gold looking?'];

// ── Architecture: decimal-safe sentence chunker + speech cleanup ────────────
function speechCleanup(text: string): string {
  return text
    .replace(/[*#`_>]/g, '')
    .replace(/\bXAUUSD\b/g, 'gold').replace(/\bEURUSD\b/g, 'euro dollar')
    .replace(/\bGBPUSD\b/g, 'pound dollar').replace(/\bUSDJPY\b/g, 'dollar yen')
    .replace(/\bMSNR\b/g, 'M S N R').replace(/\bATR\b/g, 'A T R')
    .replace(/\+(\d)/g, 'plus $1').replace(/-(\d)/g, 'minus $1')
    .replace(/\s+/g, ' ').trim().slice(0, 1800);
}
function chunkSentences(text: string): string[] {
  const clean = speechCleanup(text);
  // Split on sentence endings, never decimals like 1.0845
  const parts = clean.split(/(?<=[.!?])\s+(?=[A-Z0-9"'])/).map(p => p.trim()).filter(Boolean);
  const chunks: string[] = [];
  for (const part of parts.length ? parts : [clean]) {
    if (part.length <= 190) { chunks.push(part); continue; }
    // Long first chunk may end at a comma to start speaking sooner
    let rest = part;
    while (rest.length > 190) {
      const comma = rest.lastIndexOf(', ', 170);
      const space = rest.lastIndexOf(' ', 190);
      const cut = comma > 60 ? comma + 1 : space > 60 ? space : 190;
      chunks.push(rest.slice(0, cut).trim());
      rest = rest.slice(cut).trim();
    }
    if (rest) chunks.push(rest);
  }
  return chunks;
}

export function ArvisAssistant() {
  const [, navigate] = useLocation();
  // Architecture UI: command centre overlay in the middle on load
  const [open, setOpen] = useState(true);
  const [size, setSize] = useState<PanelSize>('standard');
  const [panelPos, setPanelPos] = useState<{ x: number; y: number } | null>(null);
  const [state, setState] = useState<ArvisState>('idle');
  const [wakeOn, setWakeOn] = useState(() => localStorage.getItem('arvis_wake') !== 'false'); // always awake by default
  const [muted, setMuted] = useState(() => localStorage.getItem('arvis_muted') === 'true');
  const [input, setInput] = useState('');
  const [interim, setInterim] = useState('');
  const [latency, setLatency] = useState<string>('');
  const [voice, setVoice] = useState(() => localStorage.getItem('arvis_voice') || 'sonia');
  const voiceRef = useRef(voice);
  voiceRef.current = voice;
  const [messages, setMessages] = useState<Msg[]>(() => {
    try { return JSON.parse(localStorage.getItem('arvis_history') || '[]'); } catch { return []; }
  });
  const recognitionRef = useRef<any>(null);
  const wakeRef = useRef<any>(null);
  const welcomedRef = useRef(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const messagesRef = useRef(messages);
  messagesRef.current = messages;
  const turnRef = useRef(0); // turn_id: anything from an old turn is dropped
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const queueRef = useRef<Array<{ seq: number; text: string }>>([]);
  const startListeningRef = useRef<(() => void) | null>(null);
  const openRef = useRef(open);
  openRef.current = open;

  const push = useCallback((role: Msg['role'], content: string) => {
    setMessages(prev => {
      const next = [...prev, { role, content, at: Date.now() }].slice(-60);
      localStorage.setItem('arvis_history', JSON.stringify(next));
      return next;
    });
  }, []);

  // ── Interrupt: flush player first, bump turn, never speak old turn again ──
  const stopSpeaking = useCallback(() => {
    turnRef.current += 1;
    queueRef.current = [];
    if (audioRef.current) { audioRef.current.pause(); audioRef.current.src = ''; }
    window.speechSynthesis?.cancel();
    window.dispatchEvent(new CustomEvent('jj-music', { detail: { action: 'unduck' } }));
    setState(s => (s === 'speaking' ? 'idle' : s));
  }, []);

  const speak = useCallback((text: string) => {
    if (muted) return;
    const turn = ++turnRef.current;
    const chunks = chunkSentences(text);
    queueRef.current = chunks.map((chunk, seq) => ({ seq, text: chunk }));
    setState('speaking');
    window.dispatchEvent(new CustomEvent('jj-music', { detail: { action: 'duck' } }));
    const startedAt = performance.now();
    let firstAudioAt = 0;
    const playNext = () => {
      if (turn !== turnRef.current) return; // interrupted turn never speaks again
      const next = queueRef.current.shift();
      if (!next) {
        window.dispatchEvent(new CustomEvent('jj-music', { detail: { action: 'unduck' } }));
        setState('idle');
        // Always awake: reopen ears after answering so Joseph just talks
        if (localStorage.getItem('arvis_wake') !== 'false') {
          window.setTimeout(() => { if (turn === turnRef.current) startListeningRef.current?.(); }, 350);
        }
        if (firstAudioAt) setLatency(`first audio ${Math.round(firstAudioAt - startedAt)}ms`);
        return;
      }
      // Prefetch N+1 and N+2 while N plays; play strictly by seq
      for (const upcoming of queueRef.current.slice(0, 2)) {
        const pre = new Audio(`/api/proxy/tts?voice=${voiceRef.current}&text=${encodeURIComponent(upcoming.text)}`);
        pre.preload = 'auto';
      }
      const audio = new Audio(`/api/proxy/tts?voice=${voiceRef.current}&text=${encodeURIComponent(next.text)}`);
      audioRef.current = audio;
      audio.onplaying = () => { if (!firstAudioAt) firstAudioAt = performance.now(); };
      audio.onended = playNext;
      audio.onerror = () => {
        if (turn !== turnRef.current) return;
        if ('speechSynthesis' in window) {
          const utter = new SpeechSynthesisUtterance(next.text);
          utter.onend = playNext;
          window.speechSynthesis.speak(utter);
        } else playNext();
      };
      audio.play().catch(() => { if (turn === turnRef.current) playNext(); });
    };
    playNext();
  }, [muted]);

  const handleCommand = useCallback(async (raw: string) => {
    const text = raw.trim();
    if (!text) return;
    stopSpeaking();
    const turn = turnRef.current;
    if (/open (arvis|command|yourself)|show yourself|come out/.test(text.toLowerCase())) setOpen(true);
    push('user', text);
    setState('thinking');
    const t0 = performance.now();
    try {
      const result = await runArvisCommand(text, messagesRef.current.map(m => ({ role: m.role, content: m.content })), navigate);
      if (turn !== turnRef.current) return;
      setLatency(`answer ${Math.round(performance.now() - t0)}ms`);
      push('assistant', result.text);
      speak(result.text);
    } catch {
      if (turn !== turnRef.current) return;
      const fallback = 'I stumbled on that one, Joseph. I have reset myself. Say it once more and I will get it right.';
      push('assistant', fallback);
      speak(fallback);
    }
  }, [navigate, push, speak, stopSpeaking]);

  // Welcome: centre command centre speaks on load
  useEffect(() => {
    const welcome = async () => {
      if (welcomedRef.current) return;
      welcomedRef.current = true;
      try {
        const brief = await arvisBrief('brief');
        const text = `Welcome back to JJ Nexus Pro, Joseph. Arvis command centre online. ${brief}`;
        push('assistant', text);
        speak(text);
      } catch { setState('idle'); }
    };
    const t = setTimeout(welcome, 1200);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => { scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' }); }, [messages, open, state]);
  useEffect(() => { localStorage.setItem('arvis_muted', String(muted)); if (muted) stopSpeaking(); }, [muted, stopSpeaking]);

  // ── Unified always-awake ear: ONE continuous recognizer ──────────────────
  // Two recognizers (wake + push-to-talk) fight in Chrome and both die.
  // This single engine handles wake phrases, commands, interrupts, and
  // auto-restarts itself with a watchdog so she never goes deaf.
  const expectCommandUntilRef = useRef(0);
  const earRunningRef = useRef(false);
  const startListening = useCallback(() => {
    expectCommandUntilRef.current = Date.now() + 10000;
    setState('listening');
  }, []);

  useEffect(() => { startListeningRef.current = startListening; }, [startListening]);
  useEffect(() => {
    const stop = () => stopSpeaking();
    window.addEventListener('arvis-stop', stop);
    return () => window.removeEventListener('arvis-stop', stop);
  }, [stopSpeaking]);

  useEffect(() => {
    localStorage.setItem('arvis_wake', String(wakeOn));
    if (!wakeOn) return;
    const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SR) return;
    let stopped = false;
    const rec = new SR();
    rec.lang = 'en-US';
    rec.interimResults = true;
    rec.continuous = true;
    rec.maxAlternatives = 3;
    rec.onstart = () => { earRunningRef.current = true; };
    rec.onresult = (event: any) => {
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const result = event.results[i];
        const heard = String(result[0]?.transcript || '').trim();
        if (!result.isFinal) {
          if (Date.now() < expectCommandUntilRef.current) setInterim(heard);
          // Speak-to-interrupt on INTERIM results: don't wait for final
          if (/\b(arvis|jarvis)\b|stop talking|be quiet/i.test(heard) && audioRef.current && !audioRef.current.paused) {
            stopSpeaking();
            expectCommandUntilRef.current = Date.now() + 10000;
            setState('listening');
            setOpen(true);
          }
          continue;
        }
        setInterim('');
        if (!heard) continue;
        if (/stop talking|be quiet/i.test(heard)) { stopSpeaking(); continue; }
        const wake = heard.match(/\b(?:hey|yo|wsg|what'?s up|what up|hello|hi|okay|ok)?[, ]*(?:arvis|jarvis|avis|arviz|harvis)\b[, ]*(.*)$/i);
        if (wake) {
          const command = (wake[1] || '').trim();
          if (command.length > 2) { expectCommandUntilRef.current = 0; handleCommand(command); }
          else {
            setOpen(true);
            expectCommandUntilRef.current = Date.now() + 10000;
            const greetings = [
              'Yo Joseph, Arvis awake. What are we doing?',
              'Hey Joseph, I am here. Talk to me.',
              'What up Joseph, command centre listening.',
              'Hello Joseph, fully awake. Give me the command.',
            ];
            push('assistant', greetings[Math.floor(Math.random() * greetings.length)]);
            speak(greetings[Math.floor(Math.random() * greetings.length)]);
            setState('listening');
          }
          continue;
        }
        if (Date.now() < expectCommandUntilRef.current) {
          expectCommandUntilRef.current = 0;
          handleCommand(heard);
        }
      }
    };
    rec.onend = () => {
      earRunningRef.current = false;
      if (!stopped) window.setTimeout(() => { if (!stopped) { try { rec.start(); } catch {} } }, 120);
    };
    rec.onerror = (event: any) => {
      earRunningRef.current = false;
      if (event?.error === 'no-speech' || event?.error === 'aborted' || event?.error === 'network') {
        window.setTimeout(() => { if (!stopped) { try { rec.start(); } catch {} } }, 150);
      }
      if (event?.error === 'not-allowed' || event?.error === 'service-not-allowed') {
        const retry = () => { try { rec.start(); } catch {} window.removeEventListener('pointerdown', retry); };
        window.addEventListener('pointerdown', retry);
      }
    };
    recognitionRef.current = rec;
    try { rec.start(); } catch {}
    // Watchdog: if the ear silently died, revive it
    const watchdog = window.setInterval(() => {
      if (!stopped && !earRunningRef.current) { try { rec.start(); } catch {} }
    }, 2000);
    return () => { stopped = true; window.clearInterval(watchdog); try { rec.stop(); } catch {} };
  }, [wakeOn, handleCommand, speak, push, stopSpeaking]);

  const dims = size === 'full'
    ? { width: 'min(1100px, calc(100vw - 24px))', height: 'min(820px, calc(100vh - 24px))' }
    : size === 'mini'
      ? { width: 'min(360px, calc(100vw - 24px))', height: 'min(440px, 70vh)' }
      : { width: 'min(720px, calc(100vw - 24px))', height: 'min(640px, calc(100vh - 32px))' };
  const stateLabel = state === 'listening' ? 'Listening…' : state === 'thinking' ? 'Thinking…' : state === 'speaking' ? 'Speaking — tap mic to interrupt' : wakeOn ? 'Wake word on — say “Hey Arvis”' : 'Command centre online';
  const stateColor = state === 'listening' ? '#22c55e' : state === 'thinking' ? '#f59e0b' : state === 'speaking' ? '#D4AF37' : '#666';

  // Portal to body: escapes sidebar transform/overflow stacking traps so
  // Arvis truly overlays every page, centre screen, above all content.
  return createPortal(
    <>
      {/* Shrunk orb */}
      {!open && (
        <button onClick={() => setOpen(true)} aria-label="Open Arvis command centre" title="Arvis — tap to open"
          className="fixed bottom-5 right-5 w-14 h-14 rounded-full flex items-center justify-center shadow-2xl"
          style={{ zIndex: 2147483000, background: 'radial-gradient(circle at 35% 30%, #f6d365, #D4AF37 45%, #7a5c00)', border: '2px solid rgba(255,215,0,0.8)', boxShadow: state === 'listening' ? '0 0 36px rgba(34,197,94,0.95)' : state === 'speaking' ? '0 0 36px rgba(212,175,55,0.95)' : '0 0 28px rgba(212,175,55,0.65)' }}>
          {state === 'listening' ? <Radio className="w-6 h-6 text-black animate-pulse" /> : <Sparkles className={`w-6 h-6 text-black ${state === 'speaking' ? 'animate-pulse' : ''}`} />}
          <span className="absolute -bottom-1 -right-1 text-[8px] font-black bg-black text-[var(--gold)] px-1.5 py-0.5 rounded-full border border-[rgba(212,175,55,0.5)]">ARVIS</span>
        </button>
      )}

      <AnimatePresence>
        {open && (
          <div className="fixed inset-0 flex items-center justify-center pointer-events-none" style={{ zIndex: 2147482999 }}>
          <motion.div
            initial={{ opacity: 0, scale: 0.55, y: 120, filter: 'blur(14px)' }} animate={{ opacity: 1, scale: 1, y: 0, filter: 'blur(0px)' }} exit={{ opacity: 0, scale: 0.6, y: 100, filter: 'blur(10px)' }}
            transition={{ type: 'spring', damping: 20, stiffness: 210, mass: 0.9 }}
            className="rounded-3xl overflow-hidden flex flex-col pointer-events-auto"
            style={{
              ...dims,
              ...(panelPos ? { position: 'fixed' as const, left: panelPos.x, top: panelPos.y } : {}),
              background: 'linear-gradient(165deg, rgba(24,18,4,0.72), rgba(4,6,14,0.78))', backdropFilter: 'blur(22px) saturate(1.4)', WebkitBackdropFilter: 'blur(22px) saturate(1.4)',
              border: '1px solid rgba(212,175,55,0.55)',
              boxShadow: '0 32px 90px rgba(0,0,0,0.8), 0 0 48px rgba(212,175,55,0.22)',
            }}
            role="dialog" aria-label="Arvis command centre"
          >
            {/* Header: drag to move anywhere */}
            <div
              className="flex items-center gap-3 px-4 py-3 border-b border-[rgba(212,175,55,0.25)] shrink-0 cursor-grab active:cursor-grabbing select-none touch-none"
              onPointerDown={e => {
                if ((e.target as HTMLElement).closest('button')) return;
                const panel = (e.currentTarget as HTMLElement).parentElement!.getBoundingClientRect();
                const offsetX = e.clientX - panel.left; const offsetY = e.clientY - panel.top;
                const move = (ev: PointerEvent) => setPanelPos({
                  x: Math.min(Math.max(ev.clientX - offsetX, 4), window.innerWidth - 120),
                  y: Math.min(Math.max(ev.clientY - offsetY, 4), window.innerHeight - 80),
                });
                const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
                window.addEventListener('pointermove', move);
                window.addEventListener('pointerup', up);
              }}
            >
              <motion.div
                animate={{ scale: state === 'speaking' ? [1, 1.14, 1] : state === 'listening' ? [1, 1.1, 1] : 1 }}
                transition={{ duration: 0.8, repeat: state === 'idle' ? 0 : Infinity }}
                className="w-11 h-11 rounded-full flex items-center justify-center shrink-0"
                style={{ background: 'radial-gradient(circle at 35% 30%, #f6d365, #D4AF37 55%, #7a5c00)', boxShadow: `0 0 24px ${stateColor}88` }}
              >
                {state === 'listening' ? <Radio className="w-5 h-5 text-black" /> : <Sparkles className="w-5 h-5 text-black" />}
              </motion.div>
              <div className="flex-1 min-w-0">
                <p className="font-black text-white tracking-[0.25em] text-sm">ARVIS <span className="text-[var(--gold)]">COMMAND CENTRE</span></p>
                <p className="text-[11px] flex items-center gap-1.5" style={{ color: stateColor }}>
                  <span className="w-1.5 h-1.5 rounded-full animate-pulse" style={{ background: stateColor }} />
                  {stateLabel}{latency ? ` · ${latency}` : ''}
                </p>
              </div>
              <select value={voice} aria-label="Arvis voice accent"
                onChange={e => { setVoice(e.target.value); localStorage.setItem('arvis_voice', e.target.value); }}
                className="bg-black/70 border border-[rgba(212,175,55,0.35)] text-[var(--gold)] text-[10px] font-bold rounded-lg px-1.5 py-1 focus:outline-none">
                <option value="sonia">🇬🇧 Sonia</option>
                <option value="aria">🇺🇸 Aria</option>
                <option value="aussie">🇦🇺 Aussie</option>
                <option value="priya">🇮🇳 Priya</option>
              </select>
              <button onClick={() => setWakeOn(v => !v)} aria-label="Toggle wake word"
                className={`px-2 py-1 rounded-lg text-[9px] font-black border ${wakeOn ? 'text-emerald-300 border-emerald-500/50 bg-emerald-500/10' : 'text-gray-500 border-white/10'}`}>
                {wakeOn ? 'WAKE ON' : 'WAKE OFF'}
              </button>
              <button onClick={() => setMuted(v => !v)} aria-label={muted ? 'Unmute Arvis' : 'Mute Arvis'} className="p-1.5 text-gray-400 hover:text-white">
                {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
              </button>
              <button onClick={() => setSize(size === 'mini' ? 'standard' : 'mini')} aria-label="Shrink or restore Arvis" title="Shrink / restore" className="p-1.5 text-gray-400 hover:text-white">
                <Minus className="w-4 h-4" />
              </button>
              <button onClick={() => setSize(size === 'full' ? 'standard' : 'full')} aria-label="Expand Arvis" title="Expand / restore" className="p-1.5 text-gray-400 hover:text-white">
                {size === 'full' ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
              </button>
              <button onClick={() => { stopSpeaking(); setOpen(false); }} aria-label="Close Arvis to orb" title="Shrink to orb" className="p-1.5 text-gray-400 hover:text-white"><X className="w-4 h-4" /></button>
            </div>

            {/* Cinematic waveform */}
            <div className="flex items-end justify-center gap-[3px] h-10 px-6 pt-2 shrink-0" aria-hidden>
              {Array.from({ length: 42 }).map((_, i) => (
                <motion.span key={i} className="w-[3px] rounded-full"
                  style={{ background: state === 'listening' ? '#22c55e' : 'linear-gradient(180deg,#f6d365,#D4AF37)' }}
                  animate={{ height: state === 'idle' ? 4 : [4, 8 + Math.abs(Math.sin(i * 1.7)) * 26, 5] }}
                  transition={{ duration: 0.7, repeat: state === 'idle' ? 0 : Infinity, delay: i * 0.03 }} />
              ))}
            </div>

            {/* Conversation */}
            <div ref={scrollRef} className="flex-1 overflow-y-auto p-4 space-y-2.5 custom-scrollbar">
              {messages.length === 0 && (
                <p className="text-sm text-gray-500 leading-relaxed">Hey Joseph, Arvis command centre online. Tap the mic and talk, or type a command.</p>
              )}
              {messages.map((m, i) => (
                <div key={i} className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed ${m.role === 'user' ? 'ml-auto bg-[rgba(212,175,55,0.18)] text-white border border-[rgba(212,175,55,0.35)]' : 'bg-white/[0.05] text-gray-100 border border-white/[0.07]'}`}>
                  {m.role === 'assistant' && <span className="block text-[9px] font-black tracking-widest text-[var(--gold)] mb-1">ARVIS</span>}
                  {m.content}
                </div>
              ))}
              {state === 'thinking' && <div className="text-xs text-amber-300 animate-pulse flex items-center gap-1.5"><Activity className="w-3.5 h-3.5" /> Arvis is thinking…</div>}
              {interim && <div className="text-sm text-emerald-300 italic">“{interim}”</div>}
            </div>

            <div className="px-4 pb-2 flex gap-1.5 flex-wrap shrink-0">
              {CHIPS.map(chip => (
                <button key={chip} onClick={() => handleCommand(chip)}
                  className="text-[11px] px-2.5 py-1.5 rounded-full border border-[rgba(212,175,55,0.3)] text-[var(--gold)] hover:bg-[rgba(212,175,55,0.12)]">
                  {chip}
                </button>
              ))}
            </div>

            <form onSubmit={e => { e.preventDefault(); handleCommand(input); setInput(''); }}
              className="flex items-center gap-2 p-4 border-t border-[rgba(212,175,55,0.25)] shrink-0">
              <button type="button"
                onClick={state === 'listening' ? () => recognitionRef.current?.stop() : startListening}
                aria-label={state === 'listening' ? 'Stop listening' : 'Talk to Arvis'}
                className={`w-12 h-12 rounded-full flex items-center justify-center shrink-0 transition-all ${state === 'listening' ? 'bg-emerald-500 text-black shadow-[0_0_22px_rgba(34,197,94,0.8)]' : 'bg-[var(--gold)] text-black hover:bg-yellow-300 shadow-[0_0_18px_rgba(212,175,55,0.5)]'}`}>
                {state === 'listening' ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
              </button>
              <input value={input} onChange={e => setInput(e.target.value)}
                placeholder="Talk or type… “Hey Arvis, what's the plan?”"
                aria-label="Message Arvis"
                className="flex-1 min-w-0 bg-black/60 border border-gray-800 rounded-xl px-3.5 py-3 text-sm text-white placeholder-gray-600 focus:outline-none focus:border-[var(--gold)]" />
              <button type="submit" aria-label="Send to Arvis" className="w-12 h-12 rounded-full border border-[rgba(212,175,55,0.4)] text-[var(--gold)] flex items-center justify-center shrink-0 hover:bg-[rgba(212,175,55,0.12)]">
                <Send className="w-4 h-4" />
              </button>
            </form>
          </motion.div>
          </div>
        )}
      </AnimatePresence>
    </>,
    document.body,
  );
}
