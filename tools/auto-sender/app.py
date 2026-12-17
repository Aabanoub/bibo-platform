import platform
import threading
import time
from flask import Flask, jsonify, make_response, render_template_string, request
import pyautogui
import pyperclip

# Enable PyAutoGUI fail-safe: slam mouse into any corner of the screen to abort
pyautogui.FAILSAFE = True

app = Flask(__name__)

# Global state to track background automation
state = {
    "is_running": False,
    "should_stop": False,
    "status": "Idle",
    "progress": 0,
    "total": 0,
    "error": None,
}
state_lock = threading.Lock()


ALLOWED_ORIGINS = {
    "https://bibo-platform.vercel.app",
    "http://localhost:3000",
    "http://127.0.0.1:3000",
}


@app.after_request
def add_cors_headers(response):
    """Allow only trusted Evolve origins (production Vercel or local dev) to reach 127.0.0.1:5000."""
    origin = request.headers.get("Origin")
    if origin in ALLOWED_ORIGINS:
        response.headers["Access-Control-Allow-Origin"] = origin
        response.headers["Vary"] = "Origin"
    response.headers["Access-Control-Allow-Methods"] = "GET, POST, OPTIONS"
    response.headers["Access-Control-Allow-Headers"] = "Content-Type"
    # Required by Chromium Private Network Access when an HTTPS page calls 127.0.0.1
    response.headers["Access-Control-Allow-Private-Network"] = "true"
    return response


@app.before_request
def handle_preflight():
    if request.method == "OPTIONS":
        return make_response("", 204)


def run_auto_sender(message: str, count: int, delay_between: float, countdown: int):
    global state
    try:
        # 1. Countdown phase
        for sec in range(countdown, 0, -1):
            with state_lock:
                if state["should_stop"]:
                    state["status"] = "Stopped"
                    state["is_running"] = False
                    return
                state["status"] = f"Starting in {sec}s... Focus your chat window!"
            time.sleep(1)

        # 2. Preparation
        with state_lock:
            if state["should_stop"]:
                state["status"] = "Stopped"
                state["is_running"] = False
                return
            state["status"] = "Sending messages..."

        # Copy the message to clipboard
        pyperclip.copy(message)

        # 3. Sending loop
        for i in range(1, count + 1):
            with state_lock:
                if state["should_stop"]:
                    state["status"] = f"Stopped at {i - 1}/{count}"
                    state["is_running"] = False
                    return

            # Paste and press enter
            pyautogui.hotkey("ctrl", "v")
            pyautogui.press("enter")

            with state_lock:
                state["progress"] = i
                state["status"] = f"Sent {i}/{count} messages"

            if i < count:
                time.sleep(delay_between)

        with state_lock:
            state["status"] = f"Finished! All {count} messages sent successfully."
            state["is_running"] = False

    except pyautogui.FailSafeException:
        with state_lock:
            state["status"] = "Emergency Stop triggered (mouse cursor moved to screen corner)."
            state["is_running"] = False
    except Exception as e:
        with state_lock:
            state["error"] = str(e)
            state["status"] = f"Error: {str(e)}"
            state["is_running"] = False


FALLBACK_HTML = """
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>Evolve PC Auto-Sender Agent</title>
  <style>
    body { font-family: system-ui, sans-serif; background: #0f172a; color: #f8fafc; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; }
    .box { max-width: 480px; background: #1e293b; border: 1px solid #334155; border-radius: 14px; padding: 28px; }
    h1 { font-size: 1.25rem; margin: 0 0 8px; color: #38bdf8; }
    p { color: #cbd5e1; line-height: 1.5; font-size: 0.95rem; }
    code { background: #0f172a; padding: 2px 6px; border-radius: 6px; color: #7dd3fc; }
  </style>
</head>
<body>
  <div class="box">
    <h1>Evolve PC Auto-Sender Agent Running</h1>
    <p>This local helper is listening on <code>http://127.0.0.1:5000</code>.</p>
    <p>Open <strong>Auto Sender</strong> inside Evolve on this PC to control it.</p>
  </div>
</body>
</html>
"""


@app.route("/", methods=["GET"])
def index():
    return render_template_string(FALLBACK_HTML)


@app.route("/health", methods=["GET"])
def health():
    return jsonify({
        "ok": True,
        "agent": "evolve-auto-sender",
        "platform": platform.system(),
    })


@app.route("/start", methods=["POST"])
def start():
    global state
    data = request.get_json(silent=True) or {}
    message = data.get("message", "")
    if not isinstance(message, str) or not message.strip():
        return jsonify({"error": "Message cannot be empty."}), 400

    try:
        count = int(data.get("count", 10))
        delay_between = float(data.get("delay_between", 0.5))
        countdown = int(data.get("countdown", 5))
    except (ValueError, TypeError):
        return jsonify({"error": "Invalid parameter values."}), 400

    if count < 1 or count > 1000:
        return jsonify({"error": "Count must be between 1 and 1000."}), 400
    if delay_between < 0.001 or delay_between > 60:
        return jsonify({"error": "Delay must be between 0.001 and 60 seconds."}), 400
    if countdown < 1 or countdown > 60:
        return jsonify({"error": "Countdown must be between 1 and 60 seconds."}), 400

    with state_lock:
        if state["is_running"]:
            return jsonify({"error": "Auto-sender is already running!"}), 400

        state["is_running"] = True
        state["should_stop"] = False
        state["status"] = "Preparing..."
        state["progress"] = 0
        state["total"] = count
        state["error"] = None

    worker = threading.Thread(
        target=run_auto_sender,
        args=(message, count, delay_between, countdown),
        daemon=True,
    )
    worker.start()

    return jsonify({"success": True})


@app.route("/stop", methods=["POST"])
def stop():
    global state
    with state_lock:
        state["should_stop"] = True
        state["status"] = "Stopping..."
    return jsonify({"success": True})


@app.route("/status", methods=["GET"])
def get_status():
    with state_lock:
        return jsonify(state)


if __name__ == "__main__":
    print("=" * 60)
    print("Evolve PC Auto-Sender Agent running at: http://127.0.0.1:5000")
    print("Keep this window open while using Auto Sender inside Evolve.")
    print("=" * 60)
    app.run(host="127.0.0.1", port=5000, debug=False)
