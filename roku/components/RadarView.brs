' The radar map: map tiles laid side by side around the station, the radar
' frames over them, played as a loop. See RadarView.xml.

sub init()
    m.water = m.top.findNode("water")
    m.clip = m.top.findNode("clip")
    m.base = m.top.findNode("base")
    m.frames = m.top.findNode("frames")
    m.labels = m.top.findNode("labels")
    m.dot = m.top.findNode("dot")
    m.playTimer = m.top.findNode("playTimer")
    m.refreshTimer = m.top.findNode("refreshTimer")
    m.playTimer.observeField("fire", "nextFrame")
    m.refreshTimer.observeField("fire", "loadFrames")
    m.times = []
    m.idx = 0
    m.hold = 0
    m.tiles = []
end sub

' (Re)draws the map for lat/lon/zoom/provider and loads the newest frames.
sub onStart()
    w = m.top.mapWidth
    h = m.top.mapHeight
    z = m.top.zoom
    ' RainViewer's free tiles go up to zoom 7; NEXRAD's are sharp further in.
    if m.top.provider = "rainviewer" and z > 7 then z = 7
    if z > 10 then z = 10
    if z < 3 then z = 3
    m.z = z
    n = 2 ^ z
    size = 256 * n
    px = (m.top.lon + 180) / 360 * size
    latr = m.top.lat * 3.14159265 / 180
    py = (1 - Log(Tan(latr) + 1 / Cos(latr)) / 3.14159265) / 2 * size
    x0 = px - w / 2
    y0 = py - h / 2

    ' Which tiles cover the map, and where each one goes.
    m.tiles = []
    for ty = Int(y0 / 256) to Int((y0 + h - 1) / 256)
        if ty >= 0 and ty < n then
            for tx = Int(x0 / 256) to Int((x0 + w - 1) / 256)
                wx = tx mod n
                if wx < 0 then wx = wx + n
                m.tiles.push({ x: wx, y: ty, at: [Int(tx * 256 - x0), Int(ty * 256 - y0)] })
            end for
        end if
    end for

    m.water.width = w
    m.water.height = h
    m.clip.clippingRect = [0, 0, w, h]
    m.dot.translation = [Int(w / 2) - 11, Int(h / 2) - 11]
    esri = "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/"
    fill(m.base, esri + "World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}", 1.0)
    fill(m.labels, esri + "World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}", 1.0)
    loadFrames()
    m.refreshTimer.control = "start"
end sub

' One layer of tiles from a {z}/{x}/{y} address.
sub fill(layer as Object, template as String, opacity as Float)
    layer.removeChildrenIndex(layer.getChildCount(), 0)
    for each t in m.tiles
        p = layer.createChild("Poster")
        p.width = 256
        p.height = 256
        p.translation = t.at
        p.opacity = opacity
        p.uri = template.replace("{z}", m.z.toStr()).replace("{x}", t.x.toStr()).replace("{y}", t.y.toStr())
    end for
end sub

sub loadFrames()
    if m.top.provider = "nexrad" then
        ' The Iowa Environmental Mesonet keeps a 5-minute US composite for the last 50 minutes.
        now = CreateObject("roDateTime").asSeconds()
        base = Int(now / 300) * 300
        list = []
        for ago = 25 to 5 step -5
            mm = ago.toStr()
            if ago < 10 then mm = "0" + mm
            list.push({ time: base - ago * 60, url: "https://mesonet.agron.iastate.edu/cache/tile.py/1.0.0/nexrad-n0q-900913-m" + mm + "m/{z}/{x}/{y}.png" })
        end for
        list.push({ time: base, url: "https://mesonet.agron.iastate.edu/cache/tile.py/1.0.0/nexrad-n0q-900913/{z}/{x}/{y}.png" })
        showFrames(list)
        return
    end if
    t = CreateObject("roSGNode", "Fetcher")
    t.url = "https://api.rainviewer.com/public/weather-maps.json"
    t.observeField("result", "onRainViewer")
    m.fetch = t
    t.control = "RUN"
end sub

sub onRainViewer()
    r = m.fetch.result
    if not r.ok or r.json = invalid or r.json.radar = invalid or r.json.radar.past = invalid then
        m.top.time = "unavailable"
        return
    end if
    past = r.json.radar.past
    list = []
    first = past.count() - 6
    if first < 0 then first = 0
    for i = first to past.count() - 1
        f = past[i]
        ' 256px tiles, colour scheme 2, smoothed, snow shown: as on the dashboard.
        list.push({ time: f.time, url: r.json.host + f.path + "/256/{z}/{x}/{y}/2/1_1.png" })
    end for
    showFrames(list)
end sub

sub showFrames(list as Object)
    m.frames.removeChildrenIndex(m.frames.getChildCount(), 0)
    m.times = []
    for each f in list
        g = m.frames.createChild("Group")
        g.visible = false
        fill(g, f.url, 0.75)
        m.times.push(f.time)
    end for
    m.idx = list.count() - 1
    m.hold = 0
    showFrame()
    m.playTimer.control = "start"
end sub

' Play through the frames, then stay on the newest for a few seconds.
sub nextFrame()
    count = m.frames.getChildCount()
    if count < 2 then return
    if m.idx = count - 1 and m.hold < 4 then
        m.hold = m.hold + 1
        return
    end if
    m.hold = 0
    m.idx = (m.idx + 1) mod count
    showFrame()
end sub

sub showFrame()
    count = m.frames.getChildCount()
    for i = 0 to count - 1
        m.frames.getChild(i).visible = (i = m.idx)
    end for
    if m.idx < m.times.count() then m.top.time = clock(m.times[m.idx])
end sub

function clock(secs as Dynamic) as String
    dt = CreateObject("roDateTime")
    dt.fromSeconds(Int(secs))
    dt.toLocalTime()
    h = dt.getHours()
    mi = dt.getMinutes()
    ampm = "AM"
    if h >= 12 then ampm = "PM"
    h12 = h mod 12
    if h12 = 0 then h12 = 12
    mm = mi.toStr()
    if mi < 10 then mm = "0" + mm
    return h12.toStr() + ":" + mm + " " + ampm
end function
