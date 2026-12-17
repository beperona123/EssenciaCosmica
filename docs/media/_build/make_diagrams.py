#!/usr/bin/env python3
"""Generates all cosmic-identity SVG diagrams matching docs/architecture.svg.

Reuses the emblem, palette, typography ('EC Cinzel' + 'EC Geist'), corner-bracketed
frames, glow halos, starfield, and animated light-packet language from
docs/architecture.svg.

Usage (from repository root):
    python3 docs/media/_build/make_diagrams.py

Outputs (in docs/media/):
    - orderloop-en.svg, orderloop-pt.svg
    - systems-overview-en.svg, systems-overview-pt.svg
    - app-layers.svg
    - cicd-pipeline.svg
    - data-erd.svg
    - checkout-pix-flow.svg
"""

from __future__ import annotations

import base64
import html
import math
import random
import re
from pathlib import Path

BUILD_DIR = Path(__file__).resolve().parent
MEDIA_DIR = BUILD_DIR.parent
DOCS_DIR = MEDIA_DIR.parent
ARCH_SVG = DOCS_DIR / "architecture.svg"
FONTS_DIR = BUILD_DIR / "fonts"

# Canonical palette from docs/architecture.svg
BG_0 = "#2E2026"
BG_1 = "#261E1A"
BG_2 = "#1B1411"
TEXT = "#F0DFD8"
MUTED = "#B9A79E"
CARD = "#2E2420"
BLUE = "#3C95E4"
SAND = "#C9A184"
VIOLET = "#B067D1"
ICE = "#A4CEEB"

ARROW_KEYS = {
    BLUE: "ab",
    SAND: "as",
    VIOLET: "av",
    ICE: "ai",
}


def load_fonts_css() -> str:
    """Builds @font-face rules for 'EC Cinzel' and 'EC Geist'.

    Uses full Latin woff2 files in docs/media/_build/fonts/ when present (ensuring
    complete glyph coverage for Portuguese & English titles), falling back to the
    embedded @font-face declarations in docs/architecture.svg.
    """
    cinzel_path = FONTS_DIR / "cinzel-decorative-700-latin.woff2"
    geist_path = FONTS_DIR / "geist-latin.woff2"
    if cinzel_path.exists() and geist_path.exists():
        c_b64 = base64.b64encode(cinzel_path.read_bytes()).decode("ascii")
        g_b64 = base64.b64encode(geist_path.read_bytes()).decode("ascii")
        return (
            f"@font-face{{font-family:'EC Cinzel';font-weight:700;"
            f"src:url(data:font/woff2;base64,{c_b64}) format('woff2');}}"
            f"@font-face{{font-family:'EC Geist';font-weight:400 700;"
            f"src:url(data:font/woff2;base64,{g_b64}) format('woff2');}}"
        )
    arch = ARCH_SVG.read_text(encoding="utf-8")
    m = re.search(r"<style>(@font-face\{.*?\}\s*@font-face\{.*?\})", arch, re.S)
    if not m:
        raise RuntimeError(f"Could not extract @font-face from {ARCH_SVG}")
    return m.group(1)


def load_emblem() -> str:
    """Extracts the exact moon-sun emblem group from docs/architecture.svg."""
    arch = ARCH_SVG.read_text(encoding="utf-8")
    m = re.search(r'(<g transform="translate\(40 30\) scale\(1\.75\)" fill="#F0DFD8">.*?</g>)', arch, re.S)
    if not m:
        raise RuntimeError(f"Could not extract emblem from {ARCH_SVG}")
    return m.group(1)


FONTS_CSS = load_fonts_css()
EMBLEM_SVG = load_emblem()


def esc(s: str) -> str:
    return html.escape(s, quote=False)


def starfield(w: int, h: int, seed: int, count: int = 110) -> str:
    rng = random.Random(seed)
    parts = ["<g>"]
    for _ in range(count):
        cx = rng.uniform(4, w - 4)
        cy = rng.uniform(4, h - 4)
        r = rng.uniform(0.22, 1.05)
        op = rng.uniform(0.12, 0.56)
        parts.append(
            f'<circle cx="{cx:.1f}" cy="{cy:.1f}" r="{r:.2f}" fill="{ICE}" opacity="{op:.2f}"/>'
        )
    parts.append("</g>")
    return "".join(parts)


def defs_block(w: int, h: int) -> str:
    cx = int(round(w * 0.58))
    cy = int(round(h * 0.30))
    r = int(round(max(w, h) * 0.85))
    markers = []
    for color, key in ARROW_KEYS.items():
        markers.append(
            f'<marker id="{key}" viewBox="0 0 10 10" refX="8" refY="5" '
            f'markerWidth="6" markerHeight="6" orient="auto-start-reverse">'
            f'<path d="M1 1.5 L8.5 5 L1 8.5 Z" fill="{color}" fill-opacity=".85"/></marker>'
        )
    style = (
        f"{FONTS_CSS}\n"
        f"text{{font-family:'EC Geist',system-ui,sans-serif;fill:{TEXT}}}\n"
        f".title{{font-family:'EC Cinzel',Georgia,serif;font-size:28px;font-weight:700;letter-spacing:.5px}}\n"
        f".h{{font-family:'EC Cinzel',Georgia,serif;font-size:13.5px;font-weight:700;letter-spacing:.6px}}\n"
        f".lede{{font-size:13.5px;fill:{MUTED}}}\n"
        f".t{{font-size:13.5px;font-weight:600;text-anchor:middle}}\n"
        f".tm{{font-size:12.5px;font-weight:600;text-anchor:middle}}\n"
        f".ts{{font-size:11.5px;font-weight:600;text-anchor:middle}}\n"
        f".s{{font-size:11.2px;fill:{MUTED};text-anchor:middle}}\n"
        f".sm{{font-size:10.5px;fill:{MUTED};text-anchor:middle}}\n"
        f".k{{font-size:11px;fill:{VIOLET};font-weight:600}}\n"
        f".w{{font-size:11px;fill:{MUTED}}}\n"
        f".wb{{font-size:10.5px;fill:{TEXT};font-weight:500}}\n"
        f".foot{{font-size:12px;fill:{MUTED}}}\n"
        f"@media (prefers-reduced-motion:reduce){{.pkt,.glow{{display:none!important}}}}"
    )
    return (
        "<defs>\n"
        f"<style>{style}</style>\n"
        f'<radialGradient id="bg" gradientUnits="userSpaceOnUse" cx="{cx}" cy="{cy}" r="{r}">'
        f'<stop offset="0" stop-color="{BG_0}"/><stop offset=".55" stop-color="{BG_1}"/>'
        f'<stop offset="1" stop-color="{BG_2}"/></radialGradient>\n'
        '<filter id="soft" x="-20%" y="-40%" width="140%" height="180%"><feGaussianBlur stdDeviation="3"/></filter>\n'
        '<filter id="pkt" x="-200%" y="-200%" width="500%" height="500%">'
        '<feGaussianBlur stdDeviation="3.5" result="b"/>'
        '<feMerge><feMergeNode in="b"/><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>\n'
        + "".join(markers)
        + "\n</defs>"
    )


def header_block(title: str, lede: str) -> str:
    return (
        f"{EMBLEM_SVG}\n"
        f'<text x="104" y="61" class="title">{esc(title)}</text>\n'
        f'<text x="104" y="84" class="lede">{esc(lede)}</text>'
    )


