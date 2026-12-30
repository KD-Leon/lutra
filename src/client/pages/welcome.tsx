import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { createRoot } from "react-dom/client";
import { ArrowUpRight, Check, Clock, Globe, Link2, MessageCircle, MousePointer2, Pause, Play, Wifi, BatteryFull, Palette, MessageSquare, X, Plus, ArrowLeft, History, Star, PanelLeft, Share2, ArrowUp } from "lucide-react";
import { BookVolume, EditionArt } from "@/components/book-volume";
import { PersonAvatar } from "@/components/collaborator-avatar";
import { LinkAccess } from "@/components/link-access";
import { editions } from "@/lib/book-cover";
import { formatShortDate } from "@/lib/date-utils";
import { gridStyle, shelfSlot, META_HEIGHT } from "@/lib/shelf-layout";
import { wallpaperImage } from "@/lib/editor-style";
import { BrandMark } from "@/components/brand";
import { Dialog } from "@/components/dialog";
import { BookArt } from "@/components/book-art";
import { setLanguage, useLanguage, useT } from "@/i18n";
import "@/styles/globals.css";
import "@/styles/blocknote-overrides.css";
import "@/styles/welcome.css";

const scenes = ["writing", "covers", "sharing", "comments", "publish"] as const;
type Scene = typeof scenes[number];
const lastStep = (scene: Scene) => scene === "comments" ? 5 : 3;
const motion = matchMedia("(prefers-reduced-motion: reduce)");
const springBackground = [wallpaperImage("spring"), wallpaperImage("spring", true)].join(", ");

type Frame = { scene: Scene; step: number; phone?: boolean };
const books = [
    ["title", "portico"], ["stars", "orbit"], ["garden", "garden"], ["sea", "tide"], ["letters", "letter"],
    ["dusk", "dusk"], ["island", "lunar"], ["bloom", "olive"], ["river", "ridge"], ["voyage", "clay"],
] as const;
function Shelf({ step, phone }: Pick<Frame, "step" | "phone">) {
    const t = useT();
    const changed = !phone && step >= 2;
    const sort = <div className="ui-segmented"><button aria-pressed>{t("home.recentlyModified")}</button><button>{t("home.dateCreated")}</button></div>;
    return <div className="shelf-demo note-grid-page">
        <div className="flex items-center gap-2 mb-4">
            <h2 className="ui-page-title">{t("common.allNotes")}</h2><span className="ui-count mr-auto">{books.length}</span>
            {!phone && sort}<button className="ui-btn ui-btn-primary"><Plus size={14}/>{t("home.newNote")}</button>
        </div>
        {phone && sort}
        <div className="volumes grid" style={{...gridStyle, "--book-meta": META_HEIGHT + "px"} as CSSProperties}>
            {books.slice(0, phone ? 4 : books.length).map(([title, edition], i) => {
                const cover = !i && changed ? "lagoon" : edition;
                return <div className="book-slot" style={shelfSlot} key={title}>
                    <div className="note-card" data-depth="2">
                        <BookVolume key={cover} cover={cover} title={t(`home.welcome.showcase.${title}`)}><EditionArt edition={cover}/></BookVolume>
                        <span className="book-meta">{formatShortDate(new Date(2026,3,12-i).getTime())}</span>
                    </div>
                </div>;
            })}
        </div>
        {!phone && (step === 1 || step === 2) && <div className="cover-choice">
            <div className="flex justify-between items-center font-semibold">{t("home.cover.change")}<X size={16}/></div>
            <div className="grid grid-cols-4 gap-3 my-4">{editions.map(name => <button key={name} className="book-sample" aria-pressed={name === (changed ? "lagoon" : "portico")}>
                <span className="book-face" data-edition={name}><EditionArt edition={name}/></span><span className="text-xs">{t(`home.cover.${name}`)}</span>
            </button>)}</div>
            <div className="flex items-center justify-between"><span className="text-xs text-ink-muted">{t("home.cover.local")}</span><span>{t("home.cover.reset")}</span></div>
        </div>}
    </div>;
}

