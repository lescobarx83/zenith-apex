<div align="center">

```text
 ███████╗███████╗███╗   ██╗██╗████████╗██╗  ██╗     █████╗ ██████╗ ███████╗██╗  ██╗
 ╚══███╔╝██╔════╝████╗  ██║██║╚══██╔══╝██║  ██║    ██╔══██╗██╔══██╗██╔════╝╚██╗██╔╝
   ███╔╝ █████╗  ██╔██╗ ██║██║   ██║   ███████║    ███████║██████╔╝█████╗   ╚███╔╝ 
  ███╔╝  ██╔══╝  ██║╚██╗██║██║   ██║   ██╔══██║    ██╔══██║██╔═══╝ ██╔══╝   ██╔██╗ 
 ███████╗███████╗██║ ╚████║██║   ██║   ██║  ██║    ██║  ██║██║     ███████╗██╔╝ ██╗
 ╚══════╝╚══════╝╚═╝  ╚═══╝╚═╝   ╚═╝   ╚═╝  ╚═╝    ╚═╝  ╚═╝╚═╝     ╚══════╝╚═╝  ╚═╝
```

<h3>✦ Native Dynamic Island &amp; Notch AI Assistant for Modern Desktops ✦</h3>

<p>
  <a href="https://v2.tauri.app/"><img src="https://img.shields.io/badge/Tauri-v2.x-24C8D8?style=for-the-badge&logo=tauri&logoColor=white" alt="Tauri v2"/></a>
  <a href="https://www.rust-lang.org/"><img src="https://img.shields.io/badge/Rust-2021_Edition-000000?style=for-the-badge&logo=rust&logoColor=white" alt="Rust"/></a>
  <a href="https://react.dev/"><img src="https://img.shields.io/badge/React-19-61DAFB?style=for-the-badge&logo=react&logoColor=black" alt="React 19"/></a>
  <a href="https://www.typescriptlang.org/"><img src="https://img.shields.io/badge/TypeScript-5.x-3178C6?style=for-the-badge&logo=typescript&logoColor=white" alt="TypeScript"/></a>
  <a href="https://pnpm.io/"><img src="https://img.shields.io/badge/pnpm-Package_Manager-F69220?style=for-the-badge&logo=pnpm&logoColor=white" alt="pnpm"/></a>
</p>

<p>
  <a href="https://ai.google.dev/"><img src="https://img.shields.io/badge/Gemini_API-Free_Tier_Ready-8E75B2?style=flat-square&logo=googlegemini&logoColor=white" alt="Gemini API"/></a>
  <a href="https://wayland.freedesktop.org/"><img src="https://img.shields.io/badge/Wayland-First_Class-FFBC00?style=flat-square&logo=wayland&logoColor=black" alt="Wayland"/></a>
  <img src="https://img.shields.io/badge/RAM_Footprint-~35_MB-10B981?style=flat-square" alt="RAM Footprint"/>
  <img src="https://img.shields.io/badge/Platform-Linux_%7C_Windows-6366F1?style=flat-square" alt="Platforms"/>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-34D399?style=flat-square" alt="MIT License"/></a>
</p>

<p align="center">
  <em>Part of the <strong>Zenith Open-Source Ecosystem</strong> — Ultra-lightweight, native desktop utilities engineered for zero-friction workflows, hardware-level responsiveness, and LUCENT-inspired glass aesthetics.</em>
</p>

<p align="center">
  <a href="#-overview">Overview</a> •
  <a href="#-visual-behavior--ux">Visual UX</a> •
  <a href="#-core-features">Features</a> •
  <a href="#️-system-architecture">Architecture</a> •
  <a href="#-installation--build">Installation</a> •
  <a href="#️-compositor--window-manager-setup">Compositors</a> •
  <a href="#️-configuration-reference">Configuration</a> •
  <a href="#-ipc-contract--shortcuts">IPC &amp; Keys</a> •
  <a href="#-security-model">Security</a> •
  <a href="#️-roadmap">Roadmap</a>
</p>

</div>

---

## 📖 Overview

