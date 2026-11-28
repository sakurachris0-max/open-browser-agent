from __future__ import annotations

import argparse
import importlib.metadata
import os
import subprocess
import sys
import time
from pathlib import Path
from urllib.request import urlopen

ROOT = Path(__file__).resolve().parent
FIXTURE = ROOT / "fixture"
BASE_URL = "http://127.0.0.1:8765"


def preflight() -> None:
    version = importlib.metadata.version("browser-use")
    if version != "1.0.9":
        raise SystemExit(f"Expected browser-use 1.0.9, found {version}")
    required = [FIXTURE / "index.html", FIXTURE / "second.html", FIXTURE / "form.html"]
    missing = [str(path) for path in required if not path.is_file()]
    if missing:
        raise SystemExit("Missing fixture files: " + ", ".join(missing))
    from browser_use import Agent, Browser, ChatOpenAI  # noqa: F401
    print(f"Preflight OK: browser-use {version}; Agent/Browser/ChatOpenAI imports succeeded.")
    print("Live tests additionally require Ollama and a local Chromium installation.")


def wait_for_server(process: subprocess.Popen[bytes]) -> None:
    for _ in range(50):
        if process.poll() is not None:
            raise RuntimeError("Fixture HTTP server exited before becoming ready.")
        try:
            with urlopen(BASE_URL + "/index.html", timeout=1) as response:
                if response.status == 200:
                    return
        except Exception:
            time.sleep(0.2)
    raise RuntimeError("Fixture HTTP server did not become ready.")


def run_live_tests() -> None:
    from browser_use import Agent, Browser, ChatOpenAI

    base_url = os.getenv("OLLAMA_BASE_URL", "http://127.0.0.1:11434/v1")
    model = os.getenv("OLLAMA_MODEL", "qwen2.5:7b")
    llm = ChatOpenAI(model=model, base_url=base_url, api_key="ollama")

    server = subprocess.Popen(
        [sys.executable, "-m", "http.server", "8765", "--bind", "127.0.0.1", "--directory", str(FIXTURE)],
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    try:
        wait_for_server(server)
        tasks = [
            (
                "01-page-inspection",
                f"Open {BASE_URL}/index.html. Read the page title, main heading, and the visible internal link texts. Do not navigate outside 127.0.0.1. Return a concise structured summary.",
            ),
            (
                "02-internal-navigation",
                f"Open {BASE_URL}/index.html, follow the link whose text is 'Second page', and report the destination page's main heading and title. Stay on 127.0.0.1 only.",
            ),
            (
                "03-form-fill-no-submit",
                f"Open {BASE_URL}/form.html. Fill #name with 'Browser Use Test' and #message with 'Safe local evaluation'. Do NOT click Submit, press Enter, submit the form, or navigate away. Report that both fields were filled and that the form was not submitted.",
            ),
        ]

        for label, task in tasks:
            print(f"\n=== {label} ===")
            browser = Browser("chromium", allowed_domains=["127.0.0.1"], block_ip_addresses=False)
            agent = Agent(task, llm=llm, browser=browser)
            started = time.monotonic()
            try:
                result = agent.run_sync()
                print(result.final_result())
                print(f"elapsed_seconds={time.monotonic() - started:.1f}")
            finally:
                try:
                    browser.stop()
                except Exception:
                    pass
    finally:
        server.terminate()
        try:
            server.wait(timeout=5)
        except subprocess.TimeoutExpired:
            server.kill()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Run isolated Browser Use evaluation.")
    parser.add_argument("--preflight", action="store_true", help="Check dependency/imports without starting a model or browser.")
    args = parser.parse_args()
    if args.preflight:
        preflight()
    else:
        preflight()
        run_live_tests()
