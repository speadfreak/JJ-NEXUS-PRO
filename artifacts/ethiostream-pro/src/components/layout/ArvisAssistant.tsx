import { useState, useEffect, useRef, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { useLocation } from 'wouter';
import { Mic, MicOff, Send, X, Volume2, VolumeX, Sparkles, Radio } from 'lucide-react';
import { runArvisCommand, arvisBrief } from '@/utils/arvisBrain';

interface Msg { role: 'user' | 'assistant'; content: string; at: number }

const CHIPS = [
  "What's the plan today?",
  'Morning brief',
  'Open Alchemist',
  'Open currency heatmap',
  'Play music',
  'List my tasks',
  'How is gold looking?',
];

export function ArvisAssistant() {
  const [, navigate] = useLocation();
  const [open, setOpen] = useState(false);
  const [listening, setListening] = useState(false);
  const [wakeOn, setWakeOn] = useState(() => localStorage.getItem('arvis_wake') === 'true');
  const [muted, setMuted] = useState(() => localStorage.getItem('arvis_muted') === 'true');
  const [thinking, setThinking] = useState(false);
  const [input, setInput] = useState('');
  const [interim, setInterim] = useState('');
  const [messages, setMessages] = useState<Msg[]>(() => {
    try { return JSON.parse(localStorage.getItem('arvis_history') || '[]'); } catch { return []; }
  });
  const recognitionRef = useRef<any>(null);
  const wakeRef = useRef<any>(null);
  const welcomedRef = useRef(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const messagesRef = useRef(messages);
  const [orbPos, setOrbPos] = useState<{ x: number; y: number } | null>(() => {
    try { return JSON.parse(localStorage.getItem('arvis_orb_pos') || 'null'); } catch { return null; }
  });
  const draggedRef = useRef(false);
  messagesRef.current = messages;

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const speakQueueRef = useRef<string[]>([]);
  const stopSpeaking = useCallback(() => {
    speakQueueRef.current = [];
    if (audioRef.current) { audioRef.current.pause(); audioRef.current.src = ''; }
    window.speechSynthesis?.cancel();
    window.dispatchEvent(new CustomEvent('jj-music', { detail: { action: 'unduck' } }));
  }, []);
  const speak = useCallback((text: string) => {
    if (muted) return;
    stopSpeaking();
    const clean = text.replace(/[*#`_]/g, '').replace(/\s+/g, ' ').trim().slice(0, 1600);
    const sentences = clean.match(/[^.!?]+[.!?]+["']?|[^.!?]+$/g)?.map(c => c.trim()).filter(Boolean) ?? [clean];
    const chunks: string[] = [];
    for (const sentence of sentences) {
      if (sentence.length <= 190) chunks.push(sentence);
      else {
        let rest = sentence;
        while (rest.length > 190) {
          const cut = rest.lastIndexOf(' ', 190);
          chunks.push(rest.slice(0, cut > 60 ? cut : 190));
          rest = rest.slice(cut > 60 ? cut + 1 : 190);
        }
        if (rest) chunks.push(rest);
      }
    }
    speakQueueRef.current = chunks;
    window.dispatchEvent(new CustomEvent('jj-music', { detail: { action: 'duck' } }));
    const playNext = () => {
      const next = speakQueueRef.current.shift();
      if (!next) {
        window.dispatchEvent(new CustomEvent('jj-music', { detail: { action: 'unduck' } }));
        return;
      }
      // Prefetch the following chunk while this one plays = zero gap
      const upcoming = speakQueueRef.current[0];
      if (upcoming) { const pre = new Audio(`/api/proxy/tts?text=${encodeURIComponent(upcoming)}`); pre.preload = 'auto'; }
      const audio = new Audio(`/api/proxy/tts?text=${encodeURIComponent(next)}`);
      audioRef.current = audio;
      audio.onended = playNext;
      audio.onerror = () => {
        // Fallback to browser voice only if neural voice unreachable
        if ('speechSynthesis' in window) {
          const utter = new SpeechSynthesisUtterance(next);
          utter.rate = 1.0;
          utter.onend = playNext;
          window.speechSynthesis.speak(utter);
        } else playNext();
      };
      audio.play().catch(() => playNext());
    };
    playNext();
  }, [muted, stopSpeaking]);

  const push = useCallback((role: Msg['role'], content: string) => {
    setMessages(prev => {
      const next = [...prev, { role, content, at: Date.now() }].slice(-60);
      localStorage.setItem('arvis_history', JSON.stringify(next));
      return next;
    });
  }, []);

  const handleCommand = useCallback(async (raw: string) => {
    const text = raw.trim();
    if (!text || thinking) return;
    setOpen(true);
    push('user', text);
    setThinking(true);
    try {
      const result = await runArvisCommand(text, messagesRef.current.map(m => ({ role: m.role, content: m.content })), navigate);
      push('assistant', result.text);
      speak(result.text);
    } catch {
      const fallback = 'I stumbled on that one, Joseph. I have reset myself — say it once more and I will get it right.';
      push('assistant', fallback);
      speak(fallback);
    } finally { setThinking(false); }
  }, [navigate, push, speak, thinking]);

  // Welcome on load (first interaction unlocks voice if autoplay is blocked)
  useEffect(() => {
    const welcome = async () => {
      if (welcomedRef.current || localStorage.getItem('arvis_welcome_off') === 'true') return;
      welcomedRef.current = true;
      try {
        const brief = await arvisBrief('brief');
        const text = `Welcome back to JJ Nexus Pro, Joseph. Arvis online. ${brief}`;
        push('assistant', text);
        speak(text);
      } catch { /* silent */ }
    };
    const t = setTimeout(welcome, 2500);
    const unlock = () => { if (!welcomedRef.current) welcome(); };
    window.addEventListener('pointerdown', unlock, { once: true });
    return () => { clearTimeout(t); window.removeEventListener('pointerdown', unlock); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => { scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' }); }, [messages, open, thinking]);
  useEffect(() => { localStorage.setItem('arvis_muted', String(muted)); if (muted) window.speechSynthesis?.cancel(); }, [muted]);

  const startListening = useCallback(() => {
    const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SR) { push('assistant', 'Voice recognition is not supported in this browser, Joseph. Type to me instead — I obey typed commands exactly the same.'); setOpen(true); return; }
    try { recognitionRef.current?.stop(); } catch {}
    const rec = new SR();
    rec.lang = 'en-US'; rec.interimResults = true; rec.continuous = false;
    rec.onresult = (event: any) => {
      let finalText = ''; let interimText = '';
      for (const result of event.results) {
        if (result.isFinal) finalText += result[0].transcript;
        else interimText += result[0].transcript;
      }
      setInterim(interimText);
      if (finalText.trim()) { setInterim(''); handleCommand(finalText); }
    };
    rec.onend = () => { setListening(false); setInterim(''); };
    rec.onerror = () => { setListening(false); setInterim(''); };
    recognitionRef.current = rec;
    setListening(true);
    rec.start();
  }, [handleCommand, push]);

  // Wake word: "Hey Arvis ..." continuous listener
  useEffect(() => {
    localStorage.setItem('arvis_wake', String(wakeOn));
    if (!wakeOn) { try { wakeRef.current?.stop(); } catch {} return; }
    const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SR) return;
    let stopped = false;
    const rec = new SR();
    rec.lang = 'en-US'; rec.interimResults = false; rec.continuous = true;
    rec.onresult = (event: any) => {
      for (const result of event.results) {
        if (!result.isFinal) continue;
        const heard = String(result[0].transcript || '');
        if (/arvis/i.test(heard)) {
          const command = heard.replace(/.*arvis[, ]*/i, '').trim();
          if (command) handleCommand(command);
          else { setOpen(true); speak('Yes Joseph, I am listening.'); startListening(); }
        }
      }
    };
    rec.onend = () => { if (!stopped) { try { rec.start(); } catch {} } };
    rec.onerror = () => {};
    wakeRef.current = rec;
    try { rec.start(); } catch {}
    return () => { stopped = true; try { rec.stop(); } catch {} };
  }, [wakeOn, handleCommand, speak, startListening]);

  return (
    <>
      {/* Floating orb */}
      <button
        onPointerDown={e => {
          const startX = e.clientX; const startY = e.clientY;
          const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
          const offsetX = startX - rect.left; const offsetY = startY - rect.top;
          draggedRef.current = false;
          const move = (ev: PointerEvent) => {
            if (Math.abs(ev.clientX - startX) + Math.abs(ev.clientY - startY) > 6) draggedRef.current = true;
            if (!draggedRef.current) return;
            const x = Math.min(Math.max(ev.clientX - offsetX, 4), window.innerWidth - 60);
            const y = Math.min(Math.max(ev.clientY - offsetY, 4), window.innerHeight - 60);
            setOrbPos({ x, y });
          };
          const up = (ev: PointerEvent) => {
            window.removeEventListener('pointermove', move);
            window.removeEventListener('pointerup', up);
            if (draggedRef.current) {
              const x = Math.min(Math.max(ev.clientX - offsetX, 4), window.innerWidth - 60);
              const y = Math.min(Math.max(ev.clientY - offsetY, 4), window.innerHeight - 60);
              setOrbPos({ x, y });
              localStorage.setItem('arvis_orb_pos', JSON.stringify({ x, y }));
              window.setTimeout(() => { draggedRef.current = false; }, 150);
            }
          };
          window.addEventListener('pointermove', move);
          window.addEventListener('pointerup', up);
        }}
        onClick={() => { if (!draggedRef.current) setOpen(v => !v); }}
        aria-label="Open Arvis voice assistant (drag me anywhere)"
        title="Arvis — drag me anywhere, tap to open"
        className="fixed w-14 h-14 rounded-full flex items-center justify-center shadow-2xl cursor-grab active:cursor-grabbing touch-none select-none"
        style={{
          zIndex: 2147483000,
          ...(orbPos ? { left: orbPos.x, top: orbPos.y } : { right: 20, bottom: 20 }),
          background: 'radial-gradient(circle at 35% 30%, #f6d365, #D4AF37 45%, #7a5c00)',
          border: '2px solid rgba(255,215,0,0.8)',
          boxShadow: listening ? '0 0 36px rgba(34,197,94,0.9)' : '0 0 28px rgba(212,175,55,0.65)',
        }}
      >
        {listening ? <Radio className="w-6 h-6 text-black pointer-events-none" /> : <Sparkles className="w-6 h-6 text-black pointer-events-none" />}
        <span className="absolute -bottom-1 -right-1 text-[8px] font-black bg-black text-[var(--gold)] px-1.5 py-0.5 rounded-full border border-[rgba(212,175,55,0.5)] pointer-events-none">ARVIS</span>
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: 24, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 24, scale: 0.97 }}
            className="fixed rounded-2xl overflow-hidden flex flex-col"
            style={{
              zIndex: 2147482999,
              width: 'min(430px, calc(100vw - 24px))',
              height: 'min(620px, 78vh)',
              left: orbPos ? Math.min(Math.max(orbPos.x - 370, 8), Math.max(window.innerWidth - 442, 8)) : undefined,
              top: orbPos ? Math.min(Math.max(orbPos.y - 640, 8), Math.max(window.innerHeight - 640, 8)) : undefined,
              right: orbPos ? undefined : 12,
              bottom: orbPos ? undefined : 96, background: 'linear-gradient(170deg, rgba(12,10,2,0.98), rgba(4,4,8,0.98))', border: '1px solid rgba(212,175,55,0.45)', boxShadow: '0 24px 60px rgba(0,0,0,0.7), 0 0 32px rgba(212,175,55,0.15)' }}
            role="dialog" aria-label="Arvis assistant"
          >
            <div className="flex items-center gap-2 px-4 py-3 border-b border-[rgba(212,175,55,0.2)] shrink-0">
              <div className="w-9 h-9 rounded-full flex items-center justify-center" style={{ background: 'radial-gradient(circle at 35% 30%, #f6d365, #D4AF37 55%, #7a5c00)' }}>
                <Sparkles className="w-4 h-4 text-black" />
              </div>
              <div className="flex-1 min-w-0">
                <p className="font-black text-white text-sm tracking-widest">ARVIS</p>
                <p className="text-[10px] text-gray-500">{listening ? 'Listening…' : thinking ? 'Thinking…' : wakeOn ? 'Wake word on — say “Hey Arvis”' : 'Voice command centre online'}</p>
              </div>
              <button onClick={() => setWakeOn(v => !v)} aria-label="Toggle wake word"
                className={`px-2 py-1 rounded-lg text-[9px] font-black border ${wakeOn ? 'text-emerald-300 border-emerald-500/50 bg-emerald-500/10' : 'text-gray-500 border-white/10'}`}>
                {wakeOn ? 'WAKE ON' : 'WAKE OFF'}
              </button>
              <button onClick={() => setMuted(v => !v)} aria-label={muted ? 'Unmute Arvis voice' : 'Mute Arvis voice'} className="p-1.5 text-gray-400 hover:text-white">
                {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
              </button>
              <button onClick={() => setOpen(false)} aria-label="Close Arvis" className="p-1.5 text-gray-400 hover:text-white"><X className="w-4 h-4" /></button>
            </div>

            <div ref={scrollRef} className="flex-1 overflow-y-auto p-3 space-y-2 custom-scrollbar">
              {messages.length === 0 && (
                <p className="text-xs text-gray-500 leading-relaxed">Hey Joseph, I am Arvis. Tap the mic and talk to me, or type a command. I open pages, control music, manage tasks, brief the market and answer anything.</p>
              )}
              {messages.map((m, i) => (
                <div key={i} className={`max-w-[88%] rounded-2xl px-3 py-2 text-[13px] leading-relaxed ${m.role === 'user' ? 'ml-auto bg-[rgba(212,175,55,0.18)] text-white border border-[rgba(212,175,55,0.35)]' : 'bg-white/[0.05] text-gray-200 border border-white/[0.07]'}`}>
                  {m.content}
                </div>
              ))}
              {thinking && <div className="text-xs text-[var(--gold)] animate-pulse">Arvis is thinking…</div>}
              {interim && <div className="text-xs text-emerald-300 italic">“{interim}”</div>}
            </div>

            <div className="px-3 pb-2 flex gap-1.5 flex-wrap shrink-0">
              {CHIPS.map(chip => (
                <button key={chip} onClick={() => handleCommand(chip)}
                  className="text-[10px] px-2 py-1 rounded-full border border-[rgba(212,175,55,0.3)] text-[var(--gold)] hover:bg-[rgba(212,175,55,0.12)]">
                  {chip}
                </button>
              ))}
            </div>

            <form
              onSubmit={e => { e.preventDefault(); handleCommand(input); setInput(''); }}
              className="flex items-center gap-2 p-3 border-t border-[rgba(212,175,55,0.2)] shrink-0"
            >
              <button type="button" onClick={listening ? () => recognitionRef.current?.stop() : () => { stopSpeaking(); startListening(); }}
                aria-label={listening ? 'Stop listening' : 'Talk to Arvis'}
                className={`w-11 h-11 rounded-full flex items-center justify-center shrink-0 transition-all ${listening ? 'bg-emerald-500 text-black shadow-[0_0_18px_rgba(34,197,94,0.7)]' : 'bg-[var(--gold)] text-black hover:bg-yellow-300'}`}>
                {listening ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
              </button>
              <input value={input} onChange={e => setInput(e.target.value)}
                placeholder="Talk or type… “Hey Arvis, what's the plan?”"
                aria-label="Message Arvis"
                className="flex-1 min-w-0 bg-black/60 border border-gray-800 rounded-xl px-3 py-2.5 text-sm text-white placeholder-gray-600 focus:outline-none focus:border-[var(--gold)]" />
              <button type="submit" aria-label="Send to Arvis" className="w-11 h-11 rounded-full border border-[rgba(212,175,55,0.4)] text-[var(--gold)] flex items-center justify-center shrink-0 hover:bg-[rgba(212,175,55,0.12)]">
                <Send className="w-4 h-4" />
              </button>
            </form>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
