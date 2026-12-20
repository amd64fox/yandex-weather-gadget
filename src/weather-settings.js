function readWeatherSettings(read, previous) {
    var count = parseInt(read("locationCount"), 10);
    var locations = [];
    for (var i = 0; i < count && count <= 10; i++) {
        var prefix = "location" + i;
        var name = read(prefix + "Name");
        var lat = parseFloat(read(prefix + "Lat"));
        var lon = parseFloat(read(prefix + "Lon"));
        if (name && !isNaN(lat) && !isNaN(lon)) {
            locations.push({ name: name, lat: lat, lon: lon, autoName: read(prefix + "AutoName") === "true" });
        }
    }
    if (!locations.length) {
        locations = previous ? previous.locations : [{ name: "Харьковка, Оршанский район", lat: 54.44190663514991, lon: 30.41421211633299 }];
    }
    var active = parseInt(read("activeLocation"), 10);
    var units = read("units");
    var minutes = parseInt(read("intervalMinutes"), 10);
    var sections = read("openSections");
    if (!/^[0-3]$/.test(sections)) {
        sections = read("sectionLevel");
        if (!/^[01]$/.test(sections)) { sections = 3; }
    }
    return {
        locations: locations,
        active: active >= 0 && active < locations.length ? active : 0,
        units: /^(C|F)$/.test(units) ? units : previous ? previous.units : "C",
        intervalMinutes: minutes === 15 || minutes === 30 || minutes === 60 ? minutes : previous ? previous.intervalMinutes : 30,
        animateWeather: read("animateWeather") !== "false",
        showMetrics: (sections & 1) !== 0,
        showForecast: (sections & 2) !== 0,
        daily: read("forecastMode") === "days"
    };
}
