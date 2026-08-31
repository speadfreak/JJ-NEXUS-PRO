import { type ReactNode } from 'react';
import { motion } from 'framer-motion';

export function GlowCard({
  children,
  className = '',
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.4, ease: 'easeOut' }}
      className={`rounded-xl bg-black/50 border border-[rgba(212,175,55,0.12)] backdrop-blur-sm p-5 ${className}`}
    >
      {children}
    </motion.div>
  );
}

export function StatBadge({
  label,
  value,
  icon: Icon,
  accent = false,
}: {
  label: string;
  value: string | number;
  icon?: any;
  accent?: boolean;
}) {
  return (
    <div
      className={`flex items-center gap-3 rounded-lg px-4 py-3 border ${
        accent
          ? 'border-[rgba(212,175,55,0.3)] bg-[rgba(212,175,55,0.06)]'
          : 'border-[rgba(255,255,255,0.06)] bg-black/30'
      }`}
    >
      {Icon && (
        <Icon
          size={18}
          className={accent ? 'text-[#D4AF37]' : 'text-[#777]'}
        />
      )}
      <div>
        <div className='text-[11px] text-[#777] uppercase tracking-wider'>{label}</div>
        <div className={`text-lg font-bold ${accent ? 'text-[#D4AF37]' : 'text-white'}`}>
          {value}
        </div>
      </div>
    </div>
  );
}

export function SectionHeader({
  title,
  subtitle,
  icon: Icon,
}: {
  title: string;
  subtitle?: string;
  icon?: any;
}) {
  return (
    <div className='flex items-center gap-3 mb-4'>
      {Icon && <Icon size={20} className='text-[#D4AF37]' />}
      <div>
        <h3 className='text-white font-semibold text-base'>{title}</h3>
        {subtitle && <p className='text-[#777] text-xs mt-0.5'>{subtitle}</p>}
      </div>
    </div>
  );
}
