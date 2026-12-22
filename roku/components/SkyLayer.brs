' The moving sky behind the dashboard. See SkyLayer.xml.

sub init()
    m.still = m.top.findNode("still")
    m.clouds = m.top.findNode("clouds")
    m.weather = m.top.findNode("weather")
    m.flashAnim = m.top.findNode("flashAnim")
    m.flashTimer = m.top.findNode("flashTimer")
    m.flashTimer.observeField("fire", "lightning")
    m.key = ""
    m.anims = []
end sub

function known(scene as String) as Boolean
    for each k in ["clear-day", "clear-night", "partly-day", "partly-night", "cloudy", "rain", "snow", "storm", "fog", "wind"]
        if k = scene then return true
    end for
    return false
end function

function stillFor(scene as String, day as Boolean) as String
    if scene = "clear-day" or scene = "clear-night" or scene = "partly-day" or scene = "partly-night" then return scene
    if day then return scene + "-day"
    return scene + "-night"
end function

sub rebuild()
    scene = m.top.scene
    if not known(scene) then scene = "clear-night"
    day = m.top.day
    ' Rebuild only when the picture would change noticeably (rounded, so small wiggles don't restart it).
    windy = (scene = "wind" or m.top.windMph >= 15)
    key = scene + "|" + day.toStr() + "|" + Int(m.top.cloud * 5).toStr() + "|" + Int(m.top.intensity * 4).toStr() + "|" + windy.toStr() + "|" + windSign().toStr() + "|" + Int(m.top.windMph / 8).toStr()
    if key = m.key then return
    m.key = key

    m.still.uri = "pkg:/images/sky/" + stillFor(scene, day) + ".jpg"
    for each a in m.anims
        a.control = "stop"
        m.top.removeChild(a)
    end for
    m.anims = []
    m.clouds.removeChildrenIndex(m.clouds.getChildCount(), 0)
    m.weather.removeChildrenIndex(m.weather.getChildCount(), 0)
    m.flashTimer.control = "stop"

    dense = (scene = "rain" or scene = "storm" or scene = "snow" or scene = "fog")
    addClouds(scene, day, dense)
    if scene = "rain" or scene = "storm" then
        addFall("pkg:/images/sky/rain.png", 0.55 - m.top.intensity * 0.2, 0.55 + m.top.intensity * 0.4)
        if m.top.intensity > 0.45 then addFall("pkg:/images/sky/rain.png", 0.42, 0.45, 480)
    end if
    if scene = "snow" then
        addFall("pkg:/images/sky/snow-far.png", 22, 0.8)
        addFall("pkg:/images/sky/snow-near.png", 13, 0.9 + m.top.intensity * 0.1, 300)
    end if
    if scene = "fog" then addFog()
    if windy then addWind()
    if scene = "storm" then
        m.flashTimer.duration = 4 + Rnd(6)
        m.flashTimer.control = "start"
    end if
end sub

' Which way the clouds go across the screen: wind blows from winddir.
function windSign() as Integer
    x = -Sin(m.top.winddir * 3.14159265 / 180)
    if x < 0 then return -1
    return 1
end function

