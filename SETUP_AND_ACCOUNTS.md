# FUNAAB Smart Fertigation System — Accounts & Deployment Guide

This project is completely decoupled from the original template repository's accounts, secrets, and hardware endpoints. Follow the steps below to provision fresh accounts for the client and connect the full stack.

---

## 1. Accounts to Create

1. **GitHub** (New repository for this client project)
2. **MongoDB Atlas** (Free M0 cluster for users, kits, and `SensorLog` history)
3. **HiveMQ Cloud** (Free Serverless MQTT cluster for ESP32 ↔ Dashboard communication)
4. **Vercel** (Hosting for the React frontend, Express `/api` functions, and daily cron)

---

## 2. Step-by-Step Setup

### A. GitHub (Fresh Repository)
1. Create a brand-new empty repository on the client's GitHub account (do **not** initialize with README or `.gitignore`).
2. Push this clean local repository:
   ```bash
   git remote add origin https://github.com/<USERNAME>/<NEW_REPO_NAME>.git
   git push -u origin main
   ```
   > `.env` is ignored by `.gitignore` and will **not** be pushed. Only `.env.example` is tracked.

### B. MongoDB Atlas (New Database)
1. Create a free cluster in MongoDB Atlas.
2. Under **Database Access**, create a new database user + password (save both).
3. Under **Network Access**, allow access from anywhere (`0.0.0.0/0`) so Vercel Serverless Functions can connect.
4. Copy the connection string (`Drivers -> Node.js`):
   ```
   mongodb+srv://<db_user>:<db_password>@<cluster>.mongodb.net/fertigation?retryWrites=true&w=majority
   ```
   Paste this into `MONGODB_URI` in `.env` (for local testing) and in Vercel Environment Variables.

### C. HiveMQ Cloud (New MQTT Broker)
1. Create a new **HiveMQ Cloud Serverless** cluster.
2. Copy the cluster hostname (e.g., `xxxxxxxx.s1.eu.hivemq.cloud`).
3. Under **Access Management**, create credentials (you can create separate credentials for ESP32, Dashboard, and Cron, or one shared admin credential with Publish/Subscribe permissions):
   - **Web Dashboard / Vercel Cron (WebSockets TLS, port `8884`):**
     - `VITE_MQTT_BROKER=wss://<cluster-host>:8884/mqtt`
     - `VITE_MQTT_USERNAME=<username>`
     - `VITE_MQTT_PASSWORD=<password>`
     - `MQTT_BROKER=wss://<cluster-host>:8884/mqtt`
     - `MQTT_USERNAME=<username>`
     - `MQTT_PASSWORD=<password>`
   - **ESP32 Firmware (`scratch/esp32_firmware.cpp`, TLS port `8883`):**
     - `mqtt_server = "<cluster-host>"`
     - `mqtt_port = 8883`
     - `mqtt_user = "<username>"`
     - `mqtt_pass = "<password>"`

### D. Vercel (Deployment & Environment Variables)
1. Import the new GitHub repository into the client's **Vercel** account (Framework Preset: **Vite**).
2. In **Project Settings → Environment Variables**, add all keys from `.env.example`:
   - `MONGODB_URI`
   - `JWT_SECRET` (a fresh 64-char random hex string — already generated in your local `.env`)
   - `ADMIN_SIGNUP_CODE` (your private access code for registering admin/worker accounts)
   - `CRON_SECRET` (random secret for `/api/reports/capture`)
   - `VITE_MQTT_BROKER`
   - `VITE_MQTT_USERNAME`
   - `VITE_MQTT_PASSWORD`
   - `MQTT_BROKER`
   - `MQTT_USERNAME`
   - `MQTT_PASSWORD`
   > Note: Because `VITE_*` variables are baked into the frontend bundle at build time, redeploy if you change them.

---

## 3. First Login & Hardware Provisioning

1. Open the deployed Vercel URL → click **Create an account**.
2. Select **Company Worker** (Admin), enter the `ADMIN_SIGNUP_CODE` from your `.env` / Vercel settings, and create the admin account.
3. Sign in to the **Admin Panel → Smart Kits Management**:
   - Register Kit ID: `CLIENT-KIT-001` (entering `Client-Kit-001` automatically normalizes to `CLIENT-KIT-001`).
   - Create a **Client** account and assign `CLIENT-KIT-001` to that client.
4. Flash `scratch/esp32_firmware.cpp` onto the ESP32 with the new WiFi and HiveMQ credentials.
