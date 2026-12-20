const path = require("node:path");
const sharp = require("sharp");

const size = 64;
const columns = 24;
const frames = 360;
const width = columns * size;
const height = frames / columns * size;

// Each entry gives the strike frame, horizontal position, echo delay and lifetime
const storms = [
    { icon: 20, strikes: [
        [-2, 23, 0, 20], [35, 33, 6, 24], [81, 45, 0, 18], [111, 22, 0, 21], [158, 43, 8, 26],
        [195, 34, 0, 17], [236, 22, 5, 21], [282, 41, 0, 22], [315, 33, 0, 18]
    ] },
    { icon: 21, offset: 28, strikes: [
        [-12, 32, 0, 23], [21, 41, 0, 18], [63, 23, 8, 26], [109, 31, 0, 17], [141, 20, 6, 23],
        [184, 41, 0, 18], [218, 23, 0, 22], [264, 30, 7, 24], [312, 44, 0, 21]
    ] },
    { icon: 22, offset: 198, strikes: [
        [-7, 41, 0, 22], [25, 20, 7, 25], [69, 32, 0, 20], [99, 44, 0, 19], [152, 20, 6, 24],
        [190, 42, 0, 18], [226, 34, 0, 21], [267, 20, 0, 20], [300, 33, 7, 25]
    ] }
];

function smooth(t) {
    t = Math.max(0, Math.min(1, t));
    return t * t * (3 - 2 * t);
}

function light(id, color) {
    return '<radialGradient id="' + id + '">' +
        [[0, 1], [.21, .8], [.45, .42], [.72, .13], [1, 0]].map(([r, alpha]) =>
            '<stop offset="' + r + '" stop-color="' + color + '" stop-opacity="' + alpha + '"/>').join("") +
        '</radialGradient>';
}

const cloud = '<path transform="matrix(1.466667 0 0 1.466667 -4 -4)" d="M12 31.5a5 5 0 0 1 1-11A9 9 0 0 1 32 16a6 6 0 0 1 2 15.5z"/>';
const defs = [
    '<clipPath id="cloud">' + cloud + '</clipPath>',
    '<linearGradient id="sky" gradientUnits="userSpaceOnUse" x1="0" y1="8" x2="0" y2="42">',
    '<stop stop-color="#a5cdff"/><stop offset="1" stop-color="#96bff5"/></linearGradient>',
    light("skyLight", "#e1f1ff"), light("white", "#f7fbff"), light("warm", "#ffeca3"),
    light("rim", "#ffdd61"), light("glow", "#ffc23d"),
    '<path id="bolt" stroke-width="1.36" stroke-linejoin="round" d="M-3.08 .74H3.5L1.09 5.85H5.16L-3.62 13.82L-1.42 6.62H-5.13Z"/>',
    '<linearGradient id="gold" x2="0" y2="1"><stop stop-color="#ffdb42"/><stop offset=".5" stop-color="#ffc01b"/><stop offset="1" stop-color="#ffac07"/></linearGradient>',
    '<linearGradient id="hot" x2="0" y2="1"><stop stop-color="#fffff2"/><stop offset=".5" stop-color="#fff9c1"/><stop offset="1" stop-color="#ffdf63"/></linearGradient>',
    '<linearGradient id="water" x2="0" y2="1"><stop stop-color="#95dfff"/><stop offset="1" stop-color="#60b6fa"/></linearGradient>',
    '<path id="rain" fill="url(#water)" d="M0 -5.15C.82 -3.2 2.67 -.4 2.67 1.24a2.67 2.67 0 1 1-5.34 0C-2.67-.4-.78-3.2 0-5.15Z"/>',
    '<radialGradient id="ice" fx=".32" fy=".29" r=".55"><stop stop-color="#fff"/><stop offset=".52" stop-color="#bdeeff"/><stop offset="1" stop-color="#6bc3f7"/></radialGradient>',
    '<circle id="hail" r="3.05" fill="url(#ice)"/>'
].join("");

function drops(hail) {
    const count = hail ? 69 : 78;
    let seed = hail ? 157124 : 77815;
    function random(low, high) {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        return low + (high - low) * seed / 4294967296;
    }
    const items = Array.from({ length: count }, (_, i) => {
        const scale = random(.56, 1.05);
        const duration = (hail ? 22 : 20.3) * (1 + (.81 - scale) * .29 + random(-.06, .065));
        const start = (i + random(-.19, .19)) * frames / count;
        return { scale, duration, start, angle: random(.24, .42), drift: random(-.66, 1.8), bounce: random(1.6, 2.95) };
    });

    // Balance the thirds while separating simultaneous falls across the loop boundary
    const balance = [0, 0, 0];
    const spacing = [0, 12, 10, 7.8, 5.2, 2];
    const penalty = [0, 2.9, 2.1, 1.45, .79, .34];
    for (let i = 0; i < count; i++) {
        let best = -Infinity;
        for (let j = 0; j < 110; j++) {
            const third = j % 3;
            // Leave room under the rounded cloud edges for slant, bounce and particle radius
            const x = 19.5 + 12 * third + random(-1, 1) * (third === 1 ? 6 : 4.7);
            let score = random(0, 4) - balance[third] * 2;
            if (balance[third] >= count / 3) { continue; }
            for (let k = 0; k < i; k++) {
                const gap = Math.min(i - k, count + k - i);
                if (gap > 5) { continue; }
                const distance = Math.abs(x - items[k].x);
                score -= Math.max(0, spacing[gap] - distance) * penalty[gap];
            }
            if (score > best) {
                items[i].x = x;
                items[i].third = third;
                best = score;
            }
        }
        balance[items[i].third]++;
    }
    return items;
}