def group_frame(
    x: float,
    y: float,
    w: float,
    h: float,
    label: str,
    color: str,
    label_w: float | None = None,
) -> str:
    lw = label_w if label_w is not None else max(80.0, len(label) * 9.8 + 26.0)
    x2, y2 = x + w, y + h
    c = 14
    return (
        "<g>"
        f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="4" '
        f'fill="{color}" fill-opacity=".035" stroke="{color}" stroke-opacity=".28"/>'
        f'<path d="M{x+c},{y} H{x} V{y+c}" fill="none" stroke="{color}" stroke-width="1.5"/>'
        f'<path d="M{x2-c},{y} H{x2} V{y+c}" fill="none" stroke="{color}" stroke-width="1.5"/>'
        f'<path d="M{x+c},{y2} H{x} V{y2-c}" fill="none" stroke="{color}" stroke-width="1.5"/>'
        f'<path d="M{x2-c},{y2} H{x2} V{y2-c}" fill="none" stroke="{color}" stroke-width="1.5"/>'
        f'<rect x="{x+16}" y="{y-9}" width="{lw:.1f}" height="18" fill="url(#bg)"/>'
        f'<text x="{x+26}" y="{y+5}" class="h" fill="{color}">{esc(label)}</text>'
        "</g>"
    )


def node_card(
    nid: str | None,
    x: float,
    y: float,
    w: float,
    h: float,
    title: str,
    subs: list[str] | None = None,
    color: str = VIOLET,
    rx: float = 10,
    dashed: bool = False,
    title_cls: str = "t",
    sub_cls: str = "s",
) -> str:
    subs = subs or []
    parts = ["<g>"]
    if nid:
        parts.append(
            f'<rect id="g-{nid}" class="glow" x="{x-3}" y="{y-3}" width="{w+6}" height="{h+6}" '
            f'rx="{rx+3}" fill="none" stroke="{color}" stroke-width="2" opacity="0" filter="url(#soft)"/>'
        )
    dash_attr = ' stroke-dasharray="4 5"' if dashed else ""
    op = ".6" if dashed else ".75"
    parts.append(
        f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="{rx}" fill="{CARD}" '
        f'stroke="{color}" stroke-opacity="{op}"{dash_attr}/>'
    )
    cx = x + w / 2
    n_lines = 1 + len(subs)
    line_gap = 15.5 if sub_cls == "s" else 14.0
    if n_lines == 1:
        ty = y + h / 2 + 4.5
    elif n_lines == 2:
        ty = y + h / 2 - 4.0
    else:
        ty = y + h / 2 - 11.5
    parts.append(f'<text x="{cx:.1f}" y="{ty:.1f}" class="{title_cls}">{esc(title)}</text>')
    for i, s in enumerate(subs, start=1):
        sy = ty + 16.5 + (i - 1) * line_gap
        parts.append(f'<text x="{cx:.1f}" y="{sy:.1f}" class="{sub_cls}">{esc(s)}</text>')
    parts.append("</g>")
    return "".join(parts)


def node_pill(
    nid: str | None,
    x: float,
    y: float,
    w: float,
    h: float,
    title: str,
    subs: list[str] | None = None,
    color: str = BLUE,
    title_cls: str = "t",
) -> str:
    return node_card(nid, x, y, w, h, title, subs, color=color, rx=h / 2, title_cls=title_cls)


def node_cylinder(
    nid: str | None,
    x: float,
    y: float,
    w: float,
    h: float,
    title: str,
    subs: list[str] | None = None,
    color: str = VIOLET,
) -> str:
    subs = subs or []
    rx = w / 2
    ry = 7
    top_y = y + ry
    bot_y = y + h - ry
    parts = ["<g>"]
    if nid:
        parts.append(
            f'<rect id="g-{nid}" class="glow" x="{x-3}" y="{y-3}" width="{w+6}" height="{h+6}" '
            f'rx="13" fill="none" stroke="{color}" stroke-width="2" opacity="0" filter="url(#soft)"/>'
        )
    parts.append(
        f'<path d="M{x},{top_y} A{rx:.1f},{ry} 0 0 1 {x+w},{top_y} '
        f'V{bot_y} A{rx:.1f},{ry} 0 0 1 {x},{bot_y} Z" '
        f'fill="{CARD}" stroke="{color}" stroke-opacity=".75"/>'
    )
    parts.append(
        f'<path d="M{x},{top_y} A{rx:.1f},{ry} 0 0 0 {x+w},{top_y}" '
        f'fill="none" stroke="{color}" stroke-opacity=".75"/>'
    )
    cx = x + w / 2
    n_lines = 1 + len(subs)
    mid_y = y + ry + (h - ry) / 2
    if n_lines == 1:
        ty = mid_y + 3
    elif n_lines == 2:
        ty = mid_y - 4
    else:
        ty = mid_y - 11
    parts.append(f'<text x="{cx:.1f}" y="{ty:.1f}" class="t">{esc(title)}</text>')
    for i, s in enumerate(subs, start=1):
        parts.append(f'<text x="{cx:.1f}" y="{ty + 15.5 * i:.1f}" class="s">{esc(s)}</text>')
    parts.append("</g>")
    return "".join(parts)


def edge(
    d: str,
    color: str,
    dashed: bool = False,
    arrow_end: bool = True,
    opacity: float | None = None,
    width: float = 1.35,
) -> str:
    op = opacity if opacity is not None else (0.72 if dashed else 0.55)
    dash = ' stroke-dasharray="3 4"' if dashed else ""
    mark = f' marker-end="url(#{ARROW_KEYS[color]})"' if arrow_end else ""
    return (
        f'<path d="{d}" fill="none" stroke="{color}" stroke-opacity="{op:.2f}" '
        f'stroke-width="{width}"{dash}{mark}/>'
    )


def label_pill(
    x: float,
    y: float,
    text: str,
    color: str = MUTED,
    anchor: str = "middle",
    bg: bool = True,
    cls: str = "w",
    pad_x: float = 6.0,
) -> str:
    est_w = len(text) * 5.6 + pad_x * 2
    if anchor == "middle":
        rx = x - est_w / 2
    elif anchor == "start":
        rx = x - pad_x
    else:
        rx = x - est_w + pad_x
    out = []
    if bg:
        out.append(
            f'<rect x="{rx:.1f}" y="{y - 11.5:.1f}" width="{est_w:.1f}" height="15.5" '
            f'rx="3" fill="url(#bg)" fill-opacity=".92"/>'
        )
    fill_attr = f' fill="{color}"' if color != MUTED else ""
    out.append(f'<text x="{x:.1f}" y="{y:.1f}" class="{cls}" text-anchor="{anchor}"{fill_attr}>{esc(text)}</text>')
    return "".join(out)


def packet_chain(
    steps: list[tuple[str, str, float, str | None]],
    initial_delay: float = 0.8,
    cycle_pause: float = 2.0,
) -> str:
    """Builds chained SMIL light packets + node glow triggers.

    steps: list of (path_d, color, dur_sec, target_node_id_or_None)
    """
    n = len(steps)
    last_id = f"s{n}"
    parts = []
    for idx, (path_d, color, dur, target) in enumerate(steps, start=1):
        sid = f"s{idx}"
        if idx == 1:
            begin = f"{initial_delay:.1f}s; {last_id}.end+{cycle_pause:.1f}s"
        else:
            begin = f"s{idx-1}.end"
        parts.append(
            f'<circle class="pkt" r="4.5" fill="{color}" opacity="0" filter="url(#pkt)">'
            f'<animateMotion id="{sid}" path="{path_d}" dur="{dur:.2f}s" begin="{begin}" '
            f'calcMode="spline" keyTimes="0;1" keySplines=".45 0 .55 1"/>'
            f'<set attributeName="opacity" to="1" begin="{sid}.begin" end="{sid}.end"/>'
            f"</circle>"
        )
        if target:
            parts.append(
                f'<animate xlink:href="#g-{target}" attributeName="opacity" '
                f'values="0;1;0" dur="1.05s" begin="{sid}.end"/>'
            )
    return "\n".join(parts)


def footer_block(h: int, text: str) -> str:
    return (
        f'<circle cx="44" cy="{h - 32}" r="4.5" fill="{ICE}" filter="url(#pkt)"/>\n'
        f'<text x="58" y="{h - 28}" class="foot">{esc(text)}</text>'
    )


