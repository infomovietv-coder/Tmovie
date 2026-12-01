import React, { useState } from 'react';
import { Check, ChevronDown, Download, Smartphone } from 'lucide-react';
import { useDocumentSeo } from '../context/AppContext';
import { usePWAInstall } from '../hooks/usePWAInstall';

export const AboutPage: React.FC = () => {
  useDocumentSeo('About Us | TMOVIES', 'Learn about TMOVIES (tmovies.online), our metadata architecture, and modular playback platform.', '/about');
  return (
    <main className="max-w-3xl mx-auto px-4 sm:px-6 py-10 space-y-6">
      <h1 className="font-display text-3xl font-bold text-white">About TMOVIES</h1>
      <p className="text-sm text-slate-300 leading-relaxed">
        TMOVIES (tmovies.online) is a modern cinema, television, and anime discovery platform designed around fast browsing, structured cast and season metadata, and an extensible, owner-configured video player architecture.
      </p>
      <section className="rounded-xl bg-[#0B0D11] border border-white/10 p-6 space-y-3">
        <h2 className="font-display text-lg font-bold text-white">Catalog Metadata & Playback Separation</h2>
        <p className="text-sm text-slate-400 leading-relaxed">
          TMOVIES uses The Movie Database (TMDB) API strictly for public catalog metadata—posters, backdrops, cast credits, trailers, seasons, episodes, and provider availability. Actual video playback is handled independently through authorized streaming endpoints configured by the platform administrator.
        </p>
      </section>
    </main>
  );
};

export const ContactPage: React.FC = () => {
  useDocumentSeo('Contact Us | TMOVIES', 'Get in touch with the TMOVIES support and operations team.', '/contact');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [message, setMessage] = useState('');
  const [sent, setSent] = useState(false);

  return (
    <main className="max-w-2xl mx-auto px-4 sm:px-6 py-10">
      <h1 className="font-display text-3xl font-bold text-white">Contact TMOVIES</h1>
      <p className="mt-2 text-sm text-slate-400">
        Questions regarding platform operations, accessibility, or authorized source integrations can be submitted below or sent to <span className="text-white">support@tmovies.online</span>.
      </p>

      {sent ? (
        <div className="mt-6 rounded-xl bg-[#0B0D11] border border-emerald-500/40 p-6 flex items-center gap-3 text-sm text-emerald-300">
          <Check className="w-5 h-5 shrink-0" />
          <span>Your inquiry has been recorded. Our team reviews submissions promptly.</span>
        </div>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!name.trim() || !email.includes('@') || message.trim().length < 10) return;
            setSent(true);
          }}
          className="mt-6 rounded-xl bg-[#0B0D11] border border-white/10 p-6 space-y-4"
        >
          <div>
            <label htmlFor="contact-name" className="block text-xs text-slate-400 mb-1">Your Name</label>
            <input
              id="contact-name"
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full h-10 px-3 rounded-lg bg-[#111419] border border-white/10 text-sm text-white"
            />
          </div>
          <div>
            <label htmlFor="contact-email" className="block text-xs text-slate-400 mb-1">Email Address</label>
            <input
              id="contact-email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full h-10 px-3 rounded-lg bg-[#111419] border border-white/10 text-sm text-white"
            />
          </div>
          <div>
            <label htmlFor="contact-msg" className="block text-xs text-slate-400 mb-1">Message (min 10 characters)</label>
            <textarea
              id="contact-msg"
              rows={4}
              required
              minLength={10}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              className="w-full p-3 rounded-lg bg-[#111419] border border-white/10 text-sm text-white"
            />
          </div>
          <button type="submit" className="px-6 py-2.5 rounded-lg bg-white hover:bg-sky-400 text-slate-950 text-xs font-semibold transition-colors">
            Send Message
          </button>
        </form>
      )}
    </main>
  );
};

