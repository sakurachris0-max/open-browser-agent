# Harmless local Accessibility fixture

This fixture contains only a local button, a text input and a unique text sentinel.
It has no external scripts, network requests, analytics, credentials or form submission.

## Start the fixture on the Android device

Run these commands in Termux on the same phone that runs ChatGPT Android Bridge:

```sh
cd ~/open-browser-agent
git fetch origin
git checkout feat/issue-13-native-target-descriptor
git pull --ff-only origin feat/issue-13-native-target-descriptor
cd android-bridge/test-fixtures
python -m http.server 8766 --bind 127.0.0.1
```

Keep this Termux session running. In Chrome on the same phone, open:

`http://127.0.0.1:8766/native-accessibility-test.html`

Do not enter real personal data. The only suggested test string is `AOA_TEST_ONLY`.

## Verify foreground browser and origin

With Chrome displaying the fixture, run this in a second Termux session:

```sh
read -rsp 'Bridge token: ' BRIDGE_TOKEN; echo
curl -sS http://127.0.0.1:8765/browser \
  -H "Authorization: Bearer $BRIDGE_TOKEN"
unset BRIDGE_TOKEN
```

Expected high-level result:
- `activePackage` is `com.android.chrome`
- `browserDetected` is `true`
- `origin` is `http://127.0.0.1:8766`

The token is entered locally and must not be pasted into chat or logs.

## What this test does and does not prove

This confirms that the Android Accessibility service sees Chrome in the foreground and can read the local test origin. It does **not** prove that Chrome exposes the HTML button/input in its Accessibility node tree, nor that `ACTION_CLICK` or `ACTION_SET_TEXT` works.

The current Bridge has no page-node diagnostic endpoint and no native action executor. Do not send approval requests as a substitute for this test: approval alone never executes an action. The next engineering step is a tightly scoped, debug-only node inspection for this fixture, followed by harmless click/fill tests only if the required nodes are present and uniquely matched.
