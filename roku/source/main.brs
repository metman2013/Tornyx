' Tornyx for Roku: the weather from your Tornyx server on the TV, as an app
' and as a screensaver. The server does the working-out (api/tv.json); this
' app only lays it out. See docs/install-roku.md.

sub Main(args as Dynamic)
    startTornyx(false)
end sub

' The Roku screensaver: the same dashboard, shown when the TV sits idle.
sub RunScreenSaver()
    startTornyx(true)
end sub

sub startTornyx(screensaver as Boolean)
    screen = CreateObject("roSGScreen")
    port = CreateObject("roMessagePort")
    screen.setMessagePort(port)
    scene = screen.CreateScene("MainScene")
    scene.screensaver = screensaver
    screen.show()
    scene.setFocus(true)
    scene.observeField("exitApp", port)
    while true
        msg = wait(0, port)
        t = type(msg)
        if t = "roSGScreenEvent" and msg.isScreenClosed() then return
        if t = "roSGNodeEvent" and msg.getField() = "exitApp" then return
    end while
end sub