def wrap_svg(w: int, h: int, title: str, desc: str, body: str, seed: int, stars: int = 110) -> str:
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" '
        f'viewBox="0 0 {w} {h}" width="{w}" height="{h}" role="img" aria-labelledby="ttl dsc">\n'
        f'<title id="ttl">{esc(title)}</title>\n'
        f'<desc id="dsc">{esc(desc)}</desc>\n'
        f"{defs_block(w, h)}\n"
        f'<rect width="{w}" height="{h}" rx="18" fill="url(#bg)"/>\n'
        f"{starfield(w, h, seed=seed, count=stars)}\n"
        f"{body}\n"
        "</svg>\n"
    )


# ---------------------------------------------------------------------------
# 1 & 2. Order Lifecycle (EN & PT)
# ---------------------------------------------------------------------------
def build_orderloop(lang: str) -> str:
    w, h = 1000, 580
    if lang == "en":
        ttl = "Essência Cósmica — Order Lifecycle"
        desc = (
            "Six-stage order lifecycle from cart stock reservation in Redis, server-side freight and price calculation, "
            "and Pix payment to webhook confirmation, NF-e issuance, packing, dispatch, and delivery, plus a 15-minute Pix expiry branch."
        )
        heading = "Order Lifecycle"
        lede = "Six stages from cart reservation to delivery — with automatic 15-minute Pix expiry"
        frame_lbl = "Order Flow"
        s1 = ("1 · Browse & reserve", ["Cart holds stock in Redis", "with a bounded TTL"])
        s2 = ("2 · Quote & price", ["Server quotes CEP freight,", "coupons & final total"])
        s3 = ("3 · Pay with Pix", ["Inline QR Code & copy-paste", "via AbacatePay (15-min limit)"])
        s4 = ("4 · Confirm & emit", ["Signed webhook approves,", "triggers NF-e & draft"])
        s5 = ("5 · Pack & dispatch", ["Admin checks packaging", "& prints SuperFrete label"])
        s6 = ("6 · Track & deliver", ["Carrier webhooks, cron sync", "& Brevo lifecycle emails"])
        exp = ("Pix expires in 15 min", ["Order cancelled · reserved stock returned to batch"])
        lbl_paid = "Pix paid"
        lbl_timeout = "unpaid (15 min)"
        lbl_retry = "new attempt"
        foot = "Light traces a paid order through all six stages; dashed paths show the automatic 15-minute Pix expiry branch."
    else:
        ttl = "Essência Cósmica — Ciclo do Pedido"
        desc = (
            "Ciclo de seis etapas do pedido: reserva de estoque no Redis, cotação de frete e preço no servidor, "
            "pagamento Pix, confirmação por webhook com emissão de NF-e, embalagem, despacho e entrega, além do desvio de expiração em 15 minutos."
        )
        heading = "Ciclo do Pedido"
        lede = "Seis etapas da reserva no carrinho à entrega — com expiração automática do Pix em 15 min"
        frame_lbl = "Fluxo do Pedido"
        s1 = ("1 · Explorar e reservar", ["Carrinho reserva estoque", "no Redis com TTL"])
        s2 = ("2 · Cotar e calcular", ["Servidor cota frete por CEP,", "cupons e total final"])
        s3 = ("3 · Pagar com Pix", ["QR Code e copia-e-cola", "via AbacatePay (15 min)"])
        s4 = ("4 · Confirmar e emitir", ["Webhook assinado aprova,", "gera NF-e e envio"])
        s5 = ("5 · Embalar e despachar", ["Admin confere embalagem", "e imprime etiqueta"])
        s6 = ("6 · Rastrear e entregar", ["Webhooks, reconciliação", "e e-mails ao cliente"])
        exp = ("Pix expira em 15 min", ["Pedido cancelado · estoque devolvido ao lote"])
        lbl_paid = "Pix pago"
        lbl_timeout = "não pago (15 min)"
        lbl_retry = "nova tentativa"
        foot = "A luz percorre um pedido pago pelas seis etapas; o tracejado mostra a expiração automática do Pix em 15 min."

    # Coordinates: 3 cards per row, w=240, h=80, x = 62, 380, 698
    cw, ch = 240, 80
    xs = [62, 380, 698]
    y_top, y_bot = 158, 412
    ym_t = y_top + ch / 2  # 198
    ym_b = y_bot + ch / 2  # 452

    # Paths
    p12 = f"M{xs[0]+cw},{ym_t:.0f} L{xs[1]-2},{ym_t:.0f}"
    p23 = f"M{xs[1]+cw},{ym_t:.0f} L{xs[2]-2},{ym_t:.0f}"
    p34 = f"M{xs[2]+cw-54},{y_top+ch} L{xs[2]+cw-54},{y_bot-2}"
    p45 = f"M{xs[2]},{ym_b:.0f} L{xs[1]+cw+2},{ym_b:.0f}"
    p56 = f"M{xs[1]},{ym_b:.0f} L{xs[0]+cw+2},{ym_b:.0f}"

    # Expiry box centered between rows
    ex, ey, ew, eh = 310, 290, 380, 68
    p_exp_in = f"M{xs[2]+66},{y_top+ch} C{xs[2]+66},{ey+eh/2:.0f} {ex+ew+46},{ey+eh/2:.0f} {ex+ew+3},{ey+eh/2:.0f}"
    p_exp_out = f"M{ex},{ey+eh/2:.0f} C{xs[0]+cw/2+24:.0f},{ey+eh/2:.0f} {xs[0]+cw/2:.0f},{ey+4} {xs[0]+cw/2:.0f},{y_top+ch+3}"

    # Labels (transparent where clear of lines)
    parts = [
        header_block(heading, lede),
        group_frame(32, 124, 936, 396, frame_lbl, VIOLET),
        # Edges
        edge(p12, BLUE),
        edge(p23, SAND),
        edge(p34, VIOLET),
        edge(p45, VIOLET),
        edge(p56, ICE),
        edge(p_exp_in, SAND, dashed=True),
        edge(p_exp_out, SAND, dashed=True),
        # Edge labels
        label_pill(xs[2] + cw - 42, 328, lbl_paid, color=VIOLET, anchor="start", bg=False),
        label_pill(752, 272, lbl_timeout, color=SAND, anchor="end", bg=False),
        label_pill(200, 336, lbl_retry, color=SAND, anchor="middle", bg=False),
        # Nodes
        node_card("n1", xs[0], y_top, cw, ch, s1[0], s1[1], color=BLUE),
        node_card("n2", xs[1], y_top, cw, ch, s2[0], s2[1], color=SAND),
        node_card("n3", xs[2], y_top, cw, ch, s3[0], s3[1], color=VIOLET),
        node_card("exp", ex, ey, ew, eh, exp[0], exp[1], color=SAND, dashed=True),
        node_card("n4", xs[2], y_bot, cw, ch, s4[0], s4[1], color=VIOLET),
        node_card("n5", xs[1], y_bot, cw, ch, s5[0], s5[1], color=SAND),
        node_card("n6", xs[0], y_bot, cw, ch, s6[0], s6[1], color=ICE),
        # Packets
        packet_chain(
            [
                (p12, BLUE, 0.70, "n2"),
                (p23, SAND, 0.70, "n3"),
                (p34, VIOLET, 0.90, "n4"),
                (p45, VIOLET, 0.70, "n5"),
                (p56, ICE, 0.70, "n6"),
            ],
            initial_delay=0.7,
            cycle_pause=2.0,
        ),
        footer_block(h, foot),
    ]
    return wrap_svg(w, h, ttl, desc, "\n".join(parts), seed=101 if lang == "en" else 102)


