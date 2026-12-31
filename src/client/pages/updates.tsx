import { ArrowLeft } from "lucide-react";
import { useLocation, useNavigate } from "react-router";
import { useT } from "@/i18n";
import { ReleaseList } from "@/components/release-list";

export default function UpdatesPage() {
    const t = useT();
    const navigate = useNavigate();
    const location = useLocation();
    return (
        <article className="@container mx-auto w-full max-w-5xl px-6 py-8 sm:px-12 sm:py-14">
            <button type="button" className="ui-btn ui-btn-sm ui-btn-ghost" onClick={() =>
                location.state?.fromWorkspace ? navigate(-1) : navigate("/", { replace: true })}>
                <ArrowLeft size={15} />{t("common.back")}
            </button>
            <h1 className="ui-page-title mt-8">{t("auth.updates.title")}</h1>
            <div className="mt-8"><ReleaseList /></div>
        </article>
    );
}
