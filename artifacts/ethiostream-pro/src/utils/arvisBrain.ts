import { loadConfluenceContext } from './confluenceContext';
import { analyzeMsnr } from './msnrEngine';

export interface ArvisResult { text: string; action?: string }

export const ARVIS_ROUTES: Record<string, string> = {
  dashboard: '/', home: '/', alchemist: '/alchemist', watchlist: '/watchlist', journal: '/journal',
  statistics: '/statistics', calendar: '/calendar', 'economic calendar': '/calendar', settings: '/settings',
  'api connections': '/api-connections', heatmap: '/currency-heatmap', 'currency heatmap': '/currency-heatmap',
  'morning brief': '/morning-briefing', 'morning briefing': '/morning-briefing', fundamental: '/fundamental',
  fundamentals: '/fundamental', backtest: '/backtest', 'back tester': '/backtest', 'quant lab': '/quant-lab',
  'health report': '/health-report', 'order flow': '/order-flow', divergence: '/divergence',
  'liquidity map': '/liquidity-map', 'kill zone': '/kill-zone', 'trade planner': '/trade-planner',
  alerts: '/alerts', performance: '/performance', funded: '/funded', 'brain map': '/brain-map',
  'neural brain': '/brain-map', 'trade dna': '/trade-dna', 'pip oracle': '/pip-oracle',
  portfolio: '/portfolio', psychology: '/psychology', streaming: '/streaming', stream: '/stream',
  teleprompter: '/teleprompter', 'war room': '/war-room', telegram: '/telegram-bot',
  discipline: '/discipline', seasonality: '/seasonality', scanner: '/scanner',
  'ghost copilot': '/ghost-copilot', 'session oracle': '/session-oracle', 'sniper alerts': '/sniper-alerts',
  'chart tools': '/chart-tools', 'market mechanics': '/market-mechanics',
  'mtf map': '/mtf-map', 'confluence map': '/mtf-map', 'multi timeframe map': '/mtf-map',
  'backtest replay': '/backtest-replay', replay: '/backtest-replay',
  'smart kill zone': '/smart-kill-zone', 'session replay': '/session-replay',
  'liquidity heatmap': '/liquidity-heatmap',
};

export interface ArvisTodo { id: string; text: string; done: boolean; createdAt: number }
export function loadTodos(): ArvisTodo[] {
  try { return JSON.parse(localStorage.getItem('arvis_todos') || '[]'); } catch { return []; }
}
export function saveTodos(todos: ArvisTodo[]) { localStorage.setItem('arvis_todos', JSON.stringify(todos)); }

function aiKeys(): Record<string, string> {
  const keys: Record<string, string> = {};
  const named: Record<string, string> = { groq: 'jjnexus_groq_key', anthropic: 'jjnexus_api_key', openrouter: 'jjnexus_openrouter_key', grok: 'jjnexus_grok_key', github: 'jjnexus_github_token' };
  for (const [p, k] of Object.entries(named)) { const v = (localStorage.getItem(k) || '').trim(); if (v) keys[p] = v; }
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i); if (!k) continue;
    const v = (localStorage.getItem(k) || '').trim();
    if (v.startsWith('gsk_') && !keys.groq) keys.groq = v;
    else if (v.startsWith('sk-ant-') && !keys.anthropic) keys.anthropic = v;
    else if (v.startsWith('sk-or-') && !keys.openrouter) keys.openrouter = v;
  }
  return keys;
}

let ctxCache: { at: number; ctx: any } | null = null;
async function cachedContext() {
  if (ctxCache && Date.now() - ctxCache.at < 90_000) return ctxCache.ctx;
  const ctx = await loadConfluenceContext().catch(() => null);
  if (ctx) ctxCache = { at: Date.now(), ctx };
  return ctx;
}

export async function arvisBrief(kind: 'plan' | 'brief' | 'market'): Promise<string> {
  const [ctx, msnr] = await Promise.all([
    cachedContext(),
    analyzeMsnr('XAUUSD', 'H4').catch(() => null),
  ]);
  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  const parts: string[] = [`${greeting}, Joseph.`];
  if (ctx) {
    const sorted = [...ctx.currencies].sort((a, b) => b.score - a.score);
    const gold = ctx.pairBias('XAUUSD');
    parts.push(`Strongest currency is ${sorted[0].code} at ${sorted[0].score >= 0 ? 'plus' : 'minus'} ${Math.abs(sorted[0].score)}, weakest is ${sorted[sorted.length - 1].code} at ${sorted[sorted.length - 1].score}. Gold fundamental bias is ${gold.bias}, score ${gold.score}.`);
    const next = ctx.upcomingHigh[0];
    if (next) parts.push(`Next high-impact risk: ${next.country} ${next.title} in about ${next.hoursAway} hours. Size down into it.`);
    if (ctx.headlines[0]) parts.push(`Top headline: ${ctx.headlines[0]}`);
  } else parts.push('Fundamental feed is still loading, so I will not invent numbers.');
  if (msnr) parts.push(`Gold M S N R on H4: ${msnr.storyline}`);
  if (kind === 'plan') {
    const todos = loadTodos().filter(t => !t.done);
    parts.push(todos.length ? `Your open tasks: ${todos.map(t => t.text).join('; ')}.` : 'No open tasks on your list. Say: Arvis, add task, and I will track it.');
    parts.push('Plan: check the confluence strip, wait for a fresh M S N R zone reaction, confirm with fundamentals, and journal every trade. I am watching with you.');
  }
  return parts.join(' ');
}

