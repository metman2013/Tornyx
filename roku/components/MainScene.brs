' Tornyx for Roku: the dashboard, the setup screen and the timers.

sub init()
    m.ids = ["bg", "page", "station", "status", "clock", "date", "alertBar", "alertText", "temp", "tempUnit", "trend", "condition", "feels", "high", "low", "cam", "camPic", "camTitle", "radar", "radarMap", "radarTitle", "chart", "chartMax", "chartMin", "bars", "windArrow", "wind", "windSub", "rain", "rainSub", "pressure", "pressureSub", "humidity", "humiditySub", "lastTitle", "last", "lastSub", "forecast", "setup", "setupBody", "setupHint", "pollTimer", "clockTimer", "camTimer", "alertTimer", "shiftTimer", "swapTimer"]
    m.ui = {}
    for each id in m.ids
        m.ui[id] = m.top.findNode(id)
    end for
    m.data = invalid
    m.failures = 0
    m.alertKey = ""
    m.camUrl = ""
    m.radarKey = ""
    m.panels = []
    m.panelIdx = 0
    m.panelMode = readSetting("panel", "auto")
    m.ui.radarMap.observeField("time", "onRadarTime")

    m.ui.pollTimer.observeField("fire", "poll")
    m.ui.clockTimer.observeField("fire", "tick")
    m.ui.camTimer.observeField("fire", "reloadCam")
    m.ui.alertTimer.observeField("fire", "checkAlerts")
    m.ui.shiftTimer.observeField("fire", "shift")
    m.ui.swapTimer.observeField("fire", "swapPanel")
    tick()
    m.ui.clockTimer.control = "start"
    m.ui.shiftTimer.control = "start"
    m.launched = false
    m.server = readServer()
    if m.server = "" then showSetup() else startDashboard()
end sub

' The demo station on tornyx.org (Tornyx's built-in demo data, refreshed every
' 15 minutes): shown by "Try the demo station" on the setup screen, and by the
' screensaver when this Roku hasn't been connected yet.
function exampleServer() as String
    return "https://tornyx.org/demo"
end function

sub onMode()
    if m.top.screensaver and m.server = "" then
        m.server = exampleServer()
        m.ui.setup.visible = false
        startDashboard()
    end if
end sub

' Roku certification: tell the Roku when the first screen is ready to use.
sub launchComplete()
    if m.launched or m.top.screensaver then return
    m.launched = true
    m.top.signalBeacon("AppLaunchComplete")
end sub

' ------------------------------------------------------------------ settings

function readServer() as String
    return readSetting("server", "")
end function

sub saveServer(url as String)
    saveSetting("server", url)
end sub

function readSetting(key as String, fallback as String) as String
    sec = CreateObject("roRegistrySection", "tornyx")
    if sec.exists(key) then return sec.read(key)
    return fallback
end function

sub saveSetting(key as String, value as String)
    sec = CreateObject("roRegistrySection", "tornyx")
    sec.write(key, value)
    sec.flush()
end sub

' "192.168.1.20:8082" -> "http://192.168.1.20:8082"; "tornyx.example.com/api/" -> "https://tornyx.example.com"
function normalizeServer(text as String) as String
    s = text.trim()
    if s = "" then return ""
    if Instr(1, s, "://") = 0 then
        host = s
        slash = Instr(1, host, "/")
        if slash > 0 then host = Left(host, slash - 1)
        local = CreateObject("roRegex", "^(\d+\.\d+\.\d+\.\d+|localhost|[^.:]+)(:\d+)?$|:\d+$|\.local(:\d+)?$", "i")
        if local.isMatch(host) then s = "http://" + s else s = "https://" + s
    end if
    while Right(s, 1) = "/"
        s = Left(s, Len(s) - 1)
    end while
    if LCase(Right(s, 4)) = "/api" then s = Left(s, Len(s) - 4)
    return s
end function

' ------------------------------------------------------------------ setup

