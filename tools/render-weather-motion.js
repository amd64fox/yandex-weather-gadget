const path = require("node:path");
const sharp = require("sharp");

const src = path.resolve(__dirname, "../src");
const width = 48;
const height = 20;
const columns = 60;
const frames = 120;

const shapes = [
    '<path id="rain" fill="#70befc" d="M0 -5.2C.75 -3.2 2.8 .2 2.8 1.6a2.8 2.8 0 1 1-5.6 0C-2.8 .2-.75-3.2 0-5.2Z"/>',
    '<g id="snow" stroke="#88deff" stroke-width="1.85" stroke-linecap="round">' +
        '<path d="M-4.25 0H4.25 M-2.125 -3.68L2.125 3.68 M-2.125 3.68L2.125 -3.68"/></g>',
    '<g id="crystal" stroke="#91e4ff" fill="none" stroke-linecap="round">' +
        Array.from({ length: 6 }, (_, i) => '<g transform="rotate(' + i * 60 + ')">' +
            '<path stroke-width="1.65" d="M0 0V-4.6"/><path stroke-width="1" d="M-1.15 -3.8L0 -2.55L1.15 -3.8"/></g>').join("") + '</g>',
    '<radialGradient id="ice" cx="34%" cy="28%" r="74%">' +
        '<stop stop-color="#f6feff"/><stop offset="0.5" stop-color="#b6eaff"/><stop offset="1" stop-color="#6cbbec"/></radialGradient>',
    '<path id="hail" fill="url(#ice)" d="M-3.4 .2C-3.4-1.6-2-3.5-.1-3.5C1.9-3.5 3.4-1.7 3.4 .1C3.4 2.2 1.9 3.4-.2 3.4C-2.1 3.4-3.4 2-3.4 .2Z"/>'
].join("");

function smooth(t) {
    t = Math.max(0, Math.min(1, t));
    return t * t * (3 - 2 * t);
}

// The horizontal positions form a loop, including the last few falls still visible on frame zero
function falls(type, centres, { speed = 1, phase = 0 } = {}) {
    const sizes = [1, 0.6, 0.88, 0.72, 1.01, 0.59, 0.9, 0.68];
    const lifetime = { rain: 22, snow: 48, hail: 24 }[type];
    return centres.map((x, i) => {
        const seed = i * 2.4 + phase;
        const scale = sizes[i % sizes.length] + 0.03 * Math.sin(seed * 3);
        const start = ((i + 0.12 * Math.sin(seed)) * frames / centres.length + phase) % frames;
        const duration = lifetime * (1 + 0.28 * (0.80 - scale) + 0.06 * Math.cos(seed)) / speed;
        return { type, x, scale, start, duration, seed };
    });
}

// The two choices in each half start new falls without interrupting those already in flight
const sleet = [
    [
        ...falls("snow", [9, 20, 29, 40, 31, 8, 19, 30], { speed: 1.23, phase: 11 }),
        ...falls("rain", [41, 29, 35, 11, 39, 7, 16, 22, 14, 41, 17, 40, 31, 7, 34, 37], { phase: 14 })
    ],
    [
        ...falls("snow", [39, 28, 17, 8, 16, 40, 31, 21], { speed: 1.23, phase: 11 }),
        ...falls("rain", [14, 23, 7, 35, 41, 32, 40, 26, 31, 24, 29, 21, 12, 41, 7, 10], { phase: 14 })
    ]
];

function mix(first, second) {
    return sleet[first].filter(p => p.start < frames / 2).concat(sleet[second].filter(p => p.start >= frames / 2));
}

