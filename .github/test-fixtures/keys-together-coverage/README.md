# Keys Together authored coverage

From the repository root with Node 24:

```sh
npm ci --prefix .github/test-fixtures/keys-together-coverage --ignore-scripts
npm exec --prefix .github/test-fixtures/keys-together-coverage -- playwright install --only-shell chromium
npm run --prefix .github/test-fixtures/keys-together-coverage report
```

Opt-in localhost Chromium coverage for the complete authored game. The report
uses real movement/controls and controls the clock. A temporary instrumented
copy exposes state to stage player positions at puzzle boundaries; key
collection, switch activation and room transitions run in the game itself.
This verifies behavior, not full unaided puzzle completion or visual fidelity.
No production files or existing CI are changed.

The report also checks gate collision from the far side and above, restarting
from a completed room, keyboard defaults, and clear errors when the canvas
cannot start. Set `COVERAGE_LOCAL_SANDBOX=1` to enable the Chromium sandbox
for local runs. An optional `COVERAGE_OUTPUT` path saves the raw map.