sub showSetup(message = "" as String)
    m.ui.page.visible = false
    m.ui.bg.scene = "clear-night"
    m.ui.bg.start = true
    m.ui.setup.visible = true
    if m.top.screensaver then
        m.ui.setupBody.text = "Open the Tornyx Weather app on this Roku to connect it to your Tornyx server. The screensaver then shows your weather."
        m.ui.setupHint.text = ""
        return
    end if
    body = "Tornyx shows the weather from your own weather station, through your Tornyx server: the desktop app, Docker or a Linux server at home (such as http://192.168.1.20:8082), or your Tornyx site on the internet. No server yet? You can try the demo station."
    if message <> "" then body = message + Chr(10) + Chr(10) + body
    m.ui.setupBody.text = body
    m.ui.setupHint.text = "Press OK to begin"
    launchComplete()
end sub

sub showStart()
    d = CreateObject("roSGNode", "StandardMessageDialog")
    d.title = "Tornyx Weather"
    d.message = ["Connect your own Tornyx server, or try the demo station first. You can change this later with the * button."]
    d.buttons = ["Enter my Tornyx server's address", "Try the demo station", "Cancel"]
    d.observeField("buttonSelected", "onStartButton")
    m.top.dialog = d
end sub

sub onStartButton()
    choice = m.top.dialog.buttonSelected
    m.top.dialog.close = true
    m.top.setFocus(true)
    if choice = 0 then
        askServer()
    else if choice = 1 then
        testServer(exampleServer())
    end if
end sub

' The * menu: the server address and what the right-hand panel shows.
function panelChoices() as Object
    return [
        { id: "auto", label: "Automatic" },
        { id: "webcam", label: "Webcam" },
        { id: "radar", label: "Radar" },
        { id: "chart", label: "24-hour chart" },
        { id: "all", label: "Take turns: all of them" }
    ]
end function

function panelName(id as String) as String
    for each c in panelChoices()
        if c.id = id then return c.label
    end for
    return id
end function

sub showMenu()
    d = CreateObject("roSGNode", "StandardMessageDialog")
    d.title = "Tornyx settings"
    d.message = ["Server: " + m.server, "Right-hand panel: " + panelName(m.panelMode)]
    d.buttons = ["Change the server address", "Change the right-hand panel", "Show the demo station", "Done"]
    d.observeField("buttonSelected", "onMenuButton")
    m.top.dialog = d
end sub

sub onMenuButton()
    choice = m.top.dialog.buttonSelected
    if choice = 0 then
        askServer()
    else if choice = 1 then
        askPanel()
    else if choice = 2 then
        m.top.dialog.close = true
        m.top.setFocus(true)
        testServer(exampleServer())
    else
        m.top.dialog.close = true
        m.top.setFocus(true)
    end if
end sub

sub askPanel()
    d = CreateObject("roSGNode", "StandardMessageDialog")
    d.title = "Right-hand panel"
    d.message = ["What to show next to the temperature.", "Automatic: the webcam if your Tornyx server has one set up, otherwise the radar, taking turns with the 24-hour chart every 15 seconds."]
    buttons = []
    for each c in panelChoices()
        label = c.label
        if c.id = m.panelMode then label = label + "  (now)"
        buttons.push(label)
    end for
    d.buttons = buttons
    d.observeField("buttonSelected", "onPanelButton")
    m.top.dialog = d
end sub

sub onPanelButton()
    choice = m.top.dialog.buttonSelected
    choices = panelChoices()
    if choice >= 0 and choice < choices.count() then
        m.panelMode = choices[choice].id
        saveSetting("panel", m.panelMode)
        m.panels = []
        updatePanels()
    end if
    m.top.dialog.close = true
    m.top.setFocus(true)
end sub

