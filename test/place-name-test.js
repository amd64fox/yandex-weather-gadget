var assert = require("assert");
var parser = require("../src/weather-parser.js");

assert.strictEqual(parser.parsePlaceName('<h1>Погода в Лос-Анджелесе<p class="visuallyHidden"> (район Даунтаун, Лос-Анджелес, штат Калифорния, США)</p></h1>'), "район Даунтаун, Лос-Анджелес");
assert.strictEqual(parser.parsePlaceName('<h1>Погода в Харьковке<p class="visuallyHidden"> (деревня Харьковка, Витебская область, Беларусь)</p></h1>'), "деревня Харьковка, Витебская область");
assert.strictEqual(parser.parsePlaceName('<h1>Прогноз погоды<p class="visuallyHidden"> (0&nbsp;ю.ш., 0&nbsp;з.д.)</p></h1>'), "");
assert.strictEqual(parser.parsePlaceName('<h1>Прогноз погоды<p> (провинция Северный Кордофан, Судан, 16&nbsp;с.ш., 30&nbsp;в.д.)</p></h1>'), "провинция Северный Кордофан, Судан");
assert.strictEqual(parser.parsePlaceName('<h1>Прогноз погоды<p> (Лайн-Айлендс, Кирибати, 1.8721 с.ш., 157.4278 з.д.)</p></h1>'), "Лайн-Айлендс, Кирибати");
assert.strictEqual(parser.parsePlaceName('<title>Погода в Лос-Анджелесе</title>'), "");
console.log("place-name parser: OK");