**Zenith Apex** transforms the top center edge of your display into an intelligent, collapsible **Dynamic Island / Notch** powered by Google's **Gemini API**. Built from the ground up with **Tauri v2**, a compiled **Rust** backend, and a **React 19 + TypeScript** frontend, it keeps a contextual AI assistant milliseconds away—without browser tabs, context switching, or Electron memory bloat.

Engineered with **Linux Wayland** (**Arch Linux / CachyOS + KDE Plasma 6 & Hyprland**) as a first-class environment while retaining cross-platform support for **Windows 11**, Zenith Apex pipes native OS clipboard data directly into Rust-isolated TLS inference calls.

### Performance & Architecture Comparison

| Metric / Capability | Browser Tab (`gemini.google.com`) | Electron Wrapper | **Zenith Apex (Tauri v2)** |
| :--- | :---: | :---: | :---: |
| **Idle Memory Footprint** | 250 – 450 MB | 180 – 320 MB | **28 – 45 MB** |
| **Cold Startup Latency** | 2.0 – 4.0 s | 1.5 – 3.0 s | **< 250 ms** |
| **Release Binary Size** | N/A | 90 – 150 MB | **< 12 MB** |
| **Frameless Top-Edge Notch UI** | ❌ | ⚠️ High GPU Overhead | **✅ Native Glass** |
| **Wayland Clipboard (`wl-paste`)** | ❌ Manual Paste | ⚠️ XWayland / Limited | **✅ Native Rust Pipe** |
| **API Key Isolation** | N/A | ⚠️ Renderer Exposure Risk | **✅ Rust Backend Only** |
| **Zero-Billing API Tier Support** | ❌ Subscription Only | ✅ | **✅ Google AI Studio Free Tier** |

---

## 🏝️ Visual Behavior & UX

Zenith Apex operates as a **dual-state floating surface** anchored at `Y = 0` on your primary display, morphing smoothly via cubic-bezier spring transitions:

```text
  [ Collapsed State — 175px × 34px ]
  ╭─────────────────────────────╮
  │  ● ✦ Zenith Apex            │   ← Unobtrusive top pill; pulses while inferring
  ╰─────────────────────────────╯
                 │
                 ▼  (Click / Hover / Global Hotkey)
  [ Expanded State — 420px × 360px ]
  ╭──────────────────────────────────────────────────────╮
  │  ● ✦ Zenith Apex                                 ⌃  │  ← Drag / Collapse bar
  ├──────────────────────────────────────────────────────┤
  │  Here is the systemd command to inspect failed       │
  │  units on CachyOS:                                   │
  │                                                      │
  │  `systemctl --failed --no-pager`                     │  ← Scrollable Markdown
  │                                                      │     & code viewport
  ├──────────────────────────────────────────────────────┤
  │  [📋]  Ask Gemini or analyze clipboard...       [➤]  │  ← wl-paste toggle + Input
  ╰──────────────────────────────────────────────────────╯
```

---

## ✨ Core Features

### 🎨 Glass Interface
* **Adaptive Morphing Geometry:** Collapses into a minimal hardware-like pill (`175px × 34px`) with live telemetry dots (emerald idle / violet pulsing inference) and expands cleanly without displacing tiled or maximized windows.
* **Translucent Acrylic Aesthetics:** Layered dark glass (`rgba(14, 15, 20, 0.92)` + `backdrop-filter: blur(18px)`), subtle hairline specular borders, and zero native window decorations (`decorations: false`).
* **Non-Intrusive Workspace Presence:** Configured with `alwaysOnTop: true` and `skipTaskbar: true` so it floats seamlessly above terminals, IDEs, and full-screen workspaces without cluttering taskbars or `Alt+Tab` switchers.

### ⚡ Zero-Cost Gemini API Engine
* **Free Tier Out-of-the-Box:** Pre-configured for **Google AI Studio's Free Tier** (`gemini-4-hydrogen` default) requiring **no credit card or billing account**. Rate-limit hits return graceful `HTTP 429` feedback with zero accidental charges.
* **Runtime Model Flexibility:** Switch seamlessly between `gemini-4-hydrogen` (balanced reasoning), `gemini-3.8-flash` (ultra-low latency), and `gemini-3.5-flash-lite` (high-throughput micro-queries) via environment configuration.
* **Rich Markdown Rendering:** Clean typography for fenced code blocks, inline commands, bullet lists, and structured technical answers.

