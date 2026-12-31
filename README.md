# 🎓 SAMAGRA — The Complete School Platform

> *Holistic, Complete, Comprehensive, and All-Encompassing School ERP System*

SAMAGRA is a multi-tenant, 360° school management platform connecting School Owners, Administrators, Teachers, Students, and Parents into a single, unified digital ecosystem.

---

## 🏛️ Project Architecture

```
samagra/
├── backend/             # Express, TypeScript, PostgreSQL, Zod, JWT, Cloudinary (35 modules, 63 migrations)
├── web-admin/           # Next.js 16 (--webpack), React 19, Tailwind CSS (School Admin, Super Admin, Management)
├── mobile/              # Flutter (Dart), BLoC architecture, Dio, GoRouter (13 features)
├── web-mobile/          # Generated Flutter Web static output (always edit source in mobile/)
├── docs/
│   ├── brain/           # Single source of truth knowledge base (01–06)
│   ├── BRAND_GUIDELINES.md
│   └── SAMAGRA_CHATGPT_CONTEXT.md
├── render.yaml          # Render deployment blueprint (oregon)
└── render.samagra.yaml  # Render deployment blueprint (singapore)
```

---

## 📚 Documentation (`docs/brain/`)

Start here for verified architecture, endpoints, schema, UI routes, and debugging playbooks:
- [01 — Platform Overview & Roles](docs/brain/01_platform_overview_and_roles.md)
- [02 — Backend API & Modules](docs/brain/02_backend_api_and_modules.md)
- [03 — Database Schema & Migrations](docs/brain/03_database_schema_and_migrations.md)
- [04 — Web Admin & Super Admin](docs/brain/04_web_admin_and_super_admin.md)
- [05 — Mobile App (Flutter)](docs/brain/05_mobile_app_flutter.md)
- [06 — Infra, CI/CD & Debugging Playbook](docs/brain/06_infra_cicd_and_debugging_playbook.md)

## 🚀 Quick Start

### 1. Backend API
```bash
cd backend
npm install
npm run migrate
npm run seed
npm run dev
```

### 2. Web Admin Dashboard
```bash
cd web-admin
npm install
npm run dev
```

### 3. Mobile App
```bash
cd mobile
flutter pub get
flutter run
```

---

## 💎 Key Features
- **Super Admin Portal:** Multi-tenant school onboarding and subscription lifecycle.
- **School Admin Dashboard:** Student & teacher management, 12-month fee matrix, class allocation, digital receipts.
- **Teacher Workspace:** Quick attendance, homework publishing, grades, and timetables.
- **Student & Parent App:** Real-time attendance, fee receipts, notices, and exam card.