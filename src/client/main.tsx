import { lazy, Suspense } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Routes, Route, Navigate } from "react-router";
import { AdapterProvider } from "@/context/adapter-context";
import { AuthProvider } from "@/context/auth-context";
import { NotesProvider } from "@/context/notes-context";
import { FoldersProvider } from "@/context/folders-context";
import { MediaProvider } from "@/context/media-context";
import type { KernAdapter } from "@/lib/adapter";
import { WebAdapter } from "@/lib/web-adapter";
import { HomePage } from "./pages/home";
import { AppLayout } from "@/components/app-layout";
import { Toaster } from "sonner";
import { MotionConfig } from "motion/react";
import "@/styles/globals.css";

const NotePage = lazy(() => import("./pages/note").then((m) => ({ default: m.NotePage })));
const TrashPage = lazy(() => import("./pages/trash").then((m) => ({ default: m.TrashPage })));
const LibraryPage = lazy(() => import("./pages/library").then((m) => ({ default: m.LibraryPage })));
const SharedResolvePage = lazy(() => import("./pages/shared-resolve").then((m) => ({ default: m.SharedResolvePage })));
const SettingsPage = lazy(() => import("./pages/settings").then((m) => ({ default: m.SettingsPage })));
const ConnectPage = lazy(() => import("./pages/connect").then((m) => ({ default: m.ConnectPage })));

function PageFallback() {
    return <div className="min-h-screen bg-[var(--color-paper)]" aria-busy="true" />;
}

function AppRoutes() {
    return (
        <Suspense fallback={<PageFallback />}>
            <Routes>
                <Route element={<AppLayout />}>
                    <Route path="/" element={<HomePage />} />
                    <Route path="/trash" element={<TrashPage />} />
                    <Route path="/recent" element={<LibraryPage view="recent" />} />
                    <Route path="/shared-by-me" element={<LibraryPage view="shared-by-me" />} />
                    <Route path="/published" element={<LibraryPage view="published" />} />
                    <Route path="/tasks" element={<Navigate to="/" replace />} />
                    <Route path="/calendar" element={<Navigate to="/" replace />} />
                    <Route path="/note/:id" element={<NotePage />} />
                </Route>
                <Route path="/shared/:token" element={<SharedResolvePage />} />
                <Route path="/connect" element={<ConnectPage />} />
                <Route path="/settings" element={<SettingsPage />} />
                <Route path="/settings/:section" element={<SettingsPage />} />
            </Routes>
        </Suspense>
    );
}

function renderApp(adapter: KernAdapter) {
    createRoot(document.getElementById("root")!).render(
        // StrictMode double-mounts destroy the shared Yjs document before the editor rebinds.
        <>
            <MotionConfig reducedMotion="user">
            <BrowserRouter>
                <AdapterProvider adapter={adapter}>
                    <AuthProvider>
                        <NotesProvider>
                            <FoldersProvider>
                                <MediaProvider>
                                    <AppRoutes />
                                </MediaProvider>
                            </FoldersProvider>
                        </NotesProvider>
                    </AuthProvider>
                </AdapterProvider>
            </BrowserRouter>
            </MotionConfig>
            <Toaster
                position="bottom-center"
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

renderApp(new WebAdapter());
