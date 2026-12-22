#!/usr/bin/env python3
"""준비영상(준비중) 화면 배경 영상 만들기.

배경: assets/wait-poster.jpg (1920x1080, 남색·금빛 밤 산수 — 글자 없음)
효과: 아주 느린 줌(왕복 → 끊김 없는 반복) + 위로 떠오르는 금빛 입자 +
      지평선에서 은은히 올라오는 빛 + 호흡하는 따뜻한 빛
출력: assets/transit-video.mp4 (1920x1080, 20초, 끊김 없이 반복)

    python3 tools/make-transit-video.py

ffmpeg 가 붙는 단계는 이 스크립트 마지막에서 자동으로 돌린다.
"""
import math, os, subprocess, sys, tempfile
import numpy as np
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BASE = os.path.join(ROOT, 'assets', 'wait-poster.jpg')
OUT = os.path.join(ROOT, 'assets', 'transit-video.mp4')

FPS = 25
DUR = 20                 # 초
N = FPS * DUR            # 총 프레임
HALF = True              # 입자 레이어는 절반 크기로 만들어 가볍게(빛은 부드러워짐)
W, H = (960, 540) if HALF else (1920, 1080)
LOOP = N                 # 모든 주기를 N의 약수로 → 마지막 프레임 = 첫 프레임

rng = np.random.default_rng(20261222)


def glow_kernel(size):
    """중심이 가장 밝고 부드럽게 빠지는 원형 광원 커널(0..1)."""
    y, x = np.mgrid[0:size, 0:size].astype(np.float32)
    c = (size - 1) / 2.0
    r = np.sqrt((x - c) ** 2 + (y - c) ** 2) / c
    k = np.clip(1.0 - r, 0, 1) ** 2.2
    return k.astype(np.float32)


K = glow_kernel(48)


def add_glow(img, cx, cy, size, color, strength):
    """img(RGB float 0..255)에 광원 하나를 더한다."""
    kh, kw = K.shape
    s = size / kw
    x0 = int(cx - kw * s / 2); y0 = int(cy - kh * s / 2)
    dw = int(kw * s); dh = int(kh * s)
    sx0, sy0 = max(0, -x0), max(0, -y0)
    dx0, dy0 = max(0, x0), max(0, y0)
    w = min(dw - sx0, W - dx0); h = min(dh - sy0, H - dy0)
    if w <= 0 or h <= 0:
        return
    k = K[sy0:sy0 + h, sx0:sx0 + w]
    # 확대된 커널을 대칭으로 잘라 사용
    kk = np.array(Image.fromarray((k * 255).astype(np.uint8)).resize((w, h), Image.BILINEAR), dtype=np.float32) / 255.0
    for i in range(3):
        img[dy0:dy0 + h, dx0:dx0 + w, i] += kk * color[i] * strength


def horizon_glow(img, cx, cy, sx, sy, strength, color=(255, 208, 140)):
    """지평선의 따뜻한 빛 — 넓고 흐린 타원."""
    y, x = np.mgrid[0:H, 0:W].astype(np.float32)
    g = np.exp(-(((x - cx) / sx) ** 2 + ((y - cy) / sy) ** 2))
    for i in range(3):
        img[:, :, i] += g * color[i] * strength


def rising_sheet(img, cx, cy, sx, sy, strength, color=(255, 226, 170)):
    """아래에서 위로 천천히 흐르는 빛 시트 — 지평선의 빛이 올라오는 느낌."""
    y, x = np.mgrid[0:H, 0:W].astype(np.float32)
    g = np.exp(-(((x - cx) / sx) ** 2 + ((y - cy) / sy) ** 2))
    for i in range(3):
        img[:, :, i] += g * color[i] * strength


