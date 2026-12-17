// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * AppDetailPage — an app's own page inside MnemoHub, laid out like a store
 * page: hero (icon, name, developer, launch), an at-a-glance strip (rating,
 * version, category, price), the screenshots, the long text, ratings &
 * reviews, and the facts. An unrated app invites the first vote.
 *
 * The prose and screenshots come from mnemosyne-os.io (`/hub-apps.json`, read in
 * main — see main/hub/sitePages), the same text the site's /hub page shows.
 * Three honest outcomes, never a blank page:
 *  - the site has a page → its text and photos;
 *  - the site has none for this app → the catalog's description, said plainly;
 *  - the site could not be read → the catalog's description AND the reason.
 * A text shown in another language than the reader's says so.
 *
 * The « Video » section (Tony, 2026-12-08: « une section lancer vidéo pour
 * promouvoir une app ») plays the app's video over the page: the site's
 * `video` first, so it shows before the app is installed, else the installed
 * manifest's `tutorialVideo`. Neither, no section.
 */
import { useCallback, useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react';
import { AppWindow, ArrowLeft, ChevronLeft, ChevronRight, ExternalLink, LayoutDashboard, X } from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import { appCategories, localizedDescription, type AppItem } from './appCatalog';
import { HUB_CTA } from './hubStyles';
import { useIconTint } from './iconTint';
import { findSitePage, formatAverage, pickCopy, richSegments, type SitePage } from './appPageModel';
import { AppReviewsSection } from './AppReviewsSection';
import { ServerGrantRow } from './ServerGrantRow';
import { PlayIcon, TutorialVideoOverlay } from '../CartridgeTutorialVideo';
import { useTutorialVideo } from '../useTutorialVideo';
import { languageName, tutorialVideoFromManifest } from '../../../../../shared/plugins/cartridgeTutorialVideo';

/** Renderer-side ceiling over main's own 15 s (rule 9). */
const CALL_TIMEOUT_MS = 20_000;

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const id = setTimeout(() => reject(new Error('FETCH_TIMEOUT')), ms);
    p.then(v => { clearTimeout(id); resolve(v); }, e => { clearTimeout(id); reject(e); });
  });
}

type PagesState =
  | { kind: 'loading' }
  | { kind: 'error'; error: string }
  | { kind: 'ready'; pages: SitePage[]; hubUrl: string };

/**
 * One read of the site's pages per session, shared by every page opened.
 * A failure is forgotten, so the next open tries again.
 */
let pagesRequest: Promise<{ pages: SitePage[]; hubUrl: string }> | null = null;
function loadSitePages(): Promise<{ pages: SitePage[]; hubUrl: string }> {
  if (!pagesRequest) {
    pagesRequest = withTimeout(window.mnemo.catalog.sitePages(), CALL_TIMEOUT_MS).then(res => {
      if (!res?.success || !res.data) throw new Error(res?.error ?? 'SITE_PAGES_FAILED');
      return { pages: res.data.pages, hubUrl: res.data.hubUrl };
    });
    pagesRequest.catch(() => { pagesRequest = null; });
  }
  return pagesRequest;
}

type ShotState = { kind: 'loading' } | { kind: 'error'; error: string } | { kind: 'ready'; src: string };

/** One screenshot, read through main (the renderer loads no remote image). */
function useShot(url: string): ShotState {
  const [state, setState] = useState<ShotState>({ kind: 'loading' });
  useEffect(() => {
    let alive = true;
    setState({ kind: 'loading' });
    withTimeout(window.mnemo.catalog.siteShot(url), CALL_TIMEOUT_MS)
      .then(res => {
        if (!alive) return;
        setState(res?.success && res.data ? { kind: 'ready', src: res.data } : { kind: 'error', error: res?.error ?? 'SHOT_FAILED' });
      })
      .catch((err: unknown) => {
        if (alive) setState({ kind: 'error', error: err instanceof Error ? err.message : String(err) });
      });
    return () => { alive = false; };
  }, [url]);
  return state;
}