# ---------------------------------------------------------------------------
# 3 & 4. Systems Overview (EN & PT)
# ---------------------------------------------------------------------------
def build_systems_overview(lang: str) -> str:
    w, h = 1000, 540
    if lang == "en":
        ttl = "Essência Cósmica — How the Systems Talk"
        desc = (
            "Customer browser, founder admin, and signed webhooks/cron enter the Essência Cósmica core through Edge Proxy & API, "
            "routing into Orders & Pix and Shipping & NF-e, backed by PostgreSQL & Redis."
        )
        heading = "How Systems Connect"
        lede = "Entry points, core domain boundaries, and shared data stores inside Essência Cósmica"
        actors_frame = "Entry Points"
        core_frame = "Essência Cósmica Core"
        a1 = ("Customer Browser", ["Storefront & cart"])
        a2 = ("Founder Admin", ["Fulfilment & batches"])
        a3 = ("Webhooks & Cron", ["Signed events & sync"])
        n_edge = ("Edge Proxy & API", ["src/proxy.ts", "apiHandler + Zod"])
        n_com = ("Orders & Pix", ["Pricing, locks & charges"])
        n_ops = ("Shipping & NF-e", ["Packing, labels & tax"])
        n_db = ("Postgres & Redis", ["28 models · cache", "locks & sessions"])
        e_c = "Browse & checkout"
        e_a = "Fulfilment & batches"
        e_w = "Signed events & sync"
        e_vr = "Validate & route"
        e_mr = "Manage & reconcile"
        e_pa = "Payment approved"
        e_ol = "Orders & locks"
        e_li = "Labels & invoices"
        foot = "Light traces a checkout request: browser → edge proxy → orders & Pix → shipping & NF-e → PostgreSQL & Redis."
    else:
        ttl = "Essência Cósmica — Como os Sistemas Conversam"
        desc = (
            "Navegador do cliente, painel admin da fundadora e webhooks/cron entram no núcleo Essência Cósmica pelo Proxy de Borda e API, "
            "orquestrando Pedidos e Pix, Frete e NF-e, persistidos em PostgreSQL e Redis."
        )
        heading = "Como os Sistemas Conversam"
        lede = "Pontos de entrada, fronteiras de domínio e camada de dados no núcleo Essência Cósmica"
        actors_frame = "Entradas"
        core_frame = "Núcleo Essência Cósmica"
        a1 = ("Navegador do Cliente", ["Vitrine e carrinho"])
        a2 = ("Admin da Fundadora", ["Expedição e lotes"])
        a3 = ("Webhooks e Cron", ["Eventos e rotinas"])
        n_edge = ("Proxy de Borda e API", ["src/proxy.ts", "apiHandler + Zod"])
        n_com = ("Pedidos e Pix", ["Preços, reservas e Pix"])
        n_ops = ("Frete e NF-e", ["Caixas, etiquetas e NF-e"])
        n_db = ("Postgres e Redis", ["28 modelos · cache", "reservas e sessões"])
        e_c = "Navegar e comprar"
        e_a = "Expedição e lotes"
        e_w = "Eventos assinados"
        e_vr = "Validar e rotear"
        e_mr = "Operar e reconciliar"
        e_pa = "Pagamento aprovado"
        e_ol = "Pedidos e reservas"
        e_li = "Etiquetas e notas"
        foot = "A luz percorre uma compra: navegador → proxy de borda → pedidos e Pix → frete e NF-e → PostgreSQL e Redis."

    # Layout geometry (generous gutters so zero edge labels touch node borders)
    # Left actors inside subtle frame x=24..216
    ax, aw, ah = 36, 166, 66
    ay1, ay2, ay3 = 166, 268, 370

    # Core frame x=316..976 (w=660)
    # Edge: x=330, y=260, w=146, h=82 (ends 476)
    ex, ey, ew, eh = 330, 260, 146, 82
    # Middle column: x=582, w=150, h=78 (ends 732) -> 106px gap on left!
    mx, mw, mh = 582, 150, 78
    my1, my2 = 168, 358
    # Data cylinder: x=832, y=244, w=130, h=114 -> 100px gap on left!
    dx, dy, dw, dh = 832, 244, 130, 114

    # Paths
    p_a1 = f"M{ax+aw},{ay1+ah/2:.0f} C262,{ay1+ah/2:.0f} 270,{ey+24} {ex-2},{ey+24}"
    p_a2 = f"M{ax+aw},{ay2+ah/2:.0f} L{ex-2},{ey+eh/2:.0f}"
    p_a3 = f"M{ax+aw},{ay3+ah/2:.0f} C262,{ay3+ah/2:.0f} 270,{ey+eh-24} {ex-2},{ey+eh-24}"

    p_ec = f"M{ex+ew},{ey+24} C530,{ey+24} 530,{my1+mh/2:.0f} {mx-2},{my1+mh/2:.0f}"
    p_eo = f"M{ex+ew},{ey+eh-24} C530,{ey+eh-24} 530,{my2+mh/2:.0f} {mx-2},{my2+mh/2:.0f}"
    p_co = f"M{mx+mw/2:.0f},{my1+mh} L{mx+mw/2:.0f},{my2-2}"

    p_cd = f"M{mx+mw},{my1+mh/2:.0f} C786,{my1+mh/2:.0f} 786,{dy+38} {dx-2},{dy+38}"
    p_od = f"M{mx+mw},{my2+mh/2:.0f} C786,{my2+mh/2:.0f} 786,{dy+dh-32} {dx-2},{dy+dh-32}"

    parts = [
        header_block(heading, lede),
        group_frame(24, 130, 192, 336, actors_frame, BLUE),
        group_frame(316, 130, 660, 336, core_frame, VIOLET, label_w=244),
        # Edges
        edge(p_a1, BLUE),
        edge(p_a2, SAND),
        edge(p_a3, ICE),
        edge(p_ec, VIOLET),
        edge(p_eo, ICE),
        edge(p_co, VIOLET),
        edge(p_cd, VIOLET),
        edge(p_od, ICE),
        # Edge labels (placed cleanly in gutters, transparent except on vertical line)
        label_pill(268, 186, e_c, color=BLUE, bg=False),
        label_pill(268, 291, e_a, color=SAND, bg=False),
        label_pill(268, 422, e_w, color=ICE, bg=False),
        label_pill(524, 191, e_vr, color=MUTED, bg=False),
        label_pill(524, 425, e_mr, color=MUTED, bg=False),
        label_pill(mx + mw / 2, (my1 + mh + my2) / 2 + 4, e_pa, color=VIOLET, bg=True),
        label_pill(792, 191, e_ol, color=MUTED, bg=False),
        label_pill(792, 425, e_li, color=MUTED, bg=False),
        # Nodes
        node_pill("a1", ax, ay1, aw, ah, a1[0], a1[1], color=BLUE, title_cls="tm"),
        node_pill("a2", ax, ay2, aw, ah, a2[0], a2[1], color=SAND, title_cls="tm"),
        node_pill("a3", ax, ay3, aw, ah, a3[0], a3[1], color=ICE, title_cls="tm"),
        node_card("edge", ex, ey, ew, eh, n_edge[0], n_edge[1], color=SAND, title_cls="tm"),
        node_card("com", mx, my1, mw, mh, n_com[0], n_com[1], color=VIOLET),
        node_card("ops", mx, my2, mw, mh, n_ops[0], n_ops[1], color=ICE),
        node_cylinder("db", dx, dy, dw, dh, n_db[0], n_db[1], color=VIOLET),
        # Animated packet chain
        packet_chain(
            [
                (p_a1, BLUE, 0.75, "edge"),
                (p_ec, VIOLET, 0.70, "com"),
                (p_co, VIOLET, 0.75, "ops"),
                (p_od, ICE, 0.75, "db"),
            ],
            initial_delay=0.8,
            cycle_pause=2.0,
        ),
        footer_block(h, foot),
    ]
    return wrap_svg(w, h, ttl, desc, "\n".join(parts), seed=201 if lang == "en" else 202)


