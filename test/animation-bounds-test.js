const assert = require("node:assert/strict");
const fs = require("node:fs");
const loadGadget = require("./load-gadget");
const sharp = require("sharp");

const timers = new Map();
const stored = {};
let now = 100000;
let choice = 0;
let startRequest;
const forecast = { condition: "Погода", comfort: { score: 32 }, warnings: [{ title: "Туман", expires: now + 3600000 }] };
const { context, node } = loadGadget(stored, {
    Math: Object.assign(Object.create(Math), { random() { return choice; } }),
    Date: function (stamp) { return new Date(stamp === undefined ? now : stamp); },
    WeatherParser: { weatherUrl() { return ""; }, parseYandex() { return forecast; } },
    WeatherHttp: { get(url, timeout, headers, done) { done(null, "weather"); } },
    WeatherComfort: { open() {}, close() {}, showScore() {} },
    setTimeout(callback, ms) { if (ms === 30) { startRequest = callback; } },
    setInterval(callback, ms) { timers.set(ms, callback); return ms; },
    clearInterval(ms) { timers.delete(ms); }
});

function checkIcons() {
    const tracks = [0, 1, 2, 3, 4, 5, 0, 1, 2, 3, 4, 5, 0, 1, 2, 3, 4, 5, 6, 7];
    const main = node("weather-icon");
    const applySettings = () => context.System.Gadget.onSettingsClosed({ closeAction: 1, Action: { commit: 1 } });
    for (let iconIndex = 0; iconIndex < 28; iconIndex++) {
        const hour = { iconIndex, temperature: 1, time: "01:00" };
        Object.assign(forecast, hour, { updatedAt: now, hours: [hour], periods: [hour, hour, hour] });
        if (iconIndex === 0) { context.WeatherGadget.start(); startRequest(); }
        else { applySettings(); }
        const track = tracks[iconIndex];
        const storm = iconIndex >= 20 && iconIndex <= 22;
        assert.equal(main.className, track == null ? "wx-icon" : "wx-icon falling");
        assert.equal(timers.has(30), storm || track != null);
        for (const id of ["period-icon-0", "period-icon-1", "period-icon-2", "hour-icon-0"]) {
            assert.equal(node(id).style.backgroundImage, "url(yandex-weather-icons-32.png)");
        }
        if (storm) {
            assert.equal(main.style.backgroundImage, "url(weather-storm-" + iconIndex + ".png)");
            for (let frame = 0; frame < 360; frame++) {
                assert.equal(main.style.backgroundPosition, -64 * (frame % 60) + "px " + -64 * Math.floor(frame / 60) + "px");
                now += 30;
                timers.get(30)();
            }
            assert.equal(main.style.backgroundPosition, "0px 0px");
        }
        if (track != null) {
            assert.equal(main.style.backgroundImage, "url(yandex-weather-icons-64.png)");
            const style = node("weather-motion").style;
            for (let frame = 0; frame < 120; frame++) {
                assert.equal(style.backgroundPosition, -48 * (frame % 60) + "px " + (-40 * track - 20 * Math.floor(frame / 60)) + "px");
                now += 30;
                timers.get(30)();
            }
            assert.equal(style.backgroundPosition, "0px " + -40 * track + "px");
            if (iconIndex === 18) {
                // Change the next group at each seam, including a timer that skips the first frame
                const start = now;
                const sequence = [[0.8, 9], [0.8, 10], [0.1, 8], [0.1, 6]];
                for (const [step, [next, expected]] of sequence.entries()) {
                    choice = next;
                    now = start + (60 * (step + 1) + 1) * 30;
                    timers.get(30)();
                    const row = (step + 1) % 2;
                    assert.equal(style.backgroundPosition, "-48px " + (-40 * expected - 20 * row) + "px");
                    choice = 1 - next;
                    now += 30;
                    timers.get(30)();
                    assert.equal(style.backgroundPosition, "-96px " + (-40 * expected - 20 * row) + "px");
                }
                choice = 0;
            }
        }
        if (storm || iconIndex === 18) {
            stored.animateWeather = "false";
            applySettings();
            assert.equal(main.className, "wx-icon");
            assert.equal(main.style.backgroundImage, "url(yandex-weather-icons-64.png)");
            assert.equal(timers.has(30), false);
            stored.animateWeather = "true";
            applySettings();
            assert.equal(main.className, storm ? "wx-icon" : "wx-icon falling");
            assert.equal(timers.has(30), true);
            for (const panel of ["warning", "comfort"]) {
                node(panel).onclick();
                assert.equal(timers.has(30), false);
                node(panel + "-close").onclick();
                assert.equal(timers.has(30), true);
            }
        }
    }
}

