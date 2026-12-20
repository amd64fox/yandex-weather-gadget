const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const parser = require("../src/weather-parser");

const nodes = {};
function create() {
    return {
        children: [], style: {}, setAttribute() {},
        focus() { this.onfocus(); },
        set innerHTML(html) { this.children = []; },
        appendChild(node) { this.children.push(node); }
    };
}
function node(id) { return nodes[id] || (nodes[id] = create()); }
const requests = [];
function send(method, url, headers, body, done) {
    const request = { method, url, headers, body, done, abort() { this.aborted = true; } };
    requests.push(request);
    return request;
}
const context = {
    WeatherParser: parser,
    document: { createElement: create, getElementById: node },
    WeatherHttp: {
        get(url, timeout, headers, done) { return send("GET", url, headers, null, done); },
        post(url, timeout, headers, body, done) { return send("POST", url, headers, JSON.parse(body)[0], done); }
    }
};
for (const name of ["comfort-heading", "comfort"]) {
    vm.runInNewContext(fs.readFileSync("src/" + name + ".js", "utf8"), context);
}
const view = context.WeatherComfort;
const place = { lat: 59.93, lon: 30.37, name: "Пески" };
const forecast = {
    comfort: { score: 32, text: "Снег с дождём" },
    comfortRequest: { token: "test", scripts: ["static/chunks/123-abcd.js"] }
};
function response(date) {
    const hours = Array.from({ length: 24 }, (_, i) => ({
        time: date + "T" + String(i).padStart(2, "0") + ":00:00+03:00",
        score: [0, 32, 50, 80, 100][i % 5],
        details: i ? "$1:data:hours:0:details" : { feelsLike: "−4°", wind: "4 м/с", precipitation: "снег с дождём" },
        impacts: i ? "$1:data:hours:0:impacts" : { precipitation: "HIGH" }
    }));
    return '0:{"a":"$@1"}\n1:' + JSON.stringify({ data: {
        date, localTime: "2026-12-31T01:08:00+03:00", title: "Ночью мёрзнем и мокнем", hours
    } }) + "\n";
}

