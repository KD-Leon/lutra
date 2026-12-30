import type { ReactNode } from "react";
import { editions, type Cover, type Edition } from "@/lib/book-cover";
import "@/styles/books.css";

export function EditionArt({ edition }: { edition: Edition }) {
    return <svg className="book-art" viewBox="0 0 200 150" aria-hidden>
        <use href={"#book-" + editions[editions.indexOf(edition) % 6]} />
    </svg>;
}

export function BookVolume({ cover, title, preview, tabs, children, badges }: {
    cover: Cover; title: string; preview?: string; tabs?: ReactNode; children: ReactNode; badges?: ReactNode;
}) {
    return <span className="book-volume" data-edition={cover.startsWith("media:") ? "photo" : cover}>
        <span className="book-pages">{preview && <span className="book-excerpt">{preview}</span>}</span>
        {tabs}
        <span className="book-face">
            {children}
            <span className="book-name">{title}</span>
            {badges}
        </span>
    </span>;
}
