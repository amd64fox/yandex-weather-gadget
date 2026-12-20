const assert = require("assert");
const path = require("path");
const sharp = require("sharp");
const parser = require("../src/weather-parser.js");
const fixture = require("./fixtures/gauge-cases.json");

function page(sample, cards) {
    return "<script>" + JSON.stringify(JSON.stringify({ fact: sample.fact })) + "</script>" + fixture.forecastHtml + (cards || sample.cards).join("\n");
}

async function checkMetricStrip() {
    const { data, info } = await sharp(path.join(__dirname, "../src/metric-strip.png"))
        .ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    assert.deepStrictEqual([info.width, info.height], [100, 61]);
    const pixel = (x, y) => data.readUInt32BE((y * info.width + x) * 4);
    for (let icon = 0; icon < 5; icon++) {
        let visible = 0;
        for (let x = icon * 20; x < icon * 20 + 16; x++) {
            for (let y = 0; y < 16; y++) {
                if ((pixel(x, y) & 255) >= 96) visible++;
            }
            assert.strictEqual(pixel(x, 18) & 255, 0, "Icon overlaps scale " + icon);
        }
        assert.ok(visible >= 25, "Missing metric icon " + icon);
    }
    function checkBar(y, color) {
        for (let x = 1; x < 71; x++) {
            assert.strictEqual(pixel(x, y), color, "Broken bar at " + x + ", " + y);
        }
    }
    checkBar(22, 0x466782ff);
    const colors = [0x92d3ffff, 0x64e1aaff, 0xffda68ff, 0xffab60ff, 0xff8273ff, 0xde97ffff];
    colors.forEach((color, i) => {
        const y = 25 + i * 6;
        checkBar(y + 1, color);
        assert.strictEqual(pixel(78, y + 2), color, "Marker color " + i);
        assert.strictEqual(pixel(74, y + 2) & 255, 0, "Marker overlaps bar " + i);
    });
}

async function main() {
    const sudan = { ...fixture.cases[0], fact: { ...fixture.cases[0].fact, pressure: 725 } };
    const card = '<li class="AppWellBeingCard_content" aria-label="Атмосферное давление: в норме">' +
        '<svg><use/><use stroke="var(--parameter-none)" stroke-dasharray="55.8 154.2" stroke-dashoffset="-71.8"/>' +
        '<use stroke-dasharray="0 210" stroke-dashoffset="98.8"/></svg></li>';
    const pressure = parser.parseYandex(page(sudan, [card]));
    assert.strictEqual(pressure.pressure, 725);
    assert.strictEqual(pressure.pressureDescription, "в норме");
    assert.deepStrictEqual(pressure.pressureGauge, { tone: "none", length: null, segment: 1, markerOffset: 98.8 });

    for (const sample of fixture.cases) {
        const data = parser.parseYandex(page(sample));
        for (const key of Object.keys(sample.expected)) {
            assert.deepStrictEqual(data[key], sample.expected[key], sample.name + " " + key);
        }
        const reordered = sample.cards.map(card => card.replace(/<use\b([^>]*)>/g, function (_, attributes) {
            return "<use " + attributes.match(/[\w-]+="[^"]*"/g).reverse().join(" ") + ">";
        }));
        const reorderedData = parser.parseYandex(page(sample, reordered));
        for (const key of ["pressureGauge", "uvGauge", "magneticGauge"]) {
            assert.deepStrictEqual(reorderedData[key], sample.expected[key], sample.name + " reordered " + key);
        }
    }
    await checkMetricStrip();
    console.log("Gauge parsing and metric strip passed (" + fixture.cases.length + " locations)");
}

main().catch(error => { console.error(error); process.exitCode = 1; });
