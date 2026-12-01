# CourseFlow / LearnHub — Online Video Course Platform

Two **completely independent** React applications connected **only via APIs** (Firebase Auth + Cloud Firestore + Private Node.js Video Server):

- **`admin-app/`** — Admin Panel (`http://localhost:5173`) + Private Node.js Video Server (`http://127.0.0.1:4000`) + `firestore.rules`
  - Manage **Long-Form** and **Short-Form** main courses and sub-recorded videos.
  - One-time student approval (`pending` -> `approved` / `revoked`) and **Reset Device Lock** (no payment controls).
- **`student-app/`** — Independent Student Learning Portal (`http://localhost:5174`)
  - Dedicated Student login & registration, live approval gate, published course catalog, and protected video classroom.
  - Enforces **strict one-device lock**, **VPN/proxy blocking**, moving student watermark, and signed stream tickets.

## Running Locally

### 1. Admin App & Private Video Server
```bash
cd admin-app
npm install
npm run video-server   # Terminal 1 -> http://127.0.0.1:4000
npm run dev            # Terminal 2 -> http://localhost:5173
```

### 2. Student App (Separate URL & Process)
```bash
cd student-app
npm install
npm run dev            # Terminal 3 -> http://localhost:5174
```

### 3. Firebase Rules
Publish `admin-app/firestore.rules` in **Firebase Console → Firestore Database → Rules**.