function Shot({ url, alt, onOpen, large = false }: { url: string; alt: string; onOpen?: () => void; large?: boolean }) {
  const { t } = useI18n();
  const shot = useShot(url);
  const box = large
    ? { maxWidth: '100%', maxHeight: '100%' }
    : { height: '220px', width: 'auto', maxWidth: '420px' };
  if (shot.kind === 'ready') {
    const img = <img src={shot.src} alt={alt} style={{ ...box, display: 'block', borderRadius: '10px', objectFit: 'contain' }} />;
    return onOpen
      ? <button className="hub-action-btn" onClick={onOpen} title={alt} style={{ padding: 0, border: '1px solid var(--border-subtle)', borderRadius: '11px', background: 'var(--bg-surface)', cursor: 'zoom-in', flexShrink: 0, outline: 'none' }}>{img}</button>
      : img;
  }
  return (
    <div title={shot.kind === 'error' ? shot.error : undefined} style={{
      height: large ? '200px' : '220px', width: large ? '320px' : '330px', flexShrink: 0, borderRadius: '11px',
      border: '1px solid var(--border-subtle)', background: 'var(--bg-surface)',
      display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '12px', textAlign: 'center',
      fontSize: '0.75rem', color: 'var(--text-muted)',
    }}>
      {shot.kind === 'loading'
        ? <span style={{ width: '14px', height: '14px', borderRadius: '50%', border: '2px solid var(--text-secondary)', borderTopColor: 'transparent', animation: 'spin 1s linear infinite' }} />
        : `${t('hub.detail.shotFailed')} (${shot.error})`}
    </div>
  );
}

interface AppDetailPageProps {
  app: AppItem;
  licensed: boolean | null;
  running: boolean;
  onBack: () => void;
  onInstall: (app: AppItem) => void;
  onUpdate: (app: AppItem) => void;
  onLaunchWindow: (app: AppItem) => void;
  onRunWidget: (app: AppItem) => void;
  onLocked: (app: AppItem) => void;
  /** Opens the rating dialog. Absent for an app the gate does not rate (outside the signed catalog). */
  onRate?: (app: AppItem, stars?: number) => void;
  /** Open scrolled to the reviews (the card's rating was pressed). */
  focusReviews?: boolean;
}