# ---------------------------------------------------------------------------
# 5. Internal App Layers (docs/arquitetura.md)
# ---------------------------------------------------------------------------
def build_app_layers() -> str:
    w, h = 1000, 540
    ttl = "Arquitetura Interna da Aplicação"
    desc = (
        "Fluxo interno no Next.js 16: Navegador passa por src/proxy.ts para páginas SSR (src/app/**), "
        "componentes (src/features/** e src/reusable/**), Server Actions (src/actions/**) e Route Handlers (src/app/api/**), "
        "convergindo em src/services/** e acessando PostgreSQL (Prisma 8), Redis (ioredis) e provedores externos."
    )
    heading = "Arquitetura Interna"
    lede = "Camadas do Next.js 16: borda, interface, API, regra de negócio em serviços e infraestrutura"

    # Columns
    # Client pill: x=26, y=268, w=128, h=70
    # Proxy frame: x=178, y=134, w=144, h=338 -> card x=190, y=254, w=120, h=98
    # App/API frame: x=346, y=134, w=214, h=338 -> 4 stacked cards x=362, w=182
    # Domain frame: x=588, y=134, w=162, h=338 -> central card x=602, y=250, w=134, h=106
    # Infra frame: x=778, y=134, w=194, h=338 -> 3 infra nodes x=794, w=162

    cx, cy, cw, ch = 26, 268, 128, 70
    px, py, pw, ph = 190, 254, 120, 98

    ax, aw = 362, 182
    f_y, f_h = 158, 52     # features + reusable
    p_y, p_h = 234, 56     # src/app/**
    ac_y, ac_h = 314, 54   # src/actions/**
    ap_y, ap_h = 392, 60   # src/app/api/**

    sx, sy, sw, sh = 602, 250, 134, 106
    ix, iw = 794, 162
    db_y, db_h = 160, 76
    rd_y, rd_h = 264, 76
    ex_y, ex_h = 370, 76

    # Paths
    e_cp = f"M{cx+cw},{cy+ch/2:.0f} L{px-2},{py+ph/2:.0f}"
    e_p_app = f"M{px+pw},{py+36} C334,{py+36} 336,{p_y+p_h/2:.0f} {ax-2},{p_y+p_h/2:.0f}"
    e_p_api = f"M{px+pw},{py+ph-24} C334,{py+ph-24} 336,{ap_y+ap_h/2:.0f} {ax-2},{ap_y+ap_h/2:.0f}"
    e_app_feat = f"M{ax+aw/2:.0f},{p_y} L{ax+aw/2:.0f},{f_y+f_h+2}"
    e_app_act = f"M{ax+aw/2:.0f},{p_y+p_h} L{ax+aw/2:.0f},{ac_y-2}"

    e_act_svc = f"M{ax+aw},{ac_y+ac_h/2:.0f} C572,{ac_y+ac_h/2:.0f} 574,{sy+40} {sx-2},{sy+40}"
    e_api_svc = f"M{ax+aw},{ap_y+ap_h/2:.0f} C574,{ap_y+ap_h/2:.0f} 574,{sy+sh-28} {sx-2},{sy+sh-28}"

    e_s_db = f"M{sx+sw},{sy+32} C764,{sy+32} 764,{db_y+db_h/2:.0f} {ix-2},{db_y+db_h/2:.0f}"
    e_s_rd = f"M{sx+sw},{sy+sh/2:.0f} L{ix-2},{rd_y+rd_h/2:.0f}"
    e_s_ex = f"M{sx+sw},{sy+sh-32} C764,{sy+sh-32} 764,{ex_y+ex_h/2:.0f} {ix-2},{ex_y+ex_h/2:.0f}"

    parts = [
        header_block(heading, lede),
        group_frame(178, 134, 144, 338, "Borda", SAND),
        group_frame(346, 134, 214, 338, "Entrada e UI", BLUE),
        group_frame(588, 134, 162, 338, "Domínio", VIOLET),
        group_frame(778, 134, 194, 338, "Infraestrutura", ICE),
        # Edges
        edge(e_cp, BLUE),
        edge(e_p_app, SAND),
        edge(e_p_api, SAND),
        edge(e_app_feat, ICE, dashed=True),
        edge(e_app_act, BLUE),
        edge(e_act_svc, VIOLET),
        edge(e_api_svc, VIOLET),
        edge(e_s_db, VIOLET),
        edge(e_s_rd, VIOLET),
        edge(e_s_ex, ICE),
        # Nodes
        node_pill("cli", cx, cy, cw, ch, "Navegador", ["cliente e admin"], color=BLUE, title_cls="tm"),
        node_card("prx", px, py, pw, ph, "src/proxy.ts", ["Origin Lock,", "Auth e IP Admin"], color=SAND, title_cls="tm"),
        node_card("feat", ax, f_y, aw, f_h, "features + reusable", ["UI por domínio e tokens"], color=ICE, dashed=True, title_cls="tm"),
        node_card("app", ax, p_y, aw, p_h, "src/app/**", ["Páginas SSR + Cache"], color=BLUE, title_cls="tm"),
        node_card("act", ax, ac_y, aw, ac_h, "src/actions/**", ["Server Actions de UI"], color=BLUE, title_cls="tm"),
        node_card("api", ax, ap_y, aw, ap_h, "src/app/api/**", ["78 rotas + apiHandler"], color=BLUE, title_cls="tm"),
        node_card("svc", sx, sy, sw, sh, "src/services/**", ["Regra de negócio,", "transações e", "integrações"], color=VIOLET, title_cls="tm"),
        node_cylinder("db", ix, db_y, iw, db_h, "src/prisma/db.ts", ["Prisma 8 → Postgres"], color=VIOLET),
        node_cylinder("rd", ix, rd_y, iw, rd_h, "src/lib/redis.ts", ["ioredis → Redis"], color=VIOLET),
        node_card("ext", ix, ex_y, iw, ex_h, "Provedores", ["Pix, Frete, NF-e,", "Brevo e S3/R2"], color=ICE, title_cls="tm"),
        # Light packet
        packet_chain(
            [
                (e_cp, BLUE, 0.55, "prx"),
                (e_p_api, SAND, 0.70, "api"),
                (e_api_svc, VIOLET, 0.75, "svc"),
                (e_s_db, VIOLET, 0.75, "db"),
            ],
            initial_delay=0.8,
            cycle_pause=2.0,
        ),
        footer_block(
            h,
            "A luz percorre uma chamada autenticada: navegador → src/proxy.ts → apiHandler → src/services/** → PostgreSQL.",
        ),
    ]
    return wrap_svg(w, h, ttl, desc, "\n".join(parts), seed=303)