sub askServer()
    d = CreateObject("roSGNode", "StandardKeyboardDialog")
    d.title = "Tornyx server address"
    d.message = ["For example http://192.168.1.20:8082 or https://weather.example.com"]
    d.buttons = ["Connect", "Cancel"]
    if m.server <> "" then d.text = m.server else d.text = "http://"
    if d.textEditBox <> invalid then d.textEditBox.cursorPosition = Len(d.text)
    d.observeField("buttonSelected", "onDialogButton")
    m.top.dialog = d
end sub

sub onDialogButton()
    d = m.top.dialog
    if d = invalid then return
    text = d.text
    choice = d.buttonSelected
    d.close = true
    m.top.setFocus(true)
    if choice <> 0 then
        if m.server = "" then showSetup()
        return
    end if
    url = normalizeServer(text)
    if url = "" or url = "http:" or url = "https:" then
        showSetup("Please type an address.")
        return
    end if
    testServer(url)
end sub

sub testServer(url as String)
    if not m.ui.setup.visible then showSetup()
    m.ui.setupBody.text = "Connecting to " + url + " …"
    m.ui.setupHint.text = ""
    t = CreateObject("roSGNode", "Fetcher")
    t.url = url + "/api/tv.json"
    t.observeField("result", "onTestResult")
    m.testUrl = url
    m.test = t
    t.control = "RUN"
end sub

sub onTestResult()
    r = m.test.result
    url = m.testUrl
    if r.ok and r.json <> invalid and r.json.station <> invalid then
        m.server = url
        saveServer(url)
        startDashboard()
        show(r.json)
        return
    end if
    why = r.error
    if r.code = 404 then why = "it answered, but has no TV data. Update Tornyx on the server to 1.7.1 or later"
    showSetup("Couldn't connect to " + url + ": " + why + ".")
end sub

' ------------------------------------------------------------------ dashboard

sub startDashboard()
    m.ui.setup.visible = false
    m.ui.page.visible = true
    m.ui.station.text = "Tornyx"
    m.ui.status.text = "Connecting to " + m.server + " …"
    poll()
    m.ui.pollTimer.control = "start"
    m.ui.alertTimer.control = "start"
end sub

sub poll()
    if m.server = "" then return
    t = CreateObject("roSGNode", "Fetcher")
    t.url = m.server + "/api/tv.json"
    t.observeField("result", "onPoll")
    m.pollTask = t
    t.control = "RUN"
end sub

sub onPoll()
    r = m.pollTask.result
    if r.ok and r.json <> invalid then
        m.failures = 0
        show(r.json)
    else
        m.failures = m.failures + 1
        launchComplete()
        if m.data = invalid then
            m.ui.status.text = "Can't reach " + m.server + " (" + r.error + "). Retrying… Press * to change the address."
        else
            m.ui.status.text = "Can't reach your Tornyx server right now; showing the last reading. Retrying…"
        end if
        m.ui.status.color = "0xFBBF24FF"
    end if
end sub

function txt(v as Dynamic) as String
    if v = invalid then return ""
    t = type(v)
    if t = "String" or t = "roString" then return v
    return v.toStr()
end function