export function AppDetailPage({ app, licensed, running, onBack, onInstall, onUpdate, onLaunchWindow, onRunWidget, onLocked, onRate, focusReviews = false }: AppDetailPageProps) {
  const { t, lang } = useI18n();
  const tint = useIconTint(app.iconUrl, app.icon);
  const [pages, setPages] = useState<PagesState>({ kind: 'loading' });
  const [zoom, setZoom] = useState<number | null>(null);
  const [videoOpen, setVideoOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  /** Every category it is filed under: an app can sit in several. */
  const categoriesLabel = appCategories(app).map(c => t(`hub.cat.${c.toLowerCase()}`)).join(' · ');

  useEffect(() => {
    let alive = true;
    loadSitePages()
      .then(d => { if (alive) setPages({ kind: 'ready', ...d }); })
      .catch((err: unknown) => {
        const error = err instanceof Error ? err.message : String(err);
        console.warn('[MnemoHub] site pages unreadable:', error);
        if (alive) setPages({ kind: 'error', error });
      });
    return () => { alive = false; };
  }, []);

  useEffect(() => { rootRef.current?.focus(); }, []);

  // Pressing « 1 avis » on a card lands here, on the reviews. Scrolled again
  // once the site copy above them has painted, since that moves them down.
  const reviewsRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (focusReviews) reviewsRef.current?.scrollIntoView?.({ block: 'start' });
  }, [focusReviews, pages.kind]);

  const page = pages.kind === 'ready' ? findSitePage(pages.pages, app.id) : null;
  const picked = page ? pickCopy(page.copy, lang) : null;
  const shots = page?.shots ?? [];
  const shotAlt = (i: number) => {
    const alt = shots[i]?.alt;
    return (alt && (alt[lang as 'en' | 'fr' | 'es'] ?? alt.en)) ?? app.displayName;
  };
  const installedVideo = useTutorialVideo(app.id, lang, app.status === 'installed' ? 1 : 0);
  const video = (page?.video ? tutorialVideoFromManifest({ tutorialVideo: page.video }, lang) : null) ?? installedVideo;
  const repo = repoOf(page, app);

  // Escape closes the zoomed photo first, then the page; arrows walk the photos.
  const onKey = useCallback((e: KeyboardEvent) => {
    detailKey(e, { videoOpen, zoom, count: shots.length, setVideoOpen, setZoom, onBack });
  }, [zoom, shots.length, onBack, videoOpen]);

  const facts = pageFacts(app, licensed, t);

  return (
    <div
      ref={rootRef}
      role="dialog"
      aria-modal="true"
      aria-label={app.displayName}
      tabIndex={-1}
      onKeyDown={onKey}
      style={{ position: 'absolute', inset: 0, zIndex: 30, background: 'var(--bg-panel)', display: 'flex', flexDirection: 'column', outline: 'none' }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: '10px', padding: '10px 20px', borderBottom: '1px solid var(--border-subtle)', flexShrink: 0 }}>
        <button className="hub-action-btn" onClick={onBack} style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', background: 'transparent', border: 'none', color: 'var(--text-secondary)', fontSize: '0.82rem', cursor: 'pointer', outline: 'none', padding: '4px 6px' }}>
          <ArrowLeft size={16} strokeWidth={1.8} aria-hidden="true" /> {t('hub.detail.back')}
        </button>
      </div>

      <div style={{ flex: 1, overflowY: 'auto' }}>
        <div style={{ maxWidth: '1080px', margin: '0 auto' }}>
          <DetailHero app={app} tint={tint} picked={picked} facts={facts} running={running} onInstall={onInstall} onUpdate={onUpdate} onLaunchWindow={onLaunchWindow} onRunWidget={onRunWidget} onLocked={onLocked} t={t} />
          <InfoStrip app={app} facts={facts} categoriesLabel={categoriesLabel} lang={lang} onRate={onRate} t={t} />

          {/* Video — the app shown in motion, before it is installed. */}
          {video && <VideoSection video={video} lang={lang} onOpen={() => setVideoOpen(true)} t={t} />}

          {/* Screenshots */}
          {shots.length > 0 && (
            <div style={{ display: 'flex', gap: '14px', overflowX: 'auto', padding: '24px 32px 8px' }}>
              {shots.map((s, i) => <Shot key={s.src} url={s.src} alt={shotAlt(i)} onOpen={() => setZoom(i)} />)}
            </div>
          )}

          <AboutSection app={app} pages={pages} picked={picked} lang={lang} t={t} />

          <div ref={reviewsRef}>
            {onRate && <AppReviewsSection app={app} onRate={onRate} />}
          </div>

          <InformationSection app={app} facts={facts} categoriesLabel={categoriesLabel} repo={repo} hubUrl={pages.kind === 'ready' && page ? pages.hubUrl : null} t={t} />
        </div>
      </div>

      {video && videoOpen && <TutorialVideoOverlay video={video} onClose={() => setVideoOpen(false)} zIndex={5} />}

      {/* A photo, large. Escape or ✕ closes; arrows walk the set. */}
      {zoom !== null && shots[zoom] && <ZoomedShot shot={shots[zoom]} shots={shots} zoom={zoom} setZoom={setZoom} shotAlt={shotAlt} t={t} />}
    </div>
  );
}

type Translate = ReturnType<typeof useI18n>['t'];
type Picked = ReturnType<typeof pickCopy>;
type ShotList = NonNullable<SitePage['shots']>;

/** The page's derived facts about the app: what its strip, hero and facts list say. */
interface PageFacts {
  prefersCanvas: boolean;
  locked: boolean;
  rated: boolean;
  shownVersion: string | undefined;
  target: string;
  price: string;
}

function pageFacts(app: AppItem, licensed: boolean | null, t: Translate): PageFacts {
  return {
    prefersCanvas: app.type !== 'standalone',
    locked: !!app.requiresLicense && licensed === false,
    rated: typeof app.rating === 'number' && !!app.ratingCount,
    shownVersion: app.installedVersion || app.version,
    target: t(app.type === 'standalone' ? 'hub.target.standalone' : app.type === 'both' ? 'hub.target.hybrid' : 'hub.target.widget'),
    price: app.offCatalog ? t('hub.offCatalog.badge') : app.requiresLicense ? t('hub.premium') : t('hub.badge.free'),
  };
}