function TypeLine({ text }: { text: string }) {
    return <span className="type-line">{Array.from(text).map((char, i) => <span key={i} style={{ animationDelay: (i * .8 / text.length) + "s" }}>{char}</span>)}</span>;
}

function Paper({ scene, step, phone }: Frame) {
    const t = useT();
    const quote = t("home.welcome.showcase.quote");
    const [before, after] = t("home.welcome.showcase.text").split(quote);
    const highlight = scene === "comments" && (phone || step >= 2);
    const thread = scene === "comments" && step >= (phone ? 1 : 3);
    const writing = scene === "writing";
    return <div className="workspace" data-thread={thread}>
        <article className="kern-bn-page">
            <h2 className="kern-note-title-input">{t("home.welcome.showcase.title")}</h2>
            <p>{before}<mark data-active={highlight}>{quote}</mark>{after}{highlight && step >= 2 && <sup className="annotation-pin"><MessageSquare size={14}/>1</sup>}</p>
            {phone && highlight && step === 0 && <span className="annotation-tool tap"><MessageCircle size={18}/>{t("home.welcome.demo.annotate")}</span>}
            {(!writing || step >= 1) && <img src="/spring-walk.webp" alt=""/>}
            {(!writing || step >= 2) && <><h3>{t("home.welcome.showcase.bridge")}</h3>
                <p>{writing ? <TypeLine text={t("home.welcome.showcase.revision")}/> : t("home.welcome.showcase.revision")}</p></>}
        </article>
        {thread && <aside className="discussion">
            <b><MessageCircle/>{step === 1 ? t("home.welcome.demo.annotate") : t("home.welcome.showcase.comments")}</b>
            <blockquote>{quote}</blockquote>
            <b><PersonAvatar name={t("home.welcome.showcase.guest")} size={20}/>{t("home.welcome.showcase.guest")}</b>
            <p>{phone ? <TypeLine text={t("home.welcome.showcase.comment")}/> : t("home.welcome.showcase.comment")}</p>
            {step === 1 && <span className="send-demo tap"><ArrowUp/></span>}
            {step >= (phone ? 5 : 4) && <div className="answer"><b><PersonAvatar name={t("home.welcome.demo.author")} size={20}/>{t("home.welcome.demo.author")}</b><p>{phone ? t("home.welcome.showcase.reply") : <TypeLine text={t("home.welcome.showcase.reply")}/>}</p></div>}
        </aside>}
    </div>;
}

