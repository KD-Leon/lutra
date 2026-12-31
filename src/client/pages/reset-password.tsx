import { createRoot } from "react-dom/client";
import { PasswordDialog } from "@/components/password-dialog";
import "@/styles/globals.css";

const token = location.hash.slice(1);
history.replaceState(null, "", location.pathname);
createRoot(document.getElementById("root")!).render(
    <PasswordDialog mode={token ? "reset" : "request"} token={token} onClose={() => location.replace("/settings/account")} />
);
