# Kelasku

A small self-hosted classroom manager for a single teacher: classes, students,
learning materials, tasks, grading and simple statistics. The interface is in
Bahasa Indonesia and English.

## Features

- Classes and student lists, with import from a spreadsheet
- Learning materials and tasks with links and file attachments
- Weighted grading, minimum-score (KKTP) tracking and remedial lists
- A read-only view where students check their own tasks, grades and materials

## Tech stack

- **Frontend:** React, Vite, Tailwind CSS
- **Backend:** Node.js, Express, SQLite
- **Deployment:** a single Docker container

```
client/    React app (UI text for both languages lives in src/lib/messages.js)
server/    Express API, SQL migrations and tests
shared/    validation rules used by both client and server
docs/      development plan
```

## Development

Requires Node.js 22 or newer.

```bash
npm install
cp .env.example .env   # then fill in the values
npm run dev
npm test
```

## Self-hosting

1. Copy `.env.example` to `.env`. Set a long random `JWT_SECRET` and a strong
   `ADMIN_PASSWORD` for the first teacher account.
2. Run `docker compose up -d --build`.
3. Keep the `data/` volume backed up. It holds the database and uploaded files.

Run it on a private network, or behind HTTPS if it is reachable from outside.
In that case set `COOKIE_SECURE=true` and `TRUST_PROXY=true`.

## License

All rights reserved unless a license file is added.
