export function GlowCard({ children, className = '', gold = false }: { children: React.ReactNode; className?: string; gold?: boolean }) {
  return (
    <div className={`rounded-xl border bg-black/50 backdrop-blur-sm ${gold ? 'border-[rgba(212,175,55,0.4)]' : 'border-[rgba(212,175,55,0.12)]'} ${className}`}>
      {children}
    </div>
  );
}

export function StatBadge({ icon: Icon, label, value, sub, color = '#D4AF37', glow = false, accent = false }:
  { icon: any; label: string; value: string | number; sub?: string; color?: string; glow?: boolean; accent?: boolean }) {
  glow = glow || accent;
  return (
    <div className="relative p-4 rounded-xl border bg-black/60 overflow-hidden"
      style={{ borderColor: glow ? color : 'rgba(212,175,55,0.15)' }}>
      {glow && <div className="absolute inset-0 opacity-5" style={{ background: `radial-gradient(ellipse at 30% 40%, ${color}, transparent 70%)` }} />}
      <div className="flex items-start gap-3 relative z-10">
        <div className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0" style={{ background: `${color}20` }}>
          <Icon className="w-4 h-4" style={{ color }} />
        </div>
        <div className="min-w-0">
          <p className="text-[10px] font-bold uppercase tracking-widest text-[#555] mb-0.5">{label}</p>
          <p className="font-bold text-xl leading-none" style={{ color }}>{value}</p>
          {sub && <p className="text-[10px] text-[#444] mt-1">{sub}</p>}
        </div>
      </div>
    </div>
  );
}

export function SectionHeader({ title, badge, subtitle, icon: Icon }: { title: string; badge?: string; subtitle?: string; icon?: any }) {
  return (
    <div className="flex items-center gap-2 mb-4">
      {Icon && <Icon className="w-4 h-4 text-[var(--gold)]" />}
      <div><h3 className="text-white font-bold text-sm">{title}</h3>{subtitle && <p className="text-[11px] text-[#666]">{subtitle}</p>}</div>
      {badge && <span className="px-2 py-0.5 rounded-full text-[9px] font-black bg-[rgba(212,175,55,0.15)] text-[var(--gold)] border border-[rgba(212,175,55,0.3)] uppercase tracking-widest">{badge}</span>}
    </div>
  );
}
