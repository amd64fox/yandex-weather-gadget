var assert = require("assert");
var fs = require("fs");
var path = require("path");
var loadGadget = require("./load-gadget");
var parser = require("../src/weather-parser.js");
var fixture = fs.readFileSync(path.join(__dirname, "fixtures/hourly-forecast.html"), "utf8");
var fact = require("./fixtures/fact-cases.json").cases[0].fact;
var forecast = require("./fixtures/gauge-cases.json").forecastHtml;
var days = forecast.substring(forecast.indexOf('<div class="AppShortForecastDay_container'));

function page(hourly) {
    return "<script>" + JSON.stringify(JSON.stringify({ fact: fact })) + "</script>" + hourly + days;
}

var data = parser.parseYandex(page(fixture));
var solar = data.hours.filter(function (hour) { return hour.event; });
assert.strictEqual(data.hours.length, 46, "All available forecast cards are retained");
assert.deepStrictEqual(solar.map(function (hour) { return [hour.event, hour.time, hour.dateTime]; }), [
    ["sunrise", "08:05", "2026-11-04T05:05:00.000Z"],
    ["sunset", "17:18", "2026-11-04T14:18:00.000Z"],
    ["sunrise", "08:07", "2026-11-05T05:07:00.000Z"],
    ["sunset", "17:16", "2026-11-05T14:16:00.000Z"]
]);
assert.deepStrictEqual(parser.parseYandex(page(fixture + fixture)).hours, data.hours, "Repeated page layouts do not duplicate cards");
for (var i = 1; i < data.hours.length; i++) {
    assert.ok(data.hours[i].dateTime >= data.hours[i - 1].dateTime, "The timeline stays chronological across midnight");
}
solar.forEach(function (hour) {
    var index = data.hours.indexOf(hour);
    assert.ok(data.hours[index - 1].dateTime < hour.dateTime);
    assert.ok(data.hours[index + 1].dateTime > hour.dateTime);
});

var withoutSolar = fixture.replace(/<li\b[^>]*>[\s\S]*?<\/li>/g, function (block) {
    return /Восход|Закат/.test(block) ? "" : block;
});
var plain = parser.parseYandex(page(withoutSolar));
assert.deepStrictEqual(data.periods, plain.periods, "Sun events do not change day-part temperatures or icons");
assert.strictEqual(plain.hours.length, 42);
assert.ok(plain.hours.every(function (hour) { return !hour.event && typeof hour.temperature === "number"; }));
var onTheHour = fixture.replace(/2026-11-04T05:05:00.000Z/g, "2026-11-04T05:00:00.000Z").replace(/08:05/g, "08:00");
var matchingTime = parser.parseYandex(page(onTheHour)).hours.filter(function (hour) {
    return hour.dateTime === "2026-11-04T05:00:00.000Z";
});
assert.strictEqual(matchingTime.length, 2, "Weather and sunrise at the same instant both survive");
assert.strictEqual(matchingTime[1].event, "sunrise");

var halfHour = fixture.replace(/2026-11-04T05:00:00.000Z/g, "2026-11-04T05:30:00.000Z").replace(/08:00/g, "08:30");
var ordered = parser.parseYandex(page(halfHour + halfHour));
assert.deepStrictEqual(ordered.hours.slice(1, 5).map(function (hour) { return hour.time; }), ["07:00", "08:05", "08:30", "09:00"]);
assert.deepStrictEqual(ordered.periods, data.periods);

function gadget(stored, offline, dayCards) {
    var timeouts = {};
    var timeoutId = 0;
    var requests = 0;
    var now = Date.now();
    var intervals = {};
    var intervalId = 0;
    class FakeDate extends Date { constructor(value = now) { super(value); } }
    function runTimeouts() {
        Object.keys(timeouts).forEach(function (id) {
            var timeout = timeouts[id];
            if (timeout && timeout.at <= now) {
                delete timeouts[id];
                timeout.callback();
            }
        });
    }

    function Request(progId) {
        assert.strictEqual(progId, "Msxml2.XMLHTTP.6.0");
        this.open = function () {};
        this.setRequestHeader = function () {};
        this.send = function () { requests++; this.status = offline ? 503 : 200; this.readyState = 4; };
        this.abort = function () {};
        this.responseText = dayCards ? page(fixture).replace(days, dayCards) : page(fixture);
    }
    var { context, node } = loadGadget(stored, {
        Date: FakeDate,
        ActiveXObject: Request,
        setInterval: function (callback) { intervals[++intervalId] = callback; return intervalId; },
        clearInterval: function (id) { delete intervals[id]; },
        setTimeout: function (callback, delay) {
            timeouts[++timeoutId] = { callback: callback, at: now + delay };
            return timeoutId;
        },
        clearTimeout: function (id) { delete timeouts[id]; }
    });
    context.WeatherGadget.start();
    now += 30;
    runTimeouts();
    runIntervals();
    function runIntervals() {
        Object.keys(intervals).forEach(function (id) { if (intervals[id]) { intervals[id](); } });
    }
    return {
        node: node,
        change: function (mode, sections) {
            stored.openSections = String(sections);
            stored.forecastMode = mode;
            context.System.Gadget.onSettingsClosed({ Action: { commit: 1 }, closeAction: 1 });
        },
        requests: function () { return requests; },
        advance: function (milliseconds) {
            now += milliseconds;
            runTimeouts();
            runIntervals();
        }
    };
}

