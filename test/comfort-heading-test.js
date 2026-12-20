const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const sharp = require("sharp");

const effects = [
    "cool", "cold", "heat", "rain_weak", "rain", "rain_strong", "snow_weak", "snow", "snow_strong",
    "wind", "uv", "cold_rain", "cold_rain_wind", "cold_snow", "snow_uv", "snow_wind", "thunder",
    "comfortable_later", "improvement", "deterioration", "swings", "ideal", "good", "normal", "unfavorable", "bad"
];
function node() {
    return {
        children: [], style: {}, scrollWidth: 450, scrollHeight: 36,
        set innerHTML(value) { this.children = []; },
        appendChild(child) { this.children.push(child); }
    };
}
const title = node();
const texture = node();
texture.children = [node(), node()];
const caption = node();
const nodes = { "comfort-title": title, "comfort-weather": texture, "comfort-caption": caption };
let elapsed = 0, tick = null;
const context = {
    Date: function () { return new Date(elapsed); },
    document: { createElement: node, getElementById(id) { return nodes[id]; }, createTextNode(value) { return { value }; } },
    setInterval(callback) { assert.equal(tick, null); tick = callback; return 1; },
    clearInterval() { tick = null; }
};
vm.runInNewContext(fs.readFileSync("src/comfort-heading.js", "utf8"), context);
const animation = context.WeatherHeading;
const text = "Ночью мокрый снег. Ещё и ветер";
for (const effect of effects) {
    elapsed = 0;
    animation.show(text, effect, true);
    assert.ok(tick, effect);
    const frames = new Set();
    for (elapsed = 0; elapsed < 6000; elapsed += 100) {
        tick();
        const letters = title.children.flatMap(word => word.children || []);
        for (const letter of letters) {
            assert.ok(Math.abs(parseInt(letter.style.left, 10)) <= 5, effect);
            assert.ok(Math.abs(parseInt(letter.style.top, 10)) <= 4, effect);
        }
        frames.add(JSON.stringify([letters.map(letter => letter.style), texture.style, texture.children[0].style]));
    }
    assert.ok(frames.size > 1, effect);
    tick();
    assert.equal(tick, null);
    assert.equal(texture.style.display, "none");
    assert.equal(title.innerText, text);
}
animation.show(text, "heat", true);
animation.show(text, "cold", false);
assert.equal(tick, null);
animation.show(text, "unknown", true);
assert.equal(tick, null);
animation.show(text, "snow_wind", true);
animation.stop();
assert.equal(tick, null);
async function checkSprites() {
    const { data, info } = await sharp("src/comfort-weather.png").extractChannel(3).raw().toBuffer({ resolveWithObject: true });
    assert.deepEqual([info.width, info.height], [192, 576]);
    for (let i = 0; i < 6; i++) {
        const first = i * 96 * info.width, size = 32 * info.width;
        assert.ok(data.subarray(first, first + size).some(a => a > 0));
        assert.deepEqual(data.subarray(first, first + 2 * size), data.subarray(first + size, first + 3 * size));
    }
    const icons = await sharp("src/comfort-icons.png").metadata();
    assert.deepEqual([icons.width, icons.height], [96, 52]);
}
checkSprites().then(() => console.log("Verified 26 comfort heading effects, static fallback, timers and sprites"));
