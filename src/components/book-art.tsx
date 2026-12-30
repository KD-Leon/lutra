import { memo } from "react";

export const BookArt = memo(function BookArt() {
    return (
        <svg width="0" height="0" className="absolute pointer-events-none" aria-hidden>
            <defs>
                <path id="book-leaf" d="M0 0Q-18-25 6-54Q18-19 0 0M0 0Q2-26 6-54" fillRule="evenodd" />
                <g id="book-sprig">
                    <path d="M0 0Q29-53 13-121" fill="none" stroke="currentColor" strokeWidth="1.6" />
                    <use href="#book-leaf" transform="translate(8 -18) rotate(-53) scale(.92 .94)" />
                    <use href="#book-leaf" transform="translate(14 -36) rotate(40)" />
                    <use href="#book-leaf" transform="translate(17 -58) rotate(-44) scale(.83 .93)" />
                    <use href="#book-leaf" transform="translate(18 -72) rotate(29) scale(.85 .8)" />
                    <use href="#book-leaf" transform="translate(16 -97) rotate(-19) scale(.68 .78)" />
                </g>
                <g id="book-birds" fill="none" stroke="currentColor" strokeLinecap="round" strokeWidth="1.25">
                    <path d="M0 0q6-2 10 3q3-6 8-7M22 9q4-1 7 2q3-5 6-5M32-9q3-1 6 2q3-4 6-4" />
                </g>
                <symbol id="book-ridge" viewBox="0 0 200 150">
                    <circle cx="140" cy="48" r="26" fill="var(--sun)" />
                    <use href="#book-birds" transform="translate(44 45) scale(.8)" />
                    <path fill="var(--far)" d="M0 76l21-5 13 3 48-21 15 5 10-3 29 13 25-7 39 16v73H0Z" />
                    <path fill="var(--near)" d="M0 105l51-21 27-3 26-14 19 8 27-6 50-27v108H0Z" />
                    <path fill="currentColor" d="M0 64q31 3 54 20t73 24l73-22v64H0Z" />
                    <path fill="var(--stock)" opacity=".84" d="M122 86q-42 8 12 14t-9 24q-23 7 22 26H83q-13-18 30-30t12-16q-67-10-3-18" />
                    <path fill="currentColor" d="M200 74l-47 21-14 10 61 18Z" />
                    <g fill="var(--stock)" opacity=".48">
                        {Array.from({length: 11}, (_, i) => <path key={i} d={`M${12 + i * 3} ${102 + i * 4}h${50 - i * 3}l-30 1Z`} />)}
                    </g>
                </symbol>
                <symbol id="book-orbit" viewBox="0 0 200 150">
                    <g transform="rotate(-28 110 82)" fill="none" stroke="currentColor" strokeWidth=".7">
                        {Array.from({length: 14}, (_, i) => <ellipse key={i} cx="106" cy="83" rx={38+i*6} ry={15+i*2.8} opacity={1-i*.044} />)}
                    </g>
                    <circle cx="112" cy="78" r="30" fill="var(--sun)" />
                    <path d="M92 56a30 30 0 0 0 40 44Q102 104 92 56" fill="var(--near)" />
                    <circle cx="56" cy="64" r="8" fill="currentColor" />
                    <path fill="currentColor" d="M152 8l1.6 9L161 19l-7.4 1.5L152 30l-2-9.5L143 19l7-2ZM49 20l1 5 5 1-5 1-1 5-1-5-5-1 5-1Z" />
                    <circle cx="161" cy="123" r="3" fill="var(--sun)" />
                </symbol>
                <symbol id="book-garden" viewBox="0 0 200 150">
                    <circle cx="118" cy="81" r="51" fill="var(--far)" />
                    <g fill="var(--near)" transform="translate(104 172) rotate(24)"><use href="#book-sprig" /></g>
                    <g fill="currentColor" transform="translate(119 166) rotate(-30)"><use href="#book-sprig" /></g>
                    <g fill="var(--sun)">
                        <circle cx="110" cy="56" r="9"/><circle cx="127" cy="48" r="6"/><circle cx="120" cy="67" r="5"/>
                        <circle cx="59" cy="105" r="8"/><circle cx="74" cy="113" r="5"/>
                    </g>
                </symbol>
                <symbol id="book-tide" viewBox="0 0 200 150">
                    <circle cx="83" cy="59" r="33" fill="var(--sun)" />
                    <use href="#book-birds" transform="translate(132 30) scale(.7)" />
                    <path fill="var(--far)" d="M0 59q39-11 80 2t120-9v98H0Z" />
                    <path fill="var(--near)" d="M0 71q32-17 93 2t107-13v90H0Z" />
                    <path fill="currentColor" d="M0 98q46 10 96-14t104 4v62H0Z" />
                    <g fill="none" stroke="var(--stock)" strokeWidth=".85" opacity=".8">
                        {Array.from({length: 17}, (_, i) => <path key={i} transform={`translate(0 ${i*4})`} d={`M0 ${109-i*1.7} Q48 ${116-i*3} 102 91T210 ${104-i*1.9}`} />)}
                    </g>
                </symbol>
                <symbol id="book-portico" viewBox="0 0 200 150">
                    <path fill="var(--far)" d="M40 150V78a64 64 0 0 1 128 0v72Z" />
                    <path fill="var(--near)" d="M62 150V76a48 48 0 0 1 96 0v74Z" />
                    <path fill="var(--stock)" d="M87 150V77a31 31 0 0 1 62 0v73Z" />
                    <circle cx="118" cy="74" r="15" fill="var(--sun)" />
                    <path fill="currentColor" d="M0 150v-8h17v-8h17v-8h17v-8h17v-8h17v-8h64v48Z" />
                    <path fill="var(--sun)" d="M149 102l51 27v21h-51Z" />
                    <path fill="var(--far)" d="M93 102h24l-49 48H18Z" />
                </symbol>
                <symbol id="book-letter" viewBox="0 0 200 150">
                    <g transform="translate(50 48) rotate(-12 60 40)">
                        <rect width="117" height="79" rx="2" fill="var(--far)" stroke="currentColor" />
                        <path d="M1 78l45-41h25l45 41M1 1l54 46q4 3 8 0L116 1" fill="var(--stock)" stroke="currentColor" />
                        <circle cx="59" cy="45" r="10" fill="var(--sun)" />
                        <path d="M53 45l5 1 6-6-5 9Z" fill="var(--stock)" />
                    </g>
                    <g fill="none" stroke="var(--near)" transform="translate(146 45) rotate(13)">
                        <circle r="22" /><circle r="18" strokeDasharray="1 2" strokeWidth="3" />
                        <path d="M-11 3L0-9 12 3M-10 8H9M15 0q8-5 20 0t28 0M15 5q8-5 20 0t28 0M15 10q8-5 20 0t28 0" />
                    </g>
                </symbol>
            </defs>
        </svg>
    );
});