/** The source link: the site's own, else the catalog's https repository. */
function repoOf(page: SitePage | null, app: AppItem): string | undefined {
  return page?.repo ?? (app.gitUrl && /^https:\/\//.test(app.gitUrl) ? app.gitUrl.replace(/\.git$/, '') : undefined);
}

/** Escape closes the video, then the zoomed photo, then the page; arrows walk the photos. */
function detailKey(e: KeyboardEvent, s: {
  videoOpen: boolean;
  zoom: number | null;
  count: number;
  setVideoOpen: (open: boolean) => void;
  setZoom: (zoom: number | null) => void;
  onBack: () => void;
}): void {
  if (e.key === 'Escape') { e.stopPropagation(); if (s.videoOpen) s.setVideoOpen(false); else if (s.zoom !== null) s.setZoom(null); else s.onBack(); return; }
  if (s.zoom === null || s.count < 2) return;
  if (e.key === 'ArrowRight') s.setZoom((s.zoom + 1) % s.count);
  if (e.key === 'ArrowLeft') s.setZoom((s.zoom - 1 + s.count) % s.count);
}

function openUrl(url: string): void {
  void window.mnemo.openExternal(url).then(res => {
    if (!res?.success) console.warn('[MnemoHub] could not open', url, res?.error);
  });
}

const pillBase = { borderRadius: '999px', padding: '10px 26px', fontSize: '0.9rem', fontWeight: 600, cursor: 'pointer', outline: 'none', display: 'inline-flex', alignItems: 'center', gap: '8px' } as const;

/** The one big action: get, licence, installing, update, or run. */
function primaryAction(app: AppItem, facts: PageFacts, running: boolean, h: Pick<AppDetailPageProps, 'onInstall' | 'onUpdate' | 'onLaunchWindow' | 'onRunWidget' | 'onLocked'>, t: Translate): ReactNode {
  const { prefersCanvas } = facts;
  if (app.status === 'available') {
    return facts.locked
      ? <button className="hub-action-btn" onClick={() => h.onLocked(app)} style={{ ...pillBase, background: 'color-mix(in srgb, var(--hub-accent) 10%, transparent)', border: '1px solid color-mix(in srgb, var(--hub-accent) 35%, transparent)', color: 'var(--hub-accent)' }}>🔒 {t('hub.licenseRequired')}</button>
      : <button className="hub-action-btn" onClick={() => h.onInstall(app)} style={{ ...pillBase, ...HUB_CTA, border: 'none' }}>{app.offCatalog ? t('hub.offCatalog.get') : t('hub.getApp')}</button>;
  } else if (app.status === 'installing') {
    return <span style={{ ...pillBase, cursor: 'default', background: 'var(--bg-surface-hover)', border: '1px solid var(--border-subtle)', color: 'var(--text-secondary)' }}>{t('hub.cloning')}</span>;
  } else if (app.updateAvailable) {
    return <button className="hub-action-btn" onClick={() => h.onUpdate(app)} style={{ ...pillBase, ...HUB_CTA, border: 'none' }}>↑ {t('hub.update.action')} v{app.version}</button>;
  }
  return (
    <button className="hub-action-btn" onClick={() => (prefersCanvas ? h.onRunWidget(app) : h.onLaunchWindow(app))}
      style={running
        ? { ...pillBase, background: 'color-mix(in srgb, var(--hub-green) 16%, transparent)', border: '1px solid color-mix(in srgb, var(--hub-green) 45%, transparent)', color: 'var(--hub-green)' }
        : { ...pillBase, ...HUB_CTA, border: 'none' }}>
      {prefersCanvas ? <LayoutDashboard size={16} strokeWidth={1.8} aria-hidden="true" /> : <AppWindow size={16} strokeWidth={1.8} aria-hidden="true" />}
      {running ? t('hub.alreadyRunning') : prefersCanvas ? t('hub.runOnCanvas') : t('hub.launchApp')}
    </button>
  );
}

function ghostBtn(label: string, icon: ReactNode, onClick: () => void) {
  return (
    <button className="hub-action-btn" onClick={onClick} title={label} style={{ ...pillBase, fontWeight: 500, padding: '9px 16px', fontSize: '0.8rem', background: 'transparent', border: '1px solid var(--border-subtle)', color: 'var(--text-secondary)' }}>
      {icon}{label}
    </button>
  );
}

/** Hero — the icon's colour washes the head of the page. */
function DetailHero({ app, tint, picked, facts, running, onInstall, onUpdate, onLaunchWindow, onRunWidget, onLocked, t }: {
  app: AppItem;
  tint: string | null;
  picked: Picked;
  facts: PageFacts;
  running: boolean;
  onInstall: (app: AppItem) => void;
  onUpdate: (app: AppItem) => void;
  onLaunchWindow: (app: AppItem) => void;
  onRunWidget: (app: AppItem) => void;
  onLocked: (app: AppItem) => void;
  t: Translate;
}) {
  const primary = primaryAction(app, facts, running, { onInstall, onUpdate, onLaunchWindow, onRunWidget, onLocked }, t);
  return (
          <div style={{
            padding: '36px 32px 26px', display: 'flex', gap: '28px', alignItems: 'center', flexWrap: 'wrap',
            background: tint ? `radial-gradient(120% 140% at 0% 0%, color-mix(in srgb, ${tint} 24%, transparent), transparent 70%)` : undefined,
          }}>
            <div style={{
              width: '128px', height: '128px', borderRadius: '28px', flexShrink: 0, overflow: 'hidden',
              display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '4rem',
              background: tint ? `color-mix(in srgb, ${tint} 12%, var(--bg-surface))` : 'var(--bg-surface)',
              border: '1px solid var(--border-subtle)',
              boxShadow: '0 12px 40px color-mix(in srgb, var(--bg-primary, #000) 40%, transparent)',
            }}>
              {app.iconUrl ? <img src={app.iconUrl} width={88} height={88} alt="" aria-hidden="true" style={{ objectFit: 'contain' }} /> : app.icon}
            </div>
            <div style={{ flex: 1, minWidth: '240px' }}>
              <h2 style={{ margin: 0, fontSize: '2rem', fontWeight: 700, letterSpacing: '-0.01em', color: 'var(--text-primary)' }}>{app.displayName}</h2>
              <div style={{ fontSize: '0.92rem', color: 'var(--hub-accent)', marginTop: '4px', fontWeight: 500 }}>{app.developer}</div>
              {picked && (
                <p style={{ margin: '10px 0 0', fontSize: '1.02rem', color: 'var(--text-secondary)', lineHeight: 1.45, maxWidth: '620px' }}>{picked.copy.tag}</p>
              )}
              <div style={{ display: 'flex', gap: '10px', marginTop: '18px', flexWrap: 'wrap', alignItems: 'center' }}>
                {primary}
                {app.status === 'installed' && app.type === 'both' && !app.updateAvailable && ghostBtn(t('hub.launchApp'), <AppWindow size={15} strokeWidth={1.8} aria-hidden="true" />, () => onLaunchWindow(app))}
              </div>
            </div>
          </div>
  );
}

/** One cell of the info strip: a small label, a big value, a quiet line under it. */
function cell(label: string, value: ReactNode, sub: ReactNode, title?: string) {
  return (
    <div key={label} title={title} style={{ flex: '1 1 0', minWidth: '110px', padding: '4px 18px', borderLeft: '1px solid var(--border-subtle)', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '4px', textAlign: 'center' }}>
      <span style={{ fontSize: '0.66rem', textTransform: 'uppercase', letterSpacing: '0.07em', color: 'var(--text-muted)' }}>{label}</span>
      <span style={{ fontSize: '1.15rem', fontWeight: 700, color: 'var(--text-primary)', whiteSpace: 'nowrap' }}>{value}</span>
      <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: '100%' }}>{sub}</span>
    </div>
  );
}