sub show(d as Object)
    first = (m.data = invalid)
    m.data = d
    launchComplete()
    m.ui.station.text = txt(d.station)
    if not d.ok then
        m.ui.status.text = "Waiting for the first reading from your station…"
        m.ui.status.color = "0xD3DCEAFF"
        return
    end if

    age = d.ageMinutes
    if age = invalid then
        m.ui.status.text = ""
    else if age >= 15 then
        m.ui.status.text = "Last reading " + ago(age) + ": is the station online?"
        m.ui.status.color = "0xFBBF24FF"
    else
        m.ui.status.text = "Updated " + ago(age)
        m.ui.status.color = "0xD3DCEAFF"
    end if

    sky = m.ui.bg
    sky.scene = txt(d.scene)
    sky.day = (d.day = true)
    if d.sky <> invalid then
        if d.sky.cloud <> invalid then sky.cloud = d.sky.cloud
        if d.sky.intensity <> invalid then sky.intensity = d.sky.intensity
        if d.sky.windMph <> invalid then sky.windMph = d.sky.windMph
        if d.sky.winddir <> invalid then sky.winddir = d.sky.winddir
    end if
    sky.start = true
    m.ui.temp.text = txt(d.temp)
    m.ui.tempUnit.text = txt(d.unit.temp)
    m.ui.trend.text = trendText(txt(d.trend1h))
    m.ui.condition.text = txt(d.condition)
    m.ui.feels.text = "Feels like " + txt(d.feels)
    m.ui.high.text = "High " + txt(d.high) + atTime(txt(d.highAt))
    m.ui.low.text = "Low " + txt(d.low) + atTime(txt(d.lowAt))
    ' The unit and trend sit just right of the big number.
    w = m.ui.temp.boundingRect().width
    x = 76 + w + 4
    m.ui.tempUnit.translation = [x, 262]
    m.ui.trend.translation = [x, 352]

    sp = txt(d.unit.speed)
    if d.windDir = "Calm" then
        m.ui.wind.text = "Calm"
        m.ui.windArrow.visible = false
    else
        m.ui.wind.text = txt(d.wind) + " " + sp
        m.ui.windArrow.visible = (d.windDeg <> invalid)
        ' The arrow points where the wind blows to; Roku turns counter-clockwise.
        if d.windDeg <> invalid then m.ui.windArrow.rotation = -((d.windDeg + 180) mod 360) * 3.14159265 / 180
    end if
    m.ui.windSub.text = txt(d.windDir) + "  ·  gusts " + txt(d.gust)

    rn = txt(d.unit.rain)
    m.ui.rain.text = txt(d.rainToday) + " " + rn
    m.ui.rainSub.text = "This month " + txt(d.rainMonth) + " " + rn
    m.ui.pressure.text = txt(d.pressure) + " " + txt(d.unit.pressure)
    m.ui.pressureSub.text = txt(d.pressureTrend)
    m.ui.humidity.text = txt(d.humidity)
    m.ui.humiditySub.text = "Dew point " + txt(d.dew)
    if d.day = true or d.indoor = invalid then
        m.ui.lastTitle.text = "UV · SUN"
        ' "5 Moderate": the number in the big line, the level beside the solar
        ' reading, so "Very high" and "Moderate" fit the tile.
        uv = txt(d.uv)
        level = ""
        cut = Instr(1, uv, " ")
        if cut > 0 then
            level = Mid(uv, cut + 1)
            uv = Left(uv, cut - 1)
        end if
        m.ui.last.text = "UV " + uv
        if level <> "" then m.ui.lastSub.text = level + " · " + txt(d.solar) else m.ui.lastSub.text = "Solar " + txt(d.solar)
    else
        m.ui.lastTitle.text = "INDOOR"
        m.ui.last.text = txt(d.indoor)
        m.ui.lastSub.text = "Inside temperature"
    end if

    if txt(d.forecast) <> "" then m.ui.forecast.text = "Forecast:  " + txt(d.forecast) else m.ui.forecast.text = ""

    setupCam(d.webcam)
    setupRadar(d.radar, d.latitude, d.longitude)
    drawChart(d.chart)
    updatePanels()
    if first then checkAlerts()
end sub

function ago(min as Dynamic) as String
    if min < 1 then return "just now"
    if min = 1 then return "1 minute ago"
    if min < 120 then return min.toStr() + " minutes ago"
    return Int(min / 60).toStr() + " hours ago"
end function

function atTime(t as String) as String
    if t = "" then return ""
    return "  at " + t
end function

function trendText(t as String) as String
    if t = "" then return ""
    return t + " in the last hour"
end function


' ------------------------------------------------------------------ webcam

