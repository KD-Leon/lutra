import { useEffect, useState } from "react";
import { connectLocal, type LocalConnection } from "@/lib/local-ai";

const RETRY_MS = 3000;

/** Looks for the local bridge while `enabled`, and only while this page is visible. */
export function useLocalConnection(enabled: boolean, retryKey = 0): LocalConnection | null {
	const [connection, setConnection] = useState<LocalConnection | null>(null);
	useEffect(() => {
		if (!enabled) return;
		let stopped = false;
		let looking = false;
		let timer: ReturnType<typeof setTimeout> | undefined;
		const look = async () => {
			if (stopped || looking || document.visibilityState === "hidden") return;
			looking = true;
			try {
				const result = await connectLocal();
				if (stopped) return;
				setConnection(result);
				// The tab may have been hidden while the bridge was answering.
				if (result.status === "problem" && document.visibilityState === "visible") {
					timer = setTimeout(() => { void look(); }, RETRY_MS);
				}
			} finally {
				looking = false;
			}
		};
		const onVisible = () => {
			clearTimeout(timer);
			if (document.visibilityState === "visible") void look();
		};
		document.addEventListener("visibilitychange", onVisible);
		void look();
		return () => {
			stopped = true;
			clearTimeout(timer);
			document.removeEventListener("visibilitychange", onVisible);
		};
	}, [enabled, retryKey]);
	return connection;
}