/** Info strip — the store's at-a-glance line. */
function InfoStrip({ app, facts, categoriesLabel, lang, onRate, t }: {
  app: AppItem;
  facts: PageFacts;
  categoriesLabel: string;
  lang: string;
  onRate?: (app: AppItem, stars?: number) => void;
  t: Translate;
}) {
  const { rated, shownVersion } = facts;
  return (
          <div style={{ display: 'flex', flexWrap: 'wrap', margin: '0 32px', padding: '14px 0', borderTop: '1px solid var(--border-subtle)', borderBottom: '1px solid var(--border-subtle)', rowGap: '12px' }}>
            {cell(
              t('hub.detail.cellRating'),
              rated ? <>{formatAverage(app.rating as number, lang)} <span style={{ color: 'var(--hub-amber)', fontSize: '0.95rem' }}>★</span></> : '—',
              rated
                ? (app.ratingCount === 1 ? t('hub.rate.oneRating') : `${app.ratingCount} ${t('hub.ratings')}`)
                // Unrated: the cell itself invites the first vote.
                : onRate
                  ? <button className="hub-action-btn" onClick={() => onRate(app)} style={{ background: 'transparent', border: 'none', padding: 0, color: 'var(--hub-accent)', cursor: 'pointer', outline: 'none', fontSize: 'inherit', fontWeight: 600 }}>{t('hub.detail.rateNow')}</button>
                  : t('hub.detail.noRating'),
            )}
            {cell(
              t('hub.detail.cellVersion'),
              shownVersion ? shownVersion : '—',
              app.updateAvailable ? t('hub.detail.updateTo', { v: app.version }) : app.status === 'installed' ? t('hub.detail.installed') : t('hub.detail.latest'),
            )}
            {cell(t('hub.detail.cellCategory'), categoriesLabel, facts.target)}
            {cell(t('hub.detail.cellPrice'), facts.price, app.requiresLicense ? t('hub.detail.withLicense') : '')}
          </div>
  );
}

