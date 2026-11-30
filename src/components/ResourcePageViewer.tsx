import React, { useCallback, useEffect, useState } from 'react';
import BrandingLogo from './BrandingLogo';
import { showCiyaToast } from './CiyaToast';
import type { ResourcePage, ResourceBlock } from '../data/lessonResourcePages';

interface ResourcePageViewerProps {
  pages: ResourcePage[];
  initialIndex: number;
  onClose: () => void;
}

/* Inline text with **bold**, *italic* and `code` */
function renderInline(text: string): React.ReactNode[] {
  if (!text) return [];
  const parts = text.split(/(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`)/g);
  return parts.map((p, i) => {
    if (!p) return null;
    if (p.startsWith('**') && p.endsWith('**') && p.length > 4) {
      return <strong key={i} className="font-black text-white">{p.slice(2, -2)}</strong>;
    }
    if (p.startsWith('`') && p.endsWith('`') && p.length > 2) {
      return <code key={i} className="font-mono text-[0.92em] bg-teal-900/70 text-amber-200 px-1.5 py-0.5 rounded-md">{p.slice(1, -1)}</code>;
    }
    if (p.startsWith('*') && p.endsWith('*') && p.length > 2) {
      return <em key={i}>{p.slice(1, -1)}</em>;
    }
    return <React.Fragment key={i}>{p}</React.Fragment>;
  });
}

function Block({ b }: { b: ResourceBlock }) {
  if (b.t === 'h2') {
    return (
      <h2 className="text-white font-black text-base md:text-xl leading-snug mt-7 mb-2.5 first:mt-0 flex items-start gap-2.5">
        <span className="mt-1.5 w-2 h-2 rounded-sm bg-amber-400 shrink-0 rotate-45" aria-hidden="true" />
        <span>{renderInline(b.x)}</span>
      </h2>
    );
  }
  if (b.t === 'h3') {
    return (
      <h3 className="text-amber-300 font-black text-[11px] md:text-xs uppercase tracking-wider mt-5 mb-1.5">{renderInline(b.x)}</h3>
    );
  }
  if (b.t === 'p') {
    return <p className="text-teal-50/90 text-[13px] md:text-[15px] leading-relaxed font-medium">{renderInline(b.x)}</p>;
  }
  if (b.t === 'ul') {
    return (
      <ul className="space-y-2">
        {b.items.map((it, i) => (
          <li key={i} className="flex items-start gap-2.5 text-teal-50/90 text-[13px] md:text-[15px] leading-relaxed font-medium">
            <span className="mt-[7px] w-1.5 h-1.5 rounded-full bg-amber-400 shrink-0" aria-hidden="true" />
            <span>{renderInline(it)}</span>
          </li>
        ))}
      </ul>
    );
  }
  if (b.t === 'pre') {
    const copy = () => {
      navigator.clipboard?.writeText(b.x).then(
        () => showCiyaToast('Copied to clipboard'),
        () => showCiyaToast('Could not copy')
      );
    };
    return (
      <div className="relative group rounded-xl border border-teal-700 bg-[#07201f] mt-5">
        <button
          type="button"
          onClick={copy}
          className="absolute top-2 right-2 z-10 px-2.5 py-1 rounded-lg bg-teal-900/90 hover:bg-teal-800 border border-teal-700 text-[10px] font-black uppercase tracking-wide text-amber-300 cursor-pointer transition-colors"
        >
          Copy
        </button>
        <pre className="whitespace-pre-wrap break-words p-3.5 pt-9 md:p-4 md:pt-10 font-mono text-[11px] md:text-xs leading-relaxed text-teal-100 overflow-x-auto">{b.x}</pre>
      </div>
    );
  }
  // table
  return (
    <div className="mt-5 rounded-xl border border-teal-700 bg-teal-900/30 overflow-hidden">
      {b.caption && (
        <p className="px-3.5 pt-3 pb-1.5 text-[10px] md:text-[11px] font-black uppercase tracking-wider text-amber-300">{b.caption}</p>
      )}
      <div className="overflow-x-auto">
        <table className="w-full min-w-[380px] text-left text-[11px] md:text-[13px]">
          {b.head.length > 0 && (
            <thead>
              <tr>
                {b.head.map((h, i) => (
                  <th key={i} className="px-3.5 py-2 border-b border-teal-700 font-black text-teal-100 uppercase text-[10px] tracking-wide whitespace-nowrap">{renderInline(h)}</th>
                ))}
              </tr>
            </thead>
          )}
          <tbody>
            {b.rows.map((r, ri) => (
              <tr key={ri} className={ri % 2 === 1 ? 'bg-teal-900/25' : ''}>
                {r.map((c, ci) => (
                  <td key={ci} className="px-3.5 py-2 border-b border-teal-800/50 text-teal-50/90 font-semibold align-top">{renderInline(c)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export default function ResourcePageViewer({ pages, initialIndex, onClose }: ResourcePageViewerProps) {
  const [idx, setIdx] = useState(() => Math.min(Math.max(initialIndex, 0), Math.max(pages.length - 1, 0)));
  const [phase, setPhase] = useState<'splash' | 'cover' | 'read'>('splash');
  const page = pages[idx] ?? pages[0];
  const multi = pages.length > 1;
  const nextIdx = multi ? (idx + 1) % pages.length : idx;
  const prevIdx = multi ? (idx - 1 + pages.length) % pages.length : idx;

  useEffect(() => {
    if (phase !== 'splash') return;
    const t = setTimeout(() => setPhase('cover'), 1300);
    return () => clearTimeout(t);
  }, [phase, idx]);

  useEffect(() => {
    const root = document.getElementById('root');
    const prevBody = document.body.style.overflow;
    const prevRoot = root ? root.style.overflow : '';
    document.body.style.overflow = 'hidden';
    if (root) root.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevBody;
      if (root) root.style.overflow = prevRoot;
    };
  }, []);

  const go = useCallback((dir: 1 | -1) => {
    setIdx((i) => {
      const n = pages.length;
      return n ? (i + dir + n) % n : 0;
    });
    setPhase('splash');
  }, [pages.length]);

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      else if (e.key === 'ArrowRight' && multi) go(1);
      else if (e.key === 'ArrowLeft' && multi) go(-1);
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [go, onClose, multi]);

  if (!page) return null;

  return (
    <div className="fixed inset-0 z-[9999] bg-teal-950 flex flex-col text-white" role="dialog" aria-modal="true" aria-label={page.title}>
      {/* Top bar */}
      <div className="shrink-0 flex items-center justify-between gap-2 px-3 md:px-6 py-2.5 border-b border-teal-800/70 bg-teal-950/95 relative z-10">
        <button
          type="button"
          onClick={onClose}
          aria-label="Close resource"
          className="w-9 h-9 rounded-full bg-teal-900 hover:bg-teal-800 border border-teal-700 grid place-items-center cursor-pointer transition-colors shrink-0"
        >
          <span className="text-lg leading-none font-black text-teal-100">×</span>
        </button>
        <div className="flex items-center gap-2 min-w-0">
          <BrandingLogo size="sm" theme="light" />
          <span className="hidden sm:block text-[10px] font-black uppercase tracking-widest text-teal-300 truncate">CIY Academy · Resource</span>
        </div>
        <span className="text-[10px] font-black bg-teal-900 border border-teal-700 rounded-full px-2.5 py-1 text-amber-300 shrink-0">{idx + 1} of {pages.length}</span>
      </div>

      {/* Body */}
      {phase === 'splash' ? (
        <div className="flex-1 grid place-items-center">
          <div className="flex flex-col items-center gap-5 animate-pulse">
            <BrandingLogo size="lg" theme="light" />
            <p className="text-[11px] font-black uppercase tracking-[0.25em] text-teal-300">Opening resource…</p>
          </div>
        </div>
      ) : phase === 'cover' ? (
        <div className="flex-1 overflow-y-auto overscroll-contain">
          <div className="max-w-2xl mx-auto px-4 md:px-6 py-6 md:py-10 flex flex-col items-center text-center gap-5 min-h-full justify-center">
            <span className="text-[10px] font-black uppercase tracking-[0.2em] text-amber-300 bg-amber-400/10 border border-amber-400/30 rounded-full px-3.5 py-1.5">{page.lessonLabel} · CIYA Resource</span>
            <img src={page.hero} alt={page.heroAlt} loading="eager" className="w-full max-w-md rounded-2xl border-2 border-teal-800 shadow-[0_24px_60px_-24px_rgba(0,0,0,0.8)]" />
            {page.eyebrow && <p className="text-[10px] md:text-[11px] font-black uppercase tracking-[0.2em] text-teal-300">{page.eyebrow}</p>}
            <h1 className="text-2xl md:text-4xl font-black leading-tight text-white">{page.title}</h1>
            {page.lead && <p className="text-teal-100/80 text-[13px] md:text-base leading-relaxed font-medium max-w-xl">{page.lead}</p>}
            <button
              type="button"
              onClick={() => setPhase('read')}
              className="mt-1 px-9 py-4 rounded-full bg-amber-400 hover:bg-amber-300 text-teal-950 font-black text-sm md:text-base shadow-[0_14px_44px_-10px_rgba(251,191,36,0.6)] transition-all active:scale-95 cursor-pointer border-0"
            >
              View full details →
            </button>
          </div>
        </div>
      ) : (
        <div className="flex-1 overflow-y-auto overscroll-contain">
          <div className="max-w-2xl mx-auto px-4 md:px-6 py-6 md:py-8">
            <img src={page.hero} alt={page.heroAlt} loading="lazy" className="w-full max-w-md mx-auto rounded-2xl border border-teal-800 mb-5" />
            {page.eyebrow && <p className="text-[10px] font-black uppercase tracking-[0.2em] text-teal-300 mb-1.5">{page.eyebrow}</p>}
            <h1 className="text-xl md:text-3xl font-black leading-tight text-white mb-2">{page.title}</h1>
            {page.lead && <p className="text-teal-100/80 text-[13px] md:text-[15px] leading-relaxed font-medium mb-5">{page.lead}</p>}
            <div className="space-y-3.5">
              {page.blocks.map((b, i) => <Block key={i} b={b} />)}
            </div>
            <p className="mt-10 pt-5 border-t border-teal-800/60 text-center text-[10px] font-black uppercase tracking-[0.2em] text-teal-400">CIY Academy · {page.lessonLabel} Resource</p>
          </div>
        </div>
      )}

      {/* Bottom nav: next-file arrow */}
      {multi && (
        <div className="shrink-0 flex items-center gap-2 px-3 md:px-6 py-2.5 border-t border-teal-800/70 bg-teal-950/95 relative z-10">
          <button
            type="button"
            onClick={() => go(-1)}
            aria-label="Previous file"
            className="w-10 h-10 rounded-full bg-teal-900 hover:bg-teal-800 border border-teal-700 grid place-items-center cursor-pointer transition-colors shrink-0"
          >
            <span className="text-teal-100 font-black">‹</span>
          </button>
          <button
            type="button"
            onClick={() => go(1)}
            className="flex-1 min-w-0 flex items-center justify-between gap-3 rounded-full bg-amber-400 hover:bg-amber-300 text-teal-950 font-black px-4 md:px-5 py-2.5 md:py-3 transition-all active:scale-[0.98] cursor-pointer border-0"
          >
            <span className="text-[10px] md:text-[11px] uppercase tracking-wider opacity-70 shrink-0">Next file</span>
            <span className="text-[11px] md:text-[13px] truncate text-right">{pages[nextIdx].title}</span>
            <span className="text-lg leading-none shrink-0">→</span>
          </button>
        </div>
      )}
    </div>
  );
}
