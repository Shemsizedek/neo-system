# NEO node lab

NEO-NODES-EXPANSION-001 • 2026-12-12 • Staging only
Gate 005 remains open. No live dispatch or production authorization.
DevPod (https://devpod.sh/) provisions a development workspace on separately supplied compute. Verify provider, idle policy and independent uptime.
StackBlitz (https://stackblitz.com/) runs browser smoke tests with synthetic data only.
Bolt (https://bolt.new/) previews the same isolated web project. Keep unpublished.
Count zero additional persistent hosts pending independent verification. Require unique identity, private TLS, signed synthetic receipt, restart and replay with identical receipt before promotion. Never copy issuer keys into previews. Remove disposable workspaces to roll back.

Use only this folder as the project root. Node 22, no dependencies.
* DevPod with a configured Docker provider: from the repository root run `devpod up ./neo-node-lab --provider docker`. Run `npm start` inside the workspace.
* StackBlitz: import this folder into an empty Node project. If autostart is disabled run `npm test && npm start`.
* Bolt: import this isolated folder as a project or copy the package and both .mjs files into a blank project. Run `npm test && npm run dev`. Do not publish.

Check /health on port 3000 twice. The boot ID should remain stable and change after restart. This only proves process availability. No secrets, remote callbacks or real jobs. Stop with Ctrl+C. 
