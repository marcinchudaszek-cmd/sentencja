import { useEffect, useState } from 'react'
import { motion } from 'motion/react'
import { Capacitor } from '@capacitor/core'
import { App as CapApp } from '@capacitor/app'
import {
  AppUpdate,
  AppUpdateAvailability,
  FlexibleUpdateInstallStatus,
} from '@capawesome/capacitor-app-update'
import { Icon } from './Icon'
import { pendingChangelog, markVersionSeen, type ChangelogEntry } from '../lib/changelog'

const appVersion = __APP_VERSION__

// „Później” chowa propozycję danej wersji na 2 dni.
const SNOOZE_KEY = 'sentencja.updateSnooze'
const SNOOZE_MS = 2 * 24 * 3600 * 1000

function snoozed(code: string | undefined): boolean {
  try {
    const s = JSON.parse(localStorage.getItem(SNOOZE_KEY) || 'null') as { code?: string; until?: number } | null
    return !!s && s.code === code && (s.until ?? 0) > Date.now()
  } catch {
    return false
  }
}
function snooze(code: string | undefined) {
  try {
    localStorage.setItem(SNOOZE_KEY, JSON.stringify({ code, until: Date.now() + SNOOZE_MS }))
  } catch {
    /* bez pamięci */
  }
}

type Offer =
  | { state: 'available'; version?: string; code?: string; flexible: boolean }
  | { state: 'downloading'; percent: number | null }
  | { state: 'ready' }

const primary =
  'press focus-ring shrink-0 rounded-full bg-gradient-to-br from-violet-500 via-fuchsia-500 to-cyan-400 px-3.5 py-1.5 text-[13px] font-medium text-white'

/**
 * Aktualizacje z Google Play (In-App Updates) + okienko „Co nowego” po aktualizacji.
 * Sprawdza Play przy starcie i przy powrocie do aplikacji; działa tylko w instalacji ze Sklepu Play.
 */