# ---------------------------------------------------------------------------
# 6. CI/CD Pipeline & Promotion (docs/arquitetura.md)
# ---------------------------------------------------------------------------
def build_cicd_pipeline() -> str:
    w, h = 1000, 610
    ttl = "Pipeline de CI/CD e Promoção"
    desc = (
        "Três fluxos reais no GitHub Actions: pr-checks.yml em PRs para main, ci-cd.yml semanal ou manual com suite completa, "
        "e staging-gate.yml que liga o staging na Railway, roda seed, live checks, jornada Playwright e benchmark k6, "
        "desliga o staging no bloco always e promove para production quando aprovado."
    )
    heading = "Pipeline de CI/CD"
    lede = "Validação de PR, malha semanal completa e gate de staging na Railway antes da produção"

    # Lane 1: PR checks (y=124, h=92)
    l1_y = 146
    # Lane 2: Weekly / Manual CI-CD (y=240, h=92)
    l2_y = 262
    # Lane 3: Staging gate & promotion (y=356, h=202)
    l3_y1 = 382
    l3_y2 = 486

    # Paths
    p_l1_a = f"M238,{l1_y+26} L292,{l1_y+26}"
    p_l1_b = f"M666,{l1_y+26} L720,{l1_y+26}"

    p_l2_a = f"M238,{l2_y+26} L292,{l2_y+26}"
    p_l2_b = f"M666,{l2_y+26} L720,{l2_y+26}"

    # Lane 3 main pipeline
    p_g1 = f"M208,{l3_y1+29} L242,{l3_y1+29}"
    p_g2 = f"M426,{l3_y1+29} L460,{l3_y1+29}"
    p_g3 = f"M674,{l3_y1+29} L708,{l3_y1+29}"
    # Clean orthogonal corridor between row 1 (bottom y=440) and row 2 (top y=486): corridor at y=463
    p_always = f"M732,{l3_y1+58} L732,463 L400,463 L400,{l3_y2-2}"
    # Branch promote -> deploy-production (x=632..948, y=486..542)
    p_prod = f"M896,{l3_y1+58} L896,{l3_y2-2}"

    parts = [
        header_block(heading, lede),
        group_frame(32, 122, 936, 94, "Pull Request", BLUE),
        group_frame(32, 238, 936, 94, "Agendamento / Manual", ICE),
        group_frame(32, 354, 936, 204, "Gate de Staging — staging-gate.yml", VIOLET, label_w=352),
        # Edges
        edge(p_l1_a, BLUE),
        edge(p_l1_b, BLUE, dashed=True),
        edge(p_l2_a, ICE),
        edge(p_l2_b, ICE, dashed=True),
        edge(p_g1, VIOLET),
        edge(p_g2, VIOLET),
        edge(p_g3, VIOLET),
        edge(p_always, SAND, dashed=True),
        edge(p_prod, VIOLET),
        # Branch labels
        label_pill(566, 456, "always()", color=SAND, bg=False),
        label_pill(884, 467, "success + promote=true", color=VIOLET, anchor="end", bg=False),
        # Lane 1 nodes
        node_pill("pr1", 52, l1_y, 186, 52, "PR → main", ["abertura e push"], color=BLUE, title_cls="tm"),
        node_card("pr2", 294, l1_y - 2, 372, 56, "pr-checks.yml", ["lint, typecheck e test:unit com .env.ci"], color=BLUE, title_cls="tm"),
        node_card("pr3", 722, l1_y, 226, 52, "Check obrigatório", ["valida antes do merge"], color=BLUE, dashed=True, title_cls="tm"),
        # Lane 2 nodes
        node_pill("wk1", 52, l2_y, 186, 52, "Semanal / Manual", ["schedule · dispatch"], color=ICE, title_cls="tm"),
        node_card("wk2", 294, l2_y - 2, 372, 56, "ci-cd.yml", ["suite completa: lint, typecheck, unit, integration e e2e"], color=ICE, title_cls="tm"),
        node_card("wk3", 722, l2_y, 226, 52, "Malha completa", ["Postgres, Redis e Playwright"], color=ICE, dashed=True, title_cls="tm"),
        # Lane 3 nodes
        node_pill("g0", 52, l3_y1, 156, 58, "Disparo manual", ["workflow_dispatch"], color=VIOLET, title_cls="tm"),
        node_card("g1", 244, l3_y1, 182, 58, "1 · Liga staging", ["Railway: PG, Redis e App"], color=VIOLET, title_cls="tm"),
        node_card("g2", 462, l3_y1, 212, 58, "2 · Seed e live checks", ["cleanup, seed, cron-tick e sandbox"], color=VIOLET, title_cls="tm"),
        node_card("g3", 710, l3_y1, 238, 58, "3 · Jornada + Carga", ["Playwright journey + k6 p(95)<800ms"], color=VIOLET, title_cls="tm"),
        node_card("gclean", 244, l3_y2, 312, 56, "Cleanup e desliga staging", ["executado sempre · escala de volta a 0"], color=SAND, dashed=True, title_cls="tm"),
        node_card("gprod", 632, l3_y2, 316, 56, "deploy-production", ["avança branch production na Railway"], color=VIOLET, title_cls="tm"),
        # Light packet along staging gate -> production
        packet_chain(
            [
                (p_g1, VIOLET, 0.55, "g1"),
                (p_g2, VIOLET, 0.65, "g2"),
                (p_g3, VIOLET, 0.65, "g3"),
                (p_prod, VIOLET, 0.65, "gprod"),
            ],
            initial_delay=0.8,
            cycle_pause=2.0,
        ),
        footer_block(
            h,
            "A luz percorre o gate de promoção: staging liga sob demanda, valida jornada e carga k6, e só então avança produção.",
        ),
    ]
    return wrap_svg(w, h, ttl, desc, "\n".join(parts), seed=404)


