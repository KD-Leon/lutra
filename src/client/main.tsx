import { lazy, Suspense } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Routes, Route, Navigate } from "react-router";
import { AdapterProvider } from "@/context/adapter-context";
import { AuthProvider } from "@/context/auth-context";
import { NotesProvider } from "@/context/notes-context";
import { FoldersProvider } from "@/context/folders-context";
import { MediaProvider } from "@/context/media-context";
import { TabsProvider } from "@/context/tabs-context";
import type { KernAdapter } from "@/lib/adapter";
import { WebAdapter } from "@/lib/web-adapter";
import { isTauri, isTauriMobile } from "@/lib/platform";
import { HomePage } from "./pages/home";
import { AppLayout } from "@/components/app-layout";
import { MobileAuthGate } from "@/components/mobile/mobile-auth";
import { useEdgeSwipeBack } from "@/lib/use-edge-swipe-back";
import { Toaster } from "sonner";
import { MotionConfig } from "motion/react";
import "@/styles/globals.css";

const NotePage = lazy(() => import("./pages/note").then((m) => ({ default: m.NotePage })));
const TrashPage = lazy(() => import("./pages/trash").then((m) => ({ default: m.TrashPage })));
const LibraryPage = lazy(() => import("./pages/library").then((m) => ({ default: m.LibraryPage })));
const QuickNotePage = lazy(() => import("./pages/quick-note").then((m) => ({ default: m.QuickNotePage })));
const AuthPasskeyPage = lazy(() => import("./pages/auth-passkey").then((m) => ({ default: m.AuthPasskeyPage })));
const SharedResolvePage = lazy(() => import("./pages/shared-resolve").then((m) => ({ default: m.SharedResolvePage })));
const SettingsPage = lazy(() => import("./pages/settings").then((m) => ({ default: m.SettingsPage })));
const MobileHomePage = lazy(() => import("./pages/mobile/mobile-home").then((m) => ({ default: m.MobileHomePage })));
const MobileSearchPage = lazy(() => import("./pages/mobile/mobile-search").then((m) => ({ default: m.MobileSearchPage })));
const MobileSettingsPage = lazy(() => import("./pages/mobile/mobile-settings").then((m) => ({ default: m.MobileSettingsPage })));
const MobileNotePage = lazy(() => import("./pages/mobile/mobile-note").then((m) => ({ default: m.MobileNotePage })));

function PageFallback() {
    return <div className="min-h-screen bg-[var(--color-paper)]" aria-busy="true" />;
}

async function getDesktopAdapter(): Promise<KernAdapter> {
    const { DesktopAdapter } = await import("@/lib/desktop-adapter");
    const adapter = new DesktopAdapter();
    // NOTE: `sync_from_markdown` is intentionally NOT called on startup. Its
    // importer writes the raw markdown file text straight into the `content`
    // column, but that column must hold ProseMirror JSON — so importing turned
    // every exported note into unparseable plain text and the editor rendered
    // it empty (silent, corpus-wide data loss). Until the importer round-trips
    // through a real markdown→JSON parser, the markdown mirror is EXPORT-ONLY.
    return adapter;
}

async function getMobileAdapter(): Promise<KernAdapter> {
    const { MobileAdapter } = await import("@/lib/mobile-adapter");
    return new MobileAdapter();
}

/** Desktop + web routes. */
function AppRoutes() {
    return (
        <Suspense fallback={<PageFallback />}>
            <Routes>
                <Route element={<AppLayout />}>
                    <Route path="/" element={<HomePage />} />
                    <Route path="/trash" element={<TrashPage />} />
                    <Route path="/recent" element={<LibraryPage view="recent" />} />
                    <Route path="/shared-by-me" element={isTauri ? <Navigate to="/" replace /> : <LibraryPage view="shared-by-me" />} />
                    <Route path="/published" element={isTauri ? <Navigate to="/" replace /> : <LibraryPage view="published" />} />
                    <Route path="/tasks" element={<Navigate to="/" replace />} />
                    <Route path="/calendar" element={<Navigate to="/" replace />} />
                    <Route path="/note/:id" element={<NotePage />} />
                </Route>
                <Route path="/auth/passkey" element={<AuthPasskeyPage />} />
                <Route path="/shared/:token" element={<SharedResolvePage />} />
                <Route path="/settings" element={<SettingsPage />} />
                <Route path="/settings/:section" element={<SettingsPage />} />
                <Route path="/quick-note" element={<QuickNotePage />} />
            </Routes>
        </Suspense>
    );
}

/** Native mobile routes, gated behind a passkey session. */
function MobileRoutes() {
    useEdgeSwipeBack();
    return (
        <MobileAuthGate>
            <Suspense fallback={<PageFallback />}>
                <Routes>
                    <Route path="/m" element={<MobileHomePage />} />
                    <Route path="/m/search" element={<MobileSearchPage />} />
                    <Route path="/m/settings" element={<MobileSettingsPage />} />
                    <Route path="/m/trash" element={<TrashPage />} />
                    <Route path="/m/recent" element={<LibraryPage view="recent" />} />
                    <Route path="/m/note/:id" element={<MobileNotePage />} />
                    {/* Passkey return + share links still resolve without the tab chrome */}
                    <Route path="/auth/passkey" element={<AuthPasskeyPage />} />
                    <Route path="/shared/:token" element={<SharedResolvePage />} />
                    <Route path="*" element={<Navigate to="/m" replace />} />
                </Routes>
            </Suspense>
        </MobileAuthGate>
    );
}

function renderApp(adapter: KernAdapter) {
    createRoot(document.getElementById("root")!).render(
        // NOTE: StrictMode intentionally OFF. Its dev-only double-mount destroys
        // and then reuses each editor's Yjs doc (created in useMemo, torn down by
        // a sibling effect's cleanup), so the collab editor rebinds to a dead doc
        // and edits silently stop registering — most visible in the rapidly
        // remounting quick-note cycler. Production never double-mounts, so this
        // only aligns dev with prod behavior. A StrictMode-safe doc lifecycle is
        // tracked as part of the desktop-Yjs-client work.
        <>
            <MotionConfig reducedMotion="user">
            <BrowserRouter>
                <AdapterProvider adapter={adapter}>
                    <AuthProvider>
                        <NotesProvider>
                            <FoldersProvider>
                                <MediaProvider>
                                    {isTauri ? (
                                        <TabsProvider>
                                            {isTauriMobile ? <MobileRoutes /> : <AppRoutes />}
                                        </TabsProvider>
                                    ) : (
                                        <AppRoutes />
                                    )}
                                </MediaProvider>
                            </FoldersProvider>
                        </NotesProvider>
                    </AuthProvider>
                </AdapterProvider>
            </BrowserRouter>
            </MotionConfig>
            <Toaster
                position={isTauriMobile ? "top-center" : "bottom-center"}
                // On mobile the toaster is top-center; without an offset it renders
                // up under the notch / Dynamic Island. Push it below the safe area.
                offset={isTauriMobile ? "calc(env(safe-area-inset-top) + 12px)" : undefined}
                mobileOffset={isTauriMobile ? "calc(env(safe-area-inset-top) + 12px)" : undefined}
                toastOptions={{
                    style: {
                        fontFamily: "inherit",
                        background: "var(--color-card)",
                        color: "var(--color-ink)",
                        border: "1px solid var(--color-border-warm)",
                    },
                }}
            />
        </>
    );
}

if (isTauriMobile) {
    getMobileAdapter().then(renderApp);
} else if (isTauri) {
    getDesktopAdapter().then(renderApp);
} else {
    renderApp(new WebAdapter());
}
