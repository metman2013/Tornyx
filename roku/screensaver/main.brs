' Tornyx Weather Screensaver: the dashboard, shown when the TV sits idle.
' scripts/build-roku.sh puts this in place of source/main.brs, and adds
' roku/screensaver/manifest to the manifest, to make the screensaver package.

' Roku runs this when the TV has been idle for the wait time.
sub RunScreenSaver()
    startTornyx(true)
end sub

' Settings → Theme → Screensavers → Tornyx Weather → Custom settings: the same
' setup as the app, to choose your Tornyx server or the demo station.
sub RunScreenSaverSettings()
    startTornyx(false)
end sub
