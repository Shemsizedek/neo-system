# NEO-NPP-004 — Client service workflow prototype
Existing Neotherapy paths discovered: api/neotherapy.mjs, api/neotherapy-storage.mjs, server/neotherapy/server.mjs, src/neotherapy/NeotherapyApp.tsx. Do not modify or activate those endpoints in this gate. Existing storage references Firestore; no new cloud service or spending authorized.

Proposed journey: private intake -> verified practitioner assignment -> versioned consent -> booking -> day 1–30 session events -> completion summary -> optional renewal. A client may withdraw consent or discontinue at any time. No school enrollment or practitioner credential is generated.

The isolated patron-policy.mjs is a pure authorization prototype. All identity, assignment, qualification and consent inputs must come from trusted server-side records, never client-submitted assertions. Production integration must add authenticated NEOpass identity, transactional persistence, conflict-free appointment scheduling, consent history, revocation checks, audit, privacy and retention controls. Store no client notes in GitHub or general AI knowledge. Payments, practitioner compensation splits, cancellation terms and renewal remain unapproved. The proposed $288 monthly price is retained. No medical diagnosis or treatment claims.

Test command: node --test server/neotherapy/patron-policy.test.mjs. Tests are supplied but not executed by this commit. No live route, booking, payment or deployment. Relay intake and independent review remain required.