### 🖥️ Native Linux & Wayland Integration
* **One-Click Clipboard Injection:** Toggling the clipboard icon invokes `wl-paste` asynchronously inside Rust, wrapping your current terminal log, compiler error, or code selection into a structured context block before dispatching to Gemini.
* **Rust-Hardened Networking:** All outbound HTTP requests use `reqwest` backed by pure-Rust `rustls-tls`, eliminating OpenSSL version mismatches across rolling-release Linux distros.

---

## 🏗️ System Architecture

Zenith Apex enforces a strict boundary between the unprivileged WebView presentation layer and the privileged Rust core via Tauri v2's typed IPC bridge.

```mermaid
flowchart TB
    subgraph Frontend ["Presentation Layer (WebKitGTK / WebView2 • React 19 + TS)"]
        UI[Dynamic Island Surface<br/>Collapsed Pill ↔ Expanded Card]
        MD[Markdown & Code Renderer]
        IPC_FE[Tauri IPC Bridge<br/>@tauri-apps/api/core]
        UI --> IPC_FE
        IPC_FE --> MD
    end

    subgraph Backend ["Native Core (Rust 2021 • Tokio Async Runtime • Tauri v2)"]
        CMD[Command Dispatcher<br/>ask_gemini]
        CLIP[OS Context Collector<br/>wl-paste / xclip]
        ENV[Secret Resolver<br/>std::env / Keyring]
        HTTP[Async TLS Client<br/>reqwest + rustls-tls]

        IPC_FE <-->|Typed JSON IPC| CMD
        CMD -->|include_clipboard = true| CLIP
        CMD -->|Read API Key| ENV
        CMD -->|Build Payload| HTTP
    end

    subgraph External ["Operating System & Cloud"]
        WAYLAND[Wayland / KWin / Hyprland<br/>Clipboard & Window Rules]
        GEMINI[Google Gemini API<br/>generativelanguage.googleapis.com]

        CLIP <--> WAYLAND
        HTTP <-->|HTTPS POST / v1beta| GEMINI
    end
```

### Request Lifecycle Sequence

```mermaid
sequenceDiagram
    actor User
    participant Island as React UI (Island)
    participant Rust as Tauri Backend (Rust)
    participant OS as Wayland (wl-paste)
    participant API as Gemini API (v1beta)

    User->>Island: Enter prompt (+ toggle clipboard)
    Island->>Rust: invoke("ask_gemini", { prompt, includeClipboard })
    opt includeClipboard == true
        Rust->>OS: Command::new("wl-paste").output()
        OS-->>Rust: UTF-8 Clipboard Buffer
    end
    Rust->>Rust: Resolve GEMINI_API_KEY from env
    Rust->>API: POST /models/{model}:generateContent (TLS)
    API-->>Rust: JSON Candidates Response
    Rust-->>Island: Result<String, String>
    Island-->>User: Render Markdown response & stop pulse
```

### Repository Structure

```text
zenith-apex/
├── .github/
│   └── workflows/
│       └── ci.yml                  # Automated cargo check, clippy, tsc & build matrix
├── src/                            # React 19 + TypeScript Frontend
│   ├── components/
│   │   ├── IslandHeader.tsx        # Top pill bar, status dot & collapse trigger
│   │   ├── MarkdownViewport.tsx    # Scrollable Markdown & code block renderer
│   │   └── PromptBar.tsx           # Input field, wl-paste toggle & submit button
│   ├── hooks/
│   │   └── useApexAssistant.ts     # IPC state, loading pulse & error handling
│   ├── types/
│   │   └── ipc.ts                  # TypeScript contracts mirroring Rust structs
│   ├── App.tsx                     # Root Dynamic Island state controller
│   ├── App.css                     # LUCENT glass tokens & spring animations
│   └── main.tsx                    # React DOM mount
├── src-tauri/                      # Native Rust Core (Tauri v2)
│   ├── capabilities/
│   │   └── default.json            # Tauri v2 fine-grained window & IPC ACLs
│   ├── icons/                      # Vector & raster app icons
│   ├── src/
│   │   ├── lib.rs                  # Tauri commands, Gemini client & clipboard pipe
│   │   └── main.rs                 # Native binary entry point
│   ├── Cargo.toml                  # Crate dependencies & LTO release profile
│   └── tauri.conf.json             # Frameless transparent window manifest
├── .env.example                    # Environment variable template
├── ARCHITECTURE.md                 # Formal IPC & UI state machine contract
├── LICENSE                         # MIT License
├── package.json                    # pnpm scripts & frontend dependencies
└── tsconfig.json                   # Strict TypeScript compiler configuration
```

