import { Suspense, useState, useEffect, useLayoutEffect, useRef, type CSSProperties } from "react";
import {
  BrowserRouter,
  Routes,
  Route,
  Link,
  Navigate,
  useLocation,
  useNavigate,
} from "react-router-dom";
import {
  BookOpen,
  BookMarked,
  SpellCheck,
  Mic,
  Headphones,
  MonitorPlay,
  ClipboardCheck,
  Joystick,
  Divide,
  Settings as SettingsIcon,
  LogOut,
  AlertTriangle,
  Menu,
  X,
  PanelLeft,
  ChevronsUpDown,
  GraduationCap,
} from "lucide-react";
import { useAuth } from "./hooks/useAuth";
import { PdfProvider } from "./contexts/PdfContext";
import { SpeechProvider } from "./contexts/SpeechContext";
import { SettingsProvider } from "./contexts/SettingsContext";
import { ThemeProvider } from "./contexts/ThemeContext";
import { LanguageProvider } from "./contexts/LanguageContext";
import { ThemeToggle } from "./components/common/ThemeToggle";
import { T } from "./components/common/T";
import { useLanguage } from "./hooks/useLanguage";
import { TokenBalance } from "./components/common/TokenBalance";
import { useWarmServerOnRouteChange } from "./hooks/useWarmServer";
import { ErrorBoundary } from "./components/common/ErrorBoundary";
import { lazyWithReload } from "./utils/lazyWithReload";
import { SpeechHub } from "./components/Speech/SpeechHub";
import { SidebarNav, type SidebarNavItem } from "./components/common/SidebarNav";
import { SidebarResizer } from "./components/common/SidebarResizer";
import { useSidebarMore } from "./hooks/useSidebarMore";
import { useSidebarWidth } from "./hooks/useSidebarWidth";

// Lazy load route components for code splitting. lazyWithReload recovers from
// stale-chunk errors (old hashed chunks gone after a deploy) by reloading once.
const AuthScreen = lazyWithReload(() => import("./components/Auth/AuthScreen"));
const PdfReader = lazyWithReload(() => import("./components/PdfReader"));
const VocabularyBook = lazyWithReload(() =>
  import("./components/Vocabulary/VocabularyBook").then((module) => ({
    default: module.VocabularyBook,
  })),
);
const WordPracticePage = lazyWithReload(
  () => import("./components/WordPractice/WordPracticePage"),
);
const Settings = lazyWithReload(() =>
  import("./components/Settings/Settings").then((module) => ({
    default: module.Settings,
  })),
);
const SpeechPractice = lazyWithReload(
  () => import("./components/SpeechPractice/SpeechPractice"),
);
const SentencePractice = lazyWithReload(
  () => import("./components/SentencePractice/SentencePractice"),
);
const AudioUploads = lazyWithReload(
  () => import("./components/AudioUploads/AudioUploads"),
);
const SpeakingLessonsPage = lazyWithReload(
  () => import("./components/SpeakingLessons/SpeakingLessonsPage"),
);
const LessonDetailPage = lazyWithReload(
  () => import("./components/SpeakingLessons/LessonDetailPage"),
);
const ClassroomPage = lazyWithReload(
  () => import("./components/SpeakingLessons/ClassroomPage"),
);
const SessionResultPage = lazyWithReload(
  () => import("./components/SpeakingLessons/SessionResultPage"),
);
const Podcasts = lazyWithReload(() => import("./components/Podcasts/Podcasts"));
const PodcastDetail = lazyWithReload(() => import("./components/Podcasts/PodcastDetail"));
const WordAdventure = lazyWithReload(
  () => import("./components/Game/WordAdventure"),
);
const ShowSubtitlesPage = lazyWithReload(() =>
  import("./components/ShowSubtitles/ShowSubtitlesPage").then((module) => ({
    default: module.ShowSubtitlesPage,
  })),
);
const ExamPracticePage = lazyWithReload(
  () => import("./components/ExamPractice/ExamPracticePage"),
);
const LittleGamesHub = lazyWithReload(
  () => import("./components/LittleGames/GameHub"),
);
const BunnyJumper = lazyWithReload(
  () => import("./components/LittleGames/BunnyJumper"),
);
const MeteorGlider = lazyWithReload(
  () => import("./components/LittleGames/MeteorGlider"),
);
const MushroomAdventure = lazyWithReload(
  () => import("./components/LittleGames/mushroom/MushroomAdventure"),
);
const SweetheartDefenders = lazyWithReload(
  () =>
    import(
      "./components/LittleGames/sweetheart-defenders/SweetheartDefenders"
    ),
);
const GachaMachine = lazyWithReload(
  () => import("./components/LittleGames/gacha-machine/GachaMachine"),
);
const CinnamorollCompanion = lazyWithReload(
  () =>
    import("./components/LittleGames/cinnamoroll-companion/CompanionPage"),
);

