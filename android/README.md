# Chatbox for Android

A small Android app around the Chatbox website (https://laz-stack.github.io/Chatbox/):

- **The app** is a Trusted Web Activity: Chatbox runs in Chrome, with the same saved chats as
  Chrome itself.
- **Card sites** (`BrowseActivity`): Chatbox's Datacat screen opens Datacat here. Each Download
  is caught and sent straight to Chatbox's import review.
- **Open with › Chatbox / Share › Import to Chatbox** (`OpenActivity`) for PNG, JSON, ZIP and
  CHARX card files.
- **Notifications**: Chatbox's "<name> replied" notifications show as this app's own.

## Full screen (no address bar)

Chrome hides the address bar, and lets this app's window receive shared cards, once
`https://laz-stack.github.io/.well-known/assetlinks.json` names this app. That file lives in a
repository called `laz-stack.github.io` (GitHub Pages for the account), with this content:

```json
[{
  "relation": ["delegate_permission/common.handle_all_urls"],
  "target": {
    "namespace": "android_app",
    "package_name": "io.github.lazstack.chatbox",
    "sha256_cert_fingerprints": ["92:1B:C2:95:A8:B7:0E:4C:83:F3:E0:58:55:EA:8D:B9:E6:E4:B2:33:89:D2:1D:2A:6B:C2:F5:1C:A1:F5:08:2B"]
  }
}]
```

Until then, cards go to Chatbox installed from Chrome (Add to Home screen), which already
takes shared cards, so keep that installed too.

## Build

Needs JDK 17+, Gradle 8.13+ and the Android SDK (platform 36).

```bash
echo "sdk.dir=/path/to/android-sdk" > local.properties
gradle assembleRelease
```

Signing: `keystore.properties` next to this file (`storeFile`, `storePassword`, `keyAlias`,
`keyPassword`). It and the keystore stay out of git. Updates must be signed with the same
keystore, or Android refuses to install them over the old app.