function particle(item, hail, frame) {
    const t = (frame - item.start + frames) % frames / item.duration;
    if (t >= 1) { return ""; }
    const fade = smooth(t / .17) * smooth((1 - t) / .225);
    const scale = item.scale * (.8 + .2 * fade);
    let x, y;
    if (hail) {
        const fall = Math.min(1, t / .674);
        const bounce = Math.max(0, (t - .674) / (1 - .674));
        x = item.x + 1.6 - 2.75 * fall + bounce * item.drift;
        y = 45.55 + (61.1 - 3.05 * item.scale - 45.55) * fall * (.25 + .75 * fall) - 4 * item.bounce * bounce * (1 - bounce);
    } else {
        const distance = (t * (.7 + .3 * t) - .5) * (16.95 - item.scale * 4.4);
        x = item.x - distance * Math.tan(item.angle);
        y = 53.15 + distance;
    }
    const rotation = hail ? 0 : item.angle * 180 / Math.PI;
    return '<use xlink:href="#' + (hail ? "hail" : "rain") + '" opacity="' + fade +
        '" transform="translate(' + x + ' ' + y + ') scale(' + scale + ') rotate(' + rotation + ')"/>';
}

function glow(id, x, y, rx, ry, alpha) {
    return '<ellipse cx="' + x + '" cy="' + y + '" rx="' + rx + '" ry="' + ry + '" fill="url(#' + id + ')" opacity="' + alpha + '"/>';
}

function flash(age) {
    return age < 0 ? 0 : Math.exp(-Math.max(0, age - .65) / 2.45);
}

function lightning(strikes, frame) {
    for (const [at, x, echo, end] of strikes) {
        const age = (frame - at + frames + 5) % frames - 5;
        if (age > end) { continue; }
        const second = echo ? flash(age - echo) : 0;
        const hot = Math.min(1, flash(age) + .72 * second);
        const pre = smooth((age + 4.5) / 4.5) * .45;
        const air = Math.min(1, (pre + .54 * hot) * (1 - smooth((age - 1) / 11)) + .33 * second);
        const light = air * .86;
        const inside = glow("skyLight", 32, 30, 39, 32, light * .69) +
            glow("white", x, 37, 17, 14, light * .75) + glow("warm", x, 42, 12, 6.8, light * .85);
        let outside = glow("rim", x, 43.5, 14, 7, .23 * air);
        if (age >= 0) {
            // Light the whole bolt at once and change only its brightness until it fades
            const dip = echo && age < echo ? .44 * smooth((age - 2) / (echo - 2)) : 0;
            const alpha = smooth((end - age) / (end * .59)) * (1 - dip);
            outside += glow("glow", x, 49, 10, 12, .15 * alpha + .41 * hot) +
                '<g transform="translate(' + x + ' 43.6) scale(.92)" opacity="' + alpha + '">' +
                '<use xlink:href="#bolt" fill="url(#gold)" stroke="url(#gold)"/>' +
                '<use xlink:href="#bolt" fill="url(#hot)" stroke="url(#hot)" opacity="' + hot + '"/></g>';
        }
        return { inside, outside };
    }
    return { inside: "", outside: "" };
}

async function render({ icon, strikes, offset = 0 }) {
    const hail = icon === 22;
    const items = icon === 20 ? [] : drops(hail);
    let svg = '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="' +
        width + '" height="' + height + '"><defs>' + defs + '</defs>';
    for (let frame = 0; frame < frames; frame++) {
        const x = frame % columns * size;
        const y = Math.floor(frame / columns) * size;
        const { inside, outside } = lightning(strikes, frame);
        const precipitation = items.map(item => particle(item, hail, frame + offset)).join("");
        svg += '<g transform="translate(' + x + ' ' + y + ')">' +
            '<g clip-path="url(#cloud)"><rect width="64" height="44" fill="url(#sky)"/>' + inside + '</g>' +
            precipitation + outside + '</g>';
    }
    // Quantize at the original SVG coordinates before packing wider rows for better compression
    const indexed = await sharp(Buffer.from(svg + '</svg>'), { density: 216 }).resize(width, height)
        .png({ palette: true, dither: 0 }).toBuffer();
    const source = await sharp(indexed).ensureAlpha().raw().toBuffer();
    const packed = Buffer.alloc(source.length);
    const stride = size * 4;
    const outputColumns = 60;
    const offsetOf = (frame, y, cols) => ((Math.floor(frame / cols) * size + y) * cols + frame % cols) * stride;
    for (let frame = 0; frame < frames; frame++) {
        for (let y = 0; y < size; y++) {
            const start = offsetOf(frame, y, columns);
            source.copy(packed, offsetOf(frame, y, outputColumns), start, start + stride);
        }
    }
    await sharp(packed, { raw: { width: size * outputColumns, height: frames / outputColumns * size, channels: 4 } })
        .png({ palette: true, dither: 0, compressionLevel: 9 })
        .toFile(path.resolve(__dirname, "../src/weather-storm-" + icon + ".png"));
}

async function main() {
    for (const storm of storms) { await render(storm); }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
