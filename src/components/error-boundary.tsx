import { Component, type ErrorInfo, type ReactNode } from "react";
import { Link } from "react-router";
import { Compass, TriangleAlert } from "lucide-react";
import { UnavailableState } from "@/components/unavailable-state";
import { useT } from "@/i18n";
import { isChunkError, reloadForNewVersion } from "@/lib/chunk-reload";

function ErrorState({ error }: { error: unknown }) {
    const t = useT();
    const outdated = isChunkError(error);
    return (
        <UnavailableState standalone alert icon={TriangleAlert}
            title={t(outdated ? "errors.page.outdatedTitle" : "errors.page.crashTitle")}
            description={t(outdated ? "errors.page.outdatedDescription" : "errors.page.crashDescription")}>
            <button type="button" className="ui-btn ui-btn-primary" onClick={() => window.location.reload()}>{t("errors.page.reload")}</button>
            <a href="/" className="ui-btn ui-btn-secondary">{t("editor.note.goHome")}</a>
        </UnavailableState>
    );
}

export class ErrorBoundary extends Component<{ children: ReactNode }, { error: unknown; failed: boolean }> {
    state = { error: null as unknown, failed: false };

    static getDerivedStateFromError(error: unknown) {
        return { error, failed: true };
    }

    componentDidCatch(error: unknown, info: ErrorInfo) {
        if (isChunkError(error) && reloadForNewVersion()) return;
        console.error(error, info.componentStack);
    }

    render() {
        return this.state.failed ? <ErrorState error={this.state.error} /> : this.props.children;
    }
}

export function NotFoundPage() {
    const t = useT();
    return (
        <UnavailableState icon={Compass} title={t("errors.page.notFoundTitle")} description={t("errors.page.notFoundDescription")}>
            <Link to="/" className="ui-btn ui-btn-primary">{t("editor.note.goHome")}</Link>
        </UnavailableState>
    );
}