const FractionCalculator = lazyWithReload(
  () => import("./components/Fraction/FractionCalculator"),
);

const SIDEBAR_COLLAPSED_KEY = "ollie-sidebar-collapsed";

// Loading fallback component
function RouteLoadingFallback() {
  const { t } = useLanguage();
  return (
    <div className="flex items-center justify-center min-h-[400px]">
      <span
        className="loading loading-spinner loading-lg text-primary"
        aria-label={t("loading.page")}
      />
    </div>
  );
}

// Auth loading fallback component
function AuthLoadingFallback() {
  const { t } = useLanguage();
  return (
    <div className="min-h-dvh bg-background flex items-center justify-center">
      <span
        className="loading loading-spinner loading-lg text-primary"
        aria-label={t("loading.login")}
      />
    </div>
  );
}

function AccountAvatar({
  initial,
  size = "md",
}: {
  initial: string;
  size?: "sm" | "md";
}) {
  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center rounded-full bg-accent font-semibold text-white shadow-sm ${
        size === "sm" ? "h-8 w-8 text-xs" : "h-10 w-10 text-sm"
      }`}
    >
      {initial}
    </span>
  );
}

// Avatar-triggered account menu: keeps Settings + Sign out tucked away instead
// of exposing them directly in the sidebar. Closes on outside click / Escape.
function AccountMenu({
  initial,
  label,
  email,
  collapsed = false,
  onSignOut,
}: {
  initial: string;
  label: string;
  email?: string | null;
  collapsed?: boolean;
  onSignOut: () => void;
}) {
  const [open, setOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  return (
    <div ref={menuRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-haspopup="menu"
        aria-expanded={open}
        title={label}
        className={`flex w-full items-center rounded-lg text-left transition-colors duration-200 hover:bg-accent-tint ${
          collapsed ? "justify-center p-1" : "gap-2.5 px-2 py-1.5"
        }`}
      >
        <AccountAvatar initial={initial} size={collapsed ? "sm" : "md"} />
        {!collapsed && (
          <>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-semibold">
                {label}
              </span>
              {email && (
                <span className="block truncate text-xs text-muted-foreground">
                  {email}
                </span>
              )}
            </span>
            <ChevronsUpDown
              className="size-4 shrink-0 text-muted-foreground"
              strokeWidth={1.75}
              aria-hidden="true"
            />
          </>
        )}
      </button>

      {open && (
        <div
          role="menu"
          className={`absolute bottom-full z-50 mb-2 overflow-hidden rounded-xl border border-border-hairline bg-background/90 p-1 shadow-floating backdrop-blur-xl ${
            collapsed ? "left-0 w-56" : "inset-x-0"
          }`}
        >
          <div className="border-b border-border-hairline px-3 py-2">
            <div className="truncate text-sm font-semibold">{label}</div>
            {email && (
              <div className="truncate text-xs text-muted-foreground">
                {email}
              </div>
            )}
          </div>
          <Link
            to="/settings"
            role="menuitem"
            onClick={() => setOpen(false)}
            className="mt-1 flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium text-base-content/80 transition-colors hover:bg-accent-tint hover:text-accent"
          >
            <SettingsIcon
              className="size-4 shrink-0"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <T k="nav.settings" />
          </Link>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setOpen(false);
              onSignOut();
            }}
            className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium text-error transition-colors hover:bg-error/10"
          >
            <LogOut
              className="size-4 shrink-0"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <T k="nav.signOut" />
          </button>
        </div>
      )}
    </div>
  );
}

function AppContent() {
  const { user, loading, authError, signOutUser } = useAuth();
  const { t } = useLanguage();
  const location = useLocation();
  const navigate = useNavigate();
  const mobileMenuRef = useRef<HTMLDialogElement>(null);
  const menuTriggerRef = useRef<HTMLButtonElement>(null);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [prevPathname, setPrevPathname] = useState(location.pathname);
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === "1";
    } catch {
      return false;
    }
  });
  const layoutRef = useRef<HTMLDivElement>(null);
  const [sidebarWidth, setSidebarWidth] = useSidebarWidth();
  const { moreOpen, setMoreOpen, isInMore, moveToMore, moveOutOfMore } =
    useSidebarMore();
  const [moreRevealedFor, setMoreRevealedFor] = useState<string | null>(null);

  // Warm-start backend on each route change
  useWarmServerOnRouteChange();

  // Close mobile menu on route change
  if (prevPathname !== location.pathname) {
    setPrevPathname(location.pathname);
    setIsMobileMenuOpen(false);
  }

  // Persist sidebar collapse preference
  useEffect(() => {
    try {
      localStorage.setItem(SIDEBAR_COLLAPSED_KEY, sidebarCollapsed ? "1" : "0");
    } catch {
      // localStorage not available
    }
  }, [sidebarCollapsed]);

  useLayoutEffect(() => {
    const menu = mobileMenuRef.current;
    if (!isMobileMenuOpen || !menu) return;

    // Match Tailwind lg so a hidden drawer never keeps the document inert.
    const desktop = window.matchMedia("(min-width: 64rem)");
    const closeOnDesktop = () => {
      if (desktop.matches) setIsMobileMenuOpen(false);
    };
    if (desktop.matches) {
      closeOnDesktop();
      return;
    }

    const trigger = menuTriggerRef.current;
    const previousOverflow = document.body.style.overflow;
    menu.showModal();
    document.body.style.overflow = "hidden";
    desktop.addEventListener("change", closeOnDesktop);
    return () => {
      desktop.removeEventListener("change", closeOnDesktop);
      document.body.style.overflow = previousOverflow;
      menu.close();
      if (!desktop.matches) trigger?.focus({ preventScroll: true });
    };
  }, [isMobileMenuOpen]);

  const normalizedPathname = location.pathname.replace(/\/+$/, "") || "/";
  const isStandaloneSweetheart = normalizedPathname === "/games/sweetheart";
  const isStandaloneMushroom = normalizedPathname === "/games/mushroom";
  const isStandaloneBunny = normalizedPathname === "/games/bunny";
  const isStandaloneMeteor = normalizedPathname === "/games/meteor";
  const isStandaloneGacha = normalizedPathname === "/games/gacha";
  // 大耳狗 3D 夥伴取代了雲朵小窩，沿用原網址讓書籤與已開的分頁繼續有效。
  const isStandaloneCottage = normalizedPathname === "/games/cottage";
  // 甜心防衛隊取代了 Wonder Academy / Monster Academy，舊網址（含已開著的分頁
  // 與書籤）一律導到新遊戲。
  const isRetiredAcademyGame =
    normalizedPathname === "/games/wonder-academy" ||
    normalizedPathname === "/games/monster-academy";

  // Keep retired travel bookmarks usable without retaining the feature route.
  if (normalizedPathname === "/travel") {
    return <Navigate to="/reader" replace />;
  }

  if (isRetiredAcademyGame) {
    return <Navigate to="/games/sweetheart" replace />;
  }

  if (isStandaloneSweetheart) {
    return (
      <Suspense fallback={<RouteLoadingFallback />}>
        <SweetheartDefenders onExit={() => navigate("/games")} />
      </Suspense>
    );
  }

  if (isStandaloneMushroom) {
    return (
      <Suspense fallback={<RouteLoadingFallback />}>
        <MushroomAdventure onExit={() => navigate("/games")} />
      </Suspense>
    );
  }

  if (isStandaloneBunny) {
    return (
      <Suspense fallback={<RouteLoadingFallback />}>
        <BunnyJumper onExit={() => navigate("/games")} />
      </Suspense>
    );
  }

  if (isStandaloneMeteor) {
    return (
      <Suspense fallback={<RouteLoadingFallback />}>
        <MeteorGlider
          onExit={() => navigate("/games")}
          onPlayBunny={() => navigate("/games/bunny")}
        />
      </Suspense>
    );
  }

  if (isStandaloneGacha) {
    return (
      <Suspense fallback={<RouteLoadingFallback />}>
        <GachaMachine onExit={() => navigate("/games")} />
      </Suspense>
    );
  }

  if (isStandaloneCottage) {
    return (
      <Suspense fallback={<RouteLoadingFallback />}>
        <CinnamorollCompanion onExit={() => navigate("/games")} />
      </Suspense>
    );
  }

  if (loading) {
    return (
      <div className="min-h-dvh bg-background flex items-center justify-center">
        <span
          className="loading loading-spinner loading-lg text-primary"
          aria-label={t("loading.user")}
        />
      </div>
    );
  }

  if (!user) {
    // 未登入一律導到獨立的 /login 頁；記住原本要去的網址，登入後導回。
    if (normalizedPathname !== "/login") {
      return (
        <Navigate
          to="/login"
          replace
          state={{ from: location.pathname + location.search }}
        />
      );
    }
    return (
      <div className="min-h-dvh bg-background flex items-center justify-center px-4 py-12">
        <Suspense fallback={<AuthLoadingFallback />}>
          <AuthScreen />
        </Suspense>
      </div>
    );
  }

  // 已登入者不停留在 /login：導回登入前的頁面（沒有就進生詞本）。
  if (normalizedPathname === "/login") {
    const from = (location.state as { from?: string } | null)?.from;
    return <Navigate to={from && from !== "/login" ? from : "/vocabulary"} replace />;
  }

  const handleSignOut = () => {
    // AuthProvider exposes the error through authError.
    void signOutUser().catch(() => undefined);
  };

  const accountLabel = user.displayName || user.email || t("common.user");
  const accountEmail = user.email;
  const accountInitial = accountLabel.charAt(0).toUpperCase();
  const navItems: SidebarNavItem[] = [
    { to: "/reader", labelKey: "nav.reader", icon: BookOpen },
    { to: "/vocabulary", labelKey: "nav.vocabulary", icon: BookMarked },
    { to: "/word-practice", labelKey: "nav.wordPractice", icon: SpellCheck },
    {
      to: "/english-speech",
      labelKey: "nav.speech",
      icon: Mic,
      matches: ["/speech-practice", "/audio-uploads"],
    },
    { to: "/podcasts", labelKey: "nav.podcasts", icon: Headphones },
    { to: "/show", labelKey: "nav.show", icon: MonitorPlay },
    { to: "/exams", labelKey: "nav.exams", icon: ClipboardCheck },
    { to: "/speaking", labelKey: "nav.speaking", icon: GraduationCap, matchPrefix: "/speaking" },
    { to: "/fraction", labelKey: "nav.fraction", icon: Divide },
    { to: "/games", labelKey: "nav.games", icon: Joystick },
  ];
  const isNavItemActive = (item: SidebarNavItem) =>
    item.to === location.pathname ||
    (item.matches?.includes(location.pathname) ?? false) ||
    (item.matchPrefix !== undefined &&
      location.pathname.startsWith(`${item.matchPrefix}/`));
  const activeNavItem = navItems.find(isNavItemActive);

  // 目前頁面收在「更多」裡時自動展開，讓使用者看得到自己在哪一頁。
  if (activeNavItem && isInMore(activeNavItem.to)) {
    if (moreRevealedFor !== location.pathname) {
      setMoreRevealedFor(location.pathname);
      setMoreOpen(true);
    }
  } else if (moreRevealedFor !== null) {
    setMoreRevealedFor(null);
  }

  const sidebarNavProps = {
    items: navItems,
    isActive: isNavItemActive,
    isInMore,
    moreOpen,
    onToggleMore: () => setMoreOpen((open) => !open),
    onMoveToMore: moveToMore,
    onMoveOutOfMore: moveOutOfMore,
  };
  const currentLabelKey =
    activeNavItem?.labelKey ??
    (location.pathname === "/settings" ? "nav.settings" : null);

  return (
    <div
      ref={layoutRef}
      className="min-h-dvh bg-background text-foreground"
      style={
        {
          // Exposes the desktop sidebar width so fixed/floating elements deep in
          // the content (e.g. PDF reader FABs) can clear it at the lg breakpoint.
          "--app-sidebar-w": sidebarCollapsed ? "4rem" : `${sidebarWidth}px`,
        } as CSSProperties
      }
    >
      {/* Desktop sidebar (fixed; document keeps scrolling) */}
      <aside
        className="fixed inset-y-0 left-0 z-40 hidden w-[var(--app-sidebar-w)] flex-col border-r border-border-hairline bg-sidebar-bg backdrop-blur-xl transition-[width] duration-200 in-data-[sidebar-resizing]:transition-none lg:flex"
      >
        {/* Brand */}
        <div
          className={`flex h-14 items-center border-b border-border-hairline ${
            sidebarCollapsed ? "justify-center px-2" : "gap-2.5 px-4"
          }`}
        >
          <Link
            to="/"
            className="flex items-center gap-2.5 transition-opacity hover:opacity-80"
            title="Ollie Reader"
          >
            <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-accent text-white shadow-sm">
              <BookOpen className="size-5" strokeWidth={2} aria-hidden="true" />
            </span>
            {!sidebarCollapsed && (
              <span className="text-base font-semibold tracking-tight">
                Ollie Reader
              </span>
            )}
          </Link>
        </div>

        {/* Navigation */}
        <nav
          className={`flex-1 space-y-1 overflow-y-auto scrollbar-hide ${
            sidebarCollapsed ? "p-2" : "p-3"
          }`}
        >
          <SidebarNav
            {...sidebarNavProps}
            variant="desktop"
            collapsed={sidebarCollapsed}
          />
        </nav>

        {/* Account menu */}
        <div
          className={`border-t border-border-hairline ${
            sidebarCollapsed ? "p-2" : "p-3"
          }`}
        >
          <AccountMenu
            initial={accountInitial}
            label={accountLabel}
            email={accountEmail}
            collapsed={sidebarCollapsed}
            onSignOut={handleSignOut}
          />
        </div>

        {!sidebarCollapsed && (
          <SidebarResizer layoutRef={layoutRef} width={sidebarWidth} onResize={setSidebarWidth} />
        )}
      </aside>

      {/* Main column (offset for the fixed sidebar on desktop) */}
      <div className="flex min-h-dvh flex-col transition-[padding] duration-200 in-data-[sidebar-resizing]:transition-none lg:pl-[var(--app-sidebar-w)]">
        {/* Toolbar */}
        <header className="toolbar sticky top-0 z-30 flex h-14 items-center justify-between gap-3 border-b border-border-hairline px-3 sm:px-4">
          <div className="flex min-w-0 items-center gap-2">
            {/* Desktop: collapse toggle */}
            <button
              type="button"
              onClick={() => setSidebarCollapsed((v) => !v)}
              className="hidden h-9 w-9 items-center justify-center rounded-lg text-base-content/70 transition-colors hover:bg-accent-tint hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent lg:inline-flex"
              aria-label={t(sidebarCollapsed ? "nav.expandSidebar" : "nav.collapseSidebar")}
            >
              <PanelLeft className="size-5" strokeWidth={1.75} aria-hidden="true" />
            </button>

            {/* Mobile: menu toggle */}
            <button
              type="button"
              ref={menuTriggerRef}
              aria-haspopup="dialog"
              aria-expanded={isMobileMenuOpen}
              onClick={() => setIsMobileMenuOpen(true)}
              className="inline-flex size-11 items-center justify-center rounded-lg text-base-content/70 transition-colors hover:bg-accent-tint hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent lg:hidden"
              aria-label={t("nav.openMenu")}
            >
              <Menu className="size-5" strokeWidth={1.75} aria-hidden="true" />
            </button>

            {/* Mobile: brand */}
            <Link
              to="/"
              className="flex items-center gap-2 lg:hidden"
              title="Ollie Reader"
            >
              <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-accent text-white shadow-sm">
                <BookOpen className="size-4" strokeWidth={2} aria-hidden="true" />
              </span>
              <span className="text-sm font-semibold tracking-tight">
                Ollie Reader
              </span>
            </Link>

            {/* Desktop: current page title */}
            <h1 className="hidden truncate text-base font-semibold tracking-tight lg:block">
              {currentLabelKey ? (
                <T k={currentLabelKey} />
              ) : (
                "Ollie Reader"
              )}
            </h1>
          </div>

          <div className="flex items-center gap-1">
            <TokenBalance />
            <ThemeToggle />
            <Link
              to="/settings"
              aria-label={t("nav.settings")}
              title={t("nav.settings")}
              aria-current={location.pathname === "/settings" ? "page" : undefined}
              className={`inline-flex h-9 w-9 items-center justify-center rounded-lg transition-colors duration-200 hover:bg-accent-tint hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent active:scale-[0.97] ${
                location.pathname === "/settings"
                  ? "bg-accent-tint text-accent"
                  : "text-base-content/70"
              }`}
            >
              <SettingsIcon className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
            </Link>
          </div>
        </header>

        {/* Mobile navigation drawer */}
        {isMobileMenuOpen && (
          <dialog
            ref={mobileMenuRef}
            aria-label={t("nav.openMenu")}
            className="fixed inset-0 m-0 h-dvh max-h-none w-full max-w-none bg-transparent p-0 text-inherit backdrop:bg-black/30 backdrop:backdrop-blur-sm lg:hidden"
            onCancel={() => setIsMobileMenuOpen(false)}
            onClick={(event) => {
              if (event.target === event.currentTarget) setIsMobileMenuOpen(false);
            }}
          >
            <div className="absolute inset-y-0 left-0 flex w-72 max-w-[85vw] flex-col border-r border-border-hairline bg-background/95 shadow-floating backdrop-blur-2xl animate-slide-in-left">
              {/* Drawer header */}
              <div className="flex h-14 items-center justify-between border-b border-border-hairline px-4">
                <Link
                  to="/"
                  onClick={() => setIsMobileMenuOpen(false)}
                  className="flex items-center gap-2.5"
                >
                  <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-accent text-white shadow-sm">
                    <BookOpen className="size-5" strokeWidth={2} aria-hidden="true" />
                  </span>
                  <span className="text-base font-semibold tracking-tight">
                    Ollie Reader
                  </span>
                </Link>
                <button
                  type="button"
                  onClick={() => setIsMobileMenuOpen(false)}
                  className="inline-flex size-11 items-center justify-center rounded-lg text-base-content/70 transition-colors hover:bg-accent-tint hover:text-accent"
                  aria-label={t("nav.closeMenu")}
                >
                  <X className="size-5" strokeWidth={1.75} aria-hidden="true" />
                </button>
              </div>

              {/* Account menu */}
              <div className="space-y-1 border-b border-border-hairline p-3">
                <div className="flex items-center gap-3 rounded-lg bg-base-200/60 px-3 py-2.5">
                  <AccountAvatar initial={accountInitial} size="md" />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-semibold">
                      {accountLabel}
                    </div>
                    {accountEmail && (
                      <div className="truncate text-xs text-muted-foreground">
                        {accountEmail}
                      </div>
                    )}
                  </div>
                  <ThemeToggle />
                </div>
                <Link
                  to="/settings"
                  onClick={() => setIsMobileMenuOpen(false)}
                  className="flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium text-base-content transition-colors duration-200 hover:bg-accent-tint hover:text-accent active:scale-[0.98]"
                >
                  <SettingsIcon className="size-5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                  <T k="nav.settings" />
                </Link>
                <button
                  type="button"
                  onClick={() => {
                    setIsMobileMenuOpen(false);
                    handleSignOut();
                  }}
                  className="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium text-error transition-colors duration-200 hover:bg-error/10 active:scale-[0.98]"
                >
                  <LogOut className="size-5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                  <T k="nav.signOut" />
                </button>
              </div>

              {/* Navigation */}
              <nav className="flex-1 space-y-1 overflow-y-auto p-3">
                <SidebarNav
                  {...sidebarNavProps}
                  variant="mobile"
                  onNavigate={() => setIsMobileMenuOpen(false)}
                />
              </nav>
            </div>
          </dialog>
        )}

        {authError && (
          <div className="px-3 pt-4 sm:px-4 md:px-6">
            <div className="flex items-center gap-2 rounded-lg border border-error/20 bg-error/10 px-4 py-3">
              <AlertTriangle
                className="h-5 w-5 shrink-0 text-error"
                strokeWidth={1.5}
                aria-hidden="true"
              />
              <span className="text-sm text-error">{t(authError)}</span>
            </div>
          </div>
        )}

        {/* Scrollable content (document scroll preserved) */}
        <main className="flex-1">
          {/* The reader keeps a thin margin so the page gets the screen; its
              height in index.css (--reader-chrome-h) counts on this padding. */}
          <div
            className={
              location.pathname === "/reader"
                ? "p-2"
                : "px-3 py-4 sm:px-4 md:px-6 md:py-6"
            }
          >
            <SettingsProvider>
              <SpeechProvider>
                <PdfProvider>
                  <Suspense fallback={<RouteLoadingFallback />}>
                    <Routes>
                      {/* 閱讀器有自己的 /reader 路由；根路徑只做轉址 */}
                      <Route path="/" element={<Navigate to="/vocabulary" replace />} />
                      <Route path="/reader" element={<PdfReader source={location.state?.pdfSource} />} />
                      <Route path="/vocabulary" element={<VocabularyBook key={user.uid} />} />
                      <Route
                        path="/word-practice"
                        element={<WordPracticePage />}
                      />
                      <Route
                        path="/speech"
                        element={<Navigate to="/english-speech" replace />}
                      />
                      <Route element={<SpeechHub />}>
                        <Route
                          path="/english-speech"
                          element={<SentencePractice />}
                        />
                        <Route
                          path="/speech-practice"
                          element={<SpeechPractice />}
                        />
                        <Route
                          path="/audio-uploads"
                          element={<AudioUploads />}
                        />
                      </Route>
                      <Route path="/podcasts" element={<Podcasts />} />
                      <Route path="/podcasts/:podcastId" element={<PodcastDetail />} />
                      <Route path="/show" element={<ShowSubtitlesPage />} />
                      <Route path="/exams" element={<ExamPracticePage />} />
                      <Route path="/speaking" element={<SpeakingLessonsPage />} />
                      <Route path="/speaking/:lessonId" element={<LessonDetailPage />} />
                      <Route path="/speaking/:lessonId/class" element={<ClassroomPage />} />
                      <Route
                        path="/speaking/:lessonId/sessions/:sessionId"
                        element={<SessionResultPage />}
                      />
                      <Route path="/fraction" element={<FractionCalculator />} />
                      <Route path="/games" element={<LittleGamesHub />} />
                      <Route
                        path="/games/spirit"
                        element={<WordAdventure />}
                      />
                      <Route path="/settings" element={<Settings />} />
                    </Routes>
                  </Suspense>
                </PdfProvider>
              </SpeechProvider>
            </SettingsProvider>
          </div>
        </main>
      </div>
    </div>
  );
}

function App() {
  return (
    <ErrorBoundary>
      <ThemeProvider>
        <LanguageProvider>
          <BrowserRouter>
            <AppContent />
          </BrowserRouter>
        </LanguageProvider>
      </ThemeProvider>
    </ErrorBoundary>
  );
}

export default App;