def build_particles():
    """위로 떠오르는 금빛 입자 — 각 입자 주기가 LOOP의 약수라 끝이 처음으로 이어진다."""
    parts = []
    for i in range(34):
        period = int(LOOP / rng.choice([1, 2, 4, 5]))          # 500 / 1,2,4,5 → 500,250,125,100
        phase = int(rng.integers(0, period))
        size = float(rng.uniform(7, 26)) * (W / 960.0)
        x0 = float(rng.uniform(0.02, 0.98)) * W
        amp = float(rng.uniform(8, 46)) * (W / 960.0)
        w1 = float(rng.uniform(0, math.tau)); w2 = float(rng.uniform(0, math.tau))
        a0 = float(rng.uniform(0.35, 0.95))
        parts.append(dict(period=period, phase=phase, size=size, x0=x0, amp=amp,
                           w1=w1, w2=w2, a0=a0, tw=float(rng.uniform(0, math.tau))))
    return parts


def make_frames(outdir):
    parts = build_particles()
    os.makedirs(outdir, exist_ok=True)
    hx, hy = W * 0.52, H * 0.70
    for t in range(N):
        img = np.zeros((H, W, 3), np.float32)
        # 지평선의 따뜻한 빛 (천천히 숨쉬듯 밝아지고 어두워짐)
        pulse = 0.55 + 0.45 * (0.5 + 0.5 * math.sin(math.tau * t / LOOP))
        horizon_glow(img, hx, hy, W * 0.30, H * 0.09, 0.10 * pulse)
        # 지평선에서 위로 흐르는 빛 시트 (왕복 → 반복해도 끊김 없음)
        cy = H * 0.62 - H * 0.16 * math.sin(math.tau * t / LOOP)
        rising_sheet(img, hx, cy, W * 0.15, H * 0.14, 0.07 * pulse)
        # 위로 떠오르는 금빛 입자
        for p in parts:
            u = ((t + p['phase']) % p['period']) / p['period']
            y = H + 20 - (H + 40) * u
            x = p['x0'] + p['amp'] * math.sin(math.tau * u + p['w1'])
            a = (math.sin(math.pi * u) ** 1.4) * p['a0']
            a *= 0.65 + 0.35 * math.sin(math.tau * u * 2 + p['w2'])
            if a <= 0.01:
                continue
            add_glow(img, x, y, p['size'], (255, 238, 198), 0.55 * a)
        out = np.clip(img, 0, 255).astype(np.uint8)
        Image.fromarray(out).save(os.path.join(outdir, '%05d.png' % t))
        if t % 50 == 0:
            print('  입자 레이어 %d/%d' % (t, N), flush=True)


def main():
    if not os.path.exists(BASE):
        print('배경 이미지가 없습니다:', BASE); return 1
    tmp = tempfile.mkdtemp(prefix='transit-')
    frames = os.path.join(tmp, 'layers')
    print('1) 빛 레이어 만드는 중…')
    make_frames(frames)
    print('2) 영상 합치는 중…')
    vf = (
        # 아주 느린 왕복 줌 (첫 프레임과 마지막 프레임이 같아 끊김 없이 반복)
        "scale=3840:2160:flags=lanczos,"
        "zoompan=z='if(lt(on,%(half)d),1+0.045*on/%(half)d,1.045-0.045*(on-%(half)d)/%(half)d)'"
        ":x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=1:s=1920x1080:fps=%(fps)d,"
        "scale=1920:1080:flags=lanczos" % {'half': N // 2, 'fps': FPS}
    )
    cmd = [
        'ffmpeg', '-y', '-hide_banner', '-loglevel', 'error',
        '-loop', '1', '-framerate', str(FPS), '-t', str(DUR), '-i', BASE,
        '-framerate', str(FPS), '-i', os.path.join(frames, '%05d.png'),
        '-filter_complex',
        f"[0:v]{vf},format=gbrp[bg];[1:v]scale=1920:1080:flags=bilinear,format=gbrp[lay];"
        f"[bg][lay]blend=all_mode=addition:all_opacity=1,format=yuv420p[out]",
        '-map', '[out]', '-t', str(DUR), '-r', str(FPS),
        '-c:v', 'libx264', '-preset', 'slow', '-crf', '25', '-profile:v', 'high',
        '-level', '4.0', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', OUT,
    ]
    subprocess.run(cmd, check=True)
    subprocess.run(['rm', '-rf', tmp])
    print('완료:', OUT, '%.1f MB' % (os.path.getsize(OUT) / 1048576.0))
    return 0


if __name__ == '__main__':
    sys.exit(main())
