// The brand otter (public/logo.svg) rigged for motion: the same outline drawn
// three times, clipped to the body, tail and forearm so each can move on its own
// joint. The round caps at the joints hide the cuts while the parts rotate.
// Animation lives in globals.css under `.kern-otter`.
const OUTLINE =
    "M458.3 43C441 44.8 426.7 50.4 422.3 57.2C414.2 69.4 423.4 82.8 456.5 107.2C490.5 132.3 497.8 137.8 507.4 145.4C541.3 172.3 569.7 202.7 591.5 235.5C634.1 299.5 643 361.4 619.1 427.6C615.9 436.7 608 454.1 606.4 455.9C606.2 456.1 603.2 453.6 599.8 450.4C585.2 436.4 566.7 428.4 544.6 426.4C540.4 426 537 425.4 537.1 425.1C537.1 424.8 540.1 422.3 543.7 419.5C573.2 397 579.1 358.8 556.3 338C527 311.2 466.3 331.6 426.8 381.6C412.3 399.9 389.4 439.9 381 461.7C380.5 462.9 375.7 467.2 370.2 471.3C317 511.7 253.6 524.8 199.1 506.8L192.7 504.7 203.3 501C215.8 496.6 220.3 494.1 230.5 485.9C237.9 479.9 242 475.6 259.5 455.7C281 431 302.8 415.4 326.5 407.4C339.3 403.2 350.4 401.4 370.9 400.2C386.6 399.3 387.5 399.1 393.8 395.9C403.2 391.1 406.5 385.7 406.5 375.1C406.4 359 394.2 346 374 340.4C360 336.5 331.7 337.7 310 343.1C246.6 358.7 180.9 399.1 154.8 438.5C147.1 450.1 144.8 455 142.3 465.4C141.3 469.6 140.3 473 140 473C138 473 121.4 455.7 114 445.9C94.1 419.5 85.7 395.9 85.6 366.5C85.5 336 94.8 312 115.6 288.8C135.1 267.1 156.7 253.8 197 238.8C240.8 222.4 256.8 211.6 274.8 186.3C286.3 170.2 292.8 165.6 304 165.6C319.9 165.6 327.3 177.2 325.5 199.3C323.4 226.9 313.4 244.6 282.3 275.7C258.7 299.3 251 312 251 327.2C251 340 257.7 346.7 269.5 345.8C276.3 345.2 284.4 341.5 283.6 339.4C278.8 327 282.6 308.7 293 293.5C294.5 291.3 299.2 285.4 303.5 280.5C323 257.8 332.8 235.8 335 209.3C337.7 176.5 328.6 143.7 312.8 129.5C302 119.7 291.3 119.4 272.3 128.2C257.7 135 253.9 135.7 244.5 133.5C213 126.2 189.9 126.3 159.3 134C111.3 146.1 76.6 172.2 55.9 211.9C52 219.3 51 220.5 46.5 222.7C9.5 241.5 -3.8 275.9 17.2 298.6C19.4 301 22.9 304 24.9 305.2C26.9 306.4 28.6 307.4 28.7 307.5C28.9 307.6 27.8 312.1 26.4 317.6C14.6 364.2 15.7 411.8 29.9 460.8C43.9 509.2 79 563.4 121 601.7C202 675.6 304.6 703.8 416 683C470.4 672.8 524.7 648.8 568.5 615.7C655 550.3 708.3 454.6 719.5 344.5C730.8 234.1 675.6 121 586.1 71.6C547.4 50.2 496.9 38.9 458.3 43ZM196.7 177.4C184.4 181.8 176 193.7 176 206.5C176 212.4 176.7 212.5 180.9 207.2C192.8 192.2 208.9 186.3 228 190C230.5 190.4 232.7 190.6 232.9 190.4C234.1 189.2 221.9 179.2 217.5 177.7C211.7 175.7 201.9 175.6 196.7 177.4Z";

const TAIL_AREA = "M400 20H740V390H600V300L400 150Z";
const ARM_AREA = "M411 332H320L290 345L271 350L200 376L132 436L140 474L193 505L264 462L332 412L398 402L411 378Z";

// One wave is 182 units long; the spare length on the right lets it loop seamlessly.
const WAVE = "q45.5 -22 91 0t91 0".repeat(6);

import { useId } from "react";

export function Otter({ className = "" }: { className?: string }) {
    const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
    const bodyClip = `kern-otter-body-${uid}`;
    const tailClip = `kern-otter-tail-${uid}`;
    const armClip = `kern-otter-arm-${uid}`;
    const shoreGrad = `kern-otter-shore-${uid}`;
    const waterMask = `kern-otter-water-${uid}`;
    return (
        <svg viewBox="0 0 728 660" className={`kern-otter ${className}`} aria-hidden="true" focusable="false">
            <defs>
                <clipPath id={bodyClip}>
                    <path clipRule="evenodd" d={`M-40 -40H780V780H-40Z${TAIL_AREA}${ARM_AREA}`} />
                </clipPath>
                <clipPath id={tailClip}><path d={TAIL_AREA} /></clipPath>
                <clipPath id={armClip}><path d={ARM_AREA} /></clipPath>
                <linearGradient id={shoreGrad}>
                    <stop offset="0" stopColor="#fff" stopOpacity="0" />
                    <stop offset="0.12" stopColor="#fff" />
                    <stop offset="0.88" stopColor="#fff" />
                    <stop offset="1" stopColor="#fff" stopOpacity="0" />
                </linearGradient>
                <mask id={waterMask} maskUnits="userSpaceOnUse" x="-30" y="480" width="788" height="250">
                    <rect x="-30" y="480" width="788" height="250" fill={`url(#${shoreGrad})`} />
                </mask>
            </defs>

            <g className="kern-otter-float">
                <g className="kern-otter-rock">
                    {/* Keeps the white belly opaque when note text scrolls behind it. */}
                    <circle className="kern-otter-belly" cx="345" cy="385" r="285" />
                    <g className="kern-otter-ink">
                        <path clipPath={`url(#${bodyClip})`} fillRule="evenodd" d={OUTLINE} />
                        <g className="kern-otter-tail">
                            <path clipPath={`url(#${tailClip})`} fillRule="evenodd" d={OUTLINE} />
                            <circle cx="669" cy="391" r="40" />
                        </g>
                        <g className="kern-otter-arm">
                            <path clipPath={`url(#${armClip})`} fillRule="evenodd" d={OUTLINE} />
                            <circle cx="166" cy="490" r="30" />
                        </g>
                    </g>
                    <g className="kern-otter-eye">
                        <circle className="kern-otter-ink" cx="204" cy="195" r="33" />
                        <circle className="kern-otter-belly" cx="206" cy="194" r="21" />
                        <circle className="kern-otter-ink" cx="201" cy="191" r="11" />
                    </g>
                </g>
            </g>

            <g mask={`url(#${waterMask})`}>
                <path className="kern-otter-wave" d={`M-60 578${WAVE}V760H-60Z`} />
                <path className="kern-otter-wave kern-otter-wave--near" d={`M-60 622${WAVE}`} />
            </g>
        </svg>
    );
}