# ---------------------------------------------------------------------------
# 7. Data Model ERD — 28 Models across 6 Domains (docs/dados.md)
# ---------------------------------------------------------------------------
def build_data_erd() -> str:
    w, h = 1120, 748
    ttl = "Modelo de Dados — 28 Modelos em 6 Domínios"
    desc = (
        "Diagrama de entidades dos 28 modelos de src/prisma/contract.prisma distribuídos nos 6 domínios do PostgreSQL: "
        "Contas e Sessões (4), Pedidos e Pagamentos (6), Catálogo e Lotes (4), Promoções (3), Frete e Envios (7) e Fiscal e Admin (4)."
    )
    heading = "Modelo de Dados — 28 Modelos"
    lede = "Entidades de src/prisma/contract.prisma organizadas nos seis domínios do PostgreSQL"

    # Grid geometry:
    # Col 1: x=32, w=276 (32..308)   | Gutter 54px (308..362)
    # Col 2: x=362, w=396 (362..758) | Gutter 54px (758..812)
    # Col 3: x=812, w=276 (812..1088)
    # Row 1: y=130, h=260 (130..390) | Vertical gutter 62px (390..452)
    # Row 2: y=452, h=232 (452..684)

    parts = [
        header_block(heading, lede),
        # 6 Domain frames
        group_frame(32, 130, 276, 260, "Contas e Sessões · 4", BLUE, label_w=204),
        group_frame(362, 130, 396, 260, "Pedidos e Pagamentos · 6", VIOLET, label_w=246),
        group_frame(812, 130, 276, 260, "Catálogo e Lotes · 4", SAND, label_w=206),
        group_frame(32, 452, 276, 232, "Promoções · 3", SAND, label_w=156),
        group_frame(362, 452, 396, 232, "Frete e Envios · 7", ICE, label_w=186),
        group_frame(812, 452, 276, 232, "Fiscal e Admin · 4", VIOLET, label_w=186),
    ]

    # --- Internal relations (drawn under nodes) ---
    # Frame 1: User (102..238, y=156..202) -> Address (48..164, y=242..284), Session (176..292, y=242..284)
    parts.append(edge("M142,202 C142,222 106,220 106,240", BLUE))
    parts.append(edge("M198,202 C198,222 234,220 234,240", BLUE))

    # Frame 2: Order (482..638, y=156..202) -> OrderItem (380..552, y=236..274), OrderShippingAddress (568..740, y=236..274), OrderStatusHistory (380..552, y=288..326)
    parts.append(edge("M520,202 C520,220 466,218 466,234", VIOLET))
    parts.append(edge("M600,202 C600,220 654,218 654,234", VIOLET))
    parts.append(edge("M560,202 L560,307 L554,307", VIOLET))

    # Frame 3: Category (884..1016, y=156..196) -> Product (884..1016, y=224..268) -> ProductMedia (828..944, y=316..358), Batch (956..1072, y=316..358)
    parts.append(edge("M950,196 L950,222", SAND))
    parts.append(edge("M924,268 C924,292 886,292 886,314", SAND))
    parts.append(edge("M976,268 C976,292 1014,292 1014,314", SAND))

    # Frame 4: Promotion (76..288, y=478..520) -> OrderPromotion (76..288, y=546..586) & PromotionRedemption (76..288, y=612..652)
    parts.append(edge("M56,499 L56,566 L74,566", SAND))
    parts.append(edge("M56,499 L56,632 L74,632", SAND))
    parts.append(edge("M76,499 L56,499", SAND, arrow_end=False))

    # Frame 5: PackagingOption/ShippingQuote/ShippingRule on LEFT (x=380..558), Shipment hub on RIGHT (x=582..742)
    # so 1:N despacha drops cleanly at x=662 without touching "FRETE E ENVIOS · 7" title!
    parts.append(edge("M469,514 L469,530", ICE))
    parts.append(edge("M574,499 L574,565 L580,565", ICE))
    parts.append(edge("M574,499 L574,627 L580,627", ICE))
    parts.append(edge("M582,499 L574,499", ICE, arrow_end=False))

    # Frame 6: FiscalDocument (832..1068, y=478..522) <- NfeSequence (832..1068, y=536..572)
    parts.append(edge("M950,536 L950,524", VIOLET, dashed=True))

    # --- Cross-domain gutter relations (100% clear of all inlaid frame titles!) ---
    # 1. User (238, 179) -> Order (482, 179) through Gutter 1
    p_u_o = "M238,179 L480,179"
    # 2. Product (884, 255) -> OrderItem (742, 255) across Gutter 2
    p_p_oi = "M884,255 L742,255"
    # 3. Order -> Shipment straight down at x=662 (right of "FRETE E ENVIOS · 7"!)
    p_o_sh = "M662,390 L662,476"
    # 4. Order -> Promotion/OrderPromotion via gutter y=420 left to x=248 (right of "PROMOÇÕES · 3"!)
    p_o_pr = "M438,390 L438,420 L248,420 L248,476"
    # 5. Order -> FiscalDocument via gutter y=420 right to x=1032 (right of "FISCAL E ADMIN · 4"!)
    p_o_fd = "M714,390 L714,420 L1032,420 L1032,476"

    parts.extend(
        [
            edge(p_u_o, BLUE),
            edge(p_p_oi, SAND),
            edge(p_o_sh, ICE),
            edge(p_o_pr, SAND),
            edge(p_o_fd, VIOLET),
            # Gutter labels (zero overlap!)
            label_pill(335, 170, "1:N realiza", color=BLUE, bg=False),
            label_pill(785, 246, "1:N itens", color=SAND, bg=False),
            label_pill(662, 424, "1:N despacha", color=ICE, bg=True),
            label_pill(342, 412, "1:N aplica", color=SAND, bg=False),
            label_pill(872, 412, "1:1 emite", color=VIOLET, bg=False),
        ]
    )

    # --- Nodes (all 28 models) ---
    # Frame 1 (4)
    parts.extend(
        [
            node_card("u", 102, 156, 136, 46, "User", ["cliente · admin"], color=BLUE, title_cls="tm", sub_cls="sm"),
            node_card(None, 48, 242, 116, 44, "Address", ["endereços"], color=BLUE, title_cls="ts", sub_cls="sm"),
            node_card(None, 176, 242, 116, 44, "Session", ["refresh tokens"], color=BLUE, title_cls="ts", sub_cls="sm"),
            node_card(None, 76, 322, 188, 44, "ConsentLog", ["consentimento LGPD"], color=BLUE, dashed=True, title_cls="ts", sub_cls="sm"),
        ]
    )
    # Frame 2 (6) — note OrderShippingAddress left, OrderItem right for clean Gutter 2 edge
    parts.extend(
        [
            node_card("ord", 482, 156, 156, 46, "Order", ["totais, status e Pix"], color=VIOLET, title_cls="tm", sub_cls="sm"),
            node_card(None, 380, 236, 172, 38, "OrderShippingAddress", [], color=VIOLET, title_cls="ts"),
            node_card("oi", 568, 236, 172, 38, "OrderItem", [], color=VIOLET, title_cls="ts"),
            node_card(None, 380, 288, 172, 38, "OrderStatusHistory", [], color=VIOLET, title_cls="ts"),
            node_card(None, 568, 288, 172, 38, "PaymentWebhookEvent", [], color=VIOLET, dashed=True, title_cls="ts"),
            node_card(None, 474, 338, 172, 36, "IdempotencyKey", [], color=VIOLET, dashed=True, title_cls="ts"),
        ]
    )
    # Frame 3 (4)
    parts.extend(
        [
            node_card(None, 884, 156, 132, 40, "Category", ["categorias"], color=SAND, title_cls="ts", sub_cls="sm"),
            node_card("prd", 884, 224, 132, 44, "Product", ["slug, medidas, NCM"], color=SAND, title_cls="tm", sub_cls="sm"),
            node_card(None, 828, 316, 116, 44, "ProductMedia", ["mídia R2"], color=SAND, title_cls="ts", sub_cls="sm"),
            node_card(None, 956, 316, 116, 44, "Batch", ["lote e estoque"], color=SAND, title_cls="ts", sub_cls="sm"),
        ]
    )
    # Frame 4 (3)
    parts.extend(
        [
            node_card(None, 76, 478, 212, 42, "Promotion", ["cupons e limites"], color=SAND, title_cls="tm", sub_cls="sm"),
            node_card(None, 76, 546, 212, 40, "OrderPromotion", ["snapshot no pedido"], color=SAND, title_cls="ts", sub_cls="sm"),
            node_card(None, 76, 612, 212, 40, "PromotionRedemption", ["resgates por usuário"], color=SAND, title_cls="ts", sub_cls="sm"),
        ]
    )
    # Frame 5 (7) — Packaging/Shipping on left (380..558), Shipment hub on right (582..742)
    parts.extend(
        [
            node_card(None, 380, 478, 178, 36, "PackagingOption", [], color=ICE, title_cls="ts"),
            node_card(None, 380, 532, 178, 36, "PackagingOptionProduct", [], color=ICE, title_cls="ts"),
            node_card(None, 380, 586, 178, 34, "ShippingQuote", [], color=ICE, dashed=True, title_cls="ts"),
            node_card(None, 380, 632, 178, 34, "ShippingRule", [], color=ICE, dashed=True, title_cls="ts"),
            node_card("sh", 582, 478, 160, 42, "Shipment", ["etiqueta e rastreio"], color=ICE, title_cls="tm", sub_cls="sm"),
            node_card(None, 582, 546, 160, 38, "ShipmentPackage", [], color=ICE, title_cls="ts"),
            node_card(None, 582, 608, 160, 38, "ShipmentEvent", [], color=ICE, title_cls="ts"),
        ]
    )
    # Frame 6 (4)
    parts.extend(
        [
            node_card("fd", 832, 478, 236, 44, "FiscalDocument", ["NF-e 55 · XML e DANFE no R2"], color=VIOLET, title_cls="tm", sub_cls="sm"),
            node_card(None, 832, 536, 236, 36, "NfeSequence", ["numeração sequencial"], color=VIOLET, title_cls="ts", sub_cls="sm"),
            node_card(None, 832, 584, 236, 36, "StoreConfig", ["identidade fiscal e loja"], color=VIOLET, dashed=True, title_cls="ts", sub_cls="sm"),
            node_card(None, 832, 632, 236, 36, "AdminTask", ["fila operacional admin"], color=VIOLET, dashed=True, title_cls="ts", sub_cls="sm"),
        ]
    )

    # Light packet along relational trail: User -> Order -> Shipment -> (Order -> FiscalDocument)
    parts.append(
        packet_chain(
            [
                (p_u_o, BLUE, 0.85, "ord"),
                (p_o_sh, ICE, 0.70, "sh"),
                (p_o_fd, VIOLET, 1.05, "fd"),
            ],
            initial_delay=0.8,
            cycle_pause=2.2,
        )
    )
    parts.append(
        footer_block(
            h,
            "A luz percorre a trilha relacional principal: User → Order → Shipment e FiscalDocument (todos os 28 modelos mapeados).",
        )
    )
    return wrap_svg(w, h, ttl, desc, "\n".join(parts), seed=505, stars=135)


