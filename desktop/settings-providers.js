// Weather sources offered in the settings screens: the desktop app's and the
// Android app's (which skips 'local'). Each: label, help, link, fields:
// [env name, label, secret?].
window.VORTEX_PROVIDERS = {
  '': { label: 'Choose…', help: '' },
  ambient: {
    label: 'Ambient Weather', link: 'https://ambientweather.net/account',
    help: 'Create an API key and an application key on your Ambient Weather account page.',
    fields: [['AMBIENT_API_KEY', 'API key', true], ['AMBIENT_APPLICATION_KEY', 'Application key', true], ['AMBIENT_MAC_ADDRESS', 'Station MAC (only if you have several)']],
  },
  ecowitt: {
    label: 'Ecowitt (and Froggit, Sainlogic, Misol…)', link: 'https://www.ecowitt.net',
    help: 'On ecowitt.net open User → Private center for the keys; the MAC is in your device list.',
    fields: [['ECOWITT_APPLICATION_KEY', 'Application key', true], ['ECOWITT_API_KEY', 'API key', true], ['ECOWITT_MAC', 'Device MAC / IMEI']],
  },
  wunderground: {
    label: 'Weather Underground (any brand that uploads to WU)', link: 'https://www.wunderground.com/member/api-keys',
    help: 'Works with AcuRite, La Crosse, Davis, WeeWX, Meteobridge and more. Get a free API key from your WU account.',
    fields: [['WU_API_KEY', 'API key', true], ['WU_STATION_ID', 'Station ID (e.g. KNYNEWYO123)']],
  },
  wll: {
    label: 'Davis WeatherLink Live on my network (Vantage Pro2, Vue)',
    help: 'Reads the WeatherLink Live box directly: no account, no subscription, updates every 15 seconds. Enter its IP address (shown in the WeatherLink app under the device, or in your router). Give it a fixed address in your router.',
    fields: [['WLL_HOST', 'WeatherLink Live IP address (e.g. 192.168.1.50)']],
  },
  vantage: {
    label: 'Davis Vantage console with a data logger (USB, serial or WeatherLink IP)',
    help: 'Reads the console directly, like Cumulus and WeeWX: through the logger’s USB or serial cable on this computer, or a WeatherLink IP logger on your network. Close Cumulus or WeatherLink first: only one program can use the logger at a time.',
    fields: [['VANTAGE_PORT', 'Port: COM3 (Windows), /dev/ttyUSB0 (Linux) or the WeatherLink IP logger’s address']],
  },
  weatherlink: {
    label: 'Davis WeatherLink.com cloud (Vantage Pro2, Vue, Console)', link: 'https://www.weatherlink.com/account',
    help: 'On weatherlink.com choose Account → Generate v2 Key. Leave the station ID blank to use your first station. Without a WeatherLink Pro plan the cloud only refreshes every 15 minutes or so.',
    fields: [['WEATHERLINK_API_KEY', 'API key', true], ['WEATHERLINK_API_SECRET', 'API secret', true], ['WEATHERLINK_STATION_ID', 'Station ID (only if you have several)']],
  },
  tempest: {
    label: 'WeatherFlow Tempest', link: 'https://tempestwx.com/settings/tokens',
    help: 'Create a personal access token in the Tempest web app. The station ID is in the station’s URL.',
    fields: [['TEMPEST_TOKEN', 'Access token', true], ['TEMPEST_STATION_ID', 'Station ID']],
  },
  openmeteo: { label: 'No station: forecast-model data for my location', help: 'Free, no account. Enter your latitude and longitude below.' },
  local: { label: 'Local uploads only (no cloud)', help: 'Your station sends readings straight to this computer. Turn on the network option below.' },
  demo: { label: 'Demo data', help: 'Generated data, for trying Vortex out.' },
};
