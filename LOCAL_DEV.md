# قِسمة — Local Development Runbook

## Prerequisites
- Node.js 20+
- The embedded Postgres bundle in `/tmp/qisma-pg` (persistent data dir)

## 1. Database
```bash
cd /tmp/qisma-pg && node start-pg.mjs   # prints "PG_READY on 55433"
```
The cluster lives in `/tmp/qisma-pg/data` and is persistent. If a stale
`postmaster.pid` blocks startup, check whether PID in that file is alive
(`tasklist | findstr <pid>` on Windows) before deleting the pid file.

## 2. Backend
```bash
cd backend
cp .env.example .env   # then set DATABASE_URL etc. (see below)
npm install
npm run db:setup       # fresh database (prisma db push)
npm run seed           # demo data; logins password123
npm run dev            # http://localhost:4000  (PORT must be unset/empty)
```
Important: an empty `PORT=` makes the code fall back to 4000. Do not set
`PORT=0`.

Seed logins (password `password123`): `mohammad@qisma.test` (admin/owner),
`ahmad@qisma.test`, `khaled@qisma.test`, `sara@qisma.test` (viewer),
`manager@qisma.test`, `accountant@qisma.test`.

Admin is `mohammad@qisma.test` automatically in development (no
`ADMIN_EMAILS` needed). Production requires `ADMIN_EMAILS` set explicitly.

## 3. Frontend
```bash
cd frontend
cp .env.example .env   # VITE_API_URL defaults to http://localhost:4000/api
npm install
npm run dev            # http://localhost:5173
```

## 4. Guards
With backend + seed data running:
```bash
cd backend && npm run test:guards   # 34 checks; exits non-zero on failure
```

## 5. Optional integrations
- **Email**: set `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`,
  `SMTP_FROM`. Without them, `sendEmail` logs the would-be message (and any
  link) to the console.
- **WhatsApp**: set `WHATSAPP_TOKEN` and `WHATSAPP_PHONE_NUMBER_ID` (Meta
  Cloud API). Without them, messages are logged and a `wa.me` share link is
  used instead.

## 6. Cleanup after tests
The guards suite creates one throwaway transaction and a temporary broker
account; it deletes them itself. If a manual test leaves a garbled property
(name like `???? ??? ???`), soft-delete it:
```bash
cd backend && node -e "require('dotenv/config'); const {PrismaClient}=require('@prisma/client'); const p=new PrismaClient(); p.property.update({where:{id:'<id>'},data:{deletedAt:new Date(),deleteReason:'cleanup'}}).then(()=>{console.log('ok');p.\$disconnect();})"
```

## 7. Builds
```bash
cd backend  && npm run build   # tsc
cd frontend && npm run build   # tsc && vite build
```
