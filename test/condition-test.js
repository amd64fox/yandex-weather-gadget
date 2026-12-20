var assert = require("assert");
var parser = require("../src/weather-parser.js");
var fixture = require("./fixtures/fact-cases.json");
var forecast = require("./fixtures/gauge-cases.json").forecastHtml;

function page(fact, markup) {
    return "<script>" + JSON.stringify(JSON.stringify({ fact: fact })) + "</script>" + forecast + markup;
}

fixture.cases.forEach(function (sample) {
    var data = parser.parseYandex(page(sample.fact, sample.html));
    Object.keys(sample.expected).forEach(function (key) {
        assert.strictEqual(data[key], sample.expected[key], sample.name + " " + key);
    });

    var legacy = parser.parseYandex(page(sample.fact, sample.html.replace(/FactWithoutCharacter_/g, "AppFact_")));
    Object.keys(sample.expected).forEach(function (key) {
        assert.strictEqual(legacy[key], sample.expected[key], sample.name + " legacy " + key);
    });

    var fallback = parser.parseYandex(page(sample.fact, ""));
    assert.strictEqual(fallback.condition, sample.name === "kharkovka" ? "Небольшой дождь" : "Пасмурно");
    assert.strictEqual(fallback.conditionCode, sample.fact.condition);
    assert.strictEqual(fallback.iconIndex, null);
    assert.strictEqual(fallback.outlook, "");

    var unrelated = sample.html.replace(/FactWithoutCharacter_/g, "OtherFact_");
    var negative = parser.parseYandex(page(sample.fact, unrelated));
    assert.strictEqual(negative.condition, fallback.condition);
    assert.strictEqual(negative.iconIndex, null);
    assert.strictEqual(negative.outlook, "");
});

["NEW_CONDITION", "hasOwnProperty", "__proto__", "", null].forEach(function (code) {
    var fact = JSON.parse(JSON.stringify(fixture.cases[0].fact));
    fact.condition = code;
    assert.strictEqual(parser.parseYandex(page(fact, "")).condition, "Погода");
});

var fact = JSON.parse(JSON.stringify(fixture.cases[0].fact));
fact.condition = "light-rain";
assert.strictEqual(parser.parseYandex(page(fact, "")).condition, "Небольшой дождь");

var sleet = { temperature: 1, condition: "SLEET", icon: "ovc_ra_sn", daytime: "NIGHT" };
var peski = '<span class="FactWithCharacter_warning__first_text___WuDz" data-has-dot="false" aria-hidden="true">Снег с дождём</span>' +
    '<div class="FactWithCharacter_warning__second__BesjK" aria-hidden="true"> закончится ночью, около 1\u2060:\u206040</div>';
var current = parser.parseYandex(page(sleet, peski));
assert.strictEqual(current.condition, "Снег с дождём");
assert.strictEqual(current.outlook, "закончится ночью, около 1:40");
assert.strictEqual(current.conditionCode, "SLEET");
assert.strictEqual(parser.parseYandex(page({ temperature: 7, icon: "ovc_ra", condition: "RAIN" }, peski)).iconIndex, 18);
var explicit = '<div class="FactWithCharacter_condition__icon__1cRCZ" style="--icon:21"></div>';
assert.strictEqual(parser.parseYandex(page(sleet, explicit + peski)).iconIndex, 21);
for (const [icon, label, expected] of [
    ["bkn_n", "Облачно с прояснениями", 24], ["bkn_d", "Облачно с прояснениями", 23],
    ["skc_n", "Малооблачно", 27], ["skc_d", "Ясно", 26],
    ["bkn_-ra_d", "Слабый дождь", 0], ["bkn_ra_n", "Дождь", 7], ["ovc_-sn", "Слабый снег", 15],
    ["bkn_ra_n", "Ливень", 8], ["ovc_sn", "Сильный снег", 17], ["ovc_ra", "Дождь с грозой", null],
    ["ovc", "Град", null], ["ovc", "Небольшой дождь", null],
    ["ovc_sn", "Ливень", null], ["bkn_ra_n", "Снег", null], ["ovc_ra", "Пасмурно", null]
]) {
    const markup = '<span class="FactWithCharacter_warning__first_text___WuDz">' + label + '</span>';
    assert.strictEqual(parser.parseYandex(page({ temperature: 3, icon }, markup)).iconIndex, expected, icon);
}
assert.strictEqual(parser.parseYandex(page(sleet, "")).condition, "Снег с дождём");

