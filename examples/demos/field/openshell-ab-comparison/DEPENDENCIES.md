# Dependency Notices

The example contributes application source and fixtures. It does not vendor
`node_modules`, browser executables, the OpenClaw package, or OpenShell binaries.
Installation downloads dependencies, whose upstream licenses and notices remain
applicable. `package-lock.json` records exact npm versions and integrity hashes.

| Component | Version in lockfile | License | Source |
| --- | --- | --- | --- |
| React and React DOM | 19.3.1 | MIT | https://github.com/facebook/react |
| Lucide React | 0.468.0 | ISC | https://github.com/lucide-icons/lucide |
| xterm.js | 6.0.0 | MIT | https://github.com/xtermjs/xterm.js |
| xterm fit addon | 0.11.0 | MIT | https://github.com/xtermjs/xterm.js |
| ws | 8.23.0 | MIT | https://github.com/websockets/ws |
| Vite | 6.4.6 | MIT | https://github.com/vitejs/vite |
| Vite React plugin | 4.7.0 | MIT | https://github.com/vitejs/vite-plugin-react |
| Playwright test | 1.65.0 | Apache-2.0 | https://github.com/microsoft/playwright |

Runtime installation additionally downloads OpenShell 0.1.8 from NVIDIA's
release assets and container registry; OpenClaw 2026.9.3 and
`nemo-relay-openclaw` 0.11.1 from npm; Node.js 24.16.0 on Debian Bookworm and
Python 3.12 container base images; and Debian system packages listed in
`lab/*Dockerfile`. These components are installed separately and retain their
upstream licenses. Consult the installed packages and image distributions for
complete transitive dependency notices.

The SVG illustrations and Claw animations are application-authored assets.
`docs/openshell-diagram-provenance.json` identifies the documentation used for
the conceptual diagrams. `docs/images/task-selection.png` is a screenshot of
this example's built UI with no active agents or configured model; it contains
expected-access labels, not a fabricated live execution result.
