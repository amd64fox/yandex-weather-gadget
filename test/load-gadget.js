const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const src = path.join(__dirname, "../src");
const html = fs.readFileSync(path.join(src, "gadget.html"), "utf8");
const ids = new Set(Array.from(html.matchAll(/\bid="([^"]+)"/g), match => match[1]));
const mocks = { "weather-parser.js": "WeatherParser", "weather-http.js": "WeatherHttp", "comfort.js": "WeatherComfort" };
const scripts = Array.from(html.matchAll(/<script\b[^>]*\bsrc="([^"]+)"/g), ([, name]) => {
    const filename = path.join(src, name);
    return { mock: mocks[name], script: new vm.Script(fs.readFileSync(filename, "utf8"), { filename }) };
});

module.exports = function loadGadget(stored, overrides) {
    const nodes = new Map();
    function node(id) {
        if (!nodes.has(id)) {
            if (!ids.has(id) && !/^(?:hourly-track|hour-icon-\d+)$/.test(id)) { throw new Error("Missing gadget element " + id); }
            nodes.set(id, { style: {}, parentNode: { style: {} }, innerText: "", innerHTML: "", title: "",
                disabled: false, blur() {}, setAttribute() {} });
        }
        return nodes.get(id);
    }
    node("background").removeObjects = () => {};
    node("background").addImageObject = () => ({});
    const settings = { readString(key) { return stored[key] || ""; }, writeString(key, value) { stored[key] = value; } };
    const context = vm.createContext({
        document: { getElementById: node, body: { style: {} } },
        System: { Gadget: { Settings: settings } }, ...overrides
    });
    for (const { mock, script } of scripts) {
        if (!mock || !overrides[mock]) { script.runInContext(context); }
    }
    return { context, node };
};
