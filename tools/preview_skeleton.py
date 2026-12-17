#!/usr/bin/env python3
"""Draw a city skeleton (docs/design.md, Phase C) as a PNG, to check it while editing.

    python3 tools/preview_skeleton.py data/<city>/skeleton.geojson preview.png

Sea, lakes, rivers and districts are filled by kind, roads are drawn as wide as their lanes and labeled, and
railways are dashed, beaches are sand along the coast and piers brown lines out over the water. Relief (ridges and
plateaus, §4.6) is drawn as thin brown outlines with their heights. Road ends that do not meet another road are circled in red: the network must be closed
(no dead ends). District corners in the sea are marked with a red cross: districts stay on land. The start is a red
arrow, from where the car stands towards where it faces.
"""

import argparse
import json
import math

from PIL import Image, ImageDraw, ImageFont

MX, MZ = 111320.0, 110574.0  # meters per degree of lon / lat near (0, 0), as in the skeleton's note
FILL = {"sea": (24, 58, 110), "lake": (30, 74, 130), "park": (22, 70, 52), "residential": (46, 52, 74), "downtown": (70, 62, 96), "neon": (110, 50, 110), "harbor": (52, 66, 86)}
LAND = (30, 36, 44)
ROAD = {"ring": (120, 210, 240), "coastal": (150, 230, 250), "expressway": (255, 170, 90), "avenue": (210, 220, 235), "mountain": (190, 230, 150)}
RAIL = (230, 120, 150)
SAND = (196, 170, 110)
PIER = (150, 120, 90)
RELIEF = (170, 130, 90)


def meters(lonlat):
    # relief lines carry an altitude as a third coordinate (docs/design.md §4.6)
    return [(c[0] * MX, -c[1] * MZ) for c in lonlat]


def near_line(p, pts, tol):
    for (ax, az), (bx, bz) in zip(pts, pts[1:]):
        dx, dz = bx - ax, bz - az
        l2 = dx * dx + dz * dz or 1
        t = max(0, min(1, ((p[0] - ax) * dx + (p[1] - az) * dz) / l2))
        if math.hypot(ax + dx * t - p[0], az + dz * t - p[1]) < tol:
            return True
    return False


