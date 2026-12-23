' Starts the dashboard: as the app, or as the screensaver (MainScene.screensaver).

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