sub addClouds(scene as String, day as Boolean, dense as Boolean)
    cloud = m.top.cloud
    if cloud < 0 then cloud = 0
    if cloud > 1 then cloud = 1
    n = Int(cloud * 10 + 0.5)
    if dense then n = n + 3
    if n > 12 then n = 12
    kind = "white"
    if scene = "storm" or (not day and dense) then
        kind = "dark"
    else if dense or cloud > 0.75 or not day then
        kind = "grey"
    end if
    sign = windSign()
    ' Seconds to cross the screen: windier is faster.
    wind = m.top.windMph
    if wind > 40 then wind = 40
    crossing = 260 - wind * 4.5
    for i = 0 to n - 1
        k = kind
        if dense and i mod 3 = 0 then k = "dark"
        p = m.clouds.createChild("Poster")
        p.uri = "pkg:/images/sky/cloud-" + k + "-" + (i mod 2).toStr() + ".png"
        s = 1.6 + Rnd(0) * 1.6
        p.width = Int(320 * s * 1.6)
        p.height = Int(140 * s * 1.6)
        if day then p.opacity = 0.4 + Rnd(0) * 0.3 else p.opacity = 0.3 + Rnd(0) * 0.25
        top = 0.42
        if dense then top = 0.55
        y = Int((Rnd(0) * (top + 0.08) - 0.08) * 1080)
        ' From off one side to off the other, starting part way across.
        x0 = -p.width
        x1 = 1920
        if sign < 0 then
            x0 = 1920
            x1 = -p.width
        end if
        f = Rnd(0)
        startX = x0 + (x1 - x0) * f
        a = m.top.createChild("Animation")
        a.duration = crossing * (0.8 + Rnd(0) * 0.5)
        a.repeat = true
        a.easeFunction = "linear"
        v = a.createChild("Vector2DFieldInterpolator")
        v.key = [0, 1 - f - 0.0001, 1 - f, 1]
        v.keyValue = [[startX, y], [x1, y], [x0, y], [startX, y]]
        p.id = "cloud" + i.toStr()
        v.fieldToInterp = p.id + ".translation"
        p.translation = [startX, y]
        a.control = "start"
        m.anims.push(a)
    end for
end sub

' A sheet of rain or snow, twice the screen tall, scrolling down forever.
sub addFall(uri as String, seconds as Float, opacity as Float, offset = 0 as Integer)
    g = m.weather.createChild("Group")
    g.id = "fall" + m.weather.getChildCount().toStr()
    for i = 0 to 1
        p = g.createChild("Poster")
        p.uri = uri
        p.width = 1920
        p.height = 1080
        p.opacity = opacity
        p.translation = [0, i * 1080]
    end for
    a = m.top.createChild("Animation")
    a.duration = seconds
    a.repeat = true
    a.easeFunction = "linear"
    v = a.createChild("Vector2DFieldInterpolator")
    v.key = [0, 1]
    v.keyValue = [[offset, -1080], [offset, 0]]
    v.fieldToInterp = g.id + ".translation"
    a.control = "start"
    m.anims.push(a)
end sub

sub addWind()
    g = m.weather.createChild("Group")
    g.id = "windSheet"
    for i = 0 to 1
        p = g.createChild("Poster")
        p.uri = "pkg:/images/sky/wind.png"
        p.width = 1920
        p.height = 1080
        p.translation = [i * 1920, 0]
    end for
    a = m.top.createChild("Animation")
    a.duration = 2.6
    a.repeat = true
    a.easeFunction = "linear"
    v = a.createChild("Vector2DFieldInterpolator")
    v.key = [0, 1]
    if windSign() > 0 then v.keyValue = [[-1920, 0], [0, 0]] else v.keyValue = [[0, 0], [-1920, 0]]
    v.fieldToInterp = "windSheet.translation"
    a.control = "start"
    m.anims.push(a)
end sub

sub addFog()
    for i = 0 to 4
        p = m.weather.createChild("Poster")
        p.uri = "pkg:/images/sky/fog.png"
        p.id = "fog" + i.toStr()
        p.width = 1500 + Int(Rnd(0) * 900)
        p.height = 300 + Int(Rnd(0) * 160)
        y = Int(1080 * (0.3 + i * 0.13))
        p.translation = [-p.width, y]
        a = m.top.createChild("Animation")
        a.duration = 120 + Rnd(0) * 120
        a.repeat = true
        a.easeFunction = "linear"
        f = Rnd(0)
        startX = -p.width + (1920 + p.width) * f
        v = a.createChild("Vector2DFieldInterpolator")
        v.key = [0, 1 - f - 0.0001, 1 - f, 1]
        v.keyValue = [[startX, y], [1920, y], [-p.width, y], [startX, y]]
        v.fieldToInterp = p.id + ".translation"
        p.translation = [startX, y]
        a.control = "start"
        m.anims.push(a)
    end for
end sub

sub lightning()
    m.flashAnim.control = "start"
    m.flashTimer.duration = 4 + Rnd(9)
    m.flashTimer.control = "start"
end sub
