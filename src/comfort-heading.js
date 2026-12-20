var WeatherHeading = (function () {
    var timer = null, title, caption, texture, letters, text, lastOpacity;
    var layers = {
        snow_weak: [0, 27, 8], snow: [0, 41, 12], snow_strong: [1, 63, 53],
        cold_snow: [0, 54, 18], snow_uv: [0, 44, 13], snow_wind: [1, 60, 51],
        rain_weak: [2, 35, 4], rain: [2, 65, 8], rain_strong: [3, 92, 77],
        cold_rain: [2, 52, 6], cold_rain_wind: [3, 78, 66],
        wind: [4, 0, 106], thunder: [5, 0, 0]
    };
    var plain = /^(cool|cold|heat|uv|comfortable_later|improvement|deterioration|swings|ideal|good|normal|unfavorable|bad)$/;
    var jumps = { comfortable_later: 2, improvement: 1, ideal: 4, good: 4 };
    function stop() {
        if (timer !== null) { clearInterval(timer); timer = null; }
        if (!letters) { return; }
        title.innerText = text;
        texture.style.display = "none";
        letters = null;
    }
    function split() {
        letters = [];
        title.innerHTML = "";
        var words = text.split(" ");
        for (var n = 0; n < words.length; n++) {
            if (n) { title.appendChild(document.createTextNode(" ")); }
            var word = document.createElement("span");
            for (var i = 0; i < words[n].length; i++) {
                var glyph = document.createElement("i");
                glyph.appendChild(document.createTextNode(words[n].charAt(i)));
                letters.push({ style: glyph.style });
                word.appendChild(glyph);
            }
            title.appendChild(word);
        }
    }
    function layout() {
        var size = 27, wrap;
        title.style.whiteSpace = "nowrap";
        title.style.lineHeight = "36px";
        do {
            title.style.fontSize = size + "px";
            wrap = title.scrollWidth > 480;
            size--;
        } while (size >= 21 && wrap);
        if (wrap) {
            title.style.whiteSpace = "normal";
            title.style.lineHeight = "27px";
            for (size = 24; size >= 15; size--) {
                title.style.fontSize = size + "px";
                if (title.scrollHeight <= 54) { break; }
            }
        }
        caption.style.display = wrap ? "none" : "block";
        texture.style.height = wrap ? "54px" : "36px";
        title.title = text + (wrap ? "\n" + caption.innerText : "");
        texture.title = title.title;
    }
    function pulse(value, center, width) {
        return Math.max(0, 1 - Math.abs(value - center) / width);
    }
    function moveLayer(style, layer, seconds, depth) {
        var x = Math.round(layer[2] * seconds * depth + (depth === 1 ? 0 : 73));
        var y = Math.round(layer[1] * seconds * depth + (depth === 1 ? 0 : 13));
        style.backgroundPosition = x % 192 + "px " + (y % 32 - 31 - layer[0] * 96) + "px";
    }
    function draw(effect, layer, seconds) {
        var t = seconds / 6;
        var power = Math.min(1, seconds / 0.48, (6 - seconds) / 0.6);
        var cold = effect === "cool" || effect.indexOf("cold") === 0;
        var wind = effect.indexOf("wind") >= 0;
        var sun = effect === "uv" || effect === "snow_uv";
        var storm = effect === "thunder" ? pulse(seconds, 1.2, 0.08) + pulse(seconds, 1.32, 0.08) + pulse(seconds, 2.16, 0.13) : 0;
        var gust = wind ? Math.pow(Math.sin(t * Math.PI * 3), 4) : 0;
        var heat = effect === "heat" ? Math.pow(Math.sin(t * Math.PI), 2) : 0;
        if (layer) {
            var alpha = effect === "thunder" ? storm : wind ? 0.4 + gust * 0.6 : 1;
            var opacity = Math.round(100 * power * alpha);
            if (opacity !== lastOpacity) {
                texture.style.visibility = opacity ? "visible" : "hidden";
                texture.style.filter = opacity === 100 ? "" : "alpha(opacity=" + opacity + ")";
                lastOpacity = opacity;
            }
            moveLayer(texture.children[0].style, layer, seconds, 1);
            if (layer[0] < 2) { moveLayer(texture.children[1].style, layer, seconds, 0.58); }
        }
        for (var i = 0; i < letters.length; i++) {
            var letter = letters[i], x = 0, y = 0, color = "";
            var u = i / letters.length;
            var phase = seconds * 5 - u * 9;
            if (cold) {
                var speed = effect === "cool" ? 22 : effect === "cold" ? 33 : 38;
                var chill = seconds * speed + i * 2.41;
                x = Math.sin(chill) * (effect === "cool" ? 0.55 : 0.85);
                y = Math.cos(chill * 0.79) * (effect === "cool" ? 0.52 : 0.8);
            }
            if (wind) {
                x += gust * (2 + 1.5 * Math.cos(phase));
                y += gust * Math.sin(phase);
            }
            if (sun) {
                var ray = (t * (effect === "uv" ? 3 : 2) % 1) * 1.5 - 0.25;
                var light = pulse(u, ray, 0.23) * power;
                color = "rgb(" + Math.round(246 - 68 * light) + "," + Math.round(249 - 119 * light) + ",255)";
            } else if (effect === "heat") {
                y = heat * (Math.sin(phase) * 2.3 + 0.4);
                x = heat * Math.cos(phase * 1.7);
                color = "rgb(255," + Math.round(249 - heat * 44) + "," + Math.round(255 - heat * 100) + ")";
            } else if (effect === "thunder") {
                y = storm * Math.sin(i * 19) * 2;
            } else if (jumps[effect]) {
                var p = (t * jumps[effect] % 1) * 1.7 - u;
                var lift = effect === "ideal" ? 4 : effect === "improvement" ? 0 : 2.5;
                y = -lift * Math.max(0, Math.sin(Math.PI * Math.min(1, Math.max(0, p * 3)))) +
                    pulse(p, 0.37, 0.09) * 1.5 - pulse(p, 0.49, 0.1);
            } else if (effect === "swings") {
                y = (u - 0.5) * 7 * Math.sin(t * 4 * Math.PI);
            } else if (effect === "deterioration") {
                x = (i % 2 ? -1 : 1) * Math.sin(t * Math.PI);
                y = (1 + Math.cos(i * 0.8)) * Math.sin(t * Math.PI);
            } else if (effect === "bad") {
                var shock = pulse(seconds, 0.84, 0.34) + pulse(seconds, 2.46, 0.36);
                x = Math.min(0.9, u) * 5 * shock;
                y = -shock * 2;
            } else if (effect === "normal" || effect === "unfavorable") {
                y = Math.sin(t * 10 * Math.PI - u * 5) * (effect === "normal" ? 0.6 : 1.8);
            } else if (layer && layer[0] === 2) {
                y += 0.66 * Math.sin(phase * 3);
            }
            // Avoid reading each glyph's inline style across the MSHTML boundary on every frame
            x = Math.round(x * power);
            y = Math.round(y * power);
            if (letter.x !== x) { letter.style.left = x + "px"; letter.x = x; }
            if (letter.y !== y) { letter.style.top = y + "px"; letter.y = y; }
            if (color && letter.color !== color) { letter.style.color = color; letter.color = color; }
        }
    }
    function show(value, effect, motion) {
        stop();
        text = value;
        title = document.getElementById("comfort-title");
        caption = document.getElementById("comfort-caption");
        texture = document.getElementById("comfort-weather");
        var layer = Object.prototype.hasOwnProperty.call(layers, effect) ? layers[effect] : null;
        var play = motion && (layer || plain.test(effect)) && value.length < 120;
        if (play) { split(); } else { title.innerText = value; }
        layout();
        if (!play) { return; }
        if (layer) {
            lastOpacity = -1;
            texture.style.display = "block";
            texture.children[0].style.display = "block";
            texture.children[1].style.display = layer[0] < 2 ? "block" : "none";
        }
        var start = new Date().getTime();
        draw(effect, layer, 0);
        timer = setInterval(function () {
            var elapsed = (new Date().getTime() - start) / 1000;
            if (elapsed < 0 || elapsed >= 6) { stop(); return; }
            draw(effect, layer, elapsed);
        }, 33);
    }
    return { show: show, stop: stop };
}());
