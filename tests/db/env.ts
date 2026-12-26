// `npm run cloud:test` passes the cloud settings in; otherwise the local database is used.
if (!process.env.DOCDESK_CLOUD) process.loadEnvFile(".env.local");
