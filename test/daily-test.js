const assert = require("node:assert/strict");
const parser = require("../src/weather-parser");
const fixture = require("./fixtures/negative-temperatures.json");

function page(days, start, weather) {
    const row = ["$", "$L143", null, { warningWeather: weather, localTime: start }];
    return "<script>" + JSON.stringify(JSON.stringify({ fact: fixture.fact }) + "\ned:" + JSON.stringify(row) + "\n") +
        "</script>" + fixture.hourlyHtml + days;
}

function details(icon, name) {
    return '<div class="style_weatherIcon__OE4YL AppForecastDayPart_icon__CUyCQ" style="grid-area:m-icon;--icon:' + icon +
        '" role="presentation"></div><div style="grid-area:m-text" class="AppForecastDayPart_caption__k1Uip AppForecastDayPart_text__dFFbf">' + name + '</div>';
}

const weather = { data: {
    wind: { sub: "Слабый", color: "var(--decor-green-100)" },
    humidity: { sub: "Высокая", color: "var(--decor-yellow-100)" },
    pressure: { sub: "Пониженное", color: "var(--decor-yellow-100)" }
} };
const markup = fixture.daysHtml + details(25, "пасмурно") + details(18, "дождь со снегом");
const full = parser.parseYandex(page(markup + markup, "2026-11-06T00:01:00+03:00", weather));
assert.equal(full.days.length, 10);
assert.deepEqual(full.days[0], { date: "2026-11-06", title: "пт", subtitle: "Сегодня", high: 4, low: -1, iconIndex: 18, condition: "дождь со снегом" });
assert.equal(full.days[1].date, "2026-11-07");
assert.equal(full.days[1].condition, "пасмурно");
assert.equal(full.days[9].date, "2026-11-15");
assert.equal(full.windDescription, "Слабый");
const calm = parser.parseYandex(page(markup, "2026-11-06T00:01:00+03:00", { data: { wind: { text: "Штиль", sub: "Слабый" } } }));
assert.equal(calm.windDescription, "Штиль");
assert.equal(full.windColor, "green");
assert.equal(full.humidityDescription, "Высокая");
assert.equal(full.humidityColor, "yellow");
assert.equal(full.pressureDescription, "пониженное");
assert.equal(full.pressureGauge.tone, "yellow");
assert.equal(full.pressureGauge.markerOffset, null);

const short = fixture.daysHtml.replace("--icon:18", "--icon:26").replace("--icon:25", "--icon:26").replace("--icon:25", "--icon:1");
const detailed = '<article class="AppForecastDay_container" data-day="1_6">' +
    details(26, "малооблачно") + details(26, "ясно").replace("m-icon", "d-icon") + details(26, "малооблачно") + '</article>' +
    '<article class="AppForecastDay_container" data-day="2_7">' + details(26, "малооблачно") + '</article>' +
    '<article class="AppForecastDay_container" data-day="3_8">' + details(13, "дождь") + '</article>';
const summaries = parser.parseYandex(page(short + detailed)).days;
assert.deepEqual(summaries.slice(0, 3).map(day => day.condition), ["ясно", "малооблачно", "дождь"]);
assert.equal(summaries[3].condition, "облачно с прояснениями");

const newYear = parser.parseYandex(page(markup, "2026-12-31T23:59:00-11:00"));
assert.equal(newYear.days[0].date, "2026-12-31");
assert.equal(newYear.days[1].date, "2027-01-01");
assert.equal(newYear.days[9].date, "2027-01-09");
assert.equal(newYear.windDescription, "");
assert.equal(newYear.humidityColor, "");
assert.equal(newYear.pressureDescription, "");
const leap = parser.parseYandex(page(markup, "2028-02-28T02:00:00+03:00", { data: { wind: { sub: "$undefined", color: "unknown" } } }));
assert.equal(leap.days[1].date, "2028-02-29");
assert.equal(leap.days[2].date, "2028-03-01");
assert.equal(leap.windDescription, "");
assert.equal(leap.windColor, "");

const legacy = page(fixture.daysHtml);
assert.equal(parser.parseYandex(legacy).days[1].condition, "пасмурно");
assert.equal(parser.parseYandex(legacy.replace(/2026-11-06T10:/g, "2026-11-05T23:")).days[0].date, "2026-11-06");
assert.equal(parser.parseYandex(legacy.replace(/2026-11-06T10:/g, "2026-11-07T01:")).days[0].date, "2026-11-06");
console.log("Daily forecast, local calendar, conditions and metric descriptions passed");
