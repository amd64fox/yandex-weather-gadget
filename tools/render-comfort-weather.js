const path = require("node:path");
const sharp = require("sharp");

const width = 192;
const period = 32;
const copies = 3;
let seed = 12086;

function random() {
    seed = (1664525 * seed + 1013904223) >>> 0;
    return seed / 4294967296;
}

function scatter(columns, rows, shape) {
    let svg = "";
    for (let y = 0; y < rows; y++) {
        const offset = random();
        for (let x = 0; x < columns; x++) {
            const left = ((x + offset + random() * 0.8) / columns % 1) * width;
            const top = (y + random()) / rows * period;
            svg += `<g transform="translate(${left} ${top})">${shape(random())}</g>`;
        }
    }
    return svg;
}

function snow(windy) {
    return scatter(17, 4, size => {
        const radius = 0.58 + 1.03 * size;
        const stretch = windy ? 1.88 : 1.08;
        const tilt = windy ? -40 : -8;
        return `<ellipse rx="${radius}" ry="${radius * stretch}" transform="rotate(${tilt})" opacity="${0.32 + size * 0.22}"/>`;
    });
}

function rain(windy) {
    const drops = scatter(15, 3, size => {
        const length = (windy ? 6 : 3) + 6 * size;
        const tilt = windy ? -40 : -7;
        return `<path transform="rotate(${tilt})" opacity="${0.31 + size * 0.32}" d="M0 -${length} Q1.6 1 0 1 Q-1.6 1 0 -${length}"/>`;
    });
    const ripples = scatter(windy ? 7 : 10, 2, size => {
        const r = 2.1 + size * 3.9;
        return `<g fill="none" stroke="white" opacity="${0.45 - size * 0.21}"><circle r="${r}"/><circle r="${r * 0.49}" opacity=".6"/></g>`;
    });
    return drops + ripples;
}

function streams() {
    return scatter(4, 5, size => `<g opacity="${0.21 + size * 0.26}" transform="scale(${0.6 + size})">
        <path d="M-19 0 Q11 -1.6 12 0 Q10 1.3 -19 0"/>
        <path d="M-1 2.6 Q16 1.7 16 2.6 Q14 3.4 -1 2.6" opacity=".55"/></g>`);
}

function storm() {
    return scatter(8, 2, size => `<g transform="scale(${0.82 + size * 0.58})" opacity=".72">
        <path d="M4 -11 L-3 1 L.4 .3 L-4 12 L3 -2 L-.5 -1Z"/>
        <path d="M-1 -2 L-5 -3 L-9 3 L-5 -4 L0 -3Z" opacity=".62"/></g>`);
}

async function tile(shapes) {
    // Sample the central copy so the resampling kernel sees adjoining tiles on all four sides
    let svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${width * 3}" height="${period * 3}">
        <defs><g id="marks" fill="white">${shapes}</g></defs>`;
    for (let y = 0; y < 3; y++) {
        for (let x = 0; x < 3; x++) {
            svg += `<use xlink:href="#marks" x="${x * width}" y="${y * period}"/>`;
        }
    }
    return sharp(Buffer.from(svg + "</svg>"), { density: 288 })
        .resize(width * 3, period * 3)
        .extract({ left: width, top: period, width, height: period })
        .extractChannel("alpha").raw().toBuffer();
}

async function main() {
    const masks = await Promise.all([snow(false), snow(true), rain(false), rain(true), streams(), storm()].map(tile));
    const height = period * copies * masks.length;
    const alpha = Buffer.concat(masks.flatMap(mask => Array(copies).fill(mask)));
    await sharp({ create: { width, height, channels: 3, background: "#1c344b" } })
        .joinChannel(alpha, { raw: { width, height, channels: 1 } })
        .png({ compressionLevel: 9 }).toFile(path.resolve(__dirname, "../src/comfort-weather.png"));
}

main().catch(error => { console.error(error); process.exitCode = 1; });