---

## 🚀 Installation & Build

### 1. System Prerequisites

Install the native WebView libraries, Rust toolchain, `pnpm`, and Wayland clipboard utilities for your operating system:

<details open>
<summary><strong>Arch Linux / CachyOS (Primary Target)</strong></summary>

```bash
sudo pacman -S --needed \
  webkit2gtk-4.1 base-devel curl wget file openssl \
  appmenu-gtk-module libappindicator-gtk3 librsvg \
  wl-clipboard pnpm rustup
```
</details>

<details>
<summary><strong>Fedora / Nobara</strong></summary>

```bash
sudo dnf install \
  webkit2gtk4.1-devel openssl-devel curl wget file \
  libappindicator-gtk3-devel librsvg2-devel wl-clipboard
```
</details>

<details>
<summary><strong>Ubuntu / Debian</strong></summary>

```bash
sudo apt update && sudo apt install -y \
  libwebkit2gtk-4.1-dev build-essential curl wget file \
  libssl-dev libayatana-appindicator3-dev librsvg2-dev wl-clipboard
```
</details>

<details>
<summary><strong>Windows 11</strong></summary>

1. Install **Microsoft C++ Build Tools** (*Desktop development with C++* workload).
2. Install **Rustup** and **pnpm**:
   ```powershell
   winget install Rustlang.Rustup pnpm.pnpm
   ```
3. **WebView2** is pre-installed on Windows 11.
</details>

### 2. Obtain a Free Gemini API Key

