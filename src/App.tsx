import { useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Calendar,
  ClipboardCheck,
  FileSearch,
  Globe,
  Lock,
  Menu,
  Mic,
  Moon,
  Settings,
  Sliders,
  Sun,
  Users,
  X,
} from 'lucide-react';
import { apiFetch, setInMemoryStaffToken, type StaffSession } from './lib/api';
import { PublicPortalView } from './components/PublicPortalView';
import { VoiceReceptionistView } from './components/VoiceReceptionistView';
import { StaffDashboardView } from './components/StaffDashboardView';
import { PatientsView } from './components/PatientsView';
import { AppointmentsView } from './components/AppointmentsView';
import { EscalationCentreView } from './components/EscalationCentreView';
import { CallAuditView } from './components/CallAuditView';
import { AISupervisorView } from './components/AISupervisorView';
import { EvaluationCentreView } from './components/EvaluationCentreView';
import { SystemSettingsView } from './components/SystemSettingsView';
import { StaffAuthModal } from './components/StaffAuthModal';

type NavSectionId =
  | 'portal'
  | 'voice'
  | 'dashboard'
  | 'patients'
  | 'appointments'
  | 'escalations'
  | 'audit'
  | 'supervisor'
  | 'evaluations'
  | 'settings';

type ThemeMode = 'light' | 'dark';

const THEME_STORAGE_KEY = 'visorx_theme';

const NAV_ITEMS: {
  id: NavSectionId;
  label: string;
  group: 'Patient Experience' | 'Hospital Operations' | 'Governance & QA';
  icon: typeof Globe;
}[] = [
  { id: 'portal', label: 'Public Patient Portal', group: 'Patient Experience', icon: Globe },
  { id: 'voice', label: 'AI Voice Receptionist', group: 'Patient Experience', icon: Mic },
  { id: 'dashboard', label: 'Staff Dashboard', group: 'Hospital Operations', icon: Activity },
  { id: 'patients', label: 'Patient Management', group: 'Hospital Operations', icon: Users },
  { id: 'appointments', label: 'Appointments & Slots', group: 'Hospital Operations', icon: Calendar },
  { id: 'escalations', label: 'Escalation Centre', group: 'Hospital Operations', icon: AlertTriangle },
  { id: 'audit', label: 'Call History & Audit', group: 'Governance & QA', icon: FileSearch },
  { id: 'supervisor', label: 'AI Supervisor', group: 'Governance & QA', icon: Sliders },
  { id: 'evaluations', label: 'Evaluation Centre', group: 'Governance & QA', icon: ClipboardCheck },
  { id: 'settings', label: 'Settings & Brief', group: 'Governance & QA', icon: Settings },
];

function getInitialTheme(): ThemeMode {
  if (typeof document !== 'undefined' && document.documentElement.classList.contains('dark')) {
    return 'dark';
  }
  try {
    const saved = localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === 'dark' || saved === 'light') return saved;
  } catch {
    // ignore storage restrictions
  }
  return 'light';
}