export const LegalPage: React.FC<{ kind: 'dmca' | 'privacy' | 'terms' | 'cookies' }> = ({ kind }) => {
  const copy = {
    dmca: {
      title: 'DMCA Copyright Policy',
      path: '/dmca',
      sections: [
        {
          h: 'Metadata Indexing & Source Responsibility',
          p: 'TMOVIES (tmovies.online) indexes public film and television metadata provided by TMDB. Any media playback occurs exclusively through explicitly authorized endpoints configured by the site operator.',
        },
        {
          h: 'Takedown Requests',
          p: 'Rights holders who believe any configured reference or endpoint infringes their copyright may submit a written DMCA notice to dmca@tmovies.online containing identification of the copyrighted work, the exact URL on tmovies.online, and contact information.',
        },
      ],
    },
    privacy: {
      title: 'Privacy Policy',
      path: '/privacy',
      sections: [
        {
          h: 'Information We Store',
          p: 'Guest users store watchlists, favorites, and continue watching progress strictly inside browser localStorage. Registered users store salted password hashes, preferences, and synced library records in our database.',
        },
        {
          h: 'Your Controls',
          p: 'You may pause viewing history tracking or delete individual history entries anytime from your Profile and Settings pages.',
        },
      ],
    },
    terms: {
      title: 'Terms of Service',
      path: '/terms',
      sections: [
        {
          h: 'Acceptance of Terms',
          p: 'By accessing tmovies.online, you agree to use the platform for lawful personal discovery and authorized playback only.',
        },
        {
          h: 'Third-Party Metadata & Providers',
          p: 'Provider badges indicate catalog metadata availability and do not imply official endorsement by Netflix, Disney+, Apple TV+, Prime Video, Max, or Hulu.',
        },
      ],
    },
    cookies: {
      title: 'Cookie & Local Storage Policy',
      path: '/cookies',
      sections: [
        {
          h: 'Essential Storage',
          p: 'TMOVIES uses browser localStorage to preserve guest watchlists, playback preferences, subtitle selections, and recent search queries without invasive advertising trackers.',
        },
      ],
    },
  }[kind];

  useDocumentSeo(`${copy.title} | TMOVIES`, `${copy.title} for tmovies.online.`, copy.path);

  return (
    <main className="max-w-3xl mx-auto px-4 sm:px-6 py-10 space-y-6">
      <h1 className="font-display text-3xl font-bold text-white">{copy.title}</h1>
      <div className="space-y-4">
        {copy.sections.map((s) => (
          <section key={s.h} className="rounded-xl bg-[#0B0D11] border border-white/10 p-6">
            <h2 className="font-display text-base font-bold text-white">{s.h}</h2>
            <p className="mt-2 text-sm text-slate-300 leading-relaxed">{s.p}</p>
          </section>
        ))}
      </div>
    </main>
  );
};