/** Video — the app shown in motion, before it is installed. */
function VideoSection({ video, lang, onOpen, t }: {
  video: { lang: string; videoId: string };
  lang: string;
  onOpen: () => void;
  t: Translate;
}) {
  return (
            <section style={{ padding: '24px 32px 0' }}>
              <h3 style={sectionTitleStyle}>{t('hub.detail.video')}</h3>
              <button
                type="button"
                className="hub-action-btn"
                data-hub-app-video={video.videoId}
                onClick={onOpen}
                style={{
                  marginTop: '12px', display: 'flex', alignItems: 'center', gap: '16px',
                  width: '100%', maxWidth: '620px', padding: '16px 20px', borderRadius: '12px',
                  cursor: 'pointer', textAlign: 'left', outline: 'none',
                  background: 'color-mix(in srgb, var(--hub-accent) 8%, transparent)',
                  border: '1px solid color-mix(in srgb, var(--hub-accent) 40%, transparent)',
                  color: 'var(--text-primary)',
                }}
              >
                <span style={{
                  width: '48px', height: '48px', borderRadius: '50%', flexShrink: 0,
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                  color: 'var(--hub-accent)',
                  background: 'color-mix(in srgb, var(--hub-accent) 16%, transparent)',
                  border: '1px solid color-mix(in srgb, var(--hub-accent) 55%, transparent)',
                }}><PlayIcon size={20} /></span>
                <span style={{ display: 'flex', flexDirection: 'column', gap: '2px', minWidth: 0 }}>
                  <span style={{ fontSize: '0.95rem', fontWeight: 600 }}>{t('hub.detail.watchVideo')}</span>
                  <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                    {t('widget.tutorial.language', { language: languageName(video.lang, lang) })}
                  </span>
                </span>
              </button>
            </section>
  );
}

/** About — the long description, or the honest fallback. */
function AboutSection({ app, pages, picked, lang, t }: {
  app: AppItem;
  pages: PagesState;
  picked: Picked;
  lang: string;
  t: Translate;
}) {
  return (
          <section style={{ padding: '24px 32px 20px', maxWidth: '800px' }}>
            <h3 style={sectionTitleStyle}>{t('hub.detail.about')}</h3>
            <div style={{ marginTop: '12px' }}>
              {pages.kind === 'loading' && <p style={{ color: 'var(--text-muted)', fontSize: '0.85rem', margin: 0 }}>{t('hub.detail.loading')}</p>}
              {picked ? (
                <>
                  {picked.fallback && <p style={{ fontSize: '0.75rem', color: 'var(--text-muted)', margin: '0 0 10px' }}>{t('hub.detail.otherLanguage')}</p>}
                  {picked.copy.body.map((para, i) => (
                    <p key={i} style={{ margin: '0 0 14px', fontSize: '0.95rem', lineHeight: 1.7, color: 'var(--text-secondary)' }}>
                      {richSegments(para).map((seg, j) => seg.strong
                        ? <strong key={j} style={{ color: 'var(--text-primary)', fontWeight: 600 }}>{seg.text}</strong>
                        : <span key={j}>{seg.text}</span>)}
                    </p>
                  ))}
                </>
              ) : pages.kind !== 'loading' && (
                <>
                  <p style={{ margin: '0 0 14px', fontSize: '0.95rem', lineHeight: 1.7, color: 'var(--text-secondary)' }}>{localizedDescription(app, lang)}</p>
                  <p style={{ fontSize: '0.75rem', color: 'var(--text-muted)', margin: 0 }}>
                    {pages.kind === 'error' ? t('hub.detail.siteUnreadable', { reason: pages.error }) : t('hub.detail.noSitePage')}
                  </p>
                </>
              )}
            </div>
          </section>
  );
}

function infoRow(label: string, value: ReactNode) {
  return (
    <div key={label} style={{ display: 'flex', justifyContent: 'space-between', gap: '16px', padding: '11px 0', borderBottom: '1px solid var(--border-subtle)', fontSize: '0.85rem' }}>
      <span style={{ color: 'var(--text-muted)' }}>{label}</span>
      <span style={{ color: 'var(--text-primary)', textAlign: 'right', minWidth: 0, overflowWrap: 'anywhere' }}>{value}</span>
    </div>
  );
}

