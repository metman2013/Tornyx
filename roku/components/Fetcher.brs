sub init()
    m.top.functionName = "fetch"
end sub

sub fetch()
    url = m.top.url
    port = CreateObject("roMessagePort")
    x = CreateObject("roUrlTransfer")
    x.setMessagePort(port)
    x.setUrl(url)
    x.retainBodyOnError(true)
    x.enableEncodings(true)
    if LCase(Left(url, 8)) = "https://" then
        x.setCertificatesFile("common:/certs/ca-bundle.crt")
        x.initClientCertificates()
    end if
    ' api.weather.gov asks every app to name itself.
    x.addHeader("User-Agent", "Tornyx-Roku (+https://github.com/metman2013/Tornyx)")
    x.addHeader("Accept", m.top.accept)

    out = { ok: false, code: 0, json: invalid, error: "" }
    if not x.asyncGetToString() then
        out.error = "couldn't start the request"
        m.top.result = out
        return
    end if
    msg = wait(m.top.timeoutMs, port)
    if type(msg) <> "roUrlEvent" then
        x.asyncCancel()
        out.error = "no answer (timed out)"
        m.top.result = out
        return
    end if
    out.code = msg.getResponseCode()
    body = msg.getString()
    if out.code >= 200 and out.code < 300 then
        parsed = ParseJson(body)
        if parsed = invalid then
            out.error = "the answer isn't Tornyx data"
        else
            out.ok = true
            out.json = parsed
        end if
    else if out.code < 0 then
        out.error = msg.getFailureReason()
        if out.error = "" then out.error = "couldn't connect"
    else
        out.error = "HTTP " + out.code.toStr()
    end if
    m.top.result = out
end sub
