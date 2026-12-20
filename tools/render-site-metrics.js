const fs = require("fs");
const path = require("path");
const sharp = require("sharp");

const output = path.resolve(__dirname, "../src");

async function render(svg, width, height) {
    return sharp(Buffer.from(svg), { density: 144 }).resize(width, height, { fit: "fill" }).png().toBuffer();
}

function sprite(frames, width, height) {
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${width * frames.length}" height="${height}">${frames.map((frame, index) => frame.replace("<svg ", `<svg x="${index * width}" y="0" `)).join("")}</svg>`;
}

async function renderMetricStrip() {
    const colors = ["#92d3ff", "#64e1aa", "#ffda68", "#ffab60", "#ff8273", "#de97ff"];
    const icons = [
        '<path d="M3 6h7a2.5 2.5 0 1 0-2.4-3M1 10h14a2.6 2.6 0 1 0-2.5-3.1M4 14h6a2.4 2.4 0 1 1-2.4 2.8"/>',
        '<path d="M10 1.6C8.7 3.6 4 8.5 4 12.2a6 6 0 0 0 12 0C16 8.5 11.3 3.6 10 1.6Z"/><path d="M9 15.3c-1.6-.6-2.1-1.6-2.1-3"/>',
        '<path d="M3.3 16.8a8.6 8.6 0 1 1 13.4 0zM10 4.7v1M4.6 10h1m8.8 0h1M10 11.6l3.4-4.9"/><circle cx="10" cy="11.6" r="1" fill="#aedbff"/>',
        '<circle cx="10" cy="10" r="4.3"/><path d="M10 1v2m0 14v2M1 10h2m14 0h2M3.7 3.7l1.4 1.4m9.8 9.8 1.4 1.4M3.7 16.3l1.4-1.4m9.8-9.8 1.4-1.4"/>',
        '<path transform="rotate(32 10 10)" d="M3.4 3h4v8.5a2.6 2.6 0 1 0 5.2 0V3h4v8.5a6.6 6.6 0 1 1-13.2 0V3ZM3.4 7h4m5.2 0h4"/>'
    ];
    const symbols = icons.map((icon, i) => `<g transform="translate(${i * 20}) scale(0.8)">${icon}</g>`).join("");
    const bars = colors.map((color, i) => `<g transform="translate(0 ${25 + 6 * i})" fill="${color}">
        <rect width="72" height="3" rx="1.5"/><circle cx="78.5" cy="2.5" r="2.5"/></g>`).join("");
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="100" height="61">
        <g stroke="#aedbff" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" fill="none">${symbols}</g>
        <rect y="21" width="72" height="3" rx="1.5" fill="#466782"/>${bars}
    </svg>`;
    fs.writeFileSync(path.join(output, "metric-strip.png"), await render(svg, 100, 61));
}

async function renderComfort() {
    const colors = ["#54cf7e", "#f7d456", "#ffa143", "#fa7365", "#4b6782"];
    const frames = Array.from({ length: 101 }, (_, score) => {
        const color = colors[score >= 80 ? 0 : score >= 50 ? 1 : score >= 30 ? 2 : 3];
        const circle = '<circle cx="22" cy="22" r="20" fill="none" stroke-width="2.6"';
        const value = score ? `${circle} stroke="${color}" stroke-linecap="round" stroke-dasharray="${score * Math.PI * 0.4} 126" transform="rotate(-90 22 22)"/>` : "";
        const ring = `${circle} stroke="#4c6983"/>${value}`;
        return `<svg width="44" height="80">${ring}<g transform="translate(0 44) scale(${36 / 44})">${ring}</g></svg>`;
    });
    fs.writeFileSync(path.join(output, "comfort-ring.png"), await render(sprite(frames, 44, 80), frames.length * 44, 80));

    // IE8 uses the same fixed-size artwork as the dashboard panels
    function box(x, y, width, height, radius, fill, border = "none") {
        return `<rect x="${x + 0.5}" y="${y + 0.5}" width="${width - 1}" height="${height - 1}" rx="${radius}" fill="${fill}" stroke="${border}"/>`;
    }
    const parts = [
        '<defs><linearGradient id="notice" x2="1" y2="0.5"><stop stop-color="#29445c"/><stop offset="1" stop-color="#1b344c"/></linearGradient></defs>',
        box(0, 0, 500, 104, 9, "url(#notice)", "#47607a"),
        box(0, 408, 320, 128, 15, "#294760", "#4b6c86"),
        box(0, 304, 295, 104, 9, "url(#notice)", "#375470"),
        box(324, 160, 86, 24, 8, "#365776"),
        box(412, 160, 86, 24, 8, "#507295")
    ];
    ["#2c4965", "#3b607f", "#aed8ff"].forEach((fill, i) => {
        parts.push(box(i * 64, 160, 63, 24, 8, fill), box(192 + i * 44, 160, 42, 24, 8, fill));
    });
    ["#c2dcf5", "#ffffff"].forEach((color, i) => {
        parts.push(`<g transform="translate(${232 + i * 24} 186)" fill="none" stroke="${color}" stroke-width="1.5" stroke-linecap="round">
            <circle cx="12" cy="12" r="8"/><path d="M9.6 9.5c0-3.1 4.9-3 4.9-.3 0 2.4-2.5 2-2.5 4.1m0 2.8v.1"/>
            <path transform="translate(48)" d="M7 7l10 10M17 7L7 17"/></g>`);
    });
    for (const [x, size] of [[332, 14], [364, 28]]) {
        parts.push(`<g transform="translate(${x} 186) scale(${size / 24})"><path d="M10 3.8q2-3.5 4 0l9 15q1.6 3.2-2.1 3.2H3.1q-3.7 0-2.1-3.2z" fill="#ffd264"/>
            <path d="M12 9v5m0 3.7v.1" stroke="#263b4e" stroke-width="2.3" stroke-linecap="round"/></g>`);
    }
    parts.push('<path d="M349 188l3.5 3.5-3.5 3.5" stroke="#c3e3ff" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" fill="none"/>');
    parts.push('<circle cx="101" cy="237" r="4" fill="white" stroke="#172e45" stroke-width="2"/>');
    colors.forEach((color, i) => {
        parts.push(`<path transform="translate(${18 * i} 232)" fill="${color}" d="M0 72V4Q0 0 4 0h8q4 0 4 4v68Z"/>
            <circle cx="${124 + 10 * i}" cy="236" r="3.5" fill="${color}"/>`);
    });
    const panel = `<svg xmlns="http://www.w3.org/2000/svg" width="500" height="536">${parts.join("")}</svg>`;
    fs.writeFileSync(path.join(output, "weather-ui.png"), await render(panel, 500, 536));
}

async function main() {
    await renderMetricStrip();
    await renderComfort();
    for (const name of ["sunrise", "sunset"]) {
        const svg = fs.readFileSync(path.join(__dirname, "yandex-" + name + ".svg"));
        const image = await sharp(svg, { density: 300 })
            .resize(32, 32, { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } })
            .png().toBuffer();
        fs.writeFileSync(path.join(output, name + "-dashboard.png"), image);
    }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