sub setupCam(cam as Dynamic)
    if cam = invalid then
        m.ui.camTimer.control = "stop"
        m.camUrl = ""
        return
    end if
    url = txt(cam.url)
    if Instr(1, url, "://") = 0 then url = m.server + "/" + url
    m.ui.camTitle.text = txt(cam.title)
    if url <> m.camUrl then
        m.camUrl = url
        refresh = cam.refresh
        if refresh = invalid or refresh < 10 then refresh = 60
        m.ui.camTimer.duration = refresh
        m.ui.camTimer.control = "start"
        reloadCam()
    end if
end sub

' ------------------------------------------------------------------ radar

sub setupRadar(radar as Dynamic, lat as Dynamic, lon as Dynamic)
    if radar = invalid or lat = invalid or lon = invalid then
        m.radarKey = ""
        return
    end if
    key = txt(radar.provider) + "|" + txt(radar.zoom) + "|" + txt(lat) + "|" + txt(lon)
    if key = m.radarKey then return
    m.radarKey = key
    map = m.ui.radarMap
    map.provider = txt(radar.provider)
    if radar.zoom <> invalid then map.zoom = radar.zoom
    map.lat = lat
    map.lon = lon
    map.start = true
end sub

sub onRadarTime()
    t = m.ui.radarMap.time
    if t = "" then
        m.ui.radarTitle.text = "Radar"
    else if t = "unavailable" then
        m.ui.radarTitle.text = "Radar unavailable right now"
    else
        m.ui.radarTitle.text = "Radar  ·  " + t
    end if
end sub

' ------------------------------------------------------------------ right-hand panel

' Which panels take turns, from the * menu's choice and what the server has.
function panelList() as Object
    hasCam = (m.camUrl <> "")
    hasRadar = (m.radarKey <> "")
    mode = m.panelMode
    if mode = "webcam" and hasCam then return ["cam"]
    if mode = "radar" and hasRadar then return ["radar"]
    if mode = "chart" or mode = "webcam" or mode = "radar" then return ["chart"]
    if mode = "all" then
        list = []
        if hasCam then list.push("cam")
        if hasRadar then list.push("radar")
        list.push("chart")
        return list
    end if
    ' Automatic: the webcam if the server has one, otherwise the radar; either takes turns with the chart.
    if hasCam then return ["cam", "chart"]
    if hasRadar then return ["radar", "chart"]
    return ["chart"]
end function

sub updatePanels()
    list = panelList()
    if list.join(",") = m.panels.join(",") then return
    m.panels = list
    m.panelIdx = 0
    showPanel()
    if list.count() > 1 then m.ui.swapTimer.control = "start" else m.ui.swapTimer.control = "stop"
end sub

sub showPanel()
    current = m.panels[m.panelIdx]
    m.ui.cam.visible = (current = "cam")
    m.ui.radar.visible = (current = "radar")
    m.ui.chart.visible = (current = "chart")
end sub

sub swapPanel()
    if m.panels.count() < 2 then return
    m.panelIdx = (m.panelIdx + 1) mod m.panels.count()
    showPanel()
end sub

sub reloadCam()
    if m.camUrl = "" then return
    sep = "?"
    if Instr(1, m.camUrl, "?") > 0 then sep = "&"
    ' A new address each time, or the Roku shows its cached copy.
    m.ui.camPic.uri = m.camUrl + sep + "t=" + CreateObject("roDateTime").asSeconds().toStr()
end sub

' ------------------------------------------------------------------ chart

