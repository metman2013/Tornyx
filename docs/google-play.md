# Publishing the Android app on Google Play

Each release attaches two Android files to the GitHub Release:

| File | For |
|---|---|
| `Tornyx-<version>-android.apk` | installing directly; updates itself from GitHub Releases |
| `Tornyx-<version>-android-play.aab` | uploading to Google Play; Play installs its updates |

They're the same app (`org.tornyx.app`). The Play build has no in-app
installer, because Play doesn't allow one. Its **Check for updates** button
opens the Play Store page instead.

The store text, icon, feature graphic and screenshots are in
[`android/play/`](../android/play/listing.md). The privacy policy is at
<https://tornyx.org/privacy.html>.

Play Console changes its menus often. If a name below doesn't match, look
for the same words on the app's **Dashboard**, which lists every step that
is still to do.

## 1. Create the app

**Home → Create app**:

- **App name:** `Tornyx Weather Dashboard`
- **Default language:** English (United States)
- **App or game:** App · **Free or paid:** Free (an app can't be changed
  from free to paid later)
- Tick the two declarations, then **Create app**.

## 2. Set up your app (Dashboard → "Set up your app")

Work through each task:

| Task | Answer |
|---|---|
| **Privacy policy** | `https://tornyx.org/privacy.html` |
| **App access** | Choose that the app needs special access, and add instructions: *"On the first screen, tap **Use demo data** (bottom of the page, next to Save) to see every feature without a weather station. Station keys are only needed for a real station."* No username or password. |
| **Ads** | No, the app has no ads |
| **Content rating** | Start the questionnaire. Category: *All other app types*. Answer **No** to violence, sexuality, language, controlled substances, gambling, user-to-user interaction, sharing location with other users, and digital purchases. Expected result: Everyone / PEGI 3. |
| **Target audience** | 13 and over (13–15, 16–17, 18+). Choosing under 13 brings in the Families rules, which aren't needed. Not designed to appeal to children. |
| **News app** | No |
| **Data safety** | See below |
| **Government app** | No |
| **Financial features** | The app doesn't provide any |
| **Health** | No health features |
| **Store settings** | Category **Weather**. Contact email (shown publicly), website `https://tornyx.org` |
| **Main store listing** | Text and graphics from [`android/play/listing.md`](../android/play/listing.md) |

### Data safety answers

- **Does your app collect or share any of the required user data types?** Yes:
  only the approximate location, and only for the **Here** view.
- **Is all of the user data collected by your app encrypted in transit?** Yes.
  Location goes to the National Weather Service over HTTPS.
- **Do you provide a way for users to request that their data is deleted?**
  No. Nothing is stored by the developer and there are no accounts. Play may
  call this "no data is stored".
- **Data types:** tick only **Location → Approximate location**:
  - **Collected:** yes. **Shared:** no. Sending it to a weather service at
    the user's request isn't "sharing" under Play's rules.
  - **Processed ephemerally:** yes.
  - **Required or optional:** optional (users can choose).
  - **Purpose:** App functionality.
- Station keys aren't one of Play's data types and never leave the phone
  except to the station's own service. Don't tick anything else. The app has
  no analytics, crash reporting, ads or accounts.

## 3. App signing (on the first upload)

When you create the first release, Play asks how to sign the app:

- **Recommended: let Google create and manage the app signing key.** The key
  the `.aab` is signed with (the repository's Android release key, from the
  `ANDROID_KEYSTORE_BASE64` secret) becomes the *upload key*. Nothing else
  to do.
- With this choice, the Play copy and the GitHub `.apk` are signed with
  different keys, so neither can update the other. Someone switching from
  one to the other uninstalls first. That's fine while you're the only user.
- To have both share one key instead, choose **Use a different key → Export
  and upload a key from Java keystore**. Play shows the PEPK command to run
  on your computer with your keystore file. Only do this if you still have
  the `.jks` file.

## 4. Closed test (needed before the public release)

Personal developer accounts created after November 2023 must run a closed
test first. The last published rule is at least **12 testers** opted in for
**14 days in a row**. Check the number Play Console shows you.

1. **Test and release → Testing → Closed testing → Create track** (or use
   the default *Closed testing - Alpha*).
2. **Testers:** add a list of email addresses (each tester's Google account),
   or a Google Group they join.
3. **Create new release:** upload `Tornyx-<version>-android-play.aab` from
   the GitHub Release. Release name: the version. Release notes: from
   `android/play/listing.md`.
4. **Countries/regions:** pick where it's available (for example, United
   States). The **Here** view only works in the US; station data works
   anywhere.
5. **Review release → Start rollout to Closed testing.** Google reviews it.
   The first review can take a few days.
6. Send testers the **opt-in link** from the track's **Testers** tab. Each
   one taps **Become a tester**, then installs Tornyx from Play. They should
   keep it installed for the whole 14 days and open it now and then.

To test a new version during the test, upload that release's `.aab` to the
same track. Each upload needs a higher version code. Every Tornyx release has
one (1.7.0 is 10700), so uploading release files in order just works.

## 5. Production

After 14 days, the Dashboard offers **Apply for production**. Google asks a
few questions about the test: how testers found it, what feedback you got,
and what changed. Once approved: **Test and release → Production → Create
new release**, upload the same `.aab` (or a newer one), and roll out.

## Later: automatic uploads (optional)

The Release workflow could upload each `.aab` to Play by itself. That needs
a Google Cloud service account with access to the app in Play Console
(**Users and permissions**), and its JSON key saved as a repository secret.
Ask for it once the app is live.
