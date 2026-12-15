# FUNAAB Smart Fertigation System — Accounts & Deployment Guide

This project is completely decoupled from the original template's credentials and MQTT topics, configured for **MongoDB Atlas**, **EMQX MQTT**, and **Vercel**.

---

## 1. Platform Stack

1. **GitHub** — Fresh repository for this project.
2. **MongoDB Atlas** — Can **reuse your existing MongoDB Atlas account/cluster**, using a **separate database name** (e.g. `smart_fertigation`) so data never mixes with the previous project.
3. **EMQX Cloud** — New EMQX Serverless deployment for MQTT (`wss://...:8084/mqtt` for web/cron, MQTTS `8883` for ESP32).
4. **Vercel** — New Vercel project connected to the fresh GitHub repo.

---

## 2. Step-by-Step Setup

### A. GitHub (Fresh Repository)
1. Create a brand-new empty repository on GitHub (do **not** initialize with README or `.gitignore`).
2. Push this clean local repository:
   ```bash
   git remote add origin https://github.com/<USERNAME>/<NEW_REPO_NAME>.git
   git push -u origin main
   ```
   > `.env` is ignored by `.gitignore` and will **not** be pushed. Only `.env.example` is tracked.

### B. MongoDB Atlas (Reusing Account Safely)
You can keep the same MongoDB Atlas account and cluster without the two projects interfering:
1. *(Recommended)* Under **Database Access**, create a new database user specifically for this project (or reuse an existing user).
2. In your `MONGODB_URI` connection string, **set a unique database name after `.mongodb.net/`** (never leave it blank, or both projects would write to `test`):
   ```
   mongodb+srv://<db_user>:<db_password>@<cluster>.mongodb.net/smart_fertigation?retryWrites=true&w=majority
   ```
3. Ensure **Network Access** includes `0.0.0.0/0` so Vercel Serverless Functions can connect.
4. MongoDB will automatically create the `smart_fertigation` database (`users`, `kits`, `sensorlogs` collections) on first signup/log without touching your previous project's database.

### C. EMQX Cloud (New MQTT Broker)
1. Create a new **EMQX Cloud Serverless** deployment.
2. Copy the deployment's **Connect Address** (e.g., `xxxxxxxx.emqxsl.com`).
3. Under **Access Control → Authentication**, add a username & password for your devices/dashboard.
4. Configure the two connection types:
   - **Web Dashboard & Vercel Cron (WebSocket Secure — Port `8084`, Path `/mqtt`):**
     - `VITE_MQTT_BROKER=wss://<your-deployment>.emqxsl.com:8084/mqtt`
     - `VITE_MQTT_USERNAME=<your-emqx-username>`
     - `VITE_MQTT_PASSWORD=<your-emqx-password>`
     - `MQTT_BROKER=wss://<your-deployment>.emqxsl.com:8084/mqtt`
     - `MQTT_USERNAME=<your-emqx-username>`
     - `MQTT_PASSWORD=<your-emqx-password>`
   - **ESP32 Firmware (`scratch/esp32_firmware.cpp`, MQTTS TLS — Port `8883`):**
     - `mqtt_server = "<your-deployment>.emqxsl.com"`
     - `mqtt_port = 8883`
     - `mqtt_user = "<your-emqx-username>"`
     - `mqtt_pass = "<your-emqx-password>"`

### D. Vercel (Deployment & Environment Variables)
1. Import the new GitHub repository into **Vercel** (Framework Preset: **Vite**).
2. In **Project Settings → Environment Variables**, add all keys from `.env.example`:
   - `MONGODB_URI`
   - `JWT_SECRET`
   - `ADMIN_SIGNUP_CODE`
   - `CRON_SECRET`
   - `VITE_MQTT_BROKER`
   - `VITE_MQTT_USERNAME`
   - `VITE_MQTT_PASSWORD`
   - `MQTT_BROKER`
   - `MQTT_USERNAME`
   - `MQTT_PASSWORD`
   > Because `VITE_*` variables are compiled into the frontend bundle at build time, trigger a **Redeploy** if you edit them later.

---

## 3. First Login & Hardware Provisioning

1. Open the deployed Vercel URL → click **Create an account**.
2. Select **Company Worker** (Admin), enter your `ADMIN_SIGNUP_CODE`, and create the admin account.
3. Sign in to the **Admin Panel → Smart Kits Management**:
   - Register Kit ID: `CLIENT-KIT-001` (entering `Client-Kit-001` automatically normalizes to `CLIENT-KIT-001`).
   - Create a **Client** account and assign `CLIENT-KIT-001` to that client.
4. Flash `scratch/esp32_firmware.cpp` onto the ESP32 with the WiFi and EMQX credentials.
