# Wall display / kiosk

Any browser can show Tornyx full-screen. Add `?kiosk` to the URL to hide the
buttons and the mouse pointer.

Useful URL options (combine with `&`):

| Option | Effect |
| --- | --- |
| `?kiosk` | hide controls and cursor |
| `?units=metric` | force metric (or `imperial`) |
| `?bg=weather` | background: `weather`, `temperature` or `minimal` |
| `?scene=storm` | preview a weather scene (`clear-day`, `clear-night`, `partly-day`, `cloudy`, `rain`, `snow`, `storm`, `fog`, `wind`) |
| `?theme=light` | light theme (plain background only) |
| `?api=https://host/api/` | read data from another Tornyx server |

## Raspberry Pi (Raspberry Pi OS with desktop)

```bash
mkdir -p ~/.config/autostart
cat > ~/.config/autostart/tornyx.desktop <<'EOT'
[Desktop Entry]
Type=Application
Name=Tornyx
Exec=chromium-browser --kiosk --noerrdialogs --disable-infobars --incognito "http://localhost:8080/?kiosk"
EOT
```

Replace `localhost` with the address of the machine running Tornyx if it runs elsewhere.