sub drawChart(points as Dynamic)
    bars = m.ui.bars
    bars.removeChildrenIndex(bars.getChildCount(), 0)
    if points = invalid or points.count() = 0 then return
    lo = invalid
    hi = invalid
    for each p in points
        if p <> invalid then
            if lo = invalid or p < lo then lo = p
            if hi = invalid or p > hi then hi = p
        end if
    end for
    if lo = invalid then return
    deg = "°"
    top = 360
    bottom = 700
    m.ui.chartMax.text = "High " + Int(hi + 0.5).toStr() + deg
    m.ui.chartMin.text = "Low " + Int(lo + 0.5).toStr() + deg
    span = hi - lo
    if span < 2 then span = 2
    n = points.count()
    x0 = 1150
    width = 660
    pitch = width / n
    bw = pitch - 1
    if bw < 2 then bw = 2
    for i = 0 to n - 1
        p = points[i]
        if p <> invalid then
            h = 8 + (p - lo) / span * (bottom - top - 8)
            r = bars.createChild("Rectangle")
            r.width = bw
            r.height = h
            r.translation = [x0 + i * pitch, bottom - h]
            if i = n - 1 then r.color = "0xF8FAFCFF" else r.color = "0x22D3EE99"
        end if
    end for
end sub

' ------------------------------------------------------------------ alerts

sub checkAlerts()
    d = m.data
    if d = invalid or d.nwsAlerts <> true or d.latitude = invalid or d.longitude = invalid then return
    t = CreateObject("roSGNode", "Fetcher")
    t.url = "https://api.weather.gov/alerts/active?point=" + fixed(d.latitude) + "," + fixed(d.longitude)
    t.accept = "application/geo+json"
    t.observeField("result", "onAlerts")
    m.alertTask = t
    t.control = "RUN"
end sub

function fixed(v as Dynamic) as String
    return Str(Int(v * 10000 + 0.5 * Sgn(v)) / 10000).trim()
end function

sub onAlerts()
    r = m.alertTask.result
    if not r.ok or r.json = invalid or r.json.features = invalid then return ' outside the US, or NWS is busy: leave as it was
    names = []
    worst = 0
    for each f in r.json.features
        p = f.properties
        if p <> invalid and p.event <> invalid then
            ev = txt(p.event)
            seen = false
            for each n in names
                if n = ev then seen = true
            end for
            if not seen then names.push(ev)
            if Instr(1, ev, "Warning") > 0 then
                worst = 3
            else if Instr(1, ev, "Watch") > 0 and worst < 2 then
                worst = 2
            else if worst < 1 then
                worst = 1
            end if
        end if
    end for
    bar = m.ui.alertBar
    if names.count() = 0 then
        bar.visible = false
        return
    end if
    text = ""
    for i = 0 to names.count() - 1
        if i > 0 then text = text + "   ·   "
        text = text + names[i]
    end for
    m.ui.alertText.text = text
    if worst = 3 then
        bar.color = "0xB91C1CEE"
    else if worst = 2 then
        bar.color = "0xC2410CEE"
    else
        bar.color = "0xA16207EE"
    end if
    bar.visible = true
end sub

' ------------------------------------------------------------------ clock and burn-in

sub tick()
    dt = CreateObject("roDateTime")
    dt.toLocalTime()
    h = dt.getHours()
    mi = dt.getMinutes()
    ampm = "AM"
    if h >= 12 then ampm = "PM"
    h12 = h mod 12
    if h12 = 0 then h12 = 12
    mm = mi.toStr()
    if mi < 10 then mm = "0" + mm
    m.ui.clock.text = h12.toStr() + ":" + mm + " " + ampm
    months = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"]
    m.ui.date.text = dt.getWeekday() + ", " + months[dt.getMonth() - 1] + " " + dt.getDayOfMonth().toStr()
end sub

sub shift()
    r = CreateObject("roDateTime").asSeconds()
    dx = (r mod 25) - 12
    dy = ((r \ 25) mod 17) - 8
    m.ui.page.translation = [dx, dy]
end sub

' ------------------------------------------------------------------ remote

function onKeyEvent(key as String, press as Boolean) as Boolean
    if not press or m.top.screensaver then return false
    if key = "options" then
        if m.ui.setup.visible then askServer() else showMenu()
        return true
    end if
    if key = "OK" and m.ui.setup.visible then
        showStart()
        return true
    end if
    return false
end function