function Screen({ scene, step, phone = false }: Frame) {
    const t = useT();
    const published = scene === "publish";
    const done = step >= 2;
    const sending = published || scene === "sharing";
    const shelf = scene === "covers";
    const viewport = useRef<HTMLDivElement>(null);
    useLayoutEffect(() => {
        const root = viewport.current!;
        const resize = () => {
            const scale = root.clientWidth / (phone ? 390 : 1200);
            if (!scale) return;
            root.style.setProperty("--demo-scale", String(scale));
            if (phone) return;
            const page = root.querySelector<HTMLElement>(".demo-page");
            if (!page) return;
            for (const [name, selector] of [
                ["start", scene === "comments" ? ".annotation-pin" : shelf ? ".book-volume" : ".note-workspace-bar button"],
                ["target", shelf ? '.book-sample [data-edition="lagoon"]' : ".permission > button"],
            ]) {
                const target = page.querySelector<HTMLElement>(selector);
                if (!target) continue;
                const bounds = page.getBoundingClientRect();
                const rect = target.getBoundingClientRect();
                page.style.setProperty("--" + name + "-x", (rect.left + rect.width / 2 - bounds.left) / scale + "px");
                page.style.setProperty("--" + name + "-y", (rect.top + rect.height / 2 - bounds.top) / scale + "px");
            }
        };
        resize();
        const observer = new ResizeObserver(resize);
        observer.observe(root);
        return () => observer.disconnect();
    }, [phone, shelf, step]);
    return <div className={phone ? "handset" : "computer"}><div ref={viewport} className="glass" inert>
        <div className="demo-page note-workspace-shell" data-wallpaper={shelf ? "plain" : "spring"} style={{backgroundImage:shelf ? undefined : springBackground}}>
        {phone && <div className="status">9:41 <i/><Wifi size={16}/><BatteryFull size={20}/></div>}
        <div className="note-workspace-bar flex items-center gap-1 px-3">
            {phone && scene === "comments" ? <span className="guest-label"><MessageCircle size={18}/>{t("home.welcome.showcase.guestAccess")}</span> : <span className="ui-icon-btn"><PanelLeft size={15}/></span>}
            {!shelf && !(phone && scene === "comments") && <>
                <span className="ui-icon-btn"><ArrowLeft size={15}/></span>
                {!phone && <span className="note-workspace-crumb flex items-center text-sm">{t("home.welcome.showcase.title")}</span>}
                <span className="ml-auto"/>
                {[History, Star, MessageSquare, Palette].map((Icon,i) => <span className="ui-icon-btn" key={i}><Icon size={15} strokeWidth={1.7}/></span>)}
                <button className="ui-btn ui-btn-sm ml-1.5"><Share2 size={13}/>{!phone && t("share.title")}</button>
            </>}
        </div>
        {shelf ? <Shelf step={step} phone={phone}/> : phone && sending && step < 3 ? <div className="incoming">
            <Link2/><b>{published ? t("home.welcome.landing.publicPage") : t("home.welcome.landing.incoming")}</b>
            {done && <strong className="tap">{t("home.welcome.showcase.title")} <ArrowUpRight/></strong>}
        </div> : <Paper scene={scene} step={step} phone={phone}/>}
        {!phone && sending && step > 0 && <div className="permission">
            <div className="ui-segmented ui-segmented-tabs flex">{(["share","publish","export"] as const).map(tab => <button key={tab} aria-selected={tab === (published ? "publish" : "share")}>{t(`share.tabs.${tab}`)}</button>)}</div>
            {published ? <>
                <b>{t(done ? "share.publish.liveOnWeb" : "share.publish.heading")}</b>
                <p className="text-xs text-ink-muted">{t(done ? "share.publish.liveHint" : "share.publish.description")}</p>
                <div className="publish-preview" data-wallpaper="spring" style={{backgroundImage:springBackground}}><article><div className="font-semibold">{t("home.welcome.showcase.title")}</div><p>{t("home.welcome.showcase.text")}</p><img src="/spring-walk.webp" alt=""/></article></div>
            </> : <>
                <div className="share-invite"><span className="flex-1 px-2 text-xs text-ink-muted">{t("share.emailPlaceholder")}</span><button disabled className="ui-btn ui-btn-share">{t("share.invite")}</button></div>
                <b className="flex items-center gap-2 border-t border-line pt-3"><Link2 size={16}/>{t("share.viaLink")}</b>
                <LinkAccess mode="comment" onChange={() => {}}/>
                <div className="flex items-center gap-2 text-xs text-ink-muted"><Clock size={14}/><span className="mr-auto">{t("collab.expiry")}</span>{t("collab.expiryNever")}</div>
            </>}
            <button className="ui-btn ui-btn-share">{done ? <Check size={14}/> : <Link2 size={14}/>}{published ? t(done ? "share.publish.liveOnWeb" : "share.publish.createLink") : t(done ? "share.linkCopied" : "share.copyLink")}</button>
        </div>}
        {!phone && (sending || shelf || (scene === "comments" && step === 2)) && <MousePointer2 className="pointer" fill="currentColor"/>}
    </div></div></div>;
}