# ---------------------------------------------------------------------------
# 8. Checkout + Pix AbacatePay Sequence (docs/sistemas.md)
# ---------------------------------------------------------------------------
def build_checkout_pix_flow() -> str:
    w, h = 1000, 668
    ttl = "Fluxo Checkout, Pix AbacatePay e Fulfilment"
    desc = (
        "Sequência de checkout: Cliente envia POST /api/orders com Idempotency-Key e expectedTotal, "
        "OrderService e PixChargeService recalculam valores no servidor e criam cobrança Pix na AbacatePay, "
        "retornando 201 com QR Code. Na confirmação, AbacatePay aciona o webhook assinado, deduplica em PaymentWebhookEvent, "
        "aprova o pedido e dispara o FulfilmentOrchestrator."
    )
    heading = "Checkout e Pagamento Pix"
    lede = "Criação idempotente do pedido com recálculo no servidor e aprovação assíncrona via webhook"

    # 5 participants evenly spaced: centers at 112, 306, 500, 694, 888
    xs = [112, 306, 500, 694, 888]
    pw, ph = 166, 54
    py = 122
    life_top, life_bot = py + ph, 606

    # Phase boxes
    p1_y, p1_h = 200, 198
    p2_y, p2_h = 418, 184

    # Message Y coordinates
    m1_y = 244
    m2_y = 290
    m3_y = 336
    m4_y = 380

    m5_y = 462
    m6_y = 510
    m7_y = 550

    # Message paths
    p1 = f"M{xs[0]},{m1_y} L{xs[1]-3},{m1_y}"
    p2 = f"M{xs[1]},{m2_y} L{xs[2]-3},{m2_y}"
    p3 = f"M{xs[2]},{m3_y} L{xs[3]-3},{m3_y}"
    p4 = f"M{xs[1]},{m4_y} L{xs[0]+3},{m4_y}"
    p5 = f"M{xs[3]},{m5_y} L{xs[4]-3},{m5_y}"
    p6 = f"M{xs[4]},{m6_y} L{xs[2]+3},{m6_y}"
    p7 = f"M{xs[2]},{m7_y} L{xs[2]+48},{m7_y} C{xs[2]+58},{m7_y} {xs[2]+58},{m7_y+30} {xs[2]+48},{m7_y+30} L{xs[2]+4},{m7_y+30}"

    parts = [
        header_block(heading, lede),
    ]

    # Lifelines drawn BEFORE phase frames so phase inlaid title masks cleanly hide dashed lines behind titles
    life_colors = [BLUE, SAND, VIOLET, ICE, VIOLET]
    for cx, col in zip(xs, life_colors):
        parts.append(
            f'<line x1="{cx}" y1="{life_top}" x2="{cx}" y2="{life_bot}" '
            f'stroke="{col}" stroke-opacity=".24" stroke-width="1.2" stroke-dasharray="3 5"/>'
        )

    parts.extend(
        [
            group_frame(26, p1_y, 948, p1_h, "1 · Criação do Pedido (Síncrono)", BLUE, label_w=318),
            group_frame(26, p2_y, 948, p2_h, "2 · Webhook e Expedição (Assíncrono)", VIOLET, label_w=362),
        ]
    )

    # Activation bars on lifelines
    parts.append(f'<rect x="{xs[1]-4}" y="{m1_y-4}" width="8" height="{m4_y-m1_y+8}" rx="3" fill="{SAND}" fill-opacity=".35" stroke="{SAND}" stroke-opacity=".6"/>')
    parts.append(f'<rect x="{xs[2]-4}" y="{m2_y-4}" width="8" height="{m3_y-m2_y+14}" rx="3" fill="{VIOLET}" fill-opacity=".35" stroke="{VIOLET}" stroke-opacity=".6"/>')
    parts.append(f'<rect x="{xs[4]-4}" y="{m5_y-4}" width="8" height="{m6_y-m5_y+10}" rx="3" fill="{VIOLET}" fill-opacity=".35" stroke="{VIOLET}" stroke-opacity=".6"/>')
    parts.append(f'<rect x="{xs[2]-4}" y="{m6_y-4}" width="8" height="{m7_y-m6_y+36}" rx="3" fill="{VIOLET}" fill-opacity=".35" stroke="{VIOLET}" stroke-opacity=".6"/>')

    # Message arrows
    parts.extend(
        [
            edge(p1, BLUE),
            edge(p2, SAND),
            edge(p3, ICE),
            edge(p4, BLUE, dashed=True),
            edge(p5, ICE),
            edge(p6, VIOLET),
            edge(p7, VIOLET),
        ]
    )

    # Message labels with background pills so lifelines never strike through text
    parts.extend(
        [
            label_pill((xs[0] + xs[1]) / 2, m1_y - 9, "POST /api/orders (Idempotency-Key + expectedTotal)", color=TEXT, cls="wb"),
            label_pill((xs[1] + xs[2]) / 2, m2_y - 9, "Recalcula preços, cupons e frete", color=TEXT, cls="wb"),
            label_pill((xs[2] + xs[3]) / 2, m3_y - 9, "Cria cobrança Pix (QR Code + copia-e-cola)", color=TEXT, cls="wb"),
            label_pill((xs[0] + xs[1]) / 2, m4_y - 9, "201 Pedido (AWAITING_PAYMENT) + Pix", color=BLUE, cls="wb"),
            label_pill((xs[3] + xs[4]) / 2, m5_y - 9, "Webhook assinado (pagamento confirmado)", color=ICE, cls="wb"),
            label_pill((xs[4] + xs[2]) / 2, m6_y - 9, "Deduplica PaymentWebhookEvent e aprova pedido", color=TEXT, cls="wb"),
            label_pill(xs[2] + 68, m7_y + 19, "FulfilmentOrchestrator (NF-e + rascunho de envio + e-mail)", color=VIOLET, anchor="start", cls="wb"),
        ]
    )

    # Participant header cards (drawn last for crisp layering)
    participants = [
        ("c", xs[0], "Cliente", ["navegador"], BLUE),
        ("api", xs[1], "/api/orders", ["Route Handler"], SAND),
        ("svc", xs[2], "Order + PixService", ["serviços de domínio"], VIOLET),
        ("ap", xs[3], "AbacatePay", ["gateway Pix"], ICE),
        ("wh", xs[4], "/api/webhooks/pay", ["webhook assinado"], VIOLET),
    ]
    for pid, cx, title, subs, col in participants:
        parts.append(node_card(pid, cx - pw / 2, py, pw, ph, title, subs, color=col, title_cls="tm", sub_cls="sm"))

    # Animated light packet traversing the full sequence
    parts.append(
        packet_chain(
            [
                (p1, BLUE, 0.70, "api"),
                (p2, SAND, 0.65, "svc"),
                (p3, ICE, 0.65, "ap"),
                (p4, BLUE, 0.70, "c"),
                (p5, ICE, 0.75, "wh"),
                (p6, VIOLET, 0.85, "svc"),
                (p7, VIOLET, 0.75, "svc"),
            ],
            initial_delay=0.8,
            cycle_pause=2.2,
        )
    )
    parts.append(
        footer_block(
            h,
            "A luz percorre toda a sequência: criação idempotente do pedido, cobrança Pix e aprovação assíncrona com NF-e e envio.",
        )
    )
    return wrap_svg(w, h, ttl, desc, "\n".join(parts), seed=606)


def main() -> None:
    outputs = {
        "orderloop-en.svg": build_orderloop("en"),
        "orderloop-pt.svg": build_orderloop("pt"),
        "systems-overview-en.svg": build_systems_overview("en"),
        "systems-overview-pt.svg": build_systems_overview("pt"),
        "app-layers.svg": build_app_layers(),
        "cicd-pipeline.svg": build_cicd_pipeline(),
        "data-erd.svg": build_data_erd(),
        "checkout-pix-flow.svg": build_checkout_pix_flow(),
    }
    MEDIA_DIR.mkdir(parents=True, exist_ok=True)
    for name, content in outputs.items():
        path = MEDIA_DIR / name
        path.write_text(content, encoding="utf-8")
        print(f"wrote {path.relative_to(DOCS_DIR.parent)} ({path.stat().st_size:,} bytes)")


if __name__ == "__main__":
    main()