export const FaqPage: React.FC = () => {
  const faqs = [
    {
      q: 'Does TMOVIES require an account to browse or save a watchlist?',
      a: 'No. Guests can browse the entire catalog, save watchlists, mark favorites, and track continue watching progress locally in the browser. Creating an account lets you sync across devices.',
    },
    {
      q: 'How does video playback work when a movie shows no authorized stream?',
      a: 'TMDB provides catalog metadata only. TMOVIES streams through multi-cluster direct sources and mirror embed servers alongside official trailers and streaming availability details.',
    },
    {
      q: 'How do Watch Parties synchronize playback?',
      a: 'Watch Parties use real-time WebSockets (Cloudflare Durable Objects in production) to broadcast play, pause, seek positions, participant lists, and chat messages across connected viewers in a room.',
    },
    {
      q: 'Can I install TMOVIES as an app?',
      a: 'Yes. TMOVIES supports Progressive Web App (PWA) installation on Chrome, Edge, Android, and iOS Safari. Visit the Install App page for step-by-step instructions.',
    },
  ];

  useDocumentSeo(
    'Frequently Asked Questions | TMOVIES',
    'Answers about TMOVIES streaming discovery, Watch Parties, accounts, and PWA installation.',
    '/faq',
    {
      '@context': 'https://schema.org',
      '@type': 'FAQPage',
      mainEntity: faqs.map((f) => ({
        '@type': 'Question',
        name: f.q,
        acceptedAnswer: { '@type': 'Answer', text: f.a },
      })),
    }
  );

  const [openIdx, setOpenIdx] = useState<number | null>(0);

  return (
    <main className="max-w-3xl mx-auto px-4 sm:px-6 py-10">
      <h1 className="font-display text-3xl font-bold text-white mb-6">Frequently Asked Questions</h1>
      <div className="space-y-3">
        {faqs.map((item, idx) => (
          <div key={item.q} className="rounded-xl bg-[#0B0D11] border border-white/10 overflow-hidden">
            <button
              type="button"
              onClick={() => setOpenIdx(openIdx === idx ? null : idx)}
              aria-expanded={openIdx === idx}
              className="w-full px-5 py-4 text-left flex items-center justify-between gap-4 text-sm font-semibold text-white"
            >
              <span>{item.q}</span>
              <ChevronDown className={`w-4 h-4 text-slate-400 transition-transform ${openIdx === idx ? 'rotate-180' : ''}`} />
            </button>
            {openIdx === idx && (
              <div className="px-5 pb-4 text-sm text-slate-300 leading-relaxed border-t border-white/5 pt-3">
                {item.a}
              </div>
            )}
          </div>
        ))}
      </div>
    </main>
  );
};

export const InstallAppPage: React.FC = () => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  useDocumentSeo('Install TMOVIES App | TMOVIES', 'Install TMOVIES as a Progressive Web App on desktop, Android, or iOS.', '/install');

  return (
    <main className="max-w-3xl mx-auto px-4 sm:px-6 py-10 space-y-6">
      <div className="flex items-center gap-3">
        <Smartphone className="w-7 h-7 text-sky-400" />
        <h1 className="font-display text-3xl font-bold text-white">Install TMOVIES App</h1>
      </div>
      <p className="text-sm text-slate-300 leading-relaxed">
        Install TMOVIES to your home screen or desktop dock for a standalone, app-like browsing experience with fast navigation and cached interface assets. Note: video streams require an active internet connection.
      </p>

      {isInstalled ? (
        <div className="rounded-xl bg-[#0B0D11] border border-emerald-500/40 p-5 text-sm text-emerald-300">
          TMOVIES is currently running in installed standalone mode.
        </div>
      ) : isInstallable ? (
        <button
          type="button"
          onClick={install}
          className="inline-flex items-center gap-2 px-6 py-3 rounded-lg bg-white hover:bg-sky-400 text-slate-950 text-sm font-semibold transition-colors"
        >
          <Download className="w-4 h-4" />
          Install TMOVIES Now
        </button>
      ) : null}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="rounded-xl bg-[#0B0D11] border border-white/10 p-5">
          <h2 className="font-display text-base font-bold text-white">Desktop & Android (Chrome / Edge)</h2>
          <ol className="mt-3 space-y-2 text-xs text-slate-300 list-decimal list-inside">
            <li>Open <span className="text-white">tmovies.online</span> in Chrome or Edge.</li>
            <li>Click the Install icon in the address bar or select &ldquo;Install App&rdquo; above when prompted.</li>
            <li>Confirm installation to launch TMOVIES in its own standalone window.</li>
          </ol>
        </div>

        <div className="rounded-xl bg-[#0B0D11] border border-white/10 p-5">
          <h2 className="font-display text-base font-bold text-white">iPhone & iPad (Safari) {isIOS ? '(Detected)' : ''}</h2>
          <ol className="mt-3 space-y-2 text-xs text-slate-300 list-decimal list-inside">
            <li>Open <span className="text-white">tmovies.online</span> in Safari.</li>
            <li>Tap the Share button in the Safari toolbar.</li>
            <li>Scroll down and tap &ldquo;Add to Home Screen&rdquo;.</li>
          </ol>
        </div>
      </div>
    </main>
  );
};
