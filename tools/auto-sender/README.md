# Evolve PC Auto-Sender Agent

Local Python helper for the **PC-only** Auto Sender tool in Evolve (`/auto-sender`).

## Why a local helper is needed

The Auto Sender uses `pyautogui` and `pyperclip` to paste (`Ctrl+V`) and press `Enter` on your desktop computer. Because web browsers and mobile phones cannot control your PC's OS keyboard/clipboard, this lightweight Flask helper runs locally on `http://127.0.0.1:5000` on your PC only.

## Setup & Run

1. Install dependencies (already installed if you used `D:\auto sender`):
   ```bash
   pip install -r tools/auto-sender/requirements.txt
   ```
2. Start the local PC agent:
   ```bash
   python tools/auto-sender/app.py
   ```
   Or double-click `tools/auto-sender/start-auto-sender.bat` on Windows.
3. Open Evolve on your PC and go to **Auto Sender** in the desktop sidebar.
