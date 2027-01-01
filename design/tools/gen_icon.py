"""Generate a candidate Xerxes app icon from a text prompt, optionally from reference art.

Two routes, both cheap:

  pollinations  keyless and free, no account. Measured result: weak at structured
                emblems and it stamps a "pollinations.ai" watermark even with
                nologo=true, so it is not usable for shipped icon art.
  openrouter    a Gemini image model at a fraction of a cent per image. Accepts an
                input image, which is the right way to use it here: hand it the
                authored vector mark as a reference and let the model supply
                material and light, instead of re-describing geometry in prose that
                diffusion will only approximate.

Usage:
  python3 gen_icon.py --out icon.png --prompt "..."                       # free route
  python3 gen_icon.py --out icon.png --prompt "..." --route openrouter --ref mark.png
"""
import argparse
import base64
import json
import os
import pathlib
import sys
import urllib.parse
import urllib.request

POLLINATIONS = "https://image.pollinations.ai/prompt/{prompt}?width={size}&height={size}&nologo=true&seed={seed}"
OPENROUTER = "https://openrouter.ai/api/v1/chat/completions"
DEFAULT_MODEL = "google/gemini-2.5-flash-image"

SUFFIX = {"png": ".png", "jpeg": ".jpg", "webp": ".webp"}


def sniff(body: bytes) -> str:
    if body.startswith(b"\x89PNG"):
        return "png"
    if body.startswith(b"\xff\xd8"):
        return "jpeg"
    if body[8:12] == b"WEBP":
        return "webp"
    return "unknown"


def via_pollinations(prompt: str, size: int, seed: int, timeout: int = 180) -> bytes:
    url = POLLINATIONS.format(prompt=urllib.parse.quote(prompt), size=size, seed=seed)
    req = urllib.request.Request(url, headers={"User-Agent": "xerxes-icon-gen/1.0"})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        ctype = resp.headers.get("Content-Type", "")
        body = resp.read()
    if not ctype.startswith("image/"):
        raise RuntimeError(f"pollinations returned {ctype!r}, not an image ({body[:160]!r})")
    return body


def via_openrouter(prompt: str, model: str, ref: str | None, timeout: int = 240) -> bytes:
    key = os.environ.get("OPENROUTER_API_KEY")
    if not key:
        raise RuntimeError("OPENROUTER_API_KEY is not set")

    content: list[dict] = [{"type": "text", "text": prompt}]
    if ref:
        data = base64.b64encode(pathlib.Path(ref).read_bytes()).decode()
        mime = "image/png" if ref.lower().endswith(".png") else "image/jpeg"
        content.append({"type": "image_url", "image_url": {"url": f"data:{mime};base64,{data}"}})

    payload = json.dumps({
        "model": model,
        "modalities": ["image", "text"],
        "messages": [{"role": "user", "content": content}],
    }).encode()
    req = urllib.request.Request(
        OPENROUTER,
        data=payload,
        headers={"Authorization": f"Bearer {key}", "Content-Type": "application/json"},
    )
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        reply = json.load(resp)

    if reply.get("error"):
        raise RuntimeError(f"openrouter error: {json.dumps(reply['error'])[:300]}")

    message = (reply.get("choices") or [{}])[0].get("message") or {}
    for image in message.get("images") or []:
        url = (image.get("image_url") or {}).get("url") or ""
        if url.startswith("data:"):
            return base64.b64decode(url.split(",", 1)[1])
    raise RuntimeError(f"no image in OpenRouter reply: {json.dumps(reply)[:400]}")


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", required=True)
    ap.add_argument("--prompt", required=True)
    ap.add_argument("--route", choices=["pollinations", "openrouter"], default="pollinations")
    ap.add_argument("--model", default=DEFAULT_MODEL)
    ap.add_argument("--ref", help="reference image to condition on (openrouter only)")
    ap.add_argument("--size", type=int, default=1024)
    ap.add_argument("--seed", type=int, default=7)
    args = ap.parse_args()

    body = (via_pollinations(args.prompt, args.size, args.seed) if args.route == "pollinations"
            else via_openrouter(args.prompt, args.model, args.ref))

    # Name the file after the bytes we actually received: a .png holding JPEG data is a
    # silent lie that surfaces later in whatever consumes it.
    kind = sniff(body)
    out = pathlib.Path(args.out)
    if kind in SUFFIX and out.suffix.lower() != SUFFIX[kind]:
        out = out.with_suffix(SUFFIX[kind])
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_bytes(body)

    print(f"route={args.route} model={args.model if args.route == 'openrouter' else 'pollinations'}"
          f" bytes={len(body)} format={kind} -> {out}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