var kharkovka = '<span class="FactWithCharacter_warning__first_text___WuDz" data-has-dot="true" aria-hidden="true">Пасмурно</span>' +
    '<div class="FactWithCharacter_warning__second__BesjK" aria-hidden="true"> Сегодня осадков не ожидается</div>';
var overcast = parser.parseYandex(page({ temperature: 1, condition: "OVERCAST", icon: "ovc" }, kharkovka));
assert.strictEqual(overcast.condition, "Пасмурно");
assert.strictEqual(overcast.outlook, "Сегодня осадков не ожидается");
assert.strictEqual(parser.parseYandex(page({ temperature: 1, condition: "NEW_CONDITION" }, peski)).condition, "Снег с дождём");
var accessible = '<p class="visuallyHidden">Харьковка, погода сейчас: Пасмурно.\u200c Сегодня осадков не ожидается, Температура воздуха +1°</p>';
var renamed = parser.parseYandex(page({ temperature: 1, condition: "NEW_CONDITION" }, accessible));
assert.strictEqual(renamed.condition, overcast.condition);
assert.strictEqual(renamed.outlook, overcast.outlook);

function cards(alerts, score) {
    var lines = [
        'f6:"static/chunks/123-abcd.js"',
        'f7:"static/chunks/app/page.js"',
        'e8:["$","$L147",null,{"dayComfort":"$L148","warningsCap":{"message":"Действует до 10:00","alerts":' + JSON.stringify(alerts) + '},"warningsPersonal":[{"title":"Сегодня"}]}]',
        '148:["$","$L1c8",null,{"entry":{"score":' + score + ',"text":"Комфортнее с 2\u2060:\u206000"}}]',
        '1c8:I[30689,["123","$f6","124","$f7"],"default"]',
        '200:{"csrfToken":"sample"}'
    ];
    return JSON.stringify("\n" + lines.join("\n") + "\n");
}
var fog = { header: "Туман", endTime: "2026-12-20T10:00:00+03:00", message: "Местами туман", levelText: "Умеренная опасность" };
var full = parser.parseYandex(page(sleet, peski + cards([fog], 32)));
assert.deepStrictEqual(full.comfort, { score: 32, text: "Комфортнее с 2:00" });
assert.deepStrictEqual(full.comfortRequest, { token: "sample", scripts: ["static/chunks/123-abcd.js"] });
assert.deepStrictEqual(full.warnings, [{ title: "Туман", message: "Местами туман",
    expires: Date.UTC(2026, 11, 20, 7), until: "до 10:00 20.12", summary: "Действует до 10:00" }]);
assert.deepStrictEqual(parser.parseYandex(page(sleet, cards([], 84))).warnings, []);
assert.strictEqual(parser.parseYandex(page(sleet, cards([], 0))).comfort.score, 0);
assert.strictEqual(parser.parseYandex(page(sleet, cards([], 101))).comfort, null);
assert.strictEqual(parser.parseYandex(page(sleet, cards([fog, { header: "Ветер", endTime: "2026-12-21T09:00:00Z" }], 84))).warnings.length, 2);
assert.strictEqual(parser.parseYandex(page(sleet, cards([], 84).replace("123-abcd", "../test"))).comfortRequest, null);
assert.strictEqual(current.comfort, null);
assert.deepStrictEqual(current.warnings, []);

console.log("Fact cards with and without a character, legacy markup and Russian fallback: OK");