// Tracks 0–5 are shared by the daytime, nighttime and overcast versions of each icon
const tracks = [
    falls("rain", [30, 12, 21, 39, 12, 29, 11, 36, 22, 7, 33, 18, 40, 26, 13, 39], { speed: 0.93 }),
    falls("rain", [13, 38, 30, 21, 8, 34, 13, 39, 26, 9, 32, 12, 40, 23, 13, 34, 25, 40, 12, 18, 33, 21, 41, 27]),
    falls("rain", [15, 40, 22, 29, 7, 40, 14, 23, 31, 7, 15, 21, 34, 7, 40, 22, 13, 26, 41, 32, 17, 9, 23, 30, 38, 7, 22, 29, 11, 41, 33, 14, 23, 39, 31, 7], { speed: 1.15 }),
    falls("snow", [11, 34, 22, 8, 35, 24], { speed: 0.93 }),
    falls("snow", [9, 35, 19, 8, 30, 18, 40, 7, 26, 41]),
    falls("snow", [39, 27, 8, 18, 36, 23, 8, 39, 27, 14, 40, 30, 8, 19], { speed: 1.17 }),
    mix(0, 0),
    falls("hail", [17, 27, 40, 18, 29, 7, 30, 41, 13, 30, 20, 38, 8, 41, 15, 28, 36, 9]),
    mix(1, 0), mix(0, 1), mix(1, 1)
];

function draw(particle, frame) {
    const { type, scale, start, duration, seed } = particle;
    const p = (frame - start + frames) % frames / duration;
    if (p >= 1) { return ""; }
    const fade = smooth(p / 0.19) * smooth((1 - p) / 0.23);
    let { x } = particle;
    let y, angle, shape = type;
    if (type === "rain") {
        const travel = p * (0.68 + 0.32 * p);
        angle = 20 + 4 * Math.sin(seed);
        x += (0.49 - travel) * 13 * Math.tan(angle * Math.PI / 180);
        y = 10.35 + (travel - 0.5) * (16 - 4.8 * scale);
    } else if (type === "snow") {
        const sway = Math.sin(2 * Math.PI * p + seed);
        x += 2.9 * (0.5 - p) + 1.55 * sway;
        y = 10 + (p - 0.5) * (15.8 - 5.2 * scale);
        angle = seed * 31 + (Math.cos(seed) > 0 ? 1 : -1) * (90 * p + 12 * sway);
        if (scale >= 0.81) { shape = "crystal"; }
    } else {
        const impact = 0.67 + 0.035 * Math.sin(seed);
        const t = (p - impact) / (1 - impact);
        const floor = 18.4 - 3.7 * scale;
        if (p < impact) {
            const fall = p / impact;
            x += 2.1 - 3.2 * fall;
            y = 4 + (floor - 4) * fall * (0.32 + 0.68 * fall);
        } else {
            x += -1.1 + (2.1 * Math.sin(seed) - 0.7) * t;
            y = floor - (6.5 + 2.5 * Math.cos(seed)) * t * (1 - t);
        }
        angle = 8 * Math.sin(seed + p * 3);
    }
    const size = scale * (0.69 + 0.31 * fade);
    return '<use xlink:href="#' + shape + '" opacity="' + fade + '" transform="translate(' + x + ' ' + y + ') rotate(' + angle + ') scale(' + size + ')"/>';
}

async function main() {
    const w = width * columns;
    const h = height * tracks.length * frames / columns;
    let svg = '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="' + w + '" height="' + h + '"><defs>' + shapes + '</defs>';
    for (let row = 0; row < tracks.length; row++) {
        for (let i = 0; i < frames; i++) {
            const x = i % columns * width;
            const y = Math.floor((row * frames + i) / columns) * height;
            svg += '<g transform="translate(' + x + ' ' + y + ')">' + tracks[row].map(p => draw(p, i)).join("") + '</g>';
        }
    }
    await sharp(Buffer.from(svg + '</svg>'), { density: 288 }).resize(w, h)
        .png({ palette: true, colours: 192, dither: 0, compressionLevel: 9 }).toFile(path.join(src, "weather-motion.png"));
}

main().catch(error => { console.error(error); process.exitCode = 1; });