view.open(forecast, place, "C");
assert.equal(requests[0].url, "https://weather.yastatic.net/s3/weather-frontend/front2/_next/static/chunks/123-abcd.js");
requests[0].done(null, '(0,i.createServerReference)("a408",i.callServer,void 0,i.findSourceMapURL,"loadComfortDayAction")');
assert.equal(requests[1].method, "POST");
assert.equal(requests[1].url, parser.weatherUrl(place));
assert.equal(requests[1].headers["Next-Action"], "a408");
assert.equal(requests[1].body.sk, "test");
assert.equal(requests[1].body.date, "$undefined");
requests[1].done(null, response("2026-12-31"));
const tabs = node("comfort-days").children;
assert.equal(tabs.length, 10);
assert.equal(tabs[1].title, "01.01.2027");
assert.equal(node("comfort-bars").children.length, 24);
assert.equal(node("comfort-time").innerText, "Сейчас · 01:08");
assert.equal(node("comfort-level").innerText, "Некомфортно");
assert.match(node("comfort-factors").children[2].children[0].innerText, /снег с дождём/);
assert.equal(node("comfort-factors").children[2].children[2].style.backgroundPosition, "-24px -16px");
assert.equal(node("comfort-factors").style.display, "none");
assert.equal(node("comfort-summary").style.left, "0px");
node("comfort-summary").onclick();
assert.equal(node("comfort-factors").style.display, "block");
assert.equal(node("comfort-summary").style.width, "320px");
assert.equal(node("comfort-headline").style.display, "none");
node("comfort-bars").children[23].onmouseover();
assert.equal(node("comfort-summary").style.left, "160px");
assert.equal(node("comfort-stem").style.left, "469px");
assert.equal(view.collapse(), true);
assert.equal(view.collapse(), false);
assert.equal(node("comfort-headline").style.display, "block");
assert.equal(node("comfort-summary").style.left, "290px");
for (const [index, label] of ["Плохо", "Некомфортно", "Приемлемо", "Хорошо", "Хорошо"].entries()) {
    node("comfort-bars").children[index].onmouseover();
    assert.equal(node("comfort-level").innerText, label);
}
const chart = node("comfort-bars");
node("comfort-plot").onmouseleave();
assert.equal(node("comfort-time").innerText, "Сейчас · 01:08");
chart.children[10].onclick();
chart.children[22].onmouseover();
assert.equal(node("comfort-time").innerText, "22:00");
node("comfort-plot").onmouseleave();
assert.equal(node("comfort-time").innerText, "10:00");
chart.children[10].onkeydown({ keyCode: 39 });
assert.equal(node("comfort-time").innerText, "11:00");
chart.children[11].onkeydown({ keyCode: 37 });
assert.equal(node("comfort-time").innerText, "10:00");
assert.deepEqual(node("comfort-axis").children.map(tick => tick.innerText), ["0", "3", "6", "9", "12", "15", "18", "21", "23"]);
node("comfort-help").onclick();
assert.equal(node("comfort-chart").style.display, "none");
node("comfort-return").onclick();
assert.equal(node("comfort-chart").style.display, "block");
assert.equal(view.hideHelp(), false);
node("comfort-help").onclick();
assert.equal(view.hideHelp(), true);
assert.equal(node("comfort-time").innerText, "10:00");
tabs[1].onclick();
assert.equal(requests[2].body.date, "2027-01-01");
tabs[9].onclick();
assert.equal(requests[2].aborted, true);
requests[2].done(null, response("2027-01-01"));
assert.equal(node("comfort-content").style.display, "none");
requests[3].done(null, response("2027-01-09"));
assert.equal(node("comfort-caption").innerText, "Суббота, 9 января");
assert.equal(node("comfort-time").innerText, "10:00");
tabs[0].onclick();
assert.equal(requests.length, 4);
assert.equal(node("comfort-caption").innerText, forecast.comfort.text);
tabs[2].onclick();
requests[4].done(null, "unavailable");
assert.equal(node("comfort-retry").style.display, "block");
node("comfort-retry").onclick();
assert.equal(requests[5].body.date, "2027-01-02");
view.close();
assert.equal(requests[5].aborted, true);
view.open({ comfort: forecast.comfort }, place, "C");
assert.equal(requests.length, 6);
assert.match(node("comfort-info").innerText, /обновите прогноз/);
view.open(forecast, place, "F");
const halfDay = JSON.parse(response("2026-12-31").split("\n1:")[1]);
halfDay.data.hours.splice(2, 0, {
    ...halfDay.data.hours[1], time: "2026-12-31T01:30:00+03:00", showHazards: true,
    details: { feelsLike: "−4°", hazards: "гроза" }
});
requests[6].done(null, "1:" + JSON.stringify(halfDay));
assert.equal(chart.children.length, 25);
assert.equal(chart.children[1].className, "chosen");
chart.children[2].onclick();
assert.equal(node("comfort-time").innerText, "01:30");
assert.equal(node("comfort-factors").children[0].children[0].innerText, "25°F");
assert.equal(node("comfort-factors").children[4].children[0].innerText, "гроза");
for (const minutes of ["30", "45"]) {
    const data = JSON.parse(response("2026-12-20").split("\n1:")[1]).data;
    const zone = "+05:" + minutes;
    data.localTime = data.date + "T05:23:00" + zone;
    data.hours = ["00:00", "01:00"].concat(data.hours.slice(1).map(hour => hour.time.slice(11, 14) + minutes))
        .map(clock => ({ ...data.hours[0], time: data.date + "T" + clock + ":00" + zone }));
    view.open({ ...forecast }, place, "C");
    requests[requests.length - 1].done(null, "1:" + JSON.stringify({ data }));
    const ticks = node("comfort-axis").children;
    assert.deepEqual(ticks.map(tick => tick.innerText), ["0"].concat([3, 6, 9, 12, 15, 18, 21, 23].map(h => h + ":" + minutes)));
    assert.ok(parseInt(ticks[8].style.left) + parseInt(ticks[8].style.width) <= 480);
    assert.equal(chart.children[5].className, "chosen");
    chart.children[6].onclick();
    assert.equal(node("comfort-time").innerText, "05:" + minutes);
}
let wallTime = Date.UTC(2026, 11, 30, 22, 8);
context.Date = class extends Date {
    constructor(value = wallTime) { super(value); }
};
const cached = { ...forecast };
view.open(cached, place, "C");
const count = requests.length;
requests[count - 1].done(null, response("2026-12-31"));
view.close();
wallTime += 7 * 60000;
view.open(cached, place, "C");
assert.equal(requests.length, count);
assert.equal(node("comfort-time").innerText, "Сейчас · 01:15");
wallTime += 45 * 60000;
node("comfort-days").children[0].onclick();
assert.equal(requests.length, count + 1);
assert.equal(requests[count].body.date, "$undefined");
requests[count].done(null, response("2026-12-31").replace("T01:08", "T02:00"));
assert.equal(node("comfort-time").innerText, "Сейчас · 02:00");
assert.equal(chart.children[2].className, "chosen");
console.log("Comfort chart, day changes, cached days, late responses and retry passed");
