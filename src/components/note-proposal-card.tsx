import { useSyncExternalStore } from "react";
import { Loader2 } from "lucide-react";
import type { NoteReviewHandle, ReviewResult } from "@/components/note-review";
import { useT } from "@/i18n";
import type { NoteProposal } from "@/lib/note-edits";

const GONE: ReviewResult = { pending: 0, accepted: 0, rejected: 0, outdated: 1 };
const quietButtonClass =
	"rounded-lg px-2.5 py-1.5 text-xs font-medium text-[var(--color-ink-muted)] transition-colors hover:bg-[var(--color-sidebar-active)] hover:text-[var(--color-ink)]";

function ReviewSummary({ review, reviewId }: { review: NoteReviewHandle; reviewId: number }) {
	const t = useT();
	const result = useSyncExternalStore(review.subscribe, () => review.getResult(reviewId)) ?? GONE;
	const outcomes = (["accepted", "rejected", "outdated"] as const).filter((outcome) => result[outcome] > 0);

	return (
		<section className="mt-3 rounded-xl border border-[var(--color-border-warm)] bg-[var(--color-card)] px-3 py-2.5">
			<div aria-live="polite" className="space-y-0.5 text-xs">
				{result.pending > 0 && (
					<p className="font-medium text-[var(--color-ink)]">{t("ai.proposal.pending", { count: result.pending })}</p>
				)}
				{outcomes.length > 0 && (
					<p className="text-[var(--color-ink-muted)]">
						{outcomes.map((outcome) => t(`ai.proposal.outcomes.${outcome}`, { count: result[outcome] })).join(" · ")}
					</p>
				)}
			</div>
			{result.pending > 0 && (
				<div className="-ml-2.5 mt-2 flex items-center gap-1">
					<button type="button" onClick={review.showNext} className={quietButtonClass}>
						{t("ai.proposal.show")}
					</button>
					<button type="button" onClick={() => review.resolveAll(false)} className={`ml-auto ${quietButtonClass}`}>
						{t("ai.proposal.rejectAll")}
					</button>
					<button
						type="button"
						onClick={() => review.resolveAll(true)}
						className="rounded-lg bg-[var(--color-ink)] px-3 py-1.5 text-xs font-medium text-[var(--color-paper)] transition-opacity hover:opacity-90"
					>
						{t("ai.proposal.acceptAll")}
					</button>
				</div>
			)}
		</section>
	);
}

export function NoteProposalCard({
	proposal,
	review,
	reviewId,
}: {
	proposal: NoteProposal;
	review: NoteReviewHandle | undefined;
	reviewId: number | undefined;
}) {
	const t = useT();
	if (proposal.status === "writing") {
		return (
			<p className="mt-2 flex items-center gap-2 text-xs text-[var(--color-ink-muted)]">
				<Loader2 size={13} className="animate-spin" />
				{t("ai.proposal.writing")}
			</p>
		);
	}
	if (proposal.status === "unusable") {
		return <p role="alert" className="mt-2 text-xs text-[var(--color-danger)]">{t("ai.proposal.unusable")}</p>;
	}
	return review && reviewId !== undefined ? <ReviewSummary review={review} reviewId={reviewId} /> : null;
}
