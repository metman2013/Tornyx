import test from 'node:test';
import assert from 'node:assert/strict';
import { stationForecast, meanDirection } from '../web/js/forecast.js';

test('no forecast without pressure or a 3-hour trend', () => {
  assert.equal(stationForecast({}), null);
  assert.equal(stationForecast({ pressure: 30 }), null);
});

test('high, steady pressure is fair weather', () => {
  const f = stationForecast({ pressure: 30.35, change3h: 0.005, windDir: 20, wind: 3, tempf: 60, dewPoint: 40, humidity: 45 });
  assert.equal(f.text, 'Mostly clear.');
  assert.equal(f.outlook, 'fine');
});

test('falling pressure on a south wind brings rain and a veering wind', () => {
  const f = stationForecast({ pressure: 29.80, change3h: -0.12, windDir: 190, wind: 16, gust: 28, tempf: 62, dewPoint: 58, humidity: 85 });
  assert.match(f.text, /^Mostly cloudy and warmer\. Precipitation likely\. Windy with possible wind shift to the SW, W, or NW\.$/);
  assert.equal(f.outlook, 'wet');
});

test('a rise from low pressure on a SW wind reads as a cold front', () => {
  const f = stationForecast({ pressure: 29.62, change3h: 0.05, windDir: 215, wind: 17, gust: 31, tempf: 55, dewPoint: 50, humidity: 85 });
  assert.match(f.text, /and cooler\./);
  assert.match(f.text, /Windy with possible wind shift to the W, NW, or N\./);
});

test('snow when it is cold; wind backs in the southern hemisphere', () => {
  assert.match(stationForecast({ pressure: 29.85, change3h: -0.07, windDir: 90, tempf: 30, dewPoint: 26, humidity: 85 }).text, /possibly snow/);
  assert.match(stationForecast({ pressure: 29.70, change3h: -0.09, windDir: 0, latitude: -33 }).text, /to the NW, W, or SW/);
});

test('meanDirection averages across north and skips calm', () => {
  const d = meanDirection([{ winddir: 350, windspeedmph: 5 }, { winddir: 10, windspeedmph: 5 }, { winddir: 180, windspeedmph: 0 }]);
  assert.ok(d < 1 || d > 359);
  assert.equal(meanDirection([]), undefined);
});
