# Local test fixtures (development Clerk instance only)

- Owner: `test-owner+clerk_test@example.com` (Clerk dev instance; sign in via a Clerk test session, no password)
- Restaurant: "Juniper House Test"
- Waiter: "Ravi Waiter", PIN `4826` (test-only staff PIN in the dev database)

Verified end to end on localhost:4321 — seat → order → KOT → KDS start/ready → serve → bill → settle,
waiter PIN + "Request bill" only, cashier desk, offline bill + settle with later upload, cloud report.