function visibleCards(app) {
    var cards = app.node("hourly").innerHTML.match(/<div class="hour-item\b[^>]*>[\s\S]*?<\/div>/g) || [];
    var offset = Math.round(-(parseFloat(app.node("hourly-track").style.left) || 0) / 62);
    return cards.slice(offset, offset + 8).join("");
}

function times(app) {
    var result = [];
    var pattern = /class="hour-time">([^<]+)<\/span>/g;
    var match;
    while ((match = pattern.exec(visibleCards(app)))) { result.push(match[1]); }
    return result;
}

var stored = {};
var app = gadget(stored, false);
var initial = times(app);
assert.deepStrictEqual(initial, ["06:00", "07:00", "08:00", "08:05", "09:00", "10:00", "11:00", "12:00"]);
assert.ok(/sunrise-icon/.test(visibleCards(app)));
assert.ok(/>Восход</.test(visibleCards(app)));
assert.strictEqual(app.node("hourly-prev").disabled, true);
assert.strictEqual(app.node("hourly-next").disabled, false);
var temperature = app.node("temperature").innerText;

app.node("hourly-next").onclick();
assert.strictEqual(app.node("hourly-track").style.left, "0px", "Navigation starts without a jump");
app.advance(110);
assert.strictEqual(app.node("hourly-track").style.left, "-124px", "The track moves through an intermediate position");
app.advance(110);
assert.deepStrictEqual(times(app), data.hours.slice(4, 12).map(function (hour) { return hour.time; }));
assert.strictEqual(app.node("hourly-prev").disabled, false);
app.node("hourly-prev").onclick();
app.advance(220);
assert.deepStrictEqual(times(app), initial);
app.node("hourly-prev").onclick();
assert.deepStrictEqual(times(app), initial, "Scrolling before the first card is clamped");
var wheel = { wheelDelta: -120 };
assert.strictEqual(app.node("hourly-section").onmousewheel(wheel), false);
assert.strictEqual(wheel.returnValue, false);
app.advance(220);
assert.strictEqual(times(app)[0], "07:00");
app.node("hourly-section").onmousewheel({ wheelDelta: 120 });
app.advance(220);
assert.deepStrictEqual(times(app), initial);

app.node("hourly-next").onclick();
app.advance(70);
var intermediate = app.node("hourly-track").style.left;
app.node("hourly-next").onclick();
assert.strictEqual(app.node("hourly-track").style.left, intermediate, "Repeated clicks continue from the current position");
app.advance(110);
intermediate = app.node("hourly-track").style.left;
app.node("hourly-prev").onclick();
assert.strictEqual(app.node("hourly-track").style.left, intermediate, "Changing direction does not jump");
app.advance(220);
assert.deepStrictEqual(times(app), data.hours.slice(4, 12).map(function (hour) { return hour.time; }));
app.node("hourly-prev").onclick();
app.advance(220);
assert.deepStrictEqual(times(app), initial);

var seenSunset = false;
for (var step = 0; step < 20; step++) {
    app.node("hourly-next").onclick();
    app.advance(220);
    seenSunset = seenSunset || /sunset-icon/.test(visibleCards(app));
    assert.strictEqual(times(app).length, 8);
}
assert.ok(seenSunset, "Sunset remains visible while browsing later hours");
assert.deepStrictEqual(times(app), data.hours.slice(-8).map(function (hour) { return hour.time; }));
assert.strictEqual(app.node("hourly-next").disabled, true);
for (step = 0; step < 20; step++) { app.node("hourly-prev").onclick(); app.advance(220); }
assert.deepStrictEqual(times(app), initial);
assert.strictEqual(app.node("temperature").innerText, temperature);
assert.strictEqual(app.requests(), 1, "Scrolling uses the loaded forecast without network requests");

var compact = require("./read-stored-forecast")(stored, "cache_54.44190663514991_30.41421211633299");
assert.strictEqual(compact.weather.hours.length, 8);
var cached = gadget(stored, true);
assert.deepStrictEqual(times(cached), initial);
assert.ok(/sunrise-icon/.test(visibleCards(cached)));
assert.strictEqual(cached.node("hourly-next").disabled, true);
assert.deepStrictEqual(times(gadget({ cache: JSON.stringify(compact) }, true)), initial, "Existing installations can read the original cache");
var empty = gadget({}, true);
assert.deepStrictEqual(times(empty), []);
assert.strictEqual(empty.node("hourly-prev").disabled, true);
assert.strictEqual(empty.node("hourly-next").disabled, true);

app.node("hourly-next").onclick();
app.advance(220);
var scrolled = times(app);
assert.strictEqual(app.node("forecast-label").innerText, "Ближайшие часы");
app.change("hours", 2);
assert.strictEqual(app.node("metrics").style.display, "none");
assert.strictEqual(app.node("hourly-section").style.display, "");
assert.strictEqual(app.node("card").style.height, "248px");
assert.deepStrictEqual(times(app), scrolled);
app.change("hours", 0);
app.advance(3000);
assert.strictEqual(app.node("hourly-section").style.display, "none");
assert.strictEqual(app.node("card").style.height, "150px");
var hiddenWheel = { wheelDelta: 120 };
assert.strictEqual(app.node("hourly-section").onmousewheel(hiddenWheel), undefined);
assert.strictEqual(hiddenWheel.returnValue, undefined);
app.change("hours", 1);
assert.strictEqual(app.node("metrics").style.display, "");
assert.strictEqual(app.node("hourly-section").style.display, "none");
assert.strictEqual(app.node("card").style.height, "212px");
app.change("hours", 3);
assert.deepStrictEqual(times(app), scrolled);
assert.strictEqual(app.node("card").style.height, "310px");
assert.strictEqual(app.requests(), 1);
var legacy = gadget({ sectionLevel: "1" }, true);
assert.strictEqual(legacy.node("metrics").style.display, "");
assert.strictEqual(legacy.node("hourly-section").style.display, "none");

var tenDays = require("./fixtures/negative-temperatures.json").daysHtml;
var dailySettings = { forecastMode: "days" };
var dailyApp = gadget(dailySettings, false, tenDays);
var firstWeek = ["Сегодня", "Сб, 7", "Вс, 8", "Пн, 9", "Вт, 10", "Ср, 11", "Чт, 12", "Пт, 13"];
assert.strictEqual(dailyApp.node("forecast-label").innerText, "Ближайшие дни");
assert.deepStrictEqual(times(dailyApp), firstWeek);
assert.ok(visibleCards(dailyApp).includes('class="day-high">+4°'));
assert.ok(visibleCards(dailyApp).includes('class="day-low">−1°'));
assert.strictEqual(dailyApp.node("hour-icon-0").style.backgroundImage, "url(yandex-weather-icons-32.png)");
assert.strictEqual(dailyApp.node("hourly-next").disabled, false);
dailyApp.node("hourly-next").onclick();
dailyApp.advance(220);
assert.deepStrictEqual(times(dailyApp), firstWeek.slice(2).concat(["Сб, 14", "Вс, 15"]));
assert.strictEqual(dailyApp.node("hourly-next").disabled, true);
dailyApp.node("hourly-section").onmousewheel({ wheelDelta: 120 });
dailyApp.advance(220);
assert.strictEqual(times(dailyApp)[0], "Сб, 7");
dailyApp.change("hours", 3);
assert.deepStrictEqual(times(dailyApp), initial);
dailyApp.node("hourly-next").onclick();
dailyApp.advance(55);
dailyApp.change("days", 2);
dailyApp.advance(300);
assert.deepStrictEqual(times(dailyApp), firstWeek);
assert.strictEqual(dailyApp.requests(), 1);
assert.strictEqual(dailyApp.node("metrics").style.display, "none");
dailySettings.units = "F";
var cachedDays = gadget(dailySettings, true);
assert.deepStrictEqual(times(cachedDays), firstWeek);
assert.ok(visibleCards(cachedDays).includes('class="day-high">+39°'));
assert.ok(visibleCards(cachedDays).includes('class="day-low">+30°'));
delete compact.weather.days;
var missingDays = gadget({ cache: JSON.stringify(compact), forecastMode: "days" }, true);
assert.ok(missingDays.node("hourly").innerHTML.includes("Прогноз по дням недоступен"));
assert.strictEqual(missingDays.node("hourly-next").disabled, true);
console.log("Hourly and daily forecasts, settings, visibility, cache and navigation passed");