function Welcome() {
    const t = useT();
    const language = useLanguage();
    const [updatesOpen, setUpdatesOpen] = useState(false);
    const updatesButton = useRef<HTMLButtonElement>(null);
    const [scene, select] = useState<Scene>(scenes[0]);
    const [paused, pause] = useState(motion.matches);
    const [step, advance] = useState(motion.matches ? 3 : 0);
    const [hidden, hide] = useState(document.hidden);
    useEffect(() => {
        const visibility = () => hide(document.hidden);
        const reduce = () => { pause(motion.matches); advance(motion.matches ? lastStep(scene) : 0); };
        document.addEventListener("visibilitychange", visibility);
        motion.addEventListener("change", reduce);
        return () => {
            document.removeEventListener("visibilitychange", visibility);
            motion.removeEventListener("change", reduce);
        };
    }, [scene]);
    function show(next: Scene) {
        if (next === scene) return;
        select(next);
        advance(paused ? lastStep(next) : 0);
    }
    return <main className="showcase" data-paused={paused || hidden || updatesOpen} data-static={paused && step === lastStep(scene)}>
        <title>{t("common.appName")} · {t("home.welcome.title").replace("\n", " ")}</title>
        <meta name="description" content={t("home.welcome.description")}/>
        <link rel="preload" as="image" href="/wallpapers/spring.webp"/>
        <link rel="preload" as="image" href="/wallpapers/thumb/spring.webp"/>
        <header>
            <h1><BrandMark size={36}/>{t("common.appName")}</h1>
            <button ref={updatesButton} aria-haspopup="dialog" aria-label={t("home.welcome.updates")} onClick={() => setUpdatesOpen(true)}>
                <History className="min-[701px]:hidden"/><span className="max-[701px]:hidden">{t("home.welcome.updates")}</span>
            </button>
            <a href="https://github.com/KD-Leon/lutra">GitHub <ArrowUpRight/></a>
            <button onClick={() => setLanguage(language === "zh" ? "en" : "zh")}><Globe/>{t("home.welcome.switchLanguage")}</button>
            <a className="open" href="/">{t("home.welcome.open")}<ArrowUpRight/></a>
        </header>
        <Dialog open={updatesOpen} onClose={() => setUpdatesOpen(false)} onCloseAutoFocus={() => updatesButton.current?.focus()}
            title={t("home.welcome.updates")} panelClassName="w-full max-w-md max-h-[85dvh] overflow-y-auto">
            <div className="ui-dialog-head">
                <h2 className="font-semibold">{t("home.welcome.updates")}</h2>
                <button className="ui-icon-btn" aria-label={t("common.close")} onClick={() => setUpdatesOpen(false)}><X size={16}/></button>
            </div>
            <ol className="px-5 divide-y divide-line">
                {([ ["2026-12-27", "titles"], ["2026-12-26", "library"] ] as const).map(([date, key]) => (
                    <li key={date} className="py-4">
                        <time className="text-xs text-ink-muted" dateTime={date}>{date}</time>
                        <h3 className="mt-1 font-semibold">{t(`home.welcome.changes.${key}.title`)}</h3>
                        <p className="mt-1 text-sm leading-relaxed text-ink-muted">{t(`home.welcome.changes.${key}.body`)}</p>
                    </li>
                ))}
            </ol>
        </Dialog>
        <nav aria-label={t("home.welcome.featuresNav")}>
            {scenes.map(item => <button key={item} aria-pressed={item === scene} onClick={() => show(item)}>
                {t(`home.welcome.showcase.${item}`)}
                {item === scene && <i key={scene} style={{"--beats":lastStep(scene) + 1} as CSSProperties} onAnimationIteration={() => advance(n => Math.min(lastStep(scene), n + 1))} onAnimationEnd={() => show(scenes[(scenes.indexOf(scene) + 1) % scenes.length])}/>}
            </button>)}
        </nav>
        <div className="stage" aria-hidden="true"><BookArt/>
            <div className="devices" key={scene} data-scene={scene} data-step={step}>
                <Screen scene={scene} step={step}/><Screen phone scene={scene} step={step}/>
            </div>
        </div>
        <footer><button onClick={() => pause(!paused)} aria-label={t(paused ? "home.welcome.landing.resume" : "home.welcome.landing.pause")}>{paused ? <Play/> : <Pause/>}</button>
            {scene === "comments" ? t(step < 2 ? "home.welcome.showcase.commentsHint" : step < 4 ? "home.welcome.showcase.locateHint" : "home.welcome.showcase.replyHint") : t(`home.welcome.showcase.${scene}Hint`)}
        </footer>
    </main>;
}

createRoot(document.getElementById("root")!).render(<Welcome />);