export default function App() {
  const [theme, setTheme] = useState<ThemeMode>(getInitialTheme);
  const [activeTab, setActiveTab] = useState<NavSectionId>(() => {
    const params = new URLSearchParams(window.location.search);
    const tabParam = params.get('tab') as NavSectionId | null;
    if (tabParam && NAV_ITEMS.some((i) => i.id === tabParam)) return tabParam;
    if (params.get('autostart') === '1') return 'voice';
    return 'portal';
  });

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [queuedPrompt, setQueuedPrompt] = useState<string | null>(null);
  const [pendingEscalations, setPendingEscalations] = useState<number>(0);

  const [staffSession, setStaffSession] = useState<StaffSession | null>(null);
  const [requiresFirstRunClaim, setRequiresFirstRunClaim] = useState(false);
  const [authModalOpen, setAuthModalOpen] = useState(false);

  useEffect(() => {
    const isDark = theme === 'dark';
    document.documentElement.classList.toggle('dark', isDark);
    try {
      localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // ignore
    }
  }, [theme]);

  async function refreshBadgeCounts() {
    try {
      const [authRes, dashRes] = await Promise.all([
        apiFetch<{
          requiresFirstRunClaim: boolean;
          authenticated: boolean;
          staff: { staffName: string; role: string } | null;
        }>('/api/auth/status'),
        apiFetch<{ metrics: { pendingEscalations: number } }>('/api/dashboard/summary'),
      ]);
      setRequiresFirstRunClaim(authRes.requiresFirstRunClaim);
      setPendingEscalations(dashRes.metrics.pendingEscalations);
    } catch {
      // keep existing state cleanly
    }
  }

  useEffect(() => {
    void refreshBadgeCounts();
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${proto}//${window.location.host}/ws/live`);
    ws.onmessage = () => {
      void refreshBadgeCounts();
    };
    return () => {
      ws.close();
    };
  }, []);

  function handleLaunchVoice(prompt?: string) {
    if (prompt) setQueuedPrompt(prompt);
    setActiveTab('voice');
    setMobileMenuOpen(false);
    window.scrollTo({ top: 0 });
  }

  function handleSelectTab(id: NavSectionId) {
    setActiveTab(id);
    setMobileMenuOpen(false);
    window.scrollTo({ top: 0 });
  }

  function handleSignOut() {
    setInMemoryStaffToken(null);
    setStaffSession(null);
  }

  function toggleTheme() {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }

  const activeNavItem = NAV_ITEMS.find((i) => i.id === activeTab) || NAV_ITEMS[0];

  return (
    <div className="flex min-h-screen bg-[#f4f7fa] text-slate-900 transition-colors duration-200 dark:bg-[#070b12] dark:text-slate-100">
      {/* Desktop Sidebar */}
      <aside className="hidden w-64 shrink-0 flex-col border-r border-slate-200/80 bg-white dark:border-slate-800/80 dark:bg-[#0c121d] lg:flex">
        <div className="flex items-center gap-3 border-b border-slate-200/80 px-5 py-4 dark:border-slate-800/80">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-900 text-teal-400 shadow-xs dark:bg-teal-500/15 dark:ring-1 dark:ring-teal-500/30">
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="h-5 w-5"
              aria-hidden="true"
            >
              <path d="M3 12h4l2.5-6 4 12 2.5-6h5" />
            </svg>
          </div>
          <div className="min-w-0">
            <div className="font-display text-lg font-extrabold tracking-tight text-slate-900 dark:text-white leading-tight">
              VISOR-X
            </div>
            <div className="truncate text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Aarya Multi-Specialty
            </div>
          </div>
        </div>

        <nav aria-label="Primary Navigation" className="flex-1 space-y-5 overflow-y-auto px-3 py-4">
          {(['Patient Experience', 'Hospital Operations', 'Governance & QA'] as const).map(
            (group) => (
              <div key={group}>
                <div className="px-3 pb-1.5 font-display text-[11px] font-semibold tracking-wider uppercase text-slate-400 dark:text-slate-500">
                  {group}
                </div>
                <div className="space-y-0.5">
                  {NAV_ITEMS.filter((item) => item.group === group).map((item) => {
                    const Icon = item.icon;
                    const isActive = activeTab === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => handleSelectTab(item.id)}
                        className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-[13px] font-medium transition-all duration-150 whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500/40 ${
                          isActive
                            ? 'bg-slate-900 font-semibold text-white shadow-xs dark:bg-teal-500/15 dark:text-teal-300 dark:ring-1 dark:ring-teal-500/30'
                            : 'text-slate-600 hover:bg-slate-100/80 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/70 dark:hover:text-slate-100'
                        }`}
                      >
                        <span className="flex items-center gap-2.5 truncate">
                          <Icon
                            className={`h-4 w-4 shrink-0 ${
                              isActive
                                ? 'text-teal-400 dark:text-teal-300'
                                : 'text-slate-400 dark:text-slate-500'
                            }`}
                          />
                          <span className="truncate">{item.label}</span>
                        </span>
                        {item.id === 'escalations' && pendingEscalations > 0 && (
                          <span
                            className={`font-mono text-[11px] font-bold tabular-nums ${
                              isActive
                                ? 'text-red-300 dark:text-red-400'
                                : 'text-red-600 dark:text-red-400'
                            }`}
                          >
                            {pendingEscalations}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            )
          )}
        </nav>

        <div className="border-t border-slate-200/80 p-4 text-xs dark:border-slate-800/80">
          {staffSession ? (
            <div className="space-y-2">
              <div className="truncate font-semibold text-slate-900 dark:text-slate-100">
                {staffSession.staffName}
              </div>
              <button
                type="button"
                onClick={handleSignOut}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 whitespace-nowrap"
              >
                Sign Out Staff Desk
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setAuthModalOpen(true)}
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              <Lock className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
              {requiresFirstRunClaim ? 'Setup Staff Passcode' : 'Staff Desk Sign In'}
            </button>
          )}
        </div>
      </aside>

      {/* Mobile Navigation Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-40 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-950/60 backdrop-blur-[2px]"
            onClick={() => setMobileMenuOpen(false)}
          />
          <div className="relative z-50 flex w-72 flex-col border-r border-slate-200 bg-white p-4 shadow-2xl dark:border-slate-800 dark:bg-[#0c121d]">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3 dark:border-slate-800">
              <span className="font-display text-lg font-extrabold tracking-tight text-slate-900 dark:text-white">
                VISOR-X
              </span>
              <button
                type="button"
                aria-label="Close navigation menu"
                onClick={() => setMobileMenuOpen(false)}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="mt-4 flex-1 space-y-1 overflow-y-auto">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const isActive = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleSelectTab(item.id)}
                    className={`flex w-full items-center justify-between gap-2.5 rounded-lg px-3 py-2.5 text-left text-sm font-medium transition-colors ${
                      isActive
                        ? 'bg-slate-900 font-semibold text-white dark:bg-teal-500/15 dark:text-teal-300 dark:ring-1 dark:ring-teal-500/30'
                        : 'text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
                    }`}
                  >
                    <span className="flex items-center gap-2.5 truncate">
                      <Icon className="h-4 w-4 shrink-0" />
                      <span className="truncate">{item.label}</span>
                    </span>
                    {item.id === 'escalations' && pendingEscalations > 0 && (
                      <span className="font-mono text-xs font-bold text-red-500 tabular-nums">
                        {pendingEscalations}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
            <div className="mt-4 border-t border-slate-200 pt-3 dark:border-slate-800">
              {staffSession ? (
                <button
                  type="button"
                  onClick={() => {
                    handleSignOut();
                    setMobileMenuOpen(false);
                  }}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700 dark:border-slate-700 dark:text-slate-300"
                >
                  Sign Out ({staffSession.staffName})
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    setAuthModalOpen(true);
                  }}
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                >
                  <Lock className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
                  {requiresFirstRunClaim ? 'Setup Staff Passcode' : 'Staff Desk Sign In'}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Main Content Shell */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex h-14 items-center justify-between gap-4 border-b border-slate-200/80 bg-white/90 px-4 backdrop-blur-md dark:border-slate-800/80 dark:bg-[#0c121d]/90 lg:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="rounded-lg p-2 text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800 lg:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="flex items-center gap-2 truncate text-[13px]">
              <span className="hidden font-display font-bold tracking-tight text-slate-900 whitespace-nowrap dark:text-white sm:inline">
                VISOR-X
              </span>
              <span className="hidden text-slate-300 dark:text-slate-600 sm:inline" aria-hidden="true">
                /
              </span>
              <span className="truncate font-semibold text-slate-900 dark:text-slate-100 sm:font-medium sm:text-slate-600 dark:sm:text-slate-300">
                {activeNavItem.label}
              </span>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2.5">
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
              aria-pressed={theme === 'dark'}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500/40"
            >
              {theme === 'dark' ? (
                <Sun className="h-3.5 w-3.5 text-amber-400" />
              ) : (
                <Moon className="h-3.5 w-3.5 text-slate-600" />
              )}
              <span className="hidden sm:inline">{theme === 'dark' ? 'Light Mode' : 'Dark Mode'}</span>
            </button>

            {activeTab !== 'voice' && (
              <button
                type="button"
                onClick={() => handleLaunchVoice()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500/50"
              >
                <Mic className="h-3.5 w-3.5" />
                <span className="sm:hidden">Voice Desk</span>
                <span className="hidden sm:inline">Open Voice Receptionist</span>
              </button>
            )}
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1280px] flex-1 p-4 lg:p-8">
          {activeTab === 'portal' && (
            <PublicPortalView
              onLaunchVoice={handleLaunchVoice}
              onNavigateTab={(t) => handleSelectTab(t as NavSectionId)}
            />
          )}
          {activeTab === 'voice' && (
            <VoiceReceptionistView
              queuedPrompt={queuedPrompt}
              onConsumeQueuedPrompt={() => setQueuedPrompt(null)}
              onEscalationCreated={() => void refreshBadgeCounts()}
            />
          )}
          {activeTab === 'dashboard' && (
            <StaffDashboardView
              isStaffAuthenticated={Boolean(staffSession)}
              onRequestStaffAuth={() => setAuthModalOpen(true)}
              onNavigateTab={(t) => handleSelectTab(t as NavSectionId)}
            />
          )}
          {activeTab === 'patients' && (
            <PatientsView
              isStaffAuthenticated={Boolean(staffSession)}
              onRequestStaffAuth={() => setAuthModalOpen(true)}
            />
          )}
          {activeTab === 'appointments' && (
            <AppointmentsView
              isStaffAuthenticated={Boolean(staffSession)}
              onRequestStaffAuth={() => setAuthModalOpen(true)}
            />
          )}
          {activeTab === 'escalations' && (
            <EscalationCentreView
              isStaffAuthenticated={Boolean(staffSession)}
              onRequestStaffAuth={() => setAuthModalOpen(true)}
              onEscalationUpdated={() => void refreshBadgeCounts()}
            />
          )}
          {activeTab === 'audit' && (
            <CallAuditView
              isStaffAuthenticated={Boolean(staffSession)}
              onRequestStaffAuth={() => setAuthModalOpen(true)}
            />
          )}
          {activeTab === 'supervisor' && (
            <AISupervisorView
              isStaffAuthenticated={Boolean(staffSession)}
              onRequestStaffAuth={() => setAuthModalOpen(true)}
            />
          )}
          {activeTab === 'evaluations' && <EvaluationCentreView />}
          {activeTab === 'settings' && (
            <SystemSettingsView
              isStaffAuthenticated={Boolean(staffSession)}
              onRequestStaffAuth={() => setAuthModalOpen(true)}
            />
          )}
        </main>
      </div>

      <StaffAuthModal
        open={authModalOpen}
        requiresFirstRunClaim={requiresFirstRunClaim}
        onClose={() => setAuthModalOpen(false)}
        onAuthenticated={(sess) => {
          setStaffSession(sess);
          setRequiresFirstRunClaim(false);
          void refreshBadgeCounts();
        }}
      />
    </div>
  );
}
