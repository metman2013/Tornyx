' Tornyx for Roku: the weather from your Tornyx server on the TV. The server
' does the working-out (api/tv.json); this app only lays it out. See
' docs/install-roku.md. The screensaver is a separate package built from the
' same code (roku/screensaver/, scripts/build-roku.sh), because Roku's store
' doesn't allow an app that is also a screensaver.

sub Main(args as Dynamic)
    startTornyx(false)
end sub