function collectSizes(mask, sizes, sides) {
    // Measure connected particles with a bright core to exclude fading edges and partial falls
    for (const [start, alpha] of mask) {
        const pixels = [start];
        let peak = alpha;
        mask.delete(start);
        for (const pixel of pixels) {
            for (const step of [-49, -48, -47, -1, 1, 47, 48, 49]) {
                const next = pixel + step;
                if (!mask.has(next)) { continue; }
                peak = Math.max(peak, mask.get(next));
                mask.delete(next);
                pixels.push(next);
            }
        }
        if (peak < 224 || pixels.length < 4) { continue; }
        sizes.push(pixels.length);
        if (sides) {
            const x = pixels.reduce((sum, pixel) => sum + pixel % 48, 0) / pixels.length;
            if (pixels.length <= 27) { sides[x < 24 ? 0 : 1].small++; }
            if (pixels.length >= 38) { sides[x < 24 ? 0 : 1].large++; }
        }
    }
}

async function checkSprite() {
    const css = fs.readFileSync("src/gadget.css", "utf8");
    const layer = /#weather-motion \{[^}]*left:(\d+)px; top:(\d+)px; width:(\d+)px; height:(\d+)px;[^}]*weather-motion\.png/.exec(css);
    assert.ok(layer, "Missing precipitation layer");
    const [, left, top, width, height] = layer.map(Number);
    assert.ok(left + width <= 64 && top + height <= 64);
    assert.match(css, new RegExp("#weather-icon\\.falling \\{ height:" + top + "px; overflow:visible;"));
    const icons = await sharp("src/yandex-weather-icons-64.png").extract({ left: 0, top, width: 20 * 64, height: 3 }).raw().toBuffer();
    assert.ok(icons.every((v, i) => i % 4 !== 3 || v === 0), "Animated layer must start in the gap between cloud and static drops");
    const { data, info } = await sharp("src/weather-motion.png").ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    assert.equal(info.width, 60 * width);
    assert.equal(info.height, 11 * 2 * height);
    // At each seam both choices must show exactly the same particles still in flight
    for (const [row, from, to] of [[0, 6, 8], [0, 9, 10], [1, 6, 9], [1, 8, 10]]) {
        for (let y = 0; y < 20; y++) {
            const line = track => {
                const start = (track * 40 + row * 20 + y) * info.width * 4;
                return data.subarray(start, start + 48 * 4);
            };
            assert.ok(line(from).equals(line(to)), "Sleet variants diverge at the switching frame");
        }
    }
    for (let track = 0; track < 11; track++) {
        const mixed = track === 6 || track >= 8;
        const visibleFrames = [[0, 0, 0], [0, 0, 0]];
        const sides = [{ small: 0, large: 0 }, { small: 0, large: 0 }];
        const sizes = mixed ? [[], []] : [[]];
        const offset = frame => (40 * track + 20 * Math.floor(frame / 60)) * info.width + 48 * (frame % 60);
        for (let frame = 0; frame < 120; frame++) {
            const start = offset(frame);
            const previous = offset((frame + 119) % 120);
            let coverage = 0;
            let delta = 0;
            const sleet = [[0, 0, 0], [0, 0, 0]];
            const masks = sizes.map(() => new Map());
            for (let y = 0; y < 20; y++) {
                for (let x = 0; x < 48; x++) {
                    const i = y * info.width + x;
                    const pixel = (start + i) * 4;
                    const alpha = data[pixel + 3];
                    if (x === 0 || x === 47 || y === 0 || y === 19) { assert.ok(alpha < 16, "Particle clips the frame edge"); }
                    // Flakes have a brighter green channel than the blue drops
                    const kind = mixed && data[pixel + 1] <= 204 ? 1 : 0;
                    if (mixed) { sleet[kind][Math.floor(x / 16)] += alpha; }
                    if (alpha >= 96) {
                        masks[kind].set(y * 48 + x, alpha);
                    }
                    coverage += alpha;
                    delta += Math.abs(alpha - data[(previous + i) * 4 + 3]);
                }
            }
            masks.forEach((mask, kind) => collectSizes(mask, sizes[kind], mixed && kind === 0 && sides));
            assert.ok(coverage > 0 && delta > 0 && delta < coverage, "Abrupt or empty frame on track " + track + " at " + frame);
            if (mixed) {
                for (const [kind, thirds] of sleet.entries()) {
                    assert.ok(thirds.reduce((a, b) => a + b) >= 24 * 255, "Faint rain or snow in sleet frame " + frame);
                    for (let x = 0; x < 3; x++) {
                        if (thirds[x] >= 7 * 255) { visibleFrames[kind][x]++; }
                    }
                }
            }
        }
        if (mixed) {
            assert.ok(visibleFrames.flat().every(count => count >= 40), "Both rain and snow must visit each third of the icon");
            assert.ok(sides.every(side => side.small >= 20 && side.large >= 20), "Snowflake sizes biased on track " + track);
        }
        for (const areas of sizes) {
            areas.sort((a, b) => a - b);
            const small = areas[Math.floor(areas.length * 0.1)];
            const large = areas[Math.floor(areas.length * 0.9)];
            assert.ok(areas.length >= 120 && large >= 1.8 * small, "Insufficient particle size variation on track " + track);
        }
    }
}