export function UpdatePrompt() {
  const [offer, setOffer] = useState<Offer | null>(null)
  const [news, setNews] = useState<ChangelogEntry[]>([])

  // Co nowego — raz po zmianie wersji.
  useEffect(() => {
    setNews(pendingChangelog(appVersion))
  }, [])

  useEffect(() => {
    if (Capacitor.getPlatform() !== 'android') return
    let alive = true

    const check = async () => {
      try {
        const info = await AppUpdate.getAppUpdateInfo()
        if (!alive) return
        if (info.installStatus === FlexibleUpdateInstallStatus.DOWNLOADED) {
          setOffer({ state: 'ready' })
          return
        }
        if (info.updateAvailability === AppUpdateAvailability.UPDATE_AVAILABLE && !snoozed(info.availableVersionCode)) {
          setOffer(
            (cur) =>
              cur ?? {
                state: 'available',
                version: info.availableVersionName,
                code: info.availableVersionCode,
                flexible: info.flexibleUpdateAllowed !== false,
              },
          )
        }
      } catch {
        /* aplikacja spoza Sklepu Play albo brak sieci — po cichu */
      }
    }

    const progress = AppUpdate.addListener('onFlexibleUpdateStateChange', (s) => {
      if (s.installStatus === FlexibleUpdateInstallStatus.DOWNLOADED) setOffer({ state: 'ready' })
      else if (s.installStatus === FlexibleUpdateInstallStatus.DOWNLOADING) {
        const pct = s.totalBytesToDownload
          ? Math.round(((s.bytesDownloaded ?? 0) / s.totalBytesToDownload) * 100)
          : null
        setOffer({ state: 'downloading', percent: pct })
      } else if (
        s.installStatus === FlexibleUpdateInstallStatus.FAILED ||
        s.installStatus === FlexibleUpdateInstallStatus.CANCELED
      ) {
        setOffer(null)
      }
    })
    const resume = CapApp.addListener('resume', () => void check())
    const timer = setTimeout(() => void check(), 2500) // po starcie, żeby nie spowalniać otwarcia

    return () => {
      alive = false
      clearTimeout(timer)
      void progress.then((h) => h.remove())
      void resume.then((h) => h.remove())
    }
  }, [])

  const startUpdate = async () => {
    if (offer?.state !== 'available') return
    try {
      if (offer.flexible) {
        setOffer({ state: 'downloading', percent: null })
        await AppUpdate.startFlexibleUpdate()
      } else {
        setOffer(null)
        await AppUpdate.performImmediateUpdate()
      }
    } catch {
      setOffer(null)
      try {
        await AppUpdate.openAppStore()
      } catch {
        /* brak Sklepu Play */
      }
    }
  }

  const closeNews = () => {
    markVersionSeen(appVersion)
    setNews([])
  }

  // Systemowy „wstecz” zamyka okienko (słuchacz tylko na czas jego otwarcia,
  // potem Android znów cofa po swojemu)
  const newsOpen = news.length > 0
  useEffect(() => {
    if (!newsOpen || !Capacitor.isNativePlatform()) return
    const h = CapApp.addListener('backButton', () => closeNews())
    return () => void h.then((x) => x.remove())
  }, [newsOpen]) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <>
      {offer && (
        <div className="fixed inset-x-3 bottom-[calc(5.8rem+var(--sa-bottom))] z-[45] mx-auto max-w-md md:bottom-6">
          <div className="nav-surface flex items-center gap-3 rounded-[1.4rem] px-4 py-3 shadow-[var(--shadow)]">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-gradient-to-br from-violet-500 via-fuchsia-500 to-cyan-400 text-white">
              <Icon name={offer.state === 'ready' ? 'sparkles' : 'download'} size={17} />
            </span>
            <div className="min-w-0 flex-1">
              {offer.state === 'available' && (
                <>
                  <div className="text-[13.5px] font-medium text-ink">
                    Dostępna nowa wersja{offer.version ? ` ${offer.version}` : ''}
                  </div>
                  <div className="text-[11.5px] text-muted">Zaktualizuj, żeby mieć nowe cytaty i poprawki</div>
                </>
              )}
              {offer.state === 'downloading' && (
                <>
                  <div className="text-[13.5px] font-medium text-ink">
                    Pobieranie aktualizacji{offer.percent !== null ? ` — ${offer.percent}%` : '…'}
                  </div>
                  <div className="text-[11.5px] text-muted">Możesz dalej korzystać z aplikacji</div>
                </>
              )}
              {offer.state === 'ready' && (
                <>
                  <div className="text-[13.5px] font-medium text-ink">Aktualizacja pobrana</div>
                  <div className="text-[11.5px] text-muted">Uruchom ponownie, żeby ją zainstalować</div>
                </>
              )}
            </div>
            {offer.state === 'available' && (
              <>
                <button onClick={() => void startUpdate()} className={primary}>
                  Aktualizuj
                </button>
                <button
                  onClick={() => {
                    snooze(offer.code)
                    setOffer(null)
                  }}
                  className="press focus-ring grid h-7 w-7 shrink-0 place-items-center rounded-full bg-[var(--surface-2)] text-muted"
                  aria-label="Później"
                >
                  <Icon name="close" size={14} />
                </button>
              </>
            )}
            {offer.state === 'ready' && (
              <button onClick={() => void AppUpdate.completeFlexibleUpdate()} className={primary}>
                Uruchom ponownie
              </button>
            )}
          </div>
        </div>
      )}

      {newsOpen && (
        <div className="fixed inset-0 z-50 flex items-end justify-center md:items-center">
          <button aria-label="Zamknij" onClick={closeNews} className="absolute inset-0 bg-black/55 backdrop-blur-sm" />
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-labelledby="co-nowego-tytul"
            initial={{ y: 40, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            transition={{ type: 'spring', stiffness: 380, damping: 34 }}
            className="relative max-h-[80dvh] w-full max-w-md overflow-y-auto rounded-t-[1.8rem] bg-[var(--bg)] p-5 pb-[max(1.25rem,var(--sa-bottom))] shadow-[var(--shadow)] ring-1 ring-[var(--border-strong)] md:rounded-[1.8rem]"
          >
            <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-[var(--border-strong)] md:hidden" />
            <div className="mb-4 flex items-center gap-3">
              <span className="grid h-11 w-11 place-items-center rounded-xl bg-gradient-to-br from-violet-500 via-fuchsia-500 to-cyan-400 text-white shadow-lg shadow-violet-900/30">
                <Icon name="sparkles" size={20} />
              </span>
              <div>
                <h2 id="co-nowego-tytul" className="text-[16px] font-semibold tracking-tight text-ink">
                  Co nowego w Sentencji
                </h2>
                <p className="text-[11.5px] text-faint">wersja {appVersion}</p>
              </div>
            </div>
            {news.map((e) => (
              <div key={e.version} className="mb-4 last:mb-2">
                {news.length > 1 && (
                  <div className="mb-1.5 text-[11px] font-medium uppercase tracking-[0.14em] text-accent">
                    wersja {e.version}
                  </div>
                )}
                <ul className="space-y-1.5">
                  {e.items.map((it) => (
                    <li key={it} className="flex gap-2 text-[13.5px] leading-relaxed text-muted">
                      <span className="text-accent">•</span>
                      <span>{it}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
            <button
              onClick={closeNews}
              className="press focus-ring mt-3 w-full rounded-2xl bg-gradient-to-br from-violet-500 via-fuchsia-500 to-cyan-400 py-3 text-[14px] font-medium text-white"
            >
              Super, dzięki!
            </button>
          </motion.div>
        </div>
      )}
    </>
  )
}
