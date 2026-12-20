const assert = require("node:assert/strict");
const loadGadget = require("./load-gadget");
const parser = require("../src/weather-parser.js");
const readStoredForecast = require("./read-stored-forecast");

const firstKey = "cache_54.44_30.41";
const secondKey = "cache_59.93_30.31";
function places() {
    return { locationCount: "2", location0Lat: "54.44", location0Lon: "30.41", location0Name: "Харьковка",
        location1Lat: "59.93", location1Lon: "30.31", location1Name: "Петербург", activeLocation: "0" };
}
function openGadget(stored) {
    let now = Date.UTC(2026, 10, 18);
    const timers = new Map(), requests = [];
    let timerId = 0;
    function timer(fn, delay, repeat) {
        timers.set(++timerId, { fn, delay, repeat, at: now + delay });
        return timerId;
    }
    function advance(ms) {
        now += ms;
        for (const [id, task] of Array.from(timers)) {
            if (task.at > now || !timers.has(id)) continue;
            if (task.repeat) task.at = now + task.delay;
            else timers.delete(id);
            task.fn();
        }
    }
    const { context, node } = loadGadget(stored, {
        Date: function (stamp) { return new Date(stamp === undefined ? now : stamp); },
        WeatherParser: { ...parser, parseYandex(forecast) { forecast.updatedAt = now; return forecast; } },
        WeatherHttp: { get(url, timeout, headers, done) {
            const request = { url, done, abort() { this.aborted = true; } };
            requests.push(request);
            return request;
        } },
        setInterval(fn, delay) { return timer(fn, delay, true); }, setTimeout(fn, delay) { return timer(fn, delay, false); },
        clearInterval(id) { timers.delete(id); }, clearTimeout(id) { timers.delete(id); }
    });
    node("warning-body").clientHeight = 54;
    node("warning-text").offsetHeight = 36;
    context.WeatherGadget.start();
    advance(30);
    return { node, requests, advance, key(keyCode) { context.document.onkeydown({ keyCode }); },
        switchCity() { node("next-place").onclick(); advance(30); },
        settingsChanged() { context.System.Gadget.onSettingsClosed({ closeAction: 1, Action: { commit: 1 } }); advance(30); },
        intervals(ms) { return Array.from(timers.values()).filter(t => t.repeat && t.delay === ms).length; },
        cards() { return (node("hourly").innerHTML.match(/class="hour-item/g) || []).length; }
    };
}
function forecast(temperature, iconIndex, placeName) {
    const hours = Array.from({ length: 24 }, (_, hour) => ({ time: hour + ":00", hour, temperature, condition: "Ясно" }));
    return { temperature, feelsLike: temperature, condition: "Погода", iconIndex, placeName, hours, periods: [],
        pressure: 750, pressureGauge: { tone: "low", segment: 2, markerOffset: 108 }, uvIndex: 5, magneticIndex: 4 };
}
for (const [conditionCode, index] of [
    ["LIGHT_RAIN", 12], ["RAIN", 13], ["HEAVY_RAIN", 14], ["SHOWERS", 14],
    ["LIGHT_SNOW", 15], ["SNOW", 16], ["SNOW_SHOWERS", 17], ["SLEET", 18],
    ["WET_SNOW", 18], ["HAIL", 19], ["THUNDERSTORM", 20],
    ["THUNDERSTORM_WITH_RAIN", 21], ["THUNDERSTORM_WITH_HAIL", 22]
]) {
    const condition = parser.conditionName(conditionCode);
    for (const fields of [{ conditionCode }, { condition }, { condition, conditionCode: "LIGHT_SNOW" }]) {
        const view = openGadget(places());
        view.requests[0].done(null, { ...forecast(0, null, ""), ...fields });
        const style = view.node("weather-icon").style;
        if (index >= 20) {
            assert.equal(style.backgroundImage, "url(weather-storm-" + index + ".png)", conditionCode);
            assert.equal(style.backgroundPosition, "0px 0px");
            view.advance(30);
            assert.equal(style.backgroundPosition, "-64px 0px");
        } else {
            assert.equal(style.backgroundPosition, -64 * index + "px 0px", conditionCode);
        }
        assert.equal(view.intervals(30), 1, conditionCode);
    }
}
const stored = places();
const app = openGadget(stored);
assert.equal(app.intervals(30), 0);
app.requests[0].done(null, forecast(2, 13, "Харьковка"));
assert.equal(app.intervals(30), 1);
app.settingsChanged();
assert.equal(app.intervals(30), 1);
stored.animateWeather = "false";
app.settingsChanged();
assert.equal(app.intervals(30), 0);
stored.animateWeather = "true";
app.settingsChanged();
assert.equal(app.intervals(30), 1);
app.switchCity();
for (const gauge of ["pressure", "uv-index", "magnetic-index"]) {
    assert.equal(app.node(gauge).innerText, "—");
    const kind = gauge.replace("-index", "");
    assert.match(app.node("metric-" + kind).className, /unavailable/);
    assert.equal(app.node(kind + "-description").innerText, "—");
}
assert.equal(app.intervals(30), 0);
app.requests[1].done(null, forecast(3, 26, "Санкт-Петербург"));
assert.equal(app.intervals(30), 0);
app.switchCity();
assert.equal(app.requests.length, 2);
assert.equal(app.node("temperature").innerText, "+2°");
assert.equal(app.cards(), 24);
assert.equal(app.node("hourly-next").disabled, false);
assert.equal(app.node("status").innerText, "");
assert.equal(readStoredForecast(stored, firstKey).weather.temperature, 2);
assert.equal(readStoredForecast(stored, secondKey).weather.temperature, 3);
app.advance(30 * 60000);
app.advance(30);
assert.equal(app.requests.length, 3);
app.requests[2].done(new Error("HTTP 503"), "");
assert.equal(app.node("temperature").innerText, "+2°");
assert.equal(app.node("status").innerText, "Данные устарели");
assert.equal(app.node("status").title, "HTTP 503");

const restarted = openGadget(stored);
assert.equal(restarted.cards(), 8);
restarted.requests[0].done(new Error("offline"), "");
assert.equal(restarted.node("temperature").innerText, "+2°");
restarted.switchCity();
restarted.requests[1].done(new Error("offline"), "");
assert.equal(restarted.node("temperature").innerText, "+3°");
assert.equal(restarted.cards(), 8);
const interrupted = places();
const writer = openGadget(interrupted);
writer.requests[0].done(null, forecast(4, 26, "Первое место"));
const firstHeader = interrupted[firstKey];
Object.defineProperty(interrupted, firstKey + "_b1", { set() { throw new Error("Write interrupted"); } });
writer.advance(30 * 60000);
writer.advance(30);
writer.requests[1].done(null, forecast(9, 26, "Первое место"));
assert.equal(writer.node("temperature").innerText, "+9°");
assert.equal(interrupted[firstKey], firstHeader);
assert.equal(openGadget(interrupted).node("temperature").innerText, "+4°");
const missingChunk = { ...stored, activeLocation: "0" };
delete missingChunk[firstKey + "_a0"];
assert.equal(openGadget(missingChunk).node("temperature").innerText, "—°");
for (const invalid of [{ temperature: 1 }, { ...forecast(1, 26, ""), hours: [null], updatedAt: 10 }, { ...forecast(1, 26, ""), periods: {}, updatedAt: 10 }]) {
    const bad = places();
    bad[firstKey] = JSON.stringify({ lat: 54.44, lon: 30.41, weather: invalid });
    const recovered = openGadget(bad);
    assert.equal(recovered.requests.length, 1);
    assert.equal(recovered.intervals(1000), 1);
    recovered.requests[0].done(null, forecast(7, 26, ""));
    assert.equal(recovered.node("temperature").innerText, "+7°");
}
const pending = places();
pending.location0Name = "Точка 54.440, 30.410";
pending.location0AutoName = "true";
const moving = openGadget(pending);
moving.switchCity();
assert.equal(moving.requests[0].aborted, true);
moving.requests[1].done(null, forecast(3, 26, "Название от Яндекса"));
assert.equal(pending.location1Name, "Петербург");
moving.switchCity();
moving.requests[0].done(null, forecast(99, 26, "Старый ответ"));
assert.equal(moving.node("temperature").innerText, "—°");
moving.requests[2].done(null, forecast(2, 13, "Харьковка, Оршанский район"));
assert.equal(moving.node("place").innerText, "Харьковка, Оршанский район");
assert.equal(pending.location0Name, "Харьковка, Оршанский район");
assert.equal(pending.location0AutoName, "false");
assert.equal(moving.requests.length, 3);

const metricSettings = places();
const metrics = openGadget(metricSettings);
metrics.requests[0].done(null, { ...forecast(0, 25, ""), wind: 4.8, windGust: 9.3, windDescription: "Слабый", windColor: "green",
    humidity: 100, humidityDescription: "Высокая", humidityColor: "yellow", uvIndex: 0, uvGauge: { length: 0, tone: "none" },
    pressureGauge: { markerOffset: 160, tone: "low" }, magneticIndex: 9, magneticGauge: { length: 210, tone: "strong" } });
assert.equal(metrics.node("wind").innerText, "4,8");
assert.equal(metrics.node("wind-description").innerText, "слабый");
assert.match(metrics.node("metric-wind").title, /9,3 м\/с/);
assert.equal(metrics.node("humidity-marker").style.left, "67px");
assert.equal(metrics.node("uv-marker").style.left, "0px");
assert.equal(metrics.node("pressure-marker").style.left, "16px");
assert.equal(metrics.node("pressure-scale").style.width, "18px");
assert.equal(metrics.node("magnetic-marker").style.left, "67px");
assert.notEqual(metrics.node("magnetic-marker").style.backgroundPosition, metrics.node("uv-marker").style.backgroundPosition);
const cachedMetrics = openGadget(metricSettings);
assert.equal(cachedMetrics.node("humidity-description").innerText, "высокая");
assert.equal(cachedMetrics.node("wind-marker").style.left, metrics.node("wind-marker").style.left);
assert.equal(cachedMetrics.node("pressure-marker").style.left, "16px");
assert.equal(cachedMetrics.node("pressure-scale").style.width, "18px");
for (const [pressureGauge, pressureDescription, left, width] of [
    [{ markerOffset: 210 }, "пониженное", 0, 0],
    [{ markerOffset: 105 }, "в норме", 34, 36],
    [{ markerOffset: 0 }, "повышенное", 67, 69],
    [{ segment: 0 }, "", 11, 13],
    [null, "Повышенное", 56, 58],
    [null, "", null, 0]
]) {
    const sample = openGadget(places());
    sample.requests[0].done(null, { ...forecast(0, 25, ""), pressureGauge, pressureDescription });
    const marker = sample.node("pressure-marker").style;
    assert.equal(marker.display, left === null ? "none" : "");
    if (left !== null) assert.equal(marker.left, left + "px");
    assert.equal(sample.node("pressure-scale").style.width, width + "px");
}
const legacy = places();
legacy[firstKey] = JSON.stringify({ lat: 54.44, lon: 30.41, weather: { ...forecast(1, null, ""), updatedAt: 1, conditionCode: "SLEET" } });
const mixed = openGadget(legacy);
assert.equal(mixed.node("condition").innerText, "Снег с дождём");
const expires = Date.UTC(2026, 10, 18) + 60000;
mixed.requests[0].done(null, { ...forecast(1, null, ""), condition: "Снег с дождём", conditionCode: "SLEET",
    outlook: "закончится ночью, около 1:40", comfort: { score: 32, text: "Некомфортно" }, comfortRequest: { token: "private" },
    warnings: [{ title: "Туман", expires, until: "до 10:00", message: "Местами туман" }, { title: "Ветер", expires: expires + 60000, until: "до 10:01" }] });
assert.equal(mixed.node("weather-icon").style.backgroundPosition, -18 * 64 + "px 0px");
assert.equal(mixed.node("outlook").innerText, "закончится ночью, около 1:40");
assert.equal(mixed.node("comfort-value").innerText, "32");
assert.equal(mixed.node("hero").className, "has-warning both");
assert.equal(mixed.node("comfort-ring").style.backgroundPosition, "-1408px -44px");
assert.equal(mixed.node("warning-title").innerText, "Туман");
assert.equal(mixed.node("warning").title, "Туман\nМестами туман\nДействует до 10:00\n\nВетер\nДействует до 10:01");
assert.equal(readStoredForecast(legacy, firstKey).weather.comfortRequest, undefined);
assert.equal(openGadget(legacy).node("warning-title").innerText, "Туман");
mixed.node("warning").onclick();
assert.equal(mixed.node("warning-heading").innerText, "Туман");
assert.equal(mixed.node("warning-count").innerText, "1 / 2");
assert.equal(mixed.node("warning-prev").disabled, true);
mixed.node("warning-next").onclick();
assert.equal(mixed.node("warning-heading").innerText, "Ветер");
assert.equal(mixed.node("warning-text").innerHTML, "Действует до 10:01");
assert.equal(mixed.node("warning-next").disabled, true);
mixed.node("warning-panel").onmousewheel({ wheelDelta: 120 });
assert.equal(mixed.node("warning-heading").innerText, "Туман");
mixed.key(39);
assert.equal(mixed.node("warning-count").innerText, "2 / 2");
mixed.advance(60000);
assert.equal(mixed.node("warning-heading").innerText, "Ветер");
assert.equal(mixed.node("warning-nav").style.display, "none");
assert.equal(mixed.node("warning-title").innerText, "Ветер");
assert.equal(mixed.node("warning").title, "Ветер\nДействует до 10:01");
mixed.advance(60000);
assert.equal(mixed.node("warning-panel").style.display, "none");
assert.equal(mixed.node("hero").className, "");
assert.equal(mixed.node("comfort-ring").style.backgroundPosition, "-1408px 0px");
mixed.switchCity();
assert.equal(mixed.node("comfort").style.display, "none");
mixed.requests[1].done(null, { ...forecast(1, null, ""), condition: "Пасмурно", conditionCode: "OVERCAST", outlook: "Сегодня осадков не ожидается" });
assert.equal(mixed.node("weather-icon").style.backgroundPosition, -25 * 64 + "px 0px");
assert.equal(mixed.node("outlook").innerText, "Сегодня осадков не ожидается");
assert.equal(mixed.node("hero").className, "solo");
const alertOnly = openGadget(places());
alertOnly.requests[0].done(null, { ...forecast(0, 25, ""), warnings: [{
    title: "Туман", expires, until: "до 10:00 20.12", message: "Гидрометцентр России: местами туман",
    level: "Умеренная опасность", summary: "Предупреждение Гидрометцентра России. Действует\u00a0до\u00a010:00"
}] });
assert.equal(alertOnly.node("hero").className, "has-warning");
alertOnly.node("warning").onclick();
assert.equal(alertOnly.node("warning-heading").innerText, "Туман");
assert.equal(alertOnly.node("warning-nav").style.display, "none");
const notice = alertOnly.node("warning-text").innerHTML;
assert.equal(notice, "Предупреждение Гидрометцентра России.<br />Действует до 10:00");
assert.doesNotMatch(notice, /местами|умеренная|20\.12|декабря/i);
assert.equal(alertOnly.node("warning").title, "Туман\nПредупреждение Гидрометцентра России.\nДействует до 10:00");
const longAlert = openGadget(places());
longAlert.requests[0].done(null, { ...forecast(0, 25, ""), warnings: [
    { title: "Опасность лавины", expires, message: "Строка 1\nСтрока 2\nСтрока 3", until: "до 18:00 20.12" }
] });
longAlert.node("warning-text").offsetHeight = 72;
longAlert.node("warning").onclick();
assert.equal(longAlert.node("warning-count").innerText, "1 / 2");
longAlert.key(39);
assert.equal(longAlert.node("warning-text").style.top, "-54px");
assert.equal(longAlert.node("warning-heading").innerText, "Опасность лавины");
longAlert.key(27);
assert.equal(longAlert.node("warning-panel").style.display, "none");
longAlert.node("warning").onclick();
assert.equal(longAlert.node("warning-text").style.top, "0px");
console.log("Forecast switching, cache recovery, automatic names, gauges and animation timers passed");