async function checkStormSprites() {
    for (const index of [20, 21, 22]) {
        const { data, info } = await sharp("src/weather-storm-" + index + ".png").ensureAlpha().raw().toBuffer({ resolveWithObject: true });
        assert.deepEqual([info.width, info.height], [60 * 64, 6 * 64]);
        const wet = [0, 0, 0], cloud = [], bolts = [];
        for (let frame = 0; frame < 360; frame++) {
            const start = (frame % 60 + Math.floor(frame / 60) * info.width) * 64;
            cloud.push(data[(start + 34 * info.width + 32) * 4]);
            const drops = [0, 0, 0];
            let top = 64, bottom = 0, left = 64, right = 0, count = 0, blue = 0;
            for (let y = 43; y < 64; y++) {
                for (let x = 0; x < 64; x++) {
                    const p = (start + y * info.width + x) * 4;
                    if (data[p + 3] < 96) { continue; }
                    const r = data[p], b = data[p + 2];
                    if (b > r + 22) {
                        // Keep two pixels of clearance inside the cloud silhouette at x=6..55
                        assert.ok(x >= 8 && x <= 53 && y < 63, "Escaping precipitation on icon " + index + " frame " + frame);
                        drops[Math.floor((x - 8) / 16)]++;
                    }
                    if (data[p + 3] < 135 || r < 220 || r <= b + 29) { continue; }
                    count++;
                    blue += b;
                    left = Math.min(left, x); right = Math.max(right, x);
                    top = Math.min(top, y); bottom = y;
                }
            }
            drops.forEach((pixels, i) => { if (pixels >= 4) { wet[i]++; } });
            bolts.push({ count, blue: blue / (count || 1), left, width: right - left + 1, height: bottom - top + 1 });
        }
        const positions = new Set();
        let strike;
        for (const [frame, bolt] of bolts.entries()) {
            const onset = bolt.count >= 24 && bolts[(frame + 359) % 360].count < 12;
            if (onset) {
                strike = bolt.left;
                positions.add(Math.floor((bolt.left + bolt.width / 2 - 8) / 16));
                const after = bolts[(frame + 4) % 360];
                assert.ok(after.count >= 24 && bolt.blue > after.blue + 30, "Flash must cool to gold on icon " + index);
            }
            // Fading edges can disappear from the mask, but a new bolt must be full size immediately
            if (onset || bolt.count >= 54) {
                assert.ok(strike === undefined || Math.abs(bolt.left - strike) <= 2, "Lightning moved on icon " + index + " frame " + frame);
                assert.ok(bolt.height >= 11 && bolt.height <= 15 && bolt.width >= 8 && bolt.width <= 13,
                    "Unexpected lightning size on icon " + index + " frame " + frame);
            }
        }
        assert.equal(positions.size, 3, "Missing lightning positions on icon " + index);
        assert.ok(Math.max(...cloud) - Math.min(...cloud) > 15, "Missing cloud light on icon " + index);
        assert.ok(wet.every(n => index === 20 ? n === 0 : n > 120), "Uneven precipitation on icon " + index);
    }
}

checkIcons();
Promise.all([checkSprite(), checkStormSprites()]).then(() => console.log("Verified 1320 precipitation frames, 1080 storm frames and animation timers"));
