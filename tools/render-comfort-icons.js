const path = require("path");
const sharp = require("sharp");

const factors = [
    '<path d="M6.2 9V3.3a1.8 1.8 0 0 1 3.6 0V9a3 3 0 1 1-3.6 0Z"/><path d="M8 6v5.5" stroke-width="1"/><circle cx="8" cy="11.5" r="1.1" stroke="none" fill="#b1cce5"/>',
    '<path d="M3 7h5a2.1 2.1 0 1 0-1.6-3.5M1.5 10h7a1.9 1.9 0 1 1-1.4 3.2M11.5 8.5H13a1.6 1.6 0 1 0-.8-3"/>',
    '<g transform="rotate(10 8 8)"><path d="M1.6 8a6.4 6.4 0 0 1 12.8 0H1.6ZM8 8v4.7a1.5 1.5 0 0 0 3 0"/></g>',
    '<circle cx="8" cy="8" r="3.3"/><path d="M8 1v1.5M8 13.5V15M1 8h1.5M13.5 8H15M3 3l1.1 1.1M11.9 11.9 13 13M3 13l1.1-1.1M11.9 4.1 13 3"/>',
    '<path d="M7 2.3a1.15 1.15 0 0 1 2 0L14.6 12a1.15 1.15 0 0 1-1 1.7H2.4a1.15 1.15 0 0 1-1-1.7ZM8 6v3M8 11.3v.1"/>'
];

const impacts = ["#54cf7e", "#f7d456", "#fa7365"].map((color, i) => {
    const mark = i === 0 ? "M3.3 6l1.8 1.8 3.6-3.6" : "M6 3.3v5.3M3.8 6.5 6 8.7l2.2-2.2";
    return `<circle cx="6" cy="6" r="5.8" fill="${color}"/><path d="${mark}" stroke="#152d41" stroke-width="1.5"/>`;
});

const toggles = [false, true, false, true].map((up, i) => {
    const fill = i < 2 ? "#405f79" : "#537a9a";
    const arrow = up ? "M8 14l4-4 4 4" : "M8 10l4 4 4-4";
    return `<circle cx="12" cy="12" r="11.8" fill="${fill}"/><path d="${arrow}" stroke="white" stroke-width="1.8"/>`;
});

function row(items, top, size, stroke = "none") {
    // Rasterize each cell separately to avoid sampling the adjacent icon
    return items.map(async (shape, i) => {
        const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" fill="none" stroke="${stroke}" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round">${shape}</svg>`;
        const input = await sharp(Buffer.from(svg), { density: 288 }).resize(size, size).png().toBuffer();
        return { input, top, left: i * size };
    });
}

async function main() {
    const cells = await Promise.all([...row(factors, 0, 16, "#b1cce5"), ...row(impacts, 16, 12), ...row(toggles, 28, 24)]);
    await sharp({ create: { width: 96, height: 52, channels: 4, background: "transparent" } })
        .composite(cells).png().toFile(path.resolve(__dirname, "../src/comfort-icons.png"));
}

main().catch(error => { console.error(error); process.exitCode = 1; });