def inside(p, ring):
    r = False
    for i in range(len(ring)):
        (xi, zi), (xj, zj) = ring[i], ring[i - 1]
        if (zi > p[1]) != (zj > p[1]) and p[0] < (xj - xi) * (p[1] - zi) / (zj - zi) + xi:
            r = not r
    return r


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("src")
    ap.add_argument("dst")
    ap.add_argument("--scale", type=float, default=0.5, help="pixels per meter")
    args = ap.parse_args()
    feats = json.load(open(args.src, encoding="utf-8"))["features"]
    # polygons: outer ring and holes (the sea has the island and its islets as holes)
    polys = [(f["properties"], [meters(r) for r in f["geometry"]["coordinates"]]) for f in feats if f["geometry"]["type"] == "Polygon"]
    areas = [a for a in polys if a[0]["kind"] != "plateau"]
    plateaus = [a for a in polys if a[0]["kind"] == "plateau"]
    alts = {f["properties"]["name"]: [c[2] for c in f["geometry"]["coordinates"]] for f in feats if f["properties"]["kind"] == "ridge"}
    lines = [(f["properties"], meters(f["geometry"]["coordinates"])) for f in feats if f["geometry"]["type"] == "LineString"]
    ridges = [(p, pts) for p, pts in lines if p["kind"] == "ridge"]
    lines = [(p, pts) for p, pts in lines if p["kind"] != "ridge"]
    rivers = [(p, pts) for p, pts in lines if p["kind"] == "river"]
    rails = [(p, pts) for p, pts in lines if p["kind"] == "rail"]
    shore = [(p, pts) for p, pts in lines if p["kind"] in ("beach", "pier")]
    starts = [(p, pts) for p, pts in lines if p["kind"] == "start"]
    roads = [(p, pts) for p, pts in lines if p["kind"] not in ("river", "rail", "beach", "pier", "start")]
    land = [p for props, rings in areas for r in (rings[1:] if props["kind"] == "sea" else rings) for p in r]
    xs = [x for _, pts in roads for x, _ in pts] + [x for x, _ in land]
    zs = [z for _, pts in roads for _, z in pts] + [z for _, z in land]
    pad = 120
    x0, z0 = min(xs) - pad, min(zs) - pad
    w, h = int((max(xs) - x0 + pad) * args.scale), int((max(zs) - z0 + pad) * args.scale)
    px = lambda p: ((p[0] - x0) * args.scale, (p[1] - z0) * args.scale)
    img = Image.new("RGB", (w, h), (12, 16, 28))
    g = ImageDraw.Draw(img)
    try:
        font = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", 13)
    except OSError:
        font = ImageFont.load_default()
    for props, rings in sorted(areas, key=lambda a: a[0]["kind"] != "sea"):
        g.polygon([px(p) for p in rings[0]], fill=FILL.get(props["kind"], (60, 60, 60)), outline=(90, 100, 130))
        for hole in rings[1:]:
            g.polygon([px(p) for p in hole], fill=LAND, outline=(90, 100, 130))
    for props, rings in areas:
        pts = rings[0]
        if props["kind"] not in ("sea", "lake"):
            cx = sum(p[0] for p in pts) / len(pts)
            cz = sum(p[1] for p in pts) / len(pts)
            grid = f', grid {props["grid"]}°' if "grid" in props else ""
            g.text(px((cx, cz)), f'{props["name"]} ({props["kind"]}{grid})', fill=(150, 160, 190), font=font, anchor="mm")
    for props, pts in rivers:
        g.line([px(p) for p in pts], fill=FILL["sea"], width=max(2, int(props.get("width", 20) * args.scale)), joint="curve")
    # beaches (a line along the coast, sand inland of it) and piers, before the roads
    for props, pts in shore:
        sand = props["kind"] == "beach"
        width = max(2, int(props.get("width", 3) * args.scale)) if sand else max(2, int(4 * args.scale))
        g.line([px(p) for p in pts], fill=SAND if sand else PIER, width=width)
    # relief: plateau outlines and ridge crests, with heights
    for props, rings in plateaus:
        g.polygon([px(p) for p in rings[0]], outline=RELIEF)
        g.text(px(rings[0][0]), f'{props["name"]} {props["height"]} m', fill=RELIEF, font=font, anchor="lb")
    for props, pts in ridges:
        g.line([px(p) for p in pts], fill=RELIEF, width=1)
        a = alts[props["name"]]
        for k in range(0, len(pts), max(1, len(pts) // 8)):
            g.text(px(pts[k]), f"{a[k]:.0f}", fill=RELIEF, font=font, anchor="mm")
    for props, pts in rails:
        # dashes every ~60 m, so a railway does not read as a road (its ends are stations, not dead ends)
        for k, (a, b) in enumerate(zip(pts, pts[1:])):
            if k % 3 != 2:
                g.line([px(a), px(b)], fill=RAIL, width=2)
        g.text(px(pts[len(pts) // 2]), props["name"], fill=RAIL, font=font, anchor="mt")
    for props, pts in roads:
        width = max(2, int(props.get("lanes", 2) * 3.5 * args.scale))
        g.line([px(p) for p in pts], fill=ROAD.get(props["kind"], (200, 200, 200)), width=width, joint="curve")
    for i, (props, pts) in enumerate(roads):
        # label each road at its own point along it (1/3, 2/3, …), so labels at shared crossings do not overlap
        lengths = [math.dist(a, b) for a, b in zip(pts, pts[1:])]
        target = sum(lengths) * (0.3 + 0.4 * (i % 2))
        at = pts[0]
        for (a, b), l in zip(zip(pts, pts[1:]), lengths):
            if target <= l:
                t = target / l if l else 0
                at = (a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t)
                break
            target -= l
        g.text(px(at), f'{props["name"]} · {props.get("maxspeed", "?")} km/h', fill=(255, 220, 120), font=font, anchor="mb")
    # the start: an arrow from where the car stands towards where it faces
    for props, pts in starts:
        (ax, ay), (bx, by) = px(pts[0]), px(pts[-1])
        ang = math.atan2(by - ay, bx - ax)
        tip = (ax + math.cos(ang) * 40, ay + math.sin(ang) * 40)
        g.line([(ax, ay), tip], fill=(255, 70, 90), width=4)
        g.polygon([tip, (tip[0] - math.cos(ang - 0.5) * 14, tip[1] - math.sin(ang - 0.5) * 14), (tip[0] - math.cos(ang + 0.5) * 14, tip[1] - math.sin(ang + 0.5) * 14)], fill=(255, 70, 90))
        g.text((ax, ay + 6), f'Start · {props["name"]}', fill=(255, 70, 90), font=font, anchor="mt")
    dead = 0
    for i, (_, pts) in enumerate(roads):
        for end in (pts[0], pts[-1]):
            # a loop (both ends at the same point) has no dead end there
            if math.dist(pts[0], pts[-1]) < 1.5:
                continue
            if not any(near_line(end, other, 1.5) for j, (_, other) in enumerate(roads) if j != i):
                dead += 1
                x, y = px(end)
                g.ellipse([x - 9, y - 9, x + 9, y + 9], outline=(255, 60, 60), width=3)
    # districts stay on land: a corner in the sea (more than 2 m from every coast) is a mistake
    coasts = [r for props, rings in areas if props["kind"] == "sea" for r in rings[1:]]
    wet = 0
    for props, rings in areas:
        if props["kind"] in ("sea", "lake") or not coasts:
            continue
        for p in rings[0]:
            if any(inside(p, c) for c in coasts) or any(near_line(p, c + c[:1], 2) for c in coasts):
                continue
            wet += 1
            x, y = px(p)
            g.line([x - 8, y - 8, x + 8, y + 8], fill=(255, 60, 60), width=3)
            g.line([x - 8, y + 8, x + 8, y - 8], fill=(255, 60, 60), width=3)
    img.save(args.dst)
    print(f"wrote {args.dst} ({w}×{h} px); {dead} dead end(s), {wet} district corner(s) in the sea")


if __name__ == "__main__":
    main()
