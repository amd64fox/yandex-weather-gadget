(function (root) {
    function text(value) {
        return String(value || "").replace(/<[^>]*>/g, "").replace(/&nbsp;|&#160;|[\u00a0\u202f]/g, " ").replace(/&amp;/g, "&").replace(/&#(\d+);/g, function (_, number) {
            return String.fromCharCode(parseInt(number, 10));
        }).replace(/[\u200b-\u200d\u2060]/g, "").replace(/\s+/g, " ").replace(/^\s+|\s+$/g, "");
    }

    function field(html, pattern) {
        var match = pattern.exec(html);
        return match ? text(match[1]) : "";
    }

    function conditionName(code) {
        var names = {
            CLEAR: "Ясно",
            PARTLY_CLOUDY: "Малооблачно",
            CLOUDY: "Облачно с прояснениями",
            OVERCAST: "Пасмурно",
            LIGHT_RAIN: "Небольшой дождь",
            RAIN: "Дождь",
            HEAVY_RAIN: "Сильный дождь",
            SHOWERS: "Ливень",
            SLEET: "Снег с дождём",
            WET_SNOW: "Дождь со снегом",
            LIGHT_SNOW: "Небольшой снег",
            SNOW: "Снег",
            SNOW_SHOWERS: "Снегопад",
            HAIL: "Град",
            THUNDERSTORM: "Гроза",
            THUNDERSTORM_WITH_RAIN: "Дождь с грозой",
            THUNDERSTORM_WITH_HAIL: "Гроза с градом"
        };
        var key = String(code || "").toUpperCase().replace(/-/g, "_");
        return names.hasOwnProperty(key) ? names[key] : "Погода";
    }

    function currentIcon(icon, condition) {
        // The current precipitation report can be newer than the fact icon
        if (/снег с дожд|дождь со снег/i.test(condition)) { return 18; }
        if (/гроз|град/i.test(condition)) { return null; }
        var precipitation = /снег/i.test(condition) ? "sn" : /дожд|ливень/i.test(condition) ? "ra" : "";
        var symbols = { skc_d: 26, skc_n: 27, bkn_d: 23, bkn_n: 24, ovc: 25 };
        if (symbols.hasOwnProperty(icon)) { return precipitation ? null : symbols[icon]; }
        var match = /^(bkn|ovc)_([-+]?)(ra|sn)(?:_([dn]))?$/.exec(icon);
        if (!match || match[3] !== precipitation) { return null; }
        var sky = match[1] === "ovc" ? 12 : match[4] === "n" ? 6 : 0;
        var strength = match[2] === "-" ? 0 : match[2] === "+" ? 2 : 1;
        if (/слабый|небольшой/i.test(condition)) { strength = 0; }
        else if (/сильный|ливень|снегопад/i.test(condition)) { strength = 2; }
        return sky + (match[3] === "sn" ? 3 : 0) + strength;
    }

    function temperature(value) {
        var match = /([+-]?\d+)/.exec(String(value).replace(/\u2212/g, "-"));
        return match ? parseInt(match[1], 10) : null;
    }

    function factFromPage(html) {
        var match = /\\"fact\\":(\{[^{}]*\})/.exec(html);
        if (!match) {
            return null;
        }
        try {
            return JSON.parse(match[1].replace(/\\"/g, '"'));
        } catch (error) {
            return null;
        }
    }

    // The page embeds individual React rows inside JSON strings
    function pageRow(html, reference) {
        var index = html.indexOf(reference);
        if (index < 0) { return null; }
        var start = html.indexOf(":", html.lastIndexOf("\\n", index)) + 1;
        var end = html.indexOf("\\n", index + reference.length);
        if (!start || end < start || end - start > 65536) { return null; }
        try {
            var row = JSON.parse('"' + html.substring(start, end) + '"');
            return JSON.parse(row.charAt(0) === "I" ? row.substring(1) : row);
        } catch (error) { return null; }
    }

    function comfortRequest(html, component) {
        var token = /\\"csrfToken\\":\\"([^"\\]+)\\"/.exec(html);
        if (!token || !/^\$L[\da-f]+$/.test(component[1])) { return null; }
        var imports = pageRow(html, "\\n" + component[1].substring(2) + ":");
        var dependencies = imports && imports[1];
        var scripts = [];
        if (dependencies) {
            for (var i = dependencies.length - 1; i > 0 && scripts.length < 3; i -= 2) {
                var ref = dependencies[i];
                var path = /^\$[\da-f]+$/.test(ref) ? pageRow(html, "\\n" + ref.substring(1) + ":") : ref;
                if (/^static\/chunks\/\d+-[a-f0-9]+\.js$/.test(path)) { scripts.push(path); }
            }
        }
        return scripts.length ? { token: token[1], scripts: scripts } : null;
    }

    function parseComfort(component) {
        var entry = component && component[3] && component[3].entry;
        if (!entry || typeof entry.score !== "number" || entry.score < 0 || entry.score > 100 || !entry.text) { return null; }
        return { score: Math.round(entry.score), text: text(entry.text) };
    }

    function parseWarnings(html) {
        var row = pageRow(html, '\\"warningsCap\\":');
        var cap = row && row[3] && row[3].warningsCap;
        var alerts = cap && cap.alerts || [];
        var result = [];
        for (var i = 0; i < alerts.length; i++) {
            var alert = alerts[i];
            var time = alert && /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d):(\d\d)(?:\.\d+)?(?:Z|([+-])(\d\d):?(\d\d))$/.exec(alert.endTime);
            if (!time || !alert.header) { continue; }
            // IE8 does not parse ISO dates with offsets reliably
            var offset = time[7] ? (time[7] === "-" ? -1 : 1) * (Number(time[8]) * 60 + Number(time[9])) : 0;
            var expires = Date.UTC(time[1], time[2] - 1, time[3], time[4], time[5] - offset, time[6]);
            result.push({
                title: text(alert.header), expires: expires, until: "до " + time[4] + ":" + time[5] + " " + time[3] + "." + time[2],
                message: text(alert.message),
                summary: alerts.length === 1 && cap.message !== "$undefined" ? text(cap.message) : ""
            });
        }
        return result;
    }

    function parseHours(html) {
        var result = [];
        var seen = {};
        var pattern = /<li class="[^"]*AppHourlyItem_container[^>]*>([\s\S]*?)<\/li>/g;
        var match;
        while ((match = pattern.exec(html))) {
            var block = match[1];
            var dateTime = field(block, /<time[^>]*dateTime="([^"]+)"/i);
            var timeLabel = field(block, /<time[^>]*>([\s\S]*?)<\/time>/i);
            var hourMatch = /(\d{1,2}):(\d{2})/.exec(timeLabel);
            var main = field(block, /<p class="[^"]*AppHourlyItem_main[^>]*>([\s\S]*?)<\/p>/i);
            var event = main === "Восход" ? "sunrise" : main === "Закат" ? "sunset" : "";
            var temp = temperature(main);
            var key = (event || "weather") + dateTime;
            if (!hourMatch || !dateTime || !event && temp === null || seen[key]) {
                continue;
            }
            seen[key] = true;
            if (event) {
                result.push({ time: timeLabel, dateTime: dateTime, event: event });
                continue;
            }
            var accessible = field(block, /<p class="[^"]*visuallyHidden[^>]*>([\s\S]*?)<\/p>/i);
            var condition = /°[,，]\s*([^,，]+)[,，]/.exec(accessible);
            var icon = /AppHourlyItem_icon[^\"]*" style="--icon:(\d+)"/.exec(block);
            var probability = field(block, /<span class="[^"]*AppHourlyItem_secondary[^>]*>([\s\S]*?)<\/span>/i);
            result.push({
                time: timeLabel,
                dateTime: dateTime,
                hour: parseInt(hourMatch[1], 10),
                temperature: temp,
                condition: condition ? text(condition[1]) : "",
                iconIndex: icon ? parseInt(icon[1], 10) : null,
                precipitationProbability: probability ? temperature(probability) : null
            });
        }
        // In fractional time zones the site can place sunrise after a later hourly card
        result.sort(function (a, b) {
            if (a.dateTime === b.dateTime) { return Number(!!a.event) - Number(!!b.event); }
            return a.dateTime < b.dateTime ? -1 : 1;
        });
        return result;
    }

    function forecastStart(html, weekday) {
        var local = /\\"localTime\\":\\"(\d{4})-(\d\d)-(\d\d)T/.exec(html);
        if (local) { return Date.UTC(local[1], local[2] - 1, local[3]); }
        // The site's UTC timestamp may be one calendar day away from the location
        var utc = /<time\b[^>]*dateTime="(\d{4})-(\d\d)-(\d\d)T[^"]*Z"/i.exec(html);
        if (!utc) { return null; }
        var weekdays = ["вс", "пн", "вт", "ср", "чт", "пт", "сб"];
        for (var shift = -1; shift <= 1; shift++) {
            var start = Date.UTC(utc[1], utc[2] - 1, Number(utc[3]) + shift);
            if (weekdays[new Date(start).getUTCDay()] === weekday.toLowerCase()) { return start; }
        }
        return null;
    }

    function forecastDate(start, index) {
        if (start === null) { return ""; }
        var date = new Date(start + index * 86400000);
        return date.getUTCFullYear() + "-" + ("0" + (date.getUTCMonth() + 1)).slice(-2) + "-" + ("0" + date.getUTCDate()).slice(-2);
    }

    function conditionKey(icon) {
        // Day, night and overcast variants share the same six precipitation types
        if (icon < 18) { return icon % 6; }
        if (icon === 24) { return 23; }
        if (icon === 27) { return 26; }
        return icon;
    }

    function dayConditions(html, hours) {
        var labels = { 23: conditionName("CLOUDY").toLowerCase() };
        var byDay = [];
        var current = null;
        for (var i = 0; i < hours.length; i++) {
            if (hours[i].condition && hours[i].iconIndex !== null) { labels[conditionKey(hours[i].iconIndex)] = hours[i].condition; }
        }
        var pattern = /<article\b[^>]*AppForecastDay_container[^>]*\bdata-day="(\d+)_\d+"[^>]*>|<div\b[^>]*AppForecastDayPart_icon[^>]*--icon:\s*(\d+)[^>]*><\/div>\s*<div\b[^>]*AppForecastDayPart_text[^>]*>([\s\S]*?)<\/div>/g;
        var match;
        while ((match = pattern.exec(html))) {
            if (match[1]) {
                current = {};
                byDay[Number(match[1]) - 1] = current;
                continue;
            }
            var label = text(match[3]);
            if (!label) { continue; }
            var key = conditionKey(Number(match[2]));
            labels[key] = label;
            // A single sun icon can mean clear or partly cloudy, so prefer that day's midday text
            if (current && (!current[key] || /grid-area:\s*d-icon/.test(match[0]))) { current[key] = label; }
        }
        return function (day, icon) {
            var key = conditionKey(icon);
            return byDay[day] && byDay[day][key] || labels[key] || "";
        };
    }

    function parseDays(html, hours) {
        var result = [];
        var start = null;
        var pattern = /<div class="[^"]*AppShortForecastDay_container[^>]*>/g;
        var matches = [];
        var match;
        while (matches.length < 11 && (match = pattern.exec(html))) {
            matches.push(match.index);
        }
        if (!matches.length) { return result; }
        var condition = dayConditions(html, hours);
        for (var i = 0; i < matches.length && i < 10; i++) {
            var block = html.substring(matches[i], i + 1 < matches.length ? matches[i + 1] : matches[i] + 1500);
            var title = field(block, /<span class="[^"]*AppShortForecastDay_title[^>]*>([\s\S]*?)<\/span>/i);
            if (i === 0) { start = forecastStart(html, title); }
            var subtitle = field(block, /<span class="[^"]*AppShortForecastDay_subtitle[^>]*>([\s\S]*?)<\/span>/i);
            var temperatures = [];
            var icon = /AppShortForecastDay_icon[^\"]*" style="--icon:(\d+)"/.exec(block);
            var tempsPattern = /<span class="[^"]*AppShortForecastDay_temperature[^>]*>([\s\S]*?)<\/span>/g;
            var tempMatch;
            while (temperatures.length < 2 && (tempMatch = tempsPattern.exec(block))) {
                temperatures.push(temperature(text(tempMatch[1])));
            }
            if (title && temperatures.length === 2) {
                var iconIndex = icon ? parseInt(icon[1], 10) : null;
                result.push({
                    title: title, subtitle: subtitle, date: forecastDate(start, i),
                    high: temperatures[0], low: temperatures[1],
                    iconIndex: iconIndex, condition: icon ? condition(i, iconIndex) : ""
                });
            }
        }
        return result;
    }

    function periodName(hour) {
        if (hour < 6) { return "Ночь"; }
        if (hour < 12) { return "Утро"; }
        if (hour < 18) { return "День"; }
        return "Вечер";
    }

    function parsePeriods(hours) {
        var groups = [];
        for (var i = 0; i < hours.length; i++) {
            if (hours[i].event) { continue; }
            var name = periodName(hours[i].hour);
            if (!groups.length || groups[groups.length - 1].name !== name) {
                if (groups.length === 4) { break; }
                groups.push({ name: name, hours: [] });
            }
            groups[groups.length - 1].hours.push(hours[i]);
        }
        var result = [];
        for (var j = 1; j < groups.length; j++) {
            var group = groups[j];
            var point = group.hours[Math.floor(group.hours.length / 2)];
            result.push({ name: group.name, temperature: point.temperature, condition: point.condition, iconIndex: point.iconIndex });
        }
        return result;
    }

    function gaugeAppearance(block) {
        var uses = block.match(/<use\b[^>]*>/g) || [];
        var activeUse = uses[1] || "";
        var markerUse = uses[2] || "";
        var color = /stroke="var\((--[^)]+)\)"/.exec(activeUse);
        var tone = color ? color[1].replace(/^--parameter-/, "").replace(/^--text-secondary$/, "neutral") : "";
        var length = /--(?:line|gauge)-length:([\d.]+)px/.exec(block);
        var segment = /stroke-dasharray="55\.8 [\d.]+"/.test(activeUse) ? /stroke-dashoffset="(-?[\d.]+)"/.exec(activeUse) : null;
        var marker = /stroke-dasharray="0 210"/.test(markerUse) ? /stroke-dashoffset="(-?[\d.]+)"/.exec(markerUse) : null;
        return {
            tone: tone,
            length: length ? Number(length[1]) : null,
            segment: segment ? Math.round(Math.abs(Number(segment[1])) / 71.8) : null,
            markerOffset: marker ? Number(marker[1]) : null
        };
    }

    function wellbeing(html, label, numberClass) {
        var pattern = new RegExp('<li aria-label="[^"]*' + label + '[^"]*"[^>]*>([\\s\\S]*?)<\\/li>', 'i');
        var match = pattern.exec(html);
        if (!match) { return { value: null, description: "", gauge: gaugeAppearance("") }; }
        var number = field(match[1], new RegExp('<span class="[^"]*' + numberClass + '[^>]*>([\\s\\S]*?)<\\/span>', 'i'));
        var description = field(match[1], /<p class="[^"]*AppWellBeingCard_description__subtitle[^>]*>([\s\S]*?)<\/p>/i);
        return { value: temperature(number), description: description, gauge: gaugeAppearance(match[1]) };
    }

    function weatherMetric(metric) {
        var color = metric && /^var\(--decor-([a-z-]+)-\d+\)$/.exec(metric.color);
        return {
            description: metric && metric.sub !== "$undefined" ? text(metric.sub) : "",
            color: color ? color[1] : ""
        };
    }

    function parseYandex(html) {
        if (typeof html !== "string" || html.length < 1000) {
            throw new Error("Пустой ответ Яндекса");
        }
        var fact = factFromPage(html);
        if (!fact || typeof fact.temperature !== "number") {
            throw new Error("Яндекс изменил формат страницы");
        }
        var factIcon = /(?:AppFact|FactWith(?:out)?Character)_condition__icon[^\"]*" style="--icon:(\d+)"/.exec(html);
        var condition = field(html, /<span class="[^"]*(?:AppFact|FactWith(?:out)?Character)_warning__first_text[^>]*>([\s\S]*?)<\/span>/i);
        var outlook = field(html, /<div class="[^"]*(?:AppFact|FactWith(?:out)?Character)_warning__second[^>]*>([\s\S]*?)<\/div>/i);
        if (!condition || !outlook) {
            // The accessible forecast separates both phrases with a zero-width non-joiner
            var summary = /<p\b[^>]*visuallyHidden[^>]*>[^<]*?погода сейчас:\s*([^<\u200c]+?)\.?\u200c([^<]*?),\s*Температура воздуха/i.exec(html);
            if (summary) {
                condition = condition || text(summary[1]);
                outlook = outlook || text(summary[2]);
            }
        }
        var hours = parseHours(html);
        var days = parseDays(html, hours);
        if (!hours.length || !days.length) {
            throw new Error("Прогноз Яндекса не найден на странице");
        }
        var row = pageRow(html, '\\"warningWeather\\":');
        var weather = row && row[3] && row[3].warningWeather;
        var metrics = weather && weather.data || {};
        var wind = weatherMetric(metrics.wind);
        if (metrics.wind && text(metrics.wind.text) === "Штиль") { wind.description = "Штиль"; }
        var humidity = weatherMetric(metrics.humidity);
        var reference = /\\"dayComfort\\":\\"\$L([\da-f]+)\\"/.exec(html);
        var component = reference && pageRow(html, "\\n" + reference[1] + ":");
        var comfort = parseComfort(component);
        var uv = wellbeing(html, "УФ-индекс", "UvIndexRange_range__number");
        var magnetic = wellbeing(html, "Магнитные бури", "AppMagneticStormsRange_range__number");
        var pressureCard = /<li\b[^>]*\saria-label="(?:атмосферное\s+)?давление([^"]*)"[^>]*>([\s\S]*?)<\/li>/i.exec(html);
        var pressure = weatherMetric(metrics.pressure);
        var pressureGauge = gaugeAppearance(pressureCard ? pressureCard[2] : "");
        if (!pressureGauge.tone) { pressureGauge.tone = pressure.color; }
        return {
            temperature: fact.temperatureInCelsius !== undefined ? fact.temperatureInCelsius : fact.temperature,
            placeName: parsePlaceName(html),
            feelsLike: fact.feelsLikeInCelsius !== undefined ? fact.feelsLikeInCelsius : fact.feelsLike,
            condition: condition || conditionName(fact.condition),
            outlook: outlook,
            warnings: parseWarnings(html),
            comfort: comfort,
            comfortRequest: comfort ? comfortRequest(html, component) : null,
            conditionCode: fact.condition || "",
            iconIndex: factIcon ? parseInt(factIcon[1], 10) : condition ? currentIcon(fact.icon, condition) : null,
            wind: fact.windSpeedInMetersPerSecond !== undefined ? fact.windSpeedInMetersPerSecond : fact.windSpeed,
            windGust: fact.windGust,
            windDescription: wind.description,
            windColor: wind.color,
            pressure: fact.pressure,
            pressureDescription: (pressureCard && field(pressureCard[1], /:\s*(.+)$/)) || pressure.description.toLowerCase(),
            pressureGauge: pressureGauge,
            humidity: fact.humidity,
            humidityDescription: humidity.description,
            humidityColor: humidity.color,
            uvIndex: uv.value,
            uvDescription: uv.description,
            uvGauge: uv.gauge,
            magneticIndex: magnetic.value,
            magneticDescription: magnetic.description,
            magneticGauge: magnetic.gauge,
            isNight: fact.daytime === "NIGHT",
            hours: hours,
            periods: parsePeriods(hours),
            days: days,
            updatedAt: new Date().getTime()
        };
    }

    function parseCoordinates(input) {
        var value = String(input || "").replace(/&amp;/g, "&").replace(/\\&/g, "&");
        var latMatch = /(?:[?&]|^)lat(?:itude)?=([+-]?\d+(?:\.\d+)?(?:e[+-]?\d+)?)(?=[&#\s"'<>]|$)/i.exec(value);
        var lonMatch = /(?:[?&]|^)lon(?:gitude)?=([+-]?\d+(?:\.\d+)?(?:e[+-]?\d+)?)(?=[&#\s"'<>]|$)/i.exec(value);
        var lat;
        var lon;
        if (latMatch && lonMatch) {
            lat = parseFloat(latMatch[1]);
            lon = parseFloat(lonMatch[1]);
        } else {
            var plain = /^\s*([+-]?\d+(?:\.\d+)?)\s*[,;\s]\s*([+-]?\d+(?:\.\d+)?)\s*$/.exec(value);
            if (!plain) { return null; }
            lat = parseFloat(plain[1]);
            lon = parseFloat(plain[2]);
        }
        if (isNaN(lat) || isNaN(lon) || lat < -90 || lat > 90 || lon < -180 || lon > 180) {
            return null;
        }
        return { lat: lat, lon: lon };
    }
    function weatherUrl(coordinates) {
        return "https://yandex.ru/pogoda/ru?lat=" + encodeURIComponent(coordinates.lat) + "&lon=" + encodeURIComponent(coordinates.lon);
    }

    function parsePlaceName(html) {
        if (typeof html !== "string") { return ""; }
        var heading = /<h1\b[^>]*>([\s\S]*?)<\/h1>/i.exec(html);
        if (!heading) { return ""; }
        var detail = /<p\b[^>]*>([\s\S]*?)<\/p>/i.exec(heading[1]);
        if (!detail) { return ""; }
        var location = text(detail[1]).replace(/^\s*\(\s*|\s*\)\s*$/g, "");
        location = location.replace(/,\s*\d+(?:\.\d+)?\s*[сю]\.ш\.,\s*\d+(?:\.\d+)?\s*[вз]\.д\.$/i, "");
        if (!/[A-Za-zА-Яа-яЁё]{2}/.test(location) || /[сю]\.ш\.|[вз]\.д\./i.test(location)) { return ""; }
        var parts = location.split(",");
        return text(parts.slice(0, 2).join(", "));
    }

    root.WeatherParser = { parseYandex: parseYandex, parseCoordinates: parseCoordinates, parsePlaceName: parsePlaceName, weatherUrl: weatherUrl, conditionName: conditionName };
    if (typeof module !== "undefined" && module.exports) {
        module.exports = root.WeatherParser;
    }
}(this));