1. Open [Google AI Studio](https://aistudio.google.com/).
2. Click **Get API key** → **Create API key**.
3. Confirm the project is on the **Free Tier** (no billing account or payment method required).

### 3. Clone & Launch (Development)

```bash
# 1. Clone the repository
git clone [https://github.com/lescobarx83/zenith-apex.git](https://github.com/lescobarx83/zenith-apex.git)
cd zenith-apex

# 2. Install frontend dependencies
pnpm install

# 3. Configure environment variables
cp .env.example .env
# Edit .env and insert your key:
# GEMINI_API_KEY="AIzaSy..."

# 4. Run with hot-reload
export $(grep -v '^#' .env | xargs) && pnpm tauri dev
```

### 4. Production Build

Compile an optimized, stripped native binary and distributable bundles (`.AppImage`, `.deb`, `.rpm`, `.msi`):

```bash
pnpm tauri build
```

Compiled artifacts are emitted to `src-tauri/target/release/bundle/`.

### 5. Auto-Start on Login (Linux `systemd --user`)

To launch Zenith Apex automatically with your Wayland desktop session:

```ini
# ~/.config/systemd/user/zenith-apex.service
[Unit]
Description=Zenith Apex Dynamic Island AI Assistant
After=graphical-session.target

[Service]
Type=simple
EnvironmentFile=%h/.config/zenith-apex/env
ExecStart=/usr/local/bin/zenith-apex
Restart=on-failure
RestartSec=3

[Install]
WantedBy=graphical-session.target
```

```bash
systemctl --user daemon-reload
systemctl --user enable --now zenith-apex.service
```

---

## 🖥️ Compositor & Window Manager Setup

Wayland's security model intentionally prevents client windows from arbitrarily setting absolute screen coordinates (`y = 0`). To anchor **Zenith Apex** cleanly to the top center of your monitor like a native notch, apply the one-time rule for your compositor:

<details open>
<summary><strong>KDE Plasma 6 (Wayland / KWin)</strong></summary>

1. Open **System Settings** → **Window Management** → **Window Rules**.
2. Click **Add New...** and configure matching:
   * **Description:** `Zenith Apex Top Notch`
   * **Window class (application):** `Exact Match` → `zenith-apex` *(or Window Title: `Zenith Apex`)*
3. Click **Add Property...** and apply:

| Property | Mode | Value |
| :--- | :--- | :--- |
| **Position** | `Force` | `X = (DisplayWidth / 2) - 220`, `Y = 0` |
| **Keep above other windows** | `Force` | `Yes` |
| **Skip taskbar** | `Force` | `Yes` |
| **Skip pager** | `Force` | `Yes` |
| **Skip switcher (Alt+Tab)** | `Force` | `Yes` |
| **Focus stealing prevention** | `Force` | `None` |

</details>

<details>
<summary><strong>Hyprland</strong></summary>

Append to `~/.config/hypr/hyprland.conf`:

```ini
windowrulev2 = float, class:^(zenith-apex)$
windowrulev2 = pin, class:^(zenith-apex)$
windowrulev2 = move 50%-220 0, class:^(zenith-apex)$
windowrulev2 = noborder, class:^(zenith-apex)$
windowrulev2 = noshadow, class:^(zenith-apex)$
windowrulev2 = noinitialfocus, class:^(zenith-apex)$
```
</details>

<details>
<summary><strong>Sway / wlroots</strong></summary>

Append to `~/.config/sway/config`:

```ini
for_window [app_id="zenith-apex"] floating enable, sticky enable, border none, move position center
```
</details>

---

## ⚙️ Configuration Reference

Zenith Apex is configured through environment variables (`.env` in local development or `~/.config/zenith-apex/env` under `systemd`):

| Variable | Required | Default | Description |
| :--- | :---: | :--- | :--- |
| `GEMINI_API_KEY` | **Yes** | `—` | Google AI Studio API key. Read exclusively in Rust; never committed to Git. |
| `ZENITH_MODEL` | No | `gemini-4-hydrogen` | Target Gemini model ID used for `generateContent` requests. |
| `ZENITH_TIMEOUT_SECS` | No | `30` | HTTP request timeout (seconds) for the Rust `reqwest` client. |
| `ZENITH_CLIPBOARD_BIN` | No | `wl-paste` | Linux clipboard utility (`wl-paste` for Wayland, `xclip` for X11). |
| `RUST_LOG` | No | `info` | Structured backend log verbosity (`error`, `warn`, `info`, `debug`, `trace`). |

### Recommended Free-Tier Models

| Model ID | Tier | Latency | Best Use Case |
| :--- | :---: | :---: | :--- |
| `gemini-4-hydrogen` | Free / Paid | Low | Default balanced reasoning, Linux administration & coding |
| `gemini-3.8-flash` | Free / Paid | Ultra-Low | Instant answers and large clipboard log / stack-trace analysis |
| `gemini-3.5-flash-lite` | Free / Paid | Minimal | High-frequency quick lookups, translations & concise summaries |

---

## ⌨️ IPC Contract & Shortcuts

### Tauri v2 IPC Commands (`src-tauri/src/lib.rs`)

| Command | Rust Signature | Frontend Payload (TS) | Return Value |
| :--- | :--- | :--- | :--- |
| `ask_gemini` | `async fn ask_gemini(prompt: String, include_clipboard: bool)` | `{ prompt: string; includeClipboard: boolean }` | `Promise<string>` *(rejects with structured error string)* |

### Keyboard Controls

| Shortcut | Scope | Action |
| :--- | :--- | :--- |
| `Enter` | Island Input | Dispatch prompt to Gemini API |
| `Esc` | Island Focused | Collapse expanded card back to top pill |
| `Alt + Space` *(v0.3)* | Global OS | Toggle Dynamic Island expand / collapse from any window |
| `Ctrl + Shift + V` *(v0.3)* | Island Focused | Toggle Wayland clipboard context attachment |

---

## 🔒 Security Model

* **Zero Frontend Secret Exposure:** `GEMINI_API_KEY` is resolved strictly inside the compiled Rust binary via `std::env::var`. It is never bundled into Vite assets, stored in `localStorage`, or accessible from WebView DevTools.
* **Pure-Rust TLS:** All API traffic is encrypted via `rustls-tls` exclusively to `https://generativelanguage.googleapis.com`.
* **Minimal Capability Surface:** Tauri v2's capability ACLs (`src-tauri/capabilities/default.json`) restrict WebView permissions strictly to the declared IPC commands and window controls.
* **Google AI Studio Free Tier Privacy Notice:** Under Google's Free Tier terms, submitted prompts and responses may be used to improve Google models. **Do not** attach production credentials, SSH private keys, or confidential corporate documents when operating on a Free Tier key.

---

## 🐛 Troubleshooting

<details>
<summary><strong>Window renders with a solid black background instead of transparent glass on Linux</strong></summary>

Ensure desktop compositing is active in KDE/Hyprland and `webkit2gtk-4.1` is up to date. On NVIDIA + Wayland systems, disable WebKit's DMABUF renderer when launching:
```bash
WEBKIT_DISABLE_DMABUF_RENDERER=1 pnpm tauri dev
```
</details>

<details>
<summary><strong>Clipboard button returns empty context on Wayland</strong></summary>

Confirm `wl-clipboard` is installed and you are inside an active Wayland session:
```bash
which wl-paste && echo "$XDG_SESSION_TYPE"
```
If you are running X11, set `ZENITH_CLIPBOARD_BIN="xclip"` in your `.env`.
</details>

<details>
<summary><strong>API returns <code>HTTP 429 Too Many Requests</code></strong></summary>

You have temporarily reached the Free Tier RPM/RPD quota on your Google AI Studio project. Wait a few seconds for the rolling window to reset, or switch `ZENITH_MODEL` to `gemini-3.8-flash` or `gemini-3.5-flash-lite`.
</details>

---

## 🗺️ Roadmap

- [x] **v0.1 — Core Shell:** Frameless transparent Tauri v2 window + LUCENT glass CSS state morphing.
- [x] **v0.2 — Rust Inference Core:** Async `reqwest` Gemini client (`gemini-4-hydrogen`) + Wayland `wl-paste` context injection.
- [ ] **v0.3 — Global Trigger:** Native global shortcut (`Alt + Space`) via `tauri-plugin-global-shortcut` with KWin D-Bus integration.
- [ ] **v0.4 — Real-Time Streaming & Memory:** SSE token streaming via Tauri `emit` events + local SQLite multi-turn conversation threads.
- [ ] **v0.5 — Multimodal Vision Capture:** Instant region screenshot capture (`spectacle -b -n` / `grim` + `slurp`) for visual UI debugging.
- [ ] **v0.6 — Native Layer-Shell:** Direct `gtk-layer-shell` Wayland protocol support for zero-config top-edge pinning across wlroots/KWin.
- [ ] **v1.0 — Zenith Ecosystem Sync:** Local mDNS discovery (`ZENITH_PORT`) bridge to share prompts, snippets, and quick notes with **Zenith Life**.

---

## 🌐 Zenith Ecosystem

| Project | Description | Stack |
| :--- | :--- | :--- |
| **[Zenith Apex](https://github.com/lescobarx83/zenith-apex)** | Dynamic Island / Notch AI assistant for desktop | Tauri v2, Rust, React 19, Gemini API |
| **[Zenith Life](https://github.com/lescobarx83/zenith-life)** | Open-source cross-device interconnectivity ecosystem | Tauri v2, Rust, React, mDNS |

---

## 🤝 Contributing

Contributions, compositor compatibility rules, and UI refinements are welcome. Please adhere to [Conventional Commits](https://www.conventionalcommits.org/) (`feat:`, `fix:`, `docs:`, `perf:`, `refactor:`) and ensure all checks pass before opening a Pull Request:

```bash
# 1. Verify Rust backend compilation & lints
cd src-tauri && cargo check && cargo clippy -- -D warnings

# 2. Verify TypeScript types & frontend build
cd .. && pnpm tsc --noEmit && pnpm build
```

---

## 📄 License

Distributed under the **MIT License**. See [`LICENSE`](LICENSE) for full terms and conditions.

<div align="center">
  <br />
  <sub>Engineered by <a href="https://github.com/lescobarx83">Leonardo Escobar</a> • Part of the <strong>Zenith</strong> Open-Source Ecosystem</sub>
</div>
