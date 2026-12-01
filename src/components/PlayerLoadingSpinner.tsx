import React from 'react';
import { Play } from 'lucide-react';

interface PlayerLoadingSpinnerProps {
  title?: string;
  subtitle?: string;
  serverName?: string;
}

export const PlayerLoadingSpinner: React.FC<PlayerLoadingSpinnerProps> = ({
  title,
  subtitle = 'Fast HLS playback · Subtitles · Zero ads',
  serverName,
}) => {
  return (
    <div className="flex flex-col items-center justify-center p-4 sm:p-6 text-center select-none w-full h-full relative">
      <div className="relative w-24 h-24 sm:w-44 sm:h-44 flex items-center justify-center mb-3 sm:mb-5">
        <div className="absolute inset-0 rounded-full bg-[radial-gradient(circle,rgba(56,189,248,0.22)_0%,rgba(56,189,248,0.06)_45%,transparent_72%)] pointer-events-none animate-pulse" />
        <div className="absolute inset-2 rounded-full border border-sky-400/15 animate-ping [animation-duration:3.2s] pointer-events-none" />

        <svg viewBox="0 0 200 200" className="absolute inset-0 w-full h-full pointer-events-none overflow-visible">
          <defs>
            <linearGradient id="tmoviesEnergyArc" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#38BDF8" stopOpacity="1" />
              <stop offset="60%" stopColor="#38BDF8" stopOpacity="0.3" />
              <stop offset="100%" stopColor="#38BDF8" stopOpacity="0" />
            </linearGradient>
            <linearGradient id="tmoviesInnerGrad" x1="100%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="#38BDF8" stopOpacity="0.8" />
              <stop offset="100%" stopColor="#38BDF8" stopOpacity="0.05" />
            </linearGradient>
            <filter id="cyanGlow" x="-20%" y="-20%" width="140%" height="140%">
              <feGaussianBlur stdDeviation="2" result="blur" />
              <feComposite in="SourceGraphic" in2="blur" operator="over" />
            </filter>
            <path
              id="tmoviesCirclePath"
              d="M 100, 100 m -70, 0 a 70,70 0 1,1 140,0 a 70,70 0 1,1 -140,0"
            />
          </defs>

          <circle cx="100" cy="100" r="94" fill="none" stroke="#38BDF8" strokeOpacity="0.12" strokeWidth="1" strokeDasharray="2 6" />
          <circle
            cx="100"
            cy="100"
            r="90"
            fill="none"
            stroke="#38BDF8"
            strokeOpacity="0.25"
            strokeWidth="1.5"
            strokeDasharray="12 78"
            className="origin-center animate-spin [animation-duration:18s]"
          />

          <g className="origin-center animate-spin [animation-duration:2.0s]">
            <circle
              cx="100"
              cy="100"
              r="84"
              fill="none"
              stroke="url(#tmoviesEnergyArc)"
              strokeWidth="3"
              strokeDasharray="90 200"
              strokeLinecap="round"
            />
            <circle cx="184" cy="100" r="3" fill="#38BDF8" filter="url(#cyanGlow)" />
          </g>

          <circle cx="100" cy="100" r="79" fill="none" stroke="#38BDF8" strokeOpacity="0.18" strokeWidth="0.75" />

          <g className="origin-center animate-spin [animation-duration:15s]">
            <text
              fill="#38BDF8"
              fontSize="9"
              fontWeight="800"
              letterSpacing="2.2"
              className="uppercase font-sans select-none"
              filter="url(#cyanGlow)"
            >
              <textPath href="#tmoviesCirclePath" startOffset="0%" textLength="439.8" lengthAdjust="spacing">
                ✦ TMOVIES.ONLINE ✦ TMOVIES.ONLINE
              </textPath>
            </text>
          </g>

          <circle cx="100" cy="100" r="60" fill="none" stroke="#38BDF8" strokeOpacity="0.2" strokeWidth="0.75" />
          <g className="origin-center animate-spin-reverse-fast">
            <circle
              cx="100"
              cy="100"
              r="54"
              fill="none"
              stroke="url(#tmoviesInnerGrad)"
              strokeWidth="1.5"
              strokeDasharray="25 60"
              strokeLinecap="round"
            />
          </g>
        </svg>

        <div className="relative w-12 h-12 sm:w-20 sm:h-20 rounded-full bg-gradient-to-br from-[#1b2230] via-[#111419] to-[#050607] border border-sky-400/45 flex flex-col items-center justify-center shadow-[0_0_32px_rgba(56,189,248,0.28)]">
          <div className="absolute inset-1 rounded-full bg-sky-400/10 animate-pulse pointer-events-none" />
          <div className="relative z-10 w-6 h-6 sm:w-10 sm:h-10 rounded-full bg-gradient-to-br from-sky-400/25 to-black/60 border border-sky-400/30 flex items-center justify-center">
            <Play className="w-3 h-3 sm:w-5 sm:h-5 text-sky-400 fill-sky-400 translate-x-0.5" />
          </div>
          <div className="relative z-10 hidden sm:flex items-end gap-1 mt-1.5 h-2.5">
            <span className="w-0.5 bg-sky-400 rounded-full animate-[soundWave_0.8s_ease-in-out_infinite]" />
            <span className="w-0.5 bg-sky-400 rounded-full animate-[soundWave_0.8s_ease-in-out_0.2s_infinite]" />
            <span className="w-0.5 bg-sky-400 rounded-full animate-[soundWave_0.8s_ease-in-out_0.4s_infinite]" />
            <span className="w-0.5 bg-sky-400 rounded-full animate-[soundWave_0.8s_ease-in-out_0.15s_infinite]" />
          </div>
        </div>
      </div>

      {title && (
        <div className="flex items-center gap-2 mb-2">
          <span className="w-2 h-2 rounded-full bg-sky-400 animate-pulse shadow-[0_0_8px_#38BDF8]" />
          <h3 className="text-xs sm:text-sm font-black text-white uppercase tracking-wider">{title}</h3>
        </div>
      )}

      {serverName && (
        <div className="mb-2">
          <span className="px-2.5 py-0.5 rounded-md bg-white/5 border border-white/10 text-[11px] font-mono text-sky-400">
            {serverName}
          </span>
        </div>
      )}

      {subtitle && (
        <div className="flex flex-wrap items-center justify-center gap-1.5 sm:gap-2 text-[10px] sm:text-xs text-slate-400 font-medium max-w-lg px-2">
          <span className="inline-flex items-center gap-1 text-slate-200">
            <span className="w-1.5 h-1.5 rounded-full bg-sky-400" />
            Fast HLS playback
          </span>
          <span className="text-slate-600">·</span>
          <span className="inline-flex items-center gap-1 text-slate-200">
            <span className="w-1.5 h-1.5 rounded-full bg-sky-400" />
            Subtitles
          </span>
          <span className="text-slate-600">·</span>
          <span className="inline-flex items-center gap-1 text-sky-400 font-semibold">
            <span className="w-1.5 h-1.5 rounded-full bg-sky-400" />
            Zero ads
          </span>
        </div>
      )}
    </div>
  );
};
