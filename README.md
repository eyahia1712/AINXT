# <img src="docs/logo.svg" alt="U-Shield logo" width="34" height="34" valign="middle" /> U-Shield

Spot it in seconds. Clear it in minutes.

**U-Shield turns the cameras Kuala Lumpur already has into an AI safety
network on U Mobile 5G. It spots speeding, wrong-way drivers, blocked lanes and
crashes the second they happen, decides which emergency goes first, and sends
the right team with the exact spot and a photo.**

![U-Shield: an AI + 5G safety network for Kuala Lumpur junctions](docs/screenshots/hero.jpg)

---

## 🔗 Links

| Resource | Link |
|---|---|
| 💻 **GitHub Repository** | **[github.com/eyahia1712/AINXT](https://github.com/eyahia1712/AINXT)** |
| 🌐 **Live Demo** | **[u-shield-xi.vercel.app](https://u-shield-xi.vercel.app/)** |
| 🎬 **Demo Video** | **[Watch on YouTube](https://www.youtube.com/watch?v=DVVh9sIQgFI)** |

## 📋 Team Information

| Field | Details |
|---|---|
| **Team Name** | Team 19 |
| **Event** | AI NXT 2026 · U Mobile EIP × KrackedDevs × Tencent Cloud |
| **Challenge** | Challenge 02: Safer Urban Mobility & Incident Detection |
| **Team Leader** | Eya Hia |
| **Number of Members** | 4 |

---

## 💡 Overview

### Problem

In Kuala Lumpur, **crashes cause jams, and jams trap the ambulance.**

- **790,614 crashes** and **6,537 deaths** in 2025, about 18 a day (PDRM)
- Up to **RM30 billion** lost every year (MIROS)
- Only **1 in 3** critical ambulance calls arrive on time (Ministry of Health)
- **84 hours** a year lost in KL rush hour, per driver (TomTom 2025)
- No one can watch every camera, so help gets a vague radio call with **no pin
  and no photo**

### Solution

| Step | What U-Shield does |
|---|---|
| 👁️ **Sense** | An edge AI box on each junction pole turns every vehicle into an **anonymous dot**: speed, lane, direction. No faces. |
| 🧠 **Understand** | Spots **speeding, wrong-way, blocked lanes and crashes**, and ignores normal things like red-light queues |
| 🚨 **Act** | When two emergencies happen at once, the AI **scores both and decides who goes first**. A person confirms. |
| 📡 **Connect** | **U Mobile 5G** carries tiny data all the time, and the photo only when needed, on a priority slice |
| 📈 **Learn** | Every incident gets an **AI-written report** and feeds a risk map of where trouble repeats |

**Spot it in seconds. Send the right team. Keep a person in charge.**

### Try the live demo

| Scenario | What happens |
|---|---|
| **Speed** | A driver races through a 50 zone; speed measured, evidence sealed |
| **Wrong way** | A car enters against traffic; drivers warned, police intercept |
| **Lane block** | Road works in a live lane; the crew is protected |
| **Incident** | A crash and a fire at once; the AI decides who goes first |

### Tech Stack

| Layer | Technology |
|---|---|
| Camera | Existing city CCTV (IP cameras) |
| Edge AI | NVIDIA Jetson Orin Nano · YOLO detection + tracking |
| Network | U Mobile ULTRA5G · 5G router · network slicing |
| Cloud | Tencent Cloud · Hunyuan (incident reports) |
| Prototype | TypeScript · three.js · Vite · Vercel |

> **Prototype note:** vehicles, incidents, detections and 5G are simulated in
> the browser. Hardware choices and costs are estimates.

---

## 🏗️ Architecture

```mermaid
flowchart LR
  CAM["📷 Camera<br/>existing CCTV"] --> EDGE["🧠 Edge AI box<br/>vehicles → dots"]
  EDGE -->|"dots always<br/>photo on event"| NET["📡 U Mobile 5G<br/>priority slice"]
  NET --> AI
  subgraph AI["☁️ Tencent Cloud"]
    direction TB
    D["Detect<br/>speed · wrong way · lane · crash"] --> T["AI triage<br/>who goes first"]
    T --> R["Hunyuan<br/>incident report"]
  end
  AI --> OP["👤 Operator<br/>confirms"]
  OP --> RES["🚑 Responders<br/>pin + photo"]
  OP --> DRV["🚗 Drivers<br/>road signs · Waze"]
```

- **Edge:** video stays on the pole; only anonymous dots leave it
- **5G:** tiny data always, the photo only when something happens
- **Cloud:** explainable rules and triage; the AI writes reports, it never decides alone
- **People:** an operator confirms every action

---

## 📁 Project Structure

```
.
├── index.html            # Page layout
├── src/district/         # 3D city, traffic, scenarios, AI triage, interface
├── public/brand/         # Billboard images
├── docs/                 # Logo and README image
└── package.json
```

## 🚀 How to Run

```bash
git clone https://github.com/eyahia1712/AINXT.git
cd AINXT
npm install                  # Node.js 20.19+ or 22.12+
npm run dev                  # http://localhost:5173
```

Build for production with `npm run build` (output in `dist/`).

---

## 🔭 Future Plan

- [ ] Pilot on **5 KL junctions**, proposed to the city council (DBKL)
- [ ] Real cameras and edge boxes on U Mobile 5G
- [ ] U-Shield on the **U Mobile enterprise marketplace**
- [ ] Every city in Malaysia

## 👥 Team

| Name | Role | Background |
|---|---|---|
| **Eya Hia** | Team Leader & Builder | Cybersecurity · Lincoln University |
| **Steven Raj** | AI & 5G | Senior AI & Operations Automation · U&nbsp;Mobile |
| **Gloria Chua Yen Ling** | Hardware & Electronics | Electrical & Electronic Engineering · UKM |
| **Muhammad Ehdaf Al-Ghazi bin Al Muhammad Mukmin** | Web | Web Developer · IIUM |

---

*U-Shield · Team 19 · AI NXT 2026*
