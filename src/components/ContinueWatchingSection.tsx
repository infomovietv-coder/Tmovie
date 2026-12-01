import React from 'react';
import { Link } from 'react-router-dom';
import { Play, X } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { buildWatchUrl, formatTimeSeconds, resolveImageUrl } from '../utils/media';

export const ContinueWatchingSection: React.FC = () => {
  const { continueWatching, removeContinueWatching } = useApp();
  if (continueWatching.length === 0) return null;

  return (
    <section className="max-w-[1280px] mx-auto px-4 sm:px-6 mt-10">
      <div className="flex items-center justify-between mb-4">
        <h2 className="font-display text-lg sm:text-xl font-bold text-white tracking-tight">
          Continue Watching
        </h2>
        <Link to="/profile" className="text-xs sm:text-sm font-medium text-slate-400 hover:text-sky-400 transition-colors">
          View history ›
        </Link>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        {continueWatching.slice(0, 8).map((item) => {
          const pct =
            item.duration_seconds > 0
              ? Math.min(100, Math.round((item.position_seconds / item.duration_seconds) * 100))
              : 15;
          const watchUrl = buildWatchUrl(
            item.media_type,
            item.media_id,
            item.season_number || 1,
            item.episode_number || 1
          );
          const thumb = resolveImageUrl(
            item.backdrop_path || item.poster_path,
            item.media_id,
            item.backdrop_path ? 'backdrop' : 'poster',
            'w500'
          );

          return (
            <div
              key={`${item.media_type}-${item.media_id}-${item.season_number}-${item.episode_number}`}
              className="group relative rounded-lg bg-[#111419] border border-white/8 overflow-hidden"
            >
              <Link to={watchUrl} className="block relative aspect-video bg-[#0B0D11]">
                <img
                  src={thumb}
                  alt={item.title}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-[#050607]/90 via-transparent to-transparent" />
                <div className="absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                  <span className="w-10 h-10 rounded-full bg-white text-slate-950 flex items-center justify-center shadow-lg">
                    <Play className="w-4 h-4 fill-current ml-0.5" />
                  </span>
                </div>
                <div className="absolute bottom-0 left-0 right-0 h-1 bg-white/15">
                  <div className="h-full bg-sky-400" style={{ width: `${pct}%` }} />
                </div>
              </Link>

              <button
                type="button"
                onClick={() => removeContinueWatching(item.media_type, item.media_id)}
                aria-label={`Remove ${item.title} from Continue Watching`}
                className="absolute top-2 right-2 w-7 h-7 rounded-md bg-[#050607]/80 border border-white/15 flex items-center justify-center text-slate-300 hover:text-white"
              >
                <X className="w-3.5 h-3.5" />
              </button>

              <div className="p-3">
                <Link to={watchUrl} className="block text-sm font-semibold text-white truncate hover:text-sky-400">
                  {item.title}
                </Link>
                <div className="mt-1 flex items-center justify-between text-xs text-slate-400 tabular-nums">
                  <span>
                    {item.media_type === 'tv'
                      ? `S${item.season_number || 1} E${item.episode_number || 1}`
                      : 'Movie'}
                  </span>
                  <span>
                    {formatTimeSeconds(item.position_seconds)} / {formatTimeSeconds(item.duration_seconds)}
                  </span>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
};
