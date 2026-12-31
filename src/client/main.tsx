import { lazy, Suspense, useRef } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Routes, Route, Navigate, useLocation, useNavigate, useNavigationType, type Location } from "react-router";
import { AdapterProvider } from "@/context/adapter-context";
import { AuthProvider } from "@/context/auth-context";
import { NotesProvider } from "@/context/notes-context";
import { FoldersProvider } from "@/context/folders-context";
import { MediaProvider } from "@/context/media-context";
import { CollaborationProvider } from "@/context/collaboration-context";
import type { KernAdapter } from "@/lib/adapter";
import { WebAdapter } from "@/lib/web-adapter";
import { ClipPage } from "./pages/clip";
import { HomePage } from "./pages/home";
import { NotePage } from "./pages/note";
import { AppLayout } from "@/components/app-layout";
import { LoadingSkeleton } from "@/components/loading-skeleton";
import { Toaster } from "sonner";
import { TooltipLayer } from "@/components/tooltip-layer";
import { ErrorBoundary, NotFoundPage } from "@/components/error-boundary";
import { MotionConfig } from "motion/react";
import "@/styles/globals.css";

const TrashPage = lazy(() => import("./pages/trash").then((m) => ({ default: m.TrashPage })));
const UpdatesPage = lazy(() => import("./pages/updates"));
const LibraryPage = lazy(() => import("./pages/library").then((m) => ({ default: m.LibraryPage })));
const SharedWithMePage = lazy(() => import("./pages/shared-with-me").then((m) => ({ default: m.SharedWithMePage })));
const SharedResolvePage = lazy(() => import("./pages/shared-resolve").then((m) => ({ default: m.SharedResolvePage })));
const SettingsPage = lazy(() => import("./pages/settings").then((m) => ({ default: m.SettingsPage })));
const ConnectPage = lazy(() => import("./pages/connect").then((m) => ({ default: m.ConnectPage })));

const isSettingsPath = (pathname: string) => pathname === "/settings" || pathname.startsWith("/settings/");

function AppRoutes() {
    const location = useLocation();
    const navigationType = useNavigationType();
    const navigate = useNavigate();
    const settingsOpen = isSettingsPath(location.pathname);
    const background = useRef<Location | null>(null);
    const settingsSection = useRef<string | undefined>(undefined);
    const settingsLoaded = useRef(false);
    if (settingsOpen) {
        settingsLoaded.current = true;
        settingsSection.current = location.pathname.split("/")[2];
    } else {
        background.current = location;
    }
    const workspace = settingsOpen
        ? background.current ?? { pathname: "/", search: "", hash: "", state: null, key: "default" }
        : location;

    const closeSettings = () => {
        if (background.current) navigate(-1);
        else navigate("/", { replace: true });
    };

    return (
        <>
        <Suspense fallback={<LoadingSkeleton />}>
            <Routes location={workspace}>
                <Route element={<AppLayout />}>
                    <Route path="/" element={<HomePage />} />
                    <Route path="/artifacts" element={<HomePage artifacts />} />
                    <Route path="/clip" element={<ClipPage />} />
                    <Route path="/trash" element={<TrashPage />} />
                    <Route path="/changelog" element={<UpdatesPage />} />
                    <Route path="/recent" element={<LibraryPage view="recent" />} />
                    <Route path="/shared-with-me" element={<SharedWithMePage />} />
                    <Route path="/shared-by-me" element={<LibraryPage view="shared-by-me" />} />
                    <Route path="/published" element={<LibraryPage view="published" />} />
                    <Route path="/tasks" element={<Navigate to="/" replace />} />
                    <Route path="/calendar" element={<Navigate to="/" replace />} />
                    <Route path="/artifact/:id" element={<NotePage />} />
                    <Route path="/note/:id" element={<NotePage newNoteId={navigationType === "PUSH" ? workspace.state?.newNoteId : undefined} />} />
                    <Route path="*" element={<NotFoundPage />} />
                </Route>
                <Route path="/shared/:token" element={<SharedResolvePage />} />
                <Route path="/connect" element={<ConnectPage />} />
            </Routes>
        </Suspense>
        <Suspense fallback={null}>
            {settingsLoaded.current && (
                <SettingsPage open={settingsOpen} section={settingsSection.current} onClose={closeSettings} />
            )}
        </Suspense>
        </>
    );
}

function renderApp(adapter: KernAdapter) {
    createRoot(document.getElementById("root")!).render(
        // StrictMode double-mounts destroy the shared Yjs document before the editor rebinds.
        <>
            <MotionConfig reducedMotion="user">
            <BrowserRouter>
            <ErrorBoundary>
                <AdapterProvider adapter={adapter}>
                    <AuthProvider>
                        <NotesProvider>
                            <FoldersProvider>
                                <MediaProvider>
                                    <CollaborationProvider>
                                        <AppRoutes />
                                    </CollaborationProvider>
                                </MediaProvider>
                            </FoldersProvider>
                        </NotesProvider>
                    </AuthProvider>
                </AdapterProvider>
            </ErrorBoundary>
            </BrowserRouter>
            </MotionConfig>
            <TooltipLayer />
            <Toaster
                position="bottom-center"
                gap={8}
                toastOptions={{
                    style: {
                        fontFamily: "inherit",
                        fontSize: "13px",
                        fontWeight: 500,
                        padding: "9px 12px",
                        gap: "8px",
                        borderRadius: "10px",
                        background: "var(--color-card)",
                        color: "var(--color-ink)",
                        border: "1px solid var(--ui-line)",
                        boxShadow: "var(--shadow-floating)",
                    },
                }}
            />
        </>
    );
}

renderApp(new WebAdapter());