function linkText(label: string, url: string) {
  return (
    <button className="hub-action-btn" onClick={() => openUrl(url)} style={{ background: 'transparent', border: 'none', padding: 0, color: 'var(--hub-accent)', cursor: 'pointer', outline: 'none', fontSize: 'inherit', display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
      {label} <ExternalLink size={12} aria-hidden="true" />
    </button>
  );
}

/** Information — the facts, one per line. `hubUrl` only when the site has a page for this app. */
function InformationSection({ app, facts, categoriesLabel, repo, hubUrl, t }: {
  app: AppItem;
  facts: PageFacts;
  categoriesLabel: string;
  repo: string | undefined;
  hubUrl: string | null;
  t: Translate;
}) {
  const { shownVersion } = facts;
  return (
          <section style={{ padding: '8px 32px 48px', maxWidth: '800px' }}>
            <h3 style={sectionTitleStyle}>{t('hub.detail.information')}</h3>
            <div style={{ marginTop: '6px' }}>
              {infoRow(t('hub.detail.developer'), app.developer)}
              {infoRow(t('hub.detail.cellVersion'), shownVersion ? `v${shownVersion}${app.updateAvailable ? ` → v${app.version}` : ''}` : '—')}
              {infoRow(t('hub.detail.cellCategory'), categoriesLabel)}
              {infoRow(t('hub.detail.compatibility'), facts.target)}
              {infoRow(t('hub.detail.cellPrice'), facts.price)}
              {app.status === 'installed' && <ServerGrantRow pluginId={app.id} />}
              {repo && infoRow(t('hub.detail.source'), linkText(repo.replace(/^https:\/\/(www\.)?/, ''), repo))}
              {hubUrl !== null && infoRow(t('hub.detail.website'), linkText('mnemosyne-os.io/hub', hubUrl))}
            </div>
          </section>
  );
}

/** A photo, large. Escape or ✕ closes; arrows walk the set. */
function ZoomedShot({ shot, shots, zoom, setZoom, shotAlt, t }: {
  shot: ShotList[number];
  shots: ShotList;
  zoom: number;
  setZoom: (zoom: number | null) => void;
  shotAlt: (i: number) => string;
  t: Translate;
}) {
  return (
        <div
          onClick={() => setZoom(null)}
          style={{ position: 'absolute', inset: 0, zIndex: 2, background: 'color-mix(in srgb, var(--bg-primary, #000) 88%, transparent)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '48px 64px' }}
        >
          <div onClick={e => e.stopPropagation()} style={{ maxWidth: '100%', maxHeight: '100%', display: 'flex' }}>
            <Shot url={shot.src} alt={shotAlt(zoom)} large />
          </div>
          <button className="hub-action-btn" aria-label={t('hub.detail.close')} title={t('hub.detail.close')} onClick={() => setZoom(null)} style={zoomBtn({ top: '14px', right: '14px' })}><X size={18} /></button>
          {shots.length > 1 && (
            <>
              <button className="hub-action-btn" aria-label={t('hub.detail.prev')} title={t('hub.detail.prev')} onClick={e => { e.stopPropagation(); setZoom((zoom - 1 + shots.length) % shots.length); }} style={zoomBtn({ left: '14px', top: '50%', transform: 'translateY(-50%)' })}><ChevronLeft size={20} /></button>
              <button className="hub-action-btn" aria-label={t('hub.detail.next')} title={t('hub.detail.next')} onClick={e => { e.stopPropagation(); setZoom((zoom + 1) % shots.length); }} style={zoomBtn({ right: '14px', top: '50%', transform: 'translateY(-50%)' })}><ChevronRight size={20} /></button>
            </>
          )}
        </div>
  );
}

const sectionTitleStyle: CSSProperties = { margin: 0, fontSize: '1.15rem', fontWeight: 600, color: 'var(--text-primary)' };

function zoomBtn(pos: CSSProperties): CSSProperties {
  return {
    position: 'absolute', ...pos, width: '38px', height: '38px', borderRadius: '50%',
    display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', outline: 'none',
    background: 'var(--bg-panel)', border: '1px solid var(--border-subtle)', color: 'var(--text-primary)',
  };
}
