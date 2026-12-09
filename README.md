# <img src="docs/logo.svg" alt="U-Shield logo" width="34" height="34" valign="middle" /> U-Shield

Spot it in seconds. Clear it in minutes.

**U-Shield turns the cameras Kuala Lumpur already has into an AI safety
network on U Mobile 5G. It sees speeding, wrong-way drivers, blocked lanes and
crashes the second they happen, decides which emergency goes first, and sends
the right team with the exact spot and a photo.**

![U-Shield: an AI + 5G safety network for Kuala Lumpur junctions](docs/screenshots/hero.jpg)

![Two emergencies at once: the AI scores both and decides who goes first](docs/screenshots/triage.jpg)

*Two emergencies at once. A road collision and a substation fire near the
hospital. U-Shield scores both, explains its choice, and sends the right team to
each at the same time, most critical first.*

---

## 🔗 Links

| Resource | Link |
|---|---|
| 💻 **GitHub Repository** | **[github.com/eyahia1712/AINXT](https://github.com/eyahia1712/AINXT)** |
| 🌐 **Live Demo** | **[u-shield-xi.vercel.app](https://u-shield-xi.vercel.app/)** |
| 🎬 **Demo Video** | |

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

Kuala Lumpur has two problems that feed each other: **crashes cause traffic
jams, and jams block the ambulance.**

- **Lives lost every day.** Police recorded **790,614 crashes** in 2025 and
  **6,537 deaths**, about 18 a day. Two thirds of those who died were
  motorcyclists (PDRM, reported by The Star, July 2026).
- **Hours lost every year.** KL drivers lost **84 hours** each in rush hour in
  2025 (TomTom Traffic Index 2025).
- **Billions lost.** Road crashes cost Malaysia up to **RM30 billion a year**
  (MIROS, reported by NST and The Star, August 2026).
- **Help arrives late.** Only **1 in 3** critical ambulance calls arrived on time
  (34.1%, Ministry of Health, reported by The Star, October 2026).
- **Danger is found too late.** There are thousands of cameras, but people can't
  watch all of them. Speed cameras send a fine weeks later. The ground team gets
  a vague radio call with no pin and no photo.

**The city already has eyes. It doesn't have a brain, or a fast way to act.**

### Solution

#### 👁️ 1. Sense: every vehicle becomes a dot

- A small **edge AI box** and a **5G router** go on each junction pole, next to
  the camera that is already there
- The AI tracks every vehicle as an **anonymous dot**: position, speed, lane,
  direction and stop time
- **No faces, no tracking of people.** A photo or clip is sent only when
  something happens

**Privacy first, and about 99% less video sent over the network.**

---

#### 🧠 2. Understand: is it real, and how bad is it?

- Detectors for **speeding**, **wrong-way driving**, **blocked lanes** and
  **collisions**
- A **false-alarm guard** ignores what is normal: waiting at a red light, a
  drop-off, rush-hour queues
- Every event gets a **risk score** and a reason in plain words: *"Driver not
  moving, impact about 38 km/h, 2 of 3 lanes blocked"*

**Every alert explains itself. No black box.**

---

#### 🚨 3. Act: two emergencies, one decision

- When incidents happen at once, the AI **scores each one** (harm, how fast it
  can spread, which specialists it needs) and decides **who goes first**
- It sends the **nearest unit** to each, so no one waits for a shared team
- Drivers are warned before they reach the danger: **road signs (VMS)**, cell
  broadcast and **Waze**
- **A person confirms every action** before it goes out

**The right team, the exact spot and a photo, in seconds.**

---

#### 📡 4. Connect: U Mobile ULTRA5G

- Outdoor 5G cameras: **no digging for cables** at every junction
- Only tiny dot data travels all the time; the **photo and clip arrive in
  seconds** when something happens
- A **priority network slice** keeps emergency traffic ahead of everything else
- Evidence goes straight to the responder's phone

**Fast to deploy, and fast when it matters.**

---

#### 📈 5. Learn: get ahead of the next one

- Every incident leaves a timeline and an **AI-written report** in BM and English
- A **risk map** shows when and where trouble repeats (*wrong-way at Jalan
  Ampang, Friday nights*), so patrols are there before it happens

**From reacting to preventing.**

### What you can try in the live demo

Pick a scenario on the left, then press play on the right.

| Scenario | What happens |
|---|---|
| **Normal** | Four junctions, every car tracked, live signal timing and pedestrian crossings |
| **Speed** | A driver races through a 50 zone; the speed is measured, the evidence sealed, and an officer signs off |
| **Wrong way** | A car enters Jalan Ampang against traffic; drivers are warned and police intercept |
| **Lane block** | A road-works crew in a live lane; the crew is protected and drivers are told to merge early |
| **Incident** | A collision and a substation fire at once; the AI scores both and decides who goes first |

Bottom bar: camera **Coverage**, **Labels**, **Night** mode, simulation
**Speed** (1× / 2× / 4×) and **Recenter**. Drag to rotate, right-drag to pan,
scroll to zoom.

### Tech Stack

| Layer | Technology | Why |
|---|---|---|
| Camera | KL's existing CCTV (ONVIF IP cameras) | Reuse what the city already has |
| Edge AI | NVIDIA Jetson Orin Nano · YOLO detection + tracking | Turns video into anonymous dots on the pole |
| Network | U Mobile ULTRA5G standalone · Teltonika RUTX50 5G router · network slicing | No cables; priority for emergencies |
| Cloud | Tencent Cloud · Hunyuan for incident reports (BM / EN) | Triage scoring, records, reports |
| Prototype | TypeScript · three.js · Vite | A live 3D district that runs in any browser |
| Hosting / Dev | **Vercel** (live) · GitHub · Tencent CodeBuddy / WorkBuddy | Zero-setup deployment |

> **What is simulated:** this is a prototype. Vehicles, people, incidents,
> camera detections, 5G latency and the responder units are simulated. The
> detection logic, AI triage, signal control and the whole interface run live in
> the browser. Hardware models and the cost per junction are estimates.

---

## 🏗️ Architecture

Top to bottom, from the camera on the pole to the person who acts.

```mermaid
flowchart TB
  subgraph Pole["🟡 On every junction pole"]
    direction LR
    CAM["Camera<br/>KL's existing CCTV"] --> EDGE["Edge AI box<br/>Jetson Orin Nano · YOLO + tracking"]
  end
  EDGE -->|"anonymous dots, all the time<br/>photo + clip only on an event"| G
  subgraph Net["🟣 U Mobile ULTRA5G"]
    G["5G router<br/>RUTX50"] --> SLICE["Standalone 5G core<br/>priority network slice"]
  end
  SLICE --> INTAKE
  subgraph Cloud["🔵 Tencent Cloud"]
    direction TB
    INTAKE["Event intake"] --> DET["Detectors<br/>speed · wrong way · blocked lane · crash"]
    DET --> GUARD["False-alarm guard<br/>red light · drop-off · rush hour"]
    GUARD --> TRI["AI triage<br/>score · reason · who goes first"]
    TRI --> REP["Hunyuan<br/>incident report in BM and English"]
  end
  TRI --> OPS
  subgraph People["🟠 Human in the loop"]
    OPS["Control room<br/>live map + alert card"] -->|"operator confirms"| ACT
    ACT["Dispatch"] --> R1["Responders' phones<br/>pin · photo · instruction"]
    ACT --> R2["Drivers<br/>VMS signs · Waze"]
  end
  REP --> LEARN[("Risk map<br/>learns where and when")]
  LEARN -.-> DET
```

- **Edge** keeps video on the pole. Only anonymous dots leave it, which keeps it
  private and light on the network.
- **5G** carries tiny data all the time and the evidence only when it is needed,
  with a priority slice for emergencies.
- **Cloud** runs the rules and the triage. Detection is rule-based and
  explainable; the language model only writes reports and never decides.
- **People** stay in charge: an operator confirms every action before it goes
  out.

---

## 📁 Project Structure

```
.
├── index.html                # Page layout: left panel, KPI bar, right panel, tool bar
├── public/brand/             # Billboard images
├── src/district/
│   ├── main.ts               # Wires everything together and runs the main loop
│   ├── stage.ts              # three.js renderer, camera, lighting, day / night
│   ├── layout.ts             # Roads, lanes, junctions, crossings, city blocks
│   ├── world.ts              # Buildings, signals, cameras, billboards, street props
│   ├── traffic.ts            # Signal controller and traffic (car-following model)
│   ├── cars.ts · peds.ts     # Vehicles, pedestrians and the road-works crew
│   ├── scenario.ts           # Scenario timelines, AI triage and the director
│   ├── units.ts · fx.ts      # Responder units, smoke, fire and effects
│   ├── ui.ts · labels.ts     # Panels, KPIs, junction tags and the event log
│   └── style.css             # Interface styles
├── docs/                     # Logo and screenshots for this README
├── package.json
└── README.md
```

---

## 🚀 How to Run

### Run Locally

You need **Node.js 20.19+ or 22.12+**.

```bash
git clone https://github.com/eyahia1712/AINXT.git
cd AINXT
npm install
npm run dev                  # http://localhost:5173
```

Open it in Chrome (best) or another modern browser.

### Production Build

```bash
npm run build                # type-checks, then writes the static site to dist/
npm run preview              # http://localhost:4173
```

`dist/` is a plain static site. On Vercel, import the repo and keep the defaults
(framework **Vite**, build `npm run build`, output `dist`).

---

## 🧗 Challenges & Learnings

- **Privacy versus evidence.** We keep video on the pole and send only anonymous
  dots, and a photo or clip only when something happens.
- **False alarms.** A car waiting at a red light is not a blocked lane. A
  false-alarm guard checks what is normal for that spot and that moment.
- **Two emergencies at once.** The AI has to choose, so every score comes with
  its reasons, and a person confirms before anyone is sent.
- **Making it believable.** A live 3D district with real signal timing and
  car-following traffic, so judges can watch the system work, not just read
  about it.

## 🔭 Future Plan

- [ ] **Pilot** on 5 KL junctions, proposed to city councils (DBKL)
- [ ] Connect to real cameras and a Jetson edge box on U Mobile 5G
- [ ] Offer U-Shield on the **U Mobile enterprise marketplace** for building
      security, road operators and other cities
- [ ] Live links to MERS 999, Bomba and hospital dispatch
- [ ] Scale to **every city in Malaysia**

## 👥 Team

| Name | Role | Background |
|---|---|---|
| **Eya Hia** | Team Leader & Builder | Cybersecurity · Lincoln University College |
| **Steven Raj** | AI & 5G | Senior AI & Operations Automation, U Mobile · Multimedia University |
| **Gloria Chua Yen Ling** | Hardware & Electronics | Final-year Electrical & Electronic Engineering, UKM · YTM Scholar |
| **Muhammad Ehdaf Al-Ghazi bin Al Muhammad Mukmin** | Web | Web Developer, Hous Global Enterprise · IIUM |

---

*U-Shield · Team 19 · AI NXT 2026*
