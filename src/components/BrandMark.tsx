import { PublicSiteConfig } from '../types.ts';

interface BrandStripProps {
  config: PublicSiteConfig | null;
  compact?: boolean;
  dark?: boolean;
}

/**
 * Displays the exact official institutional logos extracted from the approved
 * CodeCraft C reference certificate (JIT, Iterators Club, IIC, JIT-IIPC),
 * or custom overrides uploaded by the administrator.
 */
export function InstitutionalLogoStrip({ config, compact = false, dark = false }: BrandStripProps) {
  const heightCls = compact ? 'h-9' : 'h-12';
  const jitSrc = config?.jitLogoDataUrl || '/assets/cert/logo_jit.png';
  const clubSrc = config?.clubLogoDataUrl || '/assets/cert/logo_iterators.png';
  const iicSrc = config?.partnerLogoDataUrl || '/assets/cert/logo_iic.png';
  const iipcSrc = '/assets/cert/logo_iipc.png';
  const frameCls = dark
    ? 'inline-flex flex-wrap items-center gap-3.5 px-4 py-2 rounded-lg bg-[#FFFDF5] border border-[#D5A642]/40'
    : 'inline-flex flex-wrap items-center gap-4';

  return (
    <div className={frameCls}>
      <img
        src={jitSrc}
        alt="Jansons Institute of Technology Official Logo"
        referrerPolicy="no-referrer"
        className={`${heightCls} w-auto object-contain`}
      />
      <span className="h-7 w-px bg-[#102C54]/20" aria-hidden="true" />
      <img
        src={clubSrc}
        alt="The Iterators Club Official Logo"
        referrerPolicy="no-referrer"
        className={`${heightCls} w-auto object-contain`}
      />
      <span className="h-7 w-px bg-[#102C54]/20 hidden sm:inline-block" aria-hidden="true" />
      <img
        src={iicSrc}
        alt="Institution's Innovation Council (Ministry of Education)"
        referrerPolicy="no-referrer"
        className={`${compact ? 'h-8' : 'h-10'} w-auto object-contain hidden sm:inline-block`}
      />
      <span className="h-7 w-px bg-[#102C54]/20 hidden md:inline-block" aria-hidden="true" />
      <img
        src={iipcSrc}
        alt="JIT-IIPC Official Logo"
        referrerPolicy="no-referrer"
        className={`${heightCls} w-auto object-contain hidden md:inline-block`}
      />
    </div>
  );
}
