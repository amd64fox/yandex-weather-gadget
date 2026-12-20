var WeatherGadget = (function () {
    var options;
    var animationStartedAt = 0;
    var animatedLayer = null;
    var animationTimer = null;
    var sleetTracks = [[6, 9], [8, 10]];
    var data = null;
    var warningExpiry = 0;
    var warningOpen = false;
    var warningItems = [];
    var warningPages = [];
    var warningIndex = 0;
    var comfortOpen = false;
    var forecasts = {};
    var lastAttempt = 0;
    var refreshStartTimer = null;
    var refreshRequest = null;
    var refreshGeneration = 0;
    var refreshCheckMs = 1000;
    var refreshRetryMs = 120000;
    var placeButtonTimer = null;
    var placeButtonOpacity = 48;
    var forecastOffset = 0;
    var visibleItems = 8;
    var trackPosition = 0;
    var trackTimer = null;
    var itemWidth = 62;
    var dashboardHeight = 318;
    var frameCapHeight = 28;
    var frameMiddle = null;
    var frameBottom = null;

    function element(id) { return document.getElementById(id); }
    function value(key) { return System.Gadget.Settings.readString(key); }
    function store(key, item) { System.Gadget.Settings.writeString(key, String(item)); }
    function write(id, text) { element(id).innerText = text; }
    function safe(text) { return String(text).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"); }
    function pad(number) { return number < 10 ? "0" + number : String(number); }
    function showUpdatedTime() {
        var timestamp = data && Number(data.updatedAt);
        var date = timestamp > 0 ? new Date(timestamp) : null;
        if (!date || isNaN(date.getTime())) {
            write("updated-time", "--:--");
            element("updated-time").title = "Погода ещё не обновлялась";
            return;
        }
        var time = pad(date.getHours()) + ":" + pad(date.getMinutes());
        write("updated-time", time);
        element("updated-time").title = "Последнее успешное обновление: " + pad(date.getDate()) + "." + pad(date.getMonth() + 1) + "." + date.getFullYear() + " " + time + ":" + pad(date.getSeconds());
    }
    function format(number, digits) { return Number(number).toFixed(digits).replace(".", ","); }
    function degrees(celsius) {
        if (celsius === null || celsius === undefined || isNaN(Number(celsius))) { return "—°"; }
        var number = options.units === "F" ? Number(celsius) * 9 / 5 + 32 : Number(celsius);
        number = Math.round(number);
        return (number > 0 ? "+" : number < 0 ? "\u2212" : "") + Math.abs(number) + "°";
    }
    function gaugeTone(kind, value, gauge) {
        var tone = gauge && gauge.tone;
        if (/^(neutral|none|low|moderate|average|strong|storm|extreme|uv-extreme)$/.test(tone)) { return tone; }
        if (kind === "magnetic") { return value <= 2 ? "neutral" : value <= 4 ? "low" : value <= 5 ? "moderate" : value <= 6 ? "strong" : "storm"; }
        if (kind === "uv") { return value <= 2 ? "none" : value <= 5 ? "low" : value <= 7 ? "average" : value <= 10 ? "strong" : "uv-extreme"; }
        return "none";
    }
    function metric(kind, id, value, description, tone, fraction, hint) {
        var tile = element("metric-" + kind);
        var available = typeof value === "number" && isFinite(value);
        tile.className = "metric metric-" + kind + (available ? "" : " unavailable");
        var label = available && description ? description.toLowerCase() : "";
        write(id, available ? (kind === "wind" ? format(value, 1) : value) : "—");
        write(kind + "-description", label || "—");
        tile.title = available ? (label ? label + "\n" : "") + hint : "Нет данных";
        var colors = { green: 1, none: 1, yellow: 2, low: 2, orange: 3, moderate: 3, average: 3, red: 4, strong: 4, storm: 4, extreme: 4, purple: 5, "uv-extreme": 5 };
        var row = 25 + 6 * (colors[tone] || 0);
        var scaled = available && typeof fraction === "number" && isFinite(fraction);
        fraction = scaled ? Math.max(0, Math.min(1, fraction)) : 0;
        var position = Math.round(fraction * 67);
        var marker = element(kind + "-marker").style;
        marker.display = scaled ? "" : "none";
        marker.backgroundPosition = "-76px -" + row + "px";
        marker.left = position + "px";
        var fill = element(kind + "-scale").style;
        fill.backgroundPosition = "0px -" + row + "px";
        fill.width = (position ? position + 2 : 0) + "px";
    }
    function pressurePosition(gauge, description) {
        // Yandex measures pressure from the end of the arc against the local norm
        if (typeof gauge.markerOffset === "number") { return 1 - gauge.markerOffset / 210; }
        var segment = gauge.segment;
        if (typeof segment !== "number") {
            var levels = { "пониженное": 0, "в норме": 1, "повышенное": 2 };
            segment = levels[(description || "").toLowerCase()];
        }
        return typeof segment === "number" ? (segment + 0.5) / 3 : null;
    }
    function renderMetrics(weather) {
        var wind = weather.wind;
        var windHint = "Шкала скорости ветра от 0 до 33 м/с";
        if (typeof weather.windGust === "number") { windHint = "Порывы до " + format(weather.windGust, 1) + " м/с\n" + windHint; }
        metric("wind", "wind", wind, weather.windDescription, weather.windColor, wind / 33, windHint);
        metric("humidity", "humidity", weather.humidity, weather.humidityDescription, weather.humidityColor, weather.humidity / 100, "Относительная влажность");
        var pressure = weather.pressureGauge || {};
        var uv = weather.uvGauge || {};
        var magnetic = weather.magneticGauge || {};
        var position = pressurePosition(pressure, weather.pressureDescription);
        metric("pressure", "pressure", weather.pressure, weather.pressureDescription, pressure.tone, position, weather.pressure + " мм рт. ст.");
        metric("uv", "uv-index", weather.uvIndex, weather.uvDescription, gaugeTone("uv", weather.uvIndex, uv),
            typeof uv.length === "number" ? uv.length / 210 : weather.uvIndex / 12, "Ультрафиолетовый индекс");
        metric("magnetic", "magnetic-index", weather.magneticIndex, weather.magneticDescription, gaugeTone("magnetic", weather.magneticIndex, magnetic),
            typeof magnetic.length === "number" ? magnetic.length / 210 : weather.magneticIndex / 9, "Магнитное поле");
    }
    function iconIndex(condition, code, index, night) {
        if (index !== null && index !== undefined && !isNaN(Number(index)) && index >= 0 && index <= 27) { return Number(index); }
        var name = String(condition || "").toLowerCase();
        // A fresh precipitation report can disagree with the older observation code
        if (code && !/снег|дожд|ливень|град|гроз|ясно|облач|пасмурно/.test(name)) { name = String(code).toLowerCase(); }
        var hail = /град|hail/.test(name);
        var rain = /дожд|ливень|rain|showers/.test(name);
        if (/гроз|thunder/.test(name)) { return hail ? 22 : rain ? 21 : 20; }
        if (hail) { return 19; }
        if (/sleet|wet[_-]snow|снег с дожд|дождь со снег/.test(name)) { return 18; }
        var light = /слабый|небольшой|light[_-]/.test(name);
        var heavy = /сильный|ливень|снегопад|heavy[_-]|showers/.test(name);
        var strength = light ? 0 : heavy ? 2 : 1;
        if (/снег|snow/.test(name)) { return 15 + strength; }
        if (rain) { return 12 + strength; }
        if (/ясно|clear/.test(name)) { return night ? 27 : 26; }
        if (/малооблач|переменн|partly/.test(name)) { return night ? 24 : 23; }
        return 25;
    }
    function setIcon(node, condition, code, index, night, size) {
        var selected = iconIndex(condition, code, index, night);
        var animate = size === 64 && options.animateWeather;
        var falling = animate && selected < 20;
        node.title = condition || "Погода";
        if (size === 64) { node.className = falling ? "wx-icon falling" : "wx-icon"; }
        if (animate && selected >= 20 && selected <= 22) {
            node.style.backgroundImage = "url(weather-storm-" + selected + ".png)";
            node.style.backgroundPosition = "0px 0px";
            animatedLayer = { node: node, storm: true, frame: -1 };
            return;
        }
        node.style.backgroundImage = "url(yandex-weather-icons-" + size + ".png)";
        node.style.backgroundPosition = (-selected * size) + "px 0px";
        if (falling) {
            // Day, night and overcast icons share the same six precipitation tracks
            var track = selected < 18 ? selected % 6 : selected - 12;
            animatedLayer = { node: element("weather-motion"), track: track, frame: -1 };
            if (selected === 18) { animatedLayer.sleet = [0, Math.floor(Math.random() * 2)]; }
        }
    }
    function updateAnimationTimer() {
        var active = animatedLayer && !comfortOpen && !warningOpen;
        if (active && animationTimer === null) {
            animatedLayer.frame = -1;
            animationTimer = setInterval(animateIcons, 30);
        } else if (!active && animationTimer !== null) {
            clearInterval(animationTimer);
            animationTimer = null;
        }
        if (active) { animateIcons(); }
    }
    function animateIcons() {
        if (!animatedLayer) { return; }
        var now = new Date().getTime();
        if (animatedLayer.frame < 0 || now < animationStartedAt) { animationStartedAt = now; }
        var frame = Math.floor((now - animationStartedAt) / 30);
        var previousFrame = animatedLayer.frame;
        if (previousFrame === frame) { return; }
        animatedLayer.frame = frame;
        var column = frame % 60;
        var half = Math.floor(frame / 60);
        if (animatedLayer.storm) {
            animatedLayer.node.style.backgroundPosition = -64 * column + "px " + -64 * (half % 6) + "px";
            return;
        }
        var row = half % 2;
        var track = animatedLayer.track;
        var sleet = animatedLayer.sleet;
        if (sleet) {
            // Randomize only new falls so particles crossing the seam keep their trajectories
            if (half !== Math.floor(previousFrame / 60)) { sleet[row] = Math.floor(Math.random() * 2); }
            track = sleetTracks[sleet[0]][sleet[1]];
        }
        animatedLayer.node.style.backgroundPosition = (-48 * column) + "px " + (-40 * track - 20 * row) + "px";
    }
    function location() { return options.locations[options.active]; }
    function weatherUrl() {
        return WeatherParser.weatherUrl(location());
    }
    function cacheKey(place) { return "cache_" + place.lat + "_" + place.lon; }
    function readCacheText(key) {
        var raw = value(key);
        var header = /^([ab])([1-9]\d?)$/.exec(raw);
        if (!header) { return raw; }
        var parts = [];
        for (var i = 0; i < Number(header[2]); i++) {
            var part = value(key + "_" + header[1] + i);
            if (!part) { return ""; }
            parts.push(part);
        }
        return decodeURIComponent(parts.join(""));
    }
    function writeCacheText(key, text) {
        var previous = "";
        try { previous = value(key); } catch (error) { }
        var slot = previous.charAt(0) === "a" ? "b" : "a";
        var encoded = encodeURIComponent(text);
        // Short ASCII chunks also fit after Sidebar escapes a setting value
        var size = 480;
        var count = Math.ceil(encoded.length / size);
        if (count > 99) { return; }
        for (var i = 0; i < count; i++) {
            store(key + "_" + slot + i, encoded.substr(i * size, size));
        }
        // Publish the new slot only after all its chunks have been written
        store(key, slot + count);
    }
    function clearCacheText(key) {
        store(key, "");
        for (var slot = 0; slot < 2; slot++) {
            var prefix = key + (slot ? "_b" : "_a");
            for (var i = 0; value(prefix + i); i++) { store(prefix + i, ""); }
        }
    }
    function readForecast(key, place) {
        try {
            var raw = readCacheText(key);
            if (!raw) { return null; }
            var cache = JSON.parse(raw);
            if (!cache || cache.lat !== place.lat || cache.lon !== place.lon) { return null; }
            var forecast = cache.weather;
            var type = Object.prototype.toString;
            if (!forecast || typeof forecast.temperature !== "number" || !isFinite(forecast.temperature) ||
                typeof forecast.condition !== "string" || typeof forecast.updatedAt !== "number" || !(forecast.updatedAt > 0) ||
                type.call(forecast.hours) !== "[object Array]" || type.call(forecast.periods) !== "[object Array]") { return null; }
            for (var h = 0; h < forecast.hours.length; h++) {
                var hour = forecast.hours[h];
                if (!hour || typeof hour.time !== "string" ||
                    (hour.event !== "sunrise" && hour.event !== "sunset" && typeof hour.temperature !== "number")) { return null; }
            }
            for (var p = 0; p < forecast.periods.length; p++) {
                var period = forecast.periods[p];
                if (!period || typeof period.name !== "string" || typeof period.temperature !== "number") { return null; }
            }
            if (forecast.condition === "Погода" && forecast.conditionCode) {
                forecast.condition = WeatherParser.conditionName(forecast.conditionCode);
            }
            if (type.call(forecast.days) !== "[object Array]") { forecast.days = []; }
            for (var d = 0; d < forecast.days.length; d++) {
                var day = forecast.days[d];
                if (!day || typeof day.title !== "string" || typeof day.high !== "number" || typeof day.low !== "number") {
                    forecast.days = [];
                    break;
                }
            }
            return forecast;
        } catch (error) { return null; }
    }
    function loadCache() {
        var place = location();
        var key = cacheKey(place);
        data = forecasts[key] || readForecast(key, place) || readForecast("cache", place);
    }
    function forgetRemovedPlaces(previous) {
        var saved = {};
        var locations = options.locations;
        for (var i = 0; i < locations.length; i++) { saved[cacheKey(locations[i])] = true; }
        for (var j = 0; j < previous.length; j++) {
            var key = cacheKey(previous[j]);
            if (!saved[key]) {
                delete forecasts[key];
                clearCacheText(key);
                if (readForecast("cache", previous[j])) { store("cache", ""); }
            }
        }
    }
    function saveCache() {
        try {
            var compact = {
                temperature: data.temperature, feelsLike: data.feelsLike, condition: data.condition, outlook: data.outlook, iconIndex: data.iconIndex,
                conditionCode: data.conditionCode, placeName: data.placeName, wind: data.wind, windGust: data.windGust,
                windDescription: data.windDescription, windColor: data.windColor,
                humidityDescription: data.humidityDescription, humidityColor: data.humidityColor,
                warnings: data.warnings, comfort: data.comfort,
                pressure: data.pressure, pressureDescription: data.pressureDescription,
                pressureGauge: data.pressureGauge ? { tone: data.pressureGauge.tone, segment: data.pressureGauge.segment, markerOffset: data.pressureGauge.markerOffset } : null,
                humidity: data.humidity, isNight: data.isNight,
                uvIndex: data.uvIndex, uvDescription: data.uvDescription,
                uvGauge: data.uvGauge ? { tone: data.uvGauge.tone, length: data.uvGauge.length } : null,
                magneticIndex: data.magneticIndex, magneticDescription: data.magneticDescription,
                magneticGauge: data.magneticGauge ? { tone: data.magneticGauge.tone, length: data.magneticGauge.length } : null,
                hours: [], days: (data.days || []).slice(0, 10), periods: data.periods.slice(0, 3), updatedAt: data.updatedAt
            };
            for (var h = 0; h < data.hours.length && h < 8; h++) {
                var hour = data.hours[h];
                compact.hours.push(hour.event ? { time: hour.time, event: hour.event } : { time: hour.time, hour: hour.hour, temperature: hour.temperature, condition: hour.condition, iconIndex: hour.iconIndex, precipitationProbability: hour.precipitationProbability });
            }
            writeCacheText(cacheKey(location()), JSON.stringify({ lat: location().lat, lon: location().lon, weather: compact }));
        } catch (error) { }
    }
    function drawFrame(height) {
        // Align the center-scaled strip to whole pixels and overlap its ends
        height += height % 2;
        if (!frameMiddle) {
            var background = element("background");
            var file = "background-night-dashboard";
            background.removeObjects();
            background.src = file + ".png";
            background.style.height = dashboardHeight + "px";
            frameMiddle = background.addImageObject(file + "-middle.png", 0, frameCapHeight);
            frameBottom = background.addImageObject(file + "-bottom.png", 0, height - frameCapHeight);
        }
        frameMiddle.height = Math.min(dashboardHeight, height + 4) - 2 * frameCapHeight;
        frameMiddle.top = frameCapHeight - (dashboardHeight - height) / 2;
        frameBottom.top = height - frameCapHeight;
    }
    function showSections() {
        // Keep six extra pixels above the rounded corners when the forecast is hidden
        var height = dashboardHeight - (options.showMetrics ? 0 : 62) - (options.showForecast ? 0 : 98);
        element("metrics").style.display = options.showMetrics ? "" : "none";
        element("hourly-section").style.display = options.showForecast ? "" : "none";
        write("forecast-label", options.daily ? "Ближайшие дни" : "Ближайшие часы");
        var previous = options.daily ? "Предыдущие дни" : "Предыдущие часы";
        var next = options.daily ? "Следующие дни" : "Следующие часы";
        element("hourly-prev").title = previous;
        element("hourly-prev").setAttribute("aria-label", previous);
        element("hourly-next").title = next;
        element("hourly-next").setAttribute("aria-label", next);
        drawFrame(comfortOpen ? dashboardHeight : height);
        element("card").style.height = (height - 8) + "px";
    }
    function clearWeather() {
        write("temperature", "—°");
        element("temperature").className = "";
        element("current").className = "";
        write("condition", "Загрузка погоды");
        element("condition").title = "";
        write("outlook", "");
        element("outlook").title = "";
        write("feels", "");
        element("weather-icon").className = "wx-icon";
        element("weather-icon").style.backgroundImage = "none";
        element("weather-icon").title = "";
        for (var i = 0; i < 3; i++) {
            write("period-name-" + i, "—");
            write("period-temp-" + i, "—°");
            element("period-icon-" + i).style.backgroundImage = "none";
        }
        renderMetrics({});
        element("hourly").innerHTML = "";
        if (trackTimer) { clearInterval(trackTimer); trackTimer = null; }
        trackPosition = 0;
        element("hourly-prev").disabled = true;
        element("hourly-next").disabled = true;
    }
    function forecastItems() {
        return data && (options.daily ? data.days : data.hours) || [];
    }
    function updateForecastControls() {
        var maximum = Math.max(0, forecastItems().length - visibleItems);
        element("hourly-prev").disabled = forecastOffset === 0;
        element("hourly-next").disabled = forecastOffset === maximum;
    }
    function moveForecastTrack(position) {
        trackPosition = position;
        element("hourly-track").style.left = -Math.round(position) + "px";
    }
    function dayCard(day, index) {
        var weekday = day.title.charAt(0).toUpperCase() + day.title.substring(1);
        var date = day.date ? Number(day.date.substr(8, 2)) : Number(day.subtitle) || day.subtitle;
        var label = day.subtitle === "Сегодня" ? "Сегодня" : weekday + (date ? ", " + date : "");
        var description = weekday + (day.date ? ", " + day.date.split("-").reverse().join(".") : "");
        if (day.condition) { description += "\n" + day.condition; }
        description += "\nДнём " + degrees(day.high) + " · Ночью " + degrees(day.low);
        return '<div class="hour-item day-item" title="' + safe(description) + '"><span class="hour-time">' + safe(label) +
            '</span><span class="symbol wx-icon" id="hour-icon-' + index + '"></span><span class="day-high">' +
            degrees(day.high) + '</span><span class="day-low">' + degrees(day.low) + '</span></div>';
    }
    function renderForecast() {
        if (trackTimer) { clearInterval(trackTimer); trackTimer = null; }
        var items = forecastItems();
        var maximum = Math.max(0, items.length - visibleItems);
        forecastOffset = Math.max(0, Math.min(forecastOffset, maximum));
        updateForecastControls();
        var cards = "";
        for (var h = 0; h < items.length; h++) {
            var hour = items[h];
            if (options.daily) {
                cards += dayCard(hour, h);
            } else if (hour.event) {
                var event = hour.event === "sunrise" ? "sunrise" : "sunset";
                cards += '<div class="hour-item hour-sun"><span class="hour-time">' + safe(hour.time) + '</span><span class="sun-icon ' + event + '-icon"></span><span class="hour-temp">' + (event === "sunrise" ? "Восход" : "Закат") + '</span></div>';
            } else {
                var chance = hour.precipitationProbability;
                cards += '<div class="hour-item"><span class="hour-time">' + safe(hour.time) + '</span><span class="symbol wx-icon" id="hour-icon-' + h + '"></span><span class="hour-chance" title="Вероятность осадков">' + (chance === null || chance === undefined ? "" : chance + "%") + '</span><span class="hour-temp">' + degrees(hour.temperature) + '</span></div>';
            }
        }
        if (options.daily && !items.length) {
            element("hourly").innerHTML = '<div class="forecast-empty">Прогноз по дням недоступен</div>';
            return;
        }
        element("hourly").innerHTML = '<div id="hourly-track" style="width:' + items.length * itemWidth + 'px">' + cards + '</div>';
        moveForecastTrack(forecastOffset * itemWidth);
        for (var hi = 0; hi < items.length; hi++) {
            var hourly = items[hi];
            if (!hourly.event) {
                var icon = element("hour-icon-" + hi);
                setIcon(icon, hourly.condition, "", hourly.iconIndex, !options.daily && (hourly.hour < 6 || hourly.hour >= 20), 32);
                if (options.daily) { icon.title = icon.parentNode.title; }
            }
        }
    }
    function scrollForecast(amount) {
        var maximum = Math.max(0, forecastItems().length - visibleItems);
        var next = Math.max(0, Math.min(forecastOffset + amount, maximum));
        if (next === forecastOffset) { return; }
        forecastOffset = next;
        updateForecastControls();
        if (trackTimer) { clearInterval(trackTimer); }
        var from = trackPosition;
        var to = forecastOffset * itemWidth;
        var startedAt = new Date().getTime();
        trackTimer = setInterval(function () {
            var progress = Math.max(0, Math.min(1, (new Date().getTime() - startedAt) / 220));
            var eased = progress * progress * (3 - 2 * progress);
            moveForecastTrack(from + (to - from) * eased);
            if (progress === 1) { clearInterval(trackTimer); trackTimer = null; }
        }, 16);
    }
    function wheelForecast(event) {
        if (!options.showForecast) { return; }
        event = event || window.event;
        if (!event.wheelDelta) { return; }
        scrollForecast(event.wheelDelta < 0 ? 1 : -1);
        event.returnValue = false;
        return false;
    }
    function showWarningPage(index) {
        var page = warningPages[index];
        if (!page) { return; }
        warningIndex = index;
        var item = page.item;
        write("warning-heading", item.heading);
        element("warning-heading").style.fontSize = item.fontSize;
        element("warning-list").className = item.short ? "short" : "";
        element("warning-text").innerHTML = item.html;
        element("warning-text").style.top = -page.offset + "px";
        write("warning-count", (index + 1) + " / " + warningPages.length);
        element("warning-nav").style.display = warningPages.length > 1 ? "block" : "none";
        element("warning-prev").disabled = index === 0;
        element("warning-next").disabled = index === warningPages.length - 1;
    }
    function layoutWarnings() {
        var previous = warningPages[warningIndex];
        var heading = element("warning-heading");
        var body = element("warning-text");
        var height = element("warning-body").clientHeight;
        warningPages = [];
        warningIndex = 0;
        element("warning-list").className = "";
        for (var i = 0; i < warningItems.length; i++) {
            var item = warningItems[i];
            heading.innerText = item.title;
            heading.style.fontSize = "";
            if (heading.scrollWidth > heading.clientWidth) { heading.style.fontSize = "15px"; }
            var longTitle = heading.scrollWidth > heading.clientWidth;
            item.heading = longTitle ? "Предупреждение" : item.title;
            item.fontSize = heading.style.fontSize;
            item.html = safe((longTitle ? item.title + "\n" : "") + item.summary).replace(/\n/g, "<br />");
            body.innerHTML = item.html;
            // Each page fits three whole lines in the visible panel
            var textHeight = body.offsetHeight;
            item.short = textHeight <= height * 2 / 3;
            var count = height ? Math.max(1, Math.ceil(textHeight / height)) : 1;
            for (var j = 0; j < count; j++) {
                var offset = j * height;
                if (previous && previous.item.title === item.title && previous.item.expires === item.expires && offset <= previous.offset) {
                    warningIndex = warningPages.length;
                }
                warningPages.push({ item: item, offset: offset });
            }
        }
        showWarningPage(warningIndex);
    }
    function showWarnings() {
        var warnings = data && data.warnings || [];
        var now = new Date().getTime();
        var details = [];
        var first = null;
        warningItems = [];
        warningExpiry = 0;
        for (var i = 0; i < warnings.length; i++) {
            var item = warnings[i];
            if (!item || !item.title || !(item.expires > now)) { continue; }
            if (!first) { first = item; }
            if (!warningExpiry || item.expires < warningExpiry) { warningExpiry = item.expires; }
            var summary = (item.summary || "").replace(/\u00a0/g, " ").replace(/\. +(Действует )/, ".\n$1");
            if (!summary) {
                summary = item.message || "";
                if (item.until) { summary += (summary ? "\n" : "") + "Действует " + item.until; }
            }
            warningItems.push({ title: item.title, expires: item.expires, summary: summary });
            details.push(item.title + (summary ? "\n" + summary : ""));
        }
        element("warning").title = details.join("\n\n");
        if (!first) { closeWarnings(); }
        else if (warningOpen) { layoutWarnings(); }
        write("warning-title", first ? first.title : "");
        var until = first && first.until || "";
        var clock = /^до (\d+):(\d\d)/.exec(until);
        if (clock && first.expires - now <= (Number(clock[1]) * 60 + Number(clock[2])) * 60000) { until = clock[0]; }
        var comfort = data && data.comfort;
        element("hero").className = first ? (comfort ? "has-warning both" : "has-warning") : (comfort ? "" : "solo");
        var label = element("warning-title").parentNode;
        var deadline = element("warning-until");
        var extra = details.length - 1;
        label.className = "warning-label";
        deadline.innerText = until + (extra > 0 ? "  +" + extra : "");
        var stacked = extra > 0 && deadline.scrollWidth > deadline.clientWidth;
        if (stacked) { deadline.innerText = until + "\nЕщё " + extra; }
        if (comfort && label.scrollHeight > label.clientHeight) { label.className += " tight"; }
        if (comfort && (stacked || label.scrollHeight > label.clientHeight)) { label.className += " single-line"; }
        element("comfort").style.display = comfort ? "block" : "none";
        if (comfort) {
            WeatherComfort.showScore("comfort", comfort.score, !!first);
            element("comfort").title = comfort.score + " из 100\n" + comfort.text + "\nКомфорт по часам";
        }
    }
    function closeWarnings() {
        if (!warningOpen) { return; }
        warningOpen = false;
        warningPages = [];
        warningIndex = 0;
        updateAnimationTimer();
        element("main").style.visibility = "";
        element("warning-panel").style.display = "none";
    }
    function fitOutlook() {
        var outlook = element("outlook");
        element("current").className = "";
        if (outlook.scrollWidth > outlook.clientWidth) { element("current").className = "wrapped"; }
    }
    function openComfort() {
        if (!data || !data.comfort) { return; }
        comfortOpen = true;
        updateAnimationTimer();
        element("card").style.display = "none";
        element("comfort-view").style.display = "block";
        drawFrame(dashboardHeight);
        WeatherComfort.open(data, location(), options.units, options.animateWeather);
    }
    function closeComfort() {
        if (!comfortOpen) { return; }
        WeatherComfort.close();
        comfortOpen = false;
        updateAnimationTimer();
        element("comfort-view").style.display = "none";
        element("card").style.display = "";
        fitOutlook();
        showSections();
    }
    function render() {
        if (comfortOpen && (!data || !data.comfort)) { closeComfort(); }
        animatedLayer = null;
        document.body.className = options.locations.length > 1 ? "has-locations" : "";
        showSections();
        showUpdatedTime();
        if (location().autoName && data && typeof data.placeName === "string" && data.placeName) {
            location().name = data.placeName.substring(0, 75);
            location().autoName = false;
            store("location" + options.active + "Name", location().name);
            store("location" + options.active + "AutoName", "false");
        }
        var place = element("place");
        place.innerText = place.title = location().name;
        place.style.fontSize = "";
        if (place.scrollWidth > place.clientWidth) { place.style.fontSize = "13px"; }
        if (place.scrollWidth > place.clientWidth) { place.style.fontSize = "12px"; }
        if (place.scrollWidth > place.clientWidth && place.title.indexOf(", ") > 0) {
            place.innerText = place.title.split(", ")[0];
            place.style.fontSize = "";
        }
        element("open-site").href = weatherUrl();
        showWarnings();
        if (comfortOpen) { WeatherComfort.open(data, location(), options.units, options.animateWeather); }
        if (!data) { clearWeather(); updateAnimationTimer(); return; }
        var currentTemp = degrees(data.temperature);
        write("temperature", currentTemp);
        element("temperature").className = currentTemp.length >= 5 ? "compact" : "";
        write("condition", data.condition);
        element("condition").title = data.condition;
        write("outlook", data.outlook || "");
        element("outlook").title = data.outlook || "";
        fitOutlook();
        write("feels", "Ощущается как " + degrees(data.feelsLike));
        setIcon(element("weather-icon"), data.condition, data.conditionCode, data.iconIndex, data.isNight, 64);
        for (var i = 0; i < 3; i++) {
            var period = data.periods[i];
            write("period-name-" + i, period ? period.name : "—");
            setIcon(element("period-icon-" + i), period ? period.condition : "", "", period ? period.iconIndex : null, period && period.name === "Ночь", 32);
            write("period-temp-" + i, period ? degrees(period.temperature) : "—°");
        }
        renderMetrics(data);
        renderForecast();
        updateAnimationTimer();
    }
    function setStatus(message, detail) {
        var status = element("status");
        element("topbar").className = message ? "updating" : "";
        status.innerText = message;
        status.title = detail || message || "Состояние обновления";
        status.style.display = message ? "block" : "none";
    }
    function finishRefresh(error, response) {
        refreshRequest = null;
        try {
            if (error) { throw error; }
            data = WeatherParser.parseYandex(response);
            forecasts[cacheKey(location())] = data;
            forecastOffset = 0;
            saveCache();
            setStatus("");
            render();
        } catch (failure) {
            if (!data) { write("condition", "Нет данных"); }
            setStatus(data ? "Данные устарели" : "Ошибка загрузки", failure.message || String(failure));
        }
    }
    function performRefresh() {
        refreshStartTimer = null;
        try {
            var headers = {
                "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36",
                "Accept-Language": "ru-RU,ru;q=0.9",
                "Cache-Control": "no-cache"
            };
            var generation = refreshGeneration;
            refreshRequest = WeatherHttp.get(weatherUrl(), 40000, headers, function (error, response) {
                if (generation === refreshGeneration) { finishRefresh(error, response); }
            });
        } catch (error) { finishRefresh(error); }
    }
    function cancelRefresh() {
        refreshGeneration++;
        if (refreshStartTimer !== null) { clearTimeout(refreshStartTimer); refreshStartTimer = null; }
        if (refreshRequest) { refreshRequest.abort(); refreshRequest = null; }
    }
    function refresh(force) {
        var now = new Date().getTime();
        if (warningExpiry && now >= warningExpiry) { showWarnings(); }
        if (refreshStartTimer !== null || refreshRequest) { return; }
        if (force && now >= lastAttempt && now - lastAttempt < 10000) { return; }
        if (!force) {
            var updatedAt = data && Number(data.updatedAt);
            if (data && forecasts[cacheKey(location())] === data && updatedAt > 0 && now >= updatedAt && now - updatedAt < options.intervalMinutes * 60000) { return; }
            if (lastAttempt > 0 && now >= lastAttempt && now - lastAttempt < refreshRetryMs) { return; }
        }
        lastAttempt = now;
        setStatus("Обновление...");
        refreshStartTimer = setTimeout(performRefresh, 30);
    }
    function showLocation() {
        closeWarnings();
        closeComfort();
        cancelRefresh();
        forecastOffset = 0;
        lastAttempt = 0;
        loadCache();
        setStatus("");
        render();
        refresh(false);
    }
    function nextLocation() {
        if (options.locations.length < 2) { return; }
        element("next-place").blur();
        options.active = (options.active + 1) % options.locations.length;
        store("activeLocation", options.active);
        showLocation();
    }
    function highlightPlaceButton(highlight) {
        if (placeButtonTimer) { clearInterval(placeButtonTimer); }
        var target = highlight ? 100 : 48;
        placeButtonTimer = setInterval(function () {
            var difference = target - placeButtonOpacity;
            placeButtonOpacity += Math.abs(difference) <= 9 ? difference : difference > 0 ? 9 : -9;
            var button = element("next-place");
            button.style.filter = "alpha(opacity=" + placeButtonOpacity + ")";
            button.style.left = Math.round(-2 + (placeButtonOpacity - 48) / 26) + "px";
            if (placeButtonOpacity === target) { clearInterval(placeButtonTimer); placeButtonTimer = null; }
        }, 25);
    }
    function settingsClosed(event) {
        if (event.closeAction != event.Action.commit) { return; }
        var previous = location();
        var previousOptions = options;
        options = readWeatherSettings(value, previousOptions);
        if (options.daily !== previousOptions.daily) { forecastOffset = 0; }
        forgetRemovedPlaces(previousOptions.locations);
        var current = location();
        var moved = previous.lat !== current.lat || previous.lon !== current.lon;
        if (moved) { showLocation(); }
        else { render(); }
    }
    function start() {
        System.Gadget.settingsUI = "settings.html";
        System.Gadget.onSettingsClosed = settingsClosed;
        element("refresh").onclick = function () { refresh(true); };
        element("warning").onclick = function () {
            if (!warningItems.length) { return; }
            warningOpen = true;
            updateAnimationTimer();
            element("main").style.visibility = "hidden";
            element("warning-panel").style.display = "block";
            layoutWarnings();
        };
        element("warning-prev").onclick = function () { showWarningPage(warningIndex - 1); };
        element("warning-next").onclick = function () { showWarningPage(warningIndex + 1); };
        element("warning-panel").onmousewheel = function (event) {
            event = event || window.event;
            if (!event.wheelDelta || warningPages.length < 2) { return; }
            showWarningPage(warningIndex + (event.wheelDelta < 0 ? 1 : -1));
            event.returnValue = false;
            return false;
        };
        element("warning-close").onclick = closeWarnings;
        element("comfort").onclick = openComfort;
        element("comfort-close").onclick = closeComfort;
        document.onkeydown = function (event) {
            event = event || window.event;
            if (warningOpen && (event.keyCode === 37 || event.keyCode === 39)) {
                showWarningPage(warningIndex + (event.keyCode === 37 ? -1 : 1));
                event.returnValue = false;
                return false;
            }
            if (event.keyCode === 27) {
                if (comfortOpen && (WeatherComfort.hideHelp() || WeatherComfort.collapse())) { return; }
                closeComfort();
                closeWarnings();
            }
        };

        element("hourly-prev").onclick = function () { scrollForecast(-4); };
        element("hourly-next").onclick = function () { scrollForecast(4); };
        element("hourly-section").onmousewheel = wheelForecast;
        element("next-place").onclick = nextLocation;
        element("next-place").onmouseover = function () { highlightPlaceButton(true); };
        element("next-place").onmouseout = function () { highlightPlaceButton(document.activeElement === element("next-place")); };
        element("next-place").onfocus = function () { highlightPlaceButton(true); };
        element("next-place").onblur = function () { highlightPlaceButton(false); };
        options = readWeatherSettings(value);
        setInterval(function () { refresh(false); }, refreshCheckMs);
        showLocation();
    }
    return { start: start };
}());
