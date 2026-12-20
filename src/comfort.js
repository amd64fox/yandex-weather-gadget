var WeatherComfort = (function () {
    var levels = [
        { min: 80, label: "Хорошо", color: "#54cf7e", frame: 0 },
        { min: 50, label: "Приемлемо", color: "#f7d456", frame: 1 },
        { min: 30, label: "Некомфортно", color: "#ffa143", frame: 2 },
        { min: 0, label: "Плохо", color: "#fa7365", frame: 3 }
    ];
    var actions = {};
    var forecast, place, units, day, dates, days, selected, request;
    var pinned, pinnedHour, localMidnight, nextInterval = 0;
    var motion, expanded = false, expansion = 0, bubbleTimer = null;
    var generation = 0;

    function element(id) { return document.getElementById(id); }
    function write(id, text) { element(id).innerText = text; }
    function visible(id, show) { element(id).style.display = show ? "block" : "none"; }
    function pad(value) { return value < 10 ? "0" + value : String(value); }
    function level(score) {
        for (var i = 0; i < levels.length; i++) {
            if (score >= levels[i].min) { return levels[i]; }
        }
    }
    function minuteOfDay(iso) {
        return Number(iso.substr(11, 2)) * 60 + Number(iso.substr(14, 2));
    }
    function showScore(prefix, score, small) {
        write(prefix + "-value", String(score));
        element(prefix + "-ring").style.backgroundPosition = (-44 * score) + (small ? "px -44px" : "px 0px");
    }
    function cancel() {
        generation++;
        stopBubble();
        WeatherHeading.stop();
        expanded = false;
        expansion = 0;
        if (request) { request.abort(); request = null; }
    }
    function message(text, retry) {
        visible("comfort-content", false);
        write("comfort-info", text);
        visible("comfort-message", true);
        visible("comfort-retry", retry);
    }
    function parseDay(response, date) {
        var match = /(?:^|\n)[\da-f]+:(\{"data":\{[^\r\n]+\})/.exec(response);
        if (!match) { return null; }
        var data = JSON.parse(match[1]).data;
        if (!data || !/^\d{4}-\d\d-\d\d$/.test(data.date) || (date && date !== data.date) ||
            !/^\d{4}-\d\d-\d\dT\d\d:\d\d/.test(data.localTime) || !data.hours || !data.hours.length || data.hours.length > 25) { return null; }
        for (var i = 0; i < data.hours.length; i++) {
            var hour = data.hours[i];
            if (!hour || !/T\d\d:\d\d/.test(hour.time) || typeof hour.score !== "number" || hour.score < 0 || hour.score > 100) { return null; }
            // Later days reuse earlier hours' details through React references
            var details = /^\$[\da-f]+:data:hours:(\d+):details$/.exec(hour.details);
            var impacts = /^\$[\da-f]+:data:hours:(\d+):impacts$/.exec(hour.impacts);
            if (details && Number(details[1]) < i) { hour.details = data.hours[details[1]].details; }
            if (impacts && Number(impacts[1]) < i) { hour.impacts = data.hours[impacts[1]].impacts; }
        }
        return data;
    }
    function load(date) {
        cancel();
        if (!date || (date === dates[0] && new Date().getTime() >= nextInterval)) {
            date = null;
            days = {};
            dates = [];
            element("comfort-days").innerHTML = "";
        }
        if (dates.length) { markDay(date); }
        if (days[date]) { display(days[date]); return; }
        var config = forecast.comfortRequest;
        var version = generation;
        element("comfort-retry").onclick = function () { load(date); };
        function failed() {
            request = null;
            message("Не удалось загрузить комфорт по часам", true);
        }
        if (!config) {
            message(forecast.comfort.text + "\nДля графика обновите прогноз", false);
            return;
        }
        function fetchDay(action) {
            var params = {
                page: "main", routeParams: { serviceNameRoute: "pogoda", localeRoute: "ru" },
                searchParams: { lat: String(place.lat), lon: String(place.lon) },
                sk: config.token, date: date || "$undefined", useTenPointScale: false
            };
            request = WeatherHttp.post(WeatherParser.weatherUrl(place), 15000, {
                "Accept": "text/x-component", "Content-Type": "text/plain;charset=UTF-8",
                "Accept-Language": "ru-RU,ru;q=0.9", "Next-Action": action
            }, JSON.stringify([params]), function (error, response) {
                if (version !== generation) { return; }
                request = null;
                var result;
                try { if (!error) { result = parseDay(response, date); } } catch (ignore) { }
                if (!result) { failed(); return; }
                if (!date) {
                    var time = result.localTime;
                    var now = minuteOfDay(time);
                    var boundary = 1440;
                    for (var i = 0; i < result.hours.length; i++) {
                        var minute = minuteOfDay(result.hours[i].time);
                        if (minute > now) { boundary = minute; break; }
                    }
                    // Keep the location's clock advancing when the chart is reopened from cache
                    localMidnight = new Date().getTime() - (now * 60 + (Number(time.substr(17, 2)) || 0)) * 1000;
                    nextInterval = localMidnight + boundary * 60000;
                }
                days[result.date] = result;
                display(result);
            });
        }
        // Action IDs change with site builds, so read the reference without running the script
        function resolveAction(index) {
            var file = config.scripts[index];
            if (!file) { failed(); return; }
            if (actions[file]) { fetchDay(actions[file]); return; }
            request = WeatherHttp.get("https://weather.yastatic.net/s3/weather-frontend/front2/_next/" + file, 10000, {}, function (error, source) {
                if (version !== generation) { return; }
                var match = !error && /createServerReference\)\("([a-f0-9]+)",[^;]{0,160}"loadComfortDayAction"/.exec(source);
                try {
                    if (match) {
                        actions[file] = match[1];
                        fetchDay(match[1]);
                    } else if (!error) { resolveAction(index + 1); }
                    else { failed(); }
                } catch (failure) { failed(); }
            });
        }
        message("Загрузка прогноза…", false);
        try { resolveAction(0); } catch (failure) { failed(); }
    }
    function dayButtons(today) {
        var names = ["Вс", "Пн", "Вт", "Ср", "Чт", "Пт", "Сб"];
        var base = today.split("-");
        var container = element("comfort-days");
        for (var i = 0; i < 10; i++) {
            var date = new Date(Date.UTC(base[0], base[1] - 1, Number(base[2]) + i));
            var iso = date.getUTCFullYear() + "-" + pad(date.getUTCMonth() + 1) + "-" + pad(date.getUTCDate());
            dates.push(iso);
            var tab = document.createElement("button");
            tab.title = iso.split("-").reverse().join(".");
            tab.innerText = i === 0 ? "Сегодня" : i === 1 ? "Завтра" : names[date.getUTCDay()] + " " + date.getUTCDate();
            tab.onclick = (function (key) { return function () { load(key); }; }(iso));
            container.appendChild(tab);
        }
    }
    function markDay(key) {
        var buttons = element("comfort-days").children;
        for (var i = 0; i < buttons.length; i++) {
            buttons[i].className = (i < 2 ? "wide " : "") + (dates[i] === key ? "chosen" : "");
            buttons[i].setAttribute("aria-pressed", String(dates[i] === key));
        }
    }
    function factor(container, label, value, impact, icon) {
        var item = document.createElement("span");
        item.innerText = label;
        var number = document.createElement("b");
        value = value || "—";
        number.innerText = value;
        item.appendChild(number);
        item.title = label + " " + value;
        var symbol = document.createElement("i");
        symbol.style.backgroundPosition = (-icon * 16) + "px 0px";
        item.appendChild(symbol);
        if (impact === "LOW" || impact === "MODERATE" || impact === "HIGH") {
            var marker = document.createElement("em");
            marker.style.backgroundPosition = (impact === "HIGH" ? -24 : impact === "MODERATE" ? -12 : 0) + "px -16px";
            item.title += impact === "HIGH" ? " · Сильное влияние" : impact === "MODERATE" ? " · Умеренное влияние" : " · Слабое влияние";
            item.appendChild(marker);
        }
        container.appendChild(item);
    }
    function positionBubble(progress) {
        expansion = progress;
        var bar = element("comfort-bars").children[selected];
        var style = element("comfort-summary").style;
        var width = Math.round(190 + progress * 130);
        var height = Math.round(48 + progress * 76);
        var bottom = Math.round(107 + progress * 19);
        style.left = Math.max(0, Math.min(480 - width, bar.center - Math.round(width / 2))) + "px";
        style.width = width + "px";
        style.top = bottom - height + "px";
        style.height = height + "px";
        var stem = element("comfort-stem").style;
        stem.left = (bar.center - 1) + "px";
        stem.top = bottom + "px";
        stem.height = Math.max(0, 187 - bar.fillHeight - bottom) + "px";
        var factors = element("comfort-factors").style;
        factors.display = progress > 0.7 ? "block" : "none";
        factors.width = (width - 26) + "px";
        visible("comfort-headline", progress === 0);
    }
    function stopBubble() {
        if (bubbleTimer !== null) { clearInterval(bubbleTimer); bubbleTimer = null; }
    }
    function expand(open, instant) {
        stopBubble();
        expanded = open;
        element("comfort-summary").className = open ? "expanded" : "";
        var button = element("comfort-toggle");
        button.setAttribute("aria-expanded", String(open));
        button.title = open ? "Свернуть подробности" : "Что влияет на оценку";
        if (open) { WeatherHeading.stop(); }
        var target = open ? 1 : 0;
        var from = expansion;
        if (instant || !motion || from === target) { positionBubble(target); return; }
        var started = new Date().getTime();
        bubbleTimer = setInterval(function () {
            var t = Math.min(1, Math.max(0, new Date().getTime() - started) / (open ? 360 : 280));
            positionBubble(target + (from - target) * Math.pow(1 - t, 3));
            if (t === 1) { stopBubble(); }
        }, 25);
    }
    function collapse() {
        if (!expanded) { return false; }
        expand(false);
        return true;
    }
    function toggleDetails() {
        pinHour(selected);
        expand(!expanded);
    }
    function showFactors(hour, previous) {
        if (previous && previous.details === hour.details && previous.impacts === hour.impacts &&
            previous.windLabel === hour.windLabel && previous.showHazards === hour.showHazards) { return; }
        var container = element("comfort-factors");
        container.innerHTML = "";
        container.className = hour.showHazards ? "has-hazards" : "";
        var details = hour.details || {};
        var impacts = hour.impacts || {};
        var feels = details.feelsLike;
        if (units === "F" && feels && /^[-−+]?\d+°$/.test(feels)) {
            feels = Math.round(parseInt(feels.replace("−", "-"), 10) * 9 / 5 + 32) + "°F";
        }
        factor(container, "Ощущается", feels, impacts.feelsLike, 0);
        factor(container, hour.windLabel && hour.windLabel !== "$undefined" ? hour.windLabel : "Ветер", details.wind, impacts.wind, 1);
        factor(container, "Осадки", details.precipitation, impacts.precipitation, 2);
        factor(container, "УФ-индекс", details.uvIndex, impacts.uvIndex, 3);
        if (hour.showHazards) { factor(container, "Опасности", details.hazards, impacts.hazards, 4); }
    }
    function selectHour(index) {
        if (selected === index) { return; }
        var bars = element("comfort-bars").children;
        var previous = day.hours[selected];
        if (previous) { bars[selected].className = ""; }
        selected = index;
        bars[index].className = "chosen";
        var hour = day.hours[index];
        showScore("hour", hour.score, true);
        write("comfort-time", index === day.current ? "Сейчас · " + day.clock : hour.time.substr(11, 5));
        write("comfort-level", level(hour.score).label);
        showFactors(hour, previous);
        if (previous) { positionBubble(expansion); }
        else { expand(false, true); }
    }
    function pinHour(index) {
        pinned = index;
        pinnedHour = day.hours[index].time.substr(11, 5);
        selectHour(index);
    }
    function hourEvents(bar, index) {
        bar.onmouseover = bar.onfocus = function () { selectHour(index); };
        bar.onclick = function () { pinHour(index); };
        bar.onmousemove = function (event) {
            if ((event || window.event).button === 1 && pinned !== index) { pinHour(index); }
        };
        bar.onkeydown = function (event) {
            event = event || window.event;
            if (event.keyCode !== 37 && event.keyCode !== 39) { return; }
            var next = Math.max(0, Math.min(day.hours.length - 1, index + (event.keyCode === 37 ? -1 : 1)));
            pinHour(next);
            element("comfort-bars").children[next].focus();
            return false;
        };
    }
    function longDate(date) {
        var daysOfWeek = ["Воскресенье", "Понедельник", "Вторник", "Среда", "Четверг", "Пятница", "Суббота"];
        var months = ["января", "февраля", "марта", "апреля", "мая", "июня", "июля", "августа", "сентября", "октября", "ноября", "декабря"];
        var parts = date.split("-");
        var value = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
        return daysOfWeek[value.getUTCDay()] + ", " + value.getUTCDate() + " " + months[value.getUTCMonth()];
    }
    function display(result) {
        day = result;
        if (!dates.length) {
            dayButtons(day.localTime.substr(0, 10));
            markDay(day.date);
        }
        visible("comfort-message", false);
        visible("comfort-content", true);
        var title = day.title || "Индекс комфорта";
        var caption = day.date === dates[0] ? forecast.comfort.text : longDate(day.date);
        var captionNode = element("comfort-caption");
        captionNode.innerText = caption;
        captionNode.title = caption;
        visible("comfort-headline", true);
        WeatherHeading.show(title, day.animation, motion && element("comfort-about").style.display !== "block");
        var bars = element("comfort-bars");
        var axis = element("comfort-axis");
        bars.innerHTML = "";
        axis.innerHTML = "";
        var start = 0;
        var minutesNow = Math.floor((new Date().getTime() - localMidnight) / 60000);
        day.clock = pad(Math.floor(minutesNow / 60)) + ":" + pad(minutesNow % 60);
        var preferredHour = pinnedHour || day.clock;
        selected = -1;
        day.current = -1;
        // Some locations have half-hour boundaries and a short first interval
        if (day.date === dates[0]) {
            for (var k = 0; k < day.hours.length; k++) {
                if (day.hours[k].time.substr(0, 16) <= day.date + "T" + day.clock) { day.current = k; }
            }
        }
        for (var i = 0; i < day.hours.length; i++) {
            var hour = day.hours[i];
            var clock = hour.time.substr(11, 5);
            var left = Math.round(i * 480 / day.hours.length);
            var width = Math.round((i + 1) * 480 / day.hours.length) - left;
            if (clock <= preferredHour) { start = i; }
            var status = level(hour.score);
            var bar = document.createElement("button");
            bar.setAttribute("aria-label", clock + ", " + hour.score + ", " + status.label);
            bar.style.left = left + "px";
            bar.style.width = width + "px";
            var fill = document.createElement("span");
            var frame = i < day.current ? 4 : status.frame;
            fill.style.backgroundPosition = (-18 * frame) + "px -232px";
            fill.style.left = Math.round((width - 16) / 2) + "px";
            bar.center = left + Math.round(width / 2);
            bar.fillHeight = Math.max(4, Math.round(hour.score * 0.57));
            fill.style.height = bar.fillHeight + "px";
            fill.innerHTML = "<b></b>";
            bar.appendChild(fill);
            hourEvents(bar, i);
            bars.appendChild(bar);
            var number = parseInt(clock, 10);
            if (number % 3 && i !== day.hours.length - 1) { continue; }
            var tick = document.createElement("span");
            var minutes = clock.substr(3) === "00" ? "" : clock.substr(2);
            var tickWidth = minutes ? 34 : width;
            tick.style.left = Math.max(0, Math.min(480 - tickWidth, bar.center - Math.round(tickWidth / 2))) + "px";
            tick.style.width = tickWidth + "px";
            tick.innerText = number + minutes;
            axis.appendChild(tick);
        }
        pinned = start;
        selectHour(start);
    }
    function help(show) {
        if (show) {
            WeatherHeading.stop();
            if (bubbleTimer !== null) { expand(expanded, true); }
        }
        visible("comfort-chart", !show);
        visible("comfort-about", show);
        element("comfort-help").style.display = show ? "none" : "";
        write("comfort-heading-text", show ? "Как читать индекс" : "Индекс комфорта");
    }
    function hideHelp() {
        if (element("comfort-about").style.display !== "block") { return false; }
        help(false);
        return true;
    }
    function init() {
        element("comfort-plot").onmouseleave = function () { selectHour(pinned); };
        element("comfort-summary").onclick = toggleDetails;
        element("comfort-help").onclick = function () { help(true); };
        element("comfort-return").onclick = hideHelp;
        var legend = "", scale = "";
        var columns = [0, 122, 256, 405];
        for (var i = 0; i < levels.length; i++) {
            var item = levels[i];
            var range = item.min + "–" + (i ? levels[i - 1].min - 1 : 100);
            legend += '<span style="left:' + columns[i] + 'px"><i style="background-position:-' +
                (120 + 10 * i) + 'px -232px"></i>' + range + " " + item.label.toLowerCase() + "</span>";
            scale += '<span style="border-color:' + item.color + '"><b>' + range + "</b>" + item.label + "</span>";
        }
        element("comfort-legend").innerHTML = legend;
        element("comfort-scale").innerHTML = scale;
    }
    function open(data, location, temperatureUnits, animate) {
        if (!forecast) { init(); }
        motion = !!animate;
        var today = forecast === data ? dates[0] : null;
        pinnedHour = null;
        forecast = data;
        place = location;
        units = temperatureUnits;
        write("comfort-place", place.name);
        element("comfort-site").href = WeatherParser.weatherUrl(place) + "&dayComfort=open";
        help(false);
        load(today);
    }
    return { showScore: showScore, open: open, close: cancel, hideHelp: hideHelp, collapse: collapse };
}());