async function askAI(question: string, history: Array<{ role: string; content: string }>): Promise<string> {
  const ctx = await cachedContext();
  const context = ctx ? ctx.brief('XAUUSD') : 'Live confluence data unavailable.';
  const res = await fetch('/api/alchemist/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: 'alchemist',
      aiKeys: aiKeys(),
      temperature: 0.4,
      maxTokens: 900,
      messages: [
        { role: 'system', content: `You are Arvis, Joseph's elite voice assistant inside JJ Nexus Pro. You are heard, not read. Lead with the answer in one short sentence. Use two to four short sentences unless asked for depth. No lists, markdown, symbols or emojis. Use only numbers present in the provided data, and say how old they are when it matters. If data is missing or stale, say so. Never guess a price. Explain analysis as scenarios with invalidation levels, not guaranteed signals. You CAN control the whole app interface: open pages, click tabs and buttons, scroll, sync, control music and tasks. Never say you cannot control the interface. If you make a mistake, acknowledge and correct it fast. Context fetched at ${new Date().toISOString()}.\n\nLIVE CONTEXT:\n${context}` },
        ...history.slice(-8),
        { role: 'user', content: question },
      ],
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'AI unavailable');
  return data.response || 'I heard you, but got an empty answer. Ask me again.';
}

export async function runArvisCommand(raw: string, history: Array<{ role: string; content: string }>, navigate: (path: string) => void): Promise<ArvisResult> {
  const text = raw.trim();
  const lower = text.toLowerCase().replace(/^(hey |hi |ok )?arvis[, ]*/i, '').trim();

  // Full app interface control: click any visible tab/button/link by name
  const clickMatch = lower.match(/(?:click|press|tap|hit)\s+(?:the\s+)?(.+?)(?:\s+button|\s+tab)?$/)
    || lower.match(/open\s+(?:the\s+)?(.+?)\s+tab$/);
  if (clickMatch) {
    const target = clickMatch[1].trim();
    const els = Array.from(document.querySelectorAll<HTMLElement>('button, a, [role="tab"]'))
      .filter(e => e.offsetParent !== null && !e.hasAttribute('disabled') && e.getAttribute('aria-hidden') !== 'true');
    const label = (e: HTMLElement) => (e.textContent || '').trim().toLowerCase();
    const el = els.find(e => label(e) === target)
      || els.filter(e => label(e).includes(target)).sort((a, b) => label(a).length - label(b).length)[0];
    if (el) { el.scrollIntoView({ behavior: 'smooth', block: 'center' }); el.click(); return { text: `Done, Joseph. I clicked ${target} for you.` }; }
    return { text: `I cannot see a ${target} button on this page. Tell me which page it is on and I will take you there first.` };
  }
  if (/scroll down/.test(lower)) { window.scrollBy({ top: 600, behavior: 'smooth' }); return { text: 'Scrolling down.' }; }
  if (/scroll up/.test(lower)) { window.scrollBy({ top: -600, behavior: 'smooth' }); return { text: 'Scrolling up.' }; }
  if (/go back/.test(lower)) { window.history.back(); return { text: 'Going back.' }; }
  if (/refresh( the)? page|reload/.test(lower)) { window.location.reload(); return { text: 'Refreshing the page.' }; }
  if (/stop talking|be quiet|shut up|silence/.test(lower)) {
    window.dispatchEvent(new CustomEvent('arvis-stop'));
    return { text: 'Okay Joseph, I will be quiet. Call my name when you need me.' };
  }
  if (/sync( my)? (exness|trades|journal)/.test(lower)) {
    const btn = Array.from(document.querySelectorAll<HTMLElement>('button')).find(e => /sync/i.test(e.textContent || ''));
    if (btn) { btn.click(); return { text: 'Syncing your Exness trades now.' }; }
    navigate('/journal');
    return { text: 'Opening your journal. Say sync trades again and I will press it.' };
  }

  // Music studio is a panel, not a route — handle before navigation swallows it
  if (/open (the )?(music|music studio|music player)/.test(lower)) { window.dispatchEvent(new CustomEvent('jj-music', { detail: { action: 'open' } })); return { text: 'Music studio open. Paste a YouTube playlist link there and I will save it for you.' }; }

  // Navigation
  const navMatch = lower.match(/(?:open|go to|show|take me to|navigate to)\s+(.+)/);
  if (navMatch) {
    const target = navMatch[1].replace(/^the /, '').replace(/ page$/, '').replace(/[.!?]+$/, '').trim();
    const route = ARVIS_ROUTES[target] || Object.entries(ARVIS_ROUTES).find(([k]) => target.includes(k))?.[1];
    if (route) { navigate(route); return { text: `Opening ${target} now, Joseph.`, action: `navigate:${route}` }; }
    return { text: `I could not find a page called ${target}. Try dashboard, alchemist, journal, calendar, heatmap, or brain map.` };
  }

  // Music control
  if (/\b(play|resume) (the )?music\b/.test(lower) || lower === 'play music') { window.dispatchEvent(new CustomEvent('jj-music', { detail: { action: 'play' } })); return { text: 'Music on. Let us trade in flow.' }; }
  if (/\b(pause|stop) (the )?music\b/.test(lower)) { window.dispatchEvent(new CustomEvent('jj-music', { detail: { action: 'pause' } })); return { text: 'Music paused.' }; }
  if (/next (song|track)/.test(lower)) { window.dispatchEvent(new CustomEvent('jj-music', { detail: { action: 'next' } })); return { text: 'Next track.' }; }
  if (/previous (song|track)|last song/.test(lower)) { window.dispatchEvent(new CustomEvent('jj-music', { detail: { action: 'prev' } })); return { text: 'Previous track.' }; }
  const volMatch = lower.match(/volume (?:to )?(\d{1,3})/);
  if (volMatch) { const v = Math.min(100, Number(volMatch[1])); window.dispatchEvent(new CustomEvent('jj-music', { detail: { action: 'volume', value: v / 100 } })); return { text: `Volume set to ${v} percent.` }; }
  // Todos
  const todoAdd = lower.match(/(?:add|create|new) (?:a )?task[: ]+(.+)/) || lower.match(/remind me to (.+)/);
  if (todoAdd) {
    const todos = loadTodos();
    todos.push({ id: String(Date.now()), text: todoAdd[1], done: false, createdAt: Date.now() });
    saveTodos(todos);
    return { text: `Task saved: ${todoAdd[1]}. I will keep it on your plan.` };
  }
  if (/(my|list|show).*(tasks|todos|to do)/.test(lower)) {
    const open = loadTodos().filter(t => !t.done);
    return { text: open.length ? `You have ${open.length} open tasks: ${open.map((t, i) => `${i + 1}. ${t.text}`).join(' ')}` : 'Your task list is clear, Joseph.' };
  }
  const doneMatch = lower.match(/(?:complete|finish|done with) task (\d+)/);
  if (doneMatch) {
    const todos = loadTodos(); const open = todos.filter(t => !t.done);
    const item = open[Number(doneMatch[1]) - 1];
    if (item) { item.done = true; saveTodos(todos); return { text: `Done: ${item.text}. Clean work.` }; }
    return { text: 'I could not find that task number. Ask me to list your tasks.' };
  }

  // Briefs / plan / market
  if (/morning brief|briefing|what'?s the plan|plan today|today'?s plan/.test(lower)) return { text: await arvisBrief(lower.includes('plan') ? 'plan' : 'brief') };
  if (/market|gold|forex|geopolit|news|headline/.test(lower) && /(what|how|update|search|tell|check)/.test(lower)) {
    try { return { text: await askAI(text, history) }; }
    catch { return { text: await arvisBrief('market') }; }
  }
  if (/^(hello|hi|hey|yo)\b/.test(lower) || lower === '') {
    return { text: `Hey Joseph, Arvis here, fully online. Ask me for today's plan, the morning brief, open any page, control the music, or ask me anything about the market.` };
  }
  if (/thank/.test(lower)) return { text: 'Always, Joseph. That is what I am here for.' };
  if (/who are you|your name/.test(lower)) return { text: 'I am Arvis, your voice assistant inside JJ Nexus Pro. I watch the confluence, the calendar, your tasks and your music, and I obey your commands across the whole command center.' };

  // Everything else: AI conversation with live context, self-recovery on failure
  try {
    return { text: await askAI(text, history) };
  } catch (firstError) {
    try {
      await new Promise(r => setTimeout(r, 700));
      return { text: await askAI(text, history) };
    } catch {
      return { text: `I hit a provider problem and retried once, Joseph. ${firstError instanceof Error ? firstError.message : ''} Check your saved A I key in Settings, and meanwhile I can still open pages, control music, manage tasks and give the live brief.` };
    }
  }
}
